alter table public.loan_applications
  add column if not exists vehicle_condition text check (vehicle_condition in ('new','old'));
