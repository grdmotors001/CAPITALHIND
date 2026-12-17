create table if not exists public.loan_registers (
  id bigserial primary key,
  register_no text not null,
  state text not null check (state in ('Delhi','UP')),
  register_type text not null check (register_type in ('new','old')),
  total_pages int not null check (total_pages > 0),
  used_upto int not null default 0 check (used_upto >= 0 and used_upto <= total_pages),
  code text not null unique,  -- e.g. DL-NEW-12 (this is what gets assigned to the telecaller)
  created_at timestamptz not null default now()
);
alter table public.loan_registers enable row level security;

alter table public.loan_applications
  add column if not exists register_id bigint references public.loan_registers(id),
  add column if not exists register_page_no int,
  add column if not exists security_type text,
  add column if not exists loan_product text,
  add column if not exists case_type text,
  add column if not exists priority text,
  add column if not exists branch text;

-- Only one loan per page.
create unique index if not exists loan_applications_register_page_uq
  on public.loan_applications(register_id, register_page_no) where register_id is not null;
