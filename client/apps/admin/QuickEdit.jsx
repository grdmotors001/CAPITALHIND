import { useEffect, useState } from 'react';
import { getAdminToken, listDealers, listVehicleModelsAdmin } from './api';

// Admin quick edit: applicant, vehicle & loan, co-borrower and guarantor(s).
// Saved through /api/admin/applicants (only filled / changed fields are applied).
const blankG = () => ({ full_name: '', relation_with_customer: '', phone: '', address: '', pan: '', aadhaar_masked: '' });
const authHeaders = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${getAdminToken()}` });

const QE_CSS = `
.qe{width:min(900px,96vw);max-height:92vh;overflow-y:auto;padding:0!important}
.qe-top{position:sticky;top:0;z-index:3;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 24px;background:var(--surface,#fff);border-bottom:1px solid var(--line,#e2d9f2)}
.qe-top h2{margin:0;font-size:20px}
.qe-body{padding:6px 24px 8px}
.qe-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 20px}
.qe-sec{grid-column:1/-1;margin:14px 0 0;padding:0 0 7px;border-bottom:1px solid var(--line,#e2d9f2);font-size:12px;font-weight:800;letter-spacing:.7px;text-transform:uppercase;color:var(--maroon-heading,#1f6b3a);display:flex;justify-content:space-between;align-items:center}
.qe-field label{display:block;margin:0 0 5px;font-size:12px;font-weight:700;color:var(--ink-soft,#6b6478)}
.qe-field input,.qe-field select{display:block;width:100%;box-sizing:border-box;height:42px;padding:0 12px;border:1px solid var(--line,#d9d0ea);border-radius:9px;background:var(--surface,#fff);color:inherit;font:inherit;font-size:14px}
.qe-field input:focus,.qe-field select:focus{outline:none;border-color:var(--maroon,#1f6b3a);box-shadow:0 0 0 3px rgba(31,107,58,.14)}
.qe-field.wide{grid-column:1/-1}
.qe-foot{position:sticky;bottom:0;z-index:3;display:flex;justify-content:flex-end;gap:10px;padding:14px 24px;background:var(--surface,#fff);border-top:1px solid var(--line,#e2d9f2)}
.qe-rm{border:0;background:transparent;color:#a71919;font-weight:700;font-size:12px;cursor:pointer}
@media(max-width:640px){.qe-grid{grid-template-columns:1fr}.qe-top,.qe-body,.qe-foot{padding-left:16px;padding-right:16px}}
`;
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
  const field = (label, control, wide) => <div className={`qe-field${wide ? ' wide' : ''}`}><label>{label}</label>{control}</div>;
  const input = (k, label, type = 'text') => field(label, <input type={type} value={f[k]} onChange={(e) => set(k, e.target.value)} />);
  const cbInput = (k, label, type = 'text') => field(label, <input type={type} value={cb[k]} onChange={(e) => setCb({ ...cb, [k]: e.target.value })} />);
  const gInput = (i, k, label) => field(label, <input value={gs[i][k]} onChange={(e) => setGs(gs.map((g, j) => (j === i ? { ...g, [k]: e.target.value } : g)))} />);
  const head = (t, extra) => <h3 className="qe-sec"><span>{t}</span>{extra}</h3>;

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

  return <div className="admin-modal-backdrop"><style>{QE_CSS}</style><form className="admin-modal large qe" onSubmit={save}>
    <div className="qe-top"><h2>Edit {row.application_no}</h2><button type="button" className="admin-btn secondary" onClick={onClose}>✕</button></div>
    <div className="qe-body">
      {error && <div className="admin-alert error">⚠ {error}</div>}
      {loading && <div className="admin-alert">Details load ho rahi hain…</div>}
      <div className="qe-grid">
        {head('Applicant')}
        {input('full_name', 'Customer Name')}{input('phone', 'Mobile')}
        {field(`Dealer (abhi: ${row.dealer_name || '—'})`, <select value={f.grd_dealer_id} onChange={(e) => set('grd_dealer_id', e.target.value)}><option value="">Change nahi karna</option>{dealers.map((d) => <option key={d.id} value={d.grd_dealer_id}>{d.dealer_name}</option>)}</select>, true)}

        {head('Vehicle & Loan')}
        {field('Old / New', <select value={f.vehicle_condition} onChange={(e) => set('vehicle_condition', e.target.value)}><option value="">Select…</option><option value="new">New</option><option value="old">Old</option></select>)}
        {field('Vehicle Model', <select value={model.id} onChange={(e) => pickModel(e.target.value)}>
          <option value="">{model.name ? `${model.name} (current)` : 'Select…'}</option>
          {!sameModelInList && model.id && model.name && <option value={model.id}>{model.name} (current)</option>}
          {models.map((m) => <option key={m.id} value={m.id}>{m.model_name}</option>)}
        </select>)}
        {input('vehicle_price', 'Vehicle Price (₹)', 'number')}{input('down_payment', 'Down Payment (₹)', 'number')}
        {input('loan_amount_requested', 'Loan Amount (₹)', 'number')}{input('tenure_months', 'Tenure (months)', 'number')}
        {input('vehicle_no', 'Vehicle No.')}{input('chassis_no', 'Chassis No.')}

        {head('Co-borrower')}
        {cbInput('full_name', 'Name')}{cbInput('relation_with_customer', 'Relation')}
        {cbInput('phone', 'Mobile')}{cbInput('address', 'Address')}
        {cbInput('pan', 'PAN')}{cbInput('aadhaar_masked', 'Aadhaar')}
        {cbInput('occupation', 'Occupation')}{cbInput('monthly_income', 'Monthly Income (₹)', 'number')}

        {gs.map((g, i) => <div key={g.id ?? `new-${i}`} style={{ display: 'contents' }}>
          {head(`Guarantor ${i + 1}${g.id ? '' : ' (new)'}`, !g.id && <button type="button" className="qe-rm" onClick={() => setGs(gs.filter((_, j) => j !== i))}>Remove</button>)}
          {gInput(i, 'full_name', 'Name')}{gInput(i, 'relation_with_customer', 'Relation')}
          {gInput(i, 'phone', 'Mobile')}{gInput(i, 'address', 'Address')}
          {gInput(i, 'pan', 'PAN')}{gInput(i, 'aadhaar_masked', 'Aadhaar')}
        </div>)}
        {!loading && gs.length === 0 && <div className="muted" style={{ gridColumn: '1 / -1' }}>Koi guarantor nahi hai.</div>}
        <div style={{ gridColumn: '1 / -1' }}><button type="button" className="admin-btn small secondary" onClick={() => setGs([...gs, blankG()])}>＋ Guarantor add karein</button></div>
      </div>
    </div>
    <div className="qe-foot">
      <button type="button" className="admin-btn secondary" onClick={onClose}>Cancel</button>
      <button className="admin-btn" disabled={saving || loading}>{saving ? 'Saving…' : 'Save'}</button>
    </div>
  </form></div>;
}
