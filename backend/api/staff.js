// Hobby-plan grouped Vercel Function for staff authentication.
import route_login_0 from '../lib/api/staff/login.js';
import route_list_tvr_1 from '../lib/api/staff/list-tvr.js';
import route_submit_tvr_2 from '../lib/api/staff/submit-tvr.js';
import { checkPermission } from '../lib/api/_lib/permissions.js';

const routes = {
  '/login': route_login_0,
  '/list-tvr': route_list_tvr_1,
  '/submit-tvr': route_submit_tvr_2,
};

export default async function handler(req, res) {
  const rawPath = req.query?.path;
  const routePath = '/' + (Array.isArray(rawPath)
    ? rawPath.join('/')
    : String(rawPath || '').replace(/^\/+|\/+$/g, ''));

  const route = routes[routePath];

  if (!route) {
    return res.status(404).json({
      success: false,
      error: `API route not found: ${routePath}`,
    });
  }

  if (!(await checkPermission(req, res, 'staff', routePath))) return;

  return route(req, res);
}
