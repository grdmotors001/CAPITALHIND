// GET /api/(tele-caller|team-leader)/leaderboard?period=today|week|month|last_month
// Sirf totals bhejta hai — kisi dusre caller ka customer data nahi.
import { getSupabase } from './supabase.js';
import { requireUserAuth, sendError, methodGuard } from './auth.js';
import { fetchAllRows } from './fetchAllRows.js';

const norm = v => String(v || '').trim().toUpperCase();

function range(period) {
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const day = new Date(`${today}T00:00:00Z`);
  const back = n => new Date(day.getTime() - n * 86400000).toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 8)}01`;
  if (period === 'week') return [back((day.getUTCDay() + 6) % 7), today];
  if (period === 'month') return [monthStart, today];
  if (period === 'last_month') {
    const end = new Date(Date.parse(monthStart) - 86400000).toISOString().slice(0, 10);
    return [`${end.slice(0, 8)}01`, end];
  }
  return [today, today];
}

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireUserAuth(req, res, ['tele_caller', 'team_leader']);
  if (!session) return;
  try {
    const [from, to] = range(String(req.query?.period || 'month'));
    const s = getSupabase();
    const [users, registers, loans, receipts, calls, repos] = await Promise.all([
      fetchAllRows(() => s.from('users').select('id, full_name').eq('role', 'tele_caller').eq('is_active', true).order('full_name').order('id')),
      fetchAllRows(() => s.from('telecaller_registers').select('id, register_serial_no, assigned_telecaller_id').eq('is_active', true).order('id')),
      fetchAllRows(() => s.from('loan_applications').select('id, physical_register_serial_no').not('physical_register_serial_no', 'is', null).order('id')),
      fetchAllRows(() => s.from('loan_receipts').select('id, loan_application_id, amount').gte('receipt_date', from).lte('receipt_date', to).order('id')),
      fetchAllRows(() => s.from('telecaller_call_logs').select('id, telecaller_id, outcome').gte('called_at', `${from}T00:00:00+05:30`).lte('called_at', `${to}T23:59:59.999+05:30`).order('id')),
      fetchAllRows(() => s.from('vehicle_repossessions').select('id, loan_application_id').gte('repo_date', from).lte('repo_date', to).order('id')),
    ]);

    const tcBySerial = Object.fromEntries(registers.map(r => [norm(r.register_serial_no), r.assigned_telecaller_id]));
    const tcByLoan = new Map(loans.map(l => [l.id, tcBySerial[norm(l.physical_register_serial_no)]]));
    const board = new Map(users.map(u => [u.id, { id: u.id, name: u.full_name, collection: 0, receipts: 0, calls: 0, connected: 0, ptp: 0, repos: 0 }]));
    for (const r of receipts) {
      const t = board.get(tcByLoan.get(r.loan_application_id));
      if (t) { t.collection += Number(r.amount || 0); t.receipts += 1; }
    }
    for (const c of calls) {
      const t = board.get(c.telecaller_id);
      if (!t) continue;
      t.calls += 1;
      if (c.outcome === 'connected') t.connected += 1;
      if (c.outcome === 'promise_to_pay') t.ptp += 1;
    }
    for (const r of repos) {
      const t = board.get(tcByLoan.get(r.loan_application_id));
      if (t) t.repos += 1;
    }
    return res.status(200).json({ success: true, from, to, me: session.user_id, callers: [...board.values()] });
  } catch (err) {
    console.error('[leaderboard]', err);
    return sendError(res, 500, 'Could not load leaderboard');
  }
}
