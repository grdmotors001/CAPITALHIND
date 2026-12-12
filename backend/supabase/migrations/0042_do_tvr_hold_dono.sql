alter table public.loan_applications
  add column if not exists do_tvr_remarks text,
  add column if not exists do_hold_remarks text;

create sequence if not exists public.do_no_seq;

create or replace function public.next_do_no() returns text language sql as $$
  select 'DO-' || extract(year from current_date)::int || '-' || lpad(nextval('public.do_no_seq')::text, 4, '0');
$$;
