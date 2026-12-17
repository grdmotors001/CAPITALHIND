// POST /api/admin/person-search { q } : finds a person and all their cases (B/C/G) by name / mobile / PAN / Aadhaar.
// Reads from the three existing tables. POST so that Aadhaar does not end up in URLs or logs.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { decryptAadhaar } from '../_lib/aadhaarCrypto.js';
import { groupPersons, isPan, mobile10 } from '../_lib/personGroup.js';

const BASE = 'id,full_name,father_name,phone,pan,address,aadhaar_masked,aadhaar_enc';
const TABLES = [
  { table: 'customer_profiles', role: 'B', cols: `${BASE},email,dob,gender,city,state,pincode` },
  { table: 'co_borrower_details', role: 'C', cols: `${BASE},loan_application_id,email,dob,gender,city,state,pincode` },
  { table: 'guarantor_details', role: 'G', cols: `${BASE},loan_application_id` },
];

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  if (!requireAdminAuth(req, res)) return;
  try {
    const q = String(req.body?.q || '').replace(/[,()%*_\\"]/g, ' ').trim();
    if (q.length < 3) return res.status(200).json({ success: true, persons: [] });
    const s = getSupabase();
    const compact = q.replace(/[\s-]/g, '');
    const aadhaar = /^\d{12}$/.test(compact) ? compact : null;

    const fetchRows = async (apply) => (await Promise.all(TABLES.map(async (t) => {
      const { data, error } = await apply(s.from(t.table).select(t.cols)).order('id', { ascending: false }).limit(60);
      if (error) throw error;
      return data.map((r) => ({ ...r, role: t.role }));
    }))).flat();

    let hits = await fetchRows((query) => {
      if (aadhaar) return query.eq('aadhaar_masked', `XXXX-XXXX-${aadhaar.slice(-4)}`);
      if (/^\d+$/.test(compact)) return query.ilike('phone', `%${compact}%`);
      if (isPan(compact)) return query.ilike('pan', compact);
      return query.ilike('full_name', `%${q}%`);
    });
    // Full Aadhaar: decrypt the last-4 records to confirm the match.
    if (aadhaar) hits = hits.filter((r) => decryptAadhaar(r.aadhaar_enc) === aadhaar);
    if (!hits.length) return res.status(200).json({ success: true, persons: [] });

    // Other records of the same person (by PAN or mobile), even if the name spelling differs.
    const pans = [...new Set(hits.map((r) => String(r.pan || '').toUpperCase()).filter(isPan))].slice(0, 40);
    const phones = [...new Set(hits.map((r) => mobile10(r.phone)).filter(Boolean))].slice(0, 40);
    const or = [pans.length && `pan.in.(${pans.join(',')})`, phones.length && `phone.in.(${phones.join(',')})`].filter(Boolean).join(',');
    const related = or ? await fetchRows((query) => query.or(or)) : [];
    const rows = [...new Map([...hits, ...related].map((r) => [`${r.role}${r.id}`, r])).values()];
    const hitKeys = new Set(hits.map((r) => `${r.role}${r.id}`));
    const groups = groupPersons(rows).filter((g) => g.some((r) => hitKeys.has(`${r.role}${r.id}`))).slice(0, 10);

    const members = groups.flat();
    const custIds = members.filter((r) => r.role === 'B').map((r) => r.id);
    const loanIds = members.filter((r) => r.role !== 'B').map((r) => r.loan_application_id).filter(Boolean);
    const cols = 'id,customer_id,application_no,loan_account_no,case_status,application_status';
    const loans = [];
    for (const [column, ids] of [['customer_id', custIds], ['id', loanIds]]) {
      if (!ids.length) continue;
      const { data, error } = await s.from('loan_applications').select(cols).in(column, ids).limit(300);
      if (error) throw error;
      loans.push(...data);
    }

    const persons = groups.map((g) => {
      const cases = new Map();
      for (const r of g) {
        for (const l of loans.filter((x) => (r.role === 'B' ? x.customer_id === r.id : x.id === r.loan_application_id))) {
          cases.set(`${l.id}${r.role}`, { loan_id: l.id, role: r.role, application_no: l.application_no, loan_account_no: l.loan_account_no,
            status: l.case_status || l.application_status });
        }
      }
      // Newest record for autofill; empty fields filled from older records.
      const latest = [...g].sort((a, b) => Number(a.role === 'G') - Number(b.role === 'G') || b.id - a.id);
      const pick = (k) => latest.map((r) => r[k]).find(Boolean) || '';
      const kyc = Object.fromEntries(['full_name', 'father_name', 'phone', 'pan', 'email', 'dob', 'gender', 'address', 'city', 'state', 'pincode'].map((k) => [k, pick(k)]));
      return { kyc, aadhaar_masked: pick('aadhaar_masked'), records: g.map((r) => ({ role: r.role, id: r.id })), cases: [...cases.values()] };
    });
    return res.status(200).json({ success: true, persons });
  } catch (e) {
    console.error('[admin/person-search]', e.message || e);
    return sendError(res, 500, 'Person search failed.');
  }
}
