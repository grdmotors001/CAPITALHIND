// POST /api/admin/receipt-bank
//   { receipt_id, bank_account_id | null }                      -> set / change / clear the bank of one receipt
//   { link_online_unlinked: true, bank_account_id }             -> link every online (ONL-) receipt that has no bank yet
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireAdminAuth(req, res); if (!session) return;
  try {
    const b = req.body || {};
    const s = getSupabase();
    const bankId = b.bank_account_id == null || b.bank_account_id === '' ? null : Number(b.bank_account_id);
    if (bankId !== null) {
      if (!Number.isInteger(bankId) || bankId <= 0) return sendError(res, 422, 'Please select a bank account.');
      const { data: bank } = await s.from('bank_accounts').select('id, is_active').eq('id', bankId).maybeSingle();
      if (!bank) return sendError(res, 404, 'Bank account not found.');
      if (!bank.is_active) return sendError(res, 422, 'This bank account is inactive.');
    }

    if (b.link_online_unlinked) {
      if (bankId === null) return sendError(res, 422, 'Please select a bank account.');
      const { data, error } = await s.from('loan_receipts').update({ bank_account_id: bankId })
        .like('receipt_no', 'ONL-%').is('bank_account_id', null).select('id');
      if (error) throw error;
      return res.status(200).json({ success: true, updated: (data || []).length, message: `${(data || []).length} online receipt(s) linked to the bank.` });
    }

    const id = Number(b.receipt_id);
    if (!Number.isInteger(id) || id <= 0) return sendError(res, 422, 'Please select a receipt.');
    const { data, error } = await s.from('loan_receipts').update({ bank_account_id: bankId }).eq('id', id).select('id').maybeSingle();
    if (error) throw error;
    if (!data) return sendError(res, 404, 'Receipt not found.');
    return res.status(200).json({ success: true, message: bankId ? 'Receipt bank updated.' : 'Bank removed from receipt.' });
  } catch (e) {
    console.error('[admin/receipt-bank]', e?.message || e);
    return sendError(res, 500, 'Could not update bank.');
  }
}
