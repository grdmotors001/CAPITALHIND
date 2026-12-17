import { useEffect, useState } from 'react';
import { getFeTimeline } from './api';

const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const timeIST = (v) => new Date(v).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
const TYPES = { attendance: '🕘 Attendance', photo: '📷 Photo', receipt: '🧾 Receipt' };
const hasPoint = (e) => e.latitude != null && e.longitude != null;
const mapUrl = (e) => `https://www.google.com/maps?q=${e.latitude},${e.longitude}`;

function Place({ e }) {
  if (hasPoint(e)) return <a href={mapUrl(e)} target="_blank" rel="noreferrer" title={e.accuracy_m ? `Accuracy ~${Math.round(e.accuracy_m)} m` : ''}>📍 {e.latitude.toFixed(5)}, {e.longitude.toFixed(5)}</a>;
  return <span className="muted">⚠ {e.location_status === 'denied' ? 'Location permission denied' : 'No location'}</span>;
}

export default function FeTimeline() {
  const [executives, setExecutives] = useState([]);
  const [feId, setFeId] = useState('');
  const [date, setDate] = useState(istToday());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => { getFeTimeline().then((d) => setExecutives(d.executives || [])).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    setData(null);
    if (!feId || !date) return undefined;
    let live = true;
    setLoading(true); setError('');
    getFeTimeline({ feId, date })
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [feId, date, reload]);

  const events = data?.events || [];
  const points = events.filter(hasPoint);
  // Google Maps direction links accept only a limited number of stops.
  const allUrl = points.length > 1 ? `https://www.google.com/maps/dir/${points.slice(0, 10).map((e) => `${e.latitude},${e.longitude}`).join('/')}` : '';

  return <div className="admin-page">
    <div className="admin-page-head"><div><div className="admin-eyebrow">COLLECTION</div><h1>FE Timeline</h1><p>Where the Field Executive was at attendance, photo and receipt time. This is not live tracking.</p></div></div>
    {error && <div className="admin-alert error">⚠ {error}</div>}
    {(data?.notes || []).map((n) => <div key={n} className="admin-alert error">⚠ {n}</div>)}
    <section className="admin-card staff-list-card">
      <div style={{ padding: 20, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <select value={feId} onChange={(e) => setFeId(e.target.value)}><option value="">— Select Field Executive —</option>{executives.map((x) => <option key={x.id} value={x.id}>{x.full_name}{x.is_active === false ? ' (inactive)' : ''}</option>)}</select>
        <input type="date" value={date} max={istToday()} onChange={(e) => setDate(e.target.value)} />
        <button type="button" className="admin-btn secondary" disabled={!feId} onClick={() => setReload((n) => n + 1)}>↻ Refresh</button>
        {allUrl && <a className="admin-btn secondary" href={allUrl} target="_blank" rel="noreferrer">🗺 {points.length > 10 ? 'First 10 points on map' : 'All points on map'}</a>}
      </div>
      <div className="admin-table-wrap"><table className="admin-table">
        <thead><tr><th>Time</th><th>Type</th><th>What</th><th>Details</th><th>Location</th></tr></thead>
        <tbody>
          {events.map((e, i) => <tr key={`${e.type}-${e.time}-${i}`}><td><strong>{timeIST(e.time)}</strong></td><td>{TYPES[e.type]}</td><td>{e.title}</td><td>{e.detail || '—'}</td><td><Place e={e} /></td></tr>)}
          {!events.length && <tr><td colSpan="5" className="empty-cell">{loading ? 'Loading…' : feId ? 'No record on this date.' : 'Select a Field Executive.'}</td></tr>}
        </tbody>
      </table></div>
    </section>
  </div>;
}
