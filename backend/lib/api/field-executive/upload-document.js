// POST /api/field-executive/upload-document  (multipart/form-data)
//   loan_application_id (required)
//   doc_type            'fe_supporting' (default) | 'fir_form' | 'repo_photo' | any customer paper
//                       (photo, aadhaar_front/back, pan, voter_front/back, electricity_bill ...)
//   party               optional: applicant | co_borrower | guarantor | fe | vehicle
//   remarks             optional note
//   file                JPG / PNG / PDF, max 5 MB
// The file is stored in the private "kyc-documents" bucket and shows up in the
// same Documents popup as dealer documents, tagged with the FE's name.
import formidable from 'formidable';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { BUCKET, feCanAccessLoan, insertKycDocument, removeReplacedDocument, resolveUpload } from '../_lib/kycDocs.js';
import { logPhotoLocation } from '../_lib/feLocation.js';

export const config = { api: { bodyParser: false } };

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

function parseForm(req) {
  const form = formidable({ maxFileSize: MAX_FILE_SIZE_BYTES, multiples: false });
  return new Promise((resolve, reject) => form.parse(req, (err, fields, files) => (err ? reject(err) : resolve({ fields, files }))));
}
const first = (v) => (Array.isArray(v) ? v[0] : v);

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireUserAuth(req, res, ['field_executive']);
  if (!session) return;

  let fields, files;
  try { ({ fields, files } = await parseForm(req)); } catch { return sendError(res, 422, 'File too large or upload failed (max 5 MB)'); }

  const loanId = parseInt(first(fields.loan_application_id), 10);
  const docType = first(fields.doc_type) || 'fe_supporting';
  const remarks = String(first(fields.remarks) || '').trim().slice(0, 300) || null;
  const file = first(files.file);

  if (!loanId) return sendError(res, 422, 'loan_application_id is required');
  const check = resolveUpload('field_executive', docType, first(fields.party));
  if (check.error) return sendError(res, 422, check.error);
  // FE does not upload post-approval papers (invoice/insurance/HSRP/RC...), only the repo photo.
  if (check.party === 'vehicle' && docType !== 'repo_photo') return sendError(res, 422, 'You cannot upload this kind of document');
  if (!file) return sendError(res, 422, 'File upload failed or missing');
  if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) return sendError(res, 422, 'Only JPG, PNG, or PDF files are allowed');

  try {
    const supabase = getSupabase();
    const { data: loan, error: loanErr } = await supabase
      .from('loan_applications').select('id, customer_id, assigned_fe_id, fi_executive_name').eq('id', loanId).maybeSingle();
    if (loanErr) throw loanErr;
    if (!(await feCanAccessLoan(supabase, loan, session))) return sendError(res, 404, 'Loan not found or not assigned to you');
    if (!loan.customer_id) return sendError(res, 422, 'Loan has no customer linked');

    const { data: me } = await supabase.from('users').select('full_name').eq('id', session.user_id).maybeSingle();

    const ext = ((file.originalFilename || '').split('.').pop() || 'bin').toLowerCase();
    const storagePath = `${loanId}/${crypto.randomBytes(16).toString('hex')}.${ext}`;
    const { error: upErr } = await supabase.storage.from(BUCKET)
      .upload(storagePath, fs.readFileSync(file.filepath), { contentType: file.mimetype, upsert: false });
    if (upErr) throw upErr;

    const { data: row, error: insErr } = await insertKycDocument(
      supabase,
      { loan_application_id: loanId, customer_id: loan.customer_id, doc_type: docType, file_path: storagePath, file_name: file.originalFilename || storagePath.split('/').pop() },
      { party: check.party, uploaded_by_role: 'field_executive', uploaded_by_name: me?.full_name || null, uploaded_by_user_id: session.user_id, remarks }
    );
    if (insErr) {
      await supabase.storage.from(BUCKET).remove([storagePath]);
      throw insErr;
    }
    await logPhotoLocation(supabase, { feUserId: session.user_id, loanId, docType, fields });
    const replaceId = first(fields.replace_id);
    if (replaceId) await removeReplacedDocument(supabase, { oldId: replaceId, loanId, party: check.party, docType });
    return res.status(200).json({ success: true, kyc_document_id: row.id, doc_type: docType, party: check.party });
  } catch (e) {
    console.error('[field-executive/upload-document]', e.message || e);
    return sendError(res, 500, 'Could not upload document');
  }
}
