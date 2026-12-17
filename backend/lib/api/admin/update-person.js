// POST /api/admin/update-person { records: [{ role: 'B'|'C'|'G', id }], fields: { full_name, father_name, phone, pan, dob, gender, address, city, state, pincode, email } }
// Admin edit from Party Master: updates the person's details in every linked record (borrower / co-borrower / guarantor).
// Only fields that exist on a record's table are written. Aadhaar is never edited here.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';

const FULL = ['full_name', 'father_name', 'phone', 'pan', 'email', 'dob', 'gender', 'address', 'city', 'state', 'pincode'];
const TABLES = {
  B: { table: 'customer_profiles', cols: FULL },
  C: { table: 'co_borrower_details', cols: FULL },
  G: { table: 'guarantor_details', cols: ['full_name', 'father_name', 'phone', 'pan', 'address'] },
};

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  if (!requireAdminAuth(req, res)) return;
  try {
    const records = Array.isArray(req.body?.records) ? req.body.records.slice(0, 50) : [];
    const f = req.body?.fields || {};
    if (!records.length) return sendError(res, 422, 'No record to update.');

    const clean = {};
    if ('full_name' in f) { const v = String(f.full_name || '').trim(); if (!v) return sendError(res, 422, 'Name is required.'); clean.full_name = v; }
    if ('phone' in f) { const v = String(f.phone || '').replace(/\D/g, '').slice(-10); if (v && !/^[6-9]\d{9}$/.test(v)) return sendError(res, 422, 'Please enter a valid 10-digit mobile number.'); clean.phone = v || null; }
    if ('pan' in f) { const v = String(f.pan || '').trim().toUpperCase(); if (v && !/^[A-Z]{5}\d{4}[A-Z]$/.test(v)) return sendError(res, 422, 'Invalid PAN format (e.g. ABCDE1234F).'); clean.pan = v || null; }
    if ('dob' in f) { const v = String(f.dob || '').trim(); if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return sendError(res, 422, 'Invalid date of birth.'); clean.dob = v || null; }
    if ('email' in f) { const v = String(f.email || '').trim(); if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return sendError(res, 422, 'Invalid email.'); clean.email = v || null; }
    for (const k of ['father_name', 'gender', 'address', 'city', 'state', 'pincode']) if (k in f) clean[k] = String(f[k] || '').trim() || null;
    if (!Object.keys(clean).length) return sendError(res, 422, 'Nothing to update.');

    const s = getSupabase();
    let updated = 0;
    for (const r of records) {
      const t = TABLES[r?.role];
      const id = Number(r?.id);
      if (!t || !Number.isInteger(id) || id <= 0) continue;
      const patch = Object.fromEntries(Object.entries(clean).filter(([k]) => t.cols.includes(k)));
      if (!Object.keys(patch).length) continue;
      const { error } = await s.from(t.table).update(patch).eq('id', id);
      if (error) { console.error('[admin/update-person]', t.table, error.message); return sendError(res, 500, 'Could not update the details.'); }
      updated += 1;
    }
    return res.status(200).json({ success: true, updated, message: 'Details updated.' });
  } catch (e) {
    console.error('[admin/update-person]', e);
    return sendError(res, 500, 'Could not update the details.');
  }
}
