"""In-app notifications.

Two sources:
1. Events (result ready, appointment booked, prescription issued, ...) call notify()/notify_patient().
2. Reminders are generated lazily by sweep_reminders() whenever a user opens their
   notifications, so no background scheduler is needed. A dedupe_key stops repeats.

Email / SMS / WhatsApp delivery is out of scope for Phase 1. Add it later inside notify().
"""
from datetime import date, datetime, timedelta

from store import get_store, now_iso


def notify(user_id, kind, title, body=None, link=None, dedupe_key=None):
    if not user_id:
        return None
    s = get_store()
    if dedupe_key and s.find("notifications", user_id=user_id, dedupe_key=dedupe_key):
        return None
    return s.insert("notifications", {"user_id": user_id, "kind": kind, "title": title, "body": body,
                                      "link": link, "dedupe_key": dedupe_key, "read_at": None})


def notify_patient(patient_row, kind, title, body=None, link=None, dedupe_key=None):
    """Notify the login linked to a patient record (if the patient has one)."""
    return notify(patient_row.get("user_id"), kind, title, body, link, dedupe_key)


def _parse_local(s):
    try:
        return datetime.fromisoformat(s)
    except (TypeError, ValueError):
        return None


def sweep_reminders(user):
    s = get_store()
    today = date.today()
    if user["role"] == "patient":
        _patient_reminders(s, user, today)
    else:
        _doctor_reminders(s, user, today)


def _patient_reminders(s, user, today):
    uid = user["id"]
    for p in s.find("patients", user_id=uid):
        appts = s.find("appointments", patient_id=p["id"])
        booked_dates = {a["starts_at"][:10] for a in appts if a["status"] in ("booked", "checked_in")}

        # appointment today / tomorrow
        for a in appts:
            when = _parse_local(a["starts_at"])
            if a["status"] != "booked" or not when:
                continue
            delta = (when.date() - today).days
            if delta in (0, 1):
                day = "today" if delta == 0 else "tomorrow"
                notify(uid, "reminder", f"Appointment {day} at {when:%I:%M %p}".replace(" 0", " "),
                       a.get("reason") or "Clinic visit", "/me/appointments",
                       f"appt:{a['id']}:{a['starts_at']}")

        for st in s.find("studies", patient_id=p["id"], status="reviewed"):
            # follow-up due soon and not yet booked
            fu = st.get("followup") or {}
            due = fu.get("due_date")
            if due:
                try:
                    d = (date.fromisoformat(due) - today).days
                except ValueError:
                    d = None
                if d is not None and 0 <= d <= 3 and due not in booked_dates and not any(
                        a.get("study_id") == st["id"] and a["status"] in ("booked", "checked_in") for a in appts):
                    notify(uid, "reminder", "Follow-up visit due soon",
                           f"{fu.get('note') or 'Your doctor asked to see you again'} on {due}. Book a time.",
                           f"/me/appointments?book={due}&study={st['id']}", f"fu:{st['id']}:{due}")
            # daily care checklist (recent results only)
            plan = st.get("care_plan") or {}
            try:
                age = (today - date.fromisoformat(str(st.get("taken_on") or st["created_at"])[:10])).days
            except ValueError:
                age = 999
            if plan.get("daily") and age <= 42 and datetime.now().hour >= 17:
                done = (st.get("checklist") or {}).get(today.isoformat(), [])
                if len(done) < len(plan["daily"]):
                    notify(uid, "reminder", "Today's care checklist",
                           f"{len(done)} of {len(plan['daily'])} done. Tick off what you have done today.",
                           f"/me/studies/{st['id']}", f"care:{st['id']}:{today.isoformat()}")

        # medicine course ending
        for rx in s.find("prescriptions", patient_id=p["id"], status="active"):
            if not rx.get("ends_on"):
                continue
            try:
                left = (date.fromisoformat(rx["ends_on"]) - today).days
            except ValueError:
                continue
            if 0 <= left <= 2:
                notify(uid, "reminder", "Medicine course ending soon",
                       f"Your prescription from {rx['issued_on']} ends on {rx['ends_on']}. "
                       "Ask your doctor before stopping or continuing.",
                       f"/me/medicines", f"rx:{rx['id']}:ending")


def _doctor_reminders(s, user, today):
    uid = user["id"]
    todays = [a for a in s.find("appointments", doctor_id=uid)
              if a["starts_at"][:10] == today.isoformat() and a["status"] in ("booked", "checked_in")]
    if todays:
        notify(uid, "reminder", f"{len(todays)} appointment(s) today", "Open the schedule to see them.",
               "/doctor/schedule", f"day:{today.isoformat()}")
    for v in s.find("visits", doctor_id=uid, status="draft"):
        try:
            old = (today - date.fromisoformat(v["visit_date"])).days
        except ValueError:
            continue
        if old >= 1:
            notify(uid, "reminder", "Unsigned visit note", f"A visit note from {v['visit_date']} is still a draft.",
                   f"/doctor/visits/{v['id']}", f"draft:{v['id']}")


def mark_read(user_id, ids=None):
    s = get_store()
    for n in s.find("notifications", user_id=user_id):
        if n.get("read_at") is None and (ids is None or n["id"] in ids):
            s.update("notifications", n["id"], {"read_at": now_iso()})


def recent(user_id, limit=40):
    rows = get_store().find("notifications", user_id=user_id)
    rows.sort(key=lambda n: n["created_at"], reverse=True)
    cutoff = (datetime.now() - timedelta(days=60)).isoformat()
    rows = [n for n in rows if n.get("read_at") is None or n["created_at"] >= cutoff]
    return rows[:limit], sum(1 for n in rows if n.get("read_at") is None)
