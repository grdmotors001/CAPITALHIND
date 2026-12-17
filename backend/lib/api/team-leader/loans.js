// GET /api/team-leader/loans — register-wise loans, EMI position, last call, PTP.
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { fetchAllRows, fetchByIds } from '../_lib/fetchAllRows.js';
import { registerPage } from '../_lib/registerPage.js';

const norm = v => String(v || '').trim().toUpperCase();
const istDate = d => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
const r2 = n => Math.round(n * 100) / 100;
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  if (!requireUserAuth(req, res, ['team_leader'])) return;
  try {
    const s = getSupabase();
    const [loanRows, registers, users] = await Promise.all([
      fetchAllRows(() => s.from('loan_applications')
        .select('id, application_no, loan_account_no, case_status, physical_register_serial_no, register_page_no, ledger_no, vehicle_no, customer_profiles(full_name, phone), vehicle_model_master(model_name)')
        .not('loan_account_no', 'is', null).not('physical_register_serial_no', 'is', null).order('id')),
      fetchAllRows(() => s.from('telecaller_registers').select('id, register_serial_no, assigned_telecaller_id').eq('is_active', true).order('id')),
      fetchAllRows(() => s.from('users').select('id, full_name').eq('role', 'tele_caller').order('id')),
    ]);
    // Whole table at once (fewer requests). There are many receipts, so only for loans with an EMI schedule.
    const [schedule, logs, ptps] = await Promise.all([
      fetchAllRows(() => s.from('emi_schedule').select('id, loan_application_id, emi_no, due_date, emi_amount, paid_amount').order('id')),
      fetchAllRows(() => s.from('telecaller_call_logs').select('id, loan_application_id, outcome, called_at, notes, callback_at').order('id')),
      fetchAllRows(() => s.from('telecaller_ptp').select('id, loan_application_id, promised_date, promised_amount, status, created_at').order('id')),
    ]);
    const listed = new Set(loanRows.map(l => l.id));
    const scheduled = [...new Set(schedule.map(e => e.loan_application_id))].filter(id => listed.has(id));
    const receipts = (await fetchByIds(scheduled, c => s.from('loan_receipts').select('id, loan_application_id, amount, applies_to').in('loan_application_id', c).order('id'))).filter(r => r.applies_to !== 'charges'); // charge receipts never reduce EMI dues

    const group = rows => rows.reduce((m, r) => ((m[r.loan_application_id] ||= []).push(r), m), {});
    const emiBy = group(schedule), rcBy = group(receipts), logBy = group(logs), ptpBy = group(ptps);
    const names = Object.fromEntries(users.map(u => [u.id, u.full_name]));
    const tcBySerial = Object.fromEntries(registers.map(r => [norm(r.register_serial_no), r.assigned_telecaller_id]));
    const today = istDate(new Date());

    const loans = loanRows.map(l => {
      const emis = (emiBy[l.id] || []).sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)) || a.emi_no - b.emi_no);
      // Receipts are adjusted against the oldest EMI first.
      let pool = Math.max(
        (rcBy[l.id] || []).reduce((n, r) => n + Number(r.amount || 0), 0),
        emis.reduce((n, e) => n + Number(e.paid_amount || 0), 0),
      );
      let overdue = 0, overdueCount = 0, oldest = null, next = null;
      for (const e of emis) {
        const amount = Number(e.emi_amount || 0);
        const paid = Math.min(pool, amount);
        pool -= paid;
        const balance = r2(amount - paid);
        if (balance <= 0) continue;
        if (e.due_date < today) { overdue += balance; overdueCount += 1; oldest ||= e.due_date; }
        else if (!next) next = { date: e.due_date, amount: balance, emi_no: e.emi_no };
      }
      const calls = (logBy[l.id] || []).sort((a, b) => new Date(b.called_at) - new Date(a.called_at));
      const ptp = (ptpBy[l.id] || []).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0] || null;
      const serial = norm(l.physical_register_serial_no);
      const telecallerId = tcBySerial[serial] || null;
      return {
        id: l.id, register: serial, page_no: registerPage(l), loan_account_no: l.loan_account_no, application_no: l.application_no,
        case_status: l.case_status, vehicle_no: l.vehicle_no, vehicle_model: l.vehicle_model_master?.model_name || null,
        customer_name: l.customer_profiles?.full_name || null, customer_phone: l.customer_profiles?.phone || null,
        telecaller_id: telecallerId, telecaller_name: names[telecallerId] || null,
        has_schedule: emis.length > 0, overdue: r2(overdue), overdue_count: overdueCount,
        overdue_days: oldest ? daysBetween(oldest, today) : 0,
        next_emi_date: next?.date || null, next_emi_amount: next?.amount || 0, next_emi_no: next?.emi_no || null,
        days_to_emi: next ? daysBetween(today, next.date) : null,
        call_count: calls.length, last_call: calls[0] || null, ptp,
      };
    });
    // In register and page order, like the physical register.
    loans.sort((a, b) => a.register.localeCompare(b.register, 'en', { numeric: true }) || (a.page_no ?? Infinity) - (b.page_no ?? Infinity));
    return res.status(200).json({ success: true, today, loans });
  } catch (err) {
    console.error('[team-leader/loans]', err);
    return sendError(res, 500, 'Could not load loan data');
  }
}
