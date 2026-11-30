"""DTL-XRay API — bone X-ray fracture review and patient care."""
import logging
import threading
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal

import jwt
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

import config
import gemini_service
from auth import (create_token, current_user, hash_password, public_user, require_doctor,
                  require_patient, verify_password)
from care_templates import care_plan_text, care_template
from inference import analyzer, decode_image, encode_jpg, heat_to_rgba_png, overlay
from store import get_store, now_iso

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("dtl.api")

app = FastAPI(title="DTL-XRay API", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])

BodyPart = Literal["wrist", "elbow", "shoulder"]
EmailStr = Annotated[str, Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)]
IMAGE_KINDS = {"original": "image_path", "heatmap": "heatmap_path", "overlay": "overlay_path"}


@app.on_event("startup")
def _startup():
    get_store()
    threading.Thread(target=analyzer.load, daemon=True).start()


# ====================================================================== schemas
class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    name: str = Field(min_length=1, max_length=120)
    role: Literal["doctor", "patient"] = "patient"


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class PatientIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    age: int | None = Field(default=None, ge=0, le=130)
    gender: str | None = None
    phone: str | None = None
    email: EmailStr | None = None
    notes: str | None = None
    password: str | None = Field(default=None, min_length=6)  # create patient login now (optional)


class PatientUpdate(BaseModel):
    name: str | None = None
    age: int | None = Field(default=None, ge=0, le=130)
    gender: str | None = None
    phone: str | None = None
    notes: str | None = None


class AccountIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)


class ReviewIn(BaseModel):
    decision: Literal["confirmed", "edited", "rejected"]
    has_fracture: bool
    label: str | None = None
    notes: str | None = None


class AnnotationsIn(BaseModel):
    shapes: list[dict]


class CarePlanIn(BaseModel):
    summary: str | None = None
    daily: list[str] = []
    avoid: list[str] = []
    movement: list[str] = []
    red_flags: list[str] = []
    note: str | None = None
    approve: bool = False


class FollowupIn(BaseModel):
    due_date: str | None = None  # YYYY-MM-DD
    note: str | None = None


class ChecklistIn(BaseModel):
    day: str  # YYYY-MM-DD
    done: list[int]


class ExplainIn(BaseModel):
    lang: Literal["en", "kn"] = "en"


# ====================================================================== helpers
def norm_email(e: str | None) -> str | None:
    return e.strip().lower() if e else None


def user_by_email(email: str):
    rows = get_store().find("users", email=norm_email(email))
    return rows[0] if rows else None


def create_user(email, password, name, role):
    if user_by_email(email):
        raise HTTPException(409, "An account with this email already exists")
    return get_store().insert("users", {"email": norm_email(email), "password_hash": hash_password(password),
                                        "name": name.strip(), "role": role})


def link_patient_records(user):
    """Attach any doctor-created patient records with this email to the patient user."""
    s = get_store()
    for p in s.find("patients", email=user["email"]):
        if not p.get("user_id"):
            s.update("patients", p["id"], {"user_id": user["id"]})


def get_patient_for(user, patient_id):
    p = get_store().get("patients", patient_id)
    if not p:
        raise HTTPException(404, "Patient not found")
    if user["role"] == "doctor" and p["doctor_id"] == user["id"]:
        return p
    if user["role"] == "patient" and p.get("user_id") == user["id"]:
        return p
    raise HTTPException(404, "Patient not found")


def get_study_for(user, study_id):
    st = get_store().get("studies", study_id)
    if not st:
        raise HTTPException(404, "Study not found")
    patient = get_patient_for(user, st["patient_id"])
    if user["role"] == "patient" and st["status"] != "reviewed":
        raise HTTPException(404, "Study not found")
    return st, patient


def final_finding(st) -> dict:
    """The finding to show: doctor's review if present, else the AI suggestion."""
    ai = st.get("ai_finding") or {}
    rv = st.get("review")
    if rv and rv.get("decision"):
        return {"source": "doctor", "has_fracture": rv["has_fracture"], "label": rv["label"],
                "notes": rv.get("notes"), "decision": rv["decision"], "ai": ai}
    return {"source": "ai", "has_fracture": ai.get("has_fracture"), "label": ai.get("label"),
            "band": ai.get("band"), "ai": ai}


