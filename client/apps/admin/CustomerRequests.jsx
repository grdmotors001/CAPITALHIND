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
    } else if (!window.confirm(`${row.full_name || 'This customer'} - approve login?`)) return;
    try {
      const d = await adminRequest('customer-approvals', { method: 'POST', body: { id: row.id, action, reason } });
      setMsg({ type: 'success', text: d.message });
      load();
    } catch (e) { setMsg({ type: 'error', text: e.message }); }
  }

  return (
    <section className="admin-card staff-list-card">
      <div className="admin-card-title"><div><h2>Customer Login Approvals</h2><span>The customer can log in only after approval</span></div><button className="admin-btn secondary" onClick={load}>↻ Refresh</button></div>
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
            {!loading && !rows.length && <tr><td colSpan="7" className="empty-cell">There are no pending requests.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const EMPTY_KYC = { tenure_months: '', dob: '', gender: '', pan: '', aadhaar: '', address: '', city: '', state: '', pincode: '' };

// Salary King request -> real loan application. Admin fills what the Salary King form does not collect.
function ConvertModal({ row, onClose, onDone }) {
  const [f, setF] = useState({ ...EMPTY_KYC, tenure_months: row.tenure_months || '', pan: row.pan || '', dob: row.dob || '', city: row.city || '' });
  const [base, setBase] = useState({ full_name: row.full_name || '', phone: row.phone || '', loan_amount: row.loan_amount || '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const setB = (k) => (e) => setBase((p) => ({ ...p, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const d = await adminRequest('convert-loan-request', {
        method: 'POST',
        body: { request_id: row.id, ...base, ...f, pan: f.pan.toUpperCase(), aadhaar: f.aadhaar.replace(/\D/g, '') },
      });
      onDone(d.message);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }

  const grid = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <form onSubmit={submit} className="admin-card" style={{ width: 'min(680px, 100%)', maxHeight: '92vh', overflowY: 'auto', padding: 20 }}>
        <div className="admin-card-title" style={{ padding: 0, marginBottom: 12 }}>
          <div><h2>Convert to Loan</h2><span>Salary King request #{row.id} — talk to the customer and fill in these details</span></div>
          <button type="button" className="admin-btn secondary" onClick={onClose} disabled={busy}>✕</button>
        </div>
        {err && <div className="admin-alert error" style={{ marginBottom: 12 }}>{err}</div>}
        <div style={grid}>
          <label>Full Name<input value={base.full_name} onChange={setB('full_name')} required /></label>
          <label>Mobile<input value={base.phone} onChange={setB('phone')} inputMode="numeric" maxLength={10} required /></label>
          <label>Loan Amount (₹)<input value={base.loan_amount} onChange={setB('loan_amount')} inputMode="numeric" required /></label>
          <label>Tenure (months)<input value={f.tenure_months} onChange={set('tenure_months')} inputMode="numeric" required /></label>
          <label>Date of Birth<input type="date" value={f.dob} onChange={set('dob')} required /></label>
          <label>Gender<select value={f.gender} onChange={set('gender')}><option value="">—</option><option>Male</option><option>Female</option><option>Other</option></select></label>
          <label>PAN<input value={f.pan} onChange={set('pan')} maxLength={10} placeholder="ABCDE1234F" required /></label>
          <label>Aadhaar (12 digits)<input value={f.aadhaar} onChange={set('aadhaar')} inputMode="numeric" maxLength={14} required /></label>
          <label style={{ gridColumn: '1 / -1' }}>Address<input value={f.address} onChange={set('address')} required /></label>
          <label>City<input value={f.city} onChange={set('city')} /></label>
          <label>State<input value={f.state} onChange={set('state')} /></label>
          <label>Pincode<input value={f.pincode} onChange={set('pincode')} inputMode="numeric" maxLength={6} required /></label>
        </div>
        <p className="muted" style={{ marginTop: 12 }}>Interest rate and EMI are not set here; they are set on the "Create Loan" screen after approval.</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="admin-btn secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="admin-btn" disabled={busy}>{busy ? 'Creating…' : 'Create Loan Application'}</button>
        </div>
      </form>
    </div>
  );
}

