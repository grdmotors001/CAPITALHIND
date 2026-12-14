// POST /api/admin/submit-tvr — Admin TVR Positive / Negative (AT TVR tab).
// Body: { loan_application_id, decision: 'positive'|'negative', remarks }
import { requireAdminAuth, methodGuard } from '../_lib/auth.js';
import { saveTvr } from '../staff/submit-tvr.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireAdminAuth(req, res);
  if (!session) return;

  return saveTvr(req, res, async (s) => {
    const { data } = await s.from('users').select('full_name').eq('id', session.user_id).maybeSingle();
    return { type: 'admin', userId: session.user_id, staffId: null, name: data?.full_name || 'Admin' };
  });
}
