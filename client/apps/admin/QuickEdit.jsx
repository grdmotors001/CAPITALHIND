import { useEffect, useState } from 'react';
import { getAdminToken, listDealers } from './api';

// Admin quick edit. Only changed dealer / filled fields are applied by /api/admin/applicants.
export default function QuickEdit({ row, onClose, onSaved }) {
  const [dealers, setDealers] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState({
    full_name: row.customer_name || '', phone: row.customer_phone || '',
    loan_amount_requested: row.loan_amount_requested ?? '', tenure_months: row.tenure_months ?? '',
    vehicle_condition: row.vehicle_condition || '', grd_dealer_id: '',
  });
  useEffect(() => { listDealers().then((d) => setDealers(d.dealers || [])).catch((e) => setError(e.message)); }, []);
  const input = (k, label, type = 'text') => <div><label>{label}</label><input type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>;

  async function save(e) {
    e.preventDefault(); setSaving(true); setError('');
    const { full_name, phone, grd_dealer_id, ...loan } = f;
    try {
      const r = await fetch('/api/admin/applicants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAdminToken()}` },
        body: JSON.stringify({ id: row.id, customer: { full_name, phone }, loan, grd_dealer_id }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'Save nahi hua.');
      onSaved();
    } catch (err) { setError(err.message); setSaving(false); }
  }

  return <div className="admin-modal-backdrop"><form className="admin-modal large" onSubmit={save}>
    <div className="admin-modal-head"><h2>Edit {row.application_no}</h2><button type="button" className="admin-btn secondary" onClick={onClose}>✕</button></div>
    {error && <div className="admin-alert error">⚠ {error}</div>}
    <div className="form-grid">
      {input('full_name', 'Customer Name')}{input('phone', 'Mobile')}
      {input('loan_amount_requested', 'Loan Amount', 'number')}{input('tenure_months', 'Tenure (months)', 'number')}
      <div><label>Vehicle</label><select value={f.vehicle_condition} onChange={(e) => setF({ ...f, vehicle_condition: e.target.value })}><option value="">—</option><option value="new">New</option><option value="old">Old</option></select></div>
      <div><label>Dealer (abhi: {row.dealer_name || '—'})</label><select value={f.grd_dealer_id} onChange={(e) => setF({ ...f, grd_dealer_id: e.target.value })}><option value="">Change nahi karna</option>{dealers.map((d) => <option key={d.id} value={d.grd_dealer_id}>{d.dealer_name}</option>)}</select></div>
    </div>
    <div className="admin-modal-actions"><button className="admin-btn" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button></div>
  </form></div>;
}
