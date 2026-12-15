// POST /api/admin/convert-loan-request
// Turns a Salary King loan request into a real CHFPL loan application (status 'submitted').
// From there the normal flow continues: KYC documents -> TVR -> approval -> Create Loan (rate/EMI) -> collection.
//
// Body: { request_id, tenure_months, dob, pan, aadhaar, address, pincode,
//         city?, state?, gender?, full_name?, phone?, loan_amount? }
// Name / phone / amount default to what the customer typed on the Salary King form.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { aadhaarColumns } from '../_lib/aadhaarCrypto.js';

const DEALER_CODE = 'SALARYKING';
const MODEL_NAME = 'SALARY_LOAN';
const text = (v, max = 200) => String(v ?? '').trim().slice(0, max) || null;

function validDob(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return false;
  const now = new Date();
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) age -= 1;
  return age >= 18 && age <= 100;
}

// loan_applications needs a dealer and a vehicle model. Salary King loans have neither,
// so they use one explicit placeholder row each (same idea as MODEL_PENDING_GRD for GRD).
async function ensureDealer(s) {
  const find = () => s.from('dealer_master').select('id').eq('dealer_code', DEALER_CODE).maybeSingle();
  const first = await find();
  if (first.error) throw first.error;
  if (first.data) return first.data;
  const ins = await s.from('dealer_master').insert({ dealer_name: 'Salary King', dealer_code: DEALER_CODE, is_active: true }).select('id').single();
  if (ins.error) {
    const again = await find(); // created by a parallel request
    if (again.data) return again.data;
    throw ins.error;
  }
  return ins.data;
}

