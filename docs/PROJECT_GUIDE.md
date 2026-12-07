# DTL-XRay — Bone X-Ray Fracture Care Platform

> This is the original v1 build guide. For the current v2 portal (appointments, visits, prescriptions, documents, notifications), see [PROJECT_DETAILS.md](PROJECT_DETAILS.md).

> Project description, scope, architecture and step-by-step build guide.

---

## 1. Overview

**DTL-XRay** is a web platform that helps **doctors** review bone X-rays faster and helps **patients** understand their results and look after themselves day to day.

A doctor uploads a bone X-ray and selects the body part. An AI model checks for a **fracture**, marks the suspected area with a **colour heatmap**, and suggests a finding. The doctor reviews it, confirms or edits it, adds notes and annotations, and approves a simple **care plan**. The patient logs in and sees:
- what was found, in plain language
- where it is on the X-ray
- what to do every day
- which warning signs mean they should seek urgent help

The product is built around the **people using it**: the doctor's review workflow and the patient's recovery. The AI is one tool inside that workflow and is not the focus.

---

## 2. Scope

### 2.1 Body parts (version 1)

| Body part | AI finding |
|---|---|
| Wrist | Fracture detected or not, with location heatmap |
| Elbow | Fracture detected or not, with location heatmap |
| Shoulder / upper arm | Fracture detected or not, with location heatmap |

**Planned for later:** knee joint wear (osteoarthritis severity, KL grade 0–4).

### 2.2 In scope
- Doctor and patient accounts (email + password login)
- X-ray upload with body-part selection
- AI fracture detection with a colour heatmap overlay
- Doctor review: confirm, edit or reject the AI finding
- Annotation tools on the X-ray
- Prior-study comparison (for example, healing progress over time)
- Care plan with daily guidance, things to avoid, and red-flag symptoms
- Simple-language explanation via Gemini (on demand, cached)
- Kannada translation for patient screens (optional, on demand, cached)
- Printable / PDF report

### 2.3 Out of scope (version 1)
- PACS / scanner integration
- Medication or dosage advice
- Automatic diagnosis without doctor review

---

## 3. Users and features

### 3.1 Doctor

| Feature | Description |
|---|---|
| **Case queue** | List of studies waiting for review, sorted by urgency (AI-suspected fractures first) |
| **Patient management** | Create or link patients by email; view a patient's history |
| **Upload** | Upload a JPG/PNG X-ray and pick the body part on a skeleton picker |
| **Review screen** | X-ray viewer with view toggle: Original / Heatmap / Heatmap + box; heatmap opacity slider |
| **AI finding** | e.g. "Possible fracture — wrist (confidence: high)", always labelled **AI-suggested** |
| **Confirm / edit** | Doctor confirms, edits or rejects; label changes to **Doctor confirmed** |
| **Annotations** | Pen, line, arrow, rectangle, ellipse, text, eraser, pan/zoom, brightness/contrast, undo/redo |
| **Prior comparison** | Side by side with an earlier X-ray of the same body part (healing progress) |
| **Care plan editor** | Starts from a template matching the finding; doctor edits and approves |
| **Follow-up** | Set the next review date (e.g. repeat X-ray in 6 weeks) |
| **Report** | Clinical summary + patient care guide, printable as PDF |

### 3.2 Patient (mobile-first)

| Feature | Description |
|---|---|
| **Login** | Email + password (account created or linked by the doctor) |
| **My results** | Finding in plain language, the affected bone shown on a simple diagram |
| **X-ray view** | Read-only viewer: Original / Heatmap, plus the doctor's markings |
| **Care plan** | Daily checklist (e.g. ice, elevation, keep splint on), do's and don'ts |
| **Red-flag card** | "Seek urgent help if…" (numbness, colour change, severe or increasing pain, deformity) |
| **Explain simply** | Button that asks Gemini for a simpler explanation (cached) |
| **ಕನ್ನಡ (optional)** | Button to view the explanation and care plan in Kannada (cached) |
| **Follow-up** | Next appointment / review date |
| **History** | Earlier X-rays and how the doctor compared them |

