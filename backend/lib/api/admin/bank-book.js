// GET /api/admin/bank-book?bank_account_id=1&from=YYYY-MM-DD&to=YYYY-MM-DD
// Bank-wise statement: receipts credited to this bank + manual bank entries, with running balance.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { fetchAll, num } from '../_lib/cashHelpers.js';

const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const r2 = (n) => Math.round(n * 100) / 100;

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  if (!requireAdminAuth(req, res)) return;
  try {
    const q = req.query || {};
    const bankId = Number(q.bank_account_id);
    if (!Number.isInteger(bankId) || bankId <= 0) return sendError(res, 422, 'Please select a bank account.');
    const today = istToday();
    const from = isDate(q.from) ? q.from : today.slice(0, 8) + '01';
    const to = isDate(q.to) ? q.to : today;
    const s = getSupabase();

    const { data: bank, error: be } = await s.from('bank_accounts').select('*').eq('id', bankId).maybeSingle();
    if (be) throw be;
    if (!bank) return sendError(res, 404, 'Bank account not found.');

    const receipts = await fetchAll(s, 'loan_receipts',
      'id, receipt_no, receipt_date, amount, payment_mode, reference_no, remarks, loan_applications(loan_account_no, application_no, customer_profiles(full_name))',
      (x) => x.eq('bank_account_id', bankId).order('receipt_date').order('id'));
    const entries = await fetchAll(s, 'bank_entries', '*', (x) => x.eq('bank_account_id', bankId).order('entry_date').order('id'));

    const all = [
      ...receipts.map((r) => ({
        key: `r${r.id}`, date: String(r.receipt_date).slice(0, 10), kind: 'receipt', ref: r.receipt_no,
        particulars: `Receipt · ${r.loan_applications?.loan_account_no || r.loan_applications?.application_no || '—'} · ${r.loan_applications?.customer_profiles?.full_name || 'Customer'}`,
        mode: String(r.receipt_no || '').startsWith('ONL-') ? 'Online (Cashfree)' : r.payment_mode,
        credit: num(r.amount), debit: 0,
      })),
      ...entries.map((e) => ({
        key: `e${e.id}`, entry_id: e.id, date: String(e.entry_date).slice(0, 10), kind: 'entry', ref: e.reference_no || '—',
        particulars: e.particulars, mode: 'Manual entry', credit: num(e.credit), debit: num(e.debit),
      })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));

    let opening = num(bank.opening_balance);
    for (const t of all) if (t.date < from) opening += t.credit - t.debit;

    let bal = opening;
    const rows = [];
    for (const t of all) {
      if (t.date < from || t.date > to) continue;
      bal += t.credit - t.debit;
      rows.push({ ...t, balance: r2(bal) });
    }
    const credits = rows.reduce((n, t) => n + t.credit, 0);
    const debits = rows.reduce((n, t) => n + t.debit, 0);
    return res.status(200).json({
      success: true, bank, from, to, rows,
      totals: { opening: r2(opening), credits: r2(credits), debits: r2(debits), closing: r2(opening + credits - debits) },
    });
  } catch (e) {
    console.error('[admin/bank-book]', e?.message || e);
    return sendError(res, 500, 'Could not load Bank Book.');
  }
}
