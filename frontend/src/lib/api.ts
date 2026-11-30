export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") || "http://localhost:8000";

const TOKEN_KEY = "dtl.token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage blocked: session only */
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

function errorText(body: unknown, status: number): string {
  if (body && typeof body === "object" && "detail" in body) {
    const d = (body as { detail: unknown }).detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d) && d.length) {
      const first = d[0] as { loc?: unknown[]; msg?: string };
      const field = first.loc?.[first.loc.length - 1];
      return `${field ? `${String(field)}: ` : ""}${first.msg ?? "Invalid input"}`;
    }
  }
  if (status === 0) return "Cannot reach the server. Is the backend running?";
  return `Request failed (${status})`;
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(API_URL + path, { method: opts.method ?? (body ? "POST" : "GET"), headers, body });
  } catch {
    throw new ApiError(0, errorText(null, 0));
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token && !path.startsWith("/auth/")) onUnauthorized?.();
    throw new ApiError(res.status, errorText(data, res.status));
  }
  return data as T;
}

export const fileUrl = (rel?: string) => (rel ? API_URL + rel : undefined);

// ---------------------------------------------------------------- types
export type Role = "doctor" | "patient";
export type BodyPart = "wrist" | "elbow" | "shoulder";
export type Band = "low" | "medium" | "high" | null;

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  created_at?: string;
}

export interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  conf: number;
}

export interface AiFinding {
  has_fracture: boolean;
  label: string;
  score: number;
  band: Band;
  boxes: Box[];
  image_width: number;
  image_height: number;
  body_part: BodyPart;
  demo: boolean;
  analyzed_at?: string;
}

export interface Review {
  decision: "confirmed" | "edited" | "rejected";
  has_fracture: boolean;
  label: string;
  notes?: string | null;
  reviewer_name?: string;
  reviewed_at?: string;
  agrees_with_ai?: boolean;
}

export interface Finding {
  source: "ai" | "doctor";
  has_fracture: boolean | null;
  label: string | null;
  band?: Band;
  notes?: string | null;
  decision?: Review["decision"];
  ai: AiFinding;
}

export interface CarePlan {
  summary?: string;
  daily: string[];
  avoid: string[];
  movement: string[];
  red_flags: string[];
  note?: string;
  approved?: boolean;
  approved_at?: string;
  approved_by?: string;
  edited?: boolean;
  source?: "template" | "doctor";
}

export type Shape =
  | { id: string; type: "pen"; color: string; points: [number, number][] }
  | { id: string; type: "line" | "arrow" | "rect" | "ellipse"; color: string; x1: number; y1: number; x2: number; y2: number }
  | { id: string; type: "text"; color: string; x: number; y: number; text: string };

export interface Study {
  id: string;
  patient_id: string;
  doctor_id: string;
  body_part: BodyPart;
  body_part_label: string;
  taken_on?: string;
  clinical_note?: string | null;
  status: "pending_review" | "reviewed";
  annotations: Shape[];
  review: Review | null;
  followup: { due_date?: string | null; note?: string | null } | null;
  checklist: Record<string, number[]>;
  ai_finding: AiFinding;
  care_plan: CarePlan;
  finding: Finding;
  image_urls: { original?: string; heatmap?: string; overlay?: string };
  patient?: { id: string; name: string; age?: number | null; gender?: string | null };
  created_at: string;
}

export interface Patient {
  id: string;
  name: string;
  age?: number | null;
  gender?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  user_id?: string | null;
  has_login?: boolean;
  study_count?: number;
  pending_count?: number;
  last_study_at?: string | null;
  created_at: string;
  studies?: Study[];
}

export interface Meta {
  body_parts: { id: BodyPart; label: string }[];
  ai: { mode: "model" | "demo" | "unavailable"; error?: string | null };
  gemini: { configured: boolean; used: number; limit: number };
  store: string;
}

export interface Explanation {
  text: string;
  source: "gemini" | "template";
  cached: boolean;
  lang: "en" | "kn";
  notice?: string;
}

export interface ReportData {
  study: Study;
  patient: { name: string; age?: number | null; gender?: string | null; phone?: string | null; email?: string | null };
  doctor: { name: string | null };
  priors: { id: string; taken_on?: string; finding: string }[];
  generated_at: string;
  disclaimer: string;
}
