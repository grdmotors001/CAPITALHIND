// GET /api/team-leader/calls?from=YYYY-MM-DD&to=YYYY-MM-DD — call report (IST dates).
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { fetchAllRows } from '../_lib/fetchAllRows.js';
import { registerPage } from '../_lib/registerPage.js';

const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  if (!requireUserAuth(req, res, ['team_leader'])) return;
  try {
    const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    const from = String(req.query?.from || today), to = String(req.query?.to || today);
    if (!isDate(from) || !isDate(to) || from > to) return sendError(res, 422, 'Please select a valid date range');
    const s = getSupabase();
    const [rows, users] = await Promise.all([
      fetchAllRows(() => s.from('telecaller_call_logs')
        .select('id, telecaller_id, outcome, notes, callback_at, called_at, loan_application_id, loan_applications(loan_account_no, physical_register_serial_no, register_page_no, ledger_no, customer_profiles(full_name, phone))')
        .gte('called_at', `${from}T00:00:00+05:30`).lte('called_at', `${to}T23:59:59.999+05:30`)
        .order('called_at', { ascending: false }).order('id')),
      fetchAllRows(() => s.from('users').select('id, full_name, is_active').eq('role', 'tele_caller').order('full_name').order('id')),
    ]);
    const names = Object.fromEntries(users.map(u => [u.id, u.full_name]));
    const calls = rows.map(c => ({
      id: c.id, telecaller_id: c.telecaller_id, telecaller_name: names[c.telecaller_id] || '—',
      outcome: c.outcome, notes: c.notes, callback_at: c.callback_at, called_at: c.called_at, loan_id: c.loan_application_id,
      loan_account_no: c.loan_applications?.loan_account_no || null,
      register: c.loan_applications?.physical_register_serial_no || null,
      page_no: registerPage(c.loan_applications || {}),
      customer_name: c.loan_applications?.customer_profiles?.full_name || null,
      customer_phone: c.loan_applications?.customer_profiles?.phone || null,
    }));
    const callerIds = new Set([...users.filter(u => u.is_active).map(u => u.id), ...calls.map(c => c.telecaller_id)]);
    const summary = [...callerIds].map(id => {
      const mine = calls.filter(c => c.telecaller_id === id);
      const count = o => mine.filter(c => c.outcome === o).length;
      return {
        telecaller_id: id, telecaller_name: names[id] || '—', total: mine.length,
        customers: new Set(mine.map(c => c.loan_id)).size,
        connected: count('connected'), not_connected: count('not_connected'), callback: count('callback'),
        promise_to_pay: count('promise_to_pay'), paid: count('paid'), wrong_number: count('wrong_number'),
      };
    }).sort((a, b) => b.total - a.total);
    return res.status(200).json({ success: true, from, to, summary, calls });
  } catch (err) {
    console.error('[team-leader/calls]', err);
    return sendError(res, 500, 'Could not load call report');
  }
}
