// GET  /api/admin/repo-fe-sync  -> preview: which FE names the imported repo rows refer to, which exist, how many rows are wrong.
// POST /api/admin/repo-fe-sync  body: { create_missing?: boolean, apply?: boolean, dry_run?: boolean }
//   create_missing -> creates the missing Field Executive users (INACTIVE, placeholder phone, unusable password).
//   apply          -> sets vehicle_repossessions.seized_by_fe_id for imported rows that were left on the importing admin.
// Safe to run repeatedly: fixed rows have "(not matched, set to importing admin)" replaced in remarks, so they are not touched again.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';
import { canonicalFeName, titleCase } from '../_lib/repoFe.js';

const MARK = '(not matched, set to importing admin)';
const PAGE = 1000;

async function loadUnmatchedRows(s) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await s.from('vehicle_repossessions')
      .select('id,remarks,seized_by_fe_id')
      .like('remarks', `%${MARK}%`)
      .order('created_at', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

const rawFeFromRemarks = (remarks) => (String(remarks || '').match(/Repo FE: (.+?) \(not matched/) || [])[1] || '';

async function loadFes(s) {
  const { data, error } = await s.from('users').select('id,full_name,is_active').eq('role', 'field_executive').limit(5000);
  if (error) throw new Error(error.message);
  const byName = new Map();
  for (const u of data || []) {
    const k = String(u.full_name || '').trim().toUpperCase();
    if (k && !byName.has(k)) byName.set(k, u);
  }
  return byName;
}

async function createFe(s, name) {
  const password_hash = await bcrypt.hash(crypto.randomBytes(18).toString('hex'), 10);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const phone = `0000${String(crypto.randomInt(0, 1000000)).padStart(6, '0')}`;   // placeholder, admin sets the real number later
    const { data, error } = await s.from('users')
      .insert({ full_name: titleCase(name), phone, password_hash, role: 'field_executive', is_active: false })
      .select('id,full_name,is_active').single();
    if (!error) return data;
    if (error.code !== '23505') throw new Error(error.message);
  }
  throw new Error(`Could not create FE ${name}`);
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) { res.setHeader('Allow', 'GET, POST'); return sendError(res, 405, 'Method not allowed'); }
  const session = requireAdminAuth(req, res); if (!session) return;
  try {
    const s = getSupabase();
    const rows = await loadUnmatchedRows(s);
    const fes = await loadFes(s);

    // group rows by canonical FE
    const groups = new Map(); const noFe = { rows: 0, samples: new Set() };
    for (const r of rows) {
      const raw = rawFeFromRemarks(r.remarks);
      const canon = canonicalFeName(raw);
      if (!canon) { noFe.rows += 1; if (noFe.samples.size < 15) noFe.samples.add(raw || '(blank)'); continue; }
      const g = groups.get(canon) || { name: canon, display_name: titleCase(canon), rows: [], variants: new Set() };
      g.rows.push(r.id); g.variants.add(raw); groups.set(canon, g);
    }
    const summary = [...groups.values()].sort((a, b) => b.rows.length - a.rows.length).map((g) => ({
      name: g.display_name, rows: g.rows.length, exists: fes.has(g.name), variants: [...g.variants],
    }));

    if (req.method === 'GET') {
      return res.status(200).json({
        success: true, rows_to_fix: rows.length - noFe.rows, rows_without_fe: noFe.rows,
        without_fe_examples: [...noFe.samples], fe_to_create: summary.filter((g) => !g.exists).length, groups: summary,
      });
    }

    const dryRun = req.body?.dry_run === true;
    const createMissing = req.body?.create_missing === true;
    const apply = req.body?.apply === true;
    if (!createMissing && !apply) return sendError(res, 422, 'Send create_missing and/or apply.');

    const created = [];
    if (createMissing) {
      for (const g of groups.values()) {
        if (fes.has(g.name)) continue;
        if (dryRun) { created.push({ name: g.display_name, id: null }); continue; }
        const u = await createFe(s, g.name);
        fes.set(g.name, u); created.push({ name: u.full_name, id: u.id });
      }
    }

    let updated = 0; const skippedNoUser = [];
    if (apply) {
      for (const g of groups.values()) {
        const fe = fes.get(g.name);
        if (!fe) { skippedNoUser.push(g.display_name); continue; }
        if (dryRun) { updated += g.rows.length; continue; }
        for (let i = 0; i < g.rows.length; i += 100) {
          const ids = g.rows.slice(i, i + 100);
          const { data: cur } = await s.from('vehicle_repossessions').select('id,remarks').in('id', ids);
          for (const r of cur || []) {
            const remarks = String(r.remarks || '').replace(MARK, '(matched by FE sync)');
            const { error } = await s.from('vehicle_repossessions').update({ seized_by_fe_id: fe.id, remarks }).eq('id', r.id);
            if (error) throw new Error(error.message); updated += 1;
          }
        }
      }
    }
    return res.status(200).json({ success: true, dry_run: dryRun, created, rows_updated: updated, skipped_no_user: skippedNoUser, rows_without_fe: noFe.rows });
  } catch (e) {
    console.error('[admin/repo-fe-sync]', e);
    return sendError(res, 500, e.message || 'FE sync failed.');
  }
}
