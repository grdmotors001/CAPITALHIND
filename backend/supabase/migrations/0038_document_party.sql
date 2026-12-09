-- Documents ab "kis ke hain" (party) ke hisaab se group hote hain + naye document types.
-- Run once in Supabase SQL Editor. Kuch bhi mandatory nahi hai (koi NOT NULL / required rule nahi).

alter table public.kyc_documents
  add column if not exists party text;

alter table public.kyc_documents drop constraint if exists kyc_documents_party_check;
alter table public.kyc_documents
  add constraint kyc_documents_party_check
  check (party is null or party in ('applicant','co_borrower','guarantor','fe','vehicle'));

-- Naye types:
--   voter_front, voter_back, electricity_bill  -> guarantor/applicant KYC
--   fir_form                                   -> FE ki Field Investigation Report scan
--   invoice, insurance, hsrp, disclaimer, rc_photo -> approval / invoice ke baad
alter table public.kyc_documents drop constraint if exists kyc_documents_doc_type_check;
alter table public.kyc_documents
  add constraint kyc_documents_doc_type_check
  check (doc_type in (
    'pan','aadhaar_front','aadhaar_back','photo','address_proof','income_proof','bank_statement','other',
    'fe_supporting','repo_photo',
    'voter_front','voter_back','electricity_bill','fir_form',
    'invoice','insurance','hsrp','disclaimer','rc_photo'
  ));

-- Purane rows ko party de do.
update public.kyc_documents
   set party = case
     when doc_type in ('fe_supporting','fir_form') then 'fe'
     when doc_type in ('repo_photo','invoice','insurance','hsrp','disclaimer','rc_photo') then 'vehicle'
     else 'applicant'
   end
 where party is null;

create index if not exists idx_kyc_documents_party on public.kyc_documents(loan_application_id, party);