### 3.3 Labelling rules
- Anything produced by AI shows an **AI-suggested** badge.
- Anything confirmed or written by the doctor shows a **Doctor confirmed** badge.
- Patients see AI content only after the doctor has reviewed the study.
- When the AI finds nothing, the text is **"No fracture detected by AI"**, never "normal bone".

---

## 4. AI pipeline

### 4.1 Model
- **Architecture:** YOLOv8s object detector (Ultralytics), single class: `fracture`
- **Starting weights:** COCO-pretrained `yolov8s.pt`
- **Input:** 640 × 640
- **Body part:** chosen by the user in the app (the model only has to find the fracture)

### 4.2 Training data (merged, about 12,000+ images)

| Dataset | What we use | Notes |
|---|---|---|
| **Bone Fracture Detection (Roboflow/Kaggle, 7 classes)** | All fracture classes (elbow positive, shoulder fracture, humerus fracture, wrist positive, forearm fracture, fingers positive) mapped to `fracture` | Adult upper limb; main source for elbow and shoulder. Plain `humerus` (no fracture) labels are ambiguous and skipped. Train set oversampled ×2. |
| **GRAZPEDWRI-DX** | Only the `fracture` boxes; other classes dropped; images without fracture kept as negatives | Paediatric wrist; split by patient to avoid leakage; capped at 8,000 train images to limit bias and training time |

### 4.3 Decision logic
1. Run YOLO on the image.
2. Image score = highest box confidence.
3. If score ≥ **threshold** → "Possible fracture — <body part>".
   - The threshold is chosen on the validation set by maximising **F2**, which favours catching fractures over avoiding false alarms.
4. Confidence label: the range from threshold to 1.0 is split into **low / medium / high**.
5. Otherwise → "No fracture detected by AI".

### 4.4 Heatmap
- **EigenCAM** on the YOLOv8 neck layers (15, 18, 21): a principal component of the feature maps, needing no gradients or retraining.
- Multiplied by a **soft Gaussian glow** centred on each detected box and scaled by its confidence, so heat appears only around suspected fractures.
- Colour map: **INFERNO** (dark purple → orange → yellow), drawn semi-transparent over the X-ray.
- Saved as a separate image so comparison and reports can use it.

### 4.5 Expected performance and limitations
- Typical results on similar data: about **0.5–0.6 mAP@50**. Clear fractures are found reliably; subtle ones may be missed.
- Wrist data is mostly from children (GRAZPEDWRI-DX).
- The heatmap shows where the model is looking. It is not a precise outline of the fracture.
- **This is a decision-support tool. Every result must be reviewed by a doctor.**

---

## 5. Care guidance

### 5.1 Templates (no AI needed)
A curated library keyed by **finding × body part**, with four sections in each entry:
- **Daily care:** e.g. rest, ice 15–20 min a few times a day, elevate, keep the splint or sling on as advised
- **Avoid:** e.g. lifting weight with the injured arm, removing the splint, heat in the first 48 hours
- **Gentle movement:** only after the doctor allows it (e.g. finger movement, gentle range of motion)
- **Seek urgent help if:** numbness or tingling, fingers turning pale or blue, severe or increasing pain, visible deformity, splint too tight

The doctor can edit any template before approving it. **No medicines or doses are suggested.**

### 5.2 Gemini usage (kept low)
- Model: **Gemini Flash**.
- Called **only on button click** ("Explain in simple words", "ಕನ್ನಡ"), never automatically.
- The prompt contains only the finding, body part, confidence and the approved care plan text. **No images and no personal details are sent.**
- Responses are **cached in the database per study and language**, so repeat views are free.
- If Gemini fails or reaches its limit, the app shows the template text instead, so demos never break.
- All Gemini text is marked **AI-suggested**.

---

## 6. Tech stack

