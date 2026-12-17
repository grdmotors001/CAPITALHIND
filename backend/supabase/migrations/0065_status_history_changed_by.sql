-- application_status_history.changed_by was created as bigint, but staff (DO, FE, Admin) ids are uuid,
-- so their history rows could not be saved. text accepts both kinds of id. Safe to re-run.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'application_status_history'
               and column_name = 'changed_by' and data_type in ('bigint','integer')) then
    alter table public.application_status_history alter column changed_by type text using changed_by::text;
  end if;
end $$;
