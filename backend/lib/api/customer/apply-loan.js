// Customer "Apply for a new loan" (the only thing an apply_only Google customer can do).
// GET  /api/customer/apply-loan  -> this customer's own requests
// POST /api/customer/apply-loan  -> submit a request; admin sees it under Customer Requests.
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError } from '../_lib/auth.js';
import { customerApprovalBlock } from '../_lib/customerApproval.js';

const MAX_PER_DAY = 3;
const SOURCES = ['portal', 'salaryking'];
const num = (v) => (v === '' || v == null ? null : Number(v));
const text = (v, max = 200) => (String(v ?? '').trim().slice(0, max) || null);

export default async function handler(req, res) {
  const session = requireUserAuth(req, res, ['customer']);
  if (!session) return;
  const s = getSupabase();

  try {
    const { data: user, error: ue } = await s.from('users').select('id, role, email, approval_status').eq('id', session.user_id).maybeSingle();
    if (ue || !user) return sendError(res, 404, 'Account not found.');
    const block = customerApprovalBlock(user);
    if (block) return sendError(res, block.status, block.message, { code: block.code });

    if (req.method === 'GET') {
      const { data, error } = await s
        .from('customer_loan_requests')
        .select('id, loan_amount, vehicle_type, vehicle_model, tenure_months, monthly_income, employment_type, status, source, created_at')
        .eq('user_id', user.id).order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return res.status(200).json({ success: true, requests: data || [] });
    }
    if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed');

    const b = req.body || {};
    const full_name = text(b.full_name, 120);
    const phone = String(b.phone || '').replace(/\D/g, '').slice(-10);
    const loan_amount = num(b.loan_amount);
    const tenure_months = num(b.tenure_months);
    if (!full_name || full_name.length < 2) return sendError(res, 422, 'Please enter your full name.');
    if (!/^[6-9]\d{9}$/.test(phone)) return sendError(res, 422, 'Please enter a valid 10-digit mobile number.');
    if (!Number.isFinite(loan_amount) || loan_amount < 5000 || loan_amount > 10000000) return sendError(res, 422, 'Please enter a loan amount between ₹5,000 and ₹1,00,00,000.');
    if (tenure_months != null && (!Number.isInteger(tenure_months) || tenure_months < 1 || tenure_months > 120)) return sendError(res, 422, 'Please enter a tenure between 1 and 120 months.');

    const source = SOURCES.includes(b.source) ? b.source : 'portal';
    const employment_type = text(b.employment_type, 40);

    const extra = {};
    if (source === 'salaryking') {
      extra.pan = String(b.pan || '').trim().toUpperCase();
      extra.dob = String(b.dob || '');
      extra.purpose = text(b.purpose, 60);
      extra.father_name = text(b.father_name, 120);
      extra.income_mode = String(b.income_mode || '');
      extra.salary_day = Number(b.salary_day);
      const adult = new Date(); adult.setFullYear(adult.getFullYear() - 18);
      if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(extra.pan)) return sendError(res, 422, 'Please enter a valid PAN.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(extra.dob) || !(new Date(extra.dob) <= adult)) return sendError(res, 422, 'Applicant must be at least 18 years old.');
      if (!extra.purpose || !extra.father_name) return sendError(res, 422, 'Please enter the loan purpose and father\'s name.');
      if (!['Bank Transfer', 'Cash', 'Cheque'].includes(extra.income_mode)) return sendError(res, 422, 'Please select the mode of income.');
      if (!Number.isInteger(extra.salary_day) || extra.salary_day < 1 || extra.salary_day > 31) return sendError(res, 422, 'Please select the salary date.');
    }

    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await s.from('customer_loan_requests').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', since);
    if ((count || 0) >= MAX_PER_DAY) return sendError(res, 429, 'Today\'s limit has been reached. Please try again tomorrow or contact the branch.');

    const { data, error } = await s.from('customer_loan_requests').insert({
      user_id: user.id, full_name, phone, email: user.email || null,
      city: text(b.city, 80), vehicle_type: text(b.vehicle_type, 60), vehicle_model: text(b.vehicle_model, 80),
      vehicle_price: num(b.vehicle_price), loan_amount, tenure_months,
      monthly_income: num(b.monthly_income), remarks: text(b.remarks, 500),
      source, employment_type, ...extra,
    }).select('id, status, created_at').single();
    if (error) throw error;

    // Label the account as a Salary King customer (best effort: needs migration 0058, ignored if it is not run yet).
    if (source === 'salaryking') {
      try { await s.from('users').update({ signup_source: 'salaryking' }).eq('id', user.id).eq('account_scope', 'apply_only').is('signup_source', null); } catch { /* ignore */ }
    }

    return res.status(200).json({ success: true, request: data, message: 'Your loan request has been submitted. Our team will contact you soon.' });
  } catch (e) {
    console.error('[customer/apply-loan]', e?.code, e?.message || e);
    return sendError(res, 500, 'Could not save the request. Please try again.');
  }
}