def file_token(study_id: str, kind: str, minutes=120) -> str:
    exp = datetime.now(timezone.utc) + timedelta(minutes=minutes)
    return jwt.encode({"sid": study_id, "k": kind, "exp": exp, "t": "file"}, config.JWT_SECRET, "HS256")


def study_out(st, patient=None, for_role="doctor") -> dict:
    out = {k: v for k, v in st.items() if not k.endswith("_path") and k != "ai_text_cache"}
    out["finding"] = final_finding(st)
    out["image_urls"] = {k: f"/files/{st['id']}/{k}?ft={file_token(st['id'], k)}"
                         for k, attr in IMAGE_KINDS.items() if st.get(attr)}
    out["body_part_label"] = config.BODY_PARTS.get(st["body_part"], st["body_part"])
    if patient:
        out["patient"] = {"id": patient["id"], "name": patient["name"], "age": patient.get("age"),
                          "gender": patient.get("gender")}
    if for_role == "patient":
        out.pop("clinical_note", None)
    return out


def run_ai(img_rgb, body_part, study_id):
    """Run model, store heatmap + overlay, return (finding, paths)."""
    try:
        finding, heat = analyzer.analyze(img_rgb, body_part)
    except RuntimeError as e:
        raise HTTPException(503, str(e))
    s = get_store()
    paths = {"heatmap_path": None, "overlay_path": None}
    if finding["has_fracture"]:
        paths["heatmap_path"] = f"{study_id}/heatmap.png"
        paths["overlay_path"] = f"{study_id}/overlay.jpg"
        s.put_file(paths["heatmap_path"], heat_to_rgba_png(heat), "image/png")
        s.put_file(paths["overlay_path"], encode_jpg(overlay(img_rgb, heat)), "image/jpeg")
    finding["analyzed_at"] = now_iso()
    return finding, paths


# ====================================================================== meta
@app.get("/health")
def health():
    return {"ok": True}


@app.get("/meta")
def meta():
    return {
        "body_parts": [{"id": k, "label": v} for k, v in config.BODY_PARTS.items()],
        "ai": analyzer.status(),
        "gemini": {"configured": gemini_service.is_configured(), **gemini_service.usage()},
        "store": get_store().kind,
        "languages": [{"id": "en", "label": "English"}, {"id": "kn", "label": "ಕನ್ನಡ"}],
    }


# ====================================================================== auth
@app.post("/auth/register")
def register(body: RegisterIn):
    if body.role == "doctor" and not config.ALLOW_DOCTOR_SIGNUP:
        raise HTTPException(403, "Doctor sign-up is disabled")
    user = create_user(body.email, body.password, body.name, body.role)
    if user["role"] == "patient":
        link_patient_records(user)
    return {"token": create_token(user), "user": public_user(user)}


@app.post("/auth/login")
def login(body: LoginIn):
    user = user_by_email(body.email)
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(401, "Wrong email or password")
    if user["role"] == "patient":
        link_patient_records(user)
    return {"token": create_token(user), "user": public_user(user)}


@app.get("/auth/me")
def me(user=Depends(current_user)):
    return public_user(user)


# ====================================================================== patients (doctor)
@app.get("/patients")
def list_patients(doctor=Depends(require_doctor)):
    s = get_store()
    out = []
    for p in s.find("patients", doctor_id=doctor["id"]):
        studies = s.find("studies", patient_id=p["id"])
        latest = max(studies, key=lambda x: x["created_at"], default=None)
        out.append({**p, "study_count": len(studies),
                    "pending_count": sum(st["status"] == "pending_review" for st in studies),
                    "has_login": bool(p.get("user_id")),
                    "last_study_at": latest["created_at"] if latest else None})
    return sorted(out, key=lambda p: p.get("last_study_at") or p["created_at"], reverse=True)


