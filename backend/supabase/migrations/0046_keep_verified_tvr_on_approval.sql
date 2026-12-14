-- TVR ab approval se PEHLE hota hai. Purana trigger (0027) approve hote hi
-- tvr_status ko wapas 'pending' kar deta tha. Ab TVR ke result ko nahi chhedega.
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

-- Jo cases pehle hi galat 'pending' ho gaye: history me aakhri TVR result
-- positive hai to wapas 'verified' karo.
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

-- History na mili ho tab bhi: DO/Admin approve TVR positive ke bina ho hi nahi sakta,
-- isliye approved case jisme TVR kiya gaya tha, use 'verified' karo.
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