| Layer | Technology |
|---|---|
| Frontend | React + Vite + TypeScript + Tailwind CSS |
| Backend | FastAPI (Python) |
| AI inference | Ultralytics YOLOv8, PyTorch, OpenCV |
| Database / storage | Supabase (Postgres + Storage), with a local JSON store as fallback for offline demos |
| Auth | Email + password (scrypt hashing) with JWT, two roles: `doctor`, `patient` |
| LLM | Google Gemini API (Flash) |
| Training | Kaggle Notebooks (GPU) |

### 6.1 Visual style
- Light, warm, clinic-style theme: soft neutral background, rounded cards, friendly icons
- Patient screens are mobile-first, with large text and plain words
- Model internals (architectures, thresholds, metrics) are **not** shown in the UI

---

## 7. Architecture

```text
 Browser (React)
   │  login / upload / review / care plan
   ▼
 FastAPI backend
   ├── auth            → JWT, roles
   ├── studies         → upload, list, compare
   ├── inference       → YOLOv8 + EigenCAM heatmap
   ├── findings        → AI-suggested vs doctor-confirmed
   ├── care            → templates + doctor edits
   ├── explain         → Gemini (cached) / template fallback
   └── reports         → PDF data
   │
   ▼
 Supabase (Postgres + Storage)  ── or ──  local JSON store
```

### 7.1 Data model

Three tables. Per-study details are stored as JSON columns (see `backend/schema.sql`).

| Table | Key fields |
|---|---|
| `users` | id, email, password_hash, name, role (`doctor`/`patient`) |
| `patients` | id, doctor_id, user_id (login, optional), name, age, gender, phone, email, notes |
| `studies` | id, patient_id, doctor_id, body_part, taken_on, clinical_note, status (`pending_review`/`reviewed`), image / heatmap / overlay paths, **ai_finding**, **review**, **annotations**, **care_plan**, **followup**, **checklist**, **ai_text_cache** (JSON) |

### 7.2 API endpoints

The full list is in `backend/README.md`. Main ones:

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/register`, `/auth/login` | Accounts |
| GET/POST | `/patients` | Doctor: list / create patient (optional login) |
| POST | `/patients/{id}/studies` | Upload X-ray + body part → AI runs |
| GET | `/studies/queue` | Doctor case queue (suspected fractures first) |
| GET | `/studies/{id}` | Study, finding, image links, annotations, care plan |
| PUT | `/studies/{id}/review` | Doctor confirm / edit / reject |
| PUT | `/studies/{id}/annotations` | Save annotations |
| PUT | `/studies/{id}/care-plan` | Edit / approve care plan |
| GET | `/studies/{id}/priors` | Earlier X-rays for comparison |
| POST | `/studies/{id}/explain` | Gemini explanation, `en` / `kn` (cached) |
| GET | `/me/studies` | Patient's own reviewed studies |

### 7.3 Folder structure

```text
dtl-xray/
├── backend/
│   ├── main.py              # FastAPI app & routes
│   ├── auth.py              # hashing, JWT, roles
│   ├── inference.py         # YOLO + EigenCAM heatmap
│   ├── care_templates.py    # care guidance library
│   ├── gemini_service.py    # Gemini calls + cache + fallback
│   ├── store.py             # Supabase store + local fallback
│   ├── schema.sql           # database tables
│   ├── models/
│   │   ├── fracture_best.pt
│   │   └── fracture_metrics.json
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/lib/             # API client, auth context, helpers
│   ├── src/components/      # X-ray viewer, body-part picker, care plan, badges, explain panel
│   └── src/pages/           # AuthPage, ReportPage, doctor/ (Queue, Patients, PatientDetail, Review),
│                            # patient/ (PatientHome, PatientStudy)
├── notebooks/
│   └── FRACTURE_TRAINING.md # Kaggle notebook code
├── docs/
│   └── PROJECT_GUIDE.md     # this file
└── README.md
```

---

## 8. Step-by-step guide

### Step 1 — Train the model on Kaggle
Full code is in **`FRACTURE_TRAINING.md`**, cell by cell.

1. Kaggle account must be **phone-verified**, so GPU and internet are available.
2. Create a new notebook `dtl-fracture-yolo`.
3. **+ Add Input:** the *Bone Fracture Detection (YOLOv8)* dataset and the *GRAZPEDWRI-DX* dataset.
4. Settings: **Accelerator → GPU T4 x2** (or P100), **Internet → On**.
5. Paste the cells in order. Run **Cells 1–4 manually** and check that the dataset roots and counts look right.
6. **Save Version → Save & Run All (Commit)**. Training then runs in the background, taking about 3 hours.
7. When finished, open the **Output** tab and download `outputs/fracture_best.pt`, `fracture_metrics.json` and the PNG plots.

### Step 2 — Set up services (while training runs)
1. **Gemini key:** create an API key in Google AI Studio.
2. **Supabase:** create a new project, then copy the project URL and service key.
3. Create the GitHub repository `dtl-xray`.

### Step 3 — Backend
1. Create the folder structure above.
2. Put `fracture_best.pt` and `fracture_metrics.json` into `backend/models/`.
3. Copy `.env.example` to `.env` and fill in `JWT_SECRET`, and optionally `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GEMINI_API_KEY`.
4. Install and run:
   ```powershell
   cd backend; python -m venv .venv; .venv\Scripts\activate; pip install -r requirements.txt
   ```
   ```powershell
   uvicorn main:app --reload --port 8000
   ```
5. Run `schema.sql` in the Supabase SQL editor.

### Step 4 — Frontend
```powershell
cd frontend; npm install; npm run dev
```
Copy `frontend/.env.example` to `frontend/.env` (`VITE_API_URL=http://localhost:8000`), then open http://localhost:5173.

