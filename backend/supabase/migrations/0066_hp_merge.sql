-- HP (Hypothecation) merge: list every HP name used on loans, and merge spellings into one HP.
-- Every changed loan is first copied to hp_merge_log, so a merge can be reversed (see bottom).
create table if not exists public.hp_merge_log (
  id bigserial primary key,
  batch_id uuid not null,
  loan_application_id bigint not null,
  old_hypothecation text,
  old_hypothecation_id bigint,
  new_hypothecation text not null,
  merged_by text,
  merged_at timestamptz not null default now()
);
alter table public.hp_merge_log enable row level security;

-- HP name of a loan = its text; if the text is empty, the linked master record's name.
create or replace function public.hp_usage()
returns json language sql stable as $$
  with used as (
    select coalesce(nullif(btrim(l.hypothecation), ''), btrim(m.hp_name)) as name
    from public.loan_applications l
    left join public.hypothecation_master m on m.id = l.hypothecation_id
  ), counted as (
    select name, count(*) as loans from used where name is not null and name <> '' group by name
  )
  select coalesce(json_agg(json_build_object('name', n.name, 'loans', coalesce(c.loans, 0)) order by n.name), '[]'::json)
  from (select name from counted union select btrim(hp_name) from public.hypothecation_master) n
  left join counted c on c.name = n.name;
$$;

create or replace function public.merge_hp(sources text[], target text, actor text default null)
returns json language plpgsql as $$
declare
  tid bigint;
  batch uuid := gen_random_uuid();
  changed int;
  removed int;
begin
  target := btrim(target);
  if target = '' or target is null then raise exception 'Target HP is required'; end if;

  select id into tid from public.hypothecation_master
   where lower(btrim(hp_name)) = lower(target) order by id limit 1;
  if tid is null then
    insert into public.hypothecation_master (hp_name, is_active) values (target, true) returning id into tid;
  else
    update public.hypothecation_master set hp_name = target, is_active = true where id = tid;
  end if;

  insert into public.hp_merge_log (batch_id, loan_application_id, old_hypothecation, old_hypothecation_id, new_hypothecation, merged_by)
  select batch, l.id, l.hypothecation, l.hypothecation_id, target, actor
  from public.loan_applications l
  left join public.hypothecation_master m on m.id = l.hypothecation_id
  where coalesce(nullif(btrim(l.hypothecation), ''), btrim(m.hp_name)) = any(sources)
    and (l.hypothecation is distinct from target or l.hypothecation_id is distinct from tid);
  get diagnostics changed = row_count;

  update public.loan_applications l set hypothecation = target, hypothecation_id = tid
  from public.hp_merge_log g where g.batch_id = batch and g.loan_application_id = l.id;

  -- Old master records that no loan uses any more are removed.
  delete from public.hypothecation_master m
   where btrim(m.hp_name) = any(sources) and m.id <> tid
     and not exists (select 1 from public.loan_applications l where l.hypothecation_id = m.id);
  get diagnostics removed = row_count;

  return json_build_object('loans', changed, 'removed', removed, 'batch_id', batch);
end $$;

-- Only the backend (service role) may run these.
revoke all on function public.hp_usage() from public;
revoke all on function public.merge_hp(text[], text, text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on function public.hp_usage() from anon, authenticated;
    revoke all on function public.merge_hp(text[], text, text) from anon, authenticated;
    grant execute on function public.hp_usage() to service_role;
    grant execute on function public.merge_hp(text[], text, text) to service_role;
  end if;
end $$;

-- To reverse one merge (find batch_id in hp_merge_log):
--   update public.loan_applications l
--   set hypothecation = g.old_hypothecation,
--       hypothecation_id = (select id from public.hypothecation_master m where m.id = g.old_hypothecation_id)
--   from public.hp_merge_log g where g.batch_id = 'PUT-BATCH-ID-HERE' and g.loan_application_id = l.id;
