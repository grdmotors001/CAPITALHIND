// Best-effort log of where an FE was when a photo was uploaded. Never fails the upload.
const num = (v) => (v === '' || v == null ? null : Number(v));

export function readLocation(fields, now = Date.now()) {
  const first = (v) => (Array.isArray(v) ? v[0] : v);
  const lat = num(first(fields.latitude));
  const lng = num(first(fields.longitude));
  const ok = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const acc = num(first(fields.accuracy));
  // Phone time of the photo is trusted only if it is within the last 12 hours; else server time.
  const at = Date.parse(first(fields.captured_at) || '');
  const recent = Number.isFinite(at) && at <= now + 60000 && now - at <= 12 * 3600 * 1000;
  return {
    happened_at: new Date(recent ? at : now).toISOString(),
    latitude: ok ? lat : null,
    longitude: ok ? lng : null,
    accuracy_m: ok && Number.isFinite(acc) && acc >= 0 && acc < 1000000 ? Math.round(acc * 10) / 10 : null,
    location_status: ok ? 'captured' : (first(fields.location_status) === 'denied' ? 'denied' : 'unavailable'),
  };
}

export async function logPhotoLocation(supabase, { feUserId, loanId, docType, fields }) {
  const { error } = await supabase.from('fe_location_events').insert({
    fe_user_id: feUserId, event_type: 'photo', loan_application_id: loanId, doc_type: docType, ...readLocation(fields),
  });
  if (error) console.error('[fe-location] photo location not saved (run migration 0064)', error.message);
}
