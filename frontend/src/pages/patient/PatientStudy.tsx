import { ArrowLeft, FileText, History, ListChecks, ScanLine, Sparkles } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { DoctorBadge } from "../../components/Badges";
import { BodyPartPicker } from "../../components/BodyPartPicker";
import { CarePlanView, DailyChecklist, RedFlagCard } from "../../components/CarePlan";
import { ExplainPanel } from "../../components/Explain";
import { XrayViewer } from "../../components/XrayViewer";
import { Button, Card, ErrorNote, Spinner } from "../../components/ui";
import { api, type Study } from "../../lib/api";
import { formatDate, todayISO, useApi } from "../../lib/hooks";
import { FollowupLine } from "./PatientHome";

export default function PatientStudy() {
  const { id } = useParams();
  const { data: st, setData, error, loading } = useApi<Study>(`/studies/${id}`);
  const { data: priors } = useApi<Study[]>(`/studies/${id}/priors`);

  if (loading && !st) return <Spinner />;
  if (!st) return <ErrorNote>{error ?? "Result not found"}</ErrorNote>;
  const f = st.finding;
  const plan = st.care_plan;

  return (
    <div className="flex flex-col gap-5">
      <Link to="/me" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-500"><ArrowLeft className="h-4 w-4" /> My results</Link>

      <section className={`flex items-center gap-4 rounded-3xl p-5 ${f.has_fracture ? "bg-clay-soft/70" : "bg-teal-soft/70"}`}>
        <BodyPartPicker value={st.body_part} alert={!!f.has_fracture} size={140} />
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-xs font-bold uppercase tracking-wide text-ink-500">{st.body_part_label} · {formatDate(st.taken_on)}</span>
          <h1 className={`text-2xl font-extrabold leading-tight ${f.has_fracture ? "text-clay" : "text-teal-brand"}`}>{f.label}</h1>
          <DoctorBadge small />
        </div>
      </section>

      {f.notes && (
        <Card title="Your doctor says">
          <p className="text-[15px] text-ink-700">{f.notes}</p>
        </Card>
      )}

      <FollowupLine fu={st.followup} />

      {plan?.daily?.length > 0 && (
        <Card title={`Today's care · ${formatDate(todayISO())}`} icon={<ListChecks className="h-5 w-5 text-teal-brand" />}>
          <DailyChecklist
            items={plan.daily}
            checklist={st.checklist ?? {}}
            onChange={async (done) => {
              const next = await api<Study>(`/studies/${st.id}/checklist`, { method: "PUT", body: { day: todayISO(), done } });
              setData(next);
            }}
          />
        </Card>
      )}

      <RedFlagCard items={plan?.red_flags ?? []} />

      <Card title="Your care plan" action={plan?.approved ? <DoctorBadge small /> : undefined}>
        <CarePlanView plan={plan} hideDaily />
      </Card>

      <Card title="Need it in simpler words?" icon={<Sparkles className="h-5 w-5 text-ai" />}>
        <ExplainPanel studyId={st.id} large />
      </Card>

      <Card title="Your X-ray" icon={<ScanLine className="h-5 w-5 text-teal-brand" />}>
        <XrayViewer study={st} hideBoxes heightClass="h-[52vh] min-h-[300px]" initialView={st.image_urls.heatmap ? "heatmap" : "original"}
          caption={st.image_urls.heatmap ? <p className="text-xs text-ink-500">The coloured glow shows the area the AI marked, which your doctor then checked. Lines and labels are your doctor's markings.</p> : undefined} />
      </Card>

      {!!priors?.length && (
        <Card title="Earlier X-rays of this area" icon={<History className="h-5 w-5 text-teal-brand" />}>
          <ul className="flex flex-col gap-2">
            {priors.map((p) => (
              <li key={p.id}>
                <Link to={`/me/studies/${p.id}`} className="flex justify-between rounded-xl bg-sand-100 px-3 py-2 text-sm hover:bg-sand-200">
                  <span className="font-semibold">{formatDate(p.taken_on)}</span>
                  <span className={p.finding.has_fracture ? "text-clay" : "text-teal-brand"}>{p.finding.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <a href={`/report/${st.id}`} target="_blank" rel="noreferrer" className="self-center">
        <Button variant="secondary" size="lg"><FileText className="h-5 w-5" /> Printable report</Button>
      </a>
    </div>
  );
}
