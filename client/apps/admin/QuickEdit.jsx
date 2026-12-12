import { useEffect, useState } from 'react';
import { getAdminToken, listDealers, listVehicleModelsAdmin } from './api';

// Admin quick edit: applicant, vehicle & loan, co-borrower and guarantor(s).
// Saved through /api/admin/applicants (only filled / changed fields are applied).
const blankG = () => ({ full_name: '', relation_with_customer: '', phone: '', address: '', pan: '', aadhaar_masked: '' });
const authHeaders = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${getAdminToken()}` });
const v = (x) => (x === null || x === undefined ? '' : x);

export default function QuickEdit({ row, onClose, onSaved }) {
  const [dealers, setDealers] = useState([]);
  const [models, setModels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState({
    full_name: row.customer_name || '', phone: row.customer_phone || '',
    loan_amount_requested: v(row.loan_amount_requested), tenure_months: v(row.tenure_months),
    vehicle_condition: row.vehicle_condition || '', vehicle_price: v(row.vehicle_price), down_payment: v(row.down_payment),
    vehicle_no: '', chassis_no: '', grd_dealer_id: '',
  });
  const [model, setModel] = useState({ id: row.vehicle_model_id ? String(row.vehicle_model_id) : '', name: row.vehicle_model || '' });
  const [cb, setCb] = useState({ full_name: '', relation_with_customer: '', phone: '', address: '', pan: '', aadhaar_masked: '', occupation: '', monthly_income: '' });
  const [gs, setGs] = useState([]);

  useEffect(() => {
    listDealers().then((d) => setDealers(d.dealers || [])).catch((e) => setError(e.message));
    listVehicleModelsAdmin().then((d) => setModels(d.items || [])).catch(() => {});
    // Load co-borrower + guarantors (and a few extra loan fields) for this application.
    fetch(`/api/admin/applicants?id=${row.id}`, { headers: authHeaders() })
      .then((r) => r.json().catch(() => ({})))
      .then((d) => {
        const a = (d.applicants || [])[0];
        if (!a) return;
        setLoaded(true);
        setF((p) => ({ ...p, vehicle_no: v(a.vehicle_no), chassis_no: v(a.chassis_no), vehicle_condition: a.vehicle_condition || p.vehicle_condition }));
        if (a.co_borrower) setCb((p) => Object.fromEntries(Object.keys(p).map((k) => [k, v(a.co_borrower[k])])));
        setGs((a.guarantors || []).map((g) => ({ id: g.id, ...Object.fromEntries(Object.keys(blankG()).map((k) => [k, v(g[k])])) })));
      })
      .catch(() => setError('Co-borrower / guarantor details load nahi hui.'))
      .finally(() => setLoading(false));
  }, [row.id]);

  const set = (k, val) => setF((p) => ({ ...p, [k]: val }));
  const input = (k, label, type = 'text') => <div><label>{label}</label><input type={type} value={f[k]} onChange={(e) => set(k, e.target.value)} /></div>;
  const cbInput = (k, label, type = 'text') => <div><label>{label}</label><input type={type} value={cb[k]} onChange={(e) => setCb({ ...cb, [k]: e.target.value })} /></div>;
  const gInput = (i, k, label) => <div><label>{label}</label><input value={gs[i][k]} onChange={(e) => setGs(gs.map((g, j) => (j === i ? { ...g, [k]: e.target.value } : g)))} /></div>;
  const head = (t) => <h3 style={{ gridColumn: '1 / -1', margin: '14px 0 2px', fontSize: 14 }}>{t}</h3>;

  function pickModel(id) {
    const m = models.find((x) => String(x.id) === String(id));
    setModel({ id, name: m ? m.model_name : '' });
  }

  async function save(e) {
    e.preventDefault(); setSaving(true); setError('');
    const { full_name, phone, grd_dealer_id, ...loan } = f;
    if (!loaded) { delete loan.vehicle_no; delete loan.chassis_no; }
    try {
      const r = await fetch('/api/admin/applicants', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({
          id: row.id, customer: { full_name, phone }, loan, grd_dealer_id,
          vehicle_model: model.id || model.name ? model : undefined,
          co_borrower: loaded ? cb : undefined, guarantors: loaded ? gs : undefined,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'Save nahi hua.');
      onSaved();
    } catch (err) { setError(err.message); setSaving(false); }
  }

  const sameModelInList = models.some((m) => String(m.id) === String(model.id));

  return <div className="admin-modal-backdrop"><form className="admin-modal large" onSubmit={save} style={{ maxHeight: '92vh', overflowY: 'auto' }}>
    <div className="admin-modal-head"><h2>Edit {row.application_no}</h2><button type="button" className="admin-btn secondary" onClick={onClose}>✕</button></div>
    {error && <div className="admin-alert error">⚠ {error}</div>}
    {loading && <div className="admin-alert">Details load ho rahi hain…</div>}
    <div className="form-grid">
      {head('Applicant')}
      {input('full_name', 'Customer Name')}{input('phone', 'Mobile')}
      <div><label>Dealer (abhi: {row.dealer_name || '—'})</label><select value={f.grd_dealer_id} onChange={(e) => set('grd_dealer_id', e.target.value)}><option value="">Change nahi karna</option>{dealers.map((d) => <option key={d.id} value={d.grd_dealer_id}>{d.dealer_name}</option>)}</select></div>

      {head('Vehicle & Loan')}
      <div><label>Old / New</label><select value={f.vehicle_condition} onChange={(e) => set('vehicle_condition', e.target.value)}><option value="">—</option><option value="new">New</option><option value="old">Old</option></select></div>
      <div><label>Vehicle Model</label><select value={model.id} onChange={(e) => pickModel(e.target.value)}>
        <option value="">{model.name ? `${model.name} (current)` : '—'}</option>
        {!sameModelInList && model.id && model.name && <option value={model.id}>{model.name} (current)</option>}
        {models.map((m) => <option key={m.id} value={m.id}>{m.model_name}</option>)}
      </select></div>
      {input('vehicle_price', 'Vehicle Price', 'number')}{input('down_payment', 'Down Payment', 'number')}
      {input('loan_amount_requested', 'Loan Amount', 'number')}{input('tenure_months', 'Tenure (months)', 'number')}
      {input('vehicle_no', 'Vehicle No.')}{input('chassis_no', 'Chassis No.')}

      {head('Co-borrower')}
      {cbInput('full_name', 'Name')}{cbInput('relation_with_customer', 'Relation')}
      {cbInput('phone', 'Mobile')}{cbInput('address', 'Address')}
      {cbInput('pan', 'PAN')}{cbInput('aadhaar_masked', 'Aadhaar')}
      {cbInput('occupation', 'Occupation')}{cbInput('monthly_income', 'Monthly Income', 'number')}

      {gs.map((g, i) => <div key={g.id ?? `new-${i}`} style={{ display: 'contents' }}>
        {head(`Guarantor ${i + 1}${g.id ? '' : ' (new)'}`)}
        {gInput(i, 'full_name', 'Name')}{gInput(i, 'relation_with_customer', 'Relation')}
        {gInput(i, 'phone', 'Mobile')}{gInput(i, 'address', 'Address')}
        {gInput(i, 'pan', 'PAN')}{gInput(i, 'aadhaar_masked', 'Aadhaar')}
      </div>)}
      {!loading && gs.length === 0 && <div className="muted" style={{ gridColumn: '1 / -1' }}>Koi guarantor nahi hai.</div>}
      <div style={{ gridColumn: '1 / -1' }}><button type="button" className="admin-btn small secondary" onClick={() => setGs([...gs, blankG()])}>＋ Guarantor add karein</button></div>
    </div>
    <div className="admin-modal-actions"><button className="admin-btn" disabled={saving || loading}>{saving ? 'Saving…' : 'Save'}</button></div>
  </form></div>;
}
