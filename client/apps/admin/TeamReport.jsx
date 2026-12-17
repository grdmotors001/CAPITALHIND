import { useEffect, useMemo, useState } from 'react';
import { getTeamReport } from './api';

const ROLES = [['tele_caller', 'Tele Caller'], ['team_leader', 'Team Leader'], ['field_executive', 'Field Executive'], ['do', 'DO'], ['dealer', 'Dealer']];
const NOTES = {
  tele_caller: 'Collection = receipts on loans of the registers currently assigned to the Tele Caller.',
  team_leader: 'Team = Tele Callers whose registers were assigned by this Team Leader.',
  field_executive: 'Cash in Hand is today\'s pending cash, whatever dates are selected.',
  do: 'Only decisions saved in the status history are counted.',
  dealer: 'Applications are counted by their entry date; Status is the current status.',
};
const today = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const isNum = (c) => c.type === 'money' || c.type === 'count';

function show(c, v) {
  if (c.type === 'money') return v == null ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  if (c.type === 'count') return Number(v || 0).toLocaleString('en-IN');
  if (c.type === 'datetime' && v) {
    return v.length === 10 ? new Date(`${v}T00:00:00`).toLocaleDateString('en-IN')
      : new Date(v).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  }
  return v || '—';
}

function downloadCsv(name, columns, rows) {
  // A leading = + - @ would be run as a formula by Excel.
  const esc = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replaceAll('"', '""')}"`;
  const lines = [columns.map((c) => esc(c.label)).join(','), ...rows.map((r) => columns.map((c) => esc(isNum(c) ? r[c.key] : show(c, r[c.key]))).join(','))];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = `${name}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function TeamReport() {
  const [role, setRole] = useState('tele_caller');
  const [from, setFrom] = useState(`${today().slice(0, 8)}01`);
  const [to, setTo] = useState(today());
  const [picked, setPicked] = useState(null); // { id, name } -> detail view
  const [data, setData] = useState({ columns: [], rows: [] });
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true); setError(''); setData({ columns: [], rows: [] });
    getTeamReport({ role, from, to, ...(picked ? { id: picked.id } : {}) })
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [role, from, to, picked, reload]);

  const teamDetail = role === 'team_leader' && picked;
  const columns = picked ? data.columns : data.columns.length ? [{ key: 'name', label: 'Name' }, ...data.columns] : [];
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? data.rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q))) : data.rows;
  }, [data.rows, search]);
  const totalOf = (c) => rows.reduce((n, r) => n + Number(r[c.key] || 0), 0);
  const label = ROLES.find(([k]) => k === role)[1];

  function choose(k) { setRole(k); setPicked(null); setSearch(''); }

  return <div className="admin-page reports-page">
    <div className="admin-page-head">
      <div><div className="admin-eyebrow">REPORTING & CONTROL</div><h1>Staff & Dealer Report</h1><p>Click a name to see its date-wise entries.</p></div>
      <div className="admin-count">{rows.length} rows</div>
    </div>
    {error && <div className="admin-alert error">⚠ {error}</div>}
    <section className="report-filter-card">
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {ROLES.map(([k, l]) => <button key={k} type="button" className={`admin-btn${role === k ? '' : ' secondary'}`} onClick={() => choose(k)}>{l}</button>)}
      </div>
      <div className="report-filter-grid">
        <div><label>From Date</label><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label>To Date</label><input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="report-filter-actions">
          <button type="button" className="admin-btn" disabled={loading} onClick={() => setReload((n) => n + 1)}>{loading ? 'Loading…' : '↻ Load'}</button>
          <button type="button" className="admin-btn secondary" disabled={!rows.length} onClick={() => downloadCsv(`CHFPL_${role}_${from}_${to}`, columns, rows)}>⇩ Download as Excel</button>
        </div>
      </div>
      <div className="report-description">{NOTES[role]}</div>
    </section>
    <section className="report-search-card">
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search…" />
      {picked && <button type="button" className="admin-btn secondary" onClick={() => { setPicked(null); setSearch(''); }}>← All {label}</button>}
    </section>
    <section className="admin-card report-table-card">
      <div className="admin-card-title"><div><h2>{picked ? picked.name : `${label} Summary`}</h2><span>{from} → {to}</span></div></div>
      <div className="admin-table-wrap"><table className="admin-table report-table">
        <thead><tr>{columns.map((c) => <th key={c.key} style={{ textAlign: isNum(c) ? 'right' : 'left' }}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={r.id || i}>{columns.map((c) => <td key={c.key} style={{ textAlign: isNum(c) ? 'right' : 'left' }}>
            {!picked && c.key === 'name'
              ? <button type="button" onClick={() => { setPicked({ id: r.id, name: r.name }); setSearch(''); }} style={{ background: 'none', border: 0, padding: 0, font: 'inherit', fontWeight: 700, color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}>{r.name}</button>
              : show(c, r[c.key])}
          </td>)}</tr>)}
          {!rows.length && <tr><td colSpan={columns.length || 1} className="empty-cell">{loading ? 'Loading report…' : 'No record found.'}</td></tr>}
          {rows.length > 0 && (!picked || teamDetail) && <tr>{columns.map((c) => <td key={c.key} style={{ textAlign: isNum(c) ? 'right' : 'left' }}><strong>{c.key === 'name' ? 'Total' : isNum(c) ? show(c, totalOf(c)) : ''}</strong></td>)}</tr>}
        </tbody>
      </table></div>
    </section>
  </div>;
}
