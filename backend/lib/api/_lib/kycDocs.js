// Shared by the DO / Field Executive / Admin / Dealer "documents" endpoints.
// Documents live in the PRIVATE Supabase bucket "kyc-documents"; we hand out
// short-lived signed links (10 min) only.

const BUCKET = 'kyc-documents';
const SIGNED_URL_SECONDS = 600;

// ---------------------------------------------------------------------------
// Document catalog. Sab kuch OPTIONAL hai — REQUIRED_DOCS khali hai, isliye
// koi bhi document na hone par loan ya status ruka nahi rehta.
// Baad me mandatory karna ho to sirf yahan 'party:doc_type' add karo.
// ---------------------------------------------------------------------------
export const PARTIES = {
  applicant: 'Applicant',
  co_borrower: 'Co-borrower',
  guarantor: 'Guarantor',
  fe: 'Field investigation',
  vehicle: 'After approval / invoice',
};

export const DOC_SLOTS = {
  applicant: [
    ['photo', 'Photo'], ['aadhaar_front', 'Aadhaar front'], ['aadhaar_back', 'Aadhaar back'], ['pan', 'PAN'],
    ['voter_front', 'Voter ID front'], ['voter_back', 'Voter ID back'], ['electricity_bill', 'Electricity bill'],
    ['address_proof', 'Address proof'], ['income_proof', 'Income proof'], ['bank_statement', 'Bank statement'],
    ['house_photo', 'House photo'],
  ],
  co_borrower: [
    ['photo', 'Photo'], ['aadhaar_front', 'Aadhaar front'], ['aadhaar_back', 'Aadhaar back'], ['pan', 'PAN'],
    ['house_photo', 'House photo'],
  ],
  guarantor: [
    ['photo', 'Photo'], ['aadhaar_front', 'Aadhaar front'], ['aadhaar_back', 'Aadhaar back'],
    ['voter_front', 'Voter ID front'], ['voter_back', 'Voter ID back'], ['electricity_bill', 'Electricity bill'], ['pan', 'PAN'],
    ['house_photo', 'House photo'],
  ],
  fe: [['fir_form', 'Field Investigation Report'], ['fe_supporting', 'Other FE papers']],
  vehicle: [
    ['invoice', 'Invoice'], ['insurance', 'Insurance'], ['hsrp', 'HSRP'], ['disclaimer', 'Disclaimer'], ['rc_photo', 'RC photo'],
  ],
};

export const REQUIRED_DOCS = []; // abhi kuch mandatory nahi

const KYC_PARTIES = ['applicant', 'co_borrower', 'guarantor'];
// Kaun kis party ke documents upload kar sakta hai.
export const UPLOAD_RIGHTS = {
  dealer: [...KYC_PARTIES, 'vehicle'],            // customer papers + invoice/insurance/HSRP/disclaimer/RC
  field_executive: [...KYC_PARTIES, 'fe', 'vehicle'], // FE report + customer papers (+ repo photo)
  admin: [...KYC_PARTIES, 'fe', 'vehicle'],
};

const LABELS = Object.fromEntries(
  Object.values(DOC_SLOTS).flat().map(([t, l]) => [t, l]).concat([['repo_photo', 'Repo photo'], ['other', 'Other']])
);
export const ALL_DOC_TYPES = Object.keys(LABELS);

export function defaultParty(docType) {
  if (['fe_supporting', 'fir_form'].includes(docType)) return 'fe';
  if (['repo_photo', 'invoice', 'insurance', 'hsrp', 'disclaimer', 'rc_photo'].includes(docType)) return 'vehicle';
  return 'applicant';
}

// Upload se pehle doc_type + party check. Returns { party } ya { error }.
export function resolveUpload(role, docType, partyIn) {
  if (!ALL_DOC_TYPES.includes(docType)) return { error: 'Invalid doc_type' };
  const party = partyIn || defaultParty(docType);
  if (!PARTIES[party]) return { error: 'Invalid party' };
  if (!(UPLOAD_RIGHTS[role] || []).includes(party)) return { error: 'You cannot upload this kind of document' };
  return { party };
}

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

// Insert a kyc_documents row with "uploaded by" details. If migration 0037/0038
// has not been run yet, fall back to the old columns so old uploads keep working.
export async function insertKycDocument(supabase, base, trace) {
  const full = { ...base, ...trace };
  let res = await supabase.from('kyc_documents').insert(full).select('id').single();
  if (res.error && /uploaded_by_(role|name|user_id)|remarks|party|column/i.test(res.error.message || '')) {
    res = await supabase.from('kyc_documents').insert(base).select('id').single();
  }
  return res;
}

const COLS_WIDE = 'id, doc_type, party, file_name, file_path, created_at, uploaded_by, uploaded_by_role, uploaded_by_name, remarks';
const COLS_MID = 'id, doc_type, file_name, file_path, created_at, uploaded_by, uploaded_by_role, uploaded_by_name, remarks';
const COLS_NARROW = 'id, doc_type, file_name, file_path, created_at, uploaded_by';

export async function loadKycDocuments(supabase, loanApplicationId) {
  let rows = null;
  let lastErr = null;
  for (const cols of [COLS_WIDE, COLS_MID, COLS_NARROW]) {
    const r = await supabase.from('kyc_documents').select(cols)
      .eq('loan_application_id', loanApplicationId).order('created_at', { ascending: true });
    if (!r.error) { rows = r.data || []; break; }
    lastErr = r.error;
  }
  if (rows === null) throw lastErr;

  // Ek hi call me saare signed links.
  const urlByPath = {};
  if (rows.length) {
    const { data: signed } = await supabase.storage.from(BUCKET)
      .createSignedUrls(rows.map((d) => d.file_path), SIGNED_URL_SECONDS);
    (signed || []).forEach((s) => { if (s?.path) urlByPath[s.path] = s.signedUrl || null; });
  }

  return rows.map((d) => {
    const ext = String(d.file_name || d.file_path || '').split('.').pop().toLowerCase();
    return {
      id: d.id,
      doc_type: d.doc_type,
      doc_label: LABELS[d.doc_type] || d.doc_type,
      party: d.party || defaultParty(d.doc_type),
      file_name: d.file_name,
      uploaded_at: d.created_at,
      uploaded_by_role: d.uploaded_by_role || (d.uploaded_by ? 'dealer' : null),
      uploaded_by_name: d.uploaded_by_name || null,
      remarks: d.remarks || null,
      is_pdf: ext === 'pdf',
      url: urlByPath[d.file_path] || null,
    };
  });
}

// Replace flow: naya file upload ho jaane ke baad purani row hata do. Sirf same loan ke
// aur same party + doc_type wale customer papers hi replace hote hain (invoice/RC etc. nahi).
// File storage bucket me safe rehti hai (sirf listing se hatati hai), taaki zaroorat par wapas mil sake.
export async function removeReplacedDocument(supabase, { oldId, loanId, party, docType }) {
  const id = parseInt(oldId, 10);
  if (!Number.isFinite(id) || id <= 0 || !['applicant', 'co_borrower', 'guarantor'].includes(party)) return false;
  const { data: old } = await supabase.from('kyc_documents').select('*').eq('id', id).eq('loan_application_id', loanId).maybeSingle();
  if (!old) return false;
  if (old.doc_type !== docType || (old.party || defaultParty(old.doc_type)) !== party) return false;
  const { error } = await supabase.from('kyc_documents').delete().eq('id', id).eq('loan_application_id', loanId);
  return !error;
}

export { BUCKET };
