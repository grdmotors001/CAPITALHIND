// POST /api/dealer/grd-upload-kyc-document   (JSON)
// Private bridge used by GRD Motors. Authenticates with X-GRD-BRIDGE-SECRET.
// GRD final Submit par application banane ke baad apne draft ke documents yahan ek-ek karke bhejta hai.
//
//   application_id  (required)  CHFPL loan_applications.id (grd-submit-loan ne diya)
//   doc_type        (required)  see DOC_SLOTS in _lib/kycDocs.js (house_photo bhi)
//   party           optional    applicant | co_borrower | guarantor
//   file_name       optional
//   data_url        (required)  data:image/jpeg|image/png|application/pdf;base64,....
//
// Files private Supabase bucket "kyc-documents" me jaati hain, aur CHFPL ke "Documents" popup me dikhti hain.

import crypto from 'node:crypto';
import { getSupabase } from '../_lib/supabase.js';
import { sendError, methodGuard } from '../_lib/auth.js';
import { insertKycDocument, resolveUpload } from '../_lib/kycDocs.js';

const BUCKET = 'kyc-documents';
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;

  const expected = String(process.env.CHFPL_GRD_BRIDGE_SECRET || '');
  const supplied = String(req.headers['x-grd-bridge-secret'] || '');
  if (!expected || !supplied || supplied !== expected) {
    return sendError(res, 401, 'Invalid GRD bridge secret');
  }

  const body = req.body || {};
  const applicationId = parseInt(body.application_id, 10);
  if (!Number.isFinite(applicationId) || applicationId <= 0) {
    return sendError(res, 422, 'application_id is required');
  }

  const check = resolveUpload('dealer', String(body.doc_type || ''), body.party || undefined);
  if (check.error) return sendError(res, 422, check.error);

  const m = /^data:(image\/jpeg|image\/png|application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(body.data_url || ''));
  if (!m) return sendError(res, 422, 'Only JPG, PNG, or PDF files are allowed');
  const mime = m[1];
  const fileBuffer = Buffer.from(m[2], 'base64');
  if (!fileBuffer.length) return sendError(res, 422, 'File is empty');
  if (fileBuffer.length > MAX_FILE_SIZE_BYTES) return sendError(res, 422, 'File too large (max 5 MB)');

  try {
    const supabase = getSupabase();

    const { data: application, error: appErr } = await supabase
      .from('loan_applications')
      .select('id, customer_id, dealer_user_id')
      .eq('id', applicationId)
      .maybeSingle();
    if (appErr) throw appErr;
    if (!application) return sendError(res, 404, 'Loan application not found');

    const safeName = `${crypto.randomBytes(16).toString('hex')}.${EXT[mime]}`;
    const storagePath = `${applicationId}/${safeName}`;

    const { error: uploadErr } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, fileBuffer, { contentType: mime, upsert: false });
    if (uploadErr) throw uploadErr;

    let uploaderName = 'GRD Motors';
    if (application.dealer_user_id) {
      const { data: du } = await supabase
        .from('dealer_users').select('full_name').eq('id', application.dealer_user_id).maybeSingle();
      if (du?.full_name) uploaderName = du.full_name;
    }

    const { data: docRow, error: insertErr } = await insertKycDocument(
      supabase,
      {
        loan_application_id: applicationId,
        customer_id: application.customer_id,
        doc_type: body.doc_type,
        file_path: storagePath,
        file_name: String(body.file_name || safeName).slice(0, 200),
        uploaded_by: application.dealer_user_id || null,
      },
      { party: check.party, uploaded_by_role: 'dealer', uploaded_by_name: uploaderName }
    );
    if (insertErr) {
      await supabase.storage.from(BUCKET).remove([storagePath]).catch(() => {});
      throw insertErr;
    }

    return res.status(200).json({
      success: true,
      kyc_document_id: docRow.id,
      doc_type: body.doc_type,
      party: check.party,
    });
  } catch (e) {
    console.error('[grd-upload-kyc-document]', e?.message || e);
    return sendError(res, 500, 'Could not store GRD document');
  }
}
