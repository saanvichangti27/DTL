import { ArrowLeft, Ban, Printer } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { Logo } from "../components/Layout";
import { Button, ErrorNote, Spinner } from "../components/ui";
import { api, type Prescription } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDate, useAction, useApi } from "../lib/hooks";

export default function PrescriptionPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { data: rx, setData, error, loading } = useApi<Prescription>(`/prescriptions/${id}`);
  const { busy, error: actErr, run } = useAction();
  if (loading && !rx) return <Spinner />;
  if (!rx) return <div className="p-6"><ErrorNote>{error ?? "Prescription not found"}</ErrorNote></div>;
  const p = rx.patient;

  const cancel = async () => {
    const reason = window.prompt("Cancel this prescription? Reason for the patient (optional):", "");
    if (reason === null) return;
    const r = await run("cancel", () => api<Prescription>(`/prescriptions/${rx.id}/cancel`, { method: "PUT", body: { reason: reason || null } }));
    if (r) setData({ ...rx, ...r });
  };

  return (
    <div className="min-h-screen bg-sand-100 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-3xl flex-wrap justify-between gap-2 px-4">
        <Button variant="ghost" onClick={() => nav(-1)}><ArrowLeft className="h-4 w-4" /> Back</Button>
        <div className="flex gap-2">
          {user?.role === "doctor" && rx.status === "active" && <Button variant="danger" busy={busy === "cancel"} onClick={cancel}><Ban className="h-4 w-4" /> Cancel prescription</Button>}
          <Button onClick={() => window.print()}><Printer className="h-4 w-4" /> Print / Save as PDF</Button>
        </div>
      </div>
      <div className="no-print mx-auto max-w-3xl px-4"><ErrorNote>{actErr}</ErrorNote></div>
      <article className="relative mx-auto flex max-w-3xl flex-col gap-5 bg-white p-8 shadow-sm print:max-w-none print:p-0 print:shadow-none">
        {rx.status === "cancelled" && (
          <div className="rounded-xl border-2 border-red-300 bg-red-50 px-4 py-2 text-center font-extrabold text-red-800">
            CANCELLED{rx.cancel_reason ? ` — ${rx.cancel_reason}` : ""}. Do not use this prescription.
          </div>
        )}
        <header className="flex items-start justify-between border-b-2 border-teal-brand pb-4">
          <Logo />
          <div className="text-right text-sm">
            <div className="text-lg font-extrabold">{rx.doctor_name}</div>
            <div className="text-xs text-ink-500">Prescription · Ref. {rx.id.slice(0, 8).toUpperCase()}</div>
            <div className="text-xs text-ink-500">Date: {formatDate(rx.issued_on)}</div>
          </div>
        </header>
        <section className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
          <KV k="Patient" v={p?.name ?? "—"} />
          <KV k="Age / gender" v={[p?.age != null ? `${p.age} y` : null, p?.gender].filter(Boolean).join(" · ") || "—"} />
          <KV k="Phone" v={p?.phone || "—"} />
          <KV k="Valid until" v={rx.ends_on ? formatDate(rx.ends_on) : "As directed"} />
        </section>
        <div className={`rounded-xl px-3 py-2 text-sm ${rx.allergies?.length ? "border border-red-200 bg-red-50 text-red-900" : "bg-sand-100"}`}>
          <b>Allergies: </b>{rx.allergies?.length ? rx.allergies.map((a) => a.substance).join(", ") : rx.no_known_allergies ? "No known allergies" : "Not recorded"}
        </div>
        {rx.diagnosis && <div className="text-sm"><b>Diagnosis: </b>{rx.diagnosis}</div>}
        <section>
          <div className="mb-2 text-3xl font-extrabold text-teal-brand">℞</div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-sand-200 text-left text-xs font-bold uppercase tracking-wide text-ink-500">
                <th className="py-2 pr-2">#</th><th className="pr-2">Medicine</th><th className="pr-2">Dose</th><th className="pr-2">How often</th><th className="pr-2">Days</th><th>Instructions</th>
              </tr>
            </thead>
            <tbody>
              {rx.items.map((it, i) => (
                <tr key={i} className="border-b border-sand-100 align-top">
                  <td className="py-2 pr-2 font-bold">{i + 1}</td>
                  <td className="py-2 pr-2"><div className="font-extrabold">{it.medicine}</div><div className="text-xs text-ink-500">{[it.strength, it.form].filter(Boolean).join(" · ")}</div></td>
                  <td className="py-2 pr-2 font-semibold">{it.dose}</td>
                  <td className="py-2 pr-2 font-semibold">{it.frequency}</td>
                  <td className="py-2 pr-2 font-semibold">{it.duration_days ?? "—"}</td>
                  <td className="py-2">{it.instructions || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        {rx.notes && <div className="whitespace-pre-wrap rounded-xl bg-sand-100 p-3 text-sm"><b>Notes: </b>{rx.notes}</div>}
        {user?.role === "doctor" && rx.allergy_warnings?.length ? (
          <div className="no-print rounded-xl bg-clay-soft p-3 text-xs text-clay"><b>Allergy warnings acknowledged when issued:</b> {rx.allergy_warnings.join("; ")}</div>
        ) : null}
        <footer className="mt-6 flex items-end justify-between border-t border-sand-200 pt-4 text-xs text-ink-500">
          <span>Written by the doctor. No medicine on this prescription was suggested by AI.</span>
          <span className="text-right"><span className="mb-6 block">&nbsp;</span>Signature: {rx.doctor_name}</span>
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
