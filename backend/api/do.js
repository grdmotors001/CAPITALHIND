// Hobby-plan grouped Vercel Function. One function per API domain/role.
import route_decide_0 from '../lib/api/do/decide.js';
import route_list_pending_1 from '../lib/api/do/list-pending.js';
import route_list_tvr_2 from '../lib/api/do/list-tvr.js';
import route_decide_tvr_3 from '../lib/api/do/decide-tvr.js';
import route_documents_4 from '../lib/api/do/documents.js';
import { checkPermission } from '../lib/api/_lib/permissions.js';

const routes = {
  '/decide': route_decide_0,
  '/list-pending': route_list_pending_1,
  '/list-tvr': route_list_tvr_2,
  '/decide-tvr': route_decide_tvr_3,
  '/documents': route_documents_4,
};

export default async function handler(req, res) {
  const rawPath = req.query?.path;
  const routePath = '/' + (Array.isArray(rawPath) ? rawPath.join('/') : String(rawPath || '').replace(/^\/+|\/+$/g, ''));
  const route = routes[routePath];

  if (!route) {
    return res.status(404).json({ success: false, error: `API route not found: ${routePath}` });
  }

  if (!(await checkPermission(req, res, 'do', routePath))) return;

  return route(req, res);
}
