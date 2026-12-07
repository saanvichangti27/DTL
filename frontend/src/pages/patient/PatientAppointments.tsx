import { CalendarPlus, CalendarX2 } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AppointmentLine, BookModal } from "../../components/Appointments";
import { Button, Empty, ErrorNote, Select, Spinner } from "../../components/ui";
import { api, type Appointment, type MyOverview } from "../../lib/api";
import { useAction, useApi } from "../../lib/hooks";

export default function PatientAppointments() {
  const [params, setParams] = useSearchParams();
  const { data, error, loading, reload } = useApi<Appointment[]>("/me/appointments");
  const { data: ov } = useApi<MyOverview>("/me/overview");
  const [open, setOpen] = useState(!!params.get("book"));
  const [moving, setMoving] = useState<Appointment | null>(null);
  const [recordId, setRecordId] = useState<string>("");
  const { busy, error: actErr, run } = useAction();

  const records = ov?.records ?? [];
  const pid = recordId || records[0]?.id;
  const upcoming = (data ?? []).filter((a) => a.status === "booked" && !a.is_past).reverse();
  const past = (data ?? []).filter((a) => !(a.status === "booked" && !a.is_past));

  const cancel = async (a: Appointment) => {
    const reason = window.prompt("Cancel this appointment? You can tell the clinic why (optional):", "");
    if (reason === null) return;
    if (await run(a.id, () => api(`/appointments/${a.id}/status`, { method: "PUT", body: { status: "cancelled", cancel_reason: reason || null } }))) reload();
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-3">
        <h1 className="text-2xl font-extrabold">Appointments</h1>
        <Button onClick={() => setOpen(true)} disabled={!pid}><CalendarPlus className="h-4 w-4" /> Book</Button>
      </div>
      {records.length > 1 && (
        <label className="flex items-center gap-2 text-sm font-semibold">
          Doctor
          <Select value={pid} onChange={(e) => setRecordId(e.target.value)} className="max-w-60">
            {records.map((r) => <option key={r.id} value={r.id}>{r.doctor_name}</option>)}
          </Select>
        </label>
      )}
      <ErrorNote>{error || actErr}</ErrorNote>
      {ov && !records.length && <ErrorNote>Your account is not linked to a clinic yet. Ask your doctor to add you with this email.</ErrorNote>}
      {loading && !data ? <Spinner /> : (
        <>
          <section>
            <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-ink-500">Coming up</h2>
            {!upcoming.length ? (
              <Empty icon={<CalendarX2 className="h-8 w-8" />} title="No upcoming appointments">Tap “Book” to choose a time that suits you.</Empty>
            ) : (
              <ul className="flex flex-col gap-2">
                {upcoming.map((a) => (
                  <li key={a.id} className="rounded-2xl border border-sand-200 bg-white p-3">
                    <AppointmentLine a={a} showDoctor />
                    <div className="mt-3 flex gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setMoving(a)}>Change time</Button>
                      <Button variant="danger" size="sm" busy={busy === a.id} onClick={() => cancel(a)}>Cancel</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {past.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-ink-500">Earlier</h2>
              <ul className="flex flex-col gap-2">
                {past.map((a) => <li key={a.id} className="rounded-2xl border border-sand-200 bg-white p-3 opacity-90"><AppointmentLine a={a} showDoctor /></li>)}
              </ul>
            </section>
          )}
        </>
      )}
      {pid && (
        <BookModal open={open} onClose={() => { setOpen(false); if (params.get("book")) setParams({}, { replace: true }); }} patientId={pid} role="patient"
          initialDate={params.get("book")} studyId={params.get("study")} onDone={reload} />
      )}
      {moving && <BookModal open onClose={() => setMoving(null)} patientId={moving.patient_id} role="patient" appointment={moving} onDone={reload} />}
    </div>
  );
}
