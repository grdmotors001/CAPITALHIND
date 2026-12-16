-- Incidental charges (bank bounce, notice, legal notice, bank charge, visit ...) on a loan,
-- charge-only receipts, and waivers.
--
-- RUN THIS BEFORE deploying the matching code: the customer portal, receipts and
-- payment-receivable queries select loan_receipts.applies_to.

-- 1) loan_charges: allow more charge types, add waive + EMI reference columns.
alter table public.loan_charges drop constraint if exists loan_charges_charge_type_check;
alter table public.loan_charges
  add constraint loan_charges_charge_type_check
  check (charge_type in ('noc','bounce','notice','legal_notice','bank_charge','visit','other'));

alter table public.loan_charges add column if not exists emi_no integer;
alter table public.loan_charges add column if not exists status text not null default 'active';
alter table public.loan_charges drop constraint if exists loan_charges_status_check;
alter table public.loan_charges add constraint loan_charges_status_check check (status in ('active','waived'));
alter table public.loan_charges add column if not exists waived_at timestamptz;
alter table public.loan_charges add column if not exists waived_by uuid references public.users(id) on delete set null;
alter table public.loan_charges add column if not exists waive_reason text;

create index if not exists loan_charges_status_idx on public.loan_charges(loan_application_id, status);

-- 2) loan_receipts: what the money was paid for. 'emi' (default, every existing receipt) or 'charges'.
alter table public.loan_receipts add column if not exists applies_to text not null default 'emi';
alter table public.loan_receipts drop constraint if exists loan_receipts_applies_to_check;
alter table public.loan_receipts add constraint loan_receipts_applies_to_check check (applies_to in ('emi','charges'));
create index if not exists loan_receipts_applies_to_idx on public.loan_receipts(loan_application_id, applies_to);
