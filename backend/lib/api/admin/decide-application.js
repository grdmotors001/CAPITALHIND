// POST /api/admin/decide-application — Admin Approve / Hold / Reject (AT DO tab).
// Body: { loan_application_id, decision: 'approved'|'hold'|'rejected', remarks }
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { decideApplication } from '../do/decide.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireAdminAuth(req, res);
  if (!session) return;

  const { decision, remarks } = req.body || {};
  if (!['approved', 'hold', 'rejected'].includes(decision)) return sendError(res, 422, 'Invalid decision');
  if (decision !== 'approved' && !String(remarks || '').trim()) return sendError(res, 422, 'Remark likhna zaroori hai.');

  return decideApplication(req, res, session, 'admin');
}
