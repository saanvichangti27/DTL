import { Bell, CalendarDays, FileText, Pill, ScanLine, Stethoscope, AlarmClock } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, type Notification } from "../lib/api";
import { formatDate } from "../lib/hooks";

const ICONS: Record<string, typeof Bell> = {
  appointment: CalendarDays,
  reminder: AlarmClock,
  visit: Stethoscope,
  prescription: Pill,
  document: FileText,
  result: ScanLine,
};

/** Bell with unread count; polls every 60 s while the tab is visible. */
export function NotificationBell({ align = "right" }: { align?: "left" | "right" }) {
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  const loc = useLocation();

  const load = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    api<{ items: Notification[]; unread: number }>("/notifications")
      .then((r) => {
        setItems(r.items);
        setUnread(r.unread);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const t = window.setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", load);
    };
  }, [load]);

  useEffect(load, [loc.pathname, load]);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, [open]);

  const markAll = async () => {
    await api("/notifications/read", { body: {} }).catch(() => {});
    setItems((xs) => xs.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })));
    setUnread(0);
  };

  const openItem = async (n: Notification) => {
    setOpen(false);
    if (!n.read_at) {
      api("/notifications/read", { body: { ids: [n.id] } }).catch(() => {});
      setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
      setUnread((u) => Math.max(0, u - 1));
    }
    if (n.link) nav(n.link);
  };

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="relative rounded-xl p-2 text-ink-700 hover:bg-sand-200" aria-label={`Notifications (${unread} unread)`}>
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-clay px-1 text-[11px] font-extrabold text-white">{unread > 9 ? "9+" : unread}</span>
        )}
      </button>
      {open && (
        <div className={`fixed inset-x-3 top-16 z-50 overflow-hidden rounded-2xl border border-sand-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:top-11 sm:w-[380px] ${align === "right" ? "sm:right-0" : "sm:left-0"}`}>
          <div className="flex items-center justify-between border-b border-sand-200 px-4 py-2.5">
            <span className="font-extrabold">Notifications</span>
            {unread > 0 && <button onClick={markAll} className="text-xs font-bold text-teal-brand">Mark all read</button>}
          </div>
          <ul className="max-h-[60vh] overflow-y-auto">
            {!items.length && <li className="px-4 py-8 text-center text-sm text-ink-500">Nothing new.</li>}
            {items.map((n) => {
              const Icon = ICONS[n.kind] ?? Bell;
              return (
                <li key={n.id}>
                  <button onClick={() => openItem(n)} className={`flex w-full gap-3 px-4 py-3 text-left hover:bg-sand-50 ${n.read_at ? "" : "bg-teal-soft/40"}`}>
                    <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${n.read_at ? "text-ink-500" : "text-teal-brand"}`} />
                    <div className="min-w-0">
                      <div className={`text-sm ${n.read_at ? "font-semibold" : "font-extrabold"}`}>{n.title}</div>
                      {n.body && <div className="text-xs text-ink-500">{n.body}</div>}
                      <div className="mt-0.5 text-[11px] text-ink-500">{formatDate(n.created_at, true)}</div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
