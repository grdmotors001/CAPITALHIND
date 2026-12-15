// POST /api/payment/mandate-webhook — set this URL in Cashfree Dashboard > Developers > Webhooks > Subscriptions.
// The body is NOT trusted: we only read the subscription id and re-check the real status from Cashfree.
import { reconcileMandate } from '../_lib/cashfree.js';

export default async function handler(req, res) {
  try {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const d = body?.data || {};
    const subId = d.subscription_id || d.subscription?.subscription_id || d.payment?.subscription_id || body?.subscription_id;
    if (subId) await reconcileMandate(String(subId));
  } catch (e) {
    console.error('[payment/mandate-webhook]', e);
    return res.status(500).json({ success: false });
  }
  return res.status(200).json({ success: true });
}
