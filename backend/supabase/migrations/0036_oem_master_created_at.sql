-- vehicle_oem_master was first created in 0001 (without created_at / unique name);
-- 0008's "create table if not exists" was skipped on such databases. Bring it in line (safe to re-run).
alter table public.vehicle_oem_master add column if not exists created_at timestamptz not null default now();
create unique index if not exists vehicle_oem_master_name_uidx on public.vehicle_oem_master (lower(oem_name));
