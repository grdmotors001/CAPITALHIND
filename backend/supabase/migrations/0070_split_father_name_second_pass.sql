-- SECOND PASS for names the first script missed. Run after 0069.
-- Handles: dangling "Aakash c/o" (token, no name after it -> just removes the token),
--          no space before token ("SINGHS/O BUDAR", "RAHULC/O SIYA"),
--          dot style ("c.o", "S.O"), no space/punctuation after token ("S/oAnokheLal", "S/O-JAGDISH", "S/O.puran").
-- NOT touched: names that START with the token ("c/o Alco Dealer") - there is no person name before it.
-- Only rows whose father_name is still empty are changed.
--
-- Token rule: [c|d|s|w] + "/o", or [c|d|s|w] + ".o" as a separate word.
-- The letter right before "/o" always belongs to the token (so "SINGHS/O" -> name "SINGH", token "S/O").
-- w/o means husband, c/o can be any relative: the name after it goes into father_name.

-- =====================================================================
-- STEP 1: PREVIEW (changes nothing)
-- =====================================================================

-- 1a. Counts
with src as (
  select 'customer_profiles' as tbl, id, full_name from public.customer_profiles where coalesce(trim(father_name),'')=''
  union all select 'co_borrower_details', id, full_name from public.co_borrower_details where coalesce(trim(father_name),'')=''
  union all select 'guarantor_details',   id, full_name from public.guarantor_details   where coalesce(trim(father_name),'')=''
), p as (
  select tbl, id, full_name,
         regexp_match(full_name, '^(.*?)\s*([cdsw]/o|\m[cdsw]\.o\M)[\s.,:;*-]*(.*)$', 'i') as m
  from src
)
select tbl,
  count(*) filter (where btrim(m[1], ' .,*-:;') <> '' and btrim(m[3], ' .,*-:;') <> '') as split_name_and_father,
  count(*) filter (where btrim(m[1], ' .,*-:;') <> '' and btrim(m[3], ' .,*-:;') =  '') as only_remove_dangling_token,
  count(*) filter (where btrim(m[1], ' .,*-:;') =  '')                                  as skipped_token_at_start
from p where m is not null
group by tbl order by tbl;

-- 1b. Check these samples (old -> new name | father). Look for anything odd.
with src as (
  select 'customer_profiles' as tbl, id, full_name from public.customer_profiles where coalesce(trim(father_name),'')=''
  union all select 'co_borrower_details', id, full_name from public.co_borrower_details where coalesce(trim(father_name),'')=''
  union all select 'guarantor_details',   id, full_name from public.guarantor_details   where coalesce(trim(father_name),'')=''
), p as (
  select tbl, id, full_name,
         regexp_match(full_name, '^(.*?)\s*([cdsw]/o|\m[cdsw]\.o\M)[\s.,:;*-]*(.*)$', 'i') as m
  from src
)
select tbl, id, full_name as old_name,
       btrim(m[1], ' .,*-:;') as new_name,
       nullif(btrim(m[3], ' .,*-:;'), '') as new_father
from p
where m is not null and btrim(m[1], ' .,*-:;') <> '' and btrim(m[3], ' .,*-:;') <> ''
order by random()
limit 60;

-- 1c. Odd ones: very short new name, or digits/brackets in the father part
with src as (
  select 'customer_profiles' as tbl, id, full_name from public.customer_profiles where coalesce(trim(father_name),'')=''
  union all select 'co_borrower_details', id, full_name from public.co_borrower_details where coalesce(trim(father_name),'')=''
  union all select 'guarantor_details',   id, full_name from public.guarantor_details   where coalesce(trim(father_name),'')=''
), p as (
  select tbl, id, full_name,
         regexp_match(full_name, '^(.*?)\s*([cdsw]/o|\m[cdsw]\.o\M)[\s.,:;*-]*(.*)$', 'i') as m
  from src
)
select tbl, id, full_name
from p
where m is not null and btrim(m[1], ' .,*-:;') <> ''
  and (length(btrim(m[1], ' .,*-:;')) < 3 or m[3] ~ '[0-9()]' or m[3] ~* '[cdsw]/o')
limit 100;

-- =====================================================================
-- STEP 2: BACKUP (run once)
-- =====================================================================
create table if not exists public.bak2_name_split_customer_profiles   as select id, full_name, father_name from public.customer_profiles;
create table if not exists public.bak2_name_split_co_borrower_details as select id, full_name, father_name from public.co_borrower_details;
create table if not exists public.bak2_name_split_guarantor_details   as select id, full_name, father_name from public.guarantor_details;

-- =====================================================================
-- STEP 3: UPDATE (after checking preview)
-- =====================================================================
begin;

update public.customer_profiles t
   set full_name   = btrim(p.m[1], ' .,*-:;'),
       father_name = nullif(btrim(p.m[3], ' .,*-:;'), '')
  from (select id, regexp_match(full_name, '^(.*?)\s*([cdsw]/o|\m[cdsw]\.o\M)[\s.,:;*-]*(.*)$', 'i') as m
          from public.customer_profiles where coalesce(trim(father_name),'')='') p
 where t.id = p.id and p.m is not null and btrim(p.m[1], ' .,*-:;') <> '';

update public.co_borrower_details t
   set full_name   = btrim(p.m[1], ' .,*-:;'),
       father_name = nullif(btrim(p.m[3], ' .,*-:;'), '')
  from (select id, regexp_match(full_name, '^(.*?)\s*([cdsw]/o|\m[cdsw]\.o\M)[\s.,:;*-]*(.*)$', 'i') as m
          from public.co_borrower_details where coalesce(trim(father_name),'')='') p
 where t.id = p.id and p.m is not null and btrim(p.m[1], ' .,*-:;') <> '';

update public.guarantor_details t
   set full_name   = btrim(p.m[1], ' .,*-:;'),
       father_name = nullif(btrim(p.m[3], ' .,*-:;'), '')
  from (select id, regexp_match(full_name, '^(.*?)\s*([cdsw]/o|\m[cdsw]\.o\M)[\s.,:;*-]*(.*)$', 'i') as m
          from public.guarantor_details where coalesce(trim(father_name),'')='') p
 where t.id = p.id and p.m is not null and btrim(p.m[1], ' .,*-:;') <> '';

-- Check, then keep (commit) or undo (rollback):
select 'still has token' as what, count(*) from public.customer_profiles where full_name ~* '[cdsw]/o|\m[cdsw]\.o\M';

commit;

-- =====================================================================
-- UNDO (per table)
-- =====================================================================
-- update public.customer_profiles t set full_name = b.full_name, father_name = b.father_name
--   from public.bak2_name_split_customer_profiles b where b.id = t.id;
