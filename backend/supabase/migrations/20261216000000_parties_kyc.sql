-- Parties (Person master) + KYC versions + Application<->Party links
-- Aapke schema ke hisab se: public.loan_applications(id bigint, application_no text)
-- Purani tables (customer_profiles, co_borrower_details, guarantor_details) is migration me
-- chhedi nahi gayi. Unka data backfill se parties me aayega.

create extension if not exists pg_trgm;

-- ------------------------------------------------------------------
-- 1. parties: ek insaan = ek row, hamesha ke liye
-- ------------------------------------------------------------------
create table public.parties (
  party_id       uuid primary key default gen_random_uuid(),
  party_no       bigint generated always as identity unique,   -- display: P000123
  full_name      text not null,
  dob            date,
  gender         text,
  pan            text unique,
  aadhaar_hash   text unique,      -- HMAC-SHA256, sirf matching/search ke liye
  aadhaar_enc    text,             -- NOTE: wahi format jo customer_profiles.aadhaar_enc me hai
                                   -- (purani values decrypt karke hash banega, backfill dekho)
  aadhaar_last4  char(4),
  created_at     timestamptz not null default now(),

  -- NOT VALID: purane data ki galat PAN backfill ko na roke, naye rows par lagu rahe
  constraint parties_pan_format
    check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$') not valid,
  constraint parties_aadhaar_last4_digits
    check (aadhaar_last4 is null or aadhaar_last4 ~ '^[0-9]{4}$'),
  -- hash aur encrypted value hamesha saath hon
  constraint parties_aadhaar_pair
    check ((aadhaar_hash is null) = (aadhaar_enc is null))
);

create index parties_name_trgm on public.parties using gin (full_name gin_trgm_ops);

-- ------------------------------------------------------------------
-- 2. party_kyc: address/mobile badle to nayi row, purani history me rahe
-- ------------------------------------------------------------------
create table public.party_kyc (
  kyc_id      uuid primary key default gen_random_uuid(),
  party_id    uuid not null references public.parties(party_id),
  mobile      text,
  email       text,
  address     text,
  city        text,
  state       text,
  pincode     text,
  landmark    text,
  ownership_status  text,
  electricity_ca_no text,
  is_current  boolean not null default true,
  valid_from  timestamptz not null default now(),
  unique (kyc_id, party_id)        -- application_parties ke composite FK ke liye
);

create unique index party_kyc_one_current on public.party_kyc(party_id) where is_current;
create index party_kyc_mobile on public.party_kyc(mobile);   -- purane versions me bhi search

-- KYC history kabhi delete/overwrite nahi hogi; sirf is_current badal sakta hai
create or replace function public.party_kyc_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'party_kyc rows delete nahi ho sakti';
  end if;
  if new.party_id  is distinct from old.party_id
  or new.mobile    is distinct from old.mobile
  or new.email     is distinct from old.email
  or new.address   is distinct from old.address
  or new.city      is distinct from old.city
  or new.state     is distinct from old.state
  or new.pincode   is distinct from old.pincode
  or new.landmark  is distinct from old.landmark
  or new.ownership_status  is distinct from old.ownership_status
  or new.electricity_ca_no is distinct from old.electricity_ca_no
  or new.valid_from is distinct from old.valid_from then
    raise exception 'KYC edit nahi hoti, nayi version banao (add_party_kyc)';
  end if;
  return new;
end $$;

create trigger party_kyc_immutable
  before update or delete on public.party_kyc
  for each row execute function public.party_kyc_immutable();

-- Atomic: mobile+address same ho to wahi kyc_id lauta do, alag ho to nayi version banao
create or replace function public.add_party_kyc(
  p_party_id uuid, p_mobile text, p_address text,
  p_pincode text default null, p_email text default null,
  p_city text default null, p_state text default null, p_landmark text default null,
  p_ownership_status text default null, p_electricity_ca_no text default null
) returns uuid
language plpgsql as $$
declare
  cur public.party_kyc%rowtype;
  new_id uuid;
  n_mob text := regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g');
  n_adr text := lower(regexp_replace(trim(coalesce(p_address, '')), '\s+', ' ', 'g'));
begin
  -- ek party par ek saath do KYC update na chalen
  perform 1 from public.parties where party_id = p_party_id for update;

  select * into cur from public.party_kyc where party_id = p_party_id and is_current;

  if found
     and regexp_replace(coalesce(cur.mobile, ''), '\D', '', 'g') = n_mob
     and lower(regexp_replace(trim(coalesce(cur.address, '')), '\s+', ' ', 'g')) = n_adr
  then
    return cur.kyc_id;
  end if;

  update public.party_kyc set is_current = false where party_id = p_party_id and is_current;
  insert into public.party_kyc
    (party_id, mobile, email, address, city, state, pincode, landmark, ownership_status, electricity_ca_no)
  values
    (p_party_id, p_mobile, p_email, p_address, p_city, p_state, p_pincode, p_landmark,
     p_ownership_status, p_electricity_ca_no)
  returning kyc_id into new_id;
  return new_id;
end $$;

-- ------------------------------------------------------------------
-- 3. application_parties: kis case me kaun, kis role me (B / C / G)
-- ------------------------------------------------------------------
create table public.application_parties (
  application_id bigint not null references public.loan_applications(id),
  party_id       uuid not null,
  kyc_id         uuid not null,
  role           char(1) not null check (role in ('B','C','G')),
  created_at     timestamptz not null default now(),
  primary key (application_id, party_id, role),
  foreign key (party_id) references public.parties(party_id),
  -- kyc_id usi party ka hona chahiye
  foreign key (kyc_id, party_id) references public.party_kyc(kyc_id, party_id)
);

create index application_parties_party on public.application_parties(party_id);
-- ek application me sirf ek Borrower
create unique index application_one_borrower
  on public.application_parties(application_id) where role = 'B';

-- ------------------------------------------------------------------
-- 4. Security: frontend se seedha access band, sirf backend (service role)
-- ------------------------------------------------------------------
alter table public.parties            enable row level security;
alter table public.party_kyc          enable row level security;
alter table public.application_parties enable row level security;
-- koi policy nahi => anon/authenticated ko kuch nahi dikhega

revoke all on public.parties, public.party_kyc, public.application_parties from anon, authenticated;
revoke execute on function public.add_party_kyc(uuid,text,text,text,text,text,text,text,text,text) from public, anon, authenticated;

-- ------------------------------------------------------------------
-- Rollback (zaroorat par):
--   drop table public.application_parties, public.party_kyc, public.parties cascade;
--   drop function public.add_party_kyc(uuid,text,text,text,text,text,text,text,text,text), public.party_kyc_immutable();
-- ------------------------------------------------------------------
