-- FE -> Head Office cash handover is now done receipt-wise.
-- When the Cashier takes cash from an FE, they tick those receipts; those receipts get linked to that handover,
-- so that the Cash Book shows "how much came from which FE" + receipt no / amount / vehicle no.
-- Run once in Supabase SQL Editor.

alter table public.loan_receipts
  add column if not exists cash_handover_id uuid references public.cash_handovers(id) on delete set null;

create index if not exists loan_receipts_cash_handover_idx on public.loan_receipts(cash_handover_id);
create index if not exists loan_receipts_fe_cash_pending_idx
  on public.loan_receipts(entered_by)
  where cash_handover_id is null and collection_source = 'field_executive';

-- Old (amount-only) handovers: best-effort backfill.
-- Links each FE's old handovers to the oldest receipts in FIFO order (a whole receipt only if it fits in the amount).
do $$
declare
  h record;
  r record;
  remaining numeric;
begin
  for h in
    select id, fe_user_id, amount from public.cash_handovers
    where not exists (select 1 from public.loan_receipts lr where lr.cash_handover_id = cash_handovers.id)
    order by fe_user_id, created_at
  loop
    remaining := h.amount;
    for r in
      select id, amount from public.loan_receipts
      where entered_by = h.fe_user_id and collection_source = 'field_executive' and cash_handover_id is null
      order by created_at, id
    loop
      exit when r.amount > remaining;
      update public.loan_receipts set cash_handover_id = h.id where id = r.id;
      remaining := remaining - r.amount;
    end loop;
  end loop;
end $$;
