import { ArrowLeft, CalendarClock, Columns2, FileText, HeartPulse, RefreshCw, RotateCcw, Stethoscope, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AiBadge, BandPill, DemoChip, DoctorBadge } from "../../components/Badges";
import { CarePlanEditor } from "../../components/CarePlan";
import { ExplainPanel } from "../../components/Explain";
import { XrayViewer } from "../../components/XrayViewer";
import { Button, Card, ErrorNote, Field, Input, Select, Spinner, Textarea } from "../../components/ui";
import { api, fileUrl, type CarePlan, type Shape, type Study } from "../../lib/api";
import { formatDate, useApi } from "../../lib/hooks";

export default function Review() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: st, setData, error, loading } = useApi<Study>(`/studies/${id}`);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { data: priors } = useApi<Study[]>(`/studies/${id}/priors`);
  const [compareId, setCompareId] = useState<string | null>(null);
  useEffect(() => setCompareId(null), [id]);

  if (loading && !st) return <Spinner />;
  if (!st) return <ErrorNote>{error ?? "Study not found"}</ErrorNote>;

  const call = async (what: string, path: string, method: string, body?: unknown) => {
    setBusy(what);
    setErr(null);
    try {
      const next = await api<Study>(path, { method, body });
      setData(next);
      return next;
    } catch (e) {
      setErr((e as Error).message);
      throw e;
    } finally {
      setBusy(null);
    }
  };

  const del = async () => {
    if (!window.confirm("Delete this X-ray and its results? This cannot be undone.")) return;
    setBusy("delete");
    try {
      await api(`/studies/${st.id}`, { method: "DELETE" });
      nav(`/doctor/patients/${st.patient_id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Link to={`/doctor/patients/${st.patient_id}`} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-500 hover:text-ink-900">
            <ArrowLeft className="h-4 w-4" /> {st.patient?.name}
          </Link>
          <h1 className="text-2xl font-extrabold">
            {st.body_part_label} X-ray <span className="text-base font-semibold text-ink-500">· {formatDate(st.taken_on)}</span>
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-500">
            {[st.patient?.age != null ? `${st.patient.age} years` : null, st.patient?.gender].filter(Boolean).join(" · ")}
            {st.status === "reviewed" ? <DoctorBadge small /> : <span className="rounded-full bg-clay-soft px-2 py-0.5 text-[11px] font-bold text-clay">Needs review</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/report/${st.id}`} target="_blank" rel="noreferrer">
            <Button variant="secondary"><FileText className="h-4 w-4" /> Report</Button>
          </a>
          <Button variant="secondary" busy={busy === "re"} onClick={() => call("re", `/studies/${st.id}/reanalyze`, "POST").catch(() => {})}>
            <RefreshCw className="h-4 w-4" /> Re-run AI
          </Button>
          <Button variant="danger" busy={busy === "delete"} onClick={del}><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>
      <ErrorNote>{err}</ErrorNote>

      {/* 1 column on small screens; 2 on laptops (care plan spans below); 3 on wide screens */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)] xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.9fr)_minmax(320px,1fr)]">
        {/* X-ray stays in view while the other columns scroll (wide screens) */}
        <div className="flex min-w-0 flex-col gap-5 xl:sticky xl:top-28">
          <Card>
            <XrayViewer
              study={st}
              initialView="boxes"
              heightClass="h-[58vh] min-h-[320px] xl:h-[calc(100vh-400px)]"
              onSaveAnnotations={async (shapes: Shape[]) => {
                await call("ann", `/studies/${st.id}/annotations`, "PUT", { shapes });
              }}
            />
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <FindingCard st={st} busy={busy} call={call} />
          {st.clinical_note && (
            <Card title="Clinical note" icon={<Stethoscope className="h-5 w-5 text-teal-brand" />}>
              <p className="text-sm text-ink-700">{st.clinical_note}</p>
            </Card>
          )}
          <PriorList study={st} priors={priors ?? []} compareId={compareId} onCompare={setCompareId} />
          <FollowupCard st={st} call={call} busy={busy === "fu"} />
          <Card title="Patient explanation preview">
            <p className="mb-3 text-xs text-ink-500">Shows what the patient gets when they tap these buttons. Uses the AI only when clicked; results are saved.</p>
            <ExplainPanel studyId={st.id} />
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-5 lg:col-span-2 xl:col-span-1">
          <Card title="Care plan" icon={<HeartPulse className="h-5 w-5 text-teal-brand" />}>
            <CarePlanEditor
              plan={st.care_plan}
              onSave={async (p: Partial<CarePlan> & { approve?: boolean }) => {
                await call("plan", `/studies/${st.id}/care-plan`, "PUT", p);
              }}
              onReset={async () => {
                await call("reset", `/studies/${st.id}/care-plan/reset`, "POST");
              }}
            />
          </Card>
        </div>
      </div>

      {compareId && priors?.some((p) => p.id === compareId) && (
        <CompareView study={st} priors={priors} compareId={compareId} onChange={setCompareId} />
      )}
    </div>
  );
}

