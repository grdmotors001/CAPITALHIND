-- TVR is now done by any Staff member (no assignment). Who did it, when, and the remark are saved.
alter table public.loan_applications
  add column if not exists tvr_done_by_staff_id uuid references public.staff_accounts(id) on delete set null,
  add column if not exists tvr_done_by_name text,
  add column if not exists tvr_done_at timestamptz,
  add column if not exists tvr_remarks text;

create index if not exists loan_applications_tvr_done_at_idx on public.loan_applications(tvr_done_at);
