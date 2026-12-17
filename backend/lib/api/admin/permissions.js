// GET  /api/admin/permissions?account_type=user|staff&id=...  -> catalog + denied
// POST /api/admin/permissions { account_type, id, denied: ['module.action'] }
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';
import { ACTION_LABELS, catalogFor, getDenied } from '../_lib/permissions.js';

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) return sendError(res, 405, 'Method not allowed');
  const session = requireAdminAuth(req, res);
  if (!session) return;

  try {
    const input = req.method === 'GET' ? req.query : req.body || {};
    const accountType = input.account_type === 'staff' ? 'staff' : 'user';
    const id = String(input.id || '');
    if (!id) return sendError(res, 422, 'id is required');

    if ((await getDenied('user', session.user_id)).includes('accounts.permission')) return sendError(res, 403, 'You do not have the right to grant permissions.');
    if (accountType === 'user' && id === String(session.user_id)) return sendError(res, 422, 'You cannot change your own permissions.');

    const s = getSupabase();
    const { data: account, error: accErr } = await s.from(accountType === 'staff' ? 'staff_accounts' : 'users').select('role').eq('id', id).maybeSingle();
    if (accErr) throw accErr;
    if (!account) return sendError(res, 404, 'Account not found');
    const catalog = catalogFor(accountType === 'staff' ? account.role || 'staff' : account.role);
    if (!catalog.length) return sendError(res, 422, 'There are no permission options for this role.');

    if (req.method === 'GET') {
      return res.status(200).json({ success: true, catalog, labels: ACTION_LABELS, denied: await getDenied(accountType, id) });
    }

    const valid = new Set(catalog.flatMap((m) => m.actions.map((a) => `${m.key}.${a}`)));
    const denied = [...new Set(Array.isArray(input.denied) ? input.denied : [])].filter((p) => valid.has(p));
    const { error } = await s.from('account_permissions').upsert({ account_type: accountType, account_id: id, denied, updated_by: session.user_id, updated_at: new Date().toISOString() });
    if (error) {
      console.error('[admin/permissions]', error.message);
      return sendError(res, 500, 'Could not save. (Has migration 0045_account_permissions.sql been run?)');
    }
    return res.status(200).json({ success: true, message: 'Permission saved.' });
  } catch (e) {
    console.error('[admin/permissions] unhandled', e.message || e);
    return sendError(res, 500, 'Could not load/save permission.');
  }
}
