# DTL-XRay — Clinic & Bone X-Ray Care Portal

**Version 2.0 (Phase 1 portal)** · Doctor–patient management portal with AI-assisted fracture review

> AI suggestions support, and do not replace, a doctor's diagnosis. The app never suggests medicines or doses.

---

## 1. Overview

DTL-XRay started as an AI fracture-review tool for wrist, elbow and shoulder X-rays. Version 2 turns it into a
**complete doctor–patient portal** for a small clinic, and keeps every earlier feature:

- **AI X-ray review (kept):** a YOLOv8 model suggests whether there is a fracture and shows a colour heatmap. The doctor confirms, edits or rejects it, marks up the image, and approves a care plan.
- **Gemini plain-language help (kept and extended):** patients can ask for a simple explanation in English or ಕನ್ನಡ. This now works for **visit notes** as well as X-ray results.
- **New in Phase 1:** appointments and scheduling, visit notes (encounters) with vitals, a medical record (allergies, conditions, emergency contact), prescriptions with allergy checks, a document locker, and in-app notifications with reminders.

| Role | What they do |
|---|---|
| **Doctor** | Runs the day from the **Schedule**, sees patients, writes and signs visit notes, reviews X-rays with AI help, prescribes, keeps the medical record, and shares documents |
| **Patient** (mobile-first) | Books and changes appointments, reads visit notes and X-ray results in simple words, follows the care checklist, sees current medicines, keeps contact details up to date, and uploads old reports |

---

## 2. Scope

### 2.1 In scope (version 2)
| Area | Features |
|---|---|
| Accounts | Email + password, roles `doctor` / `patient`; a doctor creates or links patient logins |
| Scheduling | Working hours, slot length, lunch break, days off; free-slot booking by patients; manual booking by doctors |
| Appointments | Book, move, cancel, check-in, no-show, completed; follow-up booking from an X-ray |
| Visits | Visit notes (complaint → plan), vitals, linked X-rays, draft → **signed** (locked), addenda |
| Medical record | Blood group, allergies, conditions, surgeries, outside medicines, emergency contact; vitals history |
| Prescriptions | Doctor-written, printable; medicine-name autocomplete; **allergy warning**; cancel with a reason |
| Documents | PDF/JPG/PNG upload by doctor or patient (lab reports, outside scans, discharge papers) |
| Notifications | In-app bell; event alerts and automatic reminders |
| X-ray AI | Upload, YOLOv8 finding, EigenCAM heatmap, review, annotations, prior comparison, care plan, checklist, PDF report |
| Gemini | "Explain simply" / ಕನ್ನಡ for X-ray results **and** signed visit notes (cached, with a fallback) |

### 2.2 Out of scope (version 2)
- Email / SMS / WhatsApp delivery (in-app only; there is a hook ready in `notify.py`)
- Video consultations, billing and payments, multi-clinic administration (Phase 2 and 3)
- Medicine or dose suggestions by AI (never)
- PACS / scanner integration

---

## 3. Features in detail

### 3.1 Doctor

| Screen | Features |
|---|---|
| **Schedule** (home) | Today's stats: appointments, X-rays to review, unsigned notes, new patient uploads. Day view with a 7-day strip showing booked counts. For each appointment: **Check in · Start visit · Move · No-show · Cancel · Re-book**. **New appointment** (search for a patient). **Working hours** editor (clinic days, open/close, slot length, break, days off). Side panels list unsigned visit notes and documents uploaded by patients. |
| **X-ray queue** | Studies waiting for review, suspected fractures first (unchanged) |
| **Patients** | List and create patients (unchanged) |
| **Patient chart** | Quick actions: **New visit note · Book appointment · Prescribe · Add document**. Details card (now with address) and next appointment. **Medical record** card with an allergy banner, and an editor. Tabs: **X-rays · Visits · Appointments · Prescriptions · Documents · Vitals**. X-ray upload card. |
| **Visit note** | Vitals (BP, pulse, temperature, SpO₂, weight, height, pain 0–10). Complaint, history, examination, diagnosis, plan, **advice for the patient**, **private note** (doctor only). Link the patient's X-rays. Write a prescription in place. **Save draft → Sign**: a signed note is locked and can only get **addenda**. After signing, a preview of the patient's Gemini explanation. |
| **X-ray review** | Everything from v1, plus a **"Book the follow-up appointment"** button once a follow-up date is set |
| **Prescription** | Printable ℞ page with patient details, allergies, diagnosis and medicines. **Cancel prescription** with a reason. |

