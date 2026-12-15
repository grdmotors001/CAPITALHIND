// Admin: new-loan requests raised by customers from the portal.
// GET  /api/admin/loan-requests?status=new|contacted|converted|rejected|all   (default: new)
// POST /api/admin/loan-requests   Body: { id, status, admin_notes? }
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';

const STATUSES = ['new', 'contacted', 'converted', 'rejected'];
const SOURCES = ['portal', 'salaryking'];

export default async function handler(req, res) {
  const session = requireAdminAuth(req, res);
  if (!session) return;
  const s = getSupabase();

  try {
    if (req.method === 'GET') {
      const status = String(req.query?.status || 'new').toLowerCase();
      if (status !== 'all' && !STATUSES.includes(status)) return sendError(res, 422, 'Invalid status.');
      let q = s.from('customer_loan_requests').select('*').order('created_at', { ascending: false }).limit(500);
      if (status !== 'all') q = q.eq('status', status);
      const source = String(req.query?.source || 'all').toLowerCase();
      if (source !== 'all') {
        if (!SOURCES.includes(source)) return sendError(res, 422, 'Invalid source.');
        q = q.eq('source', source);
      }
      const { data, error } = await q;
      if (error) throw error;
      const { count } = await s.from('customer_loan_requests').select('id', { count: 'exact', head: true }).eq('status', 'new');
      return res.status(200).json({ success: true, new_count: count || 0, requests: data || [] });
    }
    if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed');

    const { id, status, admin_notes } = req.body || {};
    if (!Number.isInteger(Number(id)) || !STATUSES.includes(status)) return sendError(res, 422, 'id and a valid status are required.');
    const patch = { status, handled_by: session.user_id, handled_at: new Date().toISOString() };
    if (admin_notes !== undefined) patch.admin_notes = String(admin_notes || '').trim().slice(0, 500) || null;
    const { data, error } = await s.from('customer_loan_requests').update(patch).eq('id', Number(id)).select('id, status').maybeSingle();
    if (error) throw error;
    if (!data) return sendError(res, 404, 'Request not found.');
    return res.status(200).json({ success: true, request: data });
  } catch (e) {
    console.error('[admin/loan-requests]', e?.code, e?.message || e);
    return sendError(res, 500, 'Could not process loan requests.');
  }
}
