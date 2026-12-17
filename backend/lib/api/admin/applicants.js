// GET /api/admin/applicants — applicant register with full application/customer data.
// POST /api/admin/applicants — admin edit of applicant + application details.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { resolveGrdDealer } from '../_lib/grd.js';

const clean = (v) => (v === undefined || v === null ? '' : String(v).trim());
const nullable = (v) => clean(v) || null;
const numOrNull = (v) => clean(v) === '' ? null : Number(v);
const dateOrNull = (v) => clean(v) || null;

const APP_FIELDS = [
  'application_no','application_status','vehicle_price','down_payment','loan_amount_requested','tenure_months',
  'loan_account_no','vehicle_no','chassis_no','ledger_no','file_no','file_record_no','cheques_qty',
  'hypothecation','do_no','case_received_date','fi_send_date','fi_received_date','fi_status','fi_executive_name',
  'sanction_date','approved_by','file_received_date','file_check_date','interest_rate','interest_amount',
  'principal_amount','emi_no','emi_amount','vehicle_registration_date','approval_valid_until','cibil_score',
  'disbursement_date','disbursed_amount','case_status','vehicle_condition'
];


const CO_FIELDS = ['full_name','father_name','relation_with_customer','phone','email','dob','gender','address','city','state','pincode','pan','aadhaar_masked','occupation','monthly_income','ownership_status','landmark','electricity_ca_no'];
const G_FIELDS = ['full_name','father_name','relation_with_customer','phone','address','pan','aadhaar_masked','ownership_status','landmark','electricity_ca_no'];

function partyPayload(src, fields) {
  const out = {};
  for (const k of fields) {
    if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
    if (k === 'monthly_income') out[k] = numOrNull(src[k]);
    else if (k === 'dob') out[k] = dateOrNull(src[k]);
    else out[k] = nullable(src[k]);
  }
  return out;
}

// Vehicle model: accept a local id, else resolve/create by name (GRD models are not always in vehicle_model_master yet).
async function resolveVehicleModel(s, { id, name, price }) {
  const modelName = clean(name);
  if (modelName) {
    const { data: byName } = await s.from('vehicle_model_master').select('id').eq('model_name', modelName).maybeSingle();
    if (byName) return byName.id;
  }
  if (id && !modelName) {
    const { data } = await s.from('vehicle_model_master').select('id').eq('id', Number(id)).maybeSingle();
    if (data) return data.id;
  }
  if (!modelName) return null;
  const { data: created, error } = await s.from('vehicle_model_master')
    .insert({ model_name: modelName, vehicle_type: '3W', ex_showroom_price: Number(price) || 0 }).select('id').maybeSingle();
  if (error) throw error;
  return created?.id ?? null;
}

function shape(row, guarantors = [], coBorrower = null) {
  return {
    ...row,
    customer: row.customer_profiles || null,
    dealer: row.dealer_master || null,
    vehicle_model: row.vehicle_model_master || null,
    guarantors,
    co_borrower: coBorrower,
  };
}

