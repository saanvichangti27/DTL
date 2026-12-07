import { CalendarDays, ClipboardList, FlaskConical, FolderHeart, Home, LogOut, Pill, Stethoscope, Users } from "lucide-react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/hooks";
import type { Meta } from "../lib/api";
import { NotificationBell } from "./Notifications";

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <img src="/favicon.svg" alt="" className={small ? "h-7 w-7" : "h-9 w-9"} />
      <div className="leading-tight">
        <div className={`font-extrabold tracking-tight text-ink-900 ${small ? "text-base" : "text-lg"}`}>DTL-XRay</div>
        {!small && <div className="text-[11px] font-semibold text-ink-500">Clinic &amp; bone X-ray care</div>}
      </div>
    </div>
  );
}

function UserChip() {
  const { user, logout } = useAuth();
  return (
    <div className="flex items-center gap-2">
      <div className="hidden text-right sm:block">
        <div className="text-sm font-bold">{user?.name}</div>
        <div className="text-[11px] capitalize text-ink-500">{user?.role}</div>
      </div>
      <button onClick={logout} className="rounded-xl p-2 text-ink-500 hover:bg-sand-200" title="Sign out" aria-label="Sign out">
        <LogOut className="h-5 w-5" />
      </button>
    </div>
  );
}

export function DoctorLayout() {
  const { data: meta } = useApi<Meta>("/meta");
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold transition ${isActive ? "bg-teal-soft text-teal-brand" : "text-ink-700 hover:bg-sand-100"}`;
  return (
    <div className="min-h-screen">
      <header className="no-print sticky top-0 z-30 border-b border-sand-200 bg-sand-50/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1680px] items-center gap-4 px-4 py-3 lg:px-6">
          <Logo />
          <nav className="flex gap-1">
            <NavLink to="/doctor/schedule" className={link}><CalendarDays className="h-4 w-4" /> <span className="hidden md:inline">Schedule</span></NavLink>
            <NavLink to="/doctor/queue" className={link}><ClipboardList className="h-4 w-4" /> <span className="hidden md:inline">X-ray queue</span></NavLink>
            <NavLink to="/doctor/patients" className={link}><Users className="h-4 w-4" /> <span className="hidden md:inline">Patients</span></NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-1"><NotificationBell /><UserChip /></div>
        </div>
        {meta?.ai.mode === "demo" && (
          <div className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-1.5 text-center text-xs font-semibold text-amber-900">
            <FlaskConical className="h-3.5 w-3.5" /> Demo mode: AI results are placeholders until the trained model is installed.
          </div>
        )}
        {meta?.ai.mode === "unavailable" && (
          <div className="bg-red-100 px-4 py-1.5 text-center text-xs font-semibold text-red-900">AI is unavailable. Uploads will fail until it is fixed.</div>
        )}
      </header>
      <main className="mx-auto max-w-[1680px] px-4 py-6 lg:px-6">
        <Outlet />
      </main>
    </div>
  );
}

const PATIENT_TABS = [
  { to: "/me", label: "Home", icon: Home, end: true },
  { to: "/me/appointments", label: "Visits", icon: CalendarDays },
  { to: "/me/visits", label: "Notes", icon: Stethoscope },
  { to: "/me/medicines", label: "Medicines", icon: Pill },
  { to: "/me/record", label: "Record", icon: FolderHeart },
];

export function PatientLayout() {
  return (
    <div className="min-h-screen pb-20 sm:pb-0">
      <header className="no-print sticky top-0 z-30 border-b border-sand-200 bg-sand-50/90 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-3">
          <NavLink to="/me"><Logo small /></NavLink>
          <nav className="hidden gap-1 sm:flex">
            {PATIENT_TABS.map((t) => (
              <NavLink key={t.to} to={t.to} end={t.end}
                className={({ isActive }) => `rounded-xl px-2.5 py-1.5 text-sm font-bold ${isActive ? "bg-teal-soft text-teal-brand" : "text-ink-700 hover:bg-sand-100"}`}>
                {t.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-1"><NotificationBell /><UserChip /></div>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-5">
        <Outlet />
      </main>
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t border-sand-200 bg-white/95 backdrop-blur sm:hidden" aria-label="Main">
        {PATIENT_TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end}
            className={({ isActive }) => `flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-bold ${isActive ? "text-teal-brand" : "text-ink-500"}`}>
            <t.icon className="h-5 w-5" />
            {t.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
