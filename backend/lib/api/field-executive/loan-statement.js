// GET /api/field-executive/loan-statement?loan_application_id=ID : search se khulne wala detail + ledger (sirf dekhne ke liye).
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { allocateReceipts, sumReceipts } from '../_lib/emiAllocation.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  if (!requireUserAuth(req, res, ['field_executive'])) return;
  const id = Number(req.query?.loan_application_id);
  if (!Number.isInteger(id)) return sendError(res, 422, 'loan_application_id is required');
  try {
    const s = getSupabase();
    const by = (table, cols) => s.from(table).select(cols).eq('loan_application_id', id);
    const [loan, co, guarantors, receipts, charges, expenses, emi] = await Promise.all([
      s.from('loan_applications').select(`id,application_no,loan_account_no,do_no,case_status,application_status,vehicle_no,chassis_no,engine_no,ledger_no,
        hypothecation,loan_amount_requested,tenure_months,emi_amount,interest_rate,approved_at,created_at,disbursement_date,
        customer_profiles(full_name,phone,address,city,state,pincode,landmark), dealer_master(dealer_name), vehicle_model_master(model_name),
        vehicle_repossessions(repo_date,repo_time)`).eq('id', id).maybeSingle(),
      by('co_borrower_details', 'full_name,relation_with_customer,phone,address'),
      by('guarantor_details', 'full_name,relation_with_customer,phone,address').order('id'),
      by('loan_receipts', '*').order('receipt_date'),
      by('loan_charges', '*').order('charge_date'),
      by('loan_expenses', 'amount,expense_date,created_at,remarks,expense_master(expense_name)'),
      by('emi_schedule', 'emi_no,due_date,emi_amount,paid_amount').order('emi_no'),
    ]);
    const failed = [loan, co, guarantors, receipts, charges, expenses, emi].find((r) => r.error);
    if (failed) throw failed.error;
    if (!loan.data) return sendError(res, 404, 'Loan not found');
    const l = loan.data;

    // Running ledger, admin statement jaisa: debit badhata hai, credit ghatata hai.
    const day = (v) => String(v || '').slice(0, 10);
    const entries = [
      { date: day(l.approved_at || l.created_at), details: 'LOAN SANCTIONED', debit: Number(l.loan_amount_requested || 0) },
      ...expenses.data.map((e) => ({ date: day(e.expense_date || e.created_at), details: `EXPENSE · ${e.expense_master?.expense_name || ''}`, debit: Number(e.amount) })),
      ...charges.data.map((c) => ({ date: day(c.charge_date || c.created_at), details: String(c.charge_name || 'Charge').toUpperCase(), debit: Number(c.amount) })),
      ...charges.data.filter((c) => c.status === 'waived').map((c) => ({ date: day(c.waived_at || c.charge_date), details: `WAIVED · ${c.charge_name || 'Charge'}`, credit: Number(c.amount) })),
      ...receipts.data.map((r) => ({ date: day(r.receipt_date || r.created_at), details: `${r.receipt_no || 'RECEIPT'} · ${String(r.payment_mode || '').toUpperCase()}`, credit: Number(r.amount) })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    let balance = 0;
    const ledger = entries.map((e) => { balance += (e.debit || 0) - (e.credit || 0); return { ...e, balance: Math.max(0, Math.round(balance * 100) / 100) }; });

    const { customer_profiles, dealer_master, vehicle_model_master, vehicle_repossessions, ...rest } = l;
    return res.status(200).json({
      success: true,
      loan: { ...rest, dealer_name: dealer_master?.dealer_name, model_name: vehicle_model_master?.model_name, repo_date: [vehicle_repossessions].flat()[0]?.repo_date || null },
      customer: customer_profiles || {},
      co_borrowers: co.data,
      guarantors: guarantors.data,
      ledger,
      emi: allocateReceipts(emi.data, sumReceipts(receipts.data)),
    });
  } catch (e) {
    console.error('[field-executive/loan-statement]', e.message || e);
    return sendError(res, 500, 'Loan detail load nahi hua.');
  }
}
