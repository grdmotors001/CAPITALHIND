-- Field Executive trip planning: pickup / collection visits requested by Tele Callers,
-- with a pickup location (home or other) and optional map coordinates.

create table if not exists public.collection_visits (
  id uuid primary key default gen_random_uuid(),
  loan_application_id bigint not null references public.loan_applications(id) on delete cascade,
  requested_by uuid references public.users(id) on delete set null,   -- tele caller
  assigned_fe_id uuid references public.users(id) on delete set null, -- FE who will go
  visit_type text not null default 'collection' check (visit_type in ('collection','fi','other')),
  location_type text not null default 'home' check (location_type in ('home','other')),
  address text,
  landmark text,
  latitude numeric(10,6),
  longitude numeric(10,6),
  geo_source text check (geo_source in ('telecaller','fe_pin','gps','geocoded')),
  contact_phone text,
  expected_amount numeric(12,2),
  visit_date date not null default current_date,
  time_slot text,
  notes text,
  status text not null default 'pending' check (status in ('pending','done','skipped','cancelled')),
  sort_order int,
  completed_at timestamptz,
  outcome_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists collection_visits_fe_date_idx
  on public.collection_visits(assigned_fe_id, visit_date, status);
create index if not exists collection_visits_loan_idx
  on public.collection_visits(loan_application_id, created_at desc);

-- Cache for customer HOME address coordinates (so we geocode / pin only once).
alter table public.customer_profiles add column if not exists home_latitude numeric(10,6);
alter table public.customer_profiles add column if not exists home_longitude numeric(10,6);

alter table public.collection_visits enable row level security;
