import { CalendarPlus, Clock } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api, type Appointment, type AppointmentKind, type Role } from "../lib/api";
import { addDays, formatSlot, formatTime, todayISO, useAction, weekdayName } from "../lib/hooks";
import { STATUS_LABEL, STATUS_STYLE, usePortalMeta } from "../lib/portal";
import { Button, ErrorNote, Field, Input, Modal, Select, Spinner } from "./ui";

export function StatusPill({ status }: { status: Appointment["status"] }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>;
}

/** Free slots for one day, from the patient's doctor's schedule. */
function SlotPicker({ patientId, date, value, onChange, excludeTime }: { patientId: string; date: string; value: string | null; onChange: (v: string) => void; excludeTime?: string }) {
  const [slots, setSlots] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setSlots(null);
    setErr(null);
    api<{ slots: string[] }>(`/patients/${patientId}/slots?date=${date}`)
      .then((r) => setSlots(r.slots.filter((s) => s !== excludeTime)))
      .catch((e) => setErr((e as Error).message));
  }, [patientId, date, excludeTime]);
  if (err) return <ErrorNote>{err}</ErrorNote>;
  if (!slots) return <Spinner label="Finding free times…" />;
  if (!slots.length) return <p className="rounded-xl bg-sand-100 px-3 py-4 text-center text-sm text-ink-500">No free times on this day. Try another date.</p>;
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {slots.map((s) => (
        <button
          type="button"
          key={s}
          onClick={() => onChange(s)}
          className={`rounded-xl border px-2 py-2 text-sm font-bold transition ${value === s ? "border-teal-brand bg-teal-brand text-white" : "border-sand-300 bg-white hover:border-teal-brand/50"}`}
        >
          {formatTime(s)}
        </button>
      ))}
    </div>
  );
}

