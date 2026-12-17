// POST   /api/admin/bank-entries            body: { bank_account_id, entry_date, particulars, type: 'credit'|'debit', amount, reference_no? }
// DELETE /api/admin/bank-entries?id=123     (manual entries only — receipts are never deleted from here)
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';

export default async function handler(req, res) {
  const session = requireAdminAuth(req, res); if (!session) return;
  const s = getSupabase();
  try {
    if (req.method === 'DELETE') {
      const id = Number(req.query?.id);
      if (!Number.isInteger(id) || id <= 0) return sendError(res, 422, 'Please select an entry.');
      const { error } = await s.from('bank_entries').delete().eq('id', id);
      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Entry deleted.' });
    }
    if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed');

    const b = req.body || {};
    const bankId = Number(b.bank_account_id);
    const amount = Math.round(Number(b.amount) * 100) / 100;
    const particulars = String(b.particulars || '').trim().slice(0, 200);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.entry_date || '')) ? b.entry_date : new Date().toISOString().slice(0, 10);
    if (!Number.isInteger(bankId) || bankId <= 0) return sendError(res, 422, 'Please select a bank account.');
    if (!particulars) return sendError(res, 422, 'Please enter particulars (details).');
    if (!Number.isFinite(amount) || amount <= 0) return sendError(res, 422, 'Amount must be greater than 0.');
    if (!['credit', 'debit'].includes(b.type)) return sendError(res, 422, 'Please select Credit or Debit.');

    const { data: bank } = await s.from('bank_accounts').select('id, is_active').eq('id', bankId).maybeSingle();
    if (!bank) return sendError(res, 404, 'Bank account not found.');
    if (!bank.is_active) return sendError(res, 422, 'This bank account is inactive.');

    const { data, error } = await s.from('bank_entries').insert({
      bank_account_id: bankId, entry_date: date, particulars,
      credit: b.type === 'credit' ? amount : 0, debit: b.type === 'debit' ? amount : 0,
      reference_no: String(b.reference_no || '').trim().slice(0, 80) || null, created_by: session.user_id || null,
    }).select('*').single();
    if (error) throw error;
    return res.status(200).json({ success: true, entry: data, message: 'Bank entry saved.' });
  } catch (e) {
    console.error('[admin/bank-entries]', e?.message || e);
    return sendError(res, 500, 'Could not save bank entry.');
  }
}
