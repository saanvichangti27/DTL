"""Shared access-control helpers: who may see which patient, study or record."""
from fastapi import HTTPException

from store import get_store


def norm_email(e: str | None) -> str | None:
    return e.strip().lower() if e else None


def get_patient_for(user, patient_id):
    """Doctor: own patients. Patient: records linked to their login. Else 404."""
    p = get_store().get("patients", patient_id) if patient_id else None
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


def get_row_for(user, table, row_id, label="Record"):
    """Fetch a patient-scoped row (appointment, visit, ...) if the user may see its patient."""
    row = get_store().get(table, row_id)
    if not row:
        raise HTTPException(404, f"{label} not found")
    try:
        patient = get_patient_for(user, row["patient_id"])
    except HTTPException:
        raise HTTPException(404, f"{label} not found")
    return row, patient


def my_patient_records(user):
    """All patient records linked to a patient login (one per doctor)."""
    return get_store().find("patients", user_id=user["id"])


def final_finding(st) -> dict:
    """The finding to show: doctor's review if present, else the AI suggestion."""
    ai = st.get("ai_finding") or {}
    rv = st.get("review")
    if rv and rv.get("decision"):
        return {"source": "doctor", "has_fracture": rv["has_fracture"], "label": rv["label"],
                "notes": rv.get("notes"), "decision": rv["decision"], "ai": ai}
    return {"source": "ai", "has_fracture": ai.get("has_fracture"), "label": ai.get("label"),
            "band": ai.get("band"), "ai": ai}