type Call = (what: string, path: string, method: string, body?: unknown) => Promise<Study>;

function FindingCard({ st, busy, call }: { st: Study; busy: string | null; call: Call }) {
  const ai = st.ai_finding;
  const rv = st.review;
  const [has, setHas] = useState<boolean>(rv ? rv.has_fracture : !!ai?.has_fracture);
  const [label, setLabel] = useState(rv && rv.decision === "edited" ? rv.label : "");
  const [notes, setNotes] = useState(rv?.notes ?? "");
  const [editing, setEditing] = useState(!rv);

  useEffect(() => {
    setHas(rv ? rv.has_fracture : !!ai?.has_fracture);
    setLabel(rv && rv.decision === "edited" ? rv.label : "");
    setNotes(rv?.notes ?? "");
    setEditing(!rv);
  }, [st.id, rv, ai?.has_fracture]);

  const decision = has !== !!ai?.has_fracture ? "rejected" : label.trim() ? "edited" : "confirmed";
  const decisionText = { confirmed: "You agree with the AI", edited: "You agree, with your own wording", rejected: "You disagree with the AI" }[decision];

  const submit = () =>
    call("review", `/studies/${st.id}/review`, "PUT", { decision, has_fracture: has, label: label.trim() || null, notes: notes.trim() || null })
      .then(() => setEditing(false))
      .catch(() => {});

  return (
    <Card title="Finding">
      <div className={`rounded-2xl border p-4 ${ai?.has_fracture ? "border-clay/30 bg-clay-soft/50" : "border-teal-brand/20 bg-teal-soft/50"}`}>
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          <AiBadge small />
          <BandPill band={ai?.band} />
          {ai?.demo && <DemoChip />}
        </div>
        <div className={`text-lg font-extrabold ${ai?.has_fracture ? "text-clay" : "text-teal-brand"}`}>{ai?.label}</div>
        <p className="mt-1 text-xs text-ink-500">
          {ai?.has_fracture ? "Warm colours on the heatmap show the area the AI found suspicious." : "The AI did not mark any area. Check the image yourself before confirming."}
        </p>
      </div>

      {rv && !editing ? (
        <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-teal-brand/25 bg-white p-4">
          <DoctorBadge small name={rv.reviewer_name} />
          <div className={`text-lg font-extrabold ${rv.has_fracture ? "text-clay" : "text-teal-brand"}`}>{rv.label}</div>
          {rv.notes && <p className="text-sm text-ink-700">{rv.notes}</p>}
          <p className="text-xs text-ink-500">
            {rv.agrees_with_ai ? "Agrees with the AI" : "Differs from the AI"} · {formatDate(rv.reviewed_at, true)}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Change</Button>
            <Button size="sm" variant="ghost" busy={busy === "reopen"} onClick={() => call("reopen", `/studies/${st.id}/reopen`, "PUT").then(() => setEditing(true)).catch(() => {})}>
              <RotateCcw className="h-4 w-4" /> Back to queue
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          <span className="text-sm font-bold text-ink-700">Your decision: is there a fracture?</span>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setHas(true)} className={`rounded-xl border-2 px-3 py-2.5 text-sm font-bold ${has ? "border-clay bg-clay-soft text-clay" : "border-sand-200 bg-white text-ink-700"}`}>Yes, fracture</button>
            <button onClick={() => setHas(false)} className={`rounded-xl border-2 px-3 py-2.5 text-sm font-bold ${!has ? "border-teal-brand bg-teal-soft text-teal-brand" : "border-sand-200 bg-white text-ink-700"}`}>No fracture seen</button>
          </div>
          <Field label="Finding wording (optional)" hint={`Leave empty to use "${has ? `Fracture — ${st.body_part_label}` : `No fracture seen — ${st.body_part_label}`}"`}>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Distal radius fracture, undisplaced" />
          </Field>
          <Field label="Note for the patient and report">
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Plain words the patient will understand" />
          </Field>
          <p className={`text-xs font-semibold ${decision === "rejected" ? "text-clay" : "text-ink-500"}`}>{decisionText}.{decision === "rejected" && !st.care_plan?.edited ? " The care plan will switch to the matching template." : ""}</p>
          <div className="flex gap-2">
            <Button onClick={submit} busy={busy === "review"}>Confirm finding</Button>
            {rv && <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
          </div>
        </div>
      )}
    </Card>
  );
}