export default async function handler(req, res) {
  const session = requireAdminAuth(req, res);
  if (!session) return;
  const s = getSupabase();
  try {
    if (req.method === 'GET') {
      const oneId = Number(req.query?.id);
      let listQuery = s.from('loan_applications');
      const { data, error } = await listQuery.select(`
        id, application_no, application_status, lifecycle_status, tvr_status, loan_account_no, dealer_id, dealer_user_id, customer_id, vehicle_model_id,
        vehicle_price, down_payment, loan_amount_requested, tenure_months, submitted_at, created_at,
        assigned_fe_id, assigned_at, cibil_score, cibil_checked_at, approval_valid_until, approved_at,
        vehicle_no, chassis_no, ledger_no, file_no, file_record_no, cheques_qty, case_status, suit_filed_at, vehicle_seized_at,
        disbursement_date, disbursed_amount, vehicle_condition, receipt_entry_manual, hypothecation, do_no, case_received_date, fi_send_date,
        fi_received_date, fi_status, fi_executive_name, sanction_date, approved_by, file_received_date, file_check_date,
        interest_rate, interest_amount, principal_amount, emi_no, emi_amount, vehicle_registration_date,
        customer_profiles(*), dealer_master(dealer_name,dealer_code,city,state,contact_phone,contact_email),
        lifecycle_status, tvr_status, loan_tvrs(status), vehicle_model_master(id,model_name,vehicle_type,ex_showroom_price,battery_capacity,oem_id)
      `).match(Number.isInteger(oneId) && oneId > 0 ? { id: oneId } : {}).order('created_at', { ascending: false }).limit(500);
      if (error) { console.error('[admin/applicants GET]', error.message); return sendError(res, 500, 'Could not load applicants.'); }
      const rows = (data || []).map((row) => ({ ...row, tvr_status: row.loan_tvrs?.status === 'verified' ? 'verified' : row.tvr_status }));
      const ids = rows.map(r => r.id);
      const [gRes, cbRes] = await Promise.all([
        ids.length ? s.from('guarantor_details').select('*').in('loan_application_id', ids) : Promise.resolve({data:[],error:null}),
        ids.length ? s.from('co_borrower_details').select('*').in('loan_application_id', ids) : Promise.resolve({data:[],error:null}),
      ]);
      if (gRes.error) console.warn('[admin/applicants] guarantors:', gRes.error.message);
      if (cbRes.error) console.warn('[admin/applicants] co-borrower:', cbRes.error.message);
      const gMap = {};
      (gRes.data || []).forEach(g => (gMap[g.loan_application_id] ||= []).push(g));
      const cbMap = Object.fromEntries((cbRes.data || []).map(c => [c.loan_application_id, c]));
      return res.status(200).json({ success: true, applicants: rows.map(r => shape(r, gMap[r.id] || [], cbMap[r.id] || null)) });
    }

    if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed');
    const body = req.body || {};
    const id = Number(body.id);
    if (!Number.isInteger(id)) return sendError(res, 422, 'Applicant id is required.');

    const customer = body.customer || {};
    const loan = body.loan || {};
    const { data: current, error: currentErr } = await s.from('loan_applications').select('id,customer_id').eq('id', id).maybeSingle();
    if (currentErr) return sendError(res, 500, 'Could not load applicant.');
    if (!current) return sendError(res, 404, 'Applicant not found.');
    const { data: currentCustomer, error: currentCustomerErr } = await s.from('customer_profiles').select('*').eq('id', current.customer_id).maybeSingle();
    if (currentCustomerErr || !currentCustomer) return sendError(res, 500, 'Could not load applicant profile.');

    const customerUpdate = {
      full_name: clean(customer.full_name) || currentCustomer.full_name,
      father_name: Object.prototype.hasOwnProperty.call(customer,'father_name') ? nullable(customer.father_name) : currentCustomer.father_name,
      phone: clean(customer.phone) || currentCustomer.phone,
      email: Object.prototype.hasOwnProperty.call(customer,'email') ? nullable(customer.email) : currentCustomer.email,
      dob: Object.prototype.hasOwnProperty.call(customer,'dob') ? dateOrNull(customer.dob) : currentCustomer.dob,
      gender: Object.prototype.hasOwnProperty.call(customer,'gender') ? nullable(customer.gender) : currentCustomer.gender,
      address: clean(customer.address) || currentCustomer.address,
      city: Object.prototype.hasOwnProperty.call(customer,'city') ? nullable(customer.city) : currentCustomer.city,
      state: Object.prototype.hasOwnProperty.call(customer,'state') ? nullable(customer.state) : currentCustomer.state,
      pincode: clean(customer.pincode) || currentCustomer.pincode,
      pan: clean(customer.pan) || currentCustomer.pan,
      aadhaar_masked: clean(customer.aadhaar_masked) || currentCustomer.aadhaar_masked,
      occupation: Object.prototype.hasOwnProperty.call(customer,'occupation') ? nullable(customer.occupation) : currentCustomer.occupation,
      monthly_income: Object.prototype.hasOwnProperty.call(customer,'monthly_income') ? numOrNull(customer.monthly_income) : currentCustomer.monthly_income,
      ownership_status: Object.prototype.hasOwnProperty.call(customer,'ownership_status') ? nullable(customer.ownership_status) : currentCustomer.ownership_status,
      landmark: Object.prototype.hasOwnProperty.call(customer,'landmark') ? nullable(customer.landmark) : currentCustomer.landmark,
      electricity_ca_no: Object.prototype.hasOwnProperty.call(customer,'electricity_ca_no') ? nullable(customer.electricity_ca_no) : currentCustomer.electricity_ca_no,
    };
    if (!customerUpdate.full_name || !customerUpdate.phone) return sendError(res, 422, 'Applicant name and mobile are required.');
    const { error: cErr } = await s.from('customer_profiles').update(customerUpdate).eq('id', current.customer_id);
    if (cErr) return sendError(res, 500, 'Could not update applicant details.');

    const update = {};
    for (const key of APP_FIELDS) if (Object.prototype.hasOwnProperty.call(loan, key)) update[key] = loan[key];
    for (const key of ['vehicle_price','down_payment','loan_amount_requested','interest_rate','interest_amount','principal_amount','emi_amount','disbursed_amount']) {
      if (Object.prototype.hasOwnProperty.call(update, key)) update[key] = numOrNull(update[key]);
    }
    for (const key of ['tenure_months','cheques_qty','emi_no','cibil_score']) {
      if (Object.prototype.hasOwnProperty.call(update, key)) update[key] = clean(update[key]) === '' ? null : Number(update[key]);
    }
    for (const key of ['case_received_date','fi_send_date','fi_received_date','sanction_date','file_received_date','file_check_date','vehicle_registration_date','approval_valid_until','disbursement_date']) {
      if (Object.prototype.hasOwnProperty.call(update, key)) update[key] = dateOrNull(update[key]);
    }
    for (const key of APP_FIELDS) {
      if (typeof update[key] === 'string' && ['application_no','application_status','loan_account_no','vehicle_no','chassis_no','ledger_no','file_no','file_record_no','hypothecation','do_no','fi_status','fi_executive_name','approved_by','case_status'].includes(key)) update[key] = nullable(update[key]);
    }
    if (Object.prototype.hasOwnProperty.call(update, 'vehicle_condition')) update.vehicle_condition = nullable(update.vehicle_condition);
    if (body.vehicle_model && (body.vehicle_model.id || body.vehicle_model.name)) {
      try {
        const mid = await resolveVehicleModel(s, { ...body.vehicle_model, price: update.vehicle_price });
        if (mid) update.vehicle_model_id = mid;
      } catch (e) { console.error('[admin/applicants vehicle model]', e.message || e); return sendError(res, 422, 'Could not save vehicle model.'); }
    }
    if (body.grd_dealer_id) {
      try { update.dealer_id = (await resolveGrdDealer(s, String(body.grd_dealer_id))).id; }
      catch (e) { return sendError(res, 422, e.message || 'Dealer not found.'); }
    }
    if (Object.keys(update).length) {
      const { error: lErr } = await s.from('loan_applications').update(update).eq('id', id);
      if (lErr) return sendError(res, 500, 'Could not update applicant application details.');
    }

    // Co-borrower (one per loan) — upsert only when a name is given.
    if (body.co_borrower && typeof body.co_borrower === 'object') {
      const cb = partyPayload(body.co_borrower, CO_FIELDS);
      if (cb.full_name) {
        const { data: existing } = await s.from('co_borrower_details').select('id').eq('loan_application_id', id).maybeSingle();
        const q = existing
          ? s.from('co_borrower_details').update({ ...cb, updated_at: new Date().toISOString() }).eq('id', existing.id)
          : s.from('co_borrower_details').insert({ ...cb, loan_application_id: id });
        const { error: cbErr } = await q;
        if (cbErr) { console.error('[admin/applicants co-borrower]', cbErr.message); return sendError(res, 500, 'Could not save co-borrower.'); }
      }
    }

    // Guarantors — update by id, insert new ones (name + phone required by the table).
    if (Array.isArray(body.guarantors)) {
      for (const g of body.guarantors) {
        const gp = partyPayload(g || {}, G_FIELDS);
        if (g?.id) {
          const { error: gErr } = await s.from('guarantor_details').update(gp).eq('id', Number(g.id)).eq('loan_application_id', id);
          if (gErr) { console.error('[admin/applicants guarantor]', gErr.message); return sendError(res, 500, 'Could not save guarantor.'); }
        } else if (gp.full_name && gp.phone) {
          const { error: gErr } = await s.from('guarantor_details').insert({ ...gp, loan_application_id: id });
          if (gErr) { console.error('[admin/applicants guarantor]', gErr.message); return sendError(res, 500, 'Could not save guarantor.'); }
        }
      }
    }

    return res.status(200).json({ success: true, message: 'Applicant updated successfully.' });
  } catch (e) {
    console.error('[admin/applicants]', e);
    return sendError(res, 500, 'Could not process applicant.');
  }
}
