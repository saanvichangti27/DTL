"""Create demo accounts for local testing / presentation.

Run:  python seed_demo.py
Demo logins (test values only - change for any real deployment):
    Doctor : doctor@dtl-xray.test  /  Doctor@123
    Patient: asha@dtl-xray.test    /  Patient@123
    Patient: ravi@dtl-xray.test    /  Patient@123
"""
from datetime import date, datetime, timedelta

from auth import hash_password
from store import get_store

DOCTOR = {"email": "doctor@dtl-xray.test", "password": "Doctor@123", "name": "Dr. Meera Rao"}
PATIENTS = [
    {"email": "asha@dtl-xray.test", "password": "Patient@123", "name": "Asha Kumar", "age": 34, "gender": "Female",
     "medical": {"blood_group": "B+", "allergies": [{"substance": "Penicillin", "reaction": "Skin rash", "severity": "moderate"}],
                 "conditions": [], "surgeries": [], "medications": [],
                 "emergency_contact": {"name": "Kiran Kumar", "relation": "Husband", "phone": "+91 90000 00001"}},
     "appt": (1, "10:00", "follow_up", "Wrist check after fall")},
    {"email": "ravi@dtl-xray.test", "password": "Patient@123", "name": "Ravi Shetty", "age": 58, "gender": "Male",
     "medical": {"blood_group": "O+", "allergies": [], "no_known_allergies": True,
                 "conditions": ["Type 2 diabetes", "High blood pressure"], "surgeries": ["Appendix removal (2009)"],
                 "medications": [{"name": "Metformin", "dose": "500 mg", "frequency": "Twice a day"}],
                 "emergency_contact": {"name": "Shobha Shetty", "relation": "Wife", "phone": "+91 90000 00002"}},
     "appt": (0, "16:00", "consultation", "Shoulder pain for 2 weeks")},
]


def next_clinic_day(offset):
    d = date.today() + timedelta(days=offset)
    while d.weekday() == 6:  # clinic closed on Sunday by default
        d += timedelta(days=1)
    return d


def ensure_user(s, email, password, name, role):
    rows = s.find("users", email=email)
    if rows:
        return rows[0]
    return s.insert("users", {"email": email, "password_hash": hash_password(password), "name": name, "role": role})


def main():
    s = get_store()
    doc = ensure_user(s, DOCTOR["email"], DOCTOR["password"], DOCTOR["name"], "doctor")
    for p in PATIENTS:
        u = ensure_user(s, p["email"], p["password"], p["name"], "patient")
        rows = s.find("patients", user_id=u["id"])
        rec = rows[0] if rows else s.insert("patients", {
            "doctor_id": doc["id"], "user_id": u["id"], "name": p["name"], "age": p["age"], "gender": p["gender"],
            "email": p["email"], "phone": None, "notes": None})
        if not rec.get("medical"):
            s.update("patients", rec["id"], {"medical": p["medical"]})
        if not s.find("appointments", patient_id=rec["id"]):
            offset, hhmm, kind, reason = p["appt"]
            day = next_clinic_day(offset)
            if offset == 0 and datetime.now().strftime("%H:%M") >= hhmm:
                day = next_clinic_day(2)
            s.insert("appointments", {"doctor_id": doc["id"], "patient_id": rec["id"], "starts_at": f"{day}T{hhmm}",
                                      "duration_min": 20, "kind": kind, "reason": reason, "status": "booked",
                                      "booked_by": "doctor", "study_id": None, "visit_id": None, "cancel_reason": None})
    print(f"Seeded into '{s.kind}' store: 1 doctor, {len(PATIENTS)} patients with records and appointments")


if __name__ == "__main__":
    main()
