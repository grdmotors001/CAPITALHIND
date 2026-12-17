// Chalane ka tarika (backend folder se):
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//   AADHAAR_DECRYPT_MODULE=./lib/<your-existing-aadhaar-helper>.js \
//   AADHAAR_DECRYPT_FN=decryptAadhaar \
//   node scripts/backfill/report.js
//
// This script only READS. It does not write/change anything in the database.
// The report contains PAN and names, so keep the file safe and delete it after use.

import path from 'path';
import { pathToFileURL } from 'url';
import { createClient } from '@supabase/supabase-js';
import { buildReport } from './matching.js';
import { writeWorkbook } from './writeWorkbook.js';

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function fetchAll(table, columns) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(columns).order('id').range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

async function loadDecrypt() {
  const p = process.env.AADHAAR_DECRYPT_MODULE;
  if (!p) return null;
  const mod = await import(pathToFileURL(path.resolve(p)).href);
  const fn = mod[process.env.AADHAAR_DECRYPT_FN || 'decryptAadhaar'] || mod.default;
  if (typeof fn !== 'function') throw new Error('Decrypt function not found, check AADHAAR_DECRYPT_FN');
  return fn;
}

async function main() {
  const decrypt = await loadDecrypt();
  if (!decrypt) {
    console.warn('WARNING: AADHAAR_DECRYPT_MODULE is not set. Matching will use only PAN + Aadhaar last-4.');
  }

  const [profiles, cobs, guars, loans] = await Promise.all([
    fetchAll('customer_profiles',
      'id, full_name, phone, dob, address, pincode, pan, aadhaar_masked, aadhaar_enc'),
    fetchAll('co_borrower_details',
      'id, loan_application_id, full_name, phone, dob, address, pincode, pan, aadhaar_masked, aadhaar_enc'),
    fetchAll('guarantor_details',
      'id, loan_application_id, full_name, phone, address, pan, aadhaar_masked, aadhaar_enc'),
    fetchAll('loan_applications', 'id, application_no, customer_id'),
  ]);

  const appById = new Map(loans.map((l) => [l.id, { id: l.id, application_no: l.application_no }]));
  const appsByCustomer = new Map();
  loans.forEach((l) => {
    if (!appsByCustomer.has(l.customer_id)) appsByCustomer.set(l.customer_id, []);
    appsByCustomer.get(l.customer_id).push(appById.get(l.id));
  });

  let decryptFail = 0;
  const aad = async (row) => {
    if (!decrypt || !row.aadhaar_enc) return null;
    try { return await decrypt(row.aadhaar_enc); } catch { decryptFail += 1; return null; }
  };

  const raw = [];
  for (const r of profiles) {
    raw.push({
      key: `B:${r.id}`, role: 'B', src_table: 'customer_profiles', src_id: r.id,
      name: r.full_name, pan: r.pan, aadhaar: await aad(r), aadhaar_masked: r.aadhaar_masked,
      mobile: r.phone, address: r.address, pincode: r.pincode, dob: r.dob,
      applications: appsByCustomer.get(r.id) || [],
    });
  }
  for (const [tbl, role, rows] of [['co_borrower_details', 'C', cobs], ['guarantor_details', 'G', guars]]) {
    for (const r of rows) {
      raw.push({
        key: `${role}:${r.id}`, role, src_table: tbl, src_id: r.id,
        name: r.full_name, pan: r.pan, aadhaar: await aad(r), aadhaar_masked: r.aadhaar_masked,
        mobile: r.phone, address: r.address, pincode: r.pincode, dob: r.dob,
        applications: appById.has(r.loan_application_id) ? [appById.get(r.loan_application_id)] : [],
      });
    }
  }

  const report = buildReport(raw);
  const file = `backfill_report_${new Date().toISOString().slice(0, 10)}.xlsx`;
  await writeWorkbook(report, file);

  console.log(JSON.stringify(report.summary, null, 2));
  if (decryptFail) console.warn(`Aadhaar decrypt failed: ${decryptFail} records (these were matched using only PAN/last-4)`);
  console.log(`Report: ${file}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
