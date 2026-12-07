import { ArrowLeft, ChevronRight, Pill, ScanLine, Stethoscope } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { DoctorBadge } from "../../components/Badges";
import { ExplainPanel } from "../../components/Explain";
import { RxSummary } from "../../components/Prescriptions";
import { Card, Empty, ErrorNote, Spinner } from "../../components/ui";
import type { Visit } from "../../lib/api";
import { formatDate, useApi } from "../../lib/hooks";

export function PatientVisits() {
  const { data, error, loading } = useApi<Visit[]>("/me/visits");
  if (loading && !data) return <Spinner />;
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-extrabold">Visit notes</h1>
      <ErrorNote>{error}</ErrorNote>
      {!data?.length ? (
        <Empty icon={<Stethoscope className="h-10 w-10" />} title="No visit notes yet">After a clinic visit, your doctor's summary appears here.</Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.map((v) => (
            <li key={v.id}>
              <Link to={`/me/visits/${v.id}`} className="flex items-center gap-3 rounded-2xl border border-sand-200 bg-white p-4 hover:bg-sand-50">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-soft text-teal-brand"><Stethoscope className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-ink-500">{formatDate(v.visit_date)} · {v.doctor_name}</div>
                  <div className="truncate font-extrabold">{v.diagnosis || v.complaint}</div>
                </div>
                <ChevronRight className="h-5 w-5 text-ink-500" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const SECTIONS: { k: keyof Visit; label: string }[] = [
  { k: "complaint", label: "Why you came" },
  { k: "examination", label: "What the doctor checked" },
  { k: "diagnosis", label: "Diagnosis" },
  { k: "plan", label: "Plan" },
  { k: "patient_advice", label: "Advice for you" },
];

export function PatientVisit() {
  const { id } = useParams();
  const { data: v, error, loading } = useApi<Visit>(`/visits/${id}`);
  if (loading && !v) return <Spinner />;
  if (!v) return <ErrorNote>{error ?? "Visit not found"}</ErrorNote>;
  const vit = v.vitals ?? {};
  const chips = [
    vit.bp_sys && vit.bp_dia ? `BP ${vit.bp_sys}/${vit.bp_dia}` : null,
    vit.pulse ? `Pulse ${vit.pulse}/min` : null,
    vit.temp_c ? `Temp ${vit.temp_c} °C` : null,
    vit.spo2 ? `Oxygen ${vit.spo2}%` : null,
    vit.weight_kg ? `Weight ${vit.weight_kg} kg` : null,
    vit.pain_score != null ? `Pain ${vit.pain_score}/10` : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-5">
      <Link to="/me/visits" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-500"><ArrowLeft className="h-4 w-4" /> Visit notes</Link>
      <div>
        <p className="text-sm font-semibold text-ink-500">{formatDate(v.visit_date)}</p>
        <h1 className="text-2xl font-extrabold">{v.diagnosis || "Clinic visit"}</h1>
        <div className="mt-1"><DoctorBadge small name={v.doctor_name} /></div>
      </div>
      <Card>
        <dl className="flex flex-col gap-4">
          {SECTIONS.filter((s) => v[s.k]).map((s) => (
            <div key={s.k as string}>
              <dt className="text-xs font-extrabold uppercase tracking-wide text-ink-500">{s.label}</dt>
              <dd className="whitespace-pre-wrap text-[15px] font-semibold">{v[s.k] as string}</dd>
            </div>
          ))}
          {v.addenda.map((a, i) => (
            <div key={i} className="rounded-xl border-l-4 border-teal-brand bg-teal-soft/40 p-3">
              <dt className="text-xs font-bold text-ink-500">Added later · {formatDate(a.at)}</dt>
              <dd className="whitespace-pre-wrap font-semibold">{a.text}</dd>
            </div>
          ))}
        </dl>
        {chips.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5">{chips.map((c) => <span key={c} className="rounded-full bg-sand-100 px-2.5 py-1 text-xs font-bold">{c}</span>)}</div>
        )}
      </Card>
      <Card title="In simple words">
        <ExplainPanel endpoint={`/visits/${v.id}/explain`} large />
      </Card>
      {!!v.studies?.length && (
        <Card title="X-rays from this visit" icon={<ScanLine className="h-5 w-5 text-teal-brand" />}>
          <ul className="flex flex-col gap-2">
            {v.studies.map((s) => (
              <li key={s.id}><Link to={`/me/studies/${s.id}`} className="flex items-center justify-between rounded-xl bg-sand-100 px-3 py-2 hover:bg-sand-200">
                <span><span className="block text-xs text-ink-500">{s.body_part_label}</span><b className={s.has_fracture ? "text-clay" : "text-teal-brand"}>{s.label}</b></span>
                <ChevronRight className="h-4 w-4" />
              </Link></li>
            ))}
          </ul>
        </Card>
      )}
      {!!v.prescriptions?.length && (
        <Card title="Medicines" icon={<Pill className="h-5 w-5 text-teal-brand" />}>
          <div className="flex flex-col gap-2">{v.prescriptions.map((rx) => <RxSummary key={rx.id} rx={rx} />)}</div>
        </Card>
      )}
    </div>
  );
}