function DayStrip({ value, onChange, days }: { value: string; onChange: (d: string) => void; days: number }) {
  const today = todayISO();
  const list = Array.from({ length: days }, (_, i) => addDays(today, i));
  return (
    <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      {list.map((d) => (
        <button
          type="button"
          key={d}
          onClick={() => onChange(d)}
          className={`flex w-14 shrink-0 flex-col items-center rounded-xl border py-1.5 transition ${value === d ? "border-teal-brand bg-teal-brand text-white" : "border-sand-300 bg-white hover:border-teal-brand/50"}`}
        >
          <span className="text-[11px] font-semibold uppercase opacity-80">{weekdayName(d)}</span>
          <span className="text-lg font-extrabold leading-none">{Number(d.slice(8))}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Book a new appointment, or move an existing one (pass `appointment`).
 * Patients pick from free slots. Doctors can also type any time (e.g. an extra patient).
 */
export function BookModal({
  open, onClose, patientId, role, initialDate, studyId, appointment, onDone, defaultKind,
}: {
  open: boolean; onClose: () => void; patientId: string; role: Role; initialDate?: string | null; studyId?: string | null;
  appointment?: Appointment | null; onDone: (a: Appointment) => void; defaultKind?: AppointmentKind;
}) {
  const meta = usePortalMeta();
  const today = todayISO();
  const start = initialDate && initialDate >= today ? initialDate : appointment ? appointment.starts_at.slice(0, 10) : today;
  const [date, setDate] = useState(start);
  const [time, setTime] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [kind, setKind] = useState<AppointmentKind>(appointment?.kind ?? defaultKind ?? (studyId ? "follow_up" : "consultation"));
  const [reason, setReason] = useState(appointment?.reason ?? "");
  const [duration, setDuration] = useState(String(appointment?.duration_min ?? 20));
  const { busy, error, run } = useAction();

  useEffect(() => {
    if (open) {
      setDate(start);
      setTime(null);
      setManual(false);
      setReason(appointment?.reason ?? "");
      setKind(appointment?.kind ?? defaultKind ?? (studyId ? "follow_up" : "consultation"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const kinds = (meta?.appointment_kinds ?? []).filter((k) => role === "doctor" || k.id === "consultation" || k.id === "follow_up");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!time) return;
    const starts_at = `${date}T${time}`;
    const res = await run("save", () =>
      appointment
        ? api<Appointment>(`/appointments/${appointment.id}`, {
            method: "PUT",
            body: role === "doctor" ? { starts_at, reason: reason || null, kind, duration_min: Number(duration) } : { starts_at, reason: reason || null },
          })
        : api<Appointment>(`/patients/${patientId}/appointments`, {
            body: { starts_at, kind, reason: reason || null, study_id: studyId || null, ...(role === "doctor" && manual ? { duration_min: Number(duration) } : {}) },
          }),
    );
    if (res) {
      onDone(res);
      onClose();
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={appointment ? "Change appointment time" : "Book an appointment"} wide>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {appointment && <p className="rounded-xl bg-sand-100 px-3 py-2 text-sm">Now: <b>{formatSlot(appointment.starts_at)}</b></p>}
        <div>
          <span className="mb-2 block text-sm font-semibold text-ink-700">Day</span>
          <DayStrip value={date} onChange={(d) => { setDate(d); setTime(null); }} days={role === "patient" ? 21 : 30} />
          {role === "doctor" && (
            <Input type="date" className="mt-2 max-w-48" value={date} min={today} onChange={(e) => { if (e.target.value) { setDate(e.target.value); setTime(null); } }} />
          )}
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold text-ink-700">Time</span>
            {role === "doctor" && (
              <button type="button" className="text-xs font-bold text-teal-brand" onClick={() => { setManual(!manual); setTime(null); }}>
                {manual ? "Pick a free slot" : "Enter any time"}
              </button>
            )}
          </div>
          {manual ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start"><Input type="time" required value={time ?? ""} onChange={(e) => setTime(e.target.value || null)} /></Field>
              <Field label="Length (minutes)"><Input type="number" min={5} max={240} step={5} value={duration} onChange={(e) => setDuration(e.target.value)} /></Field>
            </div>
          ) : (
            <SlotPicker patientId={patientId} date={date} value={time} onChange={setTime} excludeTime={appointment && appointment.starts_at.slice(0, 10) === date ? appointment.starts_at.slice(11, 16) : undefined} />
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
          <Field label="Type">
            <Select value={kind} onChange={(e) => setKind(e.target.value as AppointmentKind)} disabled={role === "patient" && !!appointment}>
              {kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </Select>
          </Field>
          <Field label={role === "patient" ? "What is it about? (optional)" : "Reason"}>
            <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="e.g. pain in right wrist" />
          </Field>
        </div>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" size="lg" busy={busy === "save"} disabled={!time}>
          <CalendarPlus className="h-4 w-4" /> {time ? `${appointment ? "Move to" : "Book"} ${formatSlot(`${date}T${time}`)}` : "Choose a time"}
        </Button>
      </form>
    </Modal>
  );
}

export function AppointmentLine({ a, showPatient, showDoctor }: { a: Appointment; showPatient?: boolean; showDoctor?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="flex w-16 shrink-0 flex-col items-center rounded-xl bg-sand-100 py-1.5">
        <span className="text-[11px] font-semibold uppercase text-ink-500">{weekdayName(a.starts_at.slice(0, 10))}</span>
        <span className="text-lg font-extrabold leading-none">{Number(a.starts_at.slice(8, 10))}</span>
        <span className="text-[10px] font-semibold text-ink-500">{new Date(a.starts_at.slice(0, 10) + "T00:00:00").toLocaleDateString("en-IN", { month: "short" })}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-extrabold"><Clock className="h-3.5 w-3.5 text-ink-500" />{formatTime(a.starts_at.slice(11, 16))}</span>
          <span className="text-xs font-semibold text-ink-500">{a.kind_label} · {a.duration_min} min</span>
          <StatusPill status={a.status} />
        </div>
        <div className="truncate text-sm text-ink-700">
          {showPatient && a.patient ? <b>{a.patient.name}</b> : null}
          {showPatient && a.patient && a.reason ? " · " : null}
          {a.reason}
          {showDoctor ? <span className="text-ink-500">{a.reason ? " · " : ""}{a.doctor_name}</span> : null}
        </div>
        {a.status === "cancelled" && a.cancel_reason && <div className="text-xs text-red-700">Reason: {a.cancel_reason}</div>}
      </div>
    </div>
  );
}
