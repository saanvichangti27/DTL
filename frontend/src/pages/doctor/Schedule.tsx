import { CalendarDays, ChevronLeft, ChevronRight, ClipboardList, FilePen, FileText, Plus, Settings2, Stethoscope, UserX, X } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AppointmentLine, BookModal } from "../../components/Appointments";
import { Button, Card, Empty, ErrorNote, Field, Input, Modal, Select, Spinner } from "../../components/ui";
import { api, fileUrl, type Appointment, type AppointmentStatus, type DoctorSummary, type Patient, type Schedule, type Visit } from "../../lib/api";
import { addDays, formatDate, formatTime, todayISO, useAction, useApi, weekdayName } from "../../lib/hooks";
import { WEEKDAYS } from "../../lib/portal";

interface DayData {
  date: string;
  schedule: Schedule;
  free_slots: string[];
  appointments: Appointment[];
}

export default function SchedulePage() {
  const [params, setParams] = useSearchParams();
  const date = params.get("date") || todayISO();
  const setDate = (d: string) => setParams(d === todayISO() ? {} : { date: d }, { replace: true });
  const { data: sum, reload: reloadSum } = useApi<DoctorSummary>("/doctor/summary");
  const { data: day, error, loading, reload } = useApi<DayData>(`/appointments?date=${date}`);
  const [booking, setBooking] = useState(false);
  const [settings, setSettings] = useState(false);
  const refresh = () => {
    reload();
    reloadSum();
  };

  const isToday = date === todayISO();
  const active = day?.appointments.filter((a) => a.status !== "cancelled") ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Schedule</h1>
          <p className="text-sm text-ink-500">{new Date(todayISO() + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setSettings(true)}><Settings2 className="h-4 w-4" /> Working hours</Button>
          <Button onClick={() => setBooking(true)}><Plus className="h-4 w-4" /> New appointment</Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={<CalendarDays className="h-5 w-5" />} label="Appointments today" value={sum?.appointments_today.filter((a) => a.status !== "cancelled").length} onClick={() => setDate(todayISO())} />
        <Stat icon={<ClipboardList className="h-5 w-5" />} label="X-rays to review" value={sum?.pending_reviews} to="/doctor/queue" tone={sum?.pending_reviews ? "clay" : undefined} />
        <Stat icon={<FilePen className="h-5 w-5" />} label="Unsigned visit notes" value={sum?.draft_visits.length} tone={sum?.draft_visits.length ? "clay" : undefined} />
        <Stat icon={<FileText className="h-5 w-5" />} label="New patient uploads (7 days)" value={sum?.patient_uploads.length} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day"><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="secondary" size="sm" onClick={() => setDate(addDays(date, 1))} aria-label="Next day"><ChevronRight className="h-4 w-4" /></Button>
            {!isToday && <Button variant="ghost" size="sm" onClick={() => setDate(todayISO())}>Today</Button>}
            <h2 className="ml-1 text-lg font-extrabold">{isToday ? "Today" : weekdayName(date, true)}, {formatDate(date)}</h2>
            <Input type="date" className="ml-auto max-w-44" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </div>
          {sum && (
            <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
              {sum.week.map((w) => (
                <button key={w.date} onClick={() => setDate(w.date)}
                  className={`flex w-16 shrink-0 flex-col items-center rounded-xl border py-1.5 ${w.date === date ? "border-teal-brand bg-teal-brand text-white" : "border-sand-200 bg-white hover:bg-sand-50"}`}>
                  <span className="text-[11px] font-semibold uppercase opacity-80">{weekdayName(w.date)}</span>
                  <span className="text-lg font-extrabold leading-none">{Number(w.date.slice(8))}</span>
                  <span className="text-[10px] font-bold opacity-80">{w.count ? `${w.count} booked` : "—"}</span>
                </button>
              ))}
            </div>
          )}
          <ErrorNote>{error}</ErrorNote>
          {loading && !day ? <Spinner /> : !day?.appointments.length ? (
            <Empty icon={<CalendarDays className="h-8 w-8" />} title="No appointments">
              {day && !day.schedule.days.includes((new Date(date + "T00:00:00").getDay() + 6) % 7) ? "The clinic is closed on this day." : day?.schedule.off_dates.includes(date) ? "You marked this day as off." : `${day?.free_slots.length ?? 0} free slots on this day.`}
            </Empty>
          ) : (
            <>
              <p className="mb-3 text-sm text-ink-500">{active.length} appointment(s) · {day.free_slots.length} free slot(s) left</p>
              <ul className="flex flex-col gap-2">
                {day.appointments.map((a) => <ApptRow key={a.id} a={a} onChanged={refresh} />)}
              </ul>
            </>
          )}
        </Card>

        <div className="flex flex-col gap-6">
          <Card title="Unsigned visit notes" icon={<FilePen className="h-5 w-5 text-clay" />}>
            {!sum?.draft_visits.length ? <p className="text-sm text-ink-500">All visit notes are signed.</p> : (
              <ul className="flex flex-col gap-2">
                {sum.draft_visits.map((v: Visit) => (
                  <li key={v.id}><Link to={`/doctor/visits/${v.id}`} className="flex items-center justify-between rounded-xl bg-sand-100 px-3 py-2 text-sm hover:bg-sand-200">
                    <span><b>{v.patient?.name}</b> · {formatDate(v.visit_date)}</span><ChevronRight className="h-4 w-4" />
                  </Link></li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Uploaded by patients" icon={<FileText className="h-5 w-5 text-teal-brand" />}>
            {!sum?.patient_uploads.length ? <p className="text-sm text-ink-500">No new uploads this week.</p> : (
              <ul className="flex flex-col gap-2">
                {sum.patient_uploads.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 rounded-xl bg-sand-100 px-3 py-2 text-sm">
                    <a href={fileUrl(d.url)} target="_blank" rel="noreferrer" className="min-w-0 hover:text-teal-brand">
                      <div className="truncate font-bold">{d.title}</div>
                      <div className="text-xs text-ink-500">{d.category_label} · {formatDate(d.created_at)}</div>
                    </a>
                    {d.patient && <Link to={`/doctor/patients/${d.patient.id}?tab=documents`} className="shrink-0 text-xs font-bold text-teal-brand">{d.patient.name}</Link>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <NewAppointment open={booking} onClose={() => setBooking(false)} date={date} onDone={(a) => { setDate(a.starts_at.slice(0, 10)); refresh(); }} />
      <ScheduleModal open={settings} onClose={() => setSettings(false)} onSaved={refresh} />
    </div>
  );
}

function Stat({ icon, label, value, to, onClick, tone }: { icon: ReactNode; label: string; value?: number; to?: string; onClick?: () => void; tone?: "clay" }) {
  const inner = (
    <div className="flex items-center gap-3 rounded-2xl border border-sand-200 bg-white p-4 transition hover:shadow-sm">
      <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone === "clay" ? "bg-clay-soft text-clay" : "bg-teal-soft text-teal-brand"}`}>{icon}</div>
      <div>
        <div className="text-2xl font-extrabold leading-none">{value ?? "–"}</div>
        <div className="text-xs font-semibold text-ink-500">{label}</div>
      </div>
    </div>
  );
  if (to) return <Link to={to}>{inner}</Link>;
  if (onClick) return <button className="text-left" onClick={onClick}>{inner}</button>;
  return inner;
}

function ApptRow({ a, onChanged }: { a: Appointment; onChanged: () => void }) {
  const nav = useNavigate();
  const { busy, error, run } = useAction();
  const [moving, setMoving] = useState(false);
  const status = async (s: AppointmentStatus) => {
    let cancel_reason: string | null = null;
    if (s === "cancelled") {
      const r = window.prompt("Cancel this appointment? Reason for the patient (optional):", "");
      if (r === null) return;
      cancel_reason = r || null;
    }
    if (await run(s, () => api(`/appointments/${a.id}/status`, { method: "PUT", body: { status: s, cancel_reason } }))) onChanged();
  };
  const startVisit = async () => {
    const v = await run("visit", () => api<Visit>(`/patients/${a.patient_id}/visits`, { body: { appointment_id: a.id } }));
    if (v) nav(`/doctor/visits/${v.id}`);
  };
  const open = a.status === "booked" || a.status === "checked_in";
  return (
    <li className={`rounded-2xl border p-3 ${a.status === "checked_in" ? "border-ai/40 bg-ai-soft/30" : "border-sand-200 bg-white"}`}>
      <div className="flex flex-col gap-2.5">
        <AppointmentLine a={a} showPatient />
        <div className="flex flex-wrap gap-1.5 sm:pl-[76px]">
          {a.patient && <Link to={`/doctor/patients/${a.patient_id}`}><Button variant="ghost" size="sm">Chart</Button></Link>}
          {a.status === "booked" && <Button variant="secondary" size="sm" busy={busy === "checked_in"} onClick={() => status("checked_in")}>Check in</Button>}
          {open && <Button size="sm" busy={busy === "visit"} onClick={startVisit}><Stethoscope className="h-4 w-4" /> {a.visit_id ? "Open visit" : "Start visit"}</Button>}
          {a.status === "completed" && a.visit_id && <Link to={`/doctor/visits/${a.visit_id}`}><Button variant="secondary" size="sm">Visit note</Button></Link>}
          {a.status === "booked" && <Button variant="ghost" size="sm" onClick={() => setMoving(true)}>Move</Button>}
          {a.status === "booked" && a.is_past && <Button variant="ghost" size="sm" busy={busy === "no_show"} onClick={() => status("no_show")}><UserX className="h-4 w-4" /> No-show</Button>}
          {a.status === "booked" && <Button variant="danger" size="sm" busy={busy === "cancelled"} onClick={() => status("cancelled")}><X className="h-4 w-4" /></Button>}
          {(a.status === "cancelled" || a.status === "no_show") && !a.is_past && <Button variant="secondary" size="sm" busy={busy === "booked"} onClick={() => status("booked")}>Re-book</Button>}
        </div>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <BookModal open={moving} onClose={() => setMoving(false)} patientId={a.patient_id} role="doctor" appointment={a} onDone={onChanged} />
    </li>
  );
}

function NewAppointment({ open, onClose, date, onDone }: { open: boolean; onClose: () => void; date: string; onDone: (a: Appointment) => void }) {
  const { data: patients } = useApi<Patient[]>(open ? "/patients" : null);
  const [pid, setPid] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    if (!open) {
      setPid("");
      setQ("");
    }
  }, [open]);
  if (!open) return null;
  if (pid) return <BookModal open onClose={onClose} patientId={pid} role="doctor" initialDate={date} onDone={onDone} />;
  const list = (patients ?? []).filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) || (p.phone ?? "").includes(q));
  return (
    <Modal open onClose={onClose} title="New appointment: choose patient">
      <Input autoFocus placeholder="Search by name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="mt-3 flex max-h-80 flex-col gap-1 overflow-y-auto">
        {!patients && <Spinner />}
        {list.map((p) => (
          <li key={p.id}>
            <button onClick={() => setPid(p.id)} className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left hover:bg-sand-100">
              <span><b>{p.name}</b> <span className="text-xs text-ink-500">{[p.age != null ? `${p.age} y` : null, p.gender, p.phone].filter(Boolean).join(" · ")}</span></span>
              <ChevronRight className="h-4 w-4 text-ink-500" />
            </button>
          </li>
        ))}
        {patients && !list.length && <li className="px-3 py-4 text-sm text-ink-500">No match. Add new patients from the <Link to="/doctor/patients" className="font-bold text-teal-brand">Patients</Link> page.</li>}
      </ul>
    </Modal>
  );
}

function ScheduleModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { data } = useApi<Schedule>(open ? "/doctor/schedule" : null);
  const [s, setS] = useState<Schedule | null>(null);
  const [off, setOff] = useState("");
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (data) setS({ ...data, break_start: data.break_start ?? "", break_end: data.break_end ?? "" });
  }, [data]);
  if (!open) return null;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!s) return;
    const body = { ...s, break_start: s.break_start || null, break_end: s.break_end || null };
    if (await run("save", () => api("/doctor/schedule", { method: "PUT", body }))) {
      onSaved();
      onClose();
    }
  };
  return (
    <Modal open onClose={onClose} title="Working hours" wide>
      {!s ? <Spinner /> : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div>
            <span className="mb-2 block text-sm font-semibold text-ink-700">Clinic days</span>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((d, i) => (
                <button type="button" key={d} onClick={() => setS({ ...s, days: s.days.includes(i) ? s.days.filter((x) => x !== i) : [...s.days, i].sort() })}
                  className={`rounded-xl border px-3 py-1.5 text-sm font-bold ${s.days.includes(i) ? "border-teal-brand bg-teal-brand text-white" : "border-sand-300 bg-white"}`}>{d}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Opens"><Input type="time" required value={s.start} onChange={(e) => setS({ ...s, start: e.target.value })} /></Field>
            <Field label="Closes"><Input type="time" required value={s.end} onChange={(e) => setS({ ...s, end: e.target.value })} /></Field>
            <Field label="Slot length">
              <Select value={s.slot_min} onChange={(e) => setS({ ...s, slot_min: Number(e.target.value) })}>
                {[10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}
              </Select>
            </Field>
            <Field label="Break from" hint="Leave empty for no break"><Input type="time" value={s.break_start ?? ""} onChange={(e) => setS({ ...s, break_start: e.target.value })} /></Field>
            <Field label="Break until"><Input type="time" value={s.break_end ?? ""} onChange={(e) => setS({ ...s, break_end: e.target.value })} /></Field>
          </div>
          <div>
            <span className="mb-1 block text-sm font-semibold text-ink-700">Days off (leave, holidays)</span>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {s.off_dates.sort().map((d) => (
                <span key={d} className="inline-flex items-center gap-1 rounded-full bg-sand-200 px-2.5 py-1 text-xs font-bold">
                  {formatDate(d)}<button type="button" onClick={() => setS({ ...s, off_dates: s.off_dates.filter((x) => x !== d) })} aria-label="Remove day off">×</button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <Input type="date" min={todayISO()} value={off} onChange={(e) => setOff(e.target.value)} className="max-w-48" />
              <Button type="button" variant="secondary" disabled={!off} onClick={() => { if (!s.off_dates.includes(off)) setS({ ...s, off_dates: [...s.off_dates, off] }); setOff(""); }}>Add</Button>
            </div>
          </div>
          <p className="text-xs text-ink-500">Patients can book free slots in these hours for the next 60 days. You can still add appointments at any time yourself. Times: {formatTime(s.start)}–{formatTime(s.end)}.</p>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" busy={busy === "save"}>Save working hours</Button>
        </form>
      )}
    </Modal>
  );
}
