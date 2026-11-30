import { ClipboardCheck, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { AiBadge, BandPill, DemoChip } from "../../components/Badges";
import { Button, Empty, ErrorNote, Spinner } from "../../components/ui";
import { api, fileUrl, type Meta, type Study } from "../../lib/api";
import { formatDate, useApi } from "../../lib/hooks";

export default function Queue() {
  const { data, error, loading, reload } = useApi<Study[]>("/studies/queue");
  const { data: meta } = useApi<Meta>("/meta");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const reanalyzeDemo = async () => {
    setBusy(true);
    try {
      const r = await api<{ reanalyzed: number }>("/studies/reanalyze-demo", { method: "POST" });
      setMsg(`Re-analysed ${r.reanalyzed} X-ray(s) with the trained model.`);
      reload();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const suspected = data?.filter((s) => s.ai_finding?.has_fracture).length ?? 0;
  const anyDemo = data?.some((s) => s.ai_finding?.demo);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Review queue</h1>
          <p className="text-sm text-ink-500">
            {data ? `${data.length} waiting · ${suspected} with a suspected fracture (shown first)` : "X-rays waiting for your review"}
          </p>
        </div>
        <div className="flex gap-2">
          {meta?.ai.mode === "model" && anyDemo && (
            <Button variant="clay" onClick={reanalyzeDemo} busy={busy}>Re-run AI on demo results</Button>
          )}
          <Button variant="secondary" onClick={reload}><RefreshCw className="h-4 w-4" /> Refresh</Button>
        </div>
      </div>
      {msg && <div className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-semibold text-teal-brand">{msg}</div>}
      <ErrorNote>{error}</ErrorNote>
      {loading && !data ? (
        <Spinner />
      ) : !data?.length ? (
        <Empty icon={<ClipboardCheck className="h-10 w-10" />} title="All caught up">
          New X-rays appear here after you upload them from a <Link className="font-bold text-teal-brand" to="/doctor/patients">patient's page</Link>.
        </Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((s) => <QueueCard key={s.id} s={s} />)}
        </div>
      )}
    </div>
  );
}

function QueueCard({ s }: { s: Study }) {
  const f = s.ai_finding;
  const thumb = fileUrl(s.image_urls.overlay || s.image_urls.original);
  return (
    <Link to={`/doctor/studies/${s.id}`} className="group overflow-hidden rounded-2xl border border-sand-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="relative h-44 bg-[#141110]">
        {thumb && <img src={thumb} alt="" className="h-full w-full object-contain opacity-95 group-hover:opacity-100" loading="lazy" />}
        <div className={`absolute left-0 top-0 h-full w-1.5 ${f?.has_fracture ? "bg-clay" : "bg-teal-brand"}`} />
        <div className="absolute right-2 top-2 flex gap-1">{f?.demo && <DemoChip />}</div>
      </div>
      <div className="flex flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-extrabold">{s.patient?.name ?? "Patient"}</div>
            <div className="text-xs text-ink-500">
              {[s.patient?.age != null ? `${s.patient.age} y` : null, s.patient?.gender, s.body_part_label, formatDate(s.taken_on)].filter(Boolean).join(" · ")}
            </div>
          </div>
        </div>
        <div className={`text-sm font-bold ${f?.has_fracture ? "text-clay" : "text-teal-brand"}`}>{f?.label}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          <AiBadge small />
          <BandPill band={f?.band} />
        </div>
      </div>
    </Link>
  );
}
