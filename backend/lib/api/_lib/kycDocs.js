// Shared by the DO / Field Executive / Admin "documents" endpoints.
// Documents uploaded by dealers live in the PRIVATE Supabase bucket
// "kyc-documents"; we hand out short-lived signed links (10 min) only.

const BUCKET = 'kyc-documents';
const SIGNED_URL_SECONDS = 600;

export function readLoanId(req) {
  let raw = req.query?.loan_application_id;
  if (!raw) {
    try { raw = new URL(req.url, 'http://local').searchParams.get('loan_application_id'); } catch { /* ignore */ }
  }
  const id = parseInt(Array.isArray(raw) ? raw[0] : raw, 10);
  return Number.isFinite(id) && id > 0 ? id : null;
}

export async function loadKycDocuments(supabase, loanApplicationId) {
  const { data, error } = await supabase
    .from('kyc_documents')
    .select('id, doc_type, file_name, file_path, created_at')
    .eq('loan_application_id', loanApplicationId)
    .order('created_at', { ascending: true });
  if (error) throw error;

  const docs = [];
  for (const d of data || []) {
    const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(d.file_path, SIGNED_URL_SECONDS);
    const ext = String(d.file_name || d.file_path || '').split('.').pop().toLowerCase();
    docs.push({
      id: d.id,
      doc_type: d.doc_type,
      file_name: d.file_name,
      uploaded_at: d.created_at,
      is_pdf: ext === 'pdf',
      url: signed?.signedUrl || null,
    });
  }
  return docs;
}