### 3.2 Patient (mobile-first, bottom tab bar)

| Tab | Features |
|---|---|
| **Home** | Next appointment (or "Book a visit"), current medicines, last visit, latest X-ray result with today's care checklist, and the follow-up date with a **Book** button |
| **Visits** | Upcoming and past appointments. **Book** by picking a day and a free slot, **Change time**, **Cancel** with an optional reason. |
| **Notes** | Signed visit notes in plain sections ("Why you came", "Diagnosis", "Advice for you"), vitals chips, **Explain simply / ಕನ್ನಡ**, linked X-rays and prescriptions |
| **Medicines** | "Take now" cards (dose, frequency, instructions, days left) and all prescriptions, each printable |
| **Record** | Own details. **Update** phone, address and emergency contact. Read-only medical record, vitals history, and documents with **Upload**. |
| X-ray result | Unchanged from v1: finding, viewer, care checklist, red flags, explain, Kannada |

### 3.3 Notifications and reminders
A bell in the header shows the unread count. It refreshes every 60 seconds and when you change page.

| Event | Who is notified |
|---|---|
| X-ray reviewed ("Your X-ray result is ready") | Patient |
| Appointment booked / moved / cancelled by the clinic | Patient |
| Appointment booked / moved / cancelled by the patient | Doctor |
| Visit note signed, or an addendum added | Patient |
| Prescription issued or cancelled | Patient |
| Document uploaded by the patient / by the doctor | Doctor / patient |

Reminders are created **when the user opens their notifications**, so no background scheduler is needed. A `dedupe_key` makes sure each one appears only once:
- **Patient:** appointment today or tomorrow; follow-up due within 3 days and not yet booked; medicine course ending within 2 days; the day's care checklist not finished (after 5 pm, X-ray results from the last 6 weeks only)
- **Doctor:** "N appointments today", and visit notes still unsigned a day or more later

### 3.4 Labelling and safety rules
- Anything produced by AI shows an **AI-suggested** badge. Anything confirmed or written by the doctor shows **Doctor confirmed**.
- Patients see X-ray results only **after review**, and visit notes only **after signing**.
- **Private notes** are never shown to the patient and never sent to Gemini.
- Signed visit notes and issued prescriptions cannot be edited or deleted. Use an addendum, or cancel and reissue.
- The **allergy check** runs live in the form and again on the server. It matches allergy names and simple drug classes: NSAIDs, penicillins, cephalosporins, sulfa and opioids. Issuing despite a warning requires an explicit tick, and the warning is saved with the prescription.
- Prescriptions carry the line: *"No medicine on this prescription was suggested by AI."*
- When the AI finds nothing, the text is **"No fracture detected by AI"**, never "normal bone".

---

## 4. AI pipeline (unchanged)

| Item | Detail |
|---|---|
| Model | YOLOv8s (Ultralytics), single class `fracture`, 640 × 640, COCO-pretrained start |
| Data | ~12,000 images: Roboflow/Kaggle Bone Fracture Detection (all fracture classes merged) and GRAZPEDWRI-DX (fracture boxes, negatives kept, split by patient) |
| Decision | Image score = highest box confidence. Threshold chosen on the validation set by maximising **F2**. Low / medium / high bands. |
| Heatmap | EigenCAM on neck layers 15/18/21 × a soft Gaussian glow around each box, INFERNO colours, saved as a transparent PNG and an overlay JPG |
| Demo mode | Until `fracture_best.pt` is in `backend/models/`, clearly labelled placeholder results are returned |
| Expected | ~0.5–0.6 mAP@50. Subtle fractures may be missed. Wrist data is mostly paediatric. |

Training: `notebooks/FRACTURE_TRAINING.md` and `notebooks/dtl-fracture-yolo.ipynb` (Kaggle, GPU).

---

## 5. Gemini usage

