// /api/field-executive/trip-plan
//   GET  ?date=YYYY-MM-DD   -> today's stops (pickup/collection visits + pending FI) + earlier pending ones
//   POST { action, ... }    -> reorder | set_location | complete | skip | add_stop
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError } from '../_lib/auth.js';
import { toNum, isValidLatLng, parseLatLng } from '../_lib/geo.js';

const LOAN_SELECT = `id, application_no, loan_account_no, application_status, vehicle_no, emi_amount,
  customer_profiles ( full_name, phone, address, city, pincode, home_latitude, home_longitude )`;

const num = (v) => (v == null ? null : Number(v));

function shapeVisit(v, loan) {
  const cp = Array.isArray(loan?.customer_profiles) ? loan.customer_profiles[0] : loan?.customer_profiles;
  const useHome = v.latitude == null && v.location_type === 'home' && cp?.home_latitude != null;
  return {
    id: v.id,
    kind: 'visit',
    visit_type: v.visit_type,
    location_type: v.location_type,
    loan_application_id: v.loan_application_id,
    application_no: loan?.application_no || null,
    loan_account_no: loan?.loan_account_no || null,
    vehicle_no: loan?.vehicle_no || null,
    customer_name: cp?.full_name || null,
    customer_phone: v.contact_phone || cp?.phone || null,
    address: v.address || [cp?.address, cp?.city].filter(Boolean).join(', ') || null,
    landmark: v.landmark,
    latitude: useHome ? num(cp.home_latitude) : num(v.latitude),
    longitude: useHome ? num(cp.home_longitude) : num(v.longitude),
    geo_source: useHome ? 'fe_pin' : v.geo_source,
    expected_amount: num(v.expected_amount) ?? num(loan?.emi_amount),
    visit_date: v.visit_date,
    time_slot: v.time_slot,
    notes: v.notes,
    status: v.status,
    sort_order: v.sort_order,
  };
}

