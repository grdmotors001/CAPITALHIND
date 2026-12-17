// GET /api/admin/team-report?role=&from=&to=        -> one summary line per person / dealer
// GET /api/admin/team-report?role=&from=&to=&id=    -> date-wise entries of that person / dealer
// role: tele_caller | team_leader | field_executive | do | dealer
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { fetchAllRows, fetchByIds } from '../_lib/fetchAllRows.js';
import { num, norm, sum, groupBy, doDecision } from '../_lib/teamReport.js';

const col = (key, label, type) => ({ key, label, ...(type ? { type } : {}) });
const LOAN_COLS = 'id, application_no, loan_account_no, vehicle_no, customer_profiles(full_name)';

async function loanMap(s, ids) {
  const rows = await fetchByIds([...new Set(ids.filter(Boolean))], (c) => s.from('loan_applications').select(LOAN_COLS).in('id', c).order('id'));
  return new Map(rows.map((l) => [String(l.id), l]));
}
const loanFields = (l) => ({ customer: l?.customer_profiles?.full_name || '', loan: l?.loan_account_no || l?.application_no || '', vehicle: l?.vehicle_no || '' });
const LOAN_DETAIL = [col('customer', 'Customer'), col('loan', 'Loan'), col('vehicle', 'Vehicle')];
const DETAIL_COLS = [col('date', 'Date', 'datetime'), col('type', 'Type'), ...LOAN_DETAIL, col('amount', 'Amount', 'money'), col('info', 'Details')];

const users = (s, role) => fetchAllRows(() => s.from('users').select('id, full_name, is_active').eq('role', role).order('full_name').order('id'));
const person = (u) => ({ id: u.id, name: `${u.full_name || '—'}${u.is_active === false ? ' (inactive)' : ''}` });

// Calls, PTP and collection for tele callers. Collection = receipts on loans of the registers
// CURRENTLY assigned to the caller (same rule as the leaderboard).
async function callerData(s, { from, to, start, end }) {
  const [callers, registers, loans, receipts, calls, ptps] = await Promise.all([
    users(s, 'tele_caller'),
    fetchAllRows(() => s.from('telecaller_registers').select('id, register_serial_no, assigned_telecaller_id, assigned_by').eq('is_active', true).order('id')),
    fetchAllRows(() => s.from('loan_applications').select('id, physical_register_serial_no').not('physical_register_serial_no', 'is', null).order('id')),
    fetchAllRows(() => s.from('loan_receipts').select('id, loan_application_id, amount, receipt_date, receipt_no, payment_mode').gte('receipt_date', from).lte('receipt_date', to).order('id')),
    fetchAllRows(() => s.from('telecaller_call_logs').select('id, telecaller_id, loan_application_id, outcome, notes, called_at').gte('called_at', start).lt('called_at', end).order('id')),
    fetchAllRows(() => s.from('telecaller_ptp').select('id, telecaller_id, promised_amount').gte('created_at', start).lt('created_at', end).order('id')),
  ]);
  const ownerBySerial = new Map(registers.map((r) => [norm(r.register_serial_no), String(r.assigned_telecaller_id)]));
  const ownerByLoan = new Map(loans.map((l) => [String(l.id), ownerBySerial.get(norm(l.physical_register_serial_no))]));
  const byCaller = {
    calls: groupBy(calls, 'telecaller_id'),
    ptps: groupBy(ptps, 'telecaller_id'),
    registers: groupBy(registers, 'assigned_telecaller_id'),
    receipts: groupBy(receipts, (r) => ownerByLoan.get(String(r.loan_application_id))),
  };
  const loanCount = groupBy([...ownerByLoan.values()].map((id) => ({ id })), 'id');
  const rows = callers.map((u) => {
    const id = String(u.id);
    const c = byCaller.calls.get(id) || [];
    const p = byCaller.ptps.get(id) || [];
    const r = byCaller.receipts.get(id) || [];
    return {
      ...person(u), registers: (byCaller.registers.get(id) || []).length, loans: (loanCount.get(id) || []).length,
      calls: c.length, connected: c.filter((x) => x.outcome === 'connected').length,
      ptp: p.length, ptp_amount: sum(p, 'promised_amount'), receipts: r.length, collection: sum(r, 'amount'),
    };
  });
  return { rows, registers, byCaller };
}

const CALLER_COLS = [col('registers', 'Registers', 'count'), col('loans', 'Loans', 'count'), col('calls', 'Calls', 'count'), col('connected', 'Connected', 'count'),
  col('ptp', 'PTP', 'count'), col('ptp_amount', 'PTP Amount', 'money'), col('receipts', 'Receipts', 'count'), col('collection', 'Collection', 'money')];

