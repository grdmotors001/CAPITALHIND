import { useEffect, useState } from 'react';
import { searchLoans } from './api';
import LoanView from './LoanView';

// Sirf dropdown: page ki list par koi asar nahi.
export default function LoanSearch() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);
  const ready = q.replace(/[\s-]/g, '').length >= 4;

  useEffect(() => {
    setRows(null); setError('');
    if (!ready) return undefined;
    let live = true;
    const t = setTimeout(() => {
      searchLoans(q)
        .then((d) => { if (live) setRows(d.results); })
        .catch((e) => { if (live) setError(e.message); });
    }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [q, ready]);

  return (
    <div style={{ position: 'relative', margin: '8px 0' }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <input className="admin-search" style={{ flex: 1, width: '100%' }} value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="🔎 Naam / mobile / vehicle / DO / chassis no." />
        {q && <button type="button" className="admin-btn small secondary" onClick={() => setQ('')}>✕</button>}
      </div>
      {ready && (
        <div className="admin-card" style={{ position: 'absolute', zIndex: 30, left: 0, right: 0, maxHeight: '60vh', overflowY: 'auto' }}>
          {error && <div>⚠ {error}</div>}
          {!error && rows === null && <div className="muted">Dhoondh rahe hain…</div>}
          {rows?.length === 0 && <div className="muted">Koi record nahi mila.</div>}
          {rows?.map((r) => (
            <div key={r.id} role="button" tabIndex={0} onClick={() => setOpenId(r.id)} onKeyDown={(e) => { if (e.key === 'Enter') setOpenId(r.id); }} style={{ cursor: 'pointer', padding: '8px 0', borderBottom: '1px solid rgba(128,128,128,.3)' }}>
              <div><strong>{r.full_name || '—'}</strong> {r.phone && <a href={`tel:${r.phone}`} onClick={(e) => e.stopPropagation()}>📞 {r.phone}</a>}</div>
              <div>{r.vehicle_no || '—'} · DO: {r.do_no || r.application_no || '—'} · Loan: {r.loan_account_no || '—'}</div>
              <div className="muted">Chassis: {r.chassis_no || '—'}</div>
              <div className="muted">{r.address}</div>
              <div className="muted">Status: {r.case_status || r.application_status || '—'}{r.repo_date ? ` · REPO ${r.repo_date}` : ''}</div>
            </div>
          ))}
        </div>
      )}
      {openId && <LoanView id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
