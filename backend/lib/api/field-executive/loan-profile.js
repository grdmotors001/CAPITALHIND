// GET /api/field-executive/loan-profile?loan_application_id=ID
// Name-click popup ka data: applicant + co-borrower + guarantor(s) + loan summary + documents.
// Field-executive-only: sirf apne assigned loans. Koi bhi document mandatory nahi hai — missing slots sirf "not uploaded" dikhte hain.
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { readLoanId, loadKycDocuments, feCanAccessLoan, DOC_SLOTS, PARTIES, REQUIRED_DOCS } from '../_lib/kycDocs.js';

const pick = (o, keys) => (o ? Object.fromEntries(keys.map((k) => [k, o[k] ?? null])) : null);
const PERSON = ['full_name', 'phone', 'email', 'dob', 'gender', 'address', 'landmark', 'city', 'state', 'pincode',
  'pan', 'aadhaar_masked', 'occupation', 'monthly_income', 'ownership_status', 'electricity_ca_no'];
const GUARANTOR = ['id', 'full_name', 'relation_with_customer', 'phone', 'address', 'landmark', 'pan', 'aadhaar_masked',
  'ownership_status', 'electricity_ca_no'];
const CO_BORROWER = ['full_name', 'relation_with_customer', 'phone', 'dob', 'gender', 'address', 'city', 'state',
  'pincode', 'pan', 'aadhaar_masked', 'occupation', 'monthly_income'];
const APPROVED_STATES = ['APPROVED', 'DISBURSED', 'ACTIVE', 'CLOSED'];

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireUserAuth(req, res, ['field_executive']);
  if (!session) return;
  const loanId = readLoanId(req);
  if (!loanId) return sendError(res, 422, 'loan_application_id is required');

  try {
    const s = getSupabase();
    const { data: loan, error } = await s.from('loan_applications').select(`
      id, application_no, assigned_fe_id, application_status, lifecycle_status, tvr_status, fi_status, fi_executive_name,
      loan_amount_requested, tenure_months, vehicle_price, down_payment, vehicle_no, chassis_no,
      approved_at, submitted_at,
      customer_profiles(*), dealer_master(dealer_name, dealer_code, city), vehicle_model_master(model_name)
    `).eq('id', loanId).maybeSingle();
    if (error) throw error;
    if (!loan) return sendError(res, 404, 'Loan application not found');
    if (!(await feCanAccessLoan(s, loan, session))) return sendError(res, 404, 'Loan not found or not assigned to you');

    const [gRes, cRes, documents] = await Promise.all([
      s.from('guarantor_details').select('*').eq('loan_application_id', loanId).order('id', { ascending: true }),
      s.from('co_borrower_details').select('*').eq('loan_application_id', loanId).maybeSingle(),
      loadKycDocuments(s, loanId),
    ]);
    if (gRes.error) console.warn('[field-executive/loan-profile] guarantors:', gRes.error.message);
    if (cRes.error) console.warn('[field-executive/loan-profile] co-borrower:', cRes.error.message);

    const approved = APPROVED_STATES.includes(loan.lifecycle_status) || /approved/i.test(loan.application_status || '');

    return res.status(200).json({
      success: true,
      loan: {
        id: loan.id,
        application_no: loan.application_no,
        application_status: loan.application_status,
        lifecycle_status: loan.lifecycle_status,
        fi_status: loan.fi_status,
        tvr_status: loan.tvr_status,
        fi_executive_name: loan.fi_executive_name,
        loan_amount_requested: loan.loan_amount_requested,
        tenure_months: loan.tenure_months,
        vehicle_price: loan.vehicle_price,
        down_payment: loan.down_payment,
        vehicle_no: loan.vehicle_no,
        chassis_no: loan.chassis_no,
        vehicle_model: loan.vehicle_model_master?.model_name ?? null,
        dealer_name: loan.dealer_master?.dealer_name ?? null,
        dealer_code: loan.dealer_master?.dealer_code ?? null,
        approved,
      },
      applicant: pick(loan.customer_profiles, PERSON),
      co_borrower: pick(cRes.data, CO_BORROWER),
      guarantors: (gRes.data || []).map((g) => pick(g, GUARANTOR)),
      documents,
      catalog: { parties: PARTIES, slots: DOC_SLOTS, required: REQUIRED_DOCS },
    });
  } catch (e) {
    console.error('[field-executive/loan-profile]', e.message || e);
    return sendError(res, 500, 'Could not load loan profile');
  }
}
