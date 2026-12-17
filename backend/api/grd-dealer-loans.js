// GET /api/grd-dealer-loans
// Private bridge used by GRD Motors to read CHFPL loan status.
// Authenticates with X-GRD-BRIDGE-SECRET.
import { getSupabase } from '../lib/api/_lib/supabase.js';
import { sendError, methodGuard } from '../lib/api/_lib/auth.js';
import { ensureGrdDealer } from '../lib/api/_lib/ensure-grd-dealer.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;

  const expected = String(process.env.CHFPL_GRD_BRIDGE_SECRET || '');
  const supplied = String(req.headers['x-grd-bridge-secret'] || '');
  if (!expected || !supplied || supplied !== expected) {
    return sendError(res, 401, 'Invalid GRD bridge secret');
  }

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
