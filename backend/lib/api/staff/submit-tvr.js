// POST /api/staff/submit-tvr
// Koi bhi Staff TVR Positive / Negative kar sakta hai (assign nahi hota). Kisne kiya wo naam + time + remark save hota hai.
// Body: { loan_application_id, decision: 'positive'|'negative', remarks }
import { getSupabase } from '../_lib/supabase.js';
import { requireStaffAuth, sendError, methodGuard } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireStaffAuth(req, res);
  if (!session) return;
  return saveTvr(req, res, async (s) => {
    const { data: staff, error } = await s.from('staff_accounts').select('id, username, is_active').eq('id', session.staff_user_id).maybeSingle();
    if (error) throw error;
    if (!staff || !staff.is_active) return null;
    return { type: 'staff', userId: null, staffId: staff.id, name: staff.username };
  });
}

// Staff aur Admin dono ka TVR isi logic se save hota hai.
export async function saveTvr(req, res, getActor) {
  try {
    const { loan_application_id, decision, remarks } = req.body || {};
    const id = Number(loan_application_id);
    const note = String(remarks || '').trim().slice(0, 500);
    if (!Number.isInteger(id) || id <= 0) return sendError(res, 422, 'loan_application_id is required');
    if (!['positive', 'negative'].includes(decision)) return sendError(res, 422, "decision must be 'positive' or 'negative'");
    if (!note) return sendError(res, 422, 'Remark likhna zaroori hai.');

    const s = getSupabase();
    const actor = await getActor(s);
    if (!actor) return sendError(res, 401, 'Account active nahi hai.');

    const { data: app, error: appErr } = await s.from('loan_applications')
      .select('id, application_status, tvr_status, tvr_done_by_name').eq('id', id).maybeSingle();
    if (appErr) throw appErr;
    if (!app) return sendError(res, 404, 'Application not found');
    if (!['fi_done', 'approved'].includes(app.application_status)) {
      return sendError(res, 422, `Application '${app.application_status}' status me hai, TVR ke liye ready nahi.`);
    }
    if (app.tvr_status === 'verified') {
      return sendError(res, 409, `TVR pehle hi positive ho chuka hai${app.tvr_done_by_name ? ` (${app.tvr_done_by_name})` : ''}.`);
    }

    const { error: upErr } = await s.from('loan_applications').update({
      tvr_status: decision === 'positive' ? 'verified' : 'failed',
      tvr_remarks: note,
      do_tvr_remarks: note, // DO panel isi field se remark dikhata hai
      tvr_done_by_staff_id: actor.staffId,
      tvr_done_by_name: actor.name,
      tvr_done_at: new Date().toISOString(),
    }).eq('id', id);
    if (upErr) {
      console.error('[staff/submit-tvr]', upErr.message);
      return sendError(res, 500, 'TVR save nahi hua. (Migration 0044_staff_tvr.sql run hui hai?)');
    }

    await s.from('application_status_history').insert({
      loan_application_id: id, from_status: app.application_status, to_status: app.application_status,
      changed_by: actor.userId, changed_by_type: actor.type,
      remarks: `TVR ${decision.toUpperCase()} by ${actor.name}: ${note}`,
    });

    return res.status(200).json({ success: true, message: decision === 'positive' ? 'TVR Positive save ho gaya.' : 'TVR Negative save ho gaya.' });
  } catch (e) {
    console.error('[staff/submit-tvr] unhandled', e);
    return sendError(res, 500, 'Could not save TVR.');
  }
}
