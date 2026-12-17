import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ProfileMenu from '../../components/ProfileMenu';
import RoleNavigation from '../../components/RoleNavigation';
import { clearStaffToken } from '../../utils/staffAuth';
import { clearCurrentUser, getCurrentUser } from '../../utils/session';

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;
const token = () => localStorage.getItem('chfpl_staff_token') || '';
const day = (v) => String(v || '').slice(0, 10);

// Cashier panel (Head Office): receive cash from an FE receipt-wise.
// "Receive Cash" lists that FE pending receipts; tick the ones whose cash was received.
export default function CashierDashboard() {
  const nav = useNavigate();
  const user = getCurrentUser();
  const [data, setData] = useState({ field_executives: [], pending_receipts: [], recent_receipts: [], recent_handovers: [], total_cash_in_hand: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(null);       // FE whose cash is being received
  const [picked, setPicked] = useState({});     // receipt_id -> true
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const r = await fetch('/api/cashier/dashboard', { headers: { Authorization: `Bearer ${token()}` } });
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.error || 'Could not load cash dashboard');
      setData(d);
    } catch (e) { setError(e.message); } finally { setLoading(false); }
  }
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!open) load(); }, 15000); // do not refresh while the modal is open (so ticks do not vanish)
    return () => clearInterval(t);
  }, [open]);

  const feName = (id) => data.field_executives.find((x) => x.id === id)?.full_name || '—';
  const feReceipts = useMemo(() => (open ? data.pending_receipts.filter((r) => r.entered_by === open.id) : []), [open, data.pending_receipts]);
  const chosen = feReceipts.filter((r) => picked[r.id]);
  const chosenTotal = chosen.reduce((t, r) => t + Number(r.amount || 0), 0);

  function openModal(fe) {
    const all = {};
    data.pending_receipts.filter((r) => r.entered_by === fe.id).forEach((r) => { all[r.id] = true; });
    setPicked(all); setRemarks(''); setError(''); setOpen(fe);
  }

  async function collect() {
    if (!chosen.length) { setError('Tick at least one receipt.'); return; }
    setSaving(true); setError(''); setMsg('');
    try {
      const r = await fetch('/api/cashier/collect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body: JSON.stringify({ fe_user_id: open.id, receipt_ids: chosen.map((x) => x.id), remarks }),
      });
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.error || 'Could not record cash handover');
      setMsg(d.message); setOpen(null); await load();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }

  function logout() { clearStaffToken(); clearCurrentUser(); nav('/login', { replace: true }); }

  return (
    <div className="cashier-shell">
      <RoleNavigation role="cashier" />
      <header className="cashier-header">
        <div><strong>Cashier Panel</strong><small>Head Office — Field Executive Cash</small></div>
        <div className="cashier-head-actions"><ProfileMenu compact /><button onClick={logout}>↪ Logout</button></div>
      </header>
      <main className="cashier-main">
        <div className="cashier-welcome">
          <div><span>CASH CONTROL</span><h1>Welcome, {user?.name || 'Cashier'}</h1><p>Receive cash from an FE receipt-wise; an entry is made in the Cash Book automatically.</p></div>
          <button className="cashier-refresh" onClick={load} disabled={loading}>↻ Refresh</button>
        </div>
        {msg && <div className="cashier-alert success">✓ {msg}</div>}
        {error && !open && <div className="cashier-alert error">⚠ {error}</div>}

        <section className="cashier-kpis">
          <div><span>Total FE Cash In Hand</span><strong>{money(data.total_cash_in_hand)}</strong></div>
          <div><span>Field Executives</span><strong>{data.field_executives.length}</strong></div>
          <div><span>Active Cash Holders</span><strong>{data.field_executives.filter((x) => x.cash_in_hand > 0).length}</strong></div>
        </section>

        <section className="cashier-card">
          <div className="cashier-card-head"><div><h2>Field Executive Cash — Live</h2><p>Cash = FE collections minus cash already handed over.</p></div></div>
          <div className="cashier-table-wrap">
            <table className="cashier-table">
              <thead><tr><th>Field Executive</th><th>Mobile</th><th>Total Collected</th><th>Handed Over</th><th>Cash In Hand</th><th>Pending receipts</th><th>Action</th></tr></thead>
              <tbody>
                {loading ? <tr><td colSpan="7" className="cashier-empty">Loading…</td></tr>
                  : data.field_executives.length ? data.field_executives.map((fe) => (
                    <tr key={fe.id}>
                      <td><div className="cashier-person">{fe.profile_photo ? <img src={fe.profile_photo} alt="" /> : <span>{(fe.full_name || 'F').charAt(0)}</span>}<b>{fe.full_name}</b></div></td>
                      <td>{fe.phone || '—'}</td>
                      <td>{money(fe.total_collected)}</td>
                      <td>{money(fe.total_handed_over)}</td>
                      <td><strong className={fe.cash_in_hand ? 'cash-live' : ''}>{money(fe.cash_in_hand)}</strong></td>
                      <td>{fe.pending_count}</td>
                      <td><button className="cashier-collect-btn" disabled={!fe.pending_count} onClick={() => openModal(fe)}>Receive Cash</button></td>
                    </tr>
                  )) : <tr><td colSpan="7" className="cashier-empty">No Field Executives found.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="cashier-card">
          <div className="cashier-card-head"><div><h2>Recent Handovers</h2><p>Cash received at Head Office.</p></div></div>
          <div className="cashier-table-wrap">
            <table className="cashier-table">
              <thead><tr><th>Date</th><th>Handover no</th><th>FE</th><th>Receipts</th><th>Received by</th><th>Amount</th></tr></thead>
              <tbody>
                {data.recent_handovers.length ? data.recent_handovers.map((h) => (
                  <tr key={h.id}><td>{day(h.handover_date)}</td><td>{h.handover_no}</td><td>{feName(h.fe_user_id)}</td><td>{h.receipt_count || '—'}</td><td>{h.cashier || '—'}</td><td><b>{money(h.amount)}</b></td></tr>
                )) : <tr><td colSpan="6" className="cashier-empty">No handovers yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="cashier-card">
          <div className="cashier-card-head"><div><h2>Recent Cash Receipts</h2><p>Latest collections made by FEs.</p></div></div>
          <div className="cashier-table-wrap">
            <table className="cashier-table">
              <thead><tr><th>Date</th><th>Receipt</th><th>FE</th><th>Customer</th><th>Vehicle</th><th>Amount</th><th>Status</th></tr></thead>
              <tbody>
                {data.recent_receipts.length ? data.recent_receipts.map((r) => (
                  <tr key={r.id}><td>{day(r.created_at)}</td><td>{r.receipt_no}</td><td>{feName(r.entered_by)}</td><td>{r.customer_name || '—'}</td><td>{r.vehicle_no || '—'}</td><td><b>{money(r.amount)}</b></td><td>{r.handed_over ? 'Handed over' : 'With FE'}</td></tr>
                )) : <tr><td colSpan="7" className="cashier-empty">No receipts yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {open && (
        <div className="cashier-modal-backdrop">
          <div className="cashier-modal" style={{ width: 'min(760px,100%)', maxHeight: '92vh', overflow: 'auto' }}>
            <h2>Receive Cash — {open.full_name}</h2>
            <p>Tick the receipts whose cash has been received. Total: <strong>{money(chosenTotal)}</strong> ({chosen.length}/{feReceipts.length})</p>
            {error && <div className="cashier-alert error">⚠ {error}</div>}
            <div className="cashier-table-wrap">
              <table className="cashier-table" style={{ minWidth: 560 }}>
                <thead>
                  <tr>
                    <th><input type="checkbox" checked={chosen.length === feReceipts.length && feReceipts.length > 0}
                      onChange={(e) => { const m = {}; if (e.target.checked) feReceipts.forEach((r) => { m[r.id] = true; }); setPicked(m); }} /></th>
                    <th>Receipt no</th><th>Date</th><th>Vehicle no</th><th>Customer</th><th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {feReceipts.map((r) => (
                    <tr key={r.id}>
                      <td><input type="checkbox" checked={!!picked[r.id]} onChange={(e) => setPicked((p) => ({ ...p, [r.id]: e.target.checked }))} /></td>
                      <td>{r.receipt_no}</td><td>{day(r.receipt_date || r.created_at)}</td><td>{r.vehicle_no || '—'}</td><td>{r.customer_name || '—'}</td><td><b>{money(r.amount)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label>Remarks<textarea rows="2" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Evening / next day cash handover" /></label>
            <div>
              <button onClick={() => setOpen(null)}>Cancel</button>
              <button className="primary" disabled={saving || !chosen.length} onClick={collect}>{saving ? 'Saving…' : `✓ Receive ${money(chosenTotal)}`}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
