-- Repo register: sheet fields as real columns + dealer merge support.
-- Run once in Supabase SQL Editor BEFORE deploying the matching backend/frontend.

alter table public.vehicle_repossessions
  add column if not exists sheet_status        text,   -- REPO / CASH SALE / REFINANCE / SCRAP / RELEASE / CLOSED (as in sheet)
  add column if not exists repo_fe_name        text,   -- "REPO FE" exactly as written in the sheet
  add column if not exists factory_slip_no     text,   -- "FACTORY SLIP NO." from the sheet
  add column if not exists branch_name         text,   -- "BRANCH" exactly as written in the sheet
  add column if not exists refinance_ledger_no text;   -- new ledger no. after a refinance (entered by admin)

create index if not exists vehicle_repossessions_sheet_status_idx on public.vehicle_repossessions(sheet_status);

-- Old branch/dealer spellings -> the dealer they were merged into (used by the importer next time).
create table if not exists public.dealer_name_alias (
  id bigserial primary key,
  alias text not null,                                   -- normalised: upper-case, letters/digits/single spaces
  dealer_id bigint not null references public.dealer_master(id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists dealer_name_alias_alias_uq on public.dealer_name_alias(alias);
alter table public.dealer_name_alias enable row level security;

-- Merge dealer `src` into `tgt`: every foreign key that points at dealer_master is moved, then src is deleted.
create or replace function public.merge_dealer(src bigint, tgt bigint) returns void
language plpgsql as $$
declare r record;
begin
  if src is null or tgt is null or src = tgt then raise exception 'Invalid dealer merge'; end if;
  if not exists (select 1 from public.dealer_master where id = src) then raise exception 'Source dealer not found'; end if;
  if not exists (select 1 from public.dealer_master where id = tgt) then raise exception 'Target dealer not found'; end if;

  -- (dealer_id, vehicle_model_id) is unique: drop source mappings the target already has
  if to_regclass('public.dealer_vehicle_mapping') is not null then
    delete from public.dealer_vehicle_mapping m
    where m.dealer_id = src
      and exists (select 1 from public.dealer_vehicle_mapping x where x.dealer_id = tgt and x.vehicle_model_id = m.vehicle_model_id);
  end if;

  for r in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.dealer_master'::regclass and array_length(c.conkey, 1) = 1
  loop
    execute format('update %s set %I = $1 where %I = $2', r.tbl, r.col, r.col) using tgt, src;
  end loop;

  delete from public.dealer_master where id = src;
end $$;

revoke all on function public.merge_dealer(bigint, bigint) from public, anon, authenticated;
grant execute on function public.merge_dealer(bigint, bigint) to service_role;
