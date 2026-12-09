-- FE -> Head Office cash handover ab receipt-wise hota hai.
-- Cashier jab FE se cash leta hai to un receipts ko tick karta hai; wo receipts us handover se jud jaate hain,
-- taaki Cash Book me "kis FE se kitna aaya" + receipt no / amount / vehicle no dikhe.
-- Run once in Supabase SQL Editor.

alter table public.loan_receipts
  add column if not exists cash_handover_id uuid references public.cash_handovers(id) on delete set null;

create index if not exists loan_receipts_cash_handover_idx on public.loan_receipts(cash_handover_id);
create index if not exists loan_receipts_fe_cash_pending_idx
  on public.loan_receipts(entered_by)
  where cash_handover_id is null and collection_source = 'field_executive';

-- Purane (sirf amount wale) handovers: best-effort backfill.
-- Har FE ke purane handovers ko oldest receipts se FIFO jodta hai (poori receipt tabhi jab amount me fit ho).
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
