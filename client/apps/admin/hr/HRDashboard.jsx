import { useEffect, useState } from 'react';
import { get } from './hrApi';
import { offInfo } from './offDays';

const todayIST = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

// Today's snapshot, built from the same employees / attendance data the other tabs use.
export function HRDashboard() {
  const [state, setState] = useState({ loading: true, error: '', rows: null });

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const today = todayIST();
        const [e, a, o] = await Promise.all([
          get('/hr/employees'),
          get('/hr/attendance?month=' + today.slice(0, 7)),
          get('/hr/off-settings').catch(() => ({})),
        ]);
        if (live) setState({ loading: false, error: '', rows: { employees: e.employees || [], attendance: a.attendance || [], off: { weekly_off: o.weekly_off || [], holidays: o.holidays || [] }, today } });
      } catch (err) {
        if (live) setState({ loading: false, error: err.message || 'Could not load HR dashboard.', rows: null });
      }
    })();
    return () => { live = false; };
  }, []);

  if (state.loading) return <div className="card muted">Loading…</div>;
  if (state.error) return <div className="error">{state.error}</div>;

  const { employees, attendance, off, today } = state.rows;
  const active = employees.filter((e) => e.active !== false);
  const todays = attendance.filter((x) => String(x.work_date || '').slice(0, 10) === today && x.status !== 'Absent');
  const present = todays.length;
  const late = todays.filter((x) => Number(x.late_minutes) > 0).length;
  const onOff = active.filter((e) => offInfo(e, today, off)).length;
  const absent = Math.max(0, active.length - onOff - new Set(todays.map((x) => String(x.employee_id))).size);

  const cards = [
    ['Active employees', active.length, ''],
    ['Present today', present, 'ok'],
    ['Late today', late, 'warn'],
    ['Absent / not punched', absent, 'bad'],
    ['Off today', onOff, ''],
  ];
  return (
    <div className="hr-kpis">
      {cards.map(([label, value, tone]) => (
        <div key={label} className={`hr-kpi ${tone}`}><span>{label}</span><strong>{value}</strong></div>
      ))}
    </div>
  );
}
