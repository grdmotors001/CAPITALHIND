import { Fragment, useCallback, useEffect, useState } from 'react';
import { getCashBook } from '../../apps/admin/api';

// Cash Book — Head Office me FE se aaya cash.
// FE row par click: us FE ke handovers, aur har handover ki receipts (receipt no, amount, vehicle no).
// Date filter handover date par chalta hai.

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;
const fmt = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};
const iso = (d) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
const today = () => iso(new Date());
const monthStart = () => today().slice(0, 8) + '01';

export default function CashBook() {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [feId, setFeId] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await getCashBook({ from, to, feId }));
    } catch (e) {
      setError(e.message || 'Could not load cash book');
    } finally {
      setLoading(false);
    }
  }, [from, to, feId]);

  useEffect(() => { load(); }, [load]);

  const toggle = (id) => setOpen((o) => ({ ...o, [id]: !o[id] }));
  const rows = data?.field_executives || [];

  return (
    <div className="admin-page">
      <div className="admin-page-head">
        <div>
          <div className="admin-eyebrow">ACCOUNTING</div>
          <h1>Cash Book</h1>
          <p>Head Office me Field Executives se aaya cash — FE-wise, receipt detail ke saath.</p>
        </div>
        <button className="admin-btn" onClick={load} disabled={loading}>↻ Refresh</button>
      </div>

      <section className="admin-card" style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label>From<br /><input type="date" className="admin-search" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<br /><input type="date" className="admin-search" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
          <label>Field Executive<br />
            <select className="admin-search" value={feId} onChange={(e) => setFeId(e.target.value)}>
              <option value="">All FEs</option>
              {(data?.all_field_executives || []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
        </div>
      </section>

      {error && <div className="admin-alert error">⚠ {error}</div>}

      <section className="cashier-kpis">
        <div><span>Cash received at Head Office</span><strong>{money(data?.total_received)}</strong></div>
        <div><span>Handovers / Receipts</span><strong>{data?.handover_count ?? 0} / {data?.receipt_count ?? 0}</strong></div>
        <div><span>Abhi FEs ke paas (all-time)</span><strong>{money(data?.total_in_hand_with_fe)}</strong></div>
      </section>

      <section className="admin-card staff-list-card">
        <div className="admin-card-title">
          <div><h2>FE-wise Cash Received</h2><span>{fmt(data?.range?.from || from)} – {fmt(data?.range?.to || to)} · FE par click karke detail dekhein</span></div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr><th>Field Executive</th><th>Handovers</th><th>Receipts</th><th>Cash received</th><th>Still with FE</th><th /></tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="6" className="empty-cell">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan="6" className="empty-cell">Is period me koi cash handover nahi hua.</td></tr>
              ) : rows.map((fe) => (
                <Fragment key={fe.fe_id}>
                  <tr style={{ cursor: 'pointer' }} onClick={() => toggle(fe.fe_id)}>
                    <td><strong>{fe.fe_name}</strong><div className="muted">{fe.phone || ''}</div></td>
                    <td>{fe.handover_count}</td>
                    <td>{fe.receipt_count}</td>
                    <td><strong>{money(fe.total_received)}</strong></td>
                    <td>{money(fe.in_hand)}</td>
                    <td>{fe.handover_count ? (open[fe.fe_id] ? '▲ Hide' : '▼ Detail') : ''}</td>
                  </tr>
                  {open[fe.fe_id] && (
                    <tr>
                      <td colSpan="6" style={{ background: 'rgba(0,0,0,.03)' }}>
                        {fe.handovers.map((h) => (
                          <div key={h.id} style={{ marginBottom: 14 }}>
                            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontWeight: 700, marginBottom: 6 }}>
                              <span>{h.handover_no}</span>
                              <span>{fmt(h.handover_date)}</span>
                              <span>Received by: {h.cashier || '—'}</span>
                              <span>{money(h.amount)}</span>
                              {h.remarks && <span className="muted" style={{ fontWeight: 400 }}>“{h.remarks}”</span>}
                            </div>
                            {h.receipts.length === 0 ? (
                              <div className="muted">Purana handover — receipt-wise detail available nahi hai.</div>
                            ) : (
                              <table className="admin-table">
                                <thead><tr><th>Receipt no</th><th>Date</th><th>Vehicle no</th><th>Customer</th><th>Amount</th></tr></thead>
                                <tbody>
                                  {h.receipts.map((r) => (
                                    <tr key={r.id}>
                                      <td>{r.receipt_no || '—'}</td>
                                      <td>{fmt(r.receipt_date)}</td>
                                      <td>{r.vehicle_no || '—'}</td>
                                      <td>{r.customer_name || '—'}<div className="muted">{r.application_no || ''}</div></td>
                                      <td><b>{money(r.amount)}</b></td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </div>
                        ))}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
            {!loading && rows.length > 0 && (
              <tfoot>
                <tr>
                  <td><b>Total</b></td><td><b>{data.handover_count}</b></td><td><b>{data.receipt_count}</b></td>
                  <td><b>{money(data.total_received)}</b></td><td><b>{money(data.total_in_hand_with_fe)}</b></td><td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
    </div>
  );
}
