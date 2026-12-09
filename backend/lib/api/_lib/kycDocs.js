// Shared by the DO / Field Executive / Admin / Dealer "documents" endpoints.
// Documents live in the PRIVATE Supabase bucket "kyc-documents"; we hand out
// short-lived signed links (10 min) only.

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

// Same access rule as the Repo screen: assigned FE, or legacy loan whose
// fi_executive_name matches exactly one active FE.
export async function feCanAccessLoan(supabase, loan, session) {
  if (!loan) return false;
  if (loan.assigned_fe_id === session.user_id) return true;
  if (loan.assigned_fe_id) return false;
  const { data: me } = await supabase
    .from('users').select('id, full_name, role, is_active').eq('id', session.user_id).maybeSingle();
  if (!me || me.role !== 'field_executive' || !me.is_active || !me.full_name) return false;
  const { data: matches } = await supabase
    .from('users').select('id').eq('role', 'field_executive').eq('is_active', true).ilike('full_name', me.full_name);
  if ((matches || []).length !== 1 || matches[0].id !== session.user_id) return false;
  return String(loan.fi_executive_name || '').trim().toLowerCase() === String(me.full_name).trim().toLowerCase();
}

// Insert a kyc_documents row with "uploaded by" details. If migration 0037 has
// not been run yet, fall back to the old columns so uploads keep working.
export async function insertKycDocument(supabase, base, trace) {
  const full = { ...base, ...trace };
  let res = await supabase.from('kyc_documents').insert(full).select('id').single();
  if (res.error && /uploaded_by_(role|name|user_id)|remarks|column/i.test(res.error.message || '')) {
    res = await supabase.from('kyc_documents').insert(base).select('id').single();
  }
  return res;
}

export async function loadKycDocuments(supabase, loanApplicationId) {
  let rows;
  const wide = await supabase
    .from('kyc_documents')
    .select('id, doc_type, file_name, file_path, created_at, uploaded_by, uploaded_by_role, uploaded_by_name, remarks')
    .eq('loan_application_id', loanApplicationId)
    .order('created_at', { ascending: true });
  if (wide.error) {
    const narrow = await supabase
      .from('kyc_documents')
      .select('id, doc_type, file_name, file_path, created_at, uploaded_by')
      .eq('loan_application_id', loanApplicationId)
      .order('created_at', { ascending: true });
    if (narrow.error) throw narrow.error;
    rows = narrow.data || [];
  } else {
    rows = wide.data || [];
  }

  const docs = [];
  for (const d of rows) {
    const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(d.file_path, SIGNED_URL_SECONDS);
    const ext = String(d.file_name || d.file_path || '').split('.').pop().toLowerCase();
    docs.push({
      id: d.id,
      doc_type: d.doc_type,
      file_name: d.file_name,
      uploaded_at: d.created_at,
      uploaded_by_role: d.uploaded_by_role || (d.uploaded_by ? 'dealer' : null),
      uploaded_by_name: d.uploaded_by_name || null,
      remarks: d.remarks || null,
      is_pdf: ext === 'pdf',
      url: signed?.signedUrl || null,
    });
  }
  return docs;
}

export { BUCKET };
