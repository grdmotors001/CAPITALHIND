import { useEffect, useMemo, useState } from 'react';
import { listHPUsage, mergeHP } from '../api';

const key = (v) => String(v || '').trim().toLowerCase();

export default function HPMerge({ onMerged }) {
  const [items, setItems] = useState([]);
  const [grd, setGrd] = useState([]);
  const [picked, setPicked] = useState(() => new Set());
  const [target, setTarget] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function load() {
    setLoading(true); setError('');
    try {
      const d = await listHPUsage();
      setItems(d.items || []); setGrd(d.grd || []);
      if (d.grd_error) setError(`GRD HP list not loaded: ${d.grd_error}`);
    } catch (e) { setError(e.message); } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  const grdKeys = useMemo(() => new Set(grd.map(key)), [grd]);
  const q = key(search);
  const shown = useMemo(() => items.filter((i) => !q || key(i.name).includes(q)).sort((a, b) => a.name.localeCompare(b.name)), [items, q]);
  const selected = items.filter((i) => picked.has(i.name));
  const loans = selected.reduce((n, i) => n + i.loans, 0);
  const allShown = shown.length > 0 && shown.every((i) => picked.has(i.name));

  const toggle = (name) => setPicked((p) => { const n = new Set(p); if (n.has(name)) n.delete(name); else n.add(name); return n; });
  const toggleAll = () => setPicked((p) => { const n = new Set(p); shown.forEach((i) => (allShown ? n.delete(i.name) : n.add(i.name))); return n; });

  async function merge() {
    if (!window.confirm(`Merge these into "${target}"?\n\n${selected.map((i) => `${i.name} (${i.loans} loans)`).join('\n')}\n\nTotal ${loans} loan(s).`)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const d = await mergeHP({ sources: selected.map((i) => i.name), target });
      setPicked(new Set());
      await load();
      setMessage(d.message);
      onMerged?.();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  return <section className="admin-card staff-list-card">
    <div className="admin-card-title">
      <div><h2>HP on Loans — Merge</h2><span>Tick the wrong or duplicate names, choose the GRD HP, then Merge.</span></div>
      <button type="button" className="admin-btn secondary" onClick={load} disabled={loading}>↻ Refresh</button>
    </div>
    <div style={{ padding: '0 20px 14px' }}>
      {message && <div className="admin-alert success">✓ {message}</div>}
      {error && <div className="admin-alert error">⚠ {error}</div>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <input className="admin-search" style={{ maxWidth: 320 }} placeholder="Search HP name…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={target} onChange={(e) => setTarget(e.target.value)} style={{ maxWidth: 320 }}>
          <option value="">— Merge into GRD HP —</option>
          {grd.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <button type="button" className="admin-btn" disabled={busy || !target || !selected.length} onClick={merge}>{busy ? 'Merging…' : `⇄ Merge ${selected.length || ''} (${loans} loans)`}</button>
        {selected.length > 0 && <button type="button" className="admin-btn secondary" onClick={() => setPicked(new Set())}>Clear</button>}
      </div>
    </div>
    <div className="admin-table-wrap" style={{ maxHeight: 420, overflow: 'auto' }}>
      <table className="admin-table">
        <thead><tr><th style={{ width: 40 }}><input type="checkbox" aria-label="Select all shown" checked={allShown} onChange={toggleAll} /></th><th>HP Name on Loans</th><th>Loans</th><th>GRD</th></tr></thead>
        <tbody>
          {shown.map((i) => <tr key={i.name}>
            <td><input type="checkbox" aria-label={`Select ${i.name}`} checked={picked.has(i.name)} onChange={() => toggle(i.name)} /></td>
            <td><strong>{i.name}</strong></td>
            <td>{i.loans.toLocaleString('en-IN')}</td>
            <td>{grdKeys.has(key(i.name)) ? <span className="role-pill admin">GRD HP</span> : <span className="muted">Not in GRD</span>}</td>
          </tr>)}
          {!shown.length && <tr><td colSpan="4" className="empty-cell">{loading ? 'Loading…' : 'No HP name found.'}</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}
