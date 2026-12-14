// GET /api/staff/list-tvr
// TVR queue: FI ho chuki applications jinka TVR abhi positive nahi hua (+ purane hold/failed cases).
// Koi bhi Staff dekh sakta hai — assignment nahi hoti. Staff-only (JWT).
import { getSupabase } from '../_lib/supabase.js';
import { requireStaffAuth, sendError, methodGuard } from '../_lib/auth.js';

const SELECT = `
  id, application_no, application_status, tvr_status, tvr_remarks, tvr_done_by_name, tvr_done_at,
  loan_amount_requested, tenure_months,
  customer_profiles ( full_name, phone, address, city ),
  vehicle_model_master ( model_name ),
  dealer_master ( dealer_name ),
  fi_reports ( visit_date, residence_type, mobile_no, monthly_income, remarks, recommendation )
`;

function shape(row) {
  const fi = Array.isArray(row.fi_reports) ? row.fi_reports[0] : row.fi_reports;
  return {
    id: row.id,
    application_no: row.application_no,
    application_status: row.application_status,
    tvr_status: row.tvr_status,
    tvr_remarks: row.tvr_remarks,
    tvr_done_by_name: row.tvr_done_by_name,
    tvr_done_at: row.tvr_done_at,
    loan_amount_requested: row.loan_amount_requested,
    tenure_months: row.tenure_months,
    customer_name: row.customer_profiles?.full_name ?? null,
    customer_phone: row.customer_profiles?.phone ?? null,
    customer_address: [row.customer_profiles?.address, row.customer_profiles?.city].filter(Boolean).join(', ') || null,
    dealer_name: row.dealer_master?.dealer_name ?? null,
    vehicle_model: row.vehicle_model_master?.model_name ?? null,
    fi: fi ? {
      visit_date: fi.visit_date, residence_type: fi.residence_type, mobile_no: fi.mobile_no,
      monthly_income: fi.monthly_income, remarks: fi.remarks, recommendation: fi.recommendation,
    } : null,
  };
}

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  if (!requireStaffAuth(req, res)) return;
  try {
    const s = getSupabase();
    const [pending, recent] = await Promise.all([
      s.from('loan_applications').select(SELECT)
        .is('loan_account_no', null)
        .or('and(application_status.eq.fi_done,or(tvr_status.is.null,tvr_status.neq.verified)),and(application_status.eq.approved,tvr_status.in.(hold,failed))')
        .order('created_at', { ascending: false }).limit(200),
      s.from('loan_applications').select(SELECT)
        .not('tvr_done_at', 'is', null)
        .order('tvr_done_at', { ascending: false }).limit(30),
    ]);
    if (pending.error) throw pending.error;
    if (recent.error) throw recent.error;
    return res.status(200).json({ success: true, applications: (pending.data || []).map(shape), recent: (recent.data || []).map(shape) });
  } catch (e) {
    console.error('[staff/list-tvr]', e.message || e);
    return sendError(res, 500, 'Could not load TVR cases.');
  }
}
