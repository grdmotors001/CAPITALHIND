// Turns GRD's raw attendance rows into a day-by-day month view.
// Same rules as the GRD "My Attendance" screen: weekly off per department (default Sunday),
// holidays (all locations or this employee's location), days before joining are skipped,
// and a weekly off with absences 2 days either side counts as Absent.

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

function lostWeeklyOffs(emp, month, presentDates, off, { today, joinDate }) {
  const [y, m] = month.split('-').map(Number);
  const out = new Set();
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

// kind: present | late | half_day | absent | weekly_off | holiday | pending
export function buildAttendanceDays({ month, employee, attendance, off, today }) {
  const [y, m] = String(month).split('-').map(Number);
  if (!y || !m) return [];
  const joinDate = dateText(employee && employee.joining_date);
  const byDate = {};
  (attendance || []).forEach((r) => { byDate[dateText(r.work_date)] = r; });
  const worked = new Set((attendance || [])
    .filter((r) => r.status === 'Present' || r.status === 'Half Day')
    .map((r) => dateText(r.work_date)));
  const lost = lostWeeklyOffs(employee || {}, month, worked, off, { today, joinDate: isDate(joinDate) ? joinDate : '' });

  const days = [];
  const last = new Date(y, m, 0).getDate();
  for (let i = 1; i <= last; i++) {
    const date = `${y}-${pad(m)}-${pad(i)}`;
    if (isDate(joinDate) && date < joinDate) continue;
    const info = offInfo(employee || {}, date, off);
    const isSunday = dow(date) === 0;
    const offKind = info.startsWith('Holiday') ? 'holiday' : (isSunday || info) ? 'weekly_off' : '';
    const offLabel = offKind === 'holiday' ? info : offKind === 'weekly_off' ? (isSunday ? 'Sunday' : info) : '';
    const r = byDate[date];

    const base = { date, weekday: new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }) };
    if (r) {
      const late = Number(r.late_minutes) || 0;
      const kind = r.status === 'Absent' ? 'absent' : r.status === 'Half Day' ? 'half_day' : late > 0 ? 'late' : 'present';
      days.push({
        ...base, kind,
        label: offKind ? `${offLabel} (worked)` : '',
        status: r.status,
        first_in: r.first_in || null,
        last_out: r.last_out || null,
        single_punch: !!r.single_punch,
        late_minutes: late,
        early_minutes: Number(r.early_minutes) || 0,
      });
    } else if (lost.has(date)) {
      days.push({ ...base, kind: 'absent', label: 'Absent (absent around weekly off)', status: 'Absent' });
    } else if (offKind) {
      days.push({ ...base, kind: offKind, label: offLabel, status: offLabel });
    } else if (date < today) {
      days.push({ ...base, kind: 'absent', label: 'No punch', status: 'Absent' });
    } else if (date === today) {
      days.push({ ...base, kind: 'pending', label: 'Not punched yet', status: 'Pending' });
    }
  }
  return days;
}

export function summarizeDays(days) {
  const count = (k) => days.filter((d) => d.kind === k).length;
  return {
    present: count('present') + count('late'),
    late: days.filter((d) => d.late_minutes > 0 && d.kind !== 'absent').length,
    half_day: count('half_day'),
    absent: count('absent'),
    weekly_off: count('weekly_off'),
    holiday: count('holiday'),
  };
}