| Rule | Detail |
|---|---|
| Model | Gemini Flash (`GEMINI_MODEL`, default `gemini-2.5-flash`) |
| When | **Only on a button click**: X-ray "Explain simply", visit "Explain simply", and ಕನ್ನಡ for both |
| Prompts | `xray`: "What this means / What to do every day / Get help right away if". `visit`: "Why you came / What the doctor found / What to do next". |
| What is sent | Clinical text only: finding, care plan, visit complaint / examination / diagnosis / plan / advice / addenda, and reviewed X-ray labels. **No images, no names, no private note, no medicine names.** For medicines the prompt says only "take exactly as written on your prescription". |
| Cache | Stored per record (study or visit), language and content hash. Editing the note clears it. |
| Limits | `GEMINI_DAILY_LIMIT` (150), `GEMINI_MIN_INTERVAL_S` (4 s) |
| Fallback | If Gemini is not configured, is limited or fails, the doctor's own text is shown, so demos never break |

---

## 6. Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18 + Vite + TypeScript + Tailwind CSS 4, lucide icons |
| Backend | FastAPI (Python), Pydantic v2 |
| AI inference | Ultralytics YOLOv8, PyTorch, OpenCV |
| Database / storage | Supabase (Postgres + private Storage bucket), or a local JSON store + folder for offline demos |
| Auth | scrypt password hashing, JWT (Bearer). Images and documents are served through short-lived signed links (2 h). |
| LLM | Google Gemini API (Flash) |
| Training | Kaggle Notebooks (GPU) |

---

## 7. Architecture

```text
 Browser (React, doctor desktop + patient mobile)
   │  JSON over HTTPS, Bearer JWT
   ▼
 FastAPI backend
   ├── main.py          auth, patients, X-ray studies, review, care plan, report, files
   ├── portal.py        schedule, appointments, visits, medical record, prescriptions,
   │                    documents, notifications, dashboards
   ├── access.py        who-may-see-what (doctor owns patient; patient owns own record)
   ├── notify.py        event notifications + lazy reminders
   ├── inference.py     YOLOv8 + EigenCAM heatmap
   ├── gemini_service.py  prompts (xray / visit), cache, limits, fallback
   ├── care_templates.py  care plans by finding × body part
   └── medicines.py     medicine-name list for autocomplete (names only)
   │
   ▼
 store.py → Supabase (Postgres + Storage)  ── or ──  local db.json + files/
```

### 7.1 Data model

| Table | Key fields |
|---|---|
| `users` | id, email, password_hash, name, role, **schedule** (JSON: days, start, end, slot_min, break, off_dates) |
| `patients` | id, doctor_id, user_id, name, age, gender, phone, email, **address**, notes (doctor only), **medical** (JSON: blood_group, allergies[], no_known_allergies, conditions[], surgeries[], medications[], emergency_contact) |
| `studies` | X-ray: body_part, status, image paths, ai_finding, review, annotations, care_plan, followup, checklist, ai_text_cache |
| `appointments` | doctor_id, patient_id, starts_at (clinic-local `YYYY-MM-DDTHH:MM`), duration_min, kind (`consultation`/`follow_up`/`xray`/`procedure`), reason, status (`booked`/`checked_in`/`completed`/`cancelled`/`no_show`), booked_by, study_id, visit_id, cancel_reason |
| `visits` | doctor_id, patient_id, appointment_id, visit_date, status (`draft`/`signed`), complaint, history, examination, diagnosis, plan, patient_advice, private_note, vitals (JSON), study_ids, addenda, signed_at/by, ai_text_cache |
| `prescriptions` | doctor_id, patient_id, visit_id, items[] (medicine, strength, form, dose, frequency, duration_days, instructions), notes, status, issued_on, ends_on, doctor_name, cancel_reason, allergy_warnings |
| `documents` | patient_id, doctor_id, uploaded_by, uploader_role, category (`lab_report`/`imaging`/`discharge`/`prescription`/`other`), title, doc_date, notes, file_path, content_type, size_bytes |
| `notifications` | user_id, kind, title, body, link, dedupe_key, read_at |

**Status flows**
```text
Appointment:  booked ──check in──▶ checked_in ──sign visit──▶ completed
                 │  └──────────── start visit ──────────────┘
                 ├──▶ cancelled ──re-book──▶ booked
                 └──▶ no_show
Visit:        draft ──sign──▶ signed (+ addenda)
Prescription: active ──cancel──▶ cancelled      (ends_on = issued_on + longest course − 1)
X-ray study:  pending_review ──review──▶ reviewed ──reopen──▶ pending_review
```

### 7.2 API endpoints

