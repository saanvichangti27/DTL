import { useEffect, useState } from "react";
import { api, type AppointmentStatus, type PortalMeta } from "./api";

let metaPromise: Promise<PortalMeta> | null = null;

/** Static lists for forms (appointment kinds, document categories, medicine names). Fetched once. */
export function usePortalMeta() {
  const [meta, setMeta] = useState<PortalMeta | null>(null);
  useEffect(() => {
    (metaPromise ??= api<PortalMeta>("/portal/meta")).then(setMeta).catch(() => {
      metaPromise = null;
    });
  }, []);
  return meta;
}

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  booked: "Booked",
  checked_in: "Checked in",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
};

export const STATUS_STYLE: Record<AppointmentStatus, string> = {
  booked: "bg-teal-soft text-teal-brand",
  checked_in: "bg-ai-soft text-ai",
  completed: "bg-sand-200 text-ink-700",
  cancelled: "bg-red-50 text-red-700 line-through",
  no_show: "bg-clay-soft text-clay",
};

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function formatBytes(n?: number) {
  if (!n) return "";
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
