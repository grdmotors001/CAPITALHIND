-- Full Aadhaar (needed for CIBIL reporting) is stored ONLY as AES-256-GCM ciphertext (see api/_lib/aadhaarCrypto.js).
-- The existing aadhaar_masked column stays the only value shown anywhere in the UI.
alter table public.customer_profiles  add column if not exists aadhaar_enc text;
alter table public.guarantor_details  add column if not exists aadhaar_enc text;
alter table public.co_borrower_details add column if not exists aadhaar_enc text;
