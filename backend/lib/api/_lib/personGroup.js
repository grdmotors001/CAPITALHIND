// Records of the same person in one group: same PAN, or same mobile + first name (never if PAN differs).
export const isPan = (v) => /^[A-Z]{5}\d{4}[A-Z]$/i.test(String(v || ''));
export const mobile10 = (v) => { const d = String(v || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? d : ''; };
const firstName = (v) => String(v || '').toLowerCase().replace(/^\s*(mr|mrs|ms|mohd|md|smt|shri)\b\.?/, '').trim().split(/\s+/)[0] || '';

export function groupPersons(rows) {
  const groups = [];
  const pan = (r) => (isPan(r.pan) ? String(r.pan).toUpperCase() : '');
  // Records with PAN first, so records without PAN can attach to them.
  for (const r of [...rows].sort((a, b) => Number(!pan(a)) - Number(!pan(b)))) {
    const g = groups.find((list) => {
      const pans = list.map(pan).filter(Boolean);
      if (pan(r) && pans.includes(pan(r))) return true;
      if (pan(r) && pans.length) return false;
      return mobile10(r.phone) && list.some((x) => mobile10(x.phone) === mobile10(r.phone) && firstName(x.full_name) === firstName(r.full_name));
    });
    if (g) g.push(r); else groups.push([r]);
  }
  return groups;
}
