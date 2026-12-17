// POST /api/tele-caller/request-pickup
// Tele Caller: customer ne kaha "yahan se collection utha lo" -> FE ke trip plan me stop add.
// Body: { loan_application_id, location_type:'home'|'other', address?, landmark?,
//         latitude?, longitude?, location_text? (pasted "lat,lng" or Google Maps link),
//         expected_amount?, visit_date?, time_slot?, contact_phone?, notes?, visit_type? }
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { toNum, isValidLatLng, parseLatLng } from '../_lib/geo.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireUserAuth(req, res, ['tele_caller', 'team_leader']);
  if (!session) return;

  try {
    const b = req.body || {};
    const loanId = String(b.loan_application_id || '').trim();
    const locationType = b.location_type === 'other' ? 'other' : 'home';
    const visitType = ['collection', 'fi', 'other'].includes(b.visit_type) ? b.visit_type : 'collection';
    if (!loanId) return sendError(res, 422, 'Loan is required');

    let lat = toNum(b.latitude);
    let lng = toNum(b.longitude);
    if ((lat == null || lng == null) && b.location_text) {
      const p = parseLatLng(b.location_text);
      if (p) ({ latitude: lat, longitude: lng } = p);
      else if (!b.address) return sendError(res, 422, 'Could not read coordinates from the location text. Paste "lat,lng" or a full Google Maps link, or type the address.');
    }
    if ((lat == null) !== (lng == null)) return sendError(res, 422, 'Latitude and longitude both are required');
    if (lat != null && !isValidLatLng(lat, lng)) return sendError(res, 422, 'Invalid coordinates');

    const visitDate = String(b.visit_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) return sendError(res, 422, 'Invalid visit date');
    const amount = toNum(b.expected_amount);
    if (amount != null && amount < 0) return sendError(res, 422, 'Invalid amount');

    const supabase = getSupabase();

    // Tele Caller sees only loans of own active registers (same rule as log-call).
    const { data: app } = await supabase.from('loan_applications')
      .select('id, assigned_fe_id, physical_register_serial_no, customer_profiles(id, address, city, phone, home_latitude, home_longitude)')
      .eq('id', loanId).maybeSingle();
    if (!app) return sendError(res, 404, 'Loan case not found');
    if (session.role === 'tele_caller') {
      const { data: reg } = await supabase.from('telecaller_registers').select('register_serial_no')
        .eq('assigned_telecaller_id', session.user_id).eq('is_active', true);
      const serials = (reg || []).map(r => r.register_serial_no);
      if (!serials.includes(app.physical_register_serial_no)) return sendError(res, 403, 'This loan is not assigned to you');
    }

    // FE: explicit choice > loan's assigned FE
    const feId = b.assigned_fe_id || app.assigned_fe_id || null;
    if (!feId) return sendError(res, 422, 'No Field Executive is assigned to this loan. Select a Field Executive.');
    const { data: fe } = await supabase.from('users').select('id, role, is_active').eq('id', feId).maybeSingle();
    if (!fe || fe.role !== 'field_executive' || !fe.is_active) return sendError(res, 422, 'Invalid Field Executive');

    const cp = Array.isArray(app.customer_profiles) ? app.customer_profiles[0] : app.customer_profiles;
    let address = String(b.address || '').trim();
    let geoSource = lat != null ? 'telecaller' : null;
    if (locationType === 'home') {
      if (!address) address = [cp?.address, cp?.city].filter(Boolean).join(', ');
      if (lat == null && cp?.home_latitude != null && cp?.home_longitude != null) {
        lat = Number(cp.home_latitude); lng = Number(cp.home_longitude); geoSource = 'fe_pin';
      }
    }
    if (!address && lat == null) return sendError(res, 422, 'Address or location coordinates are required');

    const { data, error } = await supabase.from('collection_visits').insert({
      loan_application_id: loanId,
      requested_by: session.user_id,
      assigned_fe_id: feId,
      visit_type: visitType,
      location_type: locationType,
      address: address || null,
      landmark: String(b.landmark || '').trim() || null,
      latitude: lat, longitude: lng, geo_source: geoSource,
      contact_phone: String(b.contact_phone || cp?.phone || '').trim() || null,
      expected_amount: amount,
      visit_date: visitDate,
      time_slot: String(b.time_slot || '').trim() || null,
      notes: String(b.notes || '').trim() || null,
    }).select('*').single();
    if (error) {
      console.error('[tele-caller/request-pickup]', error.message);
      return sendError(res, 500, 'Could not create pickup request');
    }
    return res.status(200).json({ success: true, message: 'Pickup added to Field Executive trip plan.', visit: data });
  } catch (err) {
    console.error('[tele-caller/request-pickup] unhandled', err);
    return sendError(res, 500, 'Could not create pickup request');
  }
}
