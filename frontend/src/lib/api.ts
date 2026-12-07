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
  address?: string | null;
  notes?: string | null;
  medical?: Medical;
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

// ---------------------------------------------------------------- portal (Phase 1)
export type AppointmentKind = "consultation" | "follow_up" | "xray" | "procedure";
export type AppointmentStatus = "booked" | "checked_in" | "completed" | "cancelled" | "no_show";

export interface PatientBrief {
  id: string;
  name: string;
  age?: number | null;
  gender?: string | null;
  phone?: string | null;
}

export interface Appointment {
  id: string;
  doctor_id: string;
  patient_id: string;
  starts_at: string; // local 'YYYY-MM-DDTHH:MM'
  ends_at: string;
  duration_min: number;
  kind: AppointmentKind;
  kind_label: string;
  reason?: string | null;
  status: AppointmentStatus;
  booked_by: Role;
  study_id?: string | null;
  visit_id?: string | null;
  cancel_reason?: string | null;
  is_past: boolean;
  doctor_name: string;
  patient?: PatientBrief;
  created_at: string;
}

export interface Schedule {
  days: number[]; // 0 = Monday
  start: string;
  end: string;
  slot_min: number;
  break_start?: string | null;
  break_end?: string | null;
  off_dates: string[];
}

export interface Vitals {
  bp_sys?: number | null;
  bp_dia?: number | null;
  pulse?: number | null;
  temp_c?: number | null;
  spo2?: number | null;
  weight_kg?: number | null;
  height_cm?: number | null;
  pain_score?: number | null;
}

export interface StudyBrief {
  id: string;
  taken_on?: string;
  body_part: BodyPart;
  body_part_label: string;
  status: Study["status"];
  label: string | null;
  has_fracture: boolean | null;
  source: "ai" | "doctor";
}

export interface Visit {
  id: string;
  doctor_id: string;
  patient_id: string;
  appointment_id?: string | null;
  visit_date: string;
  status: "draft" | "signed";
  complaint?: string | null;
  history?: string | null;
  examination?: string | null;
  diagnosis?: string | null;
  plan?: string | null;
  patient_advice?: string | null;
  private_note?: string | null;
  vitals: Vitals;
  study_ids: string[];
  addenda: { text: string; at: string; by: string }[];
  signed_at?: string | null;
  signed_by?: string | null;
  doctor_name: string;
  patient?: PatientBrief;
  studies?: StudyBrief[];
  all_studies?: StudyBrief[];
  prescriptions?: Prescription[];
  allergies?: Allergy[];
  created_at: string;
  updated_at?: string | null;
}

export interface RxItem {
  medicine: string;
  strength?: string | null;
  form?: string | null;
  dose: string;
  frequency: string;
  duration_days?: number | null;
  instructions?: string | null;
}

export interface Prescription {
  id: string;
  doctor_id: string;
  patient_id: string;
  visit_id?: string | null;
  items: RxItem[];
  notes?: string | null;
  status: "active" | "cancelled";
  issued_on: string;
  ends_on?: string | null;
  doctor_name: string;
  cancel_reason?: string | null;
  allergy_warnings?: string[] | null;
  is_current: boolean;
  patient?: PatientBrief;
  allergies?: Allergy[];
  no_known_allergies?: boolean;
  diagnosis?: string | null;
  created_at: string;
}

export interface Allergy {
  substance: string;
  reaction?: string | null;
  severity?: "mild" | "moderate" | "severe" | null;
}

export interface EmergencyContact {
  name?: string | null;
  relation?: string | null;
  phone?: string | null;
}

export interface Medical {
  blood_group?: string | null;
  allergies?: Allergy[];
  no_known_allergies?: boolean;
  conditions?: string[];
  surgeries?: string[];
  medications?: { name: string; dose?: string | null; frequency?: string | null }[];
  emergency_contact?: EmergencyContact | null;
  updated_by?: string;
  updated_at?: string;
}

export type DocCategory = "lab_report" | "imaging" | "discharge" | "prescription" | "other";

export interface DocumentRec {
  id: string;
  patient_id: string;
  uploaded_by: string;
  uploader_role: Role;
  uploader_name?: string;
  category: DocCategory;
  category_label: string;
  title: string;
  doc_date?: string | null;
  notes?: string | null;
  content_type: string;
  size_bytes?: number;
  url: string;
  patient?: PatientBrief;
  created_at: string;
}

export type VitalsRow = Vitals & { date: string; visit_id: string };

export interface Chart {
  medical: Medical;
  address?: string | null;
  appointments: Appointment[];
  visits: Visit[];
  prescriptions: Prescription[];
  documents: DocumentRec[];
  vitals: VitalsRow[];
}

export interface PortalMeta {
  appointment_kinds: { id: AppointmentKind; label: string }[];
  document_categories: { id: DocCategory; label: string }[];
  medicines: string[];
  forms: string[];
  frequencies: string[];
  default_schedule: Schedule;
  book_ahead_days: number;
  max_upload_mb: number;
}

export interface Notification {
  id: string;
  kind: string;
  title: string;
  body?: string | null;
  link?: string | null;
  read_at?: string | null;
  created_at: string;
}

export interface DoctorSummary {
  today: string;
  appointments_today: Appointment[];
  pending_reviews: number;
  draft_visits: Visit[];
  week: { date: string; count: number }[];
  patient_uploads: DocumentRec[];
  patient_count: number;
}

export interface MyRecord {
  id: string;
  name: string;
  age?: number | null;
  gender?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  doctor_name: string;
  medical: Medical;
  vitals: VitalsRow[];
  documents: DocumentRec[];
  current_medicines: (RxItem & { issued_on: string; ends_on?: string | null })[];
}

export interface MyOverview {
  records: { id: string; doctor_id: string; doctor_name: string }[];
  upcoming: Appointment[];
  latest_visit: Visit | null;
  current_prescriptions: Prescription[];
}
