import { createClient } from '@supabase/supabase-js';
import {
  aadhaarHash, cleanAadhaar, isValidAadhaar, maskAadhaar,
} from '../../lib/aadhaar.js';

const db = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY, // backend only
);

const ROLE_LABEL = { B: 'Borrower', C: 'Co-borrower', G: 'Guarantor' };

const norm = {
  pan: (v) => String(v || '').trim().toUpperCase(),
  mobile: (v) => String(v || '').replace(/\D/g, '').slice(-10),
  text: (v) => String(v || '').toLowerCase().replace(/\s+/g, ' ').trim(),
};
const pid = (n) => `P${String(n).padStart(6, '0')}`;

// TODO: replace with your existing admin/dealer auth check
// (the session check for your users/staff_accounts/dealer_users goes here)
async function requireAuth(req) {
  return true;
}

// ---- response shaping: aadhaar_hash / aadhaar_enc never leaves the server ----
function publicParty(p, kyc, cases) {
  return {
    party_id: p.party_id,
    party_no: pid(p.party_no),
    full_name: p.full_name,
    dob: p.dob,
    pan: p.pan,
    aadhaar_masked: maskAadhaar(p.aadhaar_last4),
    kyc: kyc && {
      kyc_id: kyc.kyc_id, mobile: kyc.mobile, email: kyc.email, address: kyc.address,
      city: kyc.city, state: kyc.state, pincode: kyc.pincode, landmark: kyc.landmark,
      ownership_status: kyc.ownership_status, electricity_ca_no: kyc.electricity_ca_no,
    },
    cases: (cases || []).map((c) => ({
      application_no: c.loan_applications?.application_no,
      status: c.loan_applications?.application_status,
      role: c.role,
      role_label: ROLE_LABEL[c.role],
    })),
  };
}

const PARTY_SELECT = `
  party_id, party_no, full_name, dob, gender, pan, aadhaar_hash, aadhaar_last4,
  party_kyc ( kyc_id, mobile, email, address, city, state, pincode, landmark, ownership_status, electricity_ca_no, is_current ),
  application_parties ( role, loan_applications ( application_no, application_status ) )
`;

function shape(row) {
  const kyc = (row.party_kyc || []).find((k) => k.is_current);
  return { row, out: publicParty(row, kyc, row.application_parties) };
}

// ------------------------------------------------------------------
// POST /api/parties  { pan, aadhaar, mobile, address, name }
// For autofill: finds an old record by PAN/Aadhaar
// ------------------------------------------------------------------
async function lookup(req, res) {
  const { pan: rawPan, aadhaar: rawAad, mobile, address } = req.body || {};
  const pan = norm.pan(rawPan);
  const hasAad = !!cleanAadhaar(rawAad);

  if (hasAad && !isValidAadhaar(rawAad)) {
    return res.status(400).json({ error: 'Aadhaar must be 12 digits' });
  }
  if (!pan && !hasAad) {
    return res.status(400).json({ error: 'Enter PAN or Aadhaar' });
  }

  const h = hasAad ? aadhaarHash(rawAad) : null;

  const [byPan, byAad] = await Promise.all([
    pan ? db.from('parties').select(PARTY_SELECT).eq('pan', pan).maybeSingle() : { data: null },
    h ? db.from('parties').select(PARTY_SELECT).eq('aadhaar_hash', h).maybeSingle() : { data: null },
  ]);
  if (byPan.error || byAad.error) {
    return res.status(500).json({ error: 'Lookup failed' });
  }

  const a = byPan.data;
  const b = byAad.data;

  // Nothing found -> a new Person ID will be created
  if (!a && !b) return res.json({ status: 'none' });

  // PAN and Aadhaar matched different people -> conflict, no auto-join
  if (a && b && a.party_id !== b.party_id) {
    return res.json({
      status: 'conflict',
      reason: 'PAN and Aadhaar matched different Person IDs',
      candidates: [shape(a).out, shape(b).out],
    });
  }

  const found = a || b;
  const { out } = shape(found);

  // One ID matches, but the other differs in the record -> conflict
  const aadMismatch = a && h && a.aadhaar_hash && a.aadhaar_hash !== h;
  const panMismatch = b && pan && b.pan && b.pan !== pan;
  if (aadMismatch || panMismatch) {
    return res.json({
      status: 'conflict',
      reason: aadMismatch
        ? 'PAN matched but Aadhaar is different'
        : 'Aadhaar matched but PAN is different',
      candidates: [out],
    });
  }

  // Both IDs entered and both match -> auto-fill. Only one ID entered -> confirm.
  const bothMatched = pan && hasAad && found.pan === pan && found.aadhaar_hash === h;
  const status = bothMatched ? 'exact' : 'confirm';

  // Whether KYC changed (a new version is created only if something differs)
  let kycChanged = null;
  if (mobile || address) {
    const cur = out.kyc;
    kycChanged = !cur
      || (mobile && norm.mobile(mobile) !== norm.mobile(cur.mobile))
      || (address && norm.text(address) !== norm.text(cur.address));
  }

  return res.json({ status, party: out, kycChanged });
}

// ------------------------------------------------------------------
// GET /api/parties?q=...  -> search dropdown, with all cases
// q: name, PAN, 10-digit mobile, 12-digit Aadhaar, or Person ID (P000103)
// ------------------------------------------------------------------
async function search(req, res) {
  const q = String(req.query.q || '').trim();
  if (q.length < 3) return res.json({ results: [] });

  const digits = q.replace(/\D/g, '');
  const ids = new Set();
  const safe = q.replace(/[,()%*\\]/g, ' ').trim(); // PostgREST or-filter ko todne se bachao

  // name / PAN
  const base = await db
    .from('parties')
    .select('party_id')
    .or(`full_name.ilike.%${safe}%,pan.eq.${norm.pan(safe)}`)
    .limit(15);
  (base.data || []).forEach((r) => ids.add(r.party_id));

  // Person ID: P000103 ya 103
  const m = q.match(/^p?0*(\d+)$/i);
  if (m && q.length <= 8) {
    const r = await db.from('parties').select('party_id').eq('party_no', Number(m[1])).limit(1);
    (r.data || []).forEach((x) => ids.add(x.party_id));
  }

  // Aadhaar (hash se)
  if (digits.length === 12) {
    const r = await db.from('parties').select('party_id').eq('aadhaar_hash', aadhaarHash(digits)).limit(1);
    (r.data || []).forEach((x) => ids.add(x.party_id));
  }

  // Mobile: search old KYC versions too (no is_current filter)
  if (digits.length >= 10) {
    const r = await db.from('party_kyc').select('party_id').eq('mobile', digits.slice(-10)).limit(15);
    (r.data || []).forEach((x) => ids.add(x.party_id));
  }

  if (!ids.size) return res.json({ results: [] });

  const { data, error } = await db
    .from('parties')
    .select(PARTY_SELECT)
    .in('party_id', [...ids])
    .limit(10);
  if (error) return res.status(500).json({ error: 'Search failed' });

  return res.json({ results: (data || []).map((p) => shape(p).out) });
}

export default async function handler(req, res) {
  try {
    if (!(await requireAuth(req))) return res.status(401).json({ error: 'Unauthorized' });
    if (req.method === 'POST') return await lookup(req, res);
    if (req.method === 'GET') return await search(req, res);
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    // never log the request body (Aadhaar)
    console.error('parties api error:', e.message);
    return res.status(500).json({ error: 'Server error' });
  }
}
