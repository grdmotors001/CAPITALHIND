// POST /api/admin/add-receipt — manual receipt entry against a loan.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { loanChargeTotals } from '../_lib/charges.js';
export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireAdminAuth(req, res); if (!session) return;
  try {
    const { loan_application_id, receipt_no, receipt_date, amount, payment_mode, reference_no, remarks, bank_account_id, applies_to } = req.body || {};
    if (!loan_application_id || !amount) return sendError(res, 422, 'Loan and amount are required.');
    const supabase = getSupabase();
    // 'charges' = payment towards incidental charges (notice, bounce...). Anything else is a normal EMI receipt.
    const forCharges = applies_to === 'charges';
    if (forCharges) {
      const t = await loanChargeTotals(supabase, loan_application_id);
      if (t.due <= 0) return sendError(res, 422, 'There are no charges due on this loan.');
      if (Number(amount) > t.due) return sendError(res, 422, `Only ₹${t.due} of charges are due. A receipt for more than this is not allowed.`);
    }
    // Bank / UPI / Cheque receipts must say which bank account they landed in (only enforced once a bank exists).
    let bankId = null;
    if (['bank', 'upi', 'cheque'].includes(payment_mode)) {
      const { data: banks } = await supabase.from('bank_accounts').select('id').eq('is_active', true);
      if (banks?.length) {
        bankId = Number(bank_account_id);
        if (!banks.some((b) => b.id === bankId)) return sendError(res, 422, 'Please select a bank account.');
      }
    }
    const generatedReceiptNo = String(receipt_no || '').trim() || `RCPT-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${Date.now().toString().slice(-6)}`;
    const { data, error } = await supabase.from('loan_receipts').insert({
      loan_application_id, receipt_no: generatedReceiptNo, receipt_date: receipt_date || new Date().toISOString().slice(0,10),
      amount: Number(amount), payment_mode: payment_mode || 'cash', reference_no: String(reference_no || '').trim() || null,
      remarks: String(remarks || '').trim() || null, entered_by: session.user_id,
      ...(bankId ? { bank_account_id: bankId } : {}),
      ...(forCharges ? { applies_to: 'charges' } : {}),
    }).select('*').single();
    if (error) return sendError(res, 500, error.message.includes('duplicate') ? 'Receipt number already exists.' : 'Could not save receipt.');
    await supabase.from('loan_applications').update({ receipt_entry_manual: true }).eq('id', loan_application_id);
    return res.status(200).json({ success: true, receipt: data, message: 'Receipt entry saved.' });
  } catch (e) { console.error('[admin/add-receipt]', e); return sendError(res, 500, 'Could not save receipt.'); }
}
