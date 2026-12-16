-- 0059_bank_accounts.sql
-- Run in Supabase SQL Editor AFTER 0058_user_signup_source.sql, BEFORE deploying the matching code.
--
-- 1) bank_accounts      : company bank accounts (admin can add / edit / deactivate)
-- 2) loan_receipts.bank_account_id : which bank a Bank / UPI / Cheque / Online receipt landed in
-- 3) bank_entries       : manual bank credits / debits (charges, transfers, vendor payments...) for the Bank Book

create table if not exists public.bank_accounts (
  id bigserial primary key,
  bank_name text not null,
  account_holder text,
  account_last4 text check (account_last4 is null or account_last4 ~ '^[0-9]{4}$'),
  ifsc text check (ifsc is null or ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  opening_balance numeric(14,2) not null default 0,
  opening_date date not null default current_date,
  is_active boolean not null default true,
  is_cashfree_settlement boolean not null default false,   -- online (Cashfree) receipts are linked to this bank
  notes text,
  created_by uuid,
  created_at timestamptz not null default now()
);
-- only one bank can be the Cashfree settlement account
create unique index if not exists bank_accounts_one_cashfree_uidx
  on public.bank_accounts (is_cashfree_settlement) where is_cashfree_settlement;

alter table public.loan_receipts
  add column if not exists bank_account_id bigint references public.bank_accounts(id) on delete set null;
create index if not exists loan_receipts_bank_idx on public.loan_receipts (bank_account_id, receipt_date);

create table if not exists public.bank_entries (
  id bigserial primary key,
  bank_account_id bigint not null references public.bank_accounts(id) on delete cascade,
  entry_date date not null default current_date,
  particulars text not null,
  credit numeric(14,2) not null default 0 check (credit >= 0),
  debit numeric(14,2) not null default 0 check (debit >= 0),
  reference_no text,
  created_by uuid,
  created_at timestamptz not null default now(),
  check ((credit > 0 and debit = 0) or (debit > 0 and credit = 0))
);
create index if not exists bank_entries_bank_idx on public.bank_entries (bank_account_id, entry_date);

alter table public.bank_accounts enable row level security;   -- service role only, like the other tables
alter table public.bank_entries  enable row level security;
