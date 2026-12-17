-- GPS location of the Field Executive at the moment a cash EMI receipt is cut.
alter table public.loan_receipts add column if not exists collect_latitude numeric(10,6);
alter table public.loan_receipts add column if not exists collect_longitude numeric(10,6);
alter table public.loan_receipts add column if not exists collect_accuracy_m numeric(8,1);
alter table public.loan_receipts add column if not exists collect_location_status text
  check (collect_location_status in ('captured','denied','unavailable'));
create index if not exists loan_receipts_collect_geo_idx on public.loan_receipts(collection_source, collect_location_status);
