-- Splits "NAME c/o FATHER" (also s/o, d/o, w/o) into full_name + father_name
-- for customer_profiles, co_borrower_details and guarantor_details.
--
-- PREREQUISITE: 0068_father_name_parties.sql must already be run.
-- Run STEP 1 first and READ the result. Only then run STEP 2, then STEP 3.
-- Only rows whose father_name is still empty are touched.
--
-- Pattern: first " c/o | s/o | d/o | w/o " (any case, optional dot) after at least one
-- space. Text before = new full_name, text after = father_name.
-- Note: w/o means husband and c/o can be any relative. father_name will hold that name.
-- If you do NOT want w/o or c/o split, remove it from the IN (...) list in STEP 3
-- (and from the preview filters if you like).

-- =====================================================================
-- STEP 1: PREVIEW (changes nothing)
-- =====================================================================

-- 1a. How many rows per table / token would change
with src as (
  select 'customer_profiles' as tbl, id, full_name from public.customer_profiles
   where coalesce(trim(father_name), '') = ''
  union all
  select 'co_borrower_details', id, full_name from public.co_borrower_details
   where coalesce(trim(father_name), '') = ''
  union all
  select 'guarantor_details', id, full_name from public.guarantor_details
   where coalesce(trim(father_name), '') = ''
), parsed as (
  select tbl, id, full_name,
         regexp_match(full_name, '^(.*?)\s+(c/o|s/o|d/o|w/o)\.?(?:\s+(.*))?$', 'i') as m
  from src
)
select tbl,
       lower(m[2]) as token,
       count(*) filter (where nullif(trim(coalesce(m[3], '')), '') is not null) as will_split,
       count(*) filter (where nullif(trim(coalesce(m[3], '')), '') is null)     as dangling_token_no_name
from parsed
where m is not null
group by tbl, lower(m[2])
order by tbl, token;

-- 1b. Sample rows: look at these carefully (old name -> new name | father)
with src as (
  select 'customer_profiles' as tbl, id, full_name from public.customer_profiles
   where coalesce(trim(father_name), '') = ''
  union all
  select 'co_borrower_details', id, full_name from public.co_borrower_details
   where coalesce(trim(father_name), '') = ''
  union all
  select 'guarantor_details', id, full_name from public.guarantor_details
   where coalesce(trim(father_name), '') = ''
), parsed as (
  select tbl, id, full_name,
         regexp_match(full_name, '^(.*?)\s+(c/o|s/o|d/o|w/o)\.?(?:\s+(.*))?$', 'i') as m
  from src
)
select tbl, id,
       full_name                    as old_full_name,
       trim(m[1])                   as new_full_name,
       lower(m[2])                  as token,
       nullif(trim(m[3]), '')       as new_father_name
from parsed
where m is not null
order by tbl, id
limit 200;

-- 1c. Names that contain o/o-style text but did NOT match the pattern (check manually)
select 'customer_profiles' as tbl, id, full_name from public.customer_profiles
 where full_name ~* '(c/o|s/o|d/o|w/o|\mc\.o\M|\ms\.o\M)'
   and full_name !~* '^.*?\s+(c/o|s/o|d/o|w/o)\.?(\s+.*)?$'
limit 100;

-- =====================================================================
-- STEP 2: BACKUP (run once, before the update)
-- =====================================================================
create table if not exists public.bak_name_split_customer_profiles   as select id, full_name, father_name from public.customer_profiles;
create table if not exists public.bak_name_split_co_borrower_details as select id, full_name, father_name from public.co_borrower_details;
create table if not exists public.bak_name_split_guarantor_details   as select id, full_name, father_name from public.guarantor_details;

-- =====================================================================
-- STEP 3: UPDATE (only after you checked the preview)
-- Rows where nothing follows c/o (e.g. "Irfan c/o") are skipped here, see optional STEP 4.
-- =====================================================================
begin;

update public.customer_profiles t
   set full_name   = trim(p.m[1]),
       father_name = trim(p.m[3])
  from (
    select id, regexp_match(full_name, '^(.*?)\s+(c/o|s/o|d/o|w/o)\.?(?:\s+(.*))?$', 'i') as m
    from public.customer_profiles
    where coalesce(trim(father_name), '') = ''
  ) p
 where t.id = p.id
   and p.m is not null
   and lower(p.m[2]) in ('c/o', 's/o', 'd/o', 'w/o')
   and nullif(trim(p.m[1]), '') is not null
   and nullif(trim(coalesce(p.m[3], '')), '') is not null;

update public.co_borrower_details t
   set full_name   = trim(p.m[1]),
       father_name = trim(p.m[3])
  from (
    select id, regexp_match(full_name, '^(.*?)\s+(c/o|s/o|d/o|w/o)\.?(?:\s+(.*))?$', 'i') as m
    from public.co_borrower_details
    where coalesce(trim(father_name), '') = ''
  ) p
 where t.id = p.id
   and p.m is not null
   and lower(p.m[2]) in ('c/o', 's/o', 'd/o', 'w/o')
   and nullif(trim(p.m[1]), '') is not null
   and nullif(trim(coalesce(p.m[3], '')), '') is not null;

update public.guarantor_details t
   set full_name   = trim(p.m[1]),
       father_name = trim(p.m[3])
  from (
    select id, regexp_match(full_name, '^(.*?)\s+(c/o|s/o|d/o|w/o)\.?(?:\s+(.*))?$', 'i') as m
    from public.guarantor_details
    where coalesce(trim(father_name), '') = ''
  ) p
 where t.id = p.id
   and p.m is not null
   and lower(p.m[2]) in ('c/o', 's/o', 'd/o', 'w/o')
   and nullif(trim(p.m[1]), '') is not null
   and nullif(trim(coalesce(p.m[3], '')), '') is not null;

-- Quick check before committing: spot-check a few rows
select id, full_name, father_name from public.customer_profiles where father_name is not null order by id desc limit 20;

-- If the rows look right:   commit;
-- If something looks wrong: rollback;
commit;

-- =====================================================================
-- STEP 4 (OPTIONAL): remove a dangling "c/o" with no name after it ("Irfan c/o" -> "Irfan")
-- =====================================================================
-- update public.customer_profiles
--    set full_name = trim(regexp_replace(full_name, '\s+(c/o|s/o|d/o|w/o)\.?\s*$', '', 'i'))
--  where full_name ~* '\s+(c/o|s/o|d/o|w/o)\.?\s*$';

-- =====================================================================
-- UNDO (if needed, per table)
-- =====================================================================
-- update public.customer_profiles t set full_name = b.full_name, father_name = b.father_name
--   from public.bak_name_split_customer_profiles b where b.id = t.id;
