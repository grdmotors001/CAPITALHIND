// Pure helpers for the trip planner (distance, ordering, navigation links).
export function haversineKm(a, b) {
  const R = 6371, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude), dLng = rad(b.longitude - a.longitude);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
export const hasCoords = (s) => s && s.latitude != null && s.longitude != null;

// Nearest-neighbour ordering starting from `start` ({latitude,longitude}) or the first located stop.
// Stops without coordinates are kept at the end in their current order.
export function nearestOrder(stops, start) {
  const located = stops.filter(hasCoords), rest = stops.filter(s => !hasCoords(s));
  const out = [];
  let cur = start && hasCoords(start) ? start : located[0];
  const pool = [...located];
  while (pool.length) {
    let bi = 0, bd = Infinity;
    pool.forEach((s, i) => { const d = haversineKm(cur, s); if (d < bd) { bd = d; bi = i; } });
    cur = pool.splice(bi, 1)[0];
    out.push(cur);
  }
  return [...out, ...rest];
}

export function totalKm(stops, start) {
  const pts = [...(start && hasCoords(start) ? [start] : []), ...stops.filter(hasCoords)];
  let km = 0;
  for (let i = 1; i < pts.length; i++) km += haversineKm(pts[i - 1], pts[i]);
  return km;
}

const place = (s) => (hasCoords(s) ? `${s.latitude},${s.longitude}` : encodeURIComponent(s.address || ''));

// Google Maps directions. Max ~9 waypoints, so the caller passes a slice of stops.
export function googleDirectionsUrl(stops, origin) {
  const list = stops.filter(s => hasCoords(s) || s.address);
  if (!list.length) return null;
  const dest = list[list.length - 1], mid = list.slice(0, -1);
  let u = `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${place(dest)}`;
  if (origin && hasCoords(origin)) u += `&origin=${origin.latitude},${origin.longitude}`;
  if (mid.length) u += `&waypoints=${mid.map(place).join('%7C')}`;
  return u;
}
export const navigateUrl = (s, origin) => googleDirectionsUrl([s], origin);
