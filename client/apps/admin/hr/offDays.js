// Weekly-off / holiday rules (same rules as backend/lib/api/_lib/hrAttendance.js).
const pad = (n) => String(n).padStart(2, '0');
const dateText = (v) => String(v || '').slice(0, 10);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();

export function offDaysFor(emp, off) {
  const rows = (off && off.weekly_off) || [];
  const dept = String((emp && emp.department) || '').trim().toLowerCase();
  const hit = rows.find((r) => String(r.department).trim().toLowerCase() === dept)
    || rows.find((r) => r.department === '*');
  return String(hit ? hit.days : '0').split(',').filter((x) => x !== '');
}

// '' (working day) | 'Weekly off' | 'Holiday: <name>'
export function offInfo(emp, date, off) {
  const d = dateText(date);
  if (!isDate(d)) return '';
  const loc = String((emp && emp.location) || '').trim().toLowerCase();
  const holiday = ((off && off.holidays) || []).find((h) => dateText(h.holiday_date) === d
    && (!String(h.location || '').trim() || String(h.location).trim().toLowerCase() === loc));
  if (holiday) return `Holiday: ${holiday.name}`;
  return offDaysFor(emp, off).includes(String(dow(d))) ? 'Weekly off' : '';
}

// Weekly offs that are NOT paid because the 2 days before and after were all absent.
export function lostWeeklyOffs(emp, month, presentDates, off, { today, joinDate } = {}) {
  const [y, m] = String(month).split('-').map(Number);
  const out = new Set();
  if (!y || !m) return out;
  const n = new Date(y, m, 0).getDate();
  const key = (i) => `${y}-${pad(m)}-${pad(i)}`;
  const isSun = (k) => dow(k) === 0;
  const isOff = (k) => isSun(k) || !!offInfo(emp, k, off);
  const isAbsent = (k) => !isOff(k) && !presentDates.has(k) && k <= today && !(joinDate && k < joinDate);
  for (let i = 3; i <= n - 2; i++) {
    const k = key(i);
    const info = offInfo(emp, k, off);
    if (info.startsWith('Holiday')) continue;
    if (!(isSun(k) || info)) continue;
    if (presentDates.has(k) || k > today) continue;
    if ([i - 2, i - 1, i + 1, i + 2].every((j) => isAbsent(key(j)))) out.add(k);
  }
  return out;
}
