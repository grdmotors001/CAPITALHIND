import { useEffect, useState } from 'react';
import { getCurrentUser } from '../utils/session';
import { tokenForRole } from './ProfileMenu';

const istMonth = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
const shiftMonth = (m, delta) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const monthTitle = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const timeIST = (v) => {
  if (!v) return '–';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '–' : d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
};
const dayNum = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);

const UNLINKED = {
  no_mobile: 'Add your mobile number in My Profile first. Attendance is matched to you by mobile number.',
  not_found: 'We could not find an employee with your mobile number in the HR system. Ask HR to add or correct your mobile number there.',
  ambiguous: 'More than one employee has your mobile number in the HR system, so we cannot show attendance safely. Ask HR to fix the duplicate.',
};

const STATS = [
  ['present', 'Present', 'ok'],
  ['late', 'Late', 'warn'],
  ['half_day', 'Half day', 'info'],
  ['absent', 'Absent', 'bad'],
  ['weekly_off', 'Weekly off', 'off'],
  ['holiday', 'Holiday', 'hol'],
];

export default function AttendanceView() {
  const [month, setMonth] = useState(istMonth());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const role = getCurrentUser()?.role;

  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    fetch(`/api/users/my-attendance?month=${month}`, { headers: { Authorization: `Bearer ${tokenForRole(role)}` } })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.success) throw new Error(body.error || 'Could not load attendance');
        if (live) setData(body);
      })
      .catch((e) => { if (live) { setData(null); setError(e.message || 'Could not load attendance'); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [month, role]);

  const isCurrent = month >= istMonth();
  const emp = data?.employee;
  const days = [...(data?.days || [])].reverse();

  return (
    <div className="att">
      <div className="att-month">
        <button type="button" className="admin-btn secondary small" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</button>
        <strong>{monthTitle(month)}</strong>
        <button type="button" className="admin-btn secondary small" disabled={isCurrent} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">›</button>
      </div>

      {error && <div className="admin-alert error">⚠ {error}</div>}
      {loading && !data && <div className="admin-card att-note">Loading attendance…</div>}

      {data && !data.linked && (
        <div className="admin-card att-note">{UNLINKED[data.reason] || UNLINKED.not_found}</div>
      )}

      {data?.linked && <>
        <div className="admin-card att-emp">
          <div>
            <strong>{emp.name}</strong>
            <span>{[emp.employee_code, emp.department, emp.designation].filter(Boolean).join(' · ')}</span>
          </div>
          <div className="att-emp-meta">
            {emp.location && <span>{emp.location}</span>}
            {emp.joining_date && <span>Joined {emp.joining_date.split('-').reverse().join('-')}</span>}
          </div>
        </div>

        <div className="att-stats">
          {STATS.map(([key, label, tone]) => (
            <div key={key} className={`att-stat ${tone}`}><span>{label}</span><strong>{data.stats[key] ?? 0}</strong></div>
          ))}
        </div>

        <div className="admin-card">
          <div className="admin-table-wrap">
            <table className="admin-table att-table">
              <thead><tr><th>Date</th><th>Day</th><th>In</th><th>Out</th><th>Status</th></tr></thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d.date} className={`att-row ${d.kind}`}>
                    <td>{dayNum(d.date)}</td>
                    <td>{d.weekday}</td>
                    <td>{d.first_in ? timeIST(d.first_in) : '–'}</td>
                    <td>{d.single_punch ? '1 punch' : d.last_out ? timeIST(d.last_out) : '–'}</td>
                    <td>
                      {d.label || d.status}
                      {d.kind !== 'absent' && d.late_minutes > 0 ? ` · Late ${d.late_minutes}m` : ''}
                      {d.early_minutes > 0 ? ` · Left early ${d.early_minutes}m` : ''}
                    </td>
                  </tr>
                ))}
                {!days.length && <tr><td colSpan="5" className="empty-cell">No attendance for this month yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </>}
    </div>
  );
}
