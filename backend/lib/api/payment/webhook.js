// POST /api/payment/webhook — Cashfree notify_url (set per order in create-order).
// The body is NOT trusted: we only read the order id and re-check the real status from Cashfree.
import { reconcileOrder } from '../_lib/cashfree.js';

export default async function handler(req, res) {
  try {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const orderId = body?.data?.order?.order_id || body?.order_id;
    if (orderId) await reconcileOrder(String(orderId));
  } catch (e) {
    console.error('[payment/webhook]', e);
    return res.status(500).json({ success: false }); // Cashfree retries
  }
  return res.status(200).json({ success: true });
}