@app.post("/patients")
def create_patient(body: PatientIn, doctor=Depends(require_doctor)):
    email = norm_email(body.email)
    user_id = None
    if email:
        existing = user_by_email(email)
        if existing:
            if existing["role"] != "patient":
                raise HTTPException(409, "That email belongs to a doctor account")
            user_id = existing["id"]
        elif body.password:
            user_id = create_user(email, body.password, body.name, "patient")["id"]
    elif body.password:
        raise HTTPException(400, "An email is needed to create a patient login")
    data = body.model_dump(exclude={"password"})
    return get_store().insert("patients", {**data, "email": email, "doctor_id": doctor["id"], "user_id": user_id})


@app.get("/patients/{patient_id}")
def get_patient(patient_id: str, doctor=Depends(require_doctor)):
    p = get_patient_for(doctor, patient_id)
    studies = sorted(get_store().find("studies", patient_id=p["id"]), key=lambda x: x["created_at"], reverse=True)
    return {**p, "has_login": bool(p.get("user_id")), "studies": [study_out(st) for st in studies]}


@app.put("/patients/{patient_id}")
def update_patient(patient_id: str, body: PatientUpdate, doctor=Depends(require_doctor)):
    get_patient_for(doctor, patient_id)
    return get_store().update("patients", patient_id, body.model_dump(exclude_unset=True))


@app.post("/patients/{patient_id}/account")
def create_patient_account(patient_id: str, body: AccountIn, doctor=Depends(require_doctor)):
    p = get_patient_for(doctor, patient_id)
    if p.get("user_id"):
        raise HTTPException(409, "This patient already has a login")
    user = create_user(body.email, body.password, p["name"], "patient")
    return get_store().update("patients", patient_id, {"user_id": user["id"], "email": user["email"]})


# ====================================================================== studies
@app.post("/patients/{patient_id}/studies")
async def upload_study(patient_id: str, body_part: BodyPart = Form(...), file: UploadFile = File(...),
                       taken_on: str | None = Form(None), clinical_note: str | None = Form(None),
                       doctor=Depends(require_doctor)):
    p = get_patient_for(doctor, patient_id)
    data = await file.read()
    if len(data) > config.MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"File is larger than {config.MAX_UPLOAD_MB} MB")
    try:
        img = decode_image(data)
    except ValueError as e:
        raise HTTPException(400, str(e))
    s = get_store()
    st = s.insert("studies", {"patient_id": p["id"], "doctor_id": doctor["id"], "body_part": body_part,
                              "taken_on": taken_on or datetime.now().date().isoformat(),
                              "clinical_note": clinical_note, "status": "pending_review",
                              "annotations": [], "review": None, "followup": None,
                              "checklist": {}, "ai_text_cache": {}})
    image_path = f"{st['id']}/original.jpg"
    s.put_file(image_path, encode_jpg(img, 95), "image/jpeg")
    finding, paths = run_ai(img, body_part, st["id"])
    st = s.update("studies", st["id"], {"image_path": image_path, **paths, "ai_finding": finding,
                                        "care_plan": care_template(body_part, finding["has_fracture"])})
    return study_out(st, p)


@app.get("/studies/queue")
def queue(doctor=Depends(require_doctor)):
    s = get_store()
    pending = s.find("studies", doctor_id=doctor["id"], status="pending_review")
    patients = {p["id"]: p for p in s.find("patients", doctor_id=doctor["id"])}
    pending.sort(key=lambda st: (not (st.get("ai_finding") or {}).get("has_fracture"),
                                 -((st.get("ai_finding") or {}).get("score") or 0), st["created_at"]))
    return [study_out(st, patients.get(st["patient_id"])) for st in pending]


@app.get("/studies/{study_id}")
def get_study(study_id: str, user=Depends(current_user)):
    st, p = get_study_for(user, study_id)
    return study_out(st, p, user["role"])


@app.delete("/studies/{study_id}")
def delete_study(study_id: str, doctor=Depends(require_doctor)):
    get_study_for(doctor, study_id)
    get_store().delete("studies", study_id)
    return {"ok": True}