### Step 5 — Demo data and testing
- Run `python seed_demo.py` in `backend/` to create one doctor and two patients (logins are listed at the top of that file).
- Upload test X-rays from the Kaggle test split: wrist, elbow and shoulder, both with and without a fracture.
- Walk through the full flow: upload → AI finding + heatmap → doctor review → care plan → patient view → Kannada → PDF.

---

## 9. Build timeline (1 day)

| Time | Work |
|---|---|
| Hour 0–1 | Start Kaggle training; create repo skeleton |
| Hour 1–4 | Backend: auth, patients, studies, inference stub, care templates, Gemini service |
| Hour 3–4 | Plug in trained weights; real inference + heatmap |
| Hour 4–8 | Frontend: theme, login, doctor queue/review, viewer + annotations, comparison, patient home + care plan |
| Hour 8–9 | PDF report, Kannada toggle, demo data |
| Hour 9–10 | End-to-end testing, README |

---

## 10. Safety and disclaimers
- Shown on every result screen: *"AI suggestions support, and do not replace, a doctor's diagnosis."*
- No medication or dosage advice anywhere.
- Red-flag symptoms are always visible on patient screens.
- Training datasets are used under their research licences; dataset images are **not** committed to the repository.

---

## 11. Future work
- **Knee joint wear** (osteoarthritis KL grade 0–4) using an EfficientNet classifier with Grad-CAM heatmap
- More body parts (ankle, hip, hand)
- Recovery reminders and a symptom/pain log
- More languages

---

## 12. References
- Bone Fracture Detection dataset (Roboflow Universe / Kaggle) — https://universe.roboflow.com/neuralnetwork/bone_fracture_yolov8/dataset/
- Upper-extremity fracture dataset (Zenodo) — https://zenodo.org/records/18492013
- GRAZPEDWRI-DX & YOLOv8 wrist fracture detection (Ju & Cai) — https://ar5iv.labs.arxiv.org/html/2304.05071
- FCE-YOLOv8 (GRAZPEDWRI-DX) — https://github.com/RuiyangJu/FCE-YOLOv8
- Ultralytics YOLOv8 — https://docs.ultralytics.com
