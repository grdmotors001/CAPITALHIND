// GET /api/admin/documents?loan_application_id=ID — KYC documents of any loan. Admin-only.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { readLoanId, loadKycDocuments } from '../_lib/kycDocs.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  if (!requireAdminAuth(req, res)) return;
  const loanId = readLoanId(req);
  if (!loanId) return sendError(res, 422, 'loan_application_id is required');
  try {
    const documents = await loadKycDocuments(getSupabase(), loanId);
    return res.status(200).json({ success: true, documents });
  } catch (e) {
    console.error('[admin/documents]', e.message || e);
    return sendError(res, 500, 'Could not load documents');
  }
}
