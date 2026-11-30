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

alter table users    enable row level security;
alter table patients enable row level security;
alter table studies  enable row level security;

-- Storage: create a PRIVATE bucket named "xrays" (Storage -> New bucket, Public = off).
insert into storage.buckets (id, name, public)
values ('xrays', 'xrays', false)
on conflict (id) do nothing;
