-- TVR now happens BEFORE approval. The old trigger (0027) used to, as soon as approved,
-- set tvr_status back to 'pending'. Now it will not touch the TVR result.
create or replace function public.create_tvr_after_approval()
returns trigger
language plpgsql
as $$
begin
  if new.application_status = 'approved'
     and new.assigned_fe_id is not null
     and coalesce(new.tvr_status, '') not in ('verified', 'failed', 'hold', 'submitted')
     and (old.application_status is distinct from 'approved' or old.assigned_fe_id is distinct from new.assigned_fe_id) then
    insert into public.loan_tvrs (loan_application_id, assigned_fe_id, status)
    values (new.id, new.assigned_fe_id, 'pending')
    on conflict (loan_application_id) do update
      set assigned_fe_id = excluded.assigned_fe_id,
          updated_at = now();

    new.tvr_status := 'pending';
  end if;
  return new;
end;
$$;

-- For cases that were already wrongly set to 'pending': if the last TVR result in history
-- is positive, set back to 'verified'.
with last_tvr as (
  select distinct on (loan_application_id) loan_application_id, remarks
  from public.application_status_history
  where remarks ~* '^TVR (positive|negative|verified|failed|hold)'
  order by loan_application_id, created_at desc
)
update public.loan_applications la
set tvr_status = 'verified'
from last_tvr t
where t.loan_application_id = la.id
  and la.application_status = 'approved'
  and la.tvr_status = 'pending'
  and t.remarks ~* '^TVR (positive|verified)';

-- Even if no history is found: DO/Admin cannot approve without a positive TVR,
-- so for an approved case where TVR was done, set it to 'verified'.
update public.loan_applications la
set tvr_status = 'verified'
where la.application_status = 'approved'
  and la.tvr_status = 'pending'
  and la.approved_at is not null
  and (la.tvr_done_at is not null or la.do_tvr_remarks is not null)
  and not exists (
    select 1 from public.application_status_history h
    where h.loan_application_id = la.id and h.remarks ~* '^TVR (negative|failed|hold)'
  );
