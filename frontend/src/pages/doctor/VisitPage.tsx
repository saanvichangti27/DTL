import { ArrowLeft, BadgeCheck, FilePen, HeartPulse, Pill, Plus, ScanLine, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ExplainPanel } from "../../components/Explain";
import { AllergyBanner } from "../../components/Medical";
import { RxEditorModal, RxSummary } from "../../components/Prescriptions";
import { Button, Card, ErrorNote, Field, Input, Spinner, Textarea } from "../../components/ui";
import { api, type Visit, type Vitals } from "../../lib/api";
import { formatDate, useAction, useApi } from "../../lib/hooks";

const TEXT_FIELDS: { k: keyof Visit; label: string; hint?: string; rows?: number }[] = [
  { k: "complaint", label: "Reason for visit / complaint", rows: 2 },
  { k: "history", label: "History", rows: 3 },
  { k: "examination", label: "Examination", rows: 3 },
  { k: "diagnosis", label: "Diagnosis", rows: 2 },
  { k: "plan", label: "Plan", hint: "Tests, referrals, follow-up", rows: 3 },
  { k: "patient_advice", label: "Advice for the patient", hint: "Shown to the patient in simple words", rows: 3 },
  { k: "private_note", label: "Private note", hint: "Doctor only. Never shown to the patient or sent to AI.", rows: 2 },
];

const VITALS: { k: keyof Vitals; label: string; unit: string; step?: string }[] = [
  { k: "bp_sys", label: "BP systolic", unit: "mmHg" },
  { k: "bp_dia", label: "BP diastolic", unit: "mmHg" },
  { k: "pulse", label: "Pulse", unit: "/min" },
  { k: "temp_c", label: "Temperature", unit: "°C", step: "0.1" },
  { k: "spo2", label: "SpO₂", unit: "%" },
  { k: "weight_kg", label: "Weight", unit: "kg", step: "0.1" },
  { k: "height_cm", label: "Height", unit: "cm", step: "0.1" },
  { k: "pain_score", label: "Pain (0–10)", unit: "" },
];

type Form = Record<string, string> & { visit_date: string };

const toForm = (v: Visit): Form => {
  const f: Form = { visit_date: v.visit_date };
  for (const t of TEXT_FIELDS) f[t.k as string] = (v[t.k] as string | null) ?? "";
  for (const x of VITALS) f[`v_${x.k}`] = v.vitals?.[x.k] != null ? String(v.vitals[x.k]) : "";
  return f;
};