async function ensureModel(s) {
  const find = () => s.from('vehicle_model_master').select('id').eq('model_name', MODEL_NAME).maybeSingle();
  const first = await find();
  if (first.error) throw first.error;
  if (first.data) return first.data;
  // is_active=false keeps this placeholder out of the dealers' vehicle pickers.
  const ins = await s.from('vehicle_model_master').insert({ model_name: MODEL_NAME, vehicle_type: '2W', ex_showroom_price: 0, is_active: false }).select('id').single();
  if (ins.error) {
    const again = await find();
    if (again.data) return again.data;
    throw ins.error;
  }
  return ins.data;
}

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireAdminAuth(req, res);
  if (!session) return;

  const b = req.body || {};
  const requestId = Number(b.request_id);
  if (!Number.isInteger(requestId) || requestId <= 0) return sendError(res, 422, 'request_id is required.');

  const s = getSupabase();
  let profileId = null;
  let applicationId = null;

  try {
    const { data: reqRow, error: re } = await s.from('customer_loan_requests').select('*').eq('id', requestId).maybeSingle();
    if (re) throw re;
    if (!reqRow) return sendError(res, 404, 'Request not found.');
    if (reqRow.source !== 'salaryking') return sendError(res, 422, 'Only Salary King requests can be converted here.');
    if (reqRow.loan_application_id || reqRow.status === 'converted') return sendError(res, 409, 'Ye request pehle hi loan mein convert ho chuki hai.');
    if (reqRow.status === 'rejected') return sendError(res, 409, 'Rejected request convert nahi ho sakti. Pehle status badlein.');

    const fullName = text(b.full_name, 120) || reqRow.full_name;
    const phone = String(b.phone || reqRow.phone || '').replace(/\D/g, '').slice(-10);
    const loanAmount = Number(b.loan_amount ?? reqRow.loan_amount);
    const tenure = Number(b.tenure_months ?? reqRow.tenure_months);
    const dob = String(b.dob || '').trim();
    const pan = String(b.pan || '').trim().toUpperCase();
    const aadhaar = String(b.aadhaar || '').replace(/\D/g, '');
    const address = text(b.address, 300);
    const pincode = String(b.pincode || '').trim();

    if (!fullName || fullName.length < 2) return sendError(res, 422, 'Customer name is required.');
    if (!/^[6-9]\d{9}$/.test(phone)) return sendError(res, 422, 'Valid 10-digit mobile number is required.');
    if (!Number.isFinite(loanAmount) || loanAmount <= 0) return sendError(res, 422, 'Valid loan amount is required.');
    if (!Number.isInteger(tenure) || tenure < 1 || tenure > 120) return sendError(res, 422, 'Tenure 1 se 120 mahine ke beech daalein.');
    if (!validDob(dob)) return sendError(res, 422, 'Valid date of birth (age 18+) is required.');
    if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) return sendError(res, 422, 'Valid PAN is required (e.g. ABCDE1234F).');
    if (!/^\d{12}$/.test(aadhaar)) return sendError(res, 422, '12-digit Aadhaar is required.');
    if (!address || address.length < 5) return sendError(res, 422, 'Address is required.');
    if (!/^\d{6}$/.test(pincode)) return sendError(res, 422, 'Valid 6-digit pincode is required.');

    const dealer = await ensureDealer(s);
    const model = await ensureModel(s);

    const { data: profile, error: pe } = await s.from('customer_profiles').insert({
      full_name: fullName, phone, email: reqRow.email || null, dob,
      gender: text(b.gender, 20), address,
      city: text(b.city, 80) || reqRow.city || null, state: text(b.state, 80),
      pincode, pan, ...aadhaarColumns(aadhaar),
      occupation: reqRow.employment_type || null,
      monthly_income: reqRow.monthly_income || null,
      created_by_dealer_id: dealer.id,
    }).select('id').single();
    if (pe) throw pe;
    profileId = profile.id;

    const { data: applicationNo, error: ne } = await s.rpc('next_chf_application_no');
    if (ne) throw ne;

    const { data: app, error: ae } = await s.from('loan_applications').insert({
      application_no: applicationNo,
      dealer_id: dealer.id,
      dealer_user_id: null,
      customer_id: profileId,
      vehicle_model_id: model.id,
      vehicle_price: loanAmount,
      down_payment: 0,
      loan_amount_requested: loanAmount,
      tenure_months: tenure,
      application_status: 'submitted',
      submitted_at: new Date().toISOString(),
      source: 'salaryking',
      loan_product: 'salary_loan',
    }).select('id, application_no').single();
    if (ae) throw ae;
    applicationId = app.id;

    const { error: he } = await s.from('application_status_history').insert({
      loan_application_id: app.id, from_status: 'draft', to_status: 'submitted',
      changed_by: session.user_id, changed_by_type: 'admin',
      remarks: `Converted from Salary King loan request #${requestId}`,
    });
    if (he) throw he;

    // Claim the request. The `is null` guard stops two admins converting the same request twice.
    const { data: claimed, error: ce } = await s.from('customer_loan_requests')
      .update({ status: 'converted', loan_application_id: app.id, handled_by: session.user_id, handled_at: new Date().toISOString() })
      .eq('id', requestId).is('loan_application_id', null).select('id');
    if (ce) throw ce;
    if (!claimed?.length) {
      await cleanup(s, applicationId, profileId);
      return sendError(res, 409, 'Ye request abhi kisi aur ne convert kar di.');
    }

    return res.status(200).json({
      success: true, application_id: app.id, application_no: app.application_no,
      message: `Loan application ${app.application_no} ban gayi. Ab KYC documents, approval aur Create Loan wale flow se aage badhein.`,
    });
  } catch (e) {
    console.error('[admin/convert-loan-request]', e?.code, e?.message || e);
    await cleanup(s, applicationId, profileId);
    return sendError(res, 500, 'Could not convert this request. Please try again.');
  }
}

// Best-effort undo so a half-finished conversion does not leave an orphan application / profile.
async function cleanup(s, applicationId, profileId) {
  try {
    if (applicationId) {
      await s.from('application_status_history').delete().eq('loan_application_id', applicationId);
      await s.from('loan_applications').delete().eq('id', applicationId);
    }
    if (profileId) await s.from('customer_profiles').delete().eq('id', profileId);
  } catch (e) {
    console.error('[admin/convert-loan-request] cleanup failed', e?.message || e);
  }
}
