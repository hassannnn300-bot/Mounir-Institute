-- Run once in the Supabase SQL Editor (2 December 2026). Saves every 1-to-1 and Maqamaat Mastery assessment sent from
-- assessment.html (through api/assessment.js), so the owners see it on /admin/leads.html with its recitation. Before
-- this, the page only downloaded the recording to the applicant's device and opened an email draft they had to attach
-- it to by hand, so recordings were lost when they didn't. The recording itself is kept in the private "recitations"
-- Storage bucket, under assessments/YYYY-MM-DD/name-<assessment id>.ext. Only the server (service role) can read or
-- write this table. Running this again is safe.
create table if not exists public.assessments (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 programme text not null check (programme in ('one_to_one', 'mastery')),
 name text not null,
 email text not null,
 phone text not null,
 q1 text not null,
 q2 text not null,
 q3 text not null,
 notes text,
 foundations_recommended boolean not null default false
);
alter table public.assessments enable row level security;
create index if not exists assessments_created_idx on public.assessments(created_at);
