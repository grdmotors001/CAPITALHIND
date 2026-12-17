-- Location of a Field Executive at the moment a photo / document is uploaded (FE Timeline).
-- Receipts already store this on loan_receipts (0063); attendance punches come from GRD.
-- A separate table keeps the history even if the document is later replaced.
create table if not exists public.fe_location_events (
  id uuid primary key default gen_random_uuid(),
  fe_user_id uuid not null references public.users(id) on delete cascade,
  event_type text not null default 'photo' check (event_type in ('photo')),
  happened_at timestamptz not null default now(),
  loan_application_id bigint references public.loan_applications(id) on delete set null,
  doc_type text,
  latitude numeric(10,6),
  longitude numeric(10,6),
  accuracy_m numeric(8,1),
  location_status text check (location_status in ('captured','denied','unavailable')),
  created_at timestamptz not null default now()
);
create index if not exists fe_location_events_fe_time_idx on public.fe_location_events(fe_user_id, happened_at);
alter table public.fe_location_events enable row level security;
