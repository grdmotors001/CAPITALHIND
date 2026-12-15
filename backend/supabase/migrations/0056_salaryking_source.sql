-- 0056_salaryking_source.sql
-- Run in Supabase SQL Editor AFTER 0055_aadhaar_encrypted.sql.
--
-- Salary King (salaryking.vercel.app) sends its loan requests into the same
-- customer_loan_requests table. `source` tells them apart from CHFPL-portal requests.

alter table public.customer_loan_requests
  add column if not exists source text not null default 'portal'
    check (source in ('portal', 'salaryking')),
  add column if not exists employment_type text;

create index if not exists customer_loan_requests_source_idx
  on public.customer_loan_requests (source, status, created_at desc);
