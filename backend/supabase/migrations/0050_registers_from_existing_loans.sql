-- Pehle se khule loans ke Ledger No. (jaise ER/152-091) se registers banao.
-- Register = ER/152, Page = 91. Ledger No. jaisa hai waisa hi rehta hai.
begin;

-- Purane registers ka State / New-Old pata nahi, isliye khaali reh sakte hain.
alter table public.loan_registers alter column state drop not null;
alter table public.loan_registers alter column register_type drop not null;

create temp table old_pages on commit drop as
select id as loan_id, m[1] || '/' || m[2] as code, m[2] as register_no, m[3]::int as page_no
from (
  select id, regexp_match(upper(coalesce(nullif(trim(ledger_no), ''), physical_register_serial_no)),
                          '^\s*([A-Z]+)\s*/\s*([0-9]+)\s*-\s*([0-9]{1,4})\s*$') as m
  from public.loan_applications
  where loan_account_no is not null and register_id is null
) x
where m is not null and m[3]::int > 0;

-- >>> Ek register me kitne page hote hain, yahan likhein (abhi 100) <<<
insert into public.loan_registers (register_no, total_pages, used_upto, code)
select register_no, greatest(100, max(page_no)), max(page_no), code
from old_pages group by code, register_no
on conflict (code) do update
  set used_upto = greatest(loan_registers.used_upto, excluded.used_upto),
      total_pages = greatest(loan_registers.total_pages, excluded.total_pages);

-- Telecaller assignment poore register par hota hai.
update public.loan_applications la
set physical_register_serial_no = p.code
from old_pages p where la.id = p.loan_id;

-- Loan ko register + page se jodo. Ek page par do loan hon to sirf pehla judega.
update public.loan_applications la
set register_id = r.id, register_page_no = p.page_no
from (select distinct on (code, page_no) * from old_pages order by code, page_no, loan_id) p
join public.loan_registers r on r.code = p.code
where la.id = p.loan_id
  and not exists (select 1 from public.loan_applications o where o.register_id = r.id and o.register_page_no = p.page_no);

-- Agar kisi telecaller ko page wala number (ER/152-091) assign tha, to use poora register do.
insert into public.telecaller_registers (register_serial_no, assigned_telecaller_id, assigned_by, assigned_at, is_active)
select distinct on (split_part(upper(register_serial_no), '-', 1))
       split_part(upper(register_serial_no), '-', 1), assigned_telecaller_id, assigned_by, assigned_at, true
from public.telecaller_registers
where is_active and upper(register_serial_no) ~ '^[A-Z]+/[0-9]+-[0-9]+$'
order by split_part(upper(register_serial_no), '-', 1), assigned_at desc
on conflict (register_serial_no) do nothing;

update public.telecaller_registers set is_active = false
where upper(register_serial_no) ~ '^[A-Z]+/[0-9]+-[0-9]+$';

commit;

-- Result: har register me kitne loan jude
select r.code, r.total_pages, r.used_upto as last_page, count(la.id) as loans
from public.loan_registers r
left join public.loan_applications la on la.register_id = r.id
group by r.id order by r.code;

-- Jo loan nahi jud paye (galat format ya same page do baar): inhe haath se check karein
select loan_account_no, ledger_no
from public.loan_applications
where loan_account_no is not null and register_id is null and coalesce(ledger_no, '') <> ''
order by ledger_no;
