-- Father's name for borrower, guarantor and co-borrower.
-- RUN THIS BEFORE deploying the code that reads/writes father_name.
alter table public.customer_profiles   add column if not exists father_name text;
alter table public.guarantor_details   add column if not exists father_name text;
alter table public.co_borrower_details add column if not exists father_name text;
