# DTL-XRay

Clinic portal for doctors and patients, with AI-assisted bone X-ray review for **wrist, elbow and shoulder**.

- **Doctors** run the day from a schedule, write and sign visit notes with vitals, keep each patient's medical record, write printable prescriptions (with an allergy check), and share documents. They also review X-rays: an AI model suggests whether there is a fracture and shows a **colour heatmap**, which the doctor confirms or edits, marks up and turns into a **care plan**.
- **Patients** (mobile-first) book and change appointments, read visit notes and X-ray results, follow a daily care checklist, see current medicines, update contact details and upload old reports. Gemini gives an optional plain-language explanation in English or ಕನ್ನಡ.
- In-app **notifications** cover results, bookings, prescriptions and reminders.

Full description: [docs/PROJECT_DETAILS.md](docs/PROJECT_DETAILS.md).

> AI suggestions support, and do not replace, a doctor's diagnosis.

## Quick start (Windows PowerShell)

Backend (terminal 1):
```powershell
cd backend; python -m venv .venv; .venv\Scripts\activate; pip install -r requirements.txt
```
```powershell
copy .env.example .env; python seed_demo.py; uvicorn main:app --reload --port 8000
```

Frontend (terminal 2):
```powershell
cd frontend; npm install; copy .env.example .env; npm run dev
```

Open http://localhost:5173 and sign in with a demo account from `backend/seed_demo.py`.

**Using Supabase and upgrading from v1?** Run `backend/schema.sql` again in the Supabase SQL editor. It only adds the new tables and columns.

## Adding the trained model
1. Copy `fracture_best.pt` and `fracture_metrics.json` from the Kaggle output into `backend/models/`.
2. Restart the backend. The yellow "Demo mode" banner disappears.
3. In the review queue, click **Re-run AI on demo results** (or call `POST /studies/reanalyze-demo`).

## Folders

| Folder | Contents |
|---|---|
| `backend/` | FastAPI API, YOLO + heatmap inference, care templates, Gemini, storage ([README](backend/README.md)) |
| `frontend/` | React app for doctors and patients ([README](frontend/README.md)) |
| `notebooks/` | Kaggle training notebook, cell by cell ([FRACTURE_TRAINING.md](notebooks/FRACTURE_TRAINING.md)) |
| `docs/` | Project description ([PROJECT_DETAILS.md](docs/PROJECT_DETAILS.md)) and the original v1 build guide ([PROJECT_GUIDE.md](docs/PROJECT_GUIDE.md)) |
