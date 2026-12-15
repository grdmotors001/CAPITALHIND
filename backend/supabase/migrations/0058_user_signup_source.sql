-- 0058_user_signup_source.sql
-- Run in Supabase SQL Editor AFTER 0057_salaryking_loans.sql.
--
-- Marks accounts that were created from the Salary King app, so Manage Accounts can show a badge.

alter table public.users
  add column if not exists signup_source text
    check (signup_source in ('salaryking'));

-- Existing "apply only" accounts that already sent a Salary King loan request.
update public.users u
   set signup_source = 'salaryking'
 where u.signup_source is null
   and u.account_scope = 'apply_only'
   and exists (select 1 from public.customer_loan_requests r
                where r.user_id = u.id and r.source = 'salaryking');
