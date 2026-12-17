// Pure counting rules for the Staff & Dealer report (no database code here).
export const num = (v) => Number(v || 0);
export const norm = (v) => String(v || '').trim().toUpperCase();
export const sum = (rows, key) => Math.round(rows.reduce((t, r) => t + num(r[key]), 0) * 100) / 100;

export function groupBy(rows, key) {
  const out = new Map();
  for (const r of rows) {
    const k = String(typeof key === 'function' ? key(r) : r[key]);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(r);
  }
  return out;
}

// What a DO history row means.
export function doDecision(h) {
  const r = String(h.remarks || '');
  if (/^TVR[ _](positive|verified)/i.test(r)) return 'TVR Positive';
  if (/^TVR[ _](negative|failed)/i.test(r)) return 'TVR Negative';
  if (/^(TVR[ _])?hold/i.test(r)) return 'Hold';
  if (h.to_status === 'approved' && h.from_status !== 'approved') return 'Approved';
  if (h.to_status === 'rejected') return 'Rejected';
  return 'Other';
}
