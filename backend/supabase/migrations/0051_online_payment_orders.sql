-- Online EMI payments (Cashfree): one row per order. Receipt is posted into loan_receipts when the payment succeeds.
create table if not exists public.online_payment_orders (
  id uuid primary key default gen_random_uuid(),
  order_id text not null unique,
  loan_application_id bigint not null references public.loan_applications(id) on delete cascade,
  customer_phone text,
  amount numeric(12,2) not null check (amount > 0),
  status text not null default 'CREATED' check (status in ('CREATED','PAID','FAILED')),
  cf_payment_id text,
  receipt_no text,
  gateway_response jsonb,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists online_payment_orders_loan_idx on public.online_payment_orders(loan_application_id, created_at desc);
alter table public.online_payment_orders enable row level security;
