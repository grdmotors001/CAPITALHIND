// GET /api/field-executive/documents?loan_application_id=ID
// Documents of a loan assigned to the logged-in Field Executive. FE-only.
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { readLoanId, loadKycDocuments } from '../_lib/kycDocs.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireUserAuth(req, res, ['field_executive']);
  if (!session) return;
  const loanId = readLoanId(req);
  if (!loanId) return sendError(res, 422, 'loan_application_id is required');
  try {
    const supabase = getSupabase();
    const { data: loan, error } = await supabase
      .from('loan_applications').select('id')
      .eq('id', loanId).eq('assigned_fe_id', session.user_id).maybeSingle();
    if (error) throw error;
    if (!loan) return sendError(res, 404, 'Loan not found or not assigned to you');
    const documents = await loadKycDocuments(supabase, loanId);
    return res.status(200).json({ success: true, documents });
  } catch (e) {
    console.error('[field-executive/documents]', e.message || e);
    return sendError(res, 500, 'Could not load documents');
  }
}
