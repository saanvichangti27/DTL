"""Phase 1 portal: appointments, visits, medical record, prescriptions, documents, notifications.

Times of appointments are stored as clinic-local strings 'YYYY-MM-DDTHH:MM' (no timezone),
compared against the server's local clock. Run the server in the clinic's timezone.
"""
import re
import threading
from datetime import date, datetime, timedelta, timezone
from typing import Literal

import jwt
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator

import config
import gemini_service
from access import final_finding, get_patient_for, get_row_for, my_patient_records
from auth import current_user, require_doctor, require_patient
from medicines import FORMS, FREQUENCIES, MEDICINES
from notify import mark_read, notify, notify_patient, recent, sweep_reminders
from store import get_store, new_id, now_iso

router = APIRouter()

AppointmentKind = Literal["consultation", "follow_up", "xray", "procedure"]
AppointmentStatus = Literal["booked", "checked_in", "completed", "cancelled", "no_show"]
DocCategory = Literal["lab_report", "imaging", "discharge", "prescription", "other"]

APPT_KINDS = {"consultation": "Consultation", "follow_up": "Follow-up", "xray": "X-ray", "procedure": "Procedure"}
DOC_CATEGORIES = {"lab_report": "Lab report", "imaging": "Scan / outside X-ray", "discharge": "Discharge summary",
                  "prescription": "Outside prescription", "other": "Other"}
ACTIVE_APPT = ("booked", "checked_in", "completed")
DEFAULT_SCHEDULE = {"days": [0, 1, 2, 3, 4, 5], "start": "09:00", "end": "17:00", "slot_min": 20,
                    "break_start": "13:00", "break_end": "14:00", "off_dates": []}
BOOK_AHEAD_DAYS = 60
DOC_TYPES = {"application/pdf": ("pdf", b"%PDF"), "image/jpeg": ("jpg", b"\xff\xd8"),
             "image/png": ("png", b"\x89PNG"), "image/webp": ("webp", b"RIFF")}
# allergy class -> medicine name fragments (simple safety net, not a full interaction checker)
ALLERGY_CLASSES = {
    "nsaid": ["ibuprofen", "diclofenac", "aceclofenac", "naproxen", "etoricoxib", "aspirin"],
    "penicillin": ["amoxicillin", "ampicillin", "penicillin"],
    "cephalosporin": ["cefuroxime", "cephalexin", "ceftriaxone", "cefixime"],
    "sulfa": ["sulfamethoxazole", "cotrimoxazole"],
    "opioid": ["tramadol", "codeine", "morphine"],
}

_booking_lock = threading.Lock()
HHMM = r"^([01]\d|2[0-3]):[0-5]\d$"
LOCAL_DT = r"^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$"


# ====================================================================== schemas
class ScheduleIn(BaseModel):
    days: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4, 5])
    start: str = Field("09:00", pattern=HHMM)
    end: str = Field("17:00", pattern=HHMM)
    slot_min: int = Field(20, ge=5, le=120)
    break_start: str | None = Field(None, pattern=HHMM)
    break_end: str | None = Field(None, pattern=HHMM)
    off_dates: list[str] = []

    @field_validator("days")
    @classmethod
    def _days(cls, v):
        if any(d < 0 or d > 6 for d in v):
            raise ValueError("days must be 0 (Mon) to 6 (Sun)")
        return sorted(set(v))


class AppointmentIn(BaseModel):
    starts_at: str = Field(pattern=LOCAL_DT)
    duration_min: int | None = Field(None, ge=5, le=240)
    kind: AppointmentKind = "consultation"
    reason: str | None = Field(None, max_length=300)
    study_id: str | None = None


class AppointmentUpdate(BaseModel):
    starts_at: str | None = Field(None, pattern=LOCAL_DT)
    duration_min: int | None = Field(None, ge=5, le=240)
    kind: AppointmentKind | None = None
    reason: str | None = Field(None, max_length=300)


class AppointmentStatusIn(BaseModel):
    status: AppointmentStatus
    cancel_reason: str | None = Field(None, max_length=300)


class VitalsIn(BaseModel):
    bp_sys: int | None = Field(None, ge=50, le=260)
    bp_dia: int | None = Field(None, ge=30, le=160)
    pulse: int | None = Field(None, ge=20, le=250)
    temp_c: float | None = Field(None, ge=30, le=45)
    spo2: int | None = Field(None, ge=50, le=100)
    weight_kg: float | None = Field(None, ge=1, le=350)
    height_cm: float | None = Field(None, ge=30, le=250)
    pain_score: int | None = Field(None, ge=0, le=10)


class VisitCreate(BaseModel):
    appointment_id: str | None = None


class VisitIn(BaseModel):
    visit_date: str | None = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    complaint: str | None = None
    history: str | None = None
    examination: str | None = None
    diagnosis: str | None = None
    plan: str | None = None
    patient_advice: str | None = None
    private_note: str | None = None
    vitals: VitalsIn | None = None
    study_ids: list[str] | None = None


class AddendumIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class ExplainIn(BaseModel):
    lang: Literal["en", "kn"] = "en"


