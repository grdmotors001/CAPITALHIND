import { useEffect, useState } from 'react';
import { get } from './hrApi';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dmy = (v) => { const t = String(v || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t.split('-').reverse().join('-') : '-'; };

// Weekly off per department + holiday list (as set in the HR system).
export function HROffHoliday() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    get('/hr/off-settings').then((d) => { if (live) setData(d); }).catch((e) => { if (live) setError(e.message || 'Could not load off / holiday settings.'); });
    return () => { live = false; };
  }, []);

  if (error) return <div className="error">{error}</div>;
  if (!data) return <div className="card muted">Loading…</div>;
  const weekly = data.weekly_off || [];
  const holidays = [...(data.holidays || [])].sort((a, b) => String(a.holiday_date).localeCompare(String(b.holiday_date)));
  return (
    <>
      <div className="card tableWrap">
        <h3 style={{ margin: '0 0 8px' }}>Weekly Off</h3>
        <table className="table reportTable"><thead><tr><th>Department</th><th>Weekly off days</th></tr></thead><tbody>
          {weekly.map((r, i) => <tr key={i}><td>{r.department === '*' ? 'All departments (default)' : r.department}</td><td>{String(r.days || '').split(',').filter((x) => x !== '').map((d) => DAY[Number(d)]).join(', ') || '-'}</td></tr>)}
          {!weekly.length && <tr><td colSpan="2" className="muted">Default: Sunday.</td></tr>}
        </tbody></table>
      </div>
      <div className="card tableWrap" style={{ marginTop: 12 }}>
        <h3 style={{ margin: '0 0 8px' }}>Holidays</h3>
        <table className="table reportTable"><thead><tr><th>Date</th><th>Holiday</th><th>Location</th></tr></thead><tbody>
          {holidays.map((h, i) => <tr key={h.id || i}><td>{dmy(h.holiday_date)}</td><td>{h.name}</td><td>{h.location || 'All locations'}</td></tr>)}
          {!holidays.length && <tr><td colSpan="3" className="muted">No holidays added.</td></tr>}
        </tbody></table>
      </div>
    </>
  );
}
