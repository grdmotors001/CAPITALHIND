-- 0053_google_login_and_loan_requests.sql
-- Run in Supabase SQL Editor AFTER 0052_customer_login_approval.sql.
--
-- 1) Google first-time customers with no existing record get an "apply only" account
--    (no mobile number yet -> users.phone must be optional).
-- 2) An existing customer who signs in with Google for the first time must be approved by admin:
--    the Google id is parked in pending_google_sub until admin approves.
-- 3) customer_loan_requests: "new loan apply" requests raised by customers from the portal.

alter table public.users alter column phone drop not null;   -- UNIQUE stays: many NULLs are allowed

alter table public.users
  add column if not exists account_scope text not null default 'full'
    check (account_scope in ('full', 'apply_only')),
  add column if not exists pending_google_sub text,
  add column if not exists google_link_status text
    check (google_link_status in ('pending'));

create index if not exists users_google_link_pending_idx
  on public.users (created_at desc) where google_link_status = 'pending';

create table if not exists public.customer_loan_requests (
  id bigserial primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  full_name text not null,
  phone text not null,
  email text,
  city text,
  vehicle_type text,
  vehicle_model text,
  vehicle_price numeric(12,2),
  loan_amount numeric(12,2) not null,
  tenure_months int,
  monthly_income numeric(12,2),
  remarks text,
  status text not null default 'new' check (status in ('new','contacted','converted','rejected')),
  admin_notes text,
  handled_by uuid references public.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists customer_loan_requests_user_idx on public.customer_loan_requests (user_id, created_at desc);
create index if not exists customer_loan_requests_status_idx on public.customer_loan_requests (status, created_at desc);

alter table public.customer_loan_requests enable row level security;  -- service role only, like the other tables
