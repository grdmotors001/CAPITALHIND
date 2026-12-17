// GET /api/admin/my-permissions — denied permissions of the logged-in admin (to hide menu items).
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { getDenied } from '../_lib/permissions.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireAdminAuth(req, res);
  if (!session) return;
  try {
    return res.status(200).json({ success: true, denied: await getDenied('user', session.user_id) });
  } catch (e) {
    console.error('[admin/my-permissions]', e.message || e);
    return sendError(res, 500, 'Could not load permissions.');
  }
}
