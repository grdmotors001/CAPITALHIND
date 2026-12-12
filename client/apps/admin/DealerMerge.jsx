import { useState } from 'react';
import { getAdminToken } from './api';

// Button + modal for Accounts -> Dealers:   <DealerMerge onDone={reloadDealers} />
// Dealers created by the repo-sheet import (branch names that were not in GRD) are listed here.
// Pick the real GRD dealer for each one and Merge: repos/loans move to the GRD dealer, the temporary dealer is removed,
// and its name is remembered so the next import maps straight to the GRD dealer.

const authHeaders = () => ({ Authorization: `Bearer ${getAdminToken()}` });

export default function DealerMerge({ onDone }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [local, setLocal] = useState([]);
  const [grd, setGrd] = useState([]);
  const [pick, setPick] = useState({});      // local dealer id -> grd_dealer_id
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('');

  async function load() {
    setLoading(true); setError('');
    try {
      const r = await fetch('/api/admin/dealer-merge', { headers: authHeaders() });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'Could not load dealers');
      setLocal(d.local_dealers || []); setGrd(d.grd_dealers || []);
      setPick(Object.fromEntries((d.local_dealers || []).filter((x) => x.suggested).map((x) => [x.id, String(x.suggested.grd_dealer_id)])));
      if (d.warning) setError(d.warning);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  function openModal() { setOpen(true); setNotice(''); load(); }

  async function merge(row) {
    const target = pick[row.id];
    if (!target) return;
    const targetName = grd.find((g) => String(g.grd_dealer_id) === String(target))?.dealer_name || 'selected GRD dealer';
    if (!window.confirm(`"${row.dealer_name}" ko "${targetName}" me merge karein?\n${row.repo_count} repo / ${row.loan_count} loan target dealer par chale jayenge. Ye undo nahi hota.`)) return;
    setBusyId(row.id); setError(''); setNotice('');
    try {
      const r = await fetch('/api/admin/dealer-merge', {
        method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ source_id: row.id, target_grd_dealer_id: target }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'Merge failed');
      setLocal((x) => x.filter((v) => v.id !== row.id));
      setNotice(d.linked_only ? `${row.dealer_name} GRD dealer se link ho gaya.` : `${row.dealer_name} → ${d.merged_into?.dealer_name || targetName} merge ho gaya.`);
      onDone?.();
    } catch (e) { setError(e.message); }
    finally { setBusyId(null); }
  }

  const rows = local.filter((d) => !filter || d.dealer_name.toLowerCase().includes(filter.toLowerCase()));

  return <>
    <button type="button" className="admin-btn secondary" onClick={openModal}>🔗 Merge Dealers</button>
    {open && <div className="admin-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busyId && setOpen(false)}>
      <section className="admin-modal" style={{ width: 'min(980px,96vw)' }}>
        <div className="admin-modal-head">
          <div><div className="admin-eyebrow">DEALER MASTER</div><h2>Merge Dealers</h2>
            <span className="muted">Import se bane (GRD se na jude) dealers ko GRD ke asli dealer me merge karein.</span></div>
          <button type="button" className="admin-btn secondary" onClick={() => setOpen(false)} disabled={!!busyId}>✕</button>
        </div>
        {error && <div className="admin-alert error">⚠ {error}</div>}
        {notice && <div className="admin-alert success">✓ {notice}</div>}
        <input className="admin-search" style={{ margin: '8px 0' }} placeholder="🔎 Filter dealer name" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
          <table className="admin-table">
            <thead><tr><th>Import dealer</th><th>Repos</th><th>Loans</th><th>Merge into (GRD dealer)</th><th /></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={5}>Loading…</td></tr>}
              {!loading && !rows.length && <tr><td colSpan={5}>Koi unmerged dealer nahi hai.</td></tr>}
              {rows.map((d) => <tr key={d.id}>
                <td><strong>{d.dealer_name}</strong><div className="muted" style={{ fontSize: 11 }}>{d.dealer_code}</div></td>
                <td>{d.repo_count}</td><td>{d.loan_count}</td>
                <td>
                  <select className="repo-park-select" value={pick[d.id] || ''} onChange={(e) => setPick((p) => ({ ...p, [d.id]: e.target.value }))}>
                    <option value="">— select GRD dealer —</option>
                    {grd.map((g) => <option key={g.grd_dealer_id} value={g.grd_dealer_id}>{g.dealer_name}{g.dealer_code ? ` (${g.dealer_code})` : ''}</option>)}
                  </select>
                  {d.suggested && <div className="muted" style={{ fontSize: 11 }}>Suggested: {d.suggested.dealer_name} ({d.suggested.score}%)</div>}
                </td>
                <td><button type="button" className="admin-btn small" disabled={!pick[d.id] || busyId === d.id} onClick={() => merge(d)}>{busyId === d.id ? '…' : 'Merge'}</button></td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </section>
    </div>}
  </>;
}
