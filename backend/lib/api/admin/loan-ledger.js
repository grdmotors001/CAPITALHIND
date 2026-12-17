// GET/POST /api/admin/loan-ledger — loan ledger extras: expenses + incidental charges (NOC, bounce, notice, legal notice, bank charge...).
// POST entry_type: expense | charge | noc_charge (legacy) | edit_charge | waive_charge | restore_charge
import { allocateReceipts, sumReceipts } from '../_lib/emiAllocation.js';
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';
import { CHARGE_TYPES, chargeTotals } from '../_lib/charges.js';

const CHARGE_COLS = 'id,loan_application_id,charge_type,charge_name,charge_date,amount,remarks,created_at,emi_no,status,waived_at,waive_reason';
// Used until migration 0060 is applied (columns emi_no / status / waive_* do not exist yet).
const CHARGE_COLS_LEGACY = 'id,loan_application_id,charge_type,charge_name,charge_date,amount,remarks,created_at';
const needsMigration = (e) => /column|check constraint|schema cache|applies_to/i.test(String(e?.message || ''));

// Name of the person who did the DO approval and the person who did the TVR (for print).
async function loanPeople(s, loanId) {
  const out = { approved_by_name: null, tvr_by_name: null };
  try {
    const [{ data: loan }, { data: hist }] = await Promise.all([
      s.from('loan_applications').select('approved_by, tvr_done_by_name').eq('id', loanId).maybeSingle(),
      s.from('application_status_history').select('to_status, remarks, changed_by, created_at')
        .eq('loan_application_id', loanId).or('to_status.eq.approved,remarks.ilike.TVR*').order('created_at', { ascending: true }),
    ]);
    const rows = hist || [];
    const lastApproval = [...rows].reverse().find((h) => h.to_status === 'approved' && h.changed_by);
    const lastTvr = [...rows].reverse().find((h) => /^TVR/i.test(h.remarks || '') && h.changed_by);
    const ids = [...new Set([lastApproval?.changed_by, lastTvr?.changed_by].filter(Boolean))];
    const names = {};
    if (ids.length) {
      const { data: users } = await s.from('users').select('id, full_name').in('id', ids);
      (users || []).forEach((u) => { names[u.id] = u.full_name; });
    }
    out.approved_by_name = (lastApproval && names[lastApproval.changed_by]) || loan?.approved_by || null;
    out.tvr_by_name = loan?.tvr_done_by_name || (lastTvr && names[lastTvr.changed_by]) || null;
  } catch (e) { console.warn('[admin/loan-ledger] people lookup:', e.message || e); }
  return out;
}

