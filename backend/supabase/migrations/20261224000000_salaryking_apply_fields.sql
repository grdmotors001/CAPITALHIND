alter table public.customer_loan_requests
  add column if not exists pan text,
  add column if not exists dob date,
  add column if not exists purpose text,
  add column if not exists father_name text,
  add column if not exists income_mode text,
  add column if not exists salary_day smallint;