const LOAN_STATUSES = [['new', 'New'], ['contacted', 'Contacted'], ['converted', 'Converted'], ['rejected', 'Rejected']];

function LoanRequests() {
  const [status, setStatus] = useState('new');
  const [source, setSource] = useState('all');
  const [convertRow, setConvertRow] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    adminRequest(`loan-requests?status=${status}&source=${source}`)
      .then((d) => setRows(d.requests || []))
      .catch((e) => setMsg({ type: 'error', text: e.message }))
      .finally(() => setLoading(false));
  }, [status, source]);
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
        <div><h2>New Loan Requests</h2><span>Customers who applied for a loan through the portal</span></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <select value={source} onChange={(e) => setSource(e.target.value)} style={{ width: 'auto' }}>
            <option value="all">All sources</option><option value="portal">CHFPL Portal</option><option value="salaryking">Salary King</option>
          </select>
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
                <td><strong>{r.full_name}</strong>{r.source === 'salaryking' && <span style={{ marginLeft: 8, padding: '2px 8px', borderRadius: 999, background: '#0a5a47', color: '#fff', fontSize: 11 }}>Salary King</span>}<div className="muted">{r.city || ''} · {fmt(r.created_at)}</div>{r.pan && <div className="muted">PAN: {r.pan} · DOB: {r.dob}<br />Father: {r.father_name}<br />Purpose: {r.purpose}</div>}</td>
                <td>{r.phone}<div className="muted">{r.email || ''}</div></td>
                <td>{[r.vehicle_type, r.vehicle_model].filter(Boolean).join(' · ') || '—'}<div className="muted">{r.vehicle_price ? money(r.vehicle_price) : ''}</div></td>
                <td>{money(r.loan_amount)}<div className="muted">{r.tenure_months ? `${r.tenure_months} months` : ''}</div></td>
                <td>{r.monthly_income ? money(r.monthly_income) : '—'}<div className="muted">{r.employment_type || ''}{r.income_mode ? ` · ${r.income_mode} · date ${r.salary_day}` : ''}</div></td>
                <td style={{ whiteSpace: 'normal', maxWidth: 220 }}>{r.remarks || '—'}{r.admin_notes && <div className="muted">Note: {r.admin_notes}</div>}</td>
                <td>{r.status}{r.loan_application_id ? <div className="muted">Loan app #{r.loan_application_id}</div> : null}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {r.status !== 'contacted' && <button className="admin-btn small secondary" onClick={() => setRowStatus(r, 'contacted')}>Contacted</button>}{' '}
                  {r.source === 'salaryking' && !r.loan_application_id && r.status !== 'converted' && r.status !== 'rejected' && <button className="admin-btn small" onClick={() => setConvertRow(r)}>Convert to Loan</button>}{' '}
                  {r.source !== 'salaryking' && r.status !== 'converted' && <button className="admin-btn small" onClick={() => setRowStatus(r, 'converted')}>Converted</button>}{' '}
                  {r.status !== 'rejected' && <button className="admin-btn small secondary" onClick={() => setRowStatus(r, 'rejected')}>Reject</button>}
                </td>
              </tr>
            ))}
            {!loading && !rows.length && <tr><td colSpan="8" className="empty-cell">There are no requests.</td></tr>}
          </tbody>
        </table>
      </div>
      {convertRow && <ConvertModal row={convertRow} onClose={() => setConvertRow(null)} onDone={(text) => { setConvertRow(null); setMsg({ type: 'success', text }); load(); }} />}
    </section>
  );
}

export default function CustomerRequests() {
  const { tab } = useParams();
  return <div className="admin-page">{tab === 'loans' ? <LoanRequests /> : <LoginApprovals />}</div>;
}
