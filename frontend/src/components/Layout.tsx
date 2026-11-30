import { ClipboardList, FlaskConical, LogOut, Users } from "lucide-react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/hooks";
import type { Meta } from "../lib/api";

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <img src="/favicon.svg" alt="" className={small ? "h-7 w-7" : "h-9 w-9"} />
      <div className="leading-tight">
        <div className={`font-extrabold tracking-tight text-ink-900 ${small ? "text-base" : "text-lg"}`}>DTL-XRay</div>
        {!small && <div className="text-[11px] font-semibold text-ink-500">Bone X-ray care</div>}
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
            <NavLink to="/doctor/queue" className={link}><ClipboardList className="h-4 w-4" /> <span className="hidden sm:inline">Review queue</span></NavLink>
            <NavLink to="/doctor/patients" className={link}><Users className="h-4 w-4" /> <span className="hidden sm:inline">Patients</span></NavLink>
          </nav>
          <div className="ml-auto"><UserChip /></div>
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

export function PatientLayout() {
  return (
    <div className="min-h-screen">
      <header className="no-print sticky top-0 z-30 border-b border-sand-200 bg-sand-50/90 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <NavLink to="/me"><Logo small /></NavLink>
          <UserChip />
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-5">
        <Outlet />
      </main>
    </div>
  );
}
