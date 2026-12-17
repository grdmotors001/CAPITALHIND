// GET  /api/admin/bank-accounts          -> all bank accounts with current balance
// POST /api/admin/bank-accounts          -> create
// PUT  /api/admin/bank-accounts          -> update (body.id), also used to activate / deactivate
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';
import { fetchAll, num } from '../_lib/cashHelpers.js';

const text = (v, max) => (String(v ?? '').trim().slice(0, max) || null);
const r2 = (n) => Math.round(n * 100) / 100;

function clean(b, { partial } = {}) {
  const out = {};
  if (!partial || 'bank_name' in b) {
    out.bank_name = text(b.bank_name, 80);
    if (!out.bank_name || out.bank_name.length < 2) return { error: 'Please enter the bank name.' };
  }
  if ('account_holder' in b) out.account_holder = text(b.account_holder, 120);
  if ('account_last4' in b) {
    const v = String(b.account_last4 ?? '').trim();
    if (v && !/^\d{4}$/.test(v)) return { error: 'Please enter only the last 4 digits of the account number.' };
    out.account_last4 = v || null;
  }
  if ('ifsc' in b) {
    const v = String(b.ifsc ?? '').trim().toUpperCase();
    if (v && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v)) return { error: 'Please enter IFSC in the correct format (e.g. SBIN0001234).' };
    out.ifsc = v || null;
  }
  if ('opening_balance' in b) {
    const v = b.opening_balance === '' || b.opening_balance == null ? 0 : Number(b.opening_balance);
    if (!Number.isFinite(v)) return { error: 'Opening balance must be a valid number.' };
    out.opening_balance = r2(v);
  }
  if ('opening_date' in b && b.opening_date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.opening_date))) return { error: 'Opening date is not valid.' };
    out.opening_date = b.opening_date;
  }
  if ('notes' in b) out.notes = text(b.notes, 300);
  if ('is_active' in b) out.is_active = !!b.is_active;
  if ('is_cashfree_settlement' in b) out.is_cashfree_settlement = !!b.is_cashfree_settlement;
  return { value: out };
}

export default async function handler(req, res) {
  const session = requireAdminAuth(req, res); if (!session) return;
  const s = getSupabase();
  try {
    if (req.method === 'GET') {
      const { data: banks, error } = await s.from('bank_accounts').select('*').order('is_active', { ascending: false }).order('bank_name');
      if (error) return sendError(res, 500, 'Could not load bank accounts. Has migration 0059 been run?');
      const rec = await fetchAll(s, 'loan_receipts', 'bank_account_id, amount', (q) => q.not('bank_account_id', 'is', null));
      const ent = await fetchAll(s, 'bank_entries', 'bank_account_id, credit, debit');
      const bal = {};
      for (const b of banks || []) bal[b.id] = num(b.opening_balance);
      for (const r of rec) if (r.bank_account_id in bal) bal[r.bank_account_id] += num(r.amount);
      for (const e of ent) if (e.bank_account_id in bal) bal[e.bank_account_id] += num(e.credit) - num(e.debit);
      return res.status(200).json({ success: true, banks: (banks || []).map((b) => ({ ...b, current_balance: r2(bal[b.id] || 0) })) });
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      const body = req.body || {};
      const { value, error: msg } = clean(body, { partial: req.method === 'PUT' });
      if (msg) return sendError(res, 422, msg);

      if (value.is_cashfree_settlement) // keep a single settlement bank
        await s.from('bank_accounts').update({ is_cashfree_settlement: false }).eq('is_cashfree_settlement', true);

      if (req.method === 'POST') {
        const { data, error } = await s.from('bank_accounts').insert({ ...value, created_by: session.user_id || null }).select('*').single();
        if (error) throw error;
        return res.status(200).json({ success: true, bank: data, message: 'Bank account added.' });
      }
      const id = Number(body.id);
      if (!Number.isInteger(id) || id <= 0) return sendError(res, 422, 'Please select a bank.');
      if (value.is_active === false) value.is_cashfree_settlement = false; // a closed bank cannot be the settlement bank
      const { data, error } = await s.from('bank_accounts').update(value).eq('id', id).select('*').maybeSingle();
      if (error) throw error;
      if (!data) return sendError(res, 404, 'Bank account not found.');
      return res.status(200).json({ success: true, bank: data, message: 'Bank account updated.' });
    }
    return sendError(res, 405, 'Method not allowed');
  } catch (e) {
    console.error('[admin/bank-accounts]', e?.message || e);
    return sendError(res, 500, 'Could not save bank account.');
  }
}
