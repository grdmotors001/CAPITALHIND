// GET /api/admin/my-permissions — logged-in admin ki band permissions (menu chhupane ke liye).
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
