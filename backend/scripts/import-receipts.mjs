// Usage (from the backend folder, where @supabase/supabase-js is installed):
//   SUPABASE_URL=... SUPABASE_SECRET_KEY=... node import-receipts.mjs receipts_import.csv          -> DRY RUN (nothing written)
//   SUPABASE_URL=... SUPABASE_SECRET_KEY=... node import-receipts.mjs receipts_import.csv --commit -> writes to loan_receipts
// Safe to re-run: receipts already present (same receipt_no, or same loan + date + amount) are skipped.
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const file = process.argv[2];
const commit = process.argv.includes('--commit');
if (!file) { console.error('Give the CSV file name.'); process.exit(1); }
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY.'); process.exit(1); }
const sb = createClient(url, key, { auth: { persistSession: false } });

function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [h, ...r] = rows;
  return r.filter((x) => x.length === h.length).map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]])));
}

async function all(build, size = 1000) {
  const out = [];
  for (let f = 0; ; f += size) {
    const { data, error } = await build().range(f, f + size - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < size) return out;
  }
}

const rows = parseCsv(fs.readFileSync(file, 'utf8'));
console.log('rows in file:', rows.length);

// 1) loans: loan_account_no -> id
const loans = await all(() => sb.from('loan_applications').select('id, loan_account_no').not('loan_account_no', 'is', null).order('id'));
const loanId = new Map(loans.map((l) => [String(l.loan_account_no).trim().toUpperCase().replace(/\s+/g, ''), l.id]));

// 2) what is already in loan_receipts
const existing = await all(() => sb.from('loan_receipts').select('receipt_no, loan_application_id, receipt_date, amount').order('id'));
const haveNo = new Set(existing.map((e) => e.receipt_no));
const haveKey = new Set(existing.map((e) => `${e.loan_application_id}|${String(e.receipt_date).slice(0, 10)}|${Number(e.amount)}`));

const toInsert = [], noLoan = new Map(), dupes = [];
for (const r of rows) {
  const id = loanId.get(r.loan_account_no);
  if (!id) { noLoan.set(r.loan_account_no, (noLoan.get(r.loan_account_no) || 0) + 1); continue; }
  const k = `${id}|${r.receipt_date}|${Number(r.amount)}`;
  if (haveNo.has(r.receipt_no) || haveKey.has(k)) { dupes.push(r); continue; }
  haveNo.add(r.receipt_no); haveKey.add(k);
  toInsert.push({
    loan_application_id: id, receipt_no: r.receipt_no, receipt_date: r.receipt_date, amount: Number(r.amount),
    payment_mode: r.payment_mode, reference_no: r.reference_no || null, remarks: r.remarks, applies_to: 'emi',
  });
}
console.log('will insert        :', toInsert.length, '(₹' + toInsert.reduce((n, x) => n + x.amount, 0).toLocaleString('en-IN') + ')');
console.log('already in system  :', dupes.length);
console.log('loan not found     :', [...noLoan.values()].reduce((a, b) => a + b, 0), 'rows /', noLoan.size, 'loans');
fs.writeFileSync('receipts_loan_not_found.csv', 'loan_account_no,rows\n' + [...noLoan].map(([k, v]) => `${k},${v}`).join('\n'));
fs.writeFileSync('receipts_already_in_system.csv', 'receipt_no,loan_account_no,receipt_date,amount\n' + dupes.map((d) => `${d.receipt_no},${d.loan_account_no},${d.receipt_date},${d.amount}`).join('\n'));

if (!commit) { console.log('\nDRY RUN - nothing written. Add --commit to save.'); process.exit(0); }
let done = 0;
for (let i = 0; i < toInsert.length; i += 500) {
  const { error } = await sb.from('loan_receipts').upsert(toInsert.slice(i, i + 500), { onConflict: 'receipt_no', ignoreDuplicates: true });
  if (error) { console.error('Stopped at batch starting row', i, '-', error.message); process.exit(1); }
  done += Math.min(500, toInsert.length - i);
  console.log('inserted', done, '/', toInsert.length);
}
console.log('Done.');
