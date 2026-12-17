// POST /api/field-executive/geocode { address }  -> { latitude, longitude }
// Address -> coordinates via OpenStreetMap Nominatim (online, one lookup per tap; result is then saved).
// Offline me ye kaam nahi karega — tab FE map par tap karke pin laga sakta hai.
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireUserAuth(req, res, ['field_executive', 'tele_caller', 'team_leader']);
  if (!session) return;
  const address = String(req.body?.address || '').trim().slice(0, 300);
  if (address.length < 4) return sendError(res, 422, 'Address is required');
  try {
    // viewbox = Delhi-NCR, bounded=0 so results outside still work but Delhi ranks first
    const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in'
      + '&viewbox=76.8,29.0,77.6,28.2&q=' + encodeURIComponent(address);
    const r = await fetch(url, { headers: { 'User-Agent': 'CapitalHindFinance-FE/1.0 (ops)' } });
    if (!r.ok) return sendError(res, 502, 'Geocoding service is not available right now');
    const rows = await r.json();
    if (!rows?.length) return sendError(res, 404, 'Address not found on map. Tap on the map to drop a pin.');
    return res.status(200).json({ success: true, latitude: Number(rows[0].lat), longitude: Number(rows[0].lon), display_name: rows[0].display_name });
  } catch (err) {
    console.error('[fe/geocode]', err?.message);
    return sendError(res, 502, 'Geocoding failed');
  }
}
