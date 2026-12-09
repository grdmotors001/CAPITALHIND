-- TESTING ONLY: same password for the Team User Accounts shown on Manage Accounts.
-- Run in Supabase SQL Editor. Login password after running:  Test@12345
-- Each reset is also recorded in public.audit_logs.

create extension if not exists pgcrypto;

with updated as (
  update public.users
     set password_hash = crypt('Test@12345', gen_salt('bf', 10))   -- bcrypt, works with bcryptjs login
   where phone in (
     '9899029800',  -- Munna Lal (Disbursement Officer)
     '8800815913',  -- FIROZ (Team Leader)
     '8802034668',  -- AMIT (Disbursement Officer)
     '9899029807',  -- DEVENDER (Field Executive)
     '9654189278',  -- joya (Tele Caller)
     '9999398992'   -- saurabh sharma (Admin)  <- remove this line to keep admin password unchanged
   )
  returning id, full_name, role
)
insert into public.audit_logs (user_id, action, module, record_id, new_data)
select id, 'password_reset_bulk_test', 'users', id::text,
       jsonb_build_object('role', role, 'note', 'shared testing password set via SQL')
  from updated;

-- Check: should list 6 rows
select full_name, role, phone from public.users
 where phone in ('9899029800','8800815913','8802034668','9899029807','9654189278','9999398992');
