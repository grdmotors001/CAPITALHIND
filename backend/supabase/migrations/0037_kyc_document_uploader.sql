-- Who uploaded each document + FE supporting documents + vehicle repo photos.
-- Run once in Supabase SQL Editor.

alter table public.kyc_documents
  add column if not exists uploaded_by_role text,
  add column if not exists uploaded_by_name text,
  add column if not exists uploaded_by_user_id uuid references public.users(id) on delete set null,
  add column if not exists remarks text;

-- Allow the two new document types.
alter table public.kyc_documents drop constraint if exists kyc_documents_doc_type_check;
alter table public.kyc_documents
  add constraint kyc_documents_doc_type_check
  check (doc_type in ('pan','aadhaar_front','aadhaar_back','photo','address_proof','income_proof','bank_statement','other','fe_supporting','repo_photo'));

-- Backfill existing rows: dealer uploads have uploaded_by set, the rest came from admin.
update public.kyc_documents
   set uploaded_by_role = case when uploaded_by is not null then 'dealer' else 'admin' end
 where uploaded_by_role is null;

create index if not exists idx_kyc_documents_type on public.kyc_documents(doc_type);
