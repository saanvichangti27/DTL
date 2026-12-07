import { Pill } from "lucide-react";
import { RxSummary } from "../../components/Prescriptions";
import { Empty, ErrorNote, Spinner } from "../../components/ui";
import type { Prescription } from "../../lib/api";
import { daysUntil, formatDate, useApi } from "../../lib/hooks";

export default function PatientMedicines() {
  const { data, error, loading } = useApi<Prescription[]>("/me/prescriptions");
  if (loading && !data) return <Spinner />;
  const current = (data ?? []).filter((r) => r.is_current);
  const older = (data ?? []).filter((r) => !r.is_current);
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-extrabold">Medicines</h1>
      <ErrorNote>{error}</ErrorNote>
      {!data?.length ? (
        <Empty icon={<Pill className="h-10 w-10" />} title="No prescriptions yet">Prescriptions from your doctor appear here.</Empty>
      ) : (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-ink-500">Take now</h2>
            {!current.length && <p className="text-sm text-ink-500">No current medicines.</p>}
            {current.flatMap((rx) => rx.items.map((it, i) => {
              const left = daysUntil(rx.ends_on);
              return (
                <div key={`${rx.id}-${i}`} className="rounded-2xl border border-sand-200 bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-lg font-extrabold">{it.medicine} {it.strength && <span className="text-base font-bold text-ink-500">{it.strength}</span>}</div>
                      <div className="font-bold text-teal-brand">{it.dose} · {it.frequency}</div>
                      {it.instructions && <div className="text-sm text-ink-700">{it.instructions}</div>}
                    </div>
                    {left != null && <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${left <= 2 ? "bg-clay-soft text-clay" : "bg-sand-100 text-ink-700"}`}>{left === 0 ? "Last day" : `${left + 1} days left`}</span>}
                  </div>
                  <div className="mt-1 text-xs text-ink-500">From {formatDate(rx.issued_on)}{rx.ends_on ? ` to ${formatDate(rx.ends_on)}` : ""} · {rx.doctor_name}</div>
                </div>
              );
            }))}
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-ink-500">All prescriptions</h2>
            {[...current, ...older].map((rx) => <RxSummary key={rx.id} rx={rx} />)}
          </section>
        </>
      )}
      <p className="text-center text-xs text-ink-500">Take medicines only as your doctor prescribed. Ask your doctor before stopping or changing any medicine.</p>
    </div>
  );
}
