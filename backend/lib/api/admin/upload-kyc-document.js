// POST /api/admin/upload-kyc-document
import formidable from 'formidable';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { insertKycDocument } from '../_lib/kycDocs.js';
export const config = { api: { bodyParser: false } };
const ALLOWED_DOC_TYPES = ['pan','aadhaar_front','aadhaar_back','photo','address_proof','income_proof','bank_statement','other'];
const ALLOWED_MIME_TYPES = ['image/jpeg','image/png','application/pdf'];
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const BUCKET = 'kyc-documents';
function parseForm(req) { const form = formidable({ maxFileSize: MAX_FILE_SIZE_BYTES, multiples: false }); return new Promise((resolve,reject) => form.parse(req,(err,fields,files) => err ? reject(err) : resolve({fields,files}))); }
export default async function handler(req,res) {
  if (!methodGuard(req,res,'POST')) return;
  const session = requireAdminAuth(req,res); if (!session) return;
  let fields, files;
  try { ({fields,files}=await parseForm(req)); } catch { return sendError(res,422,'File too large or upload failed (max 5 MB)'); }
  const loanApplicationId = parseInt(fields.loan_application_id?.[0] ?? fields.loan_application_id,10);
  const customerId = parseInt(fields.customer_id?.[0] ?? fields.customer_id,10);
  const docType = fields.doc_type?.[0] ?? fields.doc_type;
  const file = Array.isArray(files.file) ? files.file[0] : files.file;
  if (!loanApplicationId || !customerId) return sendError(res,422,'loan_application_id and customer_id are required');
  if (!ALLOWED_DOC_TYPES.includes(docType)) return sendError(res,422,'Invalid doc_type');
  if (!file) return sendError(res,422,'File upload failed or missing');
  if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) return sendError(res,422,'Only JPG, PNG, or PDF files are allowed');
  try {
    const supabase=getSupabase();
    const {data:application,error:appErr}=await supabase.from('loan_applications').select('id,customer_id').eq('id',loanApplicationId).maybeSingle();
    if (appErr) throw appErr;
    if (!application || String(application.customer_id)!==String(customerId)) return sendError(res,404,'Loan application not found');
    const extension=(file.originalFilename||'').split('.').pop()||'bin';
    const safeName=crypto.randomBytes(16).toString('hex')+'.'+extension.toLowerCase();
    const storagePath=loanApplicationId+'/'+safeName;
    const fileBuffer=fs.readFileSync(file.filepath);
    const {error:uploadErr}=await supabase.storage.from(BUCKET).upload(storagePath,fileBuffer,{contentType:file.mimetype,upsert:false});
    if (uploadErr) throw uploadErr;
    const {data:adminUser}=await supabase.from('users').select('full_name').eq('id',session.user_id).maybeSingle();
    const {data:docRow,error:insertErr}=await insertKycDocument(supabase,{loan_application_id:loanApplicationId,customer_id:customerId,doc_type:docType,file_path:storagePath,file_name:file.originalFilename||safeName,uploaded_by:null},{uploaded_by_role:'admin',uploaded_by_name:adminUser?.full_name||null,uploaded_by_user_id:session.user_id});
    if (insertErr) throw insertErr;
    return res.status(200).json({success:true,kyc_document_id:docRow.id,doc_type:docType});
  } catch(e) { console.error('[admin/upload-kyc-document]',e.message||e); return sendError(res,500,'Could not process document upload'); }
}