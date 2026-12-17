import crypto from 'node:crypto';
﻿// POST /api/admin/create-loan
// Converts one approved application into an active loan account and starts
// its EMI schedule. Customer/dealer/application details come from the
// approved loan application; this endpoint only accepts the remaining
// physical-file, disbursement and EMI-start fields from the Create Loan form.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { calculateLoan } from '../../emi/loanCalc.js';

function dateOnly(value) {
  return String(value || '').slice(0, 10);
}

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireAdminAuth(req, res);
  if (!session) return;

  const supabase = getSupabase();

  try {
    const {
      loan_application_id,
      vehicle_no,
      chassis_no,
      engine_no,
      loan_account_no,
      register_id,
      register_page_no,
      security_type,
      loan_product,
      case_type,
      priority,
      branch,
      hypothecation,
      file_no,
      cheques_qty,
      file_record_no,
      case_status,
      disbursement_date,
      interest_rate,
      first_emi_date,
      remarks,
    } = req.body || {};

    if (!loan_application_id) return sendError(res, 422, 'Please select an approved loan application.');

    const { data: application, error: appErr } = await supabase
      .from('loan_applications')
      .select('id, application_no, application_status, loan_account_no, approval_valid_until, tvr_status, loan_amount_requested, tenure_months, interest_rate, first_emi_date, emi_loan_id')
      .eq('id', loan_application_id)
      .maybeSingle();

    if (appErr) {
      console.error('[admin/create-loan] load application', appErr.message);
      return sendError(res, 500, 'Could not load approved application.');
    }
    if (!application) return sendError(res, 404, 'Application not found.');
    if (application.application_status !== 'approved') {
      return sendError(res, 422, `Only approved applications can be activated. Current status: ${application.application_status}`);
    }
    let effectiveTvrStatus = application.tvr_status || 'pending';
    if (effectiveTvrStatus !== 'verified') {
      const { data: verifiedTvr, error: tvrSyncErr } = await supabase
        .from('loan_tvrs')
        .select('status')
        .eq('loan_application_id', application.id)
        .maybeSingle();
      if (!tvrSyncErr && verifiedTvr?.status === 'verified') {
        const { data: syncedApp, error: syncErr } = await supabase
          .from('loan_applications')
          .update({ tvr_status: 'verified' })
          .eq('id', application.id)
          .select('id,tvr_status')
          .maybeSingle();
        if (!syncErr && syncedApp?.tvr_status === 'verified') effectiveTvrStatus = 'verified';
      }
    }
    if (effectiveTvrStatus !== 'verified') {
      return sendError(res, 422, `TVR is not verified. Current TVR status: ${effectiveTvrStatus}.`);
    }
    if (application.approval_valid_until && application.approval_valid_until < new Date().toISOString().slice(0, 10)) {
      return sendError(res, 422, `Approval validity expired on ${application.approval_valid_until}. Re-approval is required.`);
    }
    if (application.loan_account_no || application.emi_loan_id) {
      return res.status(409).json({ success: false, error: `Loan already created: ${application.loan_account_no || 'EMI loan already exists'}` });
    }

    const body = req.body;
    const disbDate = dateOnly(disbursement_date) || new Date().toISOString().slice(0, 10);
    const firstEmiDate = dateOnly(first_emi_date);
    if (!firstEmiDate) return sendError(res, 422, 'Please select the EMI Start Date.');
    const rate = Number(interest_rate);
    if (interest_rate === '' || !Number.isFinite(rate) || rate < 0) return sendError(res, 422, 'Valid annual interest rate is required.');
    if (!(Number(body.asset_cost) > 0)) return sendError(res, 422, 'Please enter the Assets Cost.');
    if (!['yes', 'no'].includes(body.cibil_report)) return sendError(res, 422, 'Please select CIBIL Yes/No.');

    // The schedule is recalculated on the server; browser totals are not trusted.
    const calc = calculateLoan({ ...body, interest_rate: rate, duration: Number(body.duration), first_emi_date: firstEmiDate });
    if (!calc) return sendError(res, 422, 'Please check the loan amount, duration and EMI amounts.');
    const disbursed = Number(body.loan_amount);
    const emiRows = calc.rows.map((row) => ({ ...row, loan_id: application.id, loan_application_id: application.id, paid_amount: 0, status: 'PENDING' }));
    const loanTerms = Object.fromEntries(['finance_type', 'method', 'frequency', 'duration', 'ex_duration', 'pay_mode', 'tds_percent', 'od_basis', 'od_interest', 'incd_interest', 'commission_percent', 'other_amount', 'other_emi_1', 'other_emi_2', 'other_emi_3', 'process_fee_percent', 'process_fee', 'other_irr', 'multi_emi', 'multi_charge'].map((k) => [k, body[k] ?? null]));
    Object.assign(loanTerms, { insurance_amount: calc.insurance_amount, irr: calc.irr, total_amount: calc.total_amount, first_emi_amount: calc.first_emi_amount, other_emi_amount: calc.other_emi_amount, last_emi_amount: calc.last_emi_amount, final_date: calc.final_date });

    const accountNo = String(loan_account_no || '').trim().toUpperCase();
    if (!accountNo || accountNo.length > 40) return sendError(res, 422, 'Please enter the Loan No.');
    if (!['secure', 'unsecure'].includes(security_type)) return sendError(res, 422, 'Please select the Loan Type.');
    if (!['Rickshaw', 'Loader', '3 Wheeler', 'Personal', 'Property'].includes(loan_product)) return sendError(res, 422, 'Please select the Type of Loan.');
    if (!['new', 'old'].includes(case_type)) return sendError(res, 422, 'Please select the Case Type.');
    if (!['normal', 'high'].includes(priority)) return sendError(res, 422, 'Please select the Priority.');
    if (!String(branch || '').trim()) return sendError(res, 422, 'Please enter the Branch.');
    if (!String(hypothecation || '').trim()) return sendError(res, 422, 'Please select the HP.');

    const { data: register, error: regErr } = await supabase.from('loan_registers')
      .select('id, code, total_pages, used_upto').eq('id', Number(register_id) || 0).maybeSingle();
    if (regErr) return sendError(res, 500, 'Could not load register.');
    const page = Number(register_page_no);
    if (!register || !Number.isInteger(page) || page <= register.used_upto || page > register.total_pages) {
      return sendError(res, 422, 'Please select a register and an empty page.');
    }

    const { data: existing, error: existingErr } = await supabase
      .from('loan_applications')
      .select('id')
      .eq('loan_account_no', accountNo)
      .maybeSingle();
    if (existingErr) return sendError(res, 500, 'Could not validate loan account number.');
    if (existing) return sendError(res, 409, 'Loan account number already exists.');

    const emiLoanId = crypto.randomUUID();
    const loanUpdate = {
      loan_account_no: accountNo,
      application_status: 'disbursed',
      lifecycle_status: 'ACTIVE',
      vehicle_no: String(vehicle_no || '').trim() || null,
      chassis_no: String(chassis_no || '').trim() || null,
      engine_no: String(engine_no || '').trim() || null,
      ledger_no: register.code.includes('/') ? `${register.code}-${String(page).padStart(3, '0')}` : `${register.code}/${page}`,
      // The whole register is assigned to the Telecaller, so only the register code is stored here.
      physical_register_serial_no: register.code,
      register_id: register.id,
      register_page_no: page,
      security_type,
      loan_product,
      case_type,
      priority,
      branch: String(branch).trim(),
      hypothecation: String(hypothecation).trim(),
      file_no: String(file_no || '').trim() || null,
      cheques_qty: Math.max(0, Number(cheques_qty || 0)),
      file_record_no: String(file_record_no || '').trim() || null,
      case_status: case_status || 'active',
      disbursement_date: disbDate,
      disbursed_amount: disbursed,
      interest_rate: rate,
      first_emi_date: firstEmiDate,
      emi_loan_id: emiLoanId,
      loan_remarks: String(remarks || '').trim() || null,
      emi_no: 0,
      emi_amount: emiRows[Math.min(1, emiRows.length - 1)].emi_amount,
      vehicle_price: Number(body.asset_cost),
      principal_amount: disbursed,
      interest_amount: calc.interest_amount,
      loan_terms: loanTerms,
      cibil_report: body.cibil_report === 'yes',
    };
    if (body.frequency === 'M') loanUpdate.tenure_months = Number(body.duration);

    const { error: updateErr } = await supabase
      .from('loan_applications')
      .update(loanUpdate)
      .eq('id', application.id)
      .eq('application_status', 'approved');

    if (updateErr) {
      console.error('[admin/create-loan] loan update', updateErr.message);
      if (updateErr.code === '23505') return sendError(res, 409, 'This page or Loan No. has already been used.');
      return sendError(res, 500, 'Could not activate loan account.');
    }

    const { error: scheduleErr } = await supabase.from('emi_schedule').insert(emiRows);
    if (scheduleErr) {
      console.error('[admin/create-loan] EMI schedule', scheduleErr.message);
      await supabase.from('loan_applications').update({
        loan_account_no: null,
        application_status: 'approved',
        lifecycle_status: 'APPROVED',
        emi_loan_id: null,
        first_emi_date: null,
        loan_remarks: null,
        register_id: null,
        register_page_no: null,
        ledger_no: null,
        physical_register_serial_no: null,
      }).eq('id', application.id);
      return sendError(res, 500, 'Loan was not activated because EMI schedule could not be created.');
    }

    const { error: disbErr } = await supabase.from('loan_disbursement_events').insert({
      loan_id: application.id,
      amount: disbursed,
      disbursement_date: disbDate,
      created_by: session.user_id || null,
    });
    if (disbErr) console.warn('[admin/create-loan] disbursement event:', disbErr.message);

    await supabase.from('application_status_history').insert({
      loan_application_id: application.id,
      from_status: 'approved',
      to_status: 'disbursed',
      changed_by: session.user_id,
      changed_by_type: 'admin',
      remarks: `Loan account ${accountNo} created and EMI schedule started.`,
    });

    await supabase.from('loan_status_history').insert({
      loan_application_id: application.id,
      old_status: 'APPROVED',
      new_status: 'ACTIVE',
      changed_by: session.user_id || null,
      remarks: `EMI schedule started for ${accountNo}.`,
    });

    return res.status(200).json({
      success: true,
      message: `Loan ${accountNo} activated and EMI schedule started.`,
      loan_account_no: accountNo,
      emi_count: emiRows.length,
      first_emi_date: firstEmiDate,
      emi_amount: emiRows[0].emi_amount,
    });
  } catch (err) {
    console.error('[admin/create-loan] unhandled', err);
    return sendError(res, 500, 'Could not activate loan account.');
  }
}


