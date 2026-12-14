alter table public.emi_schedule
  add column if not exists insurance_amount numeric not null default 0;
