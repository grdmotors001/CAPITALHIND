// POST /api/payment/create-order  (customer login)  Body: { loan_application_id, amount }
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { cfCreateOrder, isProd } from '../_lib/cashfree.js';

const MIN = 1, MAX = 500000;

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireUserAuth(req, res, ['customer']); if (!session) return;
  try {
    const loanId = Number(req.body?.loan_application_id);
    const amount = Math.round(Number(req.body?.amount) * 100) / 100;
    if (!Number.isInteger(loanId) || loanId <= 0) return sendError(res, 422, 'Loan select karein.');
    if (!(amount >= MIN) || amount > MAX) return sendError(res, 422, `Amount ₹${MIN} se ₹${MAX.toLocaleString('en-IN')} ke beech hona chahiye.`);

    const s = getSupabase();
    const { data: user } = await s.from('users').select('id, full_name, phone, email').eq('id', session.user_id).maybeSingle();
    if (!user?.phone) return sendError(res, 404, 'Registered mobile number not found.');

    // Loan must belong to this customer (same phone), exactly like my-loans.
    const { data: profiles } = await s.from('customer_profiles').select('id').eq('phone', user.phone);
    const ids = (profiles || []).map((p) => p.id);
    const { data: loan } = ids.length
      ? await s.from('loan_applications').select('id, loan_account_no, case_status').eq('id', loanId).in('customer_id', ids).not('loan_account_no', 'is', null).maybeSingle()
      : { data: null };
    if (!loan) return sendError(res, 404, 'Loan nahi mila.');

    const appBase = (process.env.APP_BASE_URL || `https://${req.headers.host}`).replace(/\/$/, '');
    const orderId = `CHF-${loan.id}-${Date.now()}`;
    const cf = await cfCreateOrder({
      order_id: orderId, order_amount: amount, order_currency: 'INR',
      customer_details: { customer_id: `cust_${user.id}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 50), customer_phone: user.phone, customer_name: user.full_name || undefined, customer_email: user.email || undefined },
      order_meta: { return_url: `${appBase}/app/customer-payment?order_id=${orderId}`, notify_url: `${appBase}/api/payment/webhook` },
      order_note: `EMI ${loan.loan_account_no}`,
    });

    const { error } = await s.from('online_payment_orders').insert({ order_id: orderId, loan_application_id: loan.id, customer_phone: user.phone, amount });
    if (error) { console.error('[payment/create-order] insert', error.message); return sendError(res, 500, 'Order save nahi ho paya.'); }

    return res.status(200).json({ success: true, order_id: orderId, payment_session_id: cf.payment_session_id, mode: isProd() ? 'production' : 'sandbox' });
  } catch (e) {
    console.error('[payment/create-order]', e);
    return sendError(res, 500, 'Payment shuru nahi ho paya. Dobara try karein.');
  }
}
