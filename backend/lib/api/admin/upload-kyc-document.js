// POST /api/admin/upload-kyc-document  (multipart/form-data)
//   loan_application_id (required)
//   doc_type            (required)  see DOC_SLOTS in _lib/kycDocs.js
//   party               optional: applicant | co_borrower | guarantor | fe | vehicle
//   customer_id         optional (loan se nikal liya jata hai)
//   remarks             optional
//   file                JPG / PNG / PDF
import formidable from 'formidable';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { BUCKET, insertKycDocument, removeReplacedDocument, resolveUpload } from '../_lib/kycDocs.js';

export const config = { api: { bodyParser: false } };

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const first = (v) => (Array.isArray(v) ? v[0] : v);

function parseForm(req) {
  const form = formidable({ maxFileSize: MAX_FILE_SIZE_BYTES, multiples: false });
  return new Promise((resolve, reject) => form.parse(req, (err, fields, files) => (err ? reject(err) : resolve({ fields, files }))));
}

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireAdminAuth(req, res);
  if (!session) return;

  let fields, files;
  try { ({ fields, files } = await parseForm(req)); } catch { return sendError(res, 422, 'File too large or upload failed (max 5 MB)'); }

  const loanId = parseInt(first(fields.loan_application_id), 10);
  const docType = first(fields.doc_type);
  const remarks = String(first(fields.remarks) || '').trim().slice(0, 300) || null;
  const file = first(files.file);

  if (!loanId) return sendError(res, 422, 'loan_application_id is required');
  const check = resolveUpload('admin', docType, first(fields.party));
  if (check.error) return sendError(res, 422, check.error);
  if (!file) return sendError(res, 422, 'File upload failed or missing');
  if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) return sendError(res, 422, 'Only JPG, PNG, or PDF files are allowed');

  try {
    const supabase = getSupabase();
    const { data: loan, error: loanErr } = await supabase
      .from('loan_applications').select('id, customer_id').eq('id', loanId).maybeSingle();
    if (loanErr) throw loanErr;
    if (!loan || !loan.customer_id) return sendError(res, 404, 'Loan application not found');

    const ext = ((file.originalFilename || '').split('.').pop() || 'bin').toLowerCase();
    const storagePath = `${loanId}/${crypto.randomBytes(16).toString('hex')}.${ext}`;
    const { error: upErr } = await supabase.storage.from(BUCKET)
      .upload(storagePath, fs.readFileSync(file.filepath), { contentType: file.mimetype, upsert: false });
    if (upErr) throw upErr;

    const { data: me } = await supabase.from('users').select('full_name').eq('id', session.user_id).maybeSingle();
    const { data: row, error: insErr } = await insertKycDocument(
      supabase,
      { loan_application_id: loanId, customer_id: loan.customer_id, doc_type: docType, file_path: storagePath,
        file_name: file.originalFilename || storagePath.split('/').pop(), uploaded_by: null },
      { party: check.party, uploaded_by_role: 'admin', uploaded_by_name: me?.full_name || null,
        uploaded_by_user_id: session.user_id, remarks }
    );
    if (insErr) {
      await supabase.storage.from(BUCKET).remove([storagePath]);
      throw insErr;
    }
    const replaceId = first(fields.replace_id);
    if (replaceId) await removeReplacedDocument(supabase, { oldId: replaceId, loanId, party: check.party, docType });
    return res.status(200).json({ success: true, kyc_document_id: row.id, doc_type: docType, party: check.party });
  } catch (e) {
    console.error('[admin/upload-kyc-document]', e.message || e);
    return sendError(res, 500, 'Could not process document upload (migration 0038 chalayi?)');
  }
}
