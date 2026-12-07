-- DTL-XRay database schema (run once in the Supabase SQL editor)
-- The backend uses the SERVICE key, which bypasses RLS. RLS is enabled with no
-- policies so the public anon key cannot read anything.

create table if not exists users (
  id            uuid primary key,
  email         text not null unique,
  password_hash text not null,
  name          text not null,
  role          text not null check (role in ('doctor', 'patient')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz
);

create table if not exists patients (
  id         uuid primary key,
  doctor_id  uuid not null references users(id) on delete cascade,
  user_id    uuid references users(id) on delete set null,
  name       text not null,
  age        int,
  gender     text,
  phone      text,
  email      text,
  notes      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists patients_doctor_idx on patients(doctor_id);
create index if not exists patients_user_idx   on patients(user_id);
create index if not exists patients_email_idx  on patients(email);

create table if not exists studies (
  id            uuid primary key,
  patient_id    uuid not null references patients(id) on delete cascade,
  doctor_id     uuid not null references users(id) on delete cascade,
  body_part     text not null check (body_part in ('wrist', 'elbow', 'shoulder')),
  taken_on      date,
  clinical_note text,
  status        text not null default 'pending_review' check (status in ('pending_review', 'reviewed')),
  image_path    text,
  heatmap_path  text,
  overlay_path  text,
  ai_finding    jsonb,   -- model output: has_fracture, label, score, band, boxes, ...
  review        jsonb,   -- doctor decision: confirmed / edited / rejected
  annotations   jsonb not null default '[]'::jsonb,
  care_plan     jsonb,   -- daily / avoid / movement / red_flags / note / approved
  followup      jsonb,   -- due_date, note
  checklist     jsonb not null default '{}'::jsonb,  -- patient's daily ticks
  ai_text_cache jsonb not null default '{}'::jsonb,  -- cached Gemini explanations
  created_at    timestamptz not null default now(),
  updated_at    timestamptz
);
create index if not exists studies_patient_idx on studies(patient_id);
create index if not exists studies_doctor_status_idx on studies(doctor_id, status);

-- ---------------------------------------------------------------- Phase 1: portal
-- Safe to re-run on an existing database.
alter table users    add column if not exists schedule jsonb;   -- doctor: days, start, end, slot_min
alter table patients add column if not exists address  text;
alter table patients add column if not exists medical  jsonb not null default '{}'::jsonb;
  -- medical: blood_group, allergies[{substance,reaction,severity}], conditions[], surgeries[],
  --          medications[{name,dose,frequency}], emergency_contact{name,relation,phone}

create table if not exists appointments (
  id           uuid primary key,
  doctor_id    uuid not null references users(id) on delete cascade,
  patient_id   uuid not null references patients(id) on delete cascade,
  starts_at    text not null,            -- clinic local time, 'YYYY-MM-DDTHH:MM'
  duration_min int  not null default 20,
  kind         text not null default 'consultation'
               check (kind in ('consultation', 'follow_up', 'xray', 'procedure')),
  reason       text,
  status       text not null default 'booked'
               check (status in ('booked', 'checked_in', 'completed', 'cancelled', 'no_show')),
  booked_by    text not null default 'doctor' check (booked_by in ('doctor', 'patient')),
  study_id     uuid references studies(id) on delete set null,   -- follow-up for this X-ray
  visit_id     uuid,
  cancel_reason text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz
);
create index if not exists appointments_doctor_idx  on appointments(doctor_id, starts_at);
create index if not exists appointments_patient_idx on appointments(patient_id);

create table if not exists visits (
  id              uuid primary key,
  doctor_id       uuid not null references users(id) on delete cascade,
  patient_id      uuid not null references patients(id) on delete cascade,
  appointment_id  uuid references appointments(id) on delete set null,
  visit_date      date not null,
  status          text not null default 'draft' check (status in ('draft', 'signed')),
  complaint       text,
  history         text,
  examination     text,
  diagnosis       text,
  plan            text,
  patient_advice  text,
  private_note    text,                                -- doctor only, never shown to the patient
  vitals          jsonb not null default '{}'::jsonb,  -- bp_sys, bp_dia, pulse, temp_c, spo2, weight_kg, height_cm
  study_ids       jsonb not null default '[]'::jsonb,
  addenda         jsonb not null default '[]'::jsonb,
  signed_at       timestamptz,
  signed_by       text,
  ai_text_cache   jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz
);
create index if not exists visits_patient_idx on visits(patient_id);
create index if not exists visits_doctor_idx  on visits(doctor_id, status);

create table if not exists prescriptions (
  id          uuid primary key,
  doctor_id   uuid not null references users(id) on delete cascade,
  patient_id  uuid not null references patients(id) on delete cascade,
  visit_id    uuid references visits(id) on delete set null,
  items       jsonb not null default '[]'::jsonb,  -- medicine, strength, form, dose, frequency, duration_days, instructions
  notes       text,
  status      text not null default 'active' check (status in ('active', 'cancelled')),
  issued_on   date not null,
  ends_on     date,
  doctor_name text,
  cancel_reason text,
  allergy_warnings jsonb,   -- warnings the doctor acknowledged when issuing
  created_at  timestamptz not null default now(),
  updated_at  timestamptz
);
create index if not exists prescriptions_patient_idx on prescriptions(patient_id);

create table if not exists documents (
  id            uuid primary key,
  patient_id    uuid not null references patients(id) on delete cascade,
  doctor_id     uuid not null references users(id) on delete cascade,
  uploaded_by   uuid not null references users(id) on delete cascade,
  uploader_role text not null check (uploader_role in ('doctor', 'patient')),
  uploader_name text,
  category      text not null check (category in ('lab_report', 'imaging', 'discharge', 'prescription', 'other')),
  title         text not null,
  doc_date      date,
  notes         text,
  file_path     text not null,
  content_type  text not null,
  size_bytes    int,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz
);
create index if not exists documents_patient_idx on documents(patient_id);

create table if not exists notifications (
  id          uuid primary key,
  user_id     uuid not null references users(id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text,
  link        text,
  dedupe_key  text,
  read_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz
);
create index if not exists notifications_user_idx on notifications(user_id, read_at);
create index if not exists notifications_dedupe_idx on notifications(user_id, dedupe_key);

alter table users         enable row level security;
alter table patients      enable row level security;
alter table studies       enable row level security;
alter table appointments  enable row level security;
alter table visits        enable row level security;
alter table prescriptions enable row level security;
alter table documents     enable row level security;
alter table notifications enable row level security;

-- Storage: create a PRIVATE bucket named "xrays" (Storage -> New bucket, Public = off).
insert into storage.buckets (id, name, public)
values ('xrays', 'xrays', false)
on conflict (id) do nothing;
