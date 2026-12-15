// Admin: approve / reject customer portal logins.
//
// GET  /api/admin/customer-approvals?status=pending|approved|rejected|all   (default: pending)
//      -> { success, pending_count, customers: [{ id, full_name, phone, email, auth_provider,
//           approval_status, google_link_status, request_type ('new_account' | 'google_link'),
//           created_at, approved_at, rejection_reason, loans: [{ loan_account_no, application_no, vehicle_no }] }] }
//      'pending' = new customer accounts waiting for approval + existing customers who asked to link Google login.
// POST /api/admin/customer-approvals
//      Body: { id, action: 'approve' | 'reject', reason? }
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';

const STATUSES = ['pending', 'approved', 'rejected'];

export default async function handler(req, res) {
  const session = requireAdminAuth(req, res);
  if (!session) return;
  const s = getSupabase();

  try {
    if (req.method === 'GET') {
      const status = String(req.query?.status || 'pending').toLowerCase();
      if (status !== 'all' && !STATUSES.includes(status)) return sendError(res, 422, 'Invalid status.');

      let q = s
        .from('users')
        .select('id, full_name, phone, email, auth_provider, approval_status, google_link_status, account_scope, created_at, approved_at, rejection_reason')
        .eq('role', 'customer')
        .order('created_at', { ascending: false })
        .limit(500);
      if (status === 'pending') q = q.or('approval_status.eq.pending,google_link_status.eq.pending');
      else if (status !== 'all') q = q.eq('approval_status', status);

      const { data: customers, error } = await q;
      if (error) {
        console.error('[admin/customer-approvals] list', error.message);
        return sendError(res, 500, 'Could not load customer approvals.');
      }

      const { count: pendingCount } = await s
        .from('users')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'customer')
        .or('approval_status.eq.pending,google_link_status.eq.pending');

      // Attach the customer's loan records (matched by phone) so admin can verify who this is.
      const phones = [...new Set((customers || []).map((c) => c.phone).filter(Boolean))];
      const loansByPhone = {};
      if (phones.length) {
        const { data: profiles } = await s.from('customer_profiles').select('id, phone').in('phone', phones);
        const profIds = (profiles || []).map((p) => p.id);
        const phoneOf = Object.fromEntries((profiles || []).map((p) => [p.id, p.phone]));
        if (profIds.length) {
          const { data: loans } = await s
            .from('loan_applications')
            .select('customer_id, application_no, loan_account_no, vehicle_no')
            .in('customer_id', profIds);
          for (const l of loans || []) {
            (loansByPhone[phoneOf[l.customer_id]] ||= []).push({
              application_no: l.application_no,
              loan_account_no: l.loan_account_no,
              vehicle_no: l.vehicle_no,
            });
          }
        }
      }

      return res.status(200).json({
        success: true,
        pending_count: pendingCount || 0,
        customers: (customers || []).map((c) => ({
          ...c,
          request_type: c.google_link_status === 'pending' && c.approval_status === 'approved' ? 'google_link' : 'new_account',
          loans: loansByPhone[c.phone] || [],
        })),
      });
    }

    if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed');

    const { id, action, reason } = req.body || {};
    if (!id || !['approve', 'reject'].includes(action)) return sendError(res, 422, 'id and action (approve|reject) are required.');

    const { data: target, error: te } = await s
      .from('users')
      .select('id, role, approval_status, pending_google_sub, google_link_status')
      .eq('id', id)
      .maybeSingle();
    if (te) return sendError(res, 500, 'Could not verify account.');
    if (!target || target.role !== 'customer') return sendError(res, 404, 'Customer account not found.');

    const now = new Date().toISOString();
    const clearLink = { pending_google_sub: null, google_link_status: null };
    let patch;
    if (action === 'approve') {
      patch = { approval_status: 'approved', approved_by: session.user_id, approved_at: now, rejection_reason: null, ...clearLink };
      // Existing customer asked to link Google: finish the link now.
      if (target.pending_google_sub) patch.google_sub = target.pending_google_sub;
    } else if (target.approval_status === 'approved') {
      // Only a Google-link request is being refused: the customer's existing (OTP) login must keep working.
      patch = { ...clearLink };
    } else {
      patch = { approval_status: 'rejected', approved_by: session.user_id, approved_at: now, rejection_reason: String(reason || '').trim() || null, ...clearLink };
    }

    const { data: updated, error: ue } = await s
      .from('users')
      .update(patch)
      .eq('id', id)
      .select('id, full_name, phone, approval_status')
      .single();
    if (ue) {
      console.error('[admin/customer-approvals] update', ue.code, ue.message);
      if (ue.code === '23505') return sendError(res, 409, 'Ye Google account pehle se kisi aur customer se juda hua hai.');
      return sendError(res, 500, 'Could not update approval.');
    }

    return res.status(200).json({
      success: true,
      customer: updated,
      message: action === 'approve' ? 'Customer login approved.' : 'Customer login rejected.',
    });
  } catch (e) {
    console.error('[admin/customer-approvals]', e);
    return sendError(res, 500, 'Could not process customer approvals.');
  }
}
