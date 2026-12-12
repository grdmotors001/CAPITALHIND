// GET  /api/admin/dealer-merge  -> local (non-GRD) dealers created by the repo import + how many repos/loans use them,
//                                  a suggested GRD dealer for each, and the GRD dealer list.
// POST /api/admin/dealer-merge  body: { source_id, target_grd_dealer_id | target_id }
//   Moves every record of the local dealer (repo parked dealer, loans, dealer users, ...) to the target dealer,
//   GRD itself is never written to; a dealer that exists in GRD can only be a target, never the source.
//   deletes the local dealer and remembers its name as an alias so the next import maps straight to the target.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';
import { fetchGrdMasters, mapGrdDealers, resolveGrdDealer } from '../_lib/grd.js';

const normName = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const GENERIC = new Set(['SHOWROOM', 'SHOWROM', 'SHOOWROM', 'SHOP', 'DEALER', 'ENTERPRISES', 'ENTERPRISE', 'MOTORS', 'ERICKSHAW', 'E', 'RICKSHAW', 'AUTOMOBILE', 'AUTOMOBILES', 'CO', 'AND', 'THE']);
const tokens = (v) => normName(v).split(' ').filter((w) => w && !GENERIC.has(w));

function bestMatch(name, grd) {
  const a = new Set(tokens(name)); if (!a.size) return null;
  let best = null; let bestScore = 0;
  for (const g of grd) {
    const b = new Set(tokens(g.dealer_name)); if (!b.size) continue;
    const inter = [...a].filter((w) => b.has(w)).length;
    const score = inter / Math.max(a.size, b.size);
    if (score > bestScore) { bestScore = score; best = g; }
  }
  return bestScore >= 0.5 ? { grd_dealer_id: best.grd_dealer_id, dealer_name: best.dealer_name, score: Math.round(bestScore * 100) } : null;
}

async function countBy(s, table, col, ids) {
  const out = new Map();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await s.from(table).select(col).in(col, ids).range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data || []) out.set(String(r[col]), (out.get(String(r[col])) || 0) + 1);
    if (!data || data.length < 1000) break;
  }
  return out;
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) { res.setHeader('Allow', 'GET, POST'); return sendError(res, 405, 'Method not allowed'); }
  const session = requireAdminAuth(req, res); if (!session) return;
  try {
    const s = getSupabase();

    if (req.method === 'GET') {
      const { data: local, error } = await s.from('dealer_master')
        .select('id,dealer_name,dealer_code,grd_dealer_id,created_at').or('dealer_code.is.null,dealer_code.neq.GRD-FACTORY') // a plain neq would also drop dealers with no code
        .order('dealer_name', { ascending: true }).limit(2000);
      if (error) throw new Error(error.message);
      let grd = []; let warning = null;
      try { grd = mapGrdDealers(await fetchGrdMasters()); } catch (e) { warning = 'GRD dealer list could not be loaded: ' + (e.message || e); }
      const live = new Set(grd.map((d) => String(d.grd_dealer_id)));
      // unlinked dealers + dealers whose GRD record is gone (only when the GRD list actually loaded)
      const orphan = (local || []).filter((d) => !d.grd_dealer_id || (live.size && !live.has(String(d.grd_dealer_id))));
      const ids = orphan.map((d) => d.id);
      const repoCount = ids.length ? await countBy(s, 'vehicle_repossessions', 'parked_dealer_id', ids) : new Map();
      const loanCount = ids.length ? await countBy(s, 'loan_applications', 'dealer_id', ids) : new Map();
      return res.status(200).json({
        success: true, warning,
        grd_dealers: grd.map((d) => ({ grd_dealer_id: d.grd_dealer_id, dealer_name: d.dealer_name, dealer_code: d.dealer_code })),
        local_dealers: orphan.map((d) => ({
          id: d.id, dealer_name: d.dealer_name, dealer_code: d.dealer_code, grd_dealer_id: d.grd_dealer_id,
          repo_count: repoCount.get(String(d.id)) || 0, loan_count: loanCount.get(String(d.id)) || 0,
          suggested: bestMatch(d.dealer_name, grd),
        })),
      });
    }

    const sourceId = Number(req.body?.source_id);
    if (!Number.isInteger(sourceId)) return sendError(res, 422, 'source_id is required.');
    const { data: src } = await s.from('dealer_master').select('id,dealer_name,dealer_code,grd_dealer_id').eq('id', sourceId).maybeSingle();
    if (!src) return sendError(res, 404, 'Source dealer not found.');
    if (src.grd_dealer_id) {
      const live = mapGrdDealers(await fetchGrdMasters()).map((d) => String(d.grd_dealer_id));
      if (!live.length || live.includes(String(src.grd_dealer_id))) return sendError(res, 409, 'Ye dealer GRD me abhi maujood hai — pehle GRD me merge karein.');
    }
    if (String(src.dealer_code || '').toUpperCase() === 'GRD-FACTORY') return sendError(res, 409, 'GRD Factory cannot be merged.');

    let target = null;
    if (req.body?.target_grd_dealer_id) {
      try { target = await resolveGrdDealer(s, String(req.body.target_grd_dealer_id)); }
      catch (e) { return sendError(res, 404, e.message || 'GRD dealer not found.'); }
    } else if (req.body?.target_id) {
      const { data } = await s.from('dealer_master').select('id,dealer_name,dealer_code,grd_dealer_id').eq('id', Number(req.body.target_id)).maybeSingle();
      // Only another import dealer can be picked this way; GRD dealers are chosen by target_grd_dealer_id.
      if (data?.grd_dealer_id || String(data?.dealer_code || '').toUpperCase() === 'GRD-FACTORY') return sendError(res, 409, 'Target import dealer hona chahiye.');
      target = data;
    }
    if (!target?.id) return sendError(res, 422, 'Target dealer is required.');
    if (Number(target.id) === Number(src.id)) {
      // resolveGrdDealer linked this very dealer to the GRD dealer (same name) — nothing to move.
      return res.status(200).json({ success: true, linked_only: true, target: { id: target.id, dealer_name: target.dealer_name } });
    }

    const { error: rpcErr } = await s.rpc('merge_dealer', { src: src.id, tgt: target.id });
    if (rpcErr) { console.error('[admin/dealer-merge]', rpcErr.message); return sendError(res, 500, 'Merge failed: ' + rpcErr.message); }

    const alias = normName(src.dealer_name);
    if (alias) await s.from('dealer_name_alias').insert({ alias, dealer_id: target.id });   // duplicate alias is fine to ignore
    return res.status(200).json({ success: true, merged_into: { id: target.id, dealer_name: target.dealer_name } });
  } catch (e) {
    console.error('[admin/dealer-merge]', e);
    return sendError(res, 500, e.message || 'Dealer merge failed.');
  }
}
