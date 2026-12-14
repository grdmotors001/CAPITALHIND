-- 0052_customer_login_approval.sql
-- New customers (OTP / Google first login) must be approved by an admin before they can log in.
-- Run in Supabase SQL Editor.

alter table public.users
  add column if not exists approval_status text not null default 'approved'
    check (approval_status in ('pending', 'approved', 'rejected')),
  add column if not exists approved_by uuid references public.users(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists rejection_reason text;

-- NOTE: default 'approved' means every EXISTING account (customers, staff, admin) stays approved,
-- so nobody is locked out. Only brand-new customer accounts created by verify-otp / google-login
-- are inserted as 'pending'.

create index if not exists users_customer_pending_idx
  on public.users (created_at desc)
  where role = 'customer' and approval_status = 'pending';