function FollowupCard({ st, call, busy }: { st: Study; call: Call; busy: boolean }) {
  const [date, setDate] = useState(st.followup?.due_date ?? "");
  const [note, setNote] = useState(st.followup?.note ?? "");
  useEffect(() => {
    setDate(st.followup?.due_date ?? "");
    setNote(st.followup?.note ?? "");
  }, [st.id, st.followup]);
  const quick = (weeks: number) => {
    const d = new Date();
    d.setDate(d.getDate() + weeks * 7);
    setDate(d.toISOString().slice(0, 10));
  };
  const dirty = date !== (st.followup?.due_date ?? "") || note !== (st.followup?.note ?? "");
  return (
    <Card title="Follow-up" icon={<CalendarClock className="h-5 w-5 text-teal-brand" />}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {[1, 2, 4, 6].map((w) => (
            <button key={w} onClick={() => quick(w)} className="rounded-full border border-sand-300 bg-white px-3 py-1 text-xs font-bold text-ink-700 hover:bg-sand-100">
              +{w} week{w > 1 ? "s" : ""}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="What happens">
            <Input list="fu-notes" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Repeat X-ray" />
            <datalist id="fu-notes">
              <option value="Repeat X-ray" />
              <option value="Cast check" />
              <option value="Cast removal" />
              <option value="Physiotherapy review" />
            </datalist>
          </Field>
        </div>
        <Button variant="secondary" disabled={!dirty} busy={busy} onClick={() => call("fu", `/studies/${st.id}/followup`, "PUT", { due_date: date || null, note: note || null }).catch(() => {})}>
          Save follow-up
        </Button>
        {st.followup?.due_date && !dirty && (
          <Link to={`/doctor/patients/${st.patient_id}?book=${st.followup.due_date}&study=${st.id}`}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-soft px-4 py-2 text-sm font-bold text-teal-brand hover:bg-teal-soft/70">
            <CalendarClock className="h-4 w-4" /> Book the follow-up appointment
          </Link>
        )}
      </div>
    </Card>
  );
}

/** Middle-column list of earlier X-rays of the same area; each opens the comparison below. */
function PriorList({ study, priors, compareId, onCompare }: { study: Study; priors: Study[]; compareId: string | null; onCompare: (id: string | null) => void }) {
  if (!priors.length) return null;
  return (
    <Card title={`Earlier ${study.body_part_label.toLowerCase()} X-rays (${priors.length})`} icon={<Columns2 className="h-5 w-5 text-teal-brand" />}>
      <ul className="flex flex-col gap-2">
        {priors.map((p) => {
          const on = compareId === p.id;
          return (
            <li key={p.id} className="flex items-center gap-3 rounded-xl border border-sand-200 p-2">
              <img src={fileUrl(p.image_urls.original)} alt="" className="h-12 w-12 shrink-0 rounded-lg bg-[#141110] object-contain" loading="lazy" />
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-semibold">{formatDate(p.taken_on)}</div>
                <div className={`truncate ${p.finding.has_fracture ? "text-clay" : "text-teal-brand"}`}>{p.finding.label}</div>
              </div>
              <Button size="sm" variant={on ? "secondary" : "primary"} onClick={() => onCompare(on ? null : p.id)}>{on ? "Close" : "Compare"}</Button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Full-width side-by-side comparison under the main grid. */
function CompareView({ study, priors, compareId, onChange }: { study: Study; priors: Study[]; compareId: string; onChange: (id: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [compareId]);
  const prior = priors.find((p) => p.id === compareId)!;
  return (
    <div ref={ref} className="scroll-mt-28">
      <Card
        title="Side-by-side comparison"
        icon={<Columns2 className="h-5 w-5 text-teal-brand" />}
        action={
          <div className="flex items-center gap-2">
            {priors.length > 1 && (
              <Select value={compareId} onChange={(e) => onChange(e.target.value)} className="w-auto">
                {priors.map((d) => <option key={d.id} value={d.id}>{formatDate(d.taken_on)} · {d.finding.label}</option>)}
              </Select>
            )}
            <Button size="sm" variant="secondary" onClick={() => onChange(null)}>Close</Button>
          </div>
        }
      >
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <div className="mb-1 text-xs font-bold text-ink-500">Earlier · {formatDate(prior.taken_on)}</div>
            <XrayViewer study={prior} initialView="original" heightClass="h-[60vh] min-h-[300px]" />
          </div>
          <div>
            <div className="mb-1 text-xs font-bold text-ink-500">Current · {formatDate(study.taken_on)}</div>
            <XrayViewer study={study} initialView="original" heightClass="h-[60vh] min-h-[300px]" />
          </div>
        </div>
      </Card>
    </div>
  );
}
