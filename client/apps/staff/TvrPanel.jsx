import { useCallback, useEffect, useState } from 'react';
import { listStaffTvr, submitStaffTvr } from './api';

// TVR queue — koi bhi Staff Positive / Negative kar sakta hai (assign nahi hota).
// Kisne kiya, kab, aur remark save hota hai.
const inr = (v) => (v == null || v === '' ? '—' : '₹' + Number(v).toLocaleString('en-IN'));
const when = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const tvrLabel = (s) => (s === 'verified' ? 'Positive' : s === 'failed' ? 'Negative' : 'Pending');

function Fi({ fi }) {
  if (!fi) return <span className="muted">No FI data</span>;
  return (
    <>
      <span className={`role-pill ${fi.recommendation === 'positive' ? 'field_executive' : 'staff'}`}>{fi.recommendation || '—'}</span>
      <div className="muted">{[fi.residence_type, fi.monthly_income ? inr(fi.monthly_income) : ''].filter(Boolean).join(' · ')}</div>
      {fi.remarks && <div className="muted">“{fi.remarks}”</div>}
    </>
  );
}

export default function TvrPanel() {
  const [rows, setRows] = useState([]);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [remarks, setRemarks] = useState({});
  const [busy, setBusy] = useState(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await listStaffTvr();
      setRows(d.applications || []);
      setRecent(d.recent || []);
      setError('');
    } catch (e) { setError(e.message); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function decide(a, decision) {
    const note = String(remarks[a.id] || '').trim();
    if (!note) { setError('Remark likhna zaroori hai.'); setMessage(''); return; }
    if (!window.confirm(`${a.application_no}: TVR ${decision === 'positive' ? 'POSITIVE' : 'NEGATIVE'} save karein?`)) return;
    setBusy(a.id); setError(''); setMessage('');
    try {
      const d = await submitStaffTvr({ loan_application_id: a.id, decision, remarks: note });
      setMessage(`${a.application_no}: ${d.message}`);
      setRemarks((r) => { const n = { ...r }; delete n[a.id]; return n; });
      await load();
    } catch (e) { setError(e.message); }
    setBusy(null);
  }

  const q = search.trim().toLowerCase();
  const shown = q ? rows.filter((a) => [a.application_no, a.customer_name, a.customer_phone, a.dealer_name].some((x) => String(x || '').toLowerCase().includes(q))) : rows;

  return (
    <section className="cashier-card">
      <div className="cashier-card-head">
        <h2>TVR <span className="muted">({rows.length} pending)</span></h2>
        <p>FI ho chuki applications. Customer se verify karke Positive / Negative dabayein aur remark likhein — aapka naam save hoga.</p>
      </div>
      <div style={{ padding: 22 }}>
        {message && <div className="admin-alert success">✓ {message}</div>}
        {error && <div className="admin-alert error">⚠ {error}</div>}
        <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
          <input style={{ flex: 1, minWidth: 0 }} placeholder="Search application / customer / mobile / dealer" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button type="button" className="admin-btn secondary" onClick={load} disabled={loading}>↻ Refresh</button>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Application</th><th>Customer</th><th>Dealer / Vehicle</th><th>FI</th><th>TVR</th><th>Action</th></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan="6" className="empty-cell">Loading…</td></tr>
                : shown.length === 0 ? <tr><td colSpan="6" className="empty-cell">Koi TVR pending nahi hai.</td></tr>
                : shown.map((a) => (
                  <tr key={a.id}>
                    <td><strong>{a.application_no}</strong><div className="muted">{inr(a.loan_amount_requested)}{a.tenure_months ? ` · ${a.tenure_months} mo` : ''}</div></td>
                    <td className="contact-text"><div>{a.customer_name || '—'}</div><div className="muted">{a.customer_phone}</div><div className="muted">{a.customer_address}</div></td>
                    <td>{a.dealer_name || '—'}<div className="muted">{a.vehicle_model || '—'}</div></td>
                    <td><Fi fi={a.fi} /></td>
                    <td>
                      <span className={`role-pill ${a.tvr_status === 'failed' ? 'admin' : 'staff'}`}>{tvrLabel(a.tvr_status)}</span>
                      {a.tvr_done_by_name && <div className="muted">by {a.tvr_done_by_name} · {when(a.tvr_done_at)}</div>}
                      {a.tvr_remarks && <div className="muted">“{a.tvr_remarks}”</div>}
                    </td>
                    <td className="actions-cell" style={{ minWidth: 230 }}>
                      <input placeholder="Remark (zaroori)" maxLength={500} value={remarks[a.id] || ''} style={{ width: '100%', marginBottom: 8 }}
                        onChange={(e) => setRemarks((r) => ({ ...r, [a.id]: e.target.value }))} />
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="admin-btn small" disabled={busy === a.id} onClick={() => decide(a, 'positive')}>👍 Positive</button>
                        <button type="button" className="admin-btn small danger" disabled={busy === a.id} onClick={() => decide(a, 'negative')}>👎 Negative</button>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {recent.length > 0 && (
          <>
            <h3 className="kyc-section-title" style={{ marginTop: 22 }}>Recent TVR <span>(last {recent.length})</span></h3>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Application</th><th>Customer</th><th>Result</th><th>Done by</th><th>Remark</th></tr></thead>
                <tbody>
                  {recent.map((a) => (
                    <tr key={a.id}>
                      <td><strong>{a.application_no}</strong></td>
                      <td>{a.customer_name || '—'}<div className="muted">{a.customer_phone}</div></td>
                      <td><span className={`role-pill ${a.tvr_status === 'verified' ? 'field_executive' : 'admin'}`}>{tvrLabel(a.tvr_status)}</span></td>
                      <td>{a.tvr_done_by_name || '—'}<div className="muted">{when(a.tvr_done_at)}</div></td>
                      <td>{a.tvr_remarks || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
