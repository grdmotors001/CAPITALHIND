-- Deletes ONLY the rows created by the REPO sheet import (remarks start with "Imported from REPO sheet").
-- Repos created from the app (field executive / admin) are not touched. Loans are not touched either.
-- Nothing references vehicle_repossessions, and the import never sent anything to GRD, so this is safe.

create table if not exists public.repo_import_backup_20261212 as
  select * from public.vehicle_repossessions where remarks like 'Imported from REPO sheet%';

-- check first:
select count(*) as will_delete from public.vehicle_repossessions where remarks like 'Imported from REPO sheet%';

delete from public.vehicle_repossessions where remarks like 'Imported from REPO sheet%';

select count(*) as remaining_repos from public.vehicle_repossessions;
