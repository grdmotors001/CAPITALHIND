-- Account-wise permissions. Only "denied" permissions are saved;
-- if there is no row, the account keeps full access as before.
create table if not exists public.account_permissions (
  account_type text not null check (account_type in ('user','staff')),
  account_id text not null,
  denied text[] not null default '{}',
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (account_type, account_id)
);
alter table public.account_permissions enable row level security;
