# DTL-XRay — Backend (FastAPI)

Bone X-ray fracture review API: login, patients, X-ray upload, AI fracture detection with heatmap, doctor review, annotations, care plans, follow-ups, Gemini explanations (English / ಕನ್ನಡ) and report data.

## 1. Setup

```powershell
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
```

Edit `.env`:
- `JWT_SECRET`: any long random string (32+ characters)
- `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`: optional. If left empty, data is saved locally in `backend/data/`
- `GEMINI_API_KEY`: optional. If left empty, the "Explain" button shows the care guide text instead

If using Supabase, run `schema.sql` in the Supabase SQL editor. It creates the tables and the private `xrays` storage bucket. It is safe to re-run, and **must be re-run when upgrading from v1**, because it adds the portal tables (appointments, visits, prescriptions, documents, notifications) and columns.

## 2. Run

```powershell
uvicorn main:app --reload --port 8000
```

- API docs: http://localhost:8000/docs
- Demo accounts: `python seed_demo.py` (logins are listed at the top of that file)

## 3. Adding the trained model (after Kaggle finishes)

1. From the Kaggle notebook output, copy **`fracture_best.pt`** and **`fracture_metrics.json`** into `backend/models/`.
2. Restart the server. `GET /meta` should show `"ai": {"mode": "model", ...}`.
3. Studies uploaded before this have **DEMO** results. Re-run them all with:
   `POST /studies/reanalyze-demo` (as the doctor), or one at a time with `POST /studies/{id}/reanalyze`.

Until the model files are there, `AI_DEMO_MODE=true` returns clearly-labelled fake results (`"demo": true`, model name ends in `-DEMO`), so the frontend can be built and tested.

## 4. How the AI result works

| Step | Detail |
|---|---|
| Detector | YOLOv8s, single class `fracture`; the body part comes from the upload form |
| Score | Highest box confidence |
| Decision | Score ≥ `threshold` (from `fracture_metrics.json`) → "Possible fracture — <part>", else "No fracture detected by AI" |
| Confidence | `low` / `medium` / `high` bands from `fracture_metrics.json` |
| Heatmap | EigenCAM (YOLO layers 15/18/21) × Gaussian glow around each detected box, INFERNO colours |
| Files saved | `original.jpg`, `heatmap.png` (transparent, for the opacity slider), `overlay.jpg` (for reports) |

## 5. API overview

The portal routes (schedule, appointments, visits, medical record, prescriptions, documents, notifications) are in `portal.py` and listed in [docs/PROJECT_DETAILS.md](../docs/PROJECT_DETAILS.md#72-api-endpoints). The X-ray routes are below.

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/meta` | all | Body parts, AI mode, Gemini usage, store type |
| POST | `/auth/register` | all | Create an account (`role`: doctor / patient) |
| POST | `/auth/login` | all | Get a token |
| GET | `/auth/me` | signed in | Current user |
| GET / POST | `/patients` | doctor | List / create patients (optional login for the patient) |
| GET / PUT | `/patients/{id}` | doctor | Patient details + studies / update |
| POST | `/patients/{id}/account` | doctor | Create a login for an existing patient |
| POST | `/patients/{id}/studies` | doctor | Upload X-ray (`file`, `body_part`, `taken_on`, `clinical_note`) → AI runs |
| GET | `/studies/queue` | doctor | Pending reviews, suspected fractures first |
| GET | `/studies/{id}` | doctor / own patient | Study with finding, image URLs, care plan |
| GET | `/studies/{id}/priors` | doctor / own patient | Earlier X-rays of the same body part (comparison) |
| PUT | `/studies/{id}/review` | doctor | Confirm / edit / reject the AI finding |
| PUT | `/studies/{id}/reopen` | doctor | Back to pending review |
| PUT | `/studies/{id}/annotations` | doctor | Save annotation shapes (JSON) |
| PUT | `/studies/{id}/care-plan` | doctor | Edit care plan (`approve: true` to approve) |
| POST | `/studies/{id}/care-plan/reset` | doctor | Reset care plan to the template |
| PUT | `/studies/{id}/followup` | doctor | Set follow-up date + note |
| POST | `/studies/{id}/reanalyze` | doctor | Re-run AI on one study |
| POST | `/studies/reanalyze-demo` | doctor | Re-run AI on all DEMO studies |
| DELETE | `/studies/{id}` | doctor | Delete a study |
| PUT | `/studies/{id}/checklist` | patient | Tick daily care items (`day`, `done` indexes) |
| POST | `/studies/{id}/explain` | doctor / own patient | Simple explanation, `lang`: `en` / `kn` (Gemini, cached) |
| GET | `/studies/{id}/report` | doctor / own patient | Data for the printable report |
| GET | `/me/profile`, `/me/studies` | patient | Own records / reviewed studies |
| GET | `/files/{study_id}/{kind}?ft=…` | signed link | `original` / `heatmap` / `overlay` image |

### Rules built into the API
- Patients only see studies **after the doctor has reviewed them**.
- Each finding carries `source: "ai"` or `source: "doctor"` so the UI can show **AI-suggested** vs **Doctor confirmed**.
- Image links are signed and expire after 2 hours, so they can be used directly in `<img src>`.
- Gemini is called only from `/explain`. Results are cached on the study and cleared when the finding or care plan changes. There is a daily limit and a minimum gap between calls, and the template text is used as a fallback.

## 6. Files

| File | Purpose |
|---|---|
| `main.py` | Routes |
| `config.py` | Settings from `.env` |
| `auth.py` | Password hashing, JWT, role checks |
| `store.py` | Supabase store or local JSON store |
| `inference.py` | YOLO + EigenCAM heatmap, demo fallback |
| `care_templates.py` | Care guidance per body part / finding |
| `gemini_service.py` | Gemini calls, limits, cache, fallback |
| `schema.sql` | Supabase tables + bucket |
| `seed_demo.py` | Demo doctor + patients |
