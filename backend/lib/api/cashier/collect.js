// POST /api/cashier/collect — Head Office cashier receives cash from an FE (receipt-wise).
//   body: { fe_user_id, receipt_ids: [..], handover_date?, remarks? }
// Handover amount = total of the ticked receipts. Those receipts get linked to this handover.
import { getSupabase } from '../_lib/supabase.js';
import { requireCashierAuth, sendError, methodGuard } from '../_lib/auth.js';
import { num } from '../_lib/cashHelpers.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireCashierAuth(req, res);
  if (!session) return;
  try {
    const { fe_user_id, receipt_ids, handover_date, remarks } = req.body || {};
    const ids = [...new Set(Array.isArray(receipt_ids) ? receipt_ids.map(String) : [])];
    if (!fe_user_id || !ids.length) return sendError(res, 422, 'A Field Executive and at least one receipt must be selected.');

    const s = getSupabase();
    const { data: fe, error: feErr } = await s.from('users').select('id, full_name')
      .eq('id', fe_user_id).eq('role', 'field_executive').maybeSingle();
    if (feErr) return sendError(res, 500, 'Could not verify Field Executive.');
    if (!fe) return sendError(res, 404, 'Field Executive not found.');

    const { data: rows, error: rErr } = await s.from('loan_receipts').select('id, amount')
      .in('id', ids).eq('entered_by', fe_user_id).eq('collection_source', 'field_executive').is('cash_handover_id', null);
    if (rErr) return sendError(res, 500, 'Could not verify receipts (migration 0039 chalayi?).');
    if ((rows || []).length !== ids.length) return sendError(res, 409, 'Some receipts have already been handed over or do not belong to this FE. Please refresh the page.');
    const total = Math.round(rows.reduce((t, r) => t + num(r.amount), 0) * 100) / 100;
    if (!(total > 0)) return sendError(res, 422, 'Receipts total is zero.');

    const handoverNo = `CASH-HO-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${Date.now().toString().slice(-7)}`;
    const { data: ho, error: hErr } = await s.from('cash_handovers').insert({
      fe_user_id, cashier_staff_id: session.staff_user_id, handover_no: handoverNo, amount: total,
      handover_date: handover_date || new Date().toISOString().slice(0, 10),
      remarks: String(remarks || '').trim() || null,
    }).select('id, handover_no, amount, handover_date, remarks, created_at').single();
    if (hErr) { console.error('[cashier/collect]', hErr.message); return sendError(res, 500, 'Could not record cash handover.'); }

    const { data: linked, error: lErr } = await s.from('loan_receipts')
      .update({ cash_handover_id: ho.id }).in('id', ids).is('cash_handover_id', null).select('id');
    if (lErr || (linked || []).length !== ids.length) {
      // race / failure: roll everything back.
      await s.from('loan_receipts').update({ cash_handover_id: null }).eq('cash_handover_id', ho.id);
      await s.from('cash_handovers').delete().eq('id', ho.id);
      console.error('[cashier/collect] link failed', lErr?.message);
      return sendError(res, 409, 'Could not link receipts (someone else may have just taken the handover). Refresh and try again.');
    }

    return res.status(200).json({
      success: true,
      message: `₹${total.toLocaleString('en-IN')} received from ${fe.full_name} (${ids.length} receipt${ids.length > 1 ? 's' : ''}).`,
      handover: ho,
    });
  } catch (err) {
    console.error('[cashier/collect] unhandled', err);
    return sendError(res, 500, 'Could not record cash handover.');
  }
}
