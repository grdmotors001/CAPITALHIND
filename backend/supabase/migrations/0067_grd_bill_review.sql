alter table loan_applications
  add column if not exists grd_bill_no text,
  add column if not exists grd_billed_at timestamptz;
