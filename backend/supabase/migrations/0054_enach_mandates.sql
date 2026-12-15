-- eNACH (Cashfree Subscription) mandates. emandate_records (0022) used uuid loan_id, but
-- loan_applications.id is bigint, so we add proper columns instead of reusing loan_id.
alter table public.emandate_records
  add column if not exists loan_application_id bigint references public.loan_applications(id) on delete cascade,
  add column if not exists customer_phone text,
  add column if not exists subscription_id text,
  add column if not exists cf_subscription_id text,
  add column if not exists max_amount numeric(12,2),
  add column if not exists gateway_response jsonb,
  add column if not exists updated_at timestamptz not null default now();
create unique index if not exists emandate_subscription_uidx on public.emandate_records(subscription_id) where subscription_id is not null;
create index if not exists emandate_loan_app_idx on public.emandate_records(loan_application_id, created_at desc);
alter table public.emandate_records enable row level security;