const REPORTS = {
  tele_caller: {
    async summary(s, range) {
      const { rows } = await callerData(s, range);
      return { columns: CALLER_COLS, rows };
    },
    async detail(s, range, id) {
      const { byCaller } = await callerData(s, range);
      const calls = byCaller.calls.get(id) || [];
      const receipts = byCaller.receipts.get(id) || [];
      const loans = await loanMap(s, [...calls, ...receipts].map((x) => x.loan_application_id));
      return { columns: DETAIL_COLS, rows: [
        ...calls.map((c) => ({ date: c.called_at, type: 'Call', ...loanFields(loans.get(String(c.loan_application_id))), info: [String(c.outcome).replaceAll('_', ' '), c.notes].filter(Boolean).join(' · ') })),
        ...receipts.map((r) => ({ date: r.receipt_date, type: 'Receipt', ...loanFields(loans.get(String(r.loan_application_id))), amount: num(r.amount), info: `${r.receipt_no} · ${r.payment_mode}` })),
      ] };
    },
  },

  // A team = the tele callers whose registers were assigned by that team leader.
  team_leader: {
    async summary(s, range) {
      const [leaders, data] = await Promise.all([users(s, 'team_leader'), callerData(s, range)]);
      const rows = leaders.map((u) => {
        const ids = new Set(data.registers.filter((r) => String(r.assigned_by) === String(u.id) && r.assigned_telecaller_id).map((r) => String(r.assigned_telecaller_id)));
        const team = data.rows.filter((r) => ids.has(String(r.id)));
        return { ...person(u), callers: team.length, ...Object.fromEntries(CALLER_COLS.map((c) => [c.key, sum(team, c.key)])) };
      });
      return { columns: [col('callers', 'Tele Callers', 'count'), ...CALLER_COLS], rows };
    },
    async detail(s, range, id) {
      const data = await callerData(s, range);
      const ids = new Set(data.registers.filter((r) => String(r.assigned_by) === id && r.assigned_telecaller_id).map((r) => String(r.assigned_telecaller_id)));
      return { columns: [col('name', 'Tele Caller'), ...CALLER_COLS], rows: data.rows.filter((r) => ids.has(String(r.id))) };
    },
  },

  field_executive: {
    async load(s, { from, to, start, end }, id) {
      const only = (q, column) => (id ? q.eq(column, id) : q);
      const receiptCols = 'id, entered_by, loan_application_id, receipt_no, receipt_date, collected_at, amount, payment_mode';
      return Promise.all([
        fetchAllRows(() => only(s.from('loan_receipts').select(receiptCols).eq('collection_source', 'field_executive').gte('receipt_date', from).lte('receipt_date', to), 'entered_by').order('id')),
        fetchAllRows(() => only(s.from('fi_reports').select('id, submitted_by, loan_application_id, created_at, recommendation, remarks').gte('created_at', start).lt('created_at', end), 'submitted_by').order('id')),
        fetchAllRows(() => only(s.from('vehicle_repossessions').select('id, seized_by_fe_id, loan_application_id, repo_date, remarks').gte('repo_date', from).lte('repo_date', to), 'seized_by_fe_id').order('id')),
      ]);
    },
    async summary(s, range) {
      const [fes, [receipts, fi, repos], handovers, pending] = await Promise.all([
        users(s, 'field_executive'),
        this.load(s, range),
        fetchAllRows(() => s.from('cash_handovers').select('id, fe_user_id, amount').gte('handover_date', range.from).lte('handover_date', range.to).order('id')),
        // Cash still with the FE today, whatever the selected dates.
        fetchAllRows(() => s.from('loan_receipts').select('id, entered_by, amount').eq('collection_source', 'field_executive').eq('payment_mode', 'cash').is('cash_handover_id', null).order('id')),
      ]);
      const R = groupBy(receipts, 'entered_by'), F = groupBy(fi, 'submitted_by'), V = groupBy(repos, 'seized_by_fe_id'), H = groupBy(handovers, 'fe_user_id'), P = groupBy(pending, 'entered_by');
      const rows = fes.map((u) => {
        const k = String(u.id);
        return { ...person(u), receipts: (R.get(k) || []).length, collection: sum(R.get(k) || [], 'amount'), handover: sum(H.get(k) || [], 'amount'),
          pending: sum(P.get(k) || [], 'amount'), fi: (F.get(k) || []).length, repos: (V.get(k) || []).length };
      });
      return { columns: [col('receipts', 'Receipts', 'count'), col('collection', 'Collection', 'money'), col('handover', 'Given to Cashier', 'money'),
        col('pending', 'Cash in Hand (today)', 'money'), col('fi', 'FI Reports', 'count'), col('repos', 'Repo', 'count')], rows };
    },
    async detail(s, range, id) {
      const [receipts, fi, repos] = await this.load(s, range, id);
      const loans = await loanMap(s, [...receipts, ...fi, ...repos].map((x) => x.loan_application_id));
      const L = (x) => loanFields(loans.get(String(x.loan_application_id)));
      return { columns: DETAIL_COLS, rows: [
        ...receipts.map((r) => ({ date: r.collected_at || r.receipt_date, type: 'Receipt', ...L(r), amount: num(r.amount), info: `${r.receipt_no} · ${r.payment_mode}` })),
        ...fi.map((f) => ({ date: f.created_at, type: 'FI Report', ...L(f), info: [f.recommendation, f.remarks].filter(Boolean).join(' · ') })),
        ...repos.map((v) => ({ date: v.repo_date, type: 'Repo', ...L(v), info: v.remarks || '' })),
      ] };
    },
  },

  do: {
    history: (s, { start, end }, id) => fetchAllRows(() => {
      const q = s.from('application_status_history').select('id, changed_by, loan_application_id, from_status, to_status, remarks, created_at')
        .eq('changed_by_type', 'do').gte('created_at', start).lt('created_at', end);
      return (id ? q.eq('changed_by', id) : q).order('id');
    }),
    async summary(s, range) {
      const [officers, history] = await Promise.all([users(s, 'do'), this.history(s, range)]);
      const H = groupBy(history, 'changed_by');
      const rows = officers.map((u) => {
        const d = (H.get(String(u.id)) || []).map(doDecision);
        const n = (v) => d.filter((x) => x === v).length;
        return { ...person(u), cases: new Set((H.get(String(u.id)) || []).map((h) => h.loan_application_id)).size,
          approved: n('Approved'), rejected: n('Rejected'), hold: n('Hold'), tvr_positive: n('TVR Positive'), tvr_negative: n('TVR Negative') };
      });
      return { columns: [col('cases', 'Cases', 'count'), col('approved', 'Approved', 'count'), col('rejected', 'Rejected', 'count'), col('hold', 'Hold', 'count'),
        col('tvr_positive', 'TVR Positive', 'count'), col('tvr_negative', 'TVR Negative', 'count')], rows };
    },
    async detail(s, range, id) {
      const history = await this.history(s, range, id);
      const loans = await loanMap(s, history.map((h) => h.loan_application_id));
      return { columns: [col('date', 'Date', 'datetime'), col('type', 'Decision'), ...LOAN_DETAIL, col('info', 'Remarks')],
        rows: history.map((h) => ({ date: h.created_at, type: doDecision(h), ...loanFields(loans.get(String(h.loan_application_id))), info: h.remarks || '' })) };
    },
  },

  dealer: {
    apps: (s, { start, end }, id) => fetchAllRows(() => {
      const q = s.from('loan_applications').select(`${LOAN_COLS}, dealer_id, application_status, loan_amount_requested, created_at`).gte('created_at', start).lt('created_at', end);
      return (id ? q.eq('dealer_id', id) : q).order('id');
    }),
    async summary(s, range) {
      const [dealers, apps] = await Promise.all([
        fetchAllRows(() => s.from('dealer_master').select('id, dealer_name, is_active').order('dealer_name').order('id')),
        this.apps(s, range),
      ]);
      const A = groupBy(apps, 'dealer_id');
      const rows = dealers.map((d) => {
        const a = A.get(String(d.id)) || [];
        const n = (...st) => a.filter((x) => st.includes(x.application_status));
        const done = n('approved', 'sanctioned', 'disbursed');
        return { id: d.id, name: `${d.dealer_name}${d.is_active === false ? ' (inactive)' : ''}`, applications: a.length,
          pending: n('draft', 'submitted', 'fi_pending', 'fi_done').length, approved: done.length, disbursed: n('disbursed').length,
          rejected: n('rejected').length, amount: sum(a, 'loan_amount_requested'), approved_amount: sum(done, 'loan_amount_requested') };
      });
      return { columns: [col('applications', 'Applications', 'count'), col('pending', 'Pending', 'count'), col('approved', 'Approved', 'count'),
        col('disbursed', 'Disbursed', 'count'), col('rejected', 'Rejected', 'count'), col('amount', 'Loan Amount', 'money'), col('approved_amount', 'Approved Amount', 'money')], rows };
    },
    async detail(s, range, id) {
      const apps = await this.apps(s, range, id);
      return { columns: [col('date', 'Date', 'datetime'), ...LOAN_DETAIL, col('type', 'Status'), col('amount', 'Loan Amount', 'money')],
        rows: apps.map((a) => ({ date: a.created_at, ...loanFields(a), type: String(a.application_status || '').replaceAll('_', ' '), amount: num(a.loan_amount_requested) })) };
    },
  },
};

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  if (!requireAdminAuth(req, res)) return;
  try {
    const role = String(req.query?.role || '');
    const report = REPORTS[role];
    if (!report) return sendError(res, 422, 'Please select a report.');
    const { from, to } = req.query;
    const valid = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));
    if (!valid(from) || !valid(to) || from > to) return sendError(res, 422, 'Please select a valid From and To date.');
    const range = { from, to, start: new Date(`${from}T00:00:00+05:30`).toISOString(), end: new Date(Date.parse(`${to}T00:00:00+05:30`) + 86400000).toISOString() };
    const id = String(req.query?.id || '').trim();
    const s = getSupabase();
    const out = id ? await report.detail(s, range, id) : await report.summary(s, range);
    if (id) out.rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    return res.status(200).json({ success: true, ...out });
  } catch (e) {
    console.error('[admin/team-report]', e.message || e);
    return sendError(res, 500, `Could not load report.${e?.message ? ` (${e.message})` : ''}`);
  }
}
