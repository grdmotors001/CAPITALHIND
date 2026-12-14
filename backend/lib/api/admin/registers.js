// GET  /api/admin/registers  — registers + bhare hue pages
// POST /api/admin/registers  — { register_no, state, register_type, total_pages, used_upto? }
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) return sendError(res, 405, 'Method not allowed');
  if (!requireAdminAuth(req, res)) return;
  try {
    const s = getSupabase();
    if (req.method === 'POST') {
      const no = String(req.body?.register_no || '').trim().toUpperCase();
      const { state, register_type } = req.body || {};
      const total = Number(req.body?.total_pages);
      const used = Number(req.body?.used_upto || 0);
      if (!no || no.length > 30) return sendError(res, 422, 'Register No. likhein.');
      if (!['Delhi', 'UP'].includes(state) || !['new', 'old'].includes(register_type)) return sendError(res, 422, 'State aur New/Old select karein.');
      if (!Number.isInteger(total) || total < 1 || total > 5000) return sendError(res, 422, 'Total pages 1 se 5000 ke beech likhein.');
      if (!Number.isInteger(used) || used < 0 || used > total) return sendError(res, 422, 'Pehle se bhare pages total se zyada nahi ho sakte.');
      // 'ER/154' jaisa likha ho to wahi register ka naam rahega.
      const code = no.includes('/') ? no : `${state === 'Delhi' ? 'DL' : 'UP'}-${register_type.toUpperCase()}-${no}`;
      const { error } = await s.from('loan_registers').insert({ register_no: no, state, register_type, total_pages: total, used_upto: used, code });
      if (error) return sendError(res, error.code === '23505' ? 409 : 500, error.code === '23505' ? `Register ${code} pehle se hai.` : 'Register save nahi hua.');
      return res.status(200).json({ success: true, message: `Register ${code} ban gaya.` });
    }
    const { data: registers, error } = await s.from('loan_registers').select('*').order('code');
    if (error) throw error;
    const usedPages = {};
    for (let from = 0; ; from += 1000) {
      const { data, error: e } = await s.from('loan_applications').select('register_id, register_page_no')
        .not('register_id', 'is', null).order('id').range(from, from + 999);
      if (e) throw e;
      for (const r of data) (usedPages[r.register_id] ||= []).push(r.register_page_no);
      if (data.length < 1000) break;
    }
    return res.status(200).json({ success: true, registers: registers.map((r) => ({ ...r, taken: usedPages[r.id] || [] })) });
  } catch (e) {
    console.error('[admin/registers]', e.message || e);
    return sendError(res, 500, 'Registers load nahi hue. (Migration 0047 run hui hai?)');
  }
}
