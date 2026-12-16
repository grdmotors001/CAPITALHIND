// GET /api/customer/my-loans — customer sees loans registered against the same mobile number.
//
// Each loan also carries:
//   finance_date      = date of finance (disbursement date)
//   balance_amount    = total unpaid EMI amount as on `balance_as_on` (null if no EMI schedule exists)
//   overdue_amount    = unpaid amount of EMIs whose due date is before today
//   next_due_date / next_due_amount
// Balance uses the same rule as /api/admin/payment-receivable: sum(emi_amount - paid_amount).
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { customerApprovalBlock } from '../_lib/customerApproval.js';
import { allocateReceipts, sumReceipts } from '../_lib/emiAllocation.js';
import { chargeTotals } from '../_lib/charges.js';

const r2 = (n) => Math.round(n * 100) / 100;
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireUserAuth(req, res, ['customer']);
  if (!session) return;

  try {
    const s = getSupabase();

    const { data: user, error: ue } = await s.from('users').select('phone, role, approval_status, account_scope').eq('id', session.user_id).maybeSingle();
    if (ue || !user?.phone) return sendError(res, 404, 'Registered mobile number not found.');

    const block = customerApprovalBlock(user);
    if (block) return sendError(res, block.status, block.message, { code: block.code });

    if (user.account_scope === 'apply_only') {
      return sendError(res, 403, 'Abhi aapke account par koi loan record nahi hai. Aap naya loan apply kar sakte hain.', { code: 'APPLY_ONLY' });
    }

    const { data: profiles, error: pe } = await s.from('customer_profiles').select('id').eq('phone', user.phone);
    if (pe) return sendError(res, 500, 'Could not load customer profile.');
    const ids = (profiles || []).map((x) => x.id);
    if (!ids.length) return res.status(200).json({ success: true, loans: [] });

    const { data: loans, error } = await s
      .from('loan_applications')
      .select(`id,application_no,loan_account_no,application_status,loan_amount_requested,tenure_months,created_at,approved_at,approval_valid_until,disbursement_date,disbursed_amount,first_emi_date,emi_amount,vehicle_no,chassis_no,case_status,vehicle_model_master(model_name),dealer_master(dealer_name),loan_receipts(id,receipt_no,receipt_date,amount,payment_mode,reference_no,remarks,applies_to)`)
      .in('customer_id', ids)
      .order('created_at', { ascending: false });
    if (error) return sendError(res, 500, 'Could not load loans.');

    const list = loans || [];
    const today = istToday();

    // EMI schedule for these loans only (so a customer never sees anyone else's data).
    const loanIds = list.map((l) => l.id);
    let schedule = [];
    if (loanIds.length) {
      const { data: emi, error: ee } = await s
        .from('emi_schedule')
        .select('loan_application_id,emi_no,due_date,emi_amount,paid_amount')
        .in('loan_application_id', loanIds)
        .order('due_date', { ascending: true });
      if (ee) console.error('[customer/my-loans] emi_schedule', ee.message);
      else schedule = emi || [];
    }
    // Latest eNACH mandate per loan (for the portal's eNACH column).
    const mandateByLoan = {};
    if (loanIds.length) {
      const { data: mand, error: me } = await s.from('emandate_records').select('loan_application_id,subscription_id,mandate_status,max_amount,created_at').in('loan_application_id', loanIds).order('created_at', { ascending: false });
      if (me) console.error('[customer/my-loans] emandate_records', me.message);
      for (const m of mand || []) if (!mandateByLoan[m.loan_application_id]) mandateByLoan[m.loan_application_id] = m;
    }
    // Incidental charges (bounce, notice, legal notice...). Waived ones are not shown to the customer.
    const chargesByLoan = {};
    if (loanIds.length) {
      const { data: chg, error: ce } = await s.from('loan_charges').select('loan_application_id,charge_type,charge_name,charge_date,amount,status').in('loan_application_id', loanIds).order('charge_date', { ascending: true });
      if (ce) console.error('[customer/my-loans] loan_charges', ce.message);
      for (const c of chg || []) (chargesByLoan[c.loan_application_id] ||= []).push(c);
    }
    const byLoan = {};
    for (const e of schedule) (byLoan[e.loan_application_id] ||= []).push(e);

    const out = list.map((l) => {
      const em = allocateReceipts(byLoan[l.id] || [], sumReceipts(l.loan_receipts));
      const unpaid = (e) => Math.max(0, Number(e.emi_amount || 0) - Number(e.paid_amount || 0));
      const hasSchedule = em.length > 0;
      const next = em.find((e) => String(e.due_date) >= today && unpaid(e) > 0) || null;
      const ct = chargeTotals(chargesByLoan[l.id] || [], l.loan_receipts);
      const emiBalance = hasSchedule ? r2(em.reduce((n, e) => n + unpaid(e), 0)) : null;
      return {
        ...l,
        enach: mandateByLoan[l.id] || null,
        charges: (chargesByLoan[l.id] || []).filter((c) => c.status !== 'waived').map(({ status, loan_application_id, ...c }) => c),
        charges_total: ct.total, charges_paid: ct.paid, charges_due: ct.due,
        total_balance: emiBalance == null ? (ct.due > 0 ? ct.due : null) : r2(emiBalance + ct.due),
        finance_date: l.disbursement_date || null,
        balance_as_on: today,
        balance_amount: hasSchedule ? r2(em.reduce((n, e) => n + unpaid(e), 0)) : null,
        overdue_amount: hasSchedule ? r2(em.filter((e) => String(e.due_date) < today).reduce((n, e) => n + unpaid(e), 0)) : null,
        next_due_date: next?.due_date || null,
        next_due_amount: next ? r2(unpaid(next)) : null,
      };
    });

    return res.status(200).json({ success: true, loans: out });
  } catch (e) {
    console.error('[customer/my-loans]', e);
    return sendError(res, 500, 'Could not load loans.');
  }
}
