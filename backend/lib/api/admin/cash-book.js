// GET /api/admin/cash-book?from=YYYY-MM-DD&to=YYYY-MM-DD&fe_id=UUID
// Head Office Cash Book: how much cash came from which FE, and which receipts in each handover
// (receipt no, amount, vehicle no). Admin-only.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { fetchAll, feCashOnly, num } from '../_lib/cashHelpers.js';

const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  if (!requireAdminAuth(req, res)) return;
  try {
    const q = req.query || {};
    const today = istToday();
    const from = isDate(q.from) ? q.from : today.slice(0, 8) + '01';
    const to = isDate(q.to) ? q.to : today;
    const feFilter = q.fe_id ? String(q.fe_id) : null;
    const s = getSupabase();

    const { data: fes, error: feErr } = await s.from('users').select('id, full_name, phone').eq('role', 'field_executive');
    if (feErr) throw feErr;

    const handovers = await fetchAll(s, 'cash_handovers',
      'id, fe_user_id, handover_no, amount, handover_date, remarks, created_at, staff_accounts(username)',
      (qq) => {
        let x = qq.gte('handover_date', from).lte('handover_date', to)
          .order('handover_date', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false });
        if (feFilter) x = x.eq('fe_user_id', feFilter);
        return x;
      });

    // In handovers ki receipts.
    const receiptsByHo = {};
    const ids = handovers.map((h) => h.id);
    for (let i = 0; i < ids.length; i += 150) {
      const { data, error } = await s.from('loan_receipts')
        .select('id, receipt_no, receipt_date, amount, cash_handover_id, loan_applications(application_no, vehicle_no, customer_profiles(full_name))')
        .in('cash_handover_id', ids.slice(i, i + 150)).order('created_at', { ascending: true });
      if (error) throw error;
      (data || []).forEach((r) => {
        (receiptsByHo[r.cash_handover_id] ||= []).push({
          id: r.id, receipt_no: r.receipt_no, receipt_date: r.receipt_date, amount: r.amount,
          vehicle_no: r.loan_applications?.vehicle_no || null,
          application_no: r.loan_applications?.application_no || null,
          customer_name: r.loan_applications?.customer_profiles?.full_name || null,
        });
      });
    }

    // How much the FE currently holds (all-time).
    const allReceipts = await fetchAll(s, 'loan_receipts', 'entered_by, amount', feCashOnly);
    const allHandovers = await fetchAll(s, 'cash_handovers', 'fe_user_id, amount');
    const collected = {}, handed = {};
    allReceipts.forEach((r) => { collected[r.entered_by] = (collected[r.entered_by] || 0) + num(r.amount); });
    allHandovers.forEach((h) => { handed[h.fe_user_id] = (handed[h.fe_user_id] || 0) + num(h.amount); });

    const byFe = new Map();
    (fes || []).forEach((fe) => {
      if (feFilter && fe.id !== feFilter) return;
      byFe.set(fe.id, {
        fe_id: fe.id, fe_name: fe.full_name, phone: fe.phone || null,
        total_received: 0, handover_count: 0, receipt_count: 0,
        in_hand: Math.max(0, (collected[fe.id] || 0) - (handed[fe.id] || 0)), handovers: [],
      });
    });
    handovers.forEach((h) => {
      const row = byFe.get(h.fe_user_id);
      if (!row) return;
      const receipts = receiptsByHo[h.id] || [];
      row.total_received += num(h.amount);
      row.handover_count += 1;
      row.receipt_count += receipts.length;
      row.handovers.push({
        id: h.id, handover_no: h.handover_no, handover_date: h.handover_date, amount: h.amount,
        remarks: h.remarks, cashier: h.staff_accounts?.username || null, receipts,
      });
    });

    const list = [...byFe.values()]
      .filter((r) => r.handover_count > 0 || r.in_hand > 0)
      .sort((a, b) => b.total_received - a.total_received || a.fe_name.localeCompare(b.fe_name));

    return res.status(200).json({
      success: true,
      range: { from, to },
      total_received: list.reduce((t, r) => t + r.total_received, 0),
      handover_count: list.reduce((t, r) => t + r.handover_count, 0),
      receipt_count: list.reduce((t, r) => t + r.receipt_count, 0),
      total_in_hand_with_fe: list.reduce((t, r) => t + r.in_hand, 0),
      field_executives: list,
      all_field_executives: (fes || []).map((f) => ({ id: f.id, name: f.full_name })),
    });
  } catch (e) {
    console.error('[admin/cash-book]', e.message || e);
    return sendError(res, 500, 'Could not load cash book (migration 0039 chalayi?)');
  }
}
