// GET /api/team-leader/collection?from&to — Tele Caller ke assigned registers ka collection aur Repo.
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { fetchAllRows, fetchByIds } from '../_lib/fetchAllRows.js';
import { registerPage } from '../_lib/registerPage.js';

const norm = v => String(v || '').trim().toUpperCase();
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  if (!requireUserAuth(req, res, ['team_leader'])) return;
  try {
    const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    const from = String(req.query?.from || today), to = String(req.query?.to || today);
    if (!isDate(from) || !isDate(to) || from > to) return sendError(res, 422, 'Please select a valid date range');
    const s = getSupabase();
    const [registers, users, loans, receiptRows, repoRows] = await Promise.all([
      fetchAllRows(() => s.from('telecaller_registers').select('id, register_serial_no, assigned_telecaller_id').eq('is_active', true).order('id')),
      fetchAllRows(() => s.from('users').select('id, full_name, role, is_active').order('full_name').order('id')),
      fetchAllRows(() => s.from('loan_applications')
        .select('id, loan_account_no, physical_register_serial_no, register_page_no, ledger_no, customer_profiles(full_name, phone)')
        .not('physical_register_serial_no', 'is', null).order('id')),
      fetchAllRows(() => s.from('loan_receipts')
        .select('id, loan_application_id, receipt_no, receipt_date, amount, payment_mode, entered_by, remarks')
        .gte('receipt_date', from).lte('receipt_date', to).order('receipt_date', { ascending: false }).order('id')),
      fetchAllRows(() => s.from('vehicle_repossessions')
        .select('id, loan_application_id, repo_date, vehicle_no, model_name, seized_by_fe_id, resale_status, sheet_status, dealer_master(dealer_name)')
        .order('repo_date', { ascending: false }).order('id')),
    ]);

    const userById = Object.fromEntries(users.map(u => [u.id, u]));
    const tcBySerial = Object.fromEntries(registers.filter(r => r.assigned_telecaller_id).map(r => [norm(r.register_serial_no), r.assigned_telecaller_id]));
    const loanById = new Map();
    for (const l of loans) {
      const telecaller_id = tcBySerial[norm(l.physical_register_serial_no)];
      if (telecaller_id) loanById.set(l.id, {
        telecaller_id, loan_id: l.id, register: norm(l.physical_register_serial_no), loan_account_no: l.loan_account_no, page_no: registerPage(l),
        customer_name: l.customer_profiles?.full_name || null, customer_phone: l.customer_profiles?.phone || null,
      });
    }

    const receipts = receiptRows.filter(r => loanById.has(r.loan_application_id)).map(r => ({
      ...loanById.get(r.loan_application_id), id: r.id, receipt_no: r.receipt_no, receipt_date: r.receipt_date,
      amount: Number(r.amount || 0), payment_mode: r.payment_mode, remarks: r.remarks,
      collected_by: userById[r.entered_by]?.full_name || '—',
    }));
    const repos = repoRows.filter(r => loanById.has(r.loan_application_id)).map(r => ({
      ...loanById.get(r.loan_application_id), id: r.id, repo_date: r.repo_date, vehicle_no: r.vehicle_no, model_name: r.model_name,
      status: r.sheet_status || r.resale_status, parked_at: r.dealer_master?.dealer_name || null,
      seized_by: userById[r.seized_by_fe_id]?.full_name || '—',
    }));

    const callerIds = new Set([...users.filter(u => u.role === 'tele_caller' && u.is_active).map(u => u.id), ...Object.values(tcBySerial)]);
    const telecallers = [...callerIds].map(id => ({
      id, name: userById[id]?.full_name || '—',
      registers: Object.values(tcBySerial).filter(x => x === id).length,
    }));
    return res.status(200).json({ success: true, from, to, telecallers, receipts, repos });
  } catch (err) {
    console.error('[team-leader/collection]', err);
    return sendError(res, 500, 'Could not load collection data');
  }
}
