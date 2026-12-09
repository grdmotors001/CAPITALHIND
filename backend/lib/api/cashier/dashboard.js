// GET /api/cashier/dashboard — live cash held by every Field Executive.
// pending_receipts = FE ki wo cash receipts jo abhi Head Office ko handover nahi hui (cashier inhe tick karke leta hai).
import { getSupabase } from '../_lib/supabase.js';
import { requireCashierAuth, sendError, methodGuard } from '../_lib/auth.js';
import { fetchAll, feCashOnly, num } from '../_lib/cashHelpers.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireCashierAuth(req, res);
  if (!session) return;
  try {
    const s = getSupabase();
    const { data: fes, error: feErr } = await s.from('users')
      .select('id, full_name, phone, profile_photo, is_active').eq('role', 'field_executive').order('full_name');
    if (feErr) throw feErr;
    const feIds = new Set((fes || []).map((f) => f.id));

    const receipts = (await fetchAll(
      s, 'loan_receipts',
      'id, entered_by, receipt_no, receipt_date, amount, created_at, cash_handover_id, loan_applications(application_no, vehicle_no, customer_profiles(full_name))',
      (q) => feCashOnly(q).order('created_at', { ascending: false }).order('id', { ascending: false })
    )).filter((r) => feIds.has(r.entered_by));
    const handovers = (await fetchAll(
      s, 'cash_handovers',
      'id, fe_user_id, handover_no, amount, handover_date, remarks, created_at, staff_accounts(username)',
      (q) => q.order('created_at', { ascending: false }).order('id', { ascending: false })
    ));

    const byFe = new Map((fes || []).map((fe) => [fe.id, { ...fe, total_collected: 0, total_handed_over: 0, cash_in_hand: 0, pending_count: 0 }]));
    receipts.forEach((r) => { const x = byFe.get(r.entered_by); if (x) { x.total_collected += num(r.amount); if (!r.cash_handover_id) x.pending_count += 1; } });
    handovers.forEach((h) => { const x = byFe.get(h.fe_user_id); if (x) x.total_handed_over += num(h.amount); });
    const field_executives = [...byFe.values()].map((x) => ({ ...x, cash_in_hand: Math.max(0, x.total_collected - x.total_handed_over) }));

    const shape = (r) => ({
      id: r.id, entered_by: r.entered_by, receipt_no: r.receipt_no, receipt_date: r.receipt_date, amount: r.amount,
      created_at: r.created_at, handed_over: !!r.cash_handover_id,
      application_no: r.loan_applications?.application_no || null,
      vehicle_no: r.loan_applications?.vehicle_no || null,
      customer_name: r.loan_applications?.customer_profiles?.full_name || null,
    });
    const rcptCount = {};
    receipts.forEach((r) => { if (r.cash_handover_id) rcptCount[r.cash_handover_id] = (rcptCount[r.cash_handover_id] || 0) + 1; });

    return res.status(200).json({
      success: true,
      field_executives,
      total_cash_in_hand: field_executives.reduce((t, x) => t + x.cash_in_hand, 0),
      pending_receipts: receipts.filter((r) => !r.cash_handover_id).map(shape),
      recent_receipts: receipts.slice(0, 50).map(shape),
      recent_handovers: handovers.slice(0, 50).map((h) => ({
        id: h.id, fe_user_id: h.fe_user_id, handover_no: h.handover_no, amount: h.amount, handover_date: h.handover_date,
        remarks: h.remarks, created_at: h.created_at, cashier: h.staff_accounts?.username || null, receipt_count: rcptCount[h.id] || 0,
      })),
    });
  } catch (err) {
    console.error('[cashier/dashboard]', err.message || err);
    return sendError(res, 500, 'Could not load cash dashboard (migration 0039 chalayi?)');
  }
}