class Allergy(BaseModel):
    substance: str = Field(min_length=1, max_length=80)
    reaction: str | None = Field(None, max_length=120)
    severity: Literal["mild", "moderate", "severe"] | None = None


class OtherMedicine(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    dose: str | None = Field(None, max_length=80)
    frequency: str | None = Field(None, max_length=80)


class EmergencyContact(BaseModel):
    name: str | None = Field(None, max_length=120)
    relation: str | None = Field(None, max_length=60)
    phone: str | None = Field(None, max_length=30)


class MedicalIn(BaseModel):
    blood_group: Literal["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] | None = None
    allergies: list[Allergy] = []
    no_known_allergies: bool = False
    conditions: list[str] = []
    surgeries: list[str] = []
    medications: list[OtherMedicine] = []
    emergency_contact: EmergencyContact | None = None


class ContactIn(BaseModel):
    phone: str | None = Field(None, max_length=30)
    address: str | None = Field(None, max_length=300)
    emergency_contact: EmergencyContact | None = None


class RxItem(BaseModel):
    medicine: str = Field(min_length=1, max_length=120)
    strength: str | None = Field(None, max_length=40)
    form: str | None = Field(None, max_length=40)
    dose: str = Field(min_length=1, max_length=60)
    frequency: str = Field(min_length=1, max_length=80)
    duration_days: int | None = Field(None, ge=1, le=365)
    instructions: str | None = Field(None, max_length=200)


class PrescriptionIn(BaseModel):
    visit_id: str | None = None
    items: list[RxItem] = Field(min_length=1, max_length=20)
    notes: str | None = Field(None, max_length=1000)
    acknowledge_warnings: bool = False


class CancelIn(BaseModel):
    reason: str | None = Field(None, max_length=300)


class ReadIn(BaseModel):
    ids: list[str] | None = None


# ====================================================================== helpers
def now_local() -> datetime:
    return datetime.now().replace(second=0, microsecond=0)


def parse_local(s: str) -> datetime:
    try:
        return datetime.fromisoformat(s)
    except ValueError:
        raise HTTPException(400, "Invalid date/time")


def parse_day(s: str) -> date:
    try:
        return date.fromisoformat(s)
    except ValueError:
        raise HTTPException(400, "Invalid date, use YYYY-MM-DD")


def hm(s: str) -> int:
    h, m = s.split(":")
    return int(h) * 60 + int(m)


def doctor_name(doctor_id):
    u = get_store().get("users", doctor_id)
    return u["name"] if u else "Doctor"


def schedule_of(doctor: dict) -> dict:
    return {**DEFAULT_SCHEDULE, **(doctor.get("schedule") or {})}


def conflicts(doctor_id, start: datetime, minutes: int, exclude_id=None):
    end = start + timedelta(minutes=minutes)
    out = []
    for a in get_store().find("appointments", doctor_id=doctor_id):
        if a["id"] == exclude_id or a["status"] not in ACTIVE_APPT or a["starts_at"][:10] != start.date().isoformat():
            continue
        a_start = parse_local(a["starts_at"])
        a_end = a_start + timedelta(minutes=a.get("duration_min") or 20)
        if a_start < end and start < a_end:
            out.append(a)
    return out


def free_slots(doctor: dict, day: date, exclude_id=None) -> list[str]:
    sch = schedule_of(doctor)
    if day.weekday() not in sch["days"] or day.isoformat() in sch.get("off_dates", []):
        return []
    step = sch["slot_min"]
    br = (hm(sch["break_start"]), hm(sch["break_end"])) if sch.get("break_start") and sch.get("break_end") else None
    now = now_local()
    out = []
    t = hm(sch["start"])
    while t + step <= hm(sch["end"]):
        if not (br and t < br[1] and br[0] < t + step):
            start = datetime.combine(day, datetime.min.time()) + timedelta(minutes=t)
            if start > now and not conflicts(doctor["id"], start, step, exclude_id):
                out.append(f"{t // 60:02d}:{t % 60:02d}")
        t += step
    return out


def patient_brief(p) -> dict:
    return {"id": p["id"], "name": p["name"], "age": p.get("age"), "gender": p.get("gender"), "phone": p.get("phone")}


def appt_out(a, patient=None) -> dict:
    start = parse_local(a["starts_at"])
    out = {**a, "ends_at": (start + timedelta(minutes=a.get("duration_min") or 20)).isoformat(timespec="minutes"),
           "kind_label": APPT_KINDS.get(a["kind"], a["kind"]),
           "is_past": start + timedelta(minutes=a.get("duration_min") or 20) < now_local(),
           "doctor_name": doctor_name(a["doctor_id"])}
    if patient:
        out["patient"] = patient_brief(patient)
    return out


def study_brief(st) -> dict:
    f = final_finding(st)
    return {"id": st["id"], "taken_on": st.get("taken_on"), "body_part": st["body_part"],
            "body_part_label": config.BODY_PARTS.get(st["body_part"], st["body_part"]),
            "status": st["status"], "label": f["label"], "has_fracture": f["has_fracture"], "source": f["source"]}


def visit_out(v, user, patient=None, full=True) -> dict:
    out = {k: val for k, val in v.items() if k != "ai_text_cache"}
    if user["role"] == "patient":
        out.pop("private_note", None)
    out["doctor_name"] = doctor_name(v["doctor_id"])
    if patient:
        out["patient"] = patient_brief(patient)
    if full:
        s = get_store()
        studies = [s.get("studies", sid) for sid in v.get("study_ids") or []]
        out["studies"] = [study_brief(st) for st in studies
                          if st and (user["role"] == "doctor" or st["status"] == "reviewed")]
        out["prescriptions"] = [rx_out(rx) for rx in s.find("prescriptions", visit_id=v["id"])]
    return out


def get_visit_for(user, visit_id):
    v, p = get_row_for(user, "visits", visit_id, "Visit")
    if user["role"] == "patient" and v["status"] != "signed":
        raise HTTPException(404, "Visit not found")
    return v, p


def rx_out(rx, patient=None) -> dict:
    out = dict(rx)
    today = date.today().isoformat()
    out["is_current"] = rx["status"] == "active" and (not rx.get("ends_on") or rx["ends_on"] >= today)
    if patient:
        out["patient"] = patient_brief(patient)
    return out


def allergy_warnings(patient, items) -> list[str]:
    allergies = (patient.get("medical") or {}).get("allergies") or []
    warns = []
    for it in items:
        med = (it["medicine"] if isinstance(it, dict) else it.medicine).lower()
        for al in allergies:
            sub = (al.get("substance") or "").strip().lower()
            if len(sub) < 3:
                continue
            fragments = [sub] + ALLERGY_CLASSES.get(sub.removesuffix("s"), [])
            if any(f in med for f in fragments) or (len(med) >= 4 and med.split()[0] in sub):
                warns.append(f"{it['medicine'] if isinstance(it, dict) else it.medicine}: patient is allergic to "
                             f"{al['substance']}" + (f" ({al['reaction']})" if al.get("reaction") else ""))
    return warns


def doc_token(doc_id: str, minutes=120) -> str:
    exp = datetime.now(timezone.utc) + timedelta(minutes=minutes)
    return jwt.encode({"did": doc_id, "exp": exp, "t": "doc"}, config.JWT_SECRET, "HS256")


def doc_out(d) -> dict:
    out = {k: v for k, v in d.items() if k != "file_path"}
    out["category_label"] = DOC_CATEGORIES.get(d["category"], d["category"])
    out["url"] = f"/documents/{d['id']}/file?ft={doc_token(d['id'])}"
    return out


def vitals_history(visits) -> list[dict]:
    rows = [{"date": v["visit_date"], "visit_id": v["id"], **v["vitals"]}
            for v in visits if v.get("vitals") and any(x is not None for x in v["vitals"].values())]
    return sorted(rows, key=lambda r: r["date"], reverse=True)


def by_start(rows, reverse=False):
    return sorted(rows, key=lambda a: a["starts_at"], reverse=reverse)


# ====================================================================== meta + notifications
@router.get("/portal/meta")
def portal_meta():
    return {"appointment_kinds": [{"id": k, "label": v} for k, v in APPT_KINDS.items()],
            "document_categories": [{"id": k, "label": v} for k, v in DOC_CATEGORIES.items()],
            "medicines": MEDICINES, "forms": FORMS, "frequencies": FREQUENCIES,
            "default_schedule": DEFAULT_SCHEDULE, "book_ahead_days": BOOK_AHEAD_DAYS,
            "max_upload_mb": config.MAX_UPLOAD_MB}


@router.get("/notifications")
def list_notifications(user=Depends(current_user)):
    sweep_reminders(user)
    items, unread = recent(user["id"])
    return {"items": items, "unread": unread}


@router.post("/notifications/read")
def read_notifications(body: ReadIn, user=Depends(current_user)):
    mark_read(user["id"], body.ids)
    return {"ok": True}


# ====================================================================== doctor schedule + dashboard
@router.get("/doctor/schedule")
def get_schedule(doctor=Depends(require_doctor)):
    return schedule_of(doctor)


@router.put("/doctor/schedule")
def put_schedule(body: ScheduleIn, doctor=Depends(require_doctor)):
    if hm(body.end) <= hm(body.start):
        raise HTTPException(400, "End time must be after start time")
    if (body.break_start is None) != (body.break_end is None):
        raise HTTPException(400, "Give both break start and end, or neither")
    sch = body.model_dump()
    get_store().update("users", doctor["id"], {"schedule": sch})
    return sch


@router.get("/doctor/summary")
def doctor_summary(doctor=Depends(require_doctor)):
    s = get_store()
    today = date.today()
    patients = {p["id"]: p for p in s.find("patients", doctor_id=doctor["id"])}
    appts = s.find("appointments", doctor_id=doctor["id"])
    todays = by_start([a for a in appts if a["starts_at"][:10] == today.isoformat()])
    week = {}
    for i in range(7):
        d = (today + timedelta(days=i)).isoformat()
        week[d] = sum(1 for a in appts if a["starts_at"][:10] == d and a["status"] in ("booked", "checked_in"))
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    uploads = [doc_out(d) | {"patient": patient_brief(patients[d["patient_id"]])}
               for d in s.find("documents", doctor_id=doctor["id"], uploader_role="patient")
               if d["created_at"] >= week_ago and d["patient_id"] in patients]
    drafts = [visit_out(v, doctor, patients.get(v["patient_id"]), full=False)
              for v in s.find("visits", doctor_id=doctor["id"], status="draft")]
    return {
        "today": today.isoformat(),
        "appointments_today": [appt_out(a, patients.get(a["patient_id"])) for a in todays],
        "pending_reviews": len(s.find("studies", doctor_id=doctor["id"], status="pending_review")),
        "draft_visits": sorted(drafts, key=lambda v: v["visit_date"]),
        "week": [{"date": d, "count": c} for d, c in week.items()],
        "patient_uploads": sorted(uploads, key=lambda d: d["created_at"], reverse=True)[:10],
        "patient_count": len(patients),
    }


@router.get("/appointments")
def doctor_appointments(day: str = Query(..., alias="date"), doctor=Depends(require_doctor)):
    d = parse_day(day).isoformat()
    s = get_store()
    patients = {p["id"]: p for p in s.find("patients", doctor_id=doctor["id"])}
    rows = [a for a in s.find("appointments", doctor_id=doctor["id"]) if a["starts_at"][:10] == d]
    return {"date": d, "schedule": schedule_of(doctor), "free_slots": free_slots(doctor, parse_day(d)),
            "appointments": [appt_out(a, patients.get(a["patient_id"])) for a in by_start(rows)]}


# ====================================================================== appointments
@router.get("/patients/{patient_id}/slots")
def slots(patient_id: str, day: str = Query(..., alias="date"), user=Depends(current_user)):
    p = get_patient_for(user, patient_id)
    d = parse_day(day)
    doctor = get_store().get("users", p["doctor_id"])
    if not doctor:
        raise HTTPException(404, "Doctor not found")
    if user["role"] == "patient" and not (date.today() <= d <= date.today() + timedelta(days=BOOK_AHEAD_DAYS)):
        return {"date": d.isoformat(), "slots": [], "slot_min": schedule_of(doctor)["slot_min"]}
    return {"date": d.isoformat(), "slots": free_slots(doctor, d), "slot_min": schedule_of(doctor)["slot_min"],
            "doctor_name": doctor["name"]}


def _check_time(user, doctor, start: datetime, minutes: int, exclude_id=None):
    if user["role"] == "patient":
        if not (date.today() <= start.date() <= date.today() + timedelta(days=BOOK_AHEAD_DAYS)):
            raise HTTPException(400, f"Choose a date within the next {BOOK_AHEAD_DAYS} days")
        if start.strftime("%H:%M") not in free_slots(doctor, start.date(), exclude_id):
            raise HTTPException(409, "That time is no longer free. Please pick another slot.")
    else:
        if start.date() < date.today():
            raise HTTPException(400, "Cannot book an appointment in the past")
        clash = conflicts(doctor["id"], start, minutes, exclude_id)
        if clash:
            raise HTTPException(409, f"Overlaps another appointment at {clash[0]['starts_at'][11:]}")


@router.post("/patients/{patient_id}/appointments")
def book(patient_id: str, body: AppointmentIn, user=Depends(current_user)):
    p = get_patient_for(user, patient_id)
    s = get_store()
    doctor = s.get("users", p["doctor_id"])
    sch = schedule_of(doctor)
    is_patient = user["role"] == "patient"
    minutes = sch["slot_min"] if is_patient or not body.duration_min else body.duration_min
    if is_patient and body.kind not in ("consultation", "follow_up"):
        raise HTTPException(400, "Patients can book a consultation or a follow-up")
    if body.study_id:
        st = s.get("studies", body.study_id)
        if not st or st["patient_id"] != p["id"]:
            raise HTTPException(400, "Unknown X-ray for this patient")
    start = parse_local(body.starts_at)
    with _booking_lock:
        _check_time(user, doctor, start, minutes)
        if is_patient and any(a["starts_at"][:10] == body.starts_at[:10] and a["status"] == "booked"
                              for a in s.find("appointments", patient_id=p["id"])):
            raise HTTPException(409, "You already have an appointment that day")
        a = s.insert("appointments", {
            "doctor_id": p["doctor_id"], "patient_id": p["id"], "starts_at": body.starts_at,
            "duration_min": minutes, "kind": body.kind, "reason": body.reason, "status": "booked",
            "booked_by": user["role"], "study_id": body.study_id, "visit_id": None, "cancel_reason": None})
    when = f"{start:%d %b %Y, %I:%M %p}"
    if is_patient:
        notify(p["doctor_id"], "appointment", f"New booking: {p['name']}", f"{APPT_KINDS[body.kind]} on {when}",
               f"/doctor/schedule?date={body.starts_at[:10]}")
    else:
        notify_patient(p, "appointment", "Appointment booked", f"{APPT_KINDS[body.kind]} with {doctor['name']} on {when}",
                       "/me/appointments")
    return appt_out(a, p)


@router.put("/appointments/{appt_id}")
def reschedule(appt_id: str, body: AppointmentUpdate, user=Depends(current_user)):
    a, p = get_row_for(user, "appointments", appt_id, "Appointment")
    s = get_store()
    is_patient = user["role"] == "patient"
    if a["status"] != "booked":
        raise HTTPException(409, "Only booked appointments can be changed")
    patch = body.model_dump(exclude_unset=True)
    if is_patient:
        patch = {k: v for k, v in patch.items() if k in ("starts_at", "reason")}
        if parse_local(a["starts_at"]) <= now_local():
            raise HTTPException(409, "This appointment has already started")
    if "starts_at" in patch or "duration_min" in patch:
        start = parse_local(patch.get("starts_at") or a["starts_at"])
        minutes = patch.get("duration_min") or a.get("duration_min") or 20
        with _booking_lock:
            _check_time(user, s.get("users", a["doctor_id"]), start, minutes, exclude_id=a["id"])
            a = s.update("appointments", appt_id, patch)
        moved = f"{start:%d %b %Y, %I:%M %p}"
        if is_patient:
            notify(a["doctor_id"], "appointment", f"Rescheduled: {p['name']}", f"Moved to {moved}",
                   f"/doctor/schedule?date={a['starts_at'][:10]}")
        else:
            notify_patient(p, "appointment", "Appointment moved", f"New time: {moved}", "/me/appointments")
    else:
        a = s.update("appointments", appt_id, patch)
    return appt_out(a, p)


@router.put("/appointments/{appt_id}/status")
def set_status(appt_id: str, body: AppointmentStatusIn, user=Depends(current_user)):
    a, p = get_row_for(user, "appointments", appt_id, "Appointment")
    if user["role"] == "patient":
        if body.status != "cancelled" or a["status"] != "booked":
            raise HTTPException(403, "You can only cancel a booked appointment")
        if parse_local(a["starts_at"]) <= now_local():
            raise HTTPException(409, "This appointment has already started")
    elif a["status"] == "cancelled" and body.status != "booked":
        raise HTTPException(409, "Re-book a cancelled appointment first")
    if a["status"] == "cancelled" and body.status == "booked":
        start = parse_local(a["starts_at"])
        with _booking_lock:
            _check_time(user, get_store().get("users", a["doctor_id"]), start, a.get("duration_min") or 20, a["id"])
    patch = {"status": body.status}
    if body.status == "cancelled":
        patch["cancel_reason"] = body.cancel_reason
    a2 = get_store().update("appointments", appt_id, patch)
    if body.status == "cancelled":
        when = f"{parse_local(a['starts_at']):%d %b, %I:%M %p}"
        if user["role"] == "patient":
            notify(a["doctor_id"], "appointment", f"Cancelled by {p['name']}", f"{when}" +
                   (f" — {body.cancel_reason}" if body.cancel_reason else ""), f"/doctor/schedule?date={a['starts_at'][:10]}")
        else:
            notify_patient(p, "appointment", "Appointment cancelled", f"Your appointment on {when} was cancelled by the clinic." +
                           (f" Reason: {body.cancel_reason}" if body.cancel_reason else ""), "/me/appointments")
    return appt_out(a2, p)


@router.get("/me/appointments")
def my_appointments(patient=Depends(require_patient)):
    s = get_store()
    rows = [appt_out(a, p) for p in my_patient_records(patient) for a in s.find("appointments", patient_id=p["id"])]
    return by_start(rows, reverse=True)


# ====================================================================== visits
@router.post("/patients/{patient_id}/visits")
def create_visit(patient_id: str, body: VisitCreate, doctor=Depends(require_doctor)):
    p = get_patient_for(doctor, patient_id)
    s = get_store()
    appt = None
    if body.appointment_id:
        appt = s.get("appointments", body.appointment_id)
        if not appt or appt["patient_id"] != p["id"]:
            raise HTTPException(400, "Unknown appointment for this patient")
        if appt.get("visit_id"):
            existing = s.get("visits", appt["visit_id"])
            if existing:
                return visit_out(existing, doctor, p)
    vdate = appt["starts_at"][:10] if appt else date.today().isoformat()
    same_day = [st["id"] for st in s.find("studies", patient_id=p["id"]) if st.get("taken_on") == vdate]
    if appt and appt.get("study_id") and appt["study_id"] not in same_day:
        same_day.append(appt["study_id"])
    v = s.insert("visits", {
        "doctor_id": doctor["id"], "patient_id": p["id"], "appointment_id": appt["id"] if appt else None,
        "visit_date": vdate, "status": "draft", "complaint": appt.get("reason") if appt else None,
        "history": None, "examination": None, "diagnosis": None, "plan": None, "patient_advice": None,
        "private_note": None, "vitals": {}, "study_ids": same_day, "addenda": [], "signed_at": None,
        "signed_by": None, "ai_text_cache": {}})
    if appt:
        patch = {"visit_id": v["id"]}
        if appt["status"] == "booked":
            patch["status"] = "checked_in"
        s.update("appointments", appt["id"], patch)
    return visit_out(v, doctor, p)


@router.get("/visits/{visit_id}")
def get_visit(visit_id: str, user=Depends(current_user)):
    v, p = get_visit_for(user, visit_id)
    out = visit_out(v, user, p)
    if user["role"] == "doctor":
        out["all_studies"] = [study_brief(st) for st in sorted(
            get_store().find("studies", patient_id=p["id"]), key=lambda x: x["created_at"], reverse=True)]
        out["allergies"] = (p.get("medical") or {}).get("allergies") or []
    return out


@router.put("/visits/{visit_id}")
def update_visit(visit_id: str, body: VisitIn, doctor=Depends(require_doctor)):
    v, p = get_visit_for(doctor, visit_id)
    if v["status"] != "draft":
        raise HTTPException(409, "A signed visit cannot be changed. Add an addendum instead.")
    patch = body.model_dump(exclude_unset=True)
    if "vitals" in patch:
        patch["vitals"] = {k: val for k, val in (patch["vitals"] or {}).items() if val is not None}
    if "study_ids" in patch:
        valid = {st["id"] for st in get_store().find("studies", patient_id=p["id"])}
        patch["study_ids"] = [x for x in dict.fromkeys(patch["study_ids"] or []) if x in valid]
    patch["ai_text_cache"] = {}
    return visit_out(get_store().update("visits", visit_id, patch), doctor, p)


@router.post("/visits/{visit_id}/sign")
def sign_visit(visit_id: str, doctor=Depends(require_doctor)):
    v, p = get_visit_for(doctor, visit_id)
    if v["status"] == "signed":
        raise HTTPException(409, "Already signed")
    if not (v.get("complaint") or "").strip() and not (v.get("diagnosis") or "").strip():
        raise HTTPException(400, "Write at least the complaint or the diagnosis before signing")
    v = get_store().update("visits", visit_id, {"status": "signed", "signed_at": now_iso(), "signed_by": doctor["name"]})
    if v.get("appointment_id"):
        a = get_store().get("appointments", v["appointment_id"])
        if a and a["status"] in ("booked", "checked_in"):
            get_store().update("appointments", a["id"], {"status": "completed"})
    notify_patient(p, "visit", "Visit summary ready", f"{doctor['name']} has written up your visit of {v['visit_date']}.",
                   f"/me/visits/{v['id']}")
    return visit_out(v, doctor, p)


@router.post("/visits/{visit_id}/addendum")
def add_addendum(visit_id: str, body: AddendumIn, doctor=Depends(require_doctor)):
    v, p = get_visit_for(doctor, visit_id)
    if v["status"] != "signed":
        raise HTTPException(409, "Edit the draft directly; addenda are for signed visits")
    addenda = [*(v.get("addenda") or []), {"text": body.text.strip(), "at": now_iso(), "by": doctor["name"]}]
    v = get_store().update("visits", visit_id, {"addenda": addenda, "ai_text_cache": {}})
    notify_patient(p, "visit", "Your visit summary was updated", f"{doctor['name']} added a note to your visit of {v['visit_date']}.",
                   f"/me/visits/{v['id']}")
    return visit_out(v, doctor, p)


@router.delete("/visits/{visit_id}")
def delete_visit(visit_id: str, doctor=Depends(require_doctor)):
    v, _ = get_visit_for(doctor, visit_id)
    if v["status"] != "draft":
        raise HTTPException(409, "Signed visits are part of the medical record and cannot be deleted")
    s = get_store()
    if v.get("appointment_id"):
        a = s.get("appointments", v["appointment_id"])
        if a and a.get("visit_id") == v["id"]:
            s.update("appointments", a["id"], {"visit_id": None})
    s.delete("visits", visit_id)
    return {"ok": True}


def visit_text(v) -> str:
    s = get_store()
    lines = [f"Visit date: {v['visit_date']}"]
    for key, label in (("complaint", "Reason for visit"), ("examination", "Examination"),
                       ("diagnosis", "Doctor's diagnosis"), ("plan", "Plan"), ("patient_advice", "Advice for the patient")):
        if (v.get(key) or "").strip():
            lines.append(f"{label}: {v[key].strip()}")
    for sid in v.get("study_ids") or []:
        st = s.get("studies", sid)
        if st and st["status"] == "reviewed":
            lines.append(f"X-ray ({config.BODY_PARTS.get(st['body_part'])}), confirmed by the doctor: {final_finding(st)['label']}")
    for ad in v.get("addenda") or []:
        lines.append(f"Later note from the doctor: {ad['text']}")
    if s.find("prescriptions", visit_id=v["id"], status="active"):
        lines.append("Medicines: a prescription was given (see prescription).")
    return "\n".join(lines)


@router.post("/visits/{visit_id}/explain")
def explain_visit(visit_id: str, body: ExplainIn, user=Depends(current_user)):
    v, _ = get_visit_for(user, visit_id)
    result, new_cache = gemini_service.explain(visit_text(v), body.lang, v.get("ai_text_cache") or {}, "visit")
    if result["source"] == "gemini" and not result["cached"]:
        get_store().update("visits", visit_id, {"ai_text_cache": new_cache})
    return result


@router.get("/me/visits")
def my_visits(patient=Depends(require_patient)):
    s = get_store()
    rows = [visit_out(v, patient, p, full=False) for p in my_patient_records(patient)
            for v in s.find("visits", patient_id=p["id"], status="signed")]
    return sorted(rows, key=lambda v: (v["visit_date"], v["created_at"]), reverse=True)


# ====================================================================== medical record
@router.put("/patients/{patient_id}/medical")
def save_medical(patient_id: str, body: MedicalIn, doctor=Depends(require_doctor)):
    p = get_patient_for(doctor, patient_id)
    medical = {**(p.get("medical") or {}), **body.model_dump()}
    if medical["allergies"]:
        medical["no_known_allergies"] = False
    medical["updated_by"] = doctor["name"]
    medical["updated_at"] = now_iso()
    return get_store().update("patients", patient_id, {"medical": medical})


@router.get("/patients/{patient_id}/chart")
def chart(patient_id: str, doctor=Depends(require_doctor)):
    """Everything besides X-rays for the doctor's patient page."""
    p = get_patient_for(doctor, patient_id)
    s = get_store()
    visits = sorted(s.find("visits", patient_id=p["id"]), key=lambda v: (v["visit_date"], v["created_at"]), reverse=True)
    rxs = sorted(s.find("prescriptions", patient_id=p["id"]), key=lambda r: r["created_at"], reverse=True)
    docs = sorted(s.find("documents", patient_id=p["id"]), key=lambda d: d["created_at"], reverse=True)
    return {
        "medical": p.get("medical") or {},
        "address": p.get("address"),
        "appointments": [appt_out(a) for a in by_start(s.find("appointments", patient_id=p["id"]), reverse=True)],
        "visits": [visit_out(v, doctor, full=False) for v in visits],
        "prescriptions": [rx_out(r) for r in rxs],
        "documents": [doc_out(d) for d in docs],
        "vitals": vitals_history([v for v in visits]),
    }


@router.put("/me/contact")
def update_contact(body: ContactIn, patient=Depends(require_patient)):
    s = get_store()
    data = body.model_dump(exclude_unset=True)
    for p in my_patient_records(patient):
        patch = {k: data[k] for k in ("phone", "address") if k in data}
        if "emergency_contact" in data:
            patch["medical"] = {**(p.get("medical") or {}), "emergency_contact": data["emergency_contact"]}
        if patch:
            s.update("patients", p["id"], patch)
    return my_record(patient)


@router.get("/me/record")
def my_record(patient=Depends(require_patient)):
    s = get_store()
    out = []
    for p in my_patient_records(patient):
        visits = s.find("visits", patient_id=p["id"], status="signed")
        docs = sorted(s.find("documents", patient_id=p["id"]), key=lambda d: d["created_at"], reverse=True)
        rxs = [rx_out(r) for r in s.find("prescriptions", patient_id=p["id"])]
        out.append({
            "id": p["id"], "name": p["name"], "age": p.get("age"), "gender": p.get("gender"),
            "phone": p.get("phone"), "email": p.get("email"), "address": p.get("address"),
            "doctor_name": doctor_name(p["doctor_id"]), "medical": p.get("medical") or {},
            "vitals": vitals_history(visits), "documents": [doc_out(d) for d in docs],
            "current_medicines": [{**it, "issued_on": r["issued_on"], "ends_on": r.get("ends_on")}
                                  for r in rxs if r["is_current"] for it in r["items"]],
        })
    return {"records": out}


@router.get("/me/overview")
def my_overview(patient=Depends(require_patient)):
    s = get_store()
    records = my_patient_records(patient)
    now = now_local().isoformat(timespec="minutes")
    upcoming, visits, rxs = [], [], []
    for p in records:
        upcoming += [appt_out(a, p) for a in s.find("appointments", patient_id=p["id"], status="booked") if a["starts_at"] >= now]
        visits += s.find("visits", patient_id=p["id"], status="signed")
        rxs += [rx_out(r) for r in s.find("prescriptions", patient_id=p["id"], status="active")]
    visits.sort(key=lambda v: (v["visit_date"], v["created_at"]), reverse=True)
    return {
        "records": [{"id": p["id"], "doctor_id": p["doctor_id"], "doctor_name": doctor_name(p["doctor_id"])} for p in records],
        "upcoming": by_start(upcoming),
        "latest_visit": visit_out(visits[0], patient, full=False) if visits else None,
        "current_prescriptions": [r for r in rxs if r["is_current"]],
    }


# ====================================================================== prescriptions
@router.post("/patients/{patient_id}/prescriptions")
def create_prescription(patient_id: str, body: PrescriptionIn, doctor=Depends(require_doctor)):
    p = get_patient_for(doctor, patient_id)
    s = get_store()
    if body.visit_id:
        v = s.get("visits", body.visit_id)
        if not v or v["patient_id"] != p["id"]:
            raise HTTPException(400, "Unknown visit for this patient")
    warns = allergy_warnings(p, body.items)
    if warns and not body.acknowledge_warnings:
        raise HTTPException(409, "Allergy warning — " + "; ".join(warns))
    issued = date.today()
    days = [it.duration_days for it in body.items if it.duration_days]
    rx = s.insert("prescriptions", {
        "doctor_id": doctor["id"], "patient_id": p["id"], "visit_id": body.visit_id,
        "items": [it.model_dump() for it in body.items], "notes": body.notes, "status": "active",
        "issued_on": issued.isoformat(), "ends_on": (issued + timedelta(days=max(days) - 1)).isoformat() if days else None,
        "doctor_name": doctor["name"], "cancel_reason": None, "allergy_warnings": warns or None})
    notify_patient(p, "prescription", "New prescription", f"{doctor['name']} prescribed {len(body.items)} medicine(s).",
                   f"/prescriptions/{rx['id']}")
    return rx_out(rx, p)


@router.get("/prescriptions/{rx_id}")
def get_prescription(rx_id: str, user=Depends(current_user)):
    rx, p = get_row_for(user, "prescriptions", rx_id, "Prescription")
    out = rx_out(rx, p)
    out["allergies"] = (p.get("medical") or {}).get("allergies") or []
    out["no_known_allergies"] = (p.get("medical") or {}).get("no_known_allergies", False)
    if rx.get("visit_id"):
        v = get_store().get("visits", rx["visit_id"])
        if v and (user["role"] == "doctor" or v["status"] == "signed"):
            out["diagnosis"] = v.get("diagnosis")
    return out


@router.put("/prescriptions/{rx_id}/cancel")
def cancel_prescription(rx_id: str, body: CancelIn, doctor=Depends(require_doctor)):
    rx, p = get_row_for(doctor, "prescriptions", rx_id, "Prescription")
    if rx["status"] == "cancelled":
        raise HTTPException(409, "Already cancelled")
    rx = get_store().update("prescriptions", rx_id, {"status": "cancelled", "cancel_reason": body.reason})
    notify_patient(p, "prescription", "Prescription stopped",
                   f"{doctor['name']} cancelled your prescription of {rx['issued_on']}." +
                   (f" Reason: {body.reason}" if body.reason else ""), f"/prescriptions/{rx_id}")
    return rx_out(rx, p)


@router.get("/me/prescriptions")
def my_prescriptions(patient=Depends(require_patient)):
    s = get_store()
    rows = [rx_out(r) for p in my_patient_records(patient) for r in s.find("prescriptions", patient_id=p["id"])]
    return sorted(rows, key=lambda r: r["created_at"], reverse=True)


# ====================================================================== documents
@router.post("/patients/{patient_id}/documents")
async def upload_document(patient_id: str, file: UploadFile = File(...), category: DocCategory = Form(...),
                          title: str = Form(..., min_length=1, max_length=120), doc_date: str | None = Form(None),
                          notes: str | None = Form(None, max_length=500), user=Depends(current_user)):
    p = get_patient_for(user, patient_id)
    data = await file.read()
    if len(data) > config.MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"File is larger than {config.MAX_UPLOAD_MB} MB")
    kind = next((ct for ct, (_, magic) in DOC_TYPES.items() if data.startswith(magic)), None)
    if not kind or (kind == "image/webp" and data[8:12] != b"WEBP"):
        raise HTTPException(400, "Please upload a PDF, JPG, PNG or WEBP file")
    if doc_date and not re.match(r"^\d{4}-\d{2}-\d{2}$", doc_date):
        raise HTTPException(400, "Invalid document date")
    s = get_store()
    doc_id = new_id()
    path = f"docs/{p['id']}/{doc_id}.{DOC_TYPES[kind][0]}"
    s.put_file(path, data, kind)
    d = s.insert("documents", {
        "id": doc_id, "patient_id": p["id"], "doctor_id": p["doctor_id"], "uploaded_by": user["id"],
        "uploader_role": user["role"], "uploader_name": user["name"], "category": category, "title": title.strip(),
        "doc_date": doc_date or None, "notes": (notes or "").strip() or None, "file_path": path,
        "content_type": kind, "size_bytes": len(data)})
    if user["role"] == "patient":
        notify(p["doctor_id"], "document", f"{p['name']} uploaded a document", f"{DOC_CATEGORIES[category]}: {d['title']}",
               f"/doctor/patients/{p['id']}?tab=documents")
    else:
        notify_patient(p, "document", "New document in your record", f"{DOC_CATEGORIES[category]}: {d['title']}", "/me/record")
    return doc_out(d)


@router.delete("/documents/{doc_id}")
def delete_document(doc_id: str, user=Depends(current_user)):
    d, _ = get_row_for(user, "documents", doc_id, "Document")
    if d["uploaded_by"] != user["id"]:
        raise HTTPException(403, "Only the person who uploaded a document can delete it")
    s = get_store()
    s.delete("documents", doc_id)
    s.delete_file(d["file_path"])
    return {"ok": True}


@router.get("/documents/{doc_id}/file")
def document_file(doc_id: str, ft: str = Query(...)):
    try:
        claims = jwt.decode(ft, config.JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Link expired, reload the page")
    if claims.get("t") != "doc" or claims.get("did") != doc_id:
        raise HTTPException(403, "Invalid link")
    d = get_store().get("documents", doc_id)
    data = get_store().get_file(d["file_path"]) if d else None
    if data is None:
        raise HTTPException(404, "Document not found")
    return Response(data, media_type=d["content_type"],
                    headers={"Cache-Control": "private, max-age=3600",
                             "Content-Disposition": f'inline; filename="{re.sub(r"[^A-Za-z0-9._-]+", "_", d["title"])}.{DOC_TYPES[d["content_type"]][0]}"',
                             "X-Content-Type-Options": "nosniff"})
