// POST /api/do/decide
//
// Approves or rejects a loan application that has a completed FI report.
// DO-only (JWT).
// Body: { loan_application_id, decision ('tvr_positive'|'tvr_negative'|'hold'|'approved'|'rejected'), remarks }
// TVR is done by DO. DO No. is generated on approval.

import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { notifyGrdLoanStatus } from '../_lib/grd-loan-webhook.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;

  const session = requireUserAuth(req, res, ['do']);
  if (!session) return;

  return decideApplication(req, res, session, 'do');
}

// DO aur Admin dono isi logic se Approve / Hold / Reject karte hain.
export async function decideApplication(req, res, session, actorType) {
  // Fail hone par asli database wajah bhi dikhayein (ye sirf Admin / DO dekhte hain).
  const failed = (e) => sendError(res, 500, `Could not record decision.${e?.message ? ` (${e.message})` : ''}`);
  try {
    const { loan_application_id, decision, remarks } = req.body || {};

    if (!loan_application_id) return sendError(res, 422, 'loan_application_id is required');
    if (!['tvr_positive', 'tvr_negative', 'hold', 'approved', 'rejected'].includes(decision)) {
      return sendError(res, 422, 'Invalid decision');
    }
    const isTvr = decision.startsWith('tvr_');
    if ((isTvr || decision === 'hold') && !String(remarks || '').trim()) {
      return sendError(res, 422, 'Remark likhna zaroori hai.');
    }

    const supabase = getSupabase();

    const { data: application, error: appErr } = await supabase
      .from('loan_applications')
      .select('id, application_status, tvr_status, do_no')
      .eq('id', loan_application_id)
      .maybeSingle();
    if (appErr) {
      console.error('[do/decide]', appErr.message);
      return failed(appErr);
    }
    if (!application) return sendError(res, 404, 'Application not found');
    // Purane approved cases (TVR baaki) par bhi DO TVR kar sakta hai.
    const allowed = isTvr ? ['fi_done', 'approved'] : ['fi_done'];
    if (!allowed.includes(application.application_status)) {
      return sendError(res, 422, `Application is in '${application.application_status}' status, not ready for DO decision.`);
    }

    if (decision === 'approved' && application.tvr_status !== 'verified') {
      return sendError(res, 422, 'Approve karne se pehle TVR positive karein.');
    }

    if (isTvr || decision === 'hold') {
      const changes = isTvr
        ? { tvr_status: decision === 'tvr_positive' ? 'verified' : 'failed', do_tvr_remarks: remarks }
        : { do_hold_remarks: remarks };
      const { error } = await supabase.from('loan_applications').update(changes).eq('id', loan_application_id);
      if (error) throw error;
      await supabase.from('application_status_history').insert({
        loan_application_id, from_status: application.application_status, to_status: application.application_status,
        changed_by: session.user_id, changed_by_type: actorType, remarks: `${decision.replace('_', ' ').toUpperCase()}: ${remarks}`,
      });
      return res.status(200).json({ success: true, message: isTvr ? 'TVR saved.' : 'Case hold par hai.' });
    }

    let doNo = application.do_no;
    if (decision === 'approved' && !doNo) {
      const { data, error } = await supabase.rpc('next_do_no');
      if (error) throw error;
      doNo = data;
    }

    const { error: updateErr } = await supabase
      .from('loan_applications')
      .update({ application_status: decision, do_hold_remarks: null, ...(decision === 'approved' ? { do_no: doNo } : {}), ...(decision === 'approved' ? { approval_valid_until: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10), approved_at: new Date().toISOString() } : { approval_valid_until: null, approved_at: null }) })
      .eq('id', loan_application_id);
    if (updateErr) {
      console.error('[do/decide]', updateErr.message);
      return failed(updateErr);
    }

    await notifyGrdLoanStatus({ chfplLoanId: loan_application_id, status: decision });

    await supabase.from('application_status_history').insert({
      loan_application_id,
      from_status: 'fi_done',
      to_status: decision,
      changed_by: session.user_id,
      changed_by_type: actorType,
      remarks: decision === 'approved'
        ? `${remarks || ''}${remarks ? ' · ' : ''}Approval valid for 30 days`
        : (remarks || null),
    });

    return res.status(200).json({ success: true, message: decision === 'approved' ? `Approved. DO No: ${doNo}` : 'Application rejected.' });
  } catch (err) {
    console.error('[do/decide] unhandled', err);
    return failed(err);
  }
}
