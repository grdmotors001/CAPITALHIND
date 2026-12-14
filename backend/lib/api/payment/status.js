// GET /api/payment/status?order_id=...  (customer login) — asks Cashfree, posts receipt if paid.
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { reconcileOrder } from '../_lib/cashfree.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireUserAuth(req, res, ['customer']); if (!session) return;
  try {
    const orderId = String(req.query?.order_id || '').trim();
    if (!orderId) return sendError(res, 422, 'order_id required');
    const s = getSupabase();
    const { data: user } = await s.from('users').select('phone').eq('id', session.user_id).maybeSingle();
    const { data: own } = await s.from('online_payment_orders').select('customer_phone').eq('order_id', orderId).maybeSingle();
    if (!own || !user?.phone || own.customer_phone !== user.phone) return sendError(res, 404, 'Order nahi mila.');
    const r = await reconcileOrder(orderId);
    return res.status(200).json({ success: true, status: r.status, amount: r.order?.amount, receipt_no: r.order?.receipt_no || null });
  } catch (e) {
    console.error('[payment/status]', e);
    return sendError(res, 500, 'Status check nahi ho paya.');
  }
}
