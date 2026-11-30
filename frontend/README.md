# DTL-XRay — Frontend (React + Vite + TypeScript + Tailwind)

## Run

```powershell
cd frontend
npm install
copy .env.example .env
npm run dev
```

Open http://localhost:5173. The backend must be running on the address in `VITE_API_URL` (default `http://localhost:8000`).

Production build: `npm run build` (output in `dist/`).

## Screens

| Route | Who | What |
|---|---|---|
| `/login`, `/register` | all | Email + password; sign-up as doctor or patient |
| `/doctor/queue` | doctor | X-rays waiting for review, suspected fractures first |
| `/doctor/patients` | doctor | Patient list, search, add patient (optional login) |
| `/doctor/patients/:id` | doctor | Patient details, X-ray timeline, upload with body-part picker |
| `/doctor/studies/:id` | doctor | Review screen: viewer, finding, care plan editor, follow-up, prior comparison |
| `/me` | patient | Latest result, today's care progress, next visit, history |
| `/me/studies/:id` | patient | Result, doctor's note, daily checklist, red-flag card, care plan, Explain / ಕನ್ನಡ, X-ray |
| `/report/:id` | doctor / patient | Printable report (Print → Save as PDF) |

## X-ray viewer
- **Views:** Original / Heatmap / Heatmap + box (patients don't see boxes), heatmap opacity slider, colour legend
- **Annotations (doctor):** pan, pen, line, arrow, rectangle, ellipse, text, eraser, 5 colours, undo / redo, save. Shapes are stored in image pixel coordinates, so they stay in place at any screen size.
- **Image tools:** zoom (buttons or Ctrl + scroll), pan when zoomed, brightness, contrast, reset

## Labelling rules in the UI
- **AI-suggested** (purple) for anything from the model or Gemini; **Doctor confirmed** (teal) after review or approval.
- Patients only see studies the doctor has reviewed.
- A **DEMO** chip and a yellow banner appear while the backend has no trained model.
- No model internals (scores, thresholds, architecture) are shown; only the low / medium / high confidence band, and only to the doctor.

## Files

| Path | Purpose |
|---|---|
| `src/lib/api.ts` | Fetch wrapper, token storage, shared types |
| `src/lib/auth.tsx` | Login state |
| `src/lib/hooks.ts` | `useApi`, date helpers |
| `src/components/XrayViewer.tsx` | Image + heatmap + boxes + annotation tools |
| `src/components/BodyPartPicker.tsx` | Arm diagram (picker and patient diagram) |
| `src/components/CarePlan.tsx` | Editor, read-only view, daily checklist, red-flag card |
| `src/components/Explain.tsx` | Explain / Kannada buttons (Gemini, with fallback) |
| `src/components/Badges.tsx` | AI-suggested / Doctor confirmed / DEMO / confidence |
| `src/pages/…` | Screens listed above |