export default async function handler(req, res) {
  const session = requireUserAuth(req, res, ['field_executive']);
  if (!session) return;
  const supabase = getSupabase();

  try {
    if (req.method === 'GET') {
      const date = String(req.query?.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return sendError(res, 422, 'Invalid date');

      // pending visits for date or earlier (so missed ones don't disappear) + done today
      const { data: visits, error } = await supabase.from('collection_visits')
        .select('*')
        .eq('assigned_fe_id', session.user_id)
        .or(`and(status.eq.pending,visit_date.lte.${date}),and(status.in.(done,skipped),visit_date.eq.${date})`)
        .order('sort_order', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: true })
        .limit(200);
      if (error) {
        console.error('[fe/trip-plan] visits', error.message);
        return sendError(res, 500, 'Could not load trip plan');
      }

      const loanIds = [...new Set((visits || []).map(v => v.loan_application_id))];
      const loanMap = new Map();
      if (loanIds.length) {
        const { data: loans } = await supabase.from('loan_applications').select(LOAN_SELECT).in('id', loanIds);
        (loans || []).forEach(l => loanMap.set(l.id, l));
      }
      const stops = (visits || []).map(v => shapeVisit(v, loanMap.get(v.loan_application_id)));

      // Pending FI (assigned to me) appear on the map automatically with the customer's home address.
      const { data: fiLoans } = await supabase.from('loan_applications').select(LOAN_SELECT)
        .eq('assigned_fe_id', session.user_id).eq('application_status', 'fi_pending').limit(100);
      const alreadyFi = new Set(stops.filter(s => s.visit_type === 'fi' && s.status === 'pending').map(s => s.loan_application_id));
      for (const l of fiLoans || []) {
        if (alreadyFi.has(l.id)) continue;
        const cp = Array.isArray(l.customer_profiles) ? l.customer_profiles[0] : l.customer_profiles;
        stops.push({
          id: `fi:${l.id}`, kind: 'fi', visit_type: 'fi', location_type: 'home',
          loan_application_id: l.id, application_no: l.application_no, loan_account_no: l.loan_account_no,
          vehicle_no: l.vehicle_no, customer_name: cp?.full_name || null, customer_phone: cp?.phone || null,
          address: [cp?.address, cp?.city, cp?.pincode].filter(Boolean).join(', ') || null, landmark: null,
          latitude: num(cp?.home_latitude), longitude: num(cp?.home_longitude), geo_source: cp?.home_latitude != null ? 'fe_pin' : null,
          expected_amount: null, visit_date: date, time_slot: null, notes: 'Field Investigation pending',
          status: 'pending', sort_order: null,
        });
      }
      return res.status(200).json({ success: true, date, stops });
    }

    if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed');
    const b = req.body || {};

    if (b.action === 'reorder') {
      const ids = (Array.isArray(b.ids) ? b.ids : []).filter(id => typeof id === 'string' && !id.startsWith('fi:'));
      await Promise.all(ids.map((id, i) =>
        supabase.from('collection_visits').update({ sort_order: i + 1, updated_at: new Date().toISOString() })
          .eq('id', id).eq('assigned_fe_id', session.user_id)));
      return res.status(200).json({ success: true });
    }

    if (b.action === 'set_location') {
      // FE ne map par pin lagaya / GPS liya / geocode hua. save_home=true => customer ke ghar ke coordinates yaad rakho.
      let lat = toNum(b.latitude), lng = toNum(b.longitude);
      if ((lat == null || lng == null) && b.location_text) {
        const p = parseLatLng(b.location_text);
        if (p) ({ latitude: lat, longitude: lng } = p);
      }
      if (!isValidLatLng(lat, lng)) return sendError(res, 422, 'Valid latitude and longitude are required');
      const source = ['gps', 'fe_pin', 'geocoded'].includes(b.geo_source) ? b.geo_source : 'fe_pin';

      let loanId = b.loan_application_id ? String(b.loan_application_id) : null;
      if (b.visit_id && !String(b.visit_id).startsWith('fi:')) {
        const { data: v } = await supabase.from('collection_visits').select('id, loan_application_id, location_type')
          .eq('id', b.visit_id).eq('assigned_fe_id', session.user_id).maybeSingle();
        if (!v) return sendError(res, 404, 'Stop not found');
        loanId = String(v.loan_application_id);
        await supabase.from('collection_visits')
          .update({ latitude: lat, longitude: lng, geo_source: source, updated_at: new Date().toISOString() }).eq('id', v.id);
        if (v.location_type !== 'home') b.save_home = false;
      }
      if (b.save_home && loanId) {
        const { data: loan } = await supabase.from('loan_applications').select('id, assigned_fe_id, customer_id').eq('id', loanId).maybeSingle();
        if (!loan || loan.assigned_fe_id !== session.user_id) return sendError(res, 403, 'This loan is not assigned to you');
        await supabase.from('customer_profiles').update({ home_latitude: lat, home_longitude: lng }).eq('id', loan.customer_id);
      }
      return res.status(200).json({ success: true, latitude: lat, longitude: lng });
    }

    if (b.action === 'complete' || b.action === 'skip') {
      if (!b.visit_id || String(b.visit_id).startsWith('fi:')) return sendError(res, 422, 'Visit is required');
      const { data, error } = await supabase.from('collection_visits').update({
        status: b.action === 'complete' ? 'done' : 'skipped',
        completed_at: new Date().toISOString(),
        outcome_note: String(b.outcome_note || '').trim() || null,
        updated_at: new Date().toISOString(),
      }).eq('id', b.visit_id).eq('assigned_fe_id', session.user_id).select('id').maybeSingle();
      if (error || !data) return sendError(res, 404, 'Stop not found');
      return res.status(200).json({ success: true });
    }

    if (b.action === 'add_stop') {
      // FE khud bhi stop add kar sakta hai (apni assigned loan ke liye)
      const loanId = String(b.loan_application_id || '');
      const { data: loan } = await supabase.from('loan_applications')
        .select('id, assigned_fe_id, customer_profiles(address, city, phone)').eq('id', loanId).maybeSingle();
      if (!loan || loan.assigned_fe_id !== session.user_id) return sendError(res, 403, 'This loan is not assigned to you');
      const cp = Array.isArray(loan.customer_profiles) ? loan.customer_profiles[0] : loan.customer_profiles;
      let lat = toNum(b.latitude), lng = toNum(b.longitude);
      if ((lat == null || lng == null) && b.location_text) {
        const p = parseLatLng(b.location_text); if (p) ({ latitude: lat, longitude: lng } = p);
      }
      if (lat != null && !isValidLatLng(lat, lng)) return sendError(res, 422, 'Invalid coordinates');
      const { data, error } = await supabase.from('collection_visits').insert({
        loan_application_id: loanId, assigned_fe_id: session.user_id, requested_by: session.user_id,
        visit_type: ['collection', 'fi', 'other'].includes(b.visit_type) ? b.visit_type : 'collection',
        location_type: b.location_type === 'other' ? 'other' : 'home',
        address: String(b.address || '').trim() || [cp?.address, cp?.city].filter(Boolean).join(', ') || null,
        latitude: lat, longitude: lng, geo_source: lat != null ? 'fe_pin' : null,
        contact_phone: cp?.phone || null, expected_amount: toNum(b.expected_amount),
        visit_date: String(b.visit_date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        notes: String(b.notes || '').trim() || null,
      }).select('id').single();
      if (error) return sendError(res, 500, 'Could not add stop');
      return res.status(200).json({ success: true, id: data.id });
    }

    return sendError(res, 422, 'Unknown action');
  } catch (err) {
    console.error('[fe/trip-plan] unhandled', err);
    return sendError(res, 500, 'Could not process trip plan');
  }
}
