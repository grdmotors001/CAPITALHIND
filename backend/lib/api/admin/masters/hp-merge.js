// GET  /api/admin/masters/hp-merge -> every HP name used on loans + GRD financer names
// POST /api/admin/masters/hp-merge { sources: [names], target } -> move those loans to one GRD HP
import { getSupabase } from '../../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../../_lib/auth.js';
import { fetchGrdMasters, mapGrdFinancers } from '../../_lib/grd.js';

async function grdNames() {
  const data = await fetchGrdMasters();
  return [...new Set(mapGrdFinancers(data).map((f) => String(f.financer_name || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) { res.setHeader('Allow', 'GET, POST'); return sendError(res, 405, 'Method not allowed'); }
  const session = requireAdminAuth(req, res);
  if (!session) return;
  try {
    const s = getSupabase();
    if (req.method === 'GET') {
      const [usage, grd] = await Promise.all([
        s.rpc('hp_usage'),
        grdNames().then((names) => ({ names })).catch((e) => ({ names: [], error: e.message })),
      ]);
      if (usage.error) {
        console.error('[admin/masters/hp-merge]', usage.error.message);
        return sendError(res, 500, 'Could not load HP names (run migration 0066).');
      }
      return res.status(200).json({ success: true, items: usage.data || [], grd: grd.names, grd_error: grd.error || '' });
    }

    const sources = [...new Set((Array.isArray(req.body?.sources) ? req.body.sources : []).map((v) => String(v || '').trim()).filter(Boolean))];
    const wanted = String(req.body?.target || '').trim().toLowerCase();
    if (!sources.length) return sendError(res, 422, 'Please select at least one HP name.');
    const target = (await grdNames()).find((n) => n.toLowerCase() === wanted);
    if (!target) return sendError(res, 422, 'Please select a GRD HP to merge into.');

    const { data, error } = await s.rpc('merge_hp', { sources, target, actor: String(session.user_id || '') });
    if (error) {
      console.error('[admin/masters/hp-merge]', error.message);
      return sendError(res, 500, `Merge failed, nothing was changed. (${error.message})`);
    }
    return res.status(200).json({ success: true, message: `${data.loans} loan(s) moved to "${target}".` });
  } catch (err) {
    console.error('[admin/masters/hp-merge] unhandled', err);
    return sendError(res, 500, err.message || 'Could not process HP merge.');
  }
}
