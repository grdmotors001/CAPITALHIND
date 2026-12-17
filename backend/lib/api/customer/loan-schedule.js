// GET /api/customer/loan-schedule[?loan_id=123] — EMI schedule of the customer's own loans (matched by registered mobile).
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { customerApprovalBlock } from '../_lib/customerApproval.js';
import { allocateReceipts, sumReceipts } from '../_lib/emiAllocation.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireUserAuth(req, res, ['customer']);
  if (!session) return;
  try {
    const s = getSupabase();
    const { data: user } = await s.from('users').select('phone, role, approval_status, account_scope').eq('id', session.user_id).maybeSingle();
    if (!user?.phone) return sendError(res, 404, 'Registered mobile number not found.');
    const block = customerApprovalBlock(user);
    if (block) return sendError(res, block.status, block.message, { code: block.code });
    if (user.account_scope === 'apply_only') return res.status(200).json({ success: true, loans: [] });

    const { data: profiles } = await s.from('customer_profiles').select('id').eq('phone', user.phone);
    const ids = (profiles || []).map((p) => p.id);
    if (!ids.length) return res.status(200).json({ success: true, loans: [] });

    let q = s.from('loan_applications')
      .select('id, application_no, loan_account_no, loan_amount_requested, tenure_months, emi_amount, first_emi_date, disbursement_date, case_status, loan_receipts(amount,applies_to)')
      .in('customer_id', ids).not('loan_account_no', 'is', null).order('created_at', { ascending: false });
    const loanId = Number(req.query?.loan_id);
    if (Number.isInteger(loanId) && loanId > 0) q = q.eq('id', loanId);
    const { data: loans, error } = await q;
    if (error) return sendError(res, 500, 'Could not load loans.');

    const loanIds = (loans || []).map((l) => l.id);
    const byLoan = {};
    if (loanIds.length) {
      const { data: emi, error: ee } = await s.from('emi_schedule')
        .select('loan_application_id, emi_no, due_date, emi_amount, principal_amount, interest_amount, paid_amount, status, paid_date')
        .in('loan_application_id', loanIds).order('emi_no', { ascending: true });
      if (ee) { console.error('[customer/loan-schedule]', ee.message); return sendError(res, 500, 'Could not load schedule.'); }
      for (const e of emi || []) (byLoan[e.loan_application_id] ||= []).push(e);
    }
    let penal_rate_per_day = null;
    try { const { data: cfg } = await s.from('risk_config').select('penal_interest_rate_per_day').eq('id', 1).maybeSingle(); if (cfg?.penal_interest_rate_per_day != null) penal_rate_per_day = Number(cfg.penal_interest_rate_per_day); } catch (e) { console.warn('[customer/loan-schedule] risk_config:', e.message); }
    return res.status(200).json({ success: true, penal_rate_per_day, loans: (loans || []).map(({ loan_receipts, ...l }) => ({ ...l, emi: allocateReceipts(byLoan[l.id] || [], sumReceipts(loan_receipts)) })) });
  } catch (e) {
    console.error('[customer/loan-schedule]', e);
    return sendError(res, 500, 'Could not load schedule.');
  }
}
