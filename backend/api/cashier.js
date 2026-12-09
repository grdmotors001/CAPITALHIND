// Grouped function for the Cashier role (Head Office cash receiving).
import route_dashboard_0 from '../lib/api/cashier/dashboard.js';
import route_collect_1 from '../lib/api/cashier/collect.js';

const routes = {
  '/dashboard': route_dashboard_0,
  '/collect': route_collect_1,
};

export default async function handler(req, res) {
  const rawPath = req.query?.path;
  const routePath = '/' + (Array.isArray(rawPath) ? rawPath.join('/') : String(rawPath || '').replace(/^\/+|\/+$/g, ''));
  const route = routes[routePath];
  if (!route) return res.status(404).json({ success: false, error: `API route not found: ${routePath}` });
  return route(req, res);
}
