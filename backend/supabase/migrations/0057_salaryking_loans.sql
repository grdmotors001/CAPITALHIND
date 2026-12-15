-- 0057_salaryking_loans.sql
-- Run in Supabase SQL Editor AFTER 0056_salaryking_source.sql.
--
-- Salary King requests can now be converted into real loan applications
-- (POST /api/admin/convert-loan-request). This adds the columns that tell
-- GRD loans, Salary King loans and manual loans apart, and links a request to its loan.

-- NOTE: loan_applications.loan_product already exists ("Type of Loan": Rickshaw / Loader /
-- 3 Wheeler / Personal / Property, chosen in Create Loan). We do NOT touch it; `source` is the discriminator.
alter table public.loan_applications
  add column if not exists source text
    check (source in ('grd', 'salaryking', 'manual'));

-- Label the loans that already exist (NULL source = unknown / older data).
update public.loan_applications la
   set source = 'grd'
  from public.dealer_master d
 where la.source is null and la.dealer_id = d.id and d.grd_dealer_id is not null;

update public.loan_applications
   set source = 'manual'
 where source is null and application_no like 'CHF-MAN-%';

create index if not exists loan_applications_source_idx on public.loan_applications (source);

-- Link a Salary King request to the loan created from it (one request -> at most one loan).
alter table public.customer_loan_requests
  add column if not exists loan_application_id bigint
    references public.loan_applications(id) on delete set null;

create unique index if not exists customer_loan_requests_loan_app_uidx
  on public.customer_loan_requests (loan_application_id)
  where loan_application_id is not null;
