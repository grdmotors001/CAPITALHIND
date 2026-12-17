// POST /api/field-executive/collect-cash
// Field Executive may collect EMI cash against an assigned approved, sanctioned, or disbursed loan.
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireUserAuth(req, res, ['field_executive']);
  if (!session) return;

  try {
    const { loan_application_id, amount, receipt_date, remarks, latitude, longitude, accuracy, location_status } = req.body || {};
    const numericAmount = Number(amount);
    if (!loan_application_id || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      return sendError(res, 422, 'Loan and a valid cash amount are required.');
    }

    const supabase = getSupabase();
    const { data: loan, error: loanErr } = await supabase
      .from('loan_applications')
      .select('id, application_no, loan_account_no, application_status, assigned_fe_id, fi_executive_name, customer_profiles(full_name, phone)')
      .eq('id', loan_application_id)
      .maybeSingle();

    if (loanErr) return sendError(res, 500, 'Could not verify loan.');
    if (!loan) return sendError(res, 404, 'Loan not found.');

    let canCollect = loan.assigned_fe_id === session.user_id;
    // Legacy imports may have only stored the FE name. Allow the fallback only
    // when that name maps to exactly one active Field Executive (the logged-in user).
    if (!canCollect && !loan.assigned_fe_id) {
      const { data: me, error: meErr } = await supabase
        .from('users')
        .select('id, full_name, role, is_active')
        .eq('id', session.user_id)
        .maybeSingle();
      if (meErr) return sendError(res, 500, 'Could not verify Field Executive.');
      if (me?.role === 'field_executive' && me.is_active && me.full_name && ['approved', 'sanctioned', 'disbursed'].includes(loan.application_status)) {
        const { data: matches, error: matchErr } = await supabase
          .from('users')
          .select('id')
          .eq('role', 'field_executive')
          .eq('is_active', true)
          .ilike('full_name', me.full_name);
        if (matchErr) return sendError(res, 500, 'Could not verify Field Executive.');
        canCollect = (matches || []).length === 1
          && matches[0].id === session.user_id
          && String(loan.fi_executive_name || '').trim().toLowerCase() === String(me.full_name).trim().toLowerCase();
      }
    }
    if (!canCollect) {
      return sendError(res, 403, 'This loan is not assigned to you.');
    }
    if (!['approved', 'sanctioned', 'disbursed'].includes(loan.application_status)) {
      return sendError(res, 422, 'EMI cash collection is allowed only for approved, sanctioned, or disbursed loans.');
    }

    const receiptNo = `FE-CASH-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${Date.now().toString().slice(-7)}`;
    const collectedAt = new Date().toISOString();
    const { data: receipt, error: receiptErr } = await supabase
      .from('loan_receipts')
      .insert({
        loan_application_id,
        receipt_no: receiptNo,
        receipt_date: receipt_date || collectedAt.slice(0,10),
        amount: numericAmount,
        payment_mode: 'cash',
        remarks: String(remarks || '').trim() || null,
        entered_by: session.user_id,
      })
      .select('*')
      .single();

    if (receiptErr) {
      console.error('[field-executive/collect-cash]', receiptErr.message);
      return sendError(res, 500, 'Could not save cash collection.');
    }

    // These metadata columns are optional for backwards compatibility. The
    // receipt itself is saved using only the base loan_receipts columns, then
    // metadata is added when the newer migration is present.
    await supabase.from('loan_receipts').update({ collection_source: 'field_executive', collected_at: collectedAt }).eq('id', receipt.id);
    // Where the FE was when the receipt was cut (admin can see it in the Receipts register).
    // Best-effort: a missing GPS fix must never block a cash receipt.
    const lat = latitude === '' || latitude == null ? null : Number(latitude);
    const lng = longitude === '' || longitude == null ? null : Number(longitude);
    const geoOk = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    const acc = Number(accuracy);
    const { error: geoErr } = await supabase.from('loan_receipts').update({
      collect_latitude: geoOk ? lat : null,
      collect_longitude: geoOk ? lng : null,
      collect_accuracy_m: geoOk && Number.isFinite(acc) ? Math.round(acc * 10) / 10 : null,
      collect_location_status: geoOk ? 'captured' : (location_status === 'denied' ? 'denied' : 'unavailable'),
    }).eq('id', receipt.id);
    if (geoErr) console.error('[field-executive/collect-cash] location not saved (run migration 0063)', geoErr.message);
    await supabase.from('loan_applications')
      .update({ receipt_entry_manual: true })
      .eq('id', loan_application_id);

    return res.status(200).json({
      success: true,
      message: `Cash collection of ₹${numericAmount.toLocaleString('en-IN')} recorded.`,
      receipt: {
        id: receipt.id,
        receipt_no: receipt.receipt_no,
        receipt_date: receipt.receipt_date,
        amount: receipt.amount,
        customer_name: loan.customer_profiles?.full_name || null,
        customer_phone: loan.customer_profiles?.phone || null,
        application_no: loan.application_no || null,
        loan_account_no: loan.loan_account_no || null,
        vehicle_no: loan.vehicle_no || null,
        payment_mode: 'cash',
        collected_at: collectedAt,
      },
    });
  } catch (err) {
    console.error('[field-executive/collect-cash] unhandled', err);
    return sendError(res, 500, 'Could not save cash collection.');
  }
}
