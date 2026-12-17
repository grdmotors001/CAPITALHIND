import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiGet, apiPost, clearAppUserToken } from '../../utils/appUserAuth';
import { getCurrentUser, clearCurrentUser } from '../../utils/session';
import RoleNavigation from '../../components/RoleNavigation';
import ProfileMenu from '../../components/ProfileMenu';

// Landing page for a customer who signed in with Google and has no loan record yet
// (account_scope = 'apply_only'): they can only send a new-loan request here.
const VEHICLE_TYPES = ['E-Rickshaw', 'E-Loader', 'Two Wheeler', 'Three Wheeler', 'Car', 'Other'];
const TENURES = [12, 18, 24, 30, 36, 48, 60];
const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const fmtDate = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const label = (v) => String(v || '—').replaceAll('_', ' ');
const field = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', marginTop: 6, font: 'inherit', borderRadius: 8, border: '1px solid var(--line,#ccc)', background: 'var(--surface,#fff)', color: 'var(--ink,#222)' };
const lab = { fontSize: 12, fontWeight: 700, display: 'block' };

export default function CustomerApplyLoan() {
  const navigate = useNavigate();
  const user = getCurrentUser() || {};
  const [form, setForm] = useState({ full_name: user.name || '', phone: '', city: '', vehicle_type: '', vehicle_model: '', vehicle_price: '', loan_amount: '', tenure_months: '', monthly_income: '', remarks: '' });
  const [requests, setRequests] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const load = () => apiGet('/api/customer', 'apply-loan').then((d) => setRequests(d.requests || [])).catch(() => {});
  useEffect(() => { load(); }, []);

  function logout() { clearCurrentUser(); clearAppUserToken(); navigate('/login'); }

  async function submit(e) {
    e.preventDefault();
    setError(''); setDone(''); setBusy(true);
    try {
      const d = await apiPost('/api/customer', 'apply-loan', {
        ...form,
        phone: form.phone.replace(/\D/g, ''),
        loan_amount: Number(form.loan_amount),
        tenure_months: form.tenure_months ? Number(form.tenure_months) : null,
        vehicle_price: form.vehicle_price ? Number(form.vehicle_price) : null,
        monthly_income: form.monthly_income ? Number(form.monthly_income) : null,
      });
      setDone(d.message || 'The request has been submitted.');
      setForm((f) => ({ ...f, vehicle_type: '', vehicle_model: '', vehicle_price: '', loan_amount: '', tenure_months: '', monthly_income: '', remarks: '' }));
      load();
    } catch (err) {
      setError(err.message || 'There was a problem submitting the request.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="customer-shell">
      <RoleNavigation role="customer" />
      <header className="customer-header">
        <div><div className="customer-brand">Capital Hind Finance</div><div className="customer-sub">Customer Loan Portal</div></div>
        <div><ProfileMenu compact /><span>{user.full_name || user.name || 'Customer'}</span><button onClick={logout}>↪ Logout</button></div>
      </header>
      <main className="customer-main">
        <div className="customer-page-head">
          <div>
            <div className="customer-eyebrow">NEW LOAN</div>
            <h1>Apply for a new loan</h1>
            <p>Fill in the details below and our team will contact you.</p>
          </div>
        </div>

        {error && <div className="customer-error">⚠ {error}</div>}
        {done && <div className="customer-error" style={{ background: '#eef7ee', color: '#1e6b2f' }}>✅ {done}</div>}

        <section className="customer-card">
          <div className="customer-card-head"><h2>Loan request</h2><p>Fields marked * are required.</p></div>
          <form onSubmit={submit} style={{ padding: 20, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 16 }}>
            <label style={lab}>Full name *<input style={field} required minLength={2} value={form.full_name} onChange={set('full_name')} /></label>
            <label style={lab}>Mobile number *<input style={field} required inputMode="numeric" maxLength={10} pattern="[6-9][0-9]{9}" title="10-digit mobile number" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))} placeholder="10-digit mobile" /></label>
            <label style={lab}>City<input style={field} value={form.city} onChange={set('city')} /></label>
            <label style={lab}>Vehicle type
              <select style={field} value={form.vehicle_type} onChange={set('vehicle_type')}>
                <option value="">Select…</option>{VEHICLE_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label style={lab}>Vehicle model<input style={field} value={form.vehicle_model} onChange={set('vehicle_model')} /></label>
            <label style={lab}>Vehicle price (₹)<input style={field} type="number" min="0" value={form.vehicle_price} onChange={set('vehicle_price')} /></label>
            <label style={lab}>Loan amount needed (₹) *<input style={field} type="number" min="5000" required value={form.loan_amount} onChange={set('loan_amount')} /></label>
            <label style={lab}>Tenure
              <select style={field} value={form.tenure_months} onChange={set('tenure_months')}>
                <option value="">Select…</option>{TENURES.map((t) => <option key={t} value={t}>{t} months</option>)}
              </select>
            </label>
            <label style={lab}>Monthly income (₹)<input style={field} type="number" min="0" value={form.monthly_income} onChange={set('monthly_income')} /></label>
            <label style={{ ...lab, gridColumn: '1/-1' }}>Anything else we should know<textarea style={{ ...field, minHeight: 70 }} maxLength={500} value={form.remarks} onChange={set('remarks')} /></label>
            <div style={{ gridColumn: '1/-1' }}>
              <button disabled={busy} style={{ padding: '11px 22px', borderRadius: 8, border: 0, background: 'var(--maroon,#8b1238)', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>{busy ? 'Sending…' : 'Submit loan request'}</button>
            </div>
          </form>
        </section>

        <section className="customer-card">
          <div className="customer-card-head"><h2>My requests</h2><p>Status of the requests you submitted.</p></div>
          <div className="customer-table-wrap">
            <table className="customer-table">
              <thead><tr><th>Date</th><th>Vehicle</th><th>Amount</th><th>Tenure</th><th>Status</th></tr></thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id}><td>{fmtDate(r.created_at)}</td><td>{[r.vehicle_type, r.vehicle_model].filter(Boolean).join(' · ') || '—'}</td><td>{money(r.loan_amount)}</td><td>{r.tenure_months ? `${r.tenure_months} months` : '—'}</td><td><span className="customer-status">{label(r.status)}</span></td></tr>
                ))}
                {!requests.length && <tr><td colSpan="5" className="customer-empty">You have not submitted any request yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