export default async function handler(req, res) {
  const session = requireAdminAuth(req, res);
  if (!session) return;
  const s = getSupabase();
  try {
    if (req.method === 'GET') {
      const loanId = Number(req.query?.loan_application_id);
      const expenseQuery = s.from('loan_expenses').select('id,loan_application_id,expense_master_id,expense_date,amount,remarks,created_at,expense_master(expense_name),loan_applications(application_no,loan_account_no,vehicle_no,customer_profiles(full_name,phone))').order('expense_date', { ascending: false }).order('created_at', { ascending: false }).limit(500);
      const chargeQuery = (cols) => { const q = s.from('loan_charges').select(cols).order('charge_date', { ascending: false }).order('created_at', { ascending: false }).limit(500); return Number.isInteger(loanId) ? q.eq('loan_application_id', loanId) : q; };
      if (Number.isInteger(loanId)) expenseQuery.eq('loan_application_id', loanId);
      let [{ data: expenses, error: eErr }, { data: charges, error: cErr }] = await Promise.all([expenseQuery, chargeQuery(CHARGE_COLS)]);
      if (cErr) { console.warn('[admin/loan-ledger] charges (new columns):', cErr.message); ({ data: charges, error: cErr } = await chargeQuery(CHARGE_COLS_LEGACY)); }
      if (eErr || cErr) { console.error('[admin/loan-ledger] load', (eErr || cErr).message); return sendError(res, 500, 'Could not load loan ledger entries.'); }
      const people = Number.isInteger(loanId) ? await loanPeople(s, loanId) : null;
      let summary = null, bounce_charge_flat = null, penal_rate_per_day = null, emi = [];
      if (Number.isInteger(loanId)) {
        const { data: crec, error: crErr } = await s.from('loan_receipts').select('amount,applies_to').eq('loan_application_id', loanId).eq('applies_to', 'charges');
        if (crErr) console.warn('[admin/loan-ledger] charge receipts (applies_to missing? run migration 0060):', crErr.message);
        summary = chargeTotals(charges, crErr ? [] : crec);
        const { data: cfg } = await s.from('risk_config').select('bounce_charge_flat, penal_interest_rate_per_day').eq('id', 1).maybeSingle();
        bounce_charge_flat = cfg?.bounce_charge_flat != null ? Number(cfg.bounce_charge_flat) : null;
        penal_rate_per_day = cfg?.penal_interest_rate_per_day != null ? Number(cfg.penal_interest_rate_per_day) : null;
        try {
          const [{ data: sched }, { data: allRec }] = await Promise.all([s.from('emi_schedule').select('emi_no, due_date, emi_amount, paid_amount').eq('loan_application_id', loanId).order('emi_no', { ascending: true }), s.from('loan_receipts').select('amount, applies_to').eq('loan_application_id', loanId)]);
          emi = allocateReceipts(sched || [], sumReceipts(allRec));
        } catch (e) { console.warn('[admin/loan-ledger] emi for OD:', e.message); }
      }
      return res.status(200).json({ success: true, expenses: expenses || [], charges: charges || [], people, summary, bounce_charge_flat, penal_rate_per_day, emi, charge_types: CHARGE_TYPES });
    }
    if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed');
    const b = req.body || {};

    // ── Edit a charge (type, amount, date, EMI no, remarks) ──
    if (b.entry_type === 'edit_charge') {
      const chargeId = String(b.charge_id || '');
      if (!chargeId) return sendError(res, 422, 'Please select a charge.');
      const { data: ch, error: chErr } = await s.from('loan_charges').select('id,loan_application_id,amount,status').eq('id', chargeId).maybeSingle();
      if (chErr) return sendError(res, 500, 'Could not load charge.');
      if (!ch) return sendError(res, 404, 'Charge not found.');
      if (ch.status === 'waived') return sendError(res, 409, 'A waived charge cannot be edited. Restore it first.');
      const type = String(b.charge_type || '');
      const amt = Number(b.amount);
      const dt = String(b.date || '');
      if (!CHARGE_TYPES[type]) return sendError(res, 422, 'Please select a charge type.');
      if (!Number.isFinite(amt) || amt <= 0) return sendError(res, 422, 'Please enter a valid amount.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return sendError(res, 422, 'Invalid charge date.');
      const emiNo = b.emi_no === '' || b.emi_no == null ? null : Number(b.emi_no);
      if (emiNo != null && (!Number.isInteger(emiNo) || emiNo <= 0)) return sendError(res, 422, 'EMI number is not valid.');
      // Amount cannot drop below what has already been received against charges.
      const [{ data: all }, { data: crec }] = await Promise.all([
        s.from('loan_charges').select('amount,status').eq('loan_application_id', ch.loan_application_id),
        s.from('loan_receipts').select('amount,applies_to').eq('loan_application_id', ch.loan_application_id).eq('applies_to', 'charges'),
      ]);
      const t = chargeTotals(all, crec);
      if (t.total - Number(ch.amount) + amt < t.paid) return sendError(res, 422, `₹${t.paid} has already been received against charges on this loan; the amount cannot be reduced this much.`);
      const { data, error } = await s.from('loan_charges').update({ charge_type: type, charge_name: String(b.charge_name || '').trim() || CHARGE_TYPES[type], charge_date: dt, amount: amt, emi_no: emiNo, remarks: String(b.remarks || '').trim() || null }).eq('id', chargeId).select(CHARGE_COLS).single();
      if (error) { console.error('[admin/loan-ledger] charge edit', error.message); return sendError(res, 500, 'Could not update charge.'); }
      return res.status(200).json({ success: true, item: data, message: 'Charge updated.' });
    }

    // ── Waive / restore a charge ──
    if (b.entry_type === 'waive_charge' || b.entry_type === 'restore_charge') {
      const chargeId = String(b.charge_id || '');
      if (!chargeId) return sendError(res, 422, 'Please select a charge.');
      const { data: ch, error: chErr } = await s.from('loan_charges').select('id,loan_application_id,amount,status').eq('id', chargeId).maybeSingle();
      if (chErr) return sendError(res, 500, 'Could not load charge.');
      if (!ch) return sendError(res, 404, 'Charge not found.');
      const [{ data: all }, { data: crec }] = await Promise.all([
        s.from('loan_charges').select('amount,status').eq('loan_application_id', ch.loan_application_id),
        s.from('loan_receipts').select('amount,applies_to').eq('loan_application_id', ch.loan_application_id).eq('applies_to', 'charges'),
      ]);
      if (b.entry_type === 'waive_charge') {
        const reason = String(b.reason || '').trim();
        if (reason.length < 3) return sendError(res, 422, 'A reason for the waiver is required.');
        if (ch.status === 'waived') return sendError(res, 409, 'This charge is already waived.');
        const t = chargeTotals(all, crec);
        if (t.total - Number(ch.amount) < t.paid) return sendError(res, 422, `₹${t.paid} has already been received against charges on this loan; waiving this charge would leave excess money collected.`);
        const { error } = await s.from('loan_charges').update({ status: 'waived', waived_at: new Date().toISOString(), waived_by: session.user_id, waive_reason: reason }).eq('id', chargeId);
        if (error) return sendError(res, 500, 'Could not waive charge.');
        return res.status(200).json({ success: true, message: 'Charge waived.' });
      }
      if (ch.status !== 'waived') return sendError(res, 409, 'This charge is not waived.');
      const { error } = await s.from('loan_charges').update({ status: 'active', waived_at: null, waived_by: null, waive_reason: null }).eq('id', chargeId);
      if (error) return sendError(res, 500, 'Could not restore charge.');
      return res.status(200).json({ success: true, message: 'Charge is active again.' });
    }

    const loan_application_id = Number(b.loan_application_id);
    let amount = Number(b.amount);
    const date = String(b.date || b.expense_date || b.charge_date || new Date().toISOString().slice(0, 10));
    if (!Number.isInteger(loan_application_id)) return sendError(res, 422, 'Loan is required.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return sendError(res, 422, 'Invalid entry date.');

    // A bounce charge may come without an amount: use the flat bounce charge from Collection & Risk settings.
    const isChargeEntry = b.entry_type === 'charge' || b.entry_type === 'noc_charge';
    const chargeType = b.entry_type === 'noc_charge' ? 'noc' : String(b.charge_type || '');
    if (isChargeEntry && chargeType === 'bounce' && !(amount > 0)) {
      const { data: cfg } = await s.from('risk_config').select('bounce_charge_flat').eq('id', 1).maybeSingle();
      amount = Number(cfg?.bounce_charge_flat || 0);
    }
    if (!Number.isFinite(amount) || amount <= 0) return sendError(res, 422, 'Loan and valid amount are required.');

    const { data: loan, error: loanErr } = await s.from('loan_applications').select('id').eq('id', loan_application_id).maybeSingle();
    if (loanErr) return sendError(res, 500, 'Could not verify loan.');
    if (!loan) return sendError(res, 404, 'Loan not found.');

    if (b.entry_type === 'expense') {
      const expense_master_id = Number(b.expense_master_id);
      if (!Number.isInteger(expense_master_id)) return sendError(res, 422, 'Expense master is required.');
      const { data: master } = await s.from('expense_master').select('id,expense_name').eq('id', expense_master_id).eq('is_active', true).maybeSingle();
      if (!master) return sendError(res, 422, 'Selected expense master is invalid.');
      const { data, error } = await s.from('loan_expenses').insert({ loan_application_id, expense_master_id, expense_date: date, amount, remarks: String(b.remarks || '').trim() || null, created_by: session.user_id }).select('id,loan_application_id,expense_master_id,expense_date,amount,remarks,created_at,expense_master(expense_name)').single();
      if (error) return sendError(res, 500, 'Could not save loan expense.');
      return res.status(200).json({ success: true, item: data, message: 'Loan expense added to ledger.' });
    }

    if (isChargeEntry) {
      if (!CHARGE_TYPES[chargeType]) return sendError(res, 422, 'Please select a charge type.');
      const emiNo = b.emi_no === '' || b.emi_no == null ? null : Number(b.emi_no);
      if (emiNo != null && (!Number.isInteger(emiNo) || emiNo <= 0)) return sendError(res, 422, 'EMI number is not valid.');
      const charge_name = String(b.charge_name || '').trim() || CHARGE_TYPES[chargeType];
      const { data, error } = await s.from('loan_charges').insert({ loan_application_id, charge_type: chargeType, charge_name, charge_date: date, amount, emi_no: emiNo, remarks: String(b.remarks || '').trim() || null, created_by: session.user_id }).select(CHARGE_COLS).single();
      if (error) { console.error('[admin/loan-ledger] charge insert', error.message); return sendError(res, 500, needsMigration(error) ? 'Database update pending: migration 0060_incidental_charges.sql first in Supabase.' : 'Could not save charge.'); }
      return res.status(200).json({ success: true, item: data, message: `${charge_name} ₹${amount} added to the ledger.` });
    }
    return sendError(res, 422, 'Unknown ledger entry type.');
  } catch (e) {
    console.error('[admin/loan-ledger]', e);
    return sendError(res, 500, 'Could not process loan ledger.');
  }
}
