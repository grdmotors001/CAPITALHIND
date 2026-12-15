// GET /api/payment/mandate-status?subscription_id=...  (customer login) — asks Cashfree, stores real status.
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { reconcileMandate } from '../_lib/cashfree.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireUserAuth(req, res, ['customer']); if (!session) return;
  try {
    const subId = String(req.query?.subscription_id || '').trim();
    if (!subId) return sendError(res, 422, 'subscription_id required');
    const s = getSupabase();
    const { data: user } = await s.from('users').select('phone').eq('id', session.user_id).maybeSingle();
    const { data: own } = await s.from('emandate_records').select('customer_phone').eq('subscription_id', subId).maybeSingle();
    if (!own || !user?.phone || own.customer_phone !== user.phone) return sendError(res, 404, 'Mandate nahi mila.');
    const r = await reconcileMandate(subId);
    return res.status(200).json({ success: true, status: r.status });
  } catch (e) {
    console.error('[payment/mandate-status]', e);
    return sendError(res, 500, 'Status check nahi ho paya.');
  }
}
