// Small geo helpers shared by tele-caller + field-executive trip APIs.

export function toNum(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Rough bounding box of Delhi-NCR. Used only to catch typos (lat/lng swapped etc).
export function isValidLatLng(lat, lng) {
  return lat != null && lng != null && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

// Accepts: "28.6139,77.2090", "28.6139, 77.2090", Google Maps links
// (…@28.61,77.20…, …?q=28.61,77.20, …!3d28.61!4d77.20, …ll=28.61,77.20).
// Short links (maps.app.goo.gl) cannot be resolved offline -> returns null.
export function parseLatLng(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const pats = [
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|ll|query|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /^(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)$/,
  ];
  for (const p of pats) {
    const m = s.match(p);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (isValidLatLng(lat, lng)) return { latitude: lat, longitude: lng };
    }
  }
  return null;
}