@app.get("/studies/{study_id}/priors")
def priors(study_id: str, user=Depends(current_user)):
    st, p = get_study_for(user, study_id)
    rows = [x for x in get_store().find("studies", patient_id=p["id"], body_part=st["body_part"])
            if x["id"] != st["id"] and (x.get("taken_on") or "", x["created_at"]) <= (st.get("taken_on") or "", st["created_at"])]
    if user["role"] == "patient":
        rows = [x for x in rows if x["status"] == "reviewed"]
    rows.sort(key=lambda x: (x.get("taken_on") or "", x["created_at"]), reverse=True)
    return [study_out(x, p, user["role"]) for x in rows]


@app.post("/studies/{study_id}/reanalyze")
def reanalyze(study_id: str, doctor=Depends(require_doctor)):
    st, p = get_study_for(doctor, study_id)
    return study_out(_reanalyze(st), p)


@app.post("/studies/reanalyze-demo")
def reanalyze_demo(doctor=Depends(require_doctor)):
    """After adding the real model: re-run AI on every study that has a DEMO result."""
    if analyzer.mode != "model":
        raise HTTPException(409, "Real model is not loaded yet")
    done = 0
    for st in get_store().find("studies", doctor_id=doctor["id"]):
        if (st.get("ai_finding") or {}).get("demo"):
            _reanalyze(st)
            done += 1
    return {"reanalyzed": done}


def _reanalyze(st):
    s = get_store()
    raw = s.get_file(st["image_path"])
    if raw is None:
        raise HTTPException(404, "Original image missing")
    img = decode_image(raw)
    finding, paths = run_ai(img, st["body_part"], st["id"])
    patch = {"ai_finding": finding, **paths, "ai_text_cache": {}}
    plan = st.get("care_plan") or {}
    if not plan.get("edited") and not st.get("review"):
        patch["care_plan"] = care_template(st["body_part"], finding["has_fracture"])
    return s.update("studies", st["id"], patch)


@app.put("/studies/{study_id}/review")
def review(study_id: str, body: ReviewIn, doctor=Depends(require_doctor)):
    st, p = get_study_for(doctor, study_id)
    ai = st.get("ai_finding") or {}
    part = config.BODY_PARTS.get(st["body_part"], st["body_part"])
    label = body.label or (f"Fracture — {part}" if body.has_fracture else f"No fracture seen — {part}")
    rv = {**body.model_dump(), "label": label, "reviewed_by": doctor["id"],
          "reviewer_name": doctor["name"], "reviewed_at": now_iso(),
          "agrees_with_ai": body.has_fracture == bool(ai.get("has_fracture"))}
    patch = {"review": rv, "status": "reviewed", "ai_text_cache": {}}
    plan = st.get("care_plan") or {}
    if not plan.get("edited") and body.has_fracture != bool(ai.get("has_fracture")):
        patch["care_plan"] = care_template(st["body_part"], body.has_fracture)
    return study_out(get_store().update("studies", study_id, patch), p)


@app.put("/studies/{study_id}/reopen")
def reopen(study_id: str, doctor=Depends(require_doctor)):
    st, p = get_study_for(doctor, study_id)
    return study_out(get_store().update("studies", study_id, {"status": "pending_review"}), p)


@app.put("/studies/{study_id}/annotations")
def save_annotations(study_id: str, body: AnnotationsIn, doctor=Depends(require_doctor)):
    st, p = get_study_for(doctor, study_id)
    return study_out(get_store().update("studies", study_id, {"annotations": body.shapes}), p)


@app.put("/studies/{study_id}/care-plan")
def save_care_plan(study_id: str, body: CarePlanIn, doctor=Depends(require_doctor)):
    st, p = get_study_for(doctor, study_id)
    old = st.get("care_plan") or {}
    plan = {**old, **body.model_dump(exclude={"approve"}, exclude_unset=True), "edited": True, "source": "doctor"}
    if body.approve:
        plan.update(approved=True, approved_at=now_iso(), approved_by=doctor["name"])
    return study_out(get_store().update("studies", study_id, {"care_plan": plan, "ai_text_cache": {}}), p)


