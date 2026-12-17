// GET /api/admin/list-approved-loans
// Returns approved applications that are ready to be converted into loan accounts.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireAdminAuth(req, res);
  if (!session) return;

  try {
    const supabase = getSupabase();
    const columns = `
        id, application_no, loan_account_no, application_status,
        loan_amount_requested, tenure_months, vehicle_price, down_payment,
        submitted_at, created_at, physical_register_serial_no, approval_valid_until, approved_at, tvr_status,
        interest_rate, sanction_date, do_no, vehicle_no, chassis_no, engine_no, vehicle_condition, hypothecation, hypothecation_master(hp_name), loan_type_master(loan_type_name),
        customer_profiles ( full_name, phone, email, address, city, state, pincode, pan, occupation, monthly_income ),
        vehicle_model_master ( model_name ),
        dealer_master ( dealer_name, state )
      `;
    const approved = () => supabase.from('loan_applications').select(columns).eq('application_status', 'approved');
    let { data, error } = await approved().order('created_at', { ascending: false }).limit(200);

    // The list has only the latest 200; if the opened case is older, add it separately.
    const id = Number(req.query?.id);
    if (!error && Number.isInteger(id) && id > 0 && !(data || []).some((r) => r.id === id)) {
      const one = await approved().eq('id', id);
      error = one.error;
      data = [...(one.data || []), ...(data || [])];
    }

    if (error) {
      console.error('[admin/list-approved-loans]', error.message);
      return sendError(res, 500, 'Could not load approved loans.');
    }

    const applications = (data || []).map((row) => ({
      id: row.id,
      application_no: row.application_no,
      loan_account_no: row.loan_account_no,
      application_status: row.application_status,
      loan_amount_requested: row.loan_amount_requested,
      tenure_months: row.tenure_months,
      vehicle_price: row.vehicle_price,
      down_payment: row.down_payment,
      submitted_at: row.submitted_at,
      created_at: row.created_at,
      physical_register_serial_no: row.physical_register_serial_no,
      approval_valid_until: row.approval_valid_until,
      approved_at: row.approved_at, tvr_status: row.tvr_status,
      loan_type: row.loan_type_master?.loan_type_name || null, hypothecation: row.hypothecation || row.hypothecation_master?.hp_name || null,
      vehicle_condition: row.vehicle_condition || null, dealer_state: row.dealer_master?.state || null,
      interest_rate: row.interest_rate ?? null, sanction_date: row.sanction_date || null, do_no: row.do_no || null,
      customer: row.customer_profiles || null,
      vehicle_model: row.vehicle_model_master?.model_name || null,
      vehicle_no: row.vehicle_no || null, chassis_no: row.chassis_no || null, engine_no: row.engine_no || null,
      dealer_name: row.dealer_master?.dealer_name || null,
    }));

    return res.status(200).json({ success: true, applications });
  } catch (err) {
    console.error('[admin/list-approved-loans] unhandled', err);
    return sendError(res, 500, 'Could not load approved loans.');
  }
}
