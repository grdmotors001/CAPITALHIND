import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { getAdminToken } from './api';

// Admin > Customer Requests
//  - "login" tab: customers waiting for approval (new accounts + existing customers asking to link Google login)
//  - "loans" tab: new-loan requests sent by customers from the portal
async function adminRequest(path, { method = 'GET', body } = {}) {
  const token = getAdminToken();
  const res = await fetch(`/api/admin/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.error || 'Request failed');
  return data;
}

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const fmt = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

function LoginApprovals() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(null); // { type, text }

  const load = useCallback(() => {
    setLoading(true);
    adminRequest('customer-approvals?status=pending')
      .then((d) => setRows(d.customers || []))
      .catch((e) => setMsg({ type: 'error', text: e.message }))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function act(row, action) {
    let reason;
    if (action === 'reject') {
      reason = window.prompt('Reject karne ka reason (optional):', '');
      if (reason === null) return;
    } else if (!window.confirm(`${row.full_name || 'Is customer'} ko login approve karein?`)) return;
    try {
      const d = await adminRequest('customer-approvals', { method: 'POST', body: { id: row.id, action, reason } });
      setMsg({ type: 'success', text: d.message });
      load();
    } catch (e) { setMsg({ type: 'error', text: e.message }); }
  }

  return (
    <section className="admin-card staff-list-card">
      <div className="admin-card-title"><div><h2>Customer Login Approvals</h2><span>Approve hone ke baad hi customer login kar payega</span></div><button className="admin-btn secondary" onClick={load}>↻ Refresh</button></div>
      {msg && <div className={`admin-alert ${msg.type}`} style={{ margin: '0 20px 16px' }}>{msg.text}</div>}
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr><th>Customer</th><th>Mobile</th><th>Email</th><th>Request</th><th>Loan records</th><th>Requested</th><th>Action</th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan="7" className="empty-cell">Loading…</td></tr> : rows.map((r) => (
              <tr key={r.id}>
                <td><strong>{r.full_name || '—'}</strong></td>
                <td>{r.phone || '—'}</td>
                <td>{r.email || '—'}</td>
                <td>{r.request_type === 'google_link' ? 'Existing customer — Google login link' : 'New customer login'}</td>
                <td>{r.loans?.length ? r.loans.map((l) => <div key={l.application_no}>{l.loan_account_no || l.application_no} · {l.vehicle_no || '—'}</div>) : <span className="muted">No loan found</span>}</td>
                <td>{fmt(r.created_at)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="admin-btn small" onClick={() => act(r, 'approve')}>Approve</button>{' '}
                  <button className="admin-btn small secondary" onClick={() => act(r, 'reject')}>Reject</button>
                </td>
              </tr>
            ))}
            {!loading && !rows.length && <tr><td colSpan="7" className="empty-cell">Koi pending request nahi hai.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const LOAN_STATUSES = [['new', 'New'], ['contacted', 'Contacted'], ['converted', 'Converted'], ['rejected', 'Rejected']];

function LoanRequests() {
  const [status, setStatus] = useState('new');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    adminRequest(`loan-requests?status=${status}`)
      .then((d) => setRows(d.requests || []))
      .catch((e) => setMsg({ type: 'error', text: e.message }))
      .finally(() => setLoading(false));
  }, [status]);
  useEffect(() => { load(); }, [load]);

  async function setRowStatus(row, next) {
    const admin_notes = window.prompt('Note (optional):', row.admin_notes || '');
    if (admin_notes === null) return;
    try {
      await adminRequest('loan-requests', { method: 'POST', body: { id: row.id, status: next, admin_notes } });
      setMsg({ type: 'success', text: `Request marked ${next}.` });
      load();
    } catch (e) { setMsg({ type: 'error', text: e.message }); }
  }

  return (
    <section className="admin-card staff-list-card">
      <div className="admin-card-title">
        <div><h2>New Loan Requests</h2><span>Customers ne portal se loan apply kiya hai</span></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 'auto' }}>
            {LOAN_STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="all">All</option>
          </select>
          <button className="admin-btn secondary" onClick={load}>↻ Refresh</button>
        </div>
      </div>
      {msg && <div className={`admin-alert ${msg.type}`} style={{ margin: '0 20px 16px' }}>{msg.text}</div>}
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr><th>Applicant</th><th>Contact</th><th>Vehicle</th><th>Loan</th><th>Income</th><th>Remarks</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan="8" className="empty-cell">Loading…</td></tr> : rows.map((r) => (
              <tr key={r.id}>
                <td><strong>{r.full_name}</strong><div className="muted">{r.city || ''} · {fmt(r.created_at)}</div></td>
                <td>{r.phone}<div className="muted">{r.email || ''}</div></td>
                <td>{[r.vehicle_type, r.vehicle_model].filter(Boolean).join(' · ') || '—'}<div className="muted">{r.vehicle_price ? money(r.vehicle_price) : ''}</div></td>
                <td>{money(r.loan_amount)}<div className="muted">{r.tenure_months ? `${r.tenure_months} months` : ''}</div></td>
                <td>{r.monthly_income ? money(r.monthly_income) : '—'}</td>
                <td style={{ whiteSpace: 'normal', maxWidth: 220 }}>{r.remarks || '—'}{r.admin_notes && <div className="muted">Note: {r.admin_notes}</div>}</td>
                <td>{r.status}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {r.status !== 'contacted' && <button className="admin-btn small secondary" onClick={() => setRowStatus(r, 'contacted')}>Contacted</button>}{' '}
                  {r.status !== 'converted' && <button className="admin-btn small" onClick={() => setRowStatus(r, 'converted')}>Converted</button>}{' '}
                  {r.status !== 'rejected' && <button className="admin-btn small secondary" onClick={() => setRowStatus(r, 'rejected')}>Reject</button>}
                </td>
              </tr>
            ))}
            {!loading && !rows.length && <tr><td colSpan="8" className="empty-cell">Koi request nahi hai.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function CustomerRequests() {
  const { tab } = useParams();
  return <div className="admin-page">{tab === 'loans' ? <LoanRequests /> : <LoginApprovals />}</div>;
}
