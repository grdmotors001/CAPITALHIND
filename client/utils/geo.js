// One-shot GPS fix (no live tracking). Never rejects: a missing fix must not block work.
export const getGps = () => new Promise((resolve) => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve({ status: 'unavailable' });
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ status: 'captured', latitude: +p.coords.latitude.toFixed(6), longitude: +p.coords.longitude.toFixed(6), accuracy: p.coords.accuracy }),
    (e) => resolve({ status: e && e.code === 1 ? 'denied' : 'unavailable' }),
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 20000 },
  );
});

// Photos that are picked now but uploaded later (repo photos) keep the place where they were picked.
const tagged = new WeakMap();
export function tagPhotos(files) {
  if (!files.length) return files;
  const fix = getGps().then((g) => ({ ...g, at: new Date().toISOString() }));
  files.forEach((f) => tagged.set(f, fix));
  return files;
}

export async function appendPhotoLocation(formData, file) {
  const g = await (tagged.get(file) || getGps());
  formData.append('location_status', g.status);
  formData.append('captured_at', g.at || new Date().toISOString());
  if (g.status === 'captured') {
    formData.append('latitude', String(g.latitude));
    formData.append('longitude', String(g.longitude));
    formData.append('accuracy', String(g.accuracy ?? ''));
  }
}