@app.post("/studies/{study_id}/care-plan/reset")
def reset_care_plan(study_id: str, doctor=Depends(require_doctor)):
    st, p = get_study_for(doctor, study_id)
    has = final_finding(st)["has_fracture"]
    return study_out(get_store().update("studies", study_id, {
        "care_plan": care_template(st["body_part"], bool(has)), "ai_text_cache": {}}), p)


@app.put("/studies/{study_id}/followup")
def save_followup(study_id: str, body: FollowupIn, doctor=Depends(require_doctor)):
    st, p = get_study_for(doctor, study_id)
    fu = body.model_dump() if (body.due_date or body.note) else None
    return study_out(get_store().update("studies", study_id, {"followup": fu}), p)


@app.put("/studies/{study_id}/checklist")
def save_checklist(study_id: str, body: ChecklistIn, patient=Depends(require_patient)):
    st, p = get_study_for(patient, study_id)
    checklist = {**(st.get("checklist") or {}), body.day: sorted(set(body.done))}
    return study_out(get_store().update("studies", study_id, {"checklist": checklist}), p, "patient")


@app.post("/studies/{study_id}/explain")
def explain(study_id: str, body: ExplainIn, user=Depends(current_user)):
    st, p = get_study_for(user, study_id)
    f = final_finding(st)
    who = "confirmed by the doctor" if f["source"] == "doctor" else "suggested by AI, not yet confirmed by a doctor"
    content = (f"Body part: {config.BODY_PARTS.get(st['body_part'])}\n"
               f"Finding ({who}): {f['label']}\n"
               + (f"Doctor's note: {f['notes']}\n" if f.get("notes") else "")
               + "\n" + care_plan_text(f["label"], st.get("care_plan") or {}))
    result, new_cache = gemini_service.explain(content, body.lang, st.get("ai_text_cache") or {})
    if result["source"] == "gemini" and not result["cached"]:
        get_store().update("studies", study_id, {"ai_text_cache": new_cache})
    return result


@app.get("/studies/{study_id}/report")
def report(study_id: str, user=Depends(current_user)):
    st, p = get_study_for(user, study_id)
    doctor = get_store().get("users", st["doctor_id"])
    prior = priors(study_id, user)
    return {
        "study": study_out(st, p, user["role"]),
        "patient": {k: p.get(k) for k in ("name", "age", "gender", "phone", "email")},
        "doctor": {"name": doctor["name"] if doctor else None},
        "priors": [{"id": x["id"], "taken_on": x.get("taken_on"), "finding": x["finding"]["label"]}
                   for x in prior],
        "generated_at": now_iso(),
        "disclaimer": "AI suggestions support, and do not replace, a doctor's diagnosis.",
    }


# ====================================================================== patient self-service
@app.get("/me/profile")
def my_profile(patient=Depends(require_patient)):
    records = get_store().find("patients", user_id=patient["id"])
    return {"user": public_user(patient), "records": records}


@app.get("/me/studies")
def my_studies(patient=Depends(require_patient)):
    s = get_store()
    out = []
    for p in s.find("patients", user_id=patient["id"]):
        for st in s.find("studies", patient_id=p["id"], status="reviewed"):
            out.append(study_out(st, p, "patient"))
    return sorted(out, key=lambda x: (x.get("taken_on") or "", x["created_at"]), reverse=True)


# ====================================================================== files
@app.get("/files/{study_id}/{kind}")
def get_file(study_id: str, kind: str, ft: str = Query(...)):
    try:
        claims = jwt.decode(ft, config.JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Link expired, reload the page")
    if claims.get("t") != "file" or claims.get("sid") != study_id or claims.get("k") != kind:
        raise HTTPException(403, "Invalid link")
    st = get_store().get("studies", study_id)
    attr = IMAGE_KINDS.get(kind)
    if not st or not attr or not st.get(attr):
        raise HTTPException(404, "Image not found")
    data = get_store().get_file(st[attr])
    if data is None:
        raise HTTPException(404, "Image not found")
    media = "image/png" if st[attr].endswith(".png") else "image/jpeg"
    return Response(data, media_type=media, headers={"Cache-Control": "private, max-age=3600"})
