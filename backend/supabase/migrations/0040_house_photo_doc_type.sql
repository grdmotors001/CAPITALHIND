-- GRD dealer portal se "House photo" aata hai. Naya doc_type: house_photo (party = applicant).
-- Run once in Supabase SQL Editor. Kuch bhi mandatory nahi hai.

alter table public.kyc_documents drop constraint if exists kyc_documents_doc_type_check;
alter table public.kyc_documents
  add constraint kyc_documents_doc_type_check
  check (doc_type in (
    'pan','aadhaar_front','aadhaar_back','photo','address_proof','income_proof','bank_statement','other',
    'fe_supporting','repo_photo',
    'voter_front','voter_back','electricity_bill','fir_form',
    'invoice','insurance','hsrp','disclaimer','rc_photo',
    'house_photo'
  ));
