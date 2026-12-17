// GET /api/grd-dealer-loans
// Private bridge used by GRD Motors to read CHFPL loan status.
// Authenticates with X-GRD-BRIDGE-SECRET.
import { getSupabase } from '../lib/api/_lib/supabase.js';
import { sendError, methodGuard } from '../lib/api/_lib/auth.js';
import { ensureGrdDealer } from '../lib/api/_lib/ensure-grd-dealer.js';

// POST: GRD bill katne par chassis / motor / vehicle no. aur HP loan me bharta hai.
async function saveBillVehicle(req, res) {
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const loanId = Number(body.chfpl_loan_id || 0);
  const dealerId = Number(body.grd_dealer_id || 0);
  const clean = v => String(v ?? '').trim().toUpperCase();
  const chassis = clean(body.chassis_no);
  if (!loanId || !dealerId || !chassis) return sendError(res, 400, 'Loan, dealer and chassis no. are required');

  try {
    const supabase = getSupabase();
    const { data: loan, error } = await supabase
      .from('loan_applications')
      .select('id, chassis_no, dealer_master!inner(grd_dealer_id)')
      .eq('id', loanId)
      .maybeSingle();
    if (error) throw error;
    if (!loan || Number(loan.dealer_master?.grd_dealer_id) !== dealerId) return sendError(res, 404, 'Loan not found for this dealer');
    // Loan par pehle se dusra chassis ho to overwrite nahi karte (galat link se bachne ke liye).
    if (clean(loan.chassis_no) && clean(loan.chassis_no) !== chassis) return sendError(res, 409, 'Loan already has a different chassis no.');

    const patch = { chassis_no: chassis };
    if (clean(body.motor_no)) patch.engine_no = clean(body.motor_no);
    if (clean(body.vehicle_no)) patch.vehicle_no = clean(body.vehicle_no);
    if (clean(body.hypothecation)) patch.hypothecation = String(body.hypothecation).trim();
    // Loan yahan nahi khulta: case GRD REVIEW tab me jata hai, staff wahan se open karta hai.
    const review = { grd_billed_at: new Date().toISOString(), grd_bill_no: String(body.bill_no || '').trim() || null };
    let { error: updateErr } = await supabase.from('loan_applications').update({ ...patch, ...review }).eq('id', loanId);
    if (updateErr && /grd_bill|column|schema cache/i.test(updateErr.message || '')) {
      console.warn('[grd-dealer-loans/bill] migration 0067 not run:', updateErr.message);
      ({ error: updateErr } = await supabase.from('loan_applications').update(patch).eq('id', loanId));
    }
    if (updateErr) throw updateErr;
    return res.status(200).json({ success: true, updated: Object.keys(patch) });
  } catch (err) {
    console.error('[grd-dealer-loans/bill]', err);
    return sendError(res, 500, 'Could not save bill vehicle detail');
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST' && !methodGuard(req, res, 'GET')) return;

  const expected = String(process.env.CHFPL_GRD_BRIDGE_SECRET || '');
  const supplied = String(req.headers['x-grd-bridge-secret'] || '');
  if (!expected || !supplied || supplied !== expected) {
    return sendError(res, 401, 'Invalid GRD bridge secret');
  }

  if (req.method === 'POST') return saveBillVehicle(req, res);

  const grdDealerId = Number(req.query?.grd_dealer_id || 0);
  const grdDealerCode = String(req.query?.grd_dealer_code || '').trim();
  const requestedStatuses = String(req.query?.status || '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);

  const supabase = getSupabase();

  try {
    let dealers;
    let dealerIds;
    if (Number.isInteger(grdDealerId) && grdDealerId > 0) {
      const dealer = await ensureGrdDealer({ grdDealerId, dealerCode: grdDealerCode || undefined });
      dealers = [dealer];
      dealerIds = [dealer.id];
    } else {
      const { data, error } = await supabase
        .from('dealer_master')
        .select('id, dealer_name, dealer_code, grd_dealer_id')
        .not('grd_dealer_id', 'is', null);
      if (error) throw error;
      dealers = data || [];
      dealerIds = dealers.map(d => d.id);
    }
    if (!dealerIds.length) return res.status(200).json({ success: true, applications: [] });

    // Supabase returns at most 1000 rows per request, so read in pages.
    const PAGE = 1000;
    const applications = [];
    for (let from = 0; ; from += PAGE) {
      let query = supabase
        .from('loan_applications')
        .select(`
          id,
          application_no,
          application_status,
          lifecycle_status,
          tvr_status,
          loan_account_no,
          vehicle_no,
          chassis_no,
          do_no,
          loan_amount_requested,
          tenure_months,
          submitted_at,
          dealer_id,
          customer_profiles(full_name, phone),
          vehicle_model_master(model_name, grd_model_id, grd_model_code)
        `)
        .in('dealer_id', dealerIds)
        .order('submitted_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + PAGE - 1);

      if (requestedStatuses.length) {
        query = query.in('application_status', requestedStatuses);
      }

      const { data, error } = await query;
      if (error) throw error;
      applications.push(...(data || []));
      if (!data || data.length < PAGE) break;
    }

    const dealerMap = new Map((dealers || []).map(d => [d.id, d]));
    const rows = (applications || []).map(row => ({
      id: row.id,
      application_no: row.application_no,
      status: row.application_status,
      lifecycle_status: row.lifecycle_status || null,
      tvr_status: row.tvr_status || null,
      loan_account_no: row.loan_account_no,
      vehicle_no: row.vehicle_no || null,
      chassis_no: row.chassis_no || null,
      do_no: row.do_no || null,
      loan_amount_requested: Number(row.loan_amount_requested || 0),
      tenure_months: row.tenure_months,
      submitted_at: row.submitted_at,
      grd_dealer_id: dealerMap.get(row.dealer_id)?.grd_dealer_id || null,
      dealer_name: dealerMap.get(row.dealer_id)?.dealer_name || null,
      dealer_code: dealerMap.get(row.dealer_id)?.dealer_code || null,
      customer_name: row.customer_profiles?.full_name || null,
      customer_phone: row.customer_profiles?.phone || null,
      vehicle_model_name: row.vehicle_model_master?.model_name || null,
      grd_model_id: row.vehicle_model_master?.grd_model_id || null,
      grd_model_code: row.vehicle_model_master?.grd_model_code || null,
    }));

    return res.status(200).json({ success: true, applications: rows });
  } catch (err) {
    console.error('[grd-dealer-loans]', err);
    return sendError(res, 500, 'Could not load GRD loan status from CHFPL');
  }
}