export default function VisitPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: v, setData, error, loading } = useApi<Visit>(`/visits/${id}`);
  const [f, setF] = useState<Form | null>(null);
  const [studyIds, setStudyIds] = useState<string[]>([]);
  const [rxOpen, setRxOpen] = useState(false);
  const [addendum, setAddendum] = useState("");
  const { busy, error: actErr, run } = useAction();

  useEffect(() => {
    if (v) {
      setF(toForm(v));
      setStudyIds(v.study_ids);
    }
  }, [v?.id, v?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !v) return <Spinner />;
  if (!v || !f) return <ErrorNote>{error ?? "Visit not found"}</ErrorNote>;
  const draft = v.status === "draft";
  const dirty = draft && (JSON.stringify(f) !== JSON.stringify(toForm(v)) || JSON.stringify(studyIds) !== JSON.stringify(v.study_ids));

  const payload = () => {
    const vitals: Record<string, number | null> = {};
    for (const x of VITALS) vitals[x.k] = f[`v_${x.k}`] ? Number(f[`v_${x.k}`]) : null;
    const body: Record<string, unknown> = { visit_date: f.visit_date, vitals, study_ids: studyIds };
    for (const t of TEXT_FIELDS) body[t.k as string] = f[t.k as string].trim() || null;
    return body;
  };
  const save = () => run("save", async () => {
    const r = await api<Visit>(`/visits/${v.id}`, { method: "PUT", body: payload() });
    setData((old) => ({ ...old!, ...r }));
    return r;
  });
  const sign = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!window.confirm("Sign this visit note? After signing it cannot be edited, only added to. The patient will be able to see it.")) return;
    if (dirty && !(await save())) return;
    const r = await run("sign", () => api<Visit>(`/visits/${v.id}/sign`, { method: "POST" }));
    if (r) setData((old) => ({ ...old!, ...r }));
  };
  const remove = async () => {
    if (!window.confirm("Delete this draft visit note?")) return;
    if (await run("del", () => api(`/visits/${v.id}`, { method: "DELETE" }))) nav(`/doctor/patients/${v.patient_id}?tab=visits`);
  };
  const addNote = async () => {
    const r = await run("add", () => api<Visit>(`/visits/${v.id}/addendum`, { body: { text: addendum } }));
    if (r) {
      setData((old) => ({ ...old!, ...r }));
      setAddendum("");
    }
  };
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="flex flex-col gap-6">
      <Link to={`/doctor/patients/${v.patient_id}?tab=visits`} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-500 hover:text-ink-900">
        <ArrowLeft className="h-4 w-4" /> {v.patient?.name ?? "Patient"}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold">
            Visit note
            {draft ? <span className="rounded-full bg-clay-soft px-2.5 py-1 text-xs font-bold text-clay">Draft</span>
              : <span className="inline-flex items-center gap-1 rounded-full bg-teal-soft px-2.5 py-1 text-xs font-bold text-teal-brand"><BadgeCheck className="h-3.5 w-3.5" /> Signed by {v.signed_by}</span>}
          </h1>
          <p className="text-sm text-ink-500">
            {v.patient?.name} · {[v.patient?.age != null ? `${v.patient.age} y` : null, v.patient?.gender].filter(Boolean).join(" · ")} · {formatDate(v.visit_date)}
            {v.signed_at && ` · signed ${formatDate(v.signed_at, true)}`}
          </p>
        </div>
        {draft && (
          <div className="flex gap-2">
            <Button variant="danger" onClick={remove} busy={busy === "del"}><Trash2 className="h-4 w-4" /></Button>
            <Button variant="secondary" onClick={save} busy={busy === "save"} disabled={!dirty}>Save draft</Button>
            <Button onClick={() => sign()} busy={busy === "sign"}><FilePen className="h-4 w-4" /> Sign note</Button>
          </div>
        )}
      </div>
      <ErrorNote>{actErr}</ErrorNote>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-6">
          <Card title="Vitals" icon={<HeartPulse className="h-5 w-5 text-teal-brand" />}>
            {draft ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {VITALS.map((x) => (
                  <Field key={x.k} label={`${x.label}${x.unit ? ` (${x.unit})` : ""}`}>
                    <Input type="number" step={x.step ?? "1"} value={f[`v_${x.k}`]} onChange={set(`v_${x.k}`)} />
                  </Field>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                {VITALS.filter((x) => v.vitals?.[x.k] != null).map((x) => (
                  <div key={x.k} className="rounded-xl bg-sand-100 px-3 py-2"><div className="text-xs font-semibold text-ink-500">{x.label}</div><div className="font-extrabold">{v.vitals[x.k]} {x.unit}</div></div>
                ))}
                {!Object.values(v.vitals ?? {}).some((x) => x != null) && <p className="col-span-full text-ink-500">Not recorded.</p>}
              </div>
            )}
          </Card>
          <Card title="Notes" icon={<FilePen className="h-5 w-5 text-teal-brand" />}>
            {draft ? (
              <form onSubmit={sign} className="flex flex-col gap-3">
                <Field label="Visit date"><Input type="date" className="max-w-48" value={f.visit_date} onChange={set("visit_date")} /></Field>
                {TEXT_FIELDS.map((t) => (
                  <Field key={t.k as string} label={t.label} hint={t.hint}><Textarea rows={t.rows} value={f[t.k as string]} onChange={set(t.k as string)} /></Field>
                ))}
              </form>
            ) : (
              <dl className="flex flex-col gap-3 text-sm">
                {TEXT_FIELDS.filter((t) => v[t.k]).map((t) => (
                  <div key={t.k as string} className={t.k === "private_note" ? "rounded-xl bg-sand-100 p-3" : ""}>
                    <dt className="text-xs font-bold uppercase tracking-wide text-ink-500">{t.label}</dt>
                    <dd className="whitespace-pre-wrap font-semibold text-ink-900">{v[t.k] as string}</dd>
                  </div>
                ))}
                {v.addenda.map((a, i) => (
                  <div key={i} className="rounded-xl border-l-4 border-teal-brand bg-teal-soft/40 p-3">
                    <dt className="text-xs font-bold text-ink-500">Addendum · {a.by} · {formatDate(a.at, true)}</dt>
                    <dd className="whitespace-pre-wrap font-semibold">{a.text}</dd>
                  </div>
                ))}
                <div className="flex flex-col gap-2 border-t border-sand-200 pt-3">
                  <Textarea rows={2} placeholder="Add a note to this signed visit (addendum)" value={addendum} onChange={(e) => setAddendum(e.target.value)} />
                  <Button variant="secondary" className="self-start" disabled={!addendum.trim()} busy={busy === "add"} onClick={addNote}><Plus className="h-4 w-4" /> Add addendum</Button>
                </div>
              </dl>
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <AllergyBanner medical={{ allergies: v.allergies }} />
          <Card title="X-rays in this visit" icon={<ScanLine className="h-5 w-5 text-teal-brand" />}>
            {!v.all_studies?.length ? <p className="text-sm text-ink-500">No X-rays for this patient. Upload one from the patient's page.</p> : !draft && !v.studies?.length ? <p className="text-sm text-ink-500">No X-rays linked to this visit.</p> : (
              <ul className="flex flex-col gap-2">
                {(draft ? v.all_studies : v.studies ?? []).map((s) => (
                  <li key={s.id} className="flex items-center gap-3 rounded-xl bg-sand-100 px-3 py-2 text-sm">
                    {draft && <input type="checkbox" checked={studyIds.includes(s.id)} onChange={(e) => setStudyIds(e.target.checked ? [...studyIds, s.id] : studyIds.filter((x) => x !== s.id))} aria-label="Link X-ray to visit" />}
                    <Link to={`/doctor/studies/${s.id}`} className="min-w-0 flex-1 hover:text-teal-brand">
                      <div className="text-xs text-ink-500">{formatDate(s.taken_on)} · {s.body_part_label} · {s.source === "doctor" ? "Doctor confirmed" : "AI-suggested, not reviewed"}</div>
                      <div className={`font-bold ${s.has_fracture ? "text-clay" : "text-teal-brand"}`}>{s.label}</div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Prescriptions" icon={<Pill className="h-5 w-5 text-teal-brand" />} action={<Button size="sm" variant="secondary" onClick={() => setRxOpen(true)}><Plus className="h-4 w-4" /> Write</Button>}>
            {!v.prescriptions?.length ? <p className="text-sm text-ink-500">None for this visit.</p> : (
              <div className="flex flex-col gap-2">{v.prescriptions.map((rx) => <RxSummary key={rx.id} rx={rx} />)}</div>
            )}
          </Card>
          {!draft && (
            <Card title="Patient's view">
              <p className="mb-3 text-sm text-ink-500">Preview the simple explanation the patient can ask for. Only the clinical text is sent to AI: no name, no private note, no medicine names.</p>
              <ExplainPanel endpoint={`/visits/${v.id}/explain`} />
            </Card>
          )}
        </div>
      </div>
      <RxEditorModal open={rxOpen} onClose={() => setRxOpen(false)} patientId={v.patient_id} visitId={v.id} allergies={v.allergies ?? []}
        onSaved={(rx) => setData((old) => ({ ...old!, prescriptions: [rx, ...(old?.prescriptions ?? [])] }))} />
    </div>
  );
}
