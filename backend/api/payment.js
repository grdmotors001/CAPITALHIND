// Hobby-plan grouped Vercel Function for online payments (Cashfree).
import route_create_order from '../lib/api/payment/create-order.js';
import route_status from '../lib/api/payment/status.js';
import route_webhook from '../lib/api/payment/webhook.js';
import route_create_mandate from '../lib/api/payment/create-mandate.js';
import route_mandate_status from '../lib/api/payment/mandate-status.js';
import route_mandate_webhook from '../lib/api/payment/mandate-webhook.js';

const routes = {
  '/create-order': route_create_order,
  '/status': route_status,
  '/webhook': route_webhook,
  '/create-mandate': route_create_mandate,
  '/mandate-status': route_mandate_status,
  '/mandate-webhook': route_mandate_webhook,
};

export default async function handler(req, res) {
  const rawPath = req.query?.path;
  const routePath = '/' + (Array.isArray(rawPath) ? rawPath.join('/') : String(rawPath || '').replace(/^\/+|\/+$/g, ''));
  const route = routes[routePath];
  if (!route) return res.status(404).json({ success: false, error: `API route not found: ${routePath}` });
  return route(req, res);
}
