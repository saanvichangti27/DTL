# DTL-XRay

Bone X-ray fracture review for **wrist, elbow and shoulder**. A doctor uploads an X-ray; an AI model suggests whether there is a fracture and shows the suspected area as a **colour heatmap**. The doctor confirms or edits the finding, marks the image, and approves a simple **care plan**. The patient signs in to see the result, a daily care checklist, warning signs and their next visit, with an optional plain-language explanation in English or ಕನ್ನಡ.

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
| `docs/` | Full project description and guide ([PROJECT_GUIDE.md](docs/PROJECT_GUIDE.md)) |
