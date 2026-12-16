// POST /api/payment/create-mandate  (customer login)  Body: { loan_application_id, max_amount? }
// Creates a Cashfree eNACH subscription and returns the session id for the JS SDK checkout.
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { cfCreateSubscription, isProd } from '../_lib/cashfree.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireUserAuth(req, res, ['customer']); if (!session) return;
  try {
    const loanId = Number(req.body?.loan_application_id);
    if (!Number.isInteger(loanId) || loanId <= 0) return sendError(res, 422, 'Loan select karein.');

    const s = getSupabase();
    const { data: user } = await s.from('users').select('id, full_name, phone, email').eq('id', session.user_id).maybeSingle();
    if (!user?.phone) return sendError(res, 404, 'Registered mobile number not found.');

    const { data: profiles } = await s.from('customer_profiles').select('id').eq('phone', user.phone);
    const ids = (profiles || []).map((p) => p.id);
    const { data: loan } = ids.length
      ? await s.from('loan_applications').select('id, loan_account_no, case_status, emi_amount').eq('id', loanId).in('customer_id', ids).not('loan_account_no', 'is', null).maybeSingle()
      : { data: null };
    if (!loan) return sendError(res, 404, 'Loan nahi mila.');
    if (!['active', 'hold'].includes(loan.case_status || 'active')) return sendError(res, 422, 'Is loan par eNACH available nahi hai.');

    // Max debit per cycle: EMI amount if known, otherwise what the customer typed.
    const maxAmount = Math.round(Number(loan.emi_amount || req.body?.max_amount) * 100) / 100;
    if (!(maxAmount >= 1) || maxAmount > 500000) return sendError(res, 422, 'EMI amount valid nahi hai. Max debit amount daalein.');

    // Already active / in progress? Don't create duplicates.
    const { data: existing } = await s.from('emandate_records').select('mandate_status').eq('loan_application_id', loan.id).in('mandate_status', ['ACTIVE', 'PENDING']).limit(1);
    if (existing?.length) return sendError(res, 409, `Is loan par eNACH already ${existing[0].mandate_status === 'ACTIVE' ? 'active' : 'process mein'} hai.`);

    const appBase = (process.env.APP_BASE_URL || `https://${req.headers.host}`).replace(/\/$/, '');
    const subscriptionId = `CHFNACH-${loan.id}-${Date.now()}`;
    const email = user.email || `${user.phone}@chfpl.com`; // Cashfree requires an email
    const cf = await cfCreateSubscription({
      subscription_id: subscriptionId,
      customer_details: { customer_name: user.full_name || undefined, customer_email: email, customer_phone: user.phone },
      plan_details: { plan_name: `EMI ${loan.loan_account_no}`.slice(0, 40), plan_type: 'ON_DEMAND', plan_currency: 'INR', plan_max_amount: maxAmount, plan_note: `EMI ${loan.loan_account_no}` },
      // Cashfree rejects 0 ("Authorization amount is invalid"); eNACH needs a token amount >= ₹1, refunded after authorization.
      authorization_details: { authorization_amount: 1, authorization_amount_refund: true, payment_methods: ['enach'] },
      subscription_meta: { return_url: `${appBase}/app/customer-payment?subscription_id=${subscriptionId}`, notification_channel: ['SMS', 'EMAIL'] },
      subscription_expiry_time: new Date(Date.now() + 5 * 365 * 86400000 + 330 * 60000).toISOString().replace(/\.\d+Z$/, '+05:30'), // 5 years, IST
      subscription_tags: { loan_account_no: String(loan.loan_account_no) },
    });

    const { error } = await s.from('emandate_records').insert({
      loan_application_id: loan.id, customer_phone: user.phone, subscription_id: subscriptionId,
      cf_subscription_id: cf.cf_subscription_id ? String(cf.cf_subscription_id) : null, max_amount: maxAmount, mandate_status: 'INITIATED',
    });
    if (error) { console.error('[payment/create-mandate] insert', error.message); return sendError(res, 500, 'Mandate save nahi ho paya.'); }

    return res.status(200).json({ success: true, subscription_id: subscriptionId, subscription_session_id: cf.subscription_session_id, mode: isProd() ? 'production' : 'sandbox' });
  } catch (e) {
    console.error('[payment/create-mandate]', e?.cashfree ? JSON.stringify(e.cashfree) : e);
    // Cashfree's own message (e.g. "subscription feature not enabled") helps to fix the setup; it holds no secrets.
    const detail = e?.cashfree?.message ? ` (${String(e.cashfree.message).slice(0, 140)})` : '';
    return sendError(res, 500, `eNACH shuru nahi ho paya. Dobara try karein.${detail}`);
  }
}