All routes are listed at `http://localhost:8000/docs`. New in v2:

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/portal/meta` | all | Appointment kinds, document categories, medicine names, forms, frequencies |
| GET | `/notifications` | signed in | List (+ run reminder sweep) with unread count |
| POST | `/notifications/read` | signed in | Mark some (`ids`) or all as read |
| GET / PUT | `/doctor/schedule` | doctor | Working hours, slot length, break, days off |
| GET | `/doctor/summary` | doctor | Today's appointments, pending reviews, draft visits, 7-day counts, patient uploads |
| GET | `/appointments?date=` | doctor | Day view + free slots |
| GET | `/patients/{id}/slots?date=` | doctor / patient | Free slots with this patient's doctor |
| POST | `/patients/{id}/appointments` | doctor / patient | Book (patients: free slots only, within 60 days, one per day) |
| PUT | `/appointments/{id}` | doctor / patient | Move or edit a booked appointment |
| PUT | `/appointments/{id}/status` | doctor / patient | Status change (patients may only cancel) |
| GET | `/me/appointments` | patient | Own appointments |
| POST | `/patients/{id}/visits` | doctor | Start a visit (optionally from an appointment; auto-links same-day X-rays) |
| GET / PUT / DELETE | `/visits/{id}` | doctor (patient: GET, signed only) | Read / edit draft / delete draft |
| POST | `/visits/{id}/sign`, `/visits/{id}/addendum` | doctor | Sign (locks, completes the appointment) / add a note |
| POST | `/visits/{id}/explain` | doctor / patient | Gemini visit explanation `en` / `kn` |
| GET | `/me/visits` | patient | Signed visits |
| PUT | `/patients/{id}/medical` | doctor | Save the medical record |
| GET | `/patients/{id}/chart` | doctor | Medical record, appointments, visits, prescriptions, documents, vitals |
| GET | `/me/record`, `/me/overview` | patient | Health record / home dashboard |
| PUT | `/me/contact` | patient | Phone, address, emergency contact |
| POST | `/patients/{id}/prescriptions` | doctor | Issue (409 on allergy warning unless `acknowledge_warnings`) |
| GET | `/prescriptions/{id}` | doctor / patient | Printable prescription |
| PUT | `/prescriptions/{id}/cancel` | doctor | Cancel with a reason |
| GET | `/me/prescriptions` | patient | All own prescriptions |
| POST | `/patients/{id}/documents` | doctor / patient | Upload (multipart: file, category, title, doc_date, notes) |
| DELETE | `/documents/{id}` | uploader | Delete own upload |
| GET | `/documents/{id}/file?ft=` | signed link | Download / view |

The v1 routes (`/auth/*`, `/patients`, `/studies/*`, `/me/studies`, `/files/*`, `/meta`) are unchanged.

### 7.3 Folder structure

```text
DTL/
├── backend/
│   ├── main.py  portal.py  access.py  notify.py  auth.py  store.py  config.py
│   ├── inference.py  gemini_service.py  care_templates.py  medicines.py
│   ├── schema.sql          # all tables; safe to re-run (adds the v2 columns and tables)
│   ├── seed_demo.py        # demo doctor + 2 patients, medical records, appointments
│   └── models/             # fracture_best.pt, fracture_metrics.json
├── frontend/src/
│   ├── lib/                # api.ts (types), auth.tsx, hooks.ts, portal.ts
│   ├── components/         # XrayViewer, CarePlan, Explain, Badges, BodyPartPicker, ui,
│   │                       # Appointments, Medical, Prescriptions, Documents, Notifications, Layout
│   └── pages/
│       ├── AuthPage, ReportPage, PrescriptionPage
│       ├── doctor/         # Schedule, Queue, Patients, PatientDetail, Review, VisitPage
│       └── patient/        # PatientHome, PatientStudy, PatientAppointments, PatientVisits,
│                           # PatientMedicines, PatientRecord
├── notebooks/              # Kaggle training notebook + guide
└── docs/                   # PROJECT_DETAILS.md (this file), PROJECT_GUIDE.md (v1 guide)
```

---

## 8. Setup and running

### 8.1 Backend
```powershell
cd backend; python -m venv .venv; .venv\Scripts\activate; pip install -r requirements.txt
```
```powershell
copy .env.example .env; python seed_demo.py; uvicorn main:app --reload --port 8000
```

**Upgrading an existing Supabase project from v1:** run `backend/schema.sql` again in the Supabase SQL editor.
It uses `if not exists` throughout, so it only adds the new columns (`users.schedule`, `patients.address`,
`patients.medical`) and the new tables. Until this is done, the new portal screens return errors on Supabase.
The local JSON store needs no migration.

**Time zone:** appointment times are stored as clinic-local time and compared with the server clock. Run the backend in the clinic's time zone.

### 8.2 Frontend
```powershell
cd frontend; npm install; copy .env.example .env; npm run dev
```
Open http://localhost:5173. Doctors land on **Schedule** and patients on **Home**.

### 8.3 Demo accounts
`python seed_demo.py` creates one doctor and two patients (logins are at the top of that file). It adds medical records (one patient
with a penicillin allergy, one with diabetes and high blood pressure) and one upcoming appointment each.

### 8.4 Suggested demo walkthrough
1. Doctor → **Schedule** → **Start visit** on an appointment → enter vitals, diagnosis and advice → **Write** a prescription. Try Amoxicillin for the penicillin-allergic patient to see the warning, then a safe medicine → **Sign note**.
2. Doctor → patient chart → upload an X-ray → AI heatmap → review → set a follow-up → **Book the follow-up appointment**.
3. Patient (phone size) → bell shows "Visit summary ready", "Your X-ray result is ready" and "Follow-up due soon" → **Notes** → **Explain simply / ಕನ್ನಡ** → **Medicines** → **Visits** → book a slot → **Record** → upload a lab report.
4. Doctor → Schedule shows the patient's booking, and the upload appears under "Uploaded by patients".

---

## 9. Testing done for Phase 1
- Backend smoke test with FastAPI `TestClient` on a temporary local store. It covered: slot generation, patient and doctor booking, double-booking rejection (409), patient-only-cancel rules, reschedule, the visit draft → sign → locked → addendum flow, private note hidden from the patient, the allergy warning (409) and acknowledgement, prescription end dates, document upload with file-type checks and signed download links, uploader-only delete, patient contact update, the chart, the overview, notifications for both roles, mark-read, the working-hours change, and **cross-doctor access denied (404)**.
- Browser walkthrough of the doctor flow (schedule → visit → prescription with allergy warning → sign → chart tabs) and the patient flow at 375 px (home, booking, visit note with explain fallback, notifications, record, medicines, prescription print). No console errors.
- Regression check: X-ray upload in demo mode → review → follow-up → patient notifications.
- `tsc -b` and `vite build` pass.

---

## 10. Safety and disclaimers
- Every result screen says *"AI suggestions support, and do not replace, a doctor's diagnosis."*
- No AI medication or dosage advice anywhere. Prescriptions are written only by the doctor; the medicine list is names only.
- Red-flag symptoms are always visible on X-ray care screens.
- Uploaded documents are checked by file signature (PDF/JPG/PNG/WEBP) and served with `nosniff`, through signed links that expire.
- The backend uses the Supabase **service key**. Row-level security is on with no policies, so the public anon key cannot read data.
- Demo logins are test values only. Change `JWT_SECRET` and disable `ALLOW_DOCTOR_SIGNUP` for any real deployment.
- Training datasets are used under their research licences, and dataset images are not committed.

---

## 11. Roadmap

| Phase | Items |
|---|---|
| **1 — Core portal** ✅ | Appointments, visits, medical record, prescriptions, documents, in-app notifications |
| 2 — Communication | Secure doctor–patient messaging, daily pain and recovery tracker with red-flag alerts, pre-visit questionnaire (+ Gemini summary for the doctor), video follow-ups, email/SMS/WhatsApp delivery |
| 3 — Clinic operations | Admin, receptionist and radiologist roles; multiple doctors and case assignment; billing and invoices; clinic analytics (AI–doctor agreement, no-show rate) |
| Compliance | Audit log of record views and changes, patient consent records (DPDP Act), full data export for patients |
| AI | Knee osteoarthritis (KL 0–4), more body parts (ankle, hip, hand), more languages |

---

## 12. References
- Bone Fracture Detection dataset (Roboflow Universe / Kaggle) — https://universe.roboflow.com/neuralnetwork/bone_fracture_yolov8/dataset/
- GRAZPEDWRI-DX & YOLOv8 wrist fracture detection (Ju & Cai) — https://ar5iv.labs.arxiv.org/html/2304.05071
- FCE-YOLOv8 — https://github.com/RuiyangJu/FCE-YOLOv8
- Ultralytics YOLOv8 — https://docs.ultralytics.com
- Upper-extremity fracture dataset (Zenodo) — https://zenodo.org/records/18492013
