alter table public.loan_applications
  add column if not exists loan_terms jsonb,
  add column if not exists cibil_report boolean;

alter table public.loan_applications drop constraint if exists loan_applications_case_status_check;
alter table public.loan_applications add constraint loan_applications_case_status_check
  check (case_status in ('active','hold','theft','recovery','suit_filed','closed','written_off','settled','termination','vehicle_seized','rejected'));

-- Loans that are already running should stay in the CIBIL export.
update public.loan_applications set cibil_report = true
where loan_account_no is not null and cibil_report is null;
