import { Printer } from "lucide-react";
import { useParams } from "react-router-dom";
import { AiBadge, BandPill, DoctorBadge } from "../components/Badges";
import { CarePlanView, RedFlagCard } from "../components/CarePlan";
import { Logo } from "../components/Layout";
import { XrayViewer } from "../components/XrayViewer";
import { Button, ErrorNote, Spinner } from "../components/ui";
import type { ReportData } from "../lib/api";
import { formatDate, useApi } from "../lib/hooks";
import { useAuth } from "../lib/auth";

export default function ReportPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, loading } = useApi<ReportData>(`/studies/${id}/report`);

  if (loading && !data) return <Spinner />;
  if (!data) return <div className="p-6"><ErrorNote>{error ?? "Report not found"}</ErrorNote></div>;
  const { study: st, patient, doctor } = data;
  const f = st.finding;
  const ai = st.ai_finding;

  return (
    <div className="min-h-screen bg-sand-100 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-3xl justify-end gap-2 px-4">
        <Button onClick={() => window.print()}><Printer className="h-4 w-4" /> Print / Save as PDF</Button>
      </div>
      <article className="mx-auto flex max-w-3xl flex-col gap-5 bg-white p-8 shadow-sm print:max-w-none print:p-0 print:shadow-none">
        <header className="flex items-start justify-between border-b-2 border-teal-brand pb-4">
          <Logo />
          <div className="text-right text-xs text-ink-500">
            <div className="text-sm font-extrabold text-ink-900">Bone X-ray report</div>
            <div>Generated {formatDate(data.generated_at, true)}</div>
            <div>Ref. {st.id.slice(0, 8).toUpperCase()}</div>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
          <KV k="Patient" v={patient.name} />
          <KV k="Age / gender" v={[patient.age != null ? `${patient.age} y` : null, patient.gender].filter(Boolean).join(" · ") || "—"} />
          <KV k="Area" v={st.body_part_label} />
          <KV k="X-ray date" v={formatDate(st.taken_on)} />
          <KV k="Doctor" v={doctor.name || "—"} />
          <KV k="Status" v={st.status === "reviewed" ? "Reviewed" : "Awaiting review"} />
          {st.followup?.due_date && <KV k="Follow-up" v={`${formatDate(st.followup.due_date)}${st.followup.note ? ` · ${st.followup.note}` : ""}`} />}
        </section>

        <section className="grid gap-5 sm:grid-cols-[1fr_1.1fr]">
          <div className="flex flex-col gap-2">
            <XrayViewer study={st} bare initialView={st.image_urls.heatmap ? "heatmap" : "original"} hideBoxes heightClass="h-80" />
            <p className="text-[11px] text-ink-500">
              {st.image_urls.heatmap ? "Coloured glow: area marked by the AI. " : ""}
              {st.annotations?.length ? "Lines and labels: doctor's markings." : ""}
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-ink-500">Finding</h2>
            <div>
              {f.source === "doctor" ? <DoctorBadge small name={st.review?.reviewer_name} /> : <AiBadge small />}
              <div className={`mt-1 text-xl font-extrabold ${f.has_fracture ? "text-clay" : "text-teal-brand"}`}>{f.label}</div>
              {f.notes && <p className="mt-1 text-sm text-ink-700">{f.notes}</p>}
            </div>
            {user?.role === "doctor" && (
              <div className="rounded-xl bg-sand-100 p-3 text-sm">
                <div className="mb-1 flex items-center gap-1.5"><AiBadge small /> <BandPill band={ai?.band} /></div>
                <div className="font-semibold">{ai?.label}</div>
                {st.review && <div className="text-xs text-ink-500">{st.review.agrees_with_ai ? "Doctor agreed with the AI." : "Doctor's finding differs from the AI."}</div>}
              </div>
            )}
            {user?.role === "doctor" && st.clinical_note && (
              <div className="text-sm"><span className="font-bold">Clinical note: </span>{st.clinical_note}</div>
            )}
            {data.priors.length > 0 && (
              <div className="text-sm">
                <div className="font-bold">Earlier X-rays of this area</div>
                <ul className="text-ink-700">
                  {data.priors.map((p) => <li key={p.id}>{formatDate(p.taken_on)}: {p.finding}</li>)}
                </ul>
              </div>
            )}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-ink-500">
            Care plan{" "}
            <span className="normal-case tracking-normal">
              {st.care_plan?.approved ? <DoctorBadge small name={st.care_plan.approved_by} /> : <span className="text-clay">(not yet approved by the doctor)</span>}
            </span>
          </h2>
          <CarePlanView plan={st.care_plan} />
        </section>

        <RedFlagCard items={st.care_plan?.red_flags ?? []} />

        <footer className="border-t border-sand-200 pt-3 text-[11px] text-ink-500">
          {data.disclaimer} No medicines are recommended in this report; take medicines only as prescribed by your doctor.
        </footer>
      </article>
    </div>
  );
}

const KV = ({ k, v }: { k: string; v: string }) => (
  <div className="py-1">
    <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">{k}</div>
    <div className="font-bold">{v}</div>
  </div>
);
