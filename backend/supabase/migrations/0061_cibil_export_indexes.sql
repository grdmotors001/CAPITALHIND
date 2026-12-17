-- Speeds up the CIBIL export (guarantor / EMI / receipt lookups by loan) so it no longer hits the statement timeout.
-- Safe to run more than once. Run in Supabase SQL Editor.
create index if not exists guarantor_details_loan_idx on public.guarantor_details(loan_application_id);
create index if not exists co_borrower_details_loan_idx on public.co_borrower_details(loan_application_id);
create index if not exists emi_schedule_loan_application_idx on public.emi_schedule(loan_application_id);
create index if not exists loan_applications_cibil_export_idx
  on public.loan_applications(id)
  where cibil_report = true;
analyze public.guarantor_details;
analyze public.loan_applications;
