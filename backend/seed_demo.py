"""Create demo accounts for local testing / presentation.

Run:  python seed_demo.py
Demo logins (test values only - change for any real deployment):
    Doctor : doctor@dtl-xray.test  /  Doctor@123
    Patient: asha@dtl-xray.test    /  Patient@123
    Patient: ravi@dtl-xray.test    /  Patient@123
"""
from auth import hash_password
from store import get_store

DOCTOR = {"email": "doctor@dtl-xray.test", "password": "Doctor@123", "name": "Dr. Meera Rao"}
PATIENTS = [
    {"email": "asha@dtl-xray.test", "password": "Patient@123", "name": "Asha Kumar", "age": 34, "gender": "Female"},
    {"email": "ravi@dtl-xray.test", "password": "Patient@123", "name": "Ravi Shetty", "age": 58, "gender": "Male"},
]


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
        if not s.find("patients", user_id=u["id"]):
            s.insert("patients", {"doctor_id": doc["id"], "user_id": u["id"], "name": p["name"],
                                  "age": p["age"], "gender": p["gender"], "email": p["email"],
                                  "phone": None, "notes": None})
    print(f"Seeded into '{s.kind}' store: 1 doctor, {len(PATIENTS)} patients")


if __name__ == "__main__":
    main()
