import { useEffect, useState } from 'react';
import { getAdminToken, getLoanProfile, listDealers, listVehicleModelsAdmin } from './api';

// Admin quick edit: applicant, vehicle & loan, co-borrower and guarantor(s) — sab fields editable.
// Saved through /api/admin/applicants (only filled / changed fields are applied).

// [key, label, type, wide]
const APPLICANT_FIELDS = [
  ['full_name', 'Customer Name'], ['father_name', 'Father Name'], ['phone', 'Mobile'], ['email', 'Email', 'email'], ['dob', 'Date of Birth', 'date'],
  ['gender', 'Gender'], ['occupation', 'Occupation'], ['monthly_income', 'Monthly Income (₹)', 'number'], ['ownership_status', 'House (Owned / Rented)'],
  ['address', 'Address', 'text', true], ['landmark', 'Landmark'], ['city', 'City'], ['state', 'State'], ['pincode', 'Pincode'],
  ['pan', 'PAN'], ['aadhaar_masked', 'Aadhaar'], ['electricity_ca_no', 'Electricity CA No.'],
];
const CO_FIELDS = [
  ['full_name', 'Name'], ['father_name', 'Father Name'], ['relation_with_customer', 'Relation'], ['phone', 'Mobile'], ['dob', 'Date of Birth', 'date'],
  ['gender', 'Gender'], ['occupation', 'Occupation'], ['monthly_income', 'Monthly Income (₹)', 'number'],
  ['address', 'Address', 'text', true], ['city', 'City'], ['state', 'State'], ['pincode', 'Pincode'],
  ['pan', 'PAN'], ['aadhaar_masked', 'Aadhaar'],
];
const G_FIELDS = [
  ['full_name', 'Name'], ['father_name', 'Father Name'], ['relation_with_customer', 'Relation'], ['phone', 'Mobile'], ['ownership_status', 'House (Owned / Rented)'],
  ['address', 'Address', 'text', true], ['landmark', 'Landmark'], ['electricity_ca_no', 'Electricity CA No.'],
  ['pan', 'PAN'], ['aadhaar_masked', 'Aadhaar'],
];
const keysOf = (fields) => fields.map((x) => x[0]);
const blank = (fields) => Object.fromEntries(keysOf(fields).map((k) => [k, '']));
const blankG = () => blank(G_FIELDS);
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
.qe-acc{border:1px solid var(--line,#e2d9f2);border-radius:12px;margin-top:12px;overflow:hidden;background:var(--surface,#fff)}
.qe-acc-bar{display:flex;align-items:center;gap:8px;padding-right:12px;background:var(--bg,#f6f1fb)}
.qe-acc-head{flex:1;display:flex;align-items:center;gap:12px;padding:14px 16px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;min-width:0}
.qe-acc-head b{font-size:13px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;color:var(--maroon-heading,#1f6b3a);white-space:nowrap}
.qe-acc-head small{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink-soft,#6b6478);font-size:12px}
.qe-chev{display:inline-block;transition:transform .18s;font-size:12px}
.qe-acc.open .qe-chev{transform:rotate(90deg)}
.qe-acc-body{padding:16px;border-top:1px solid var(--line,#e2d9f2)}
.qe-tools{display:flex;justify-content:flex-end;gap:14px;margin-top:6px}
.qe-tools button{border:0;background:transparent;color:var(--maroon,#1f6b3a);font-weight:700;font-size:12px;cursor:pointer}
.qe-rm{border:0;background:transparent;color:#a71919;font-weight:700;font-size:12px;cursor:pointer}
@media(max-width:640px){.qe-grid{grid-template-columns:1fr}.qe-top,.qe-body,.qe-foot{padding-left:16px;padding-right:16px}}
`;
const v = (x) => (x === null || x === undefined ? '' : x);
const fromSrc = (fields, src) => Object.fromEntries(fields.map(([k, , t]) => [k, t === 'date' ? String(v(src?.[k])).slice(0, 10) : v(src?.[k])]));

export default function QuickEdit({ row, onClose, onSaved }) {
  const [dealers, setDealers] = useState([]);
  const [models, setModels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [app, setApp] = useState({ ...blank(APPLICANT_FIELDS), full_name: row.customer_name || '', phone: row.customer_phone || '' });
  const [f, setF] = useState({
    loan_amount_requested: v(row.loan_amount_requested), tenure_months: v(row.tenure_months),
    vehicle_condition: row.vehicle_condition || '', vehicle_price: v(row.vehicle_price), down_payment: v(row.down_payment),
    vehicle_no: '', chassis_no: '', grd_dealer_id: '',
  });
  const [model, setModel] = useState({ id: row.vehicle_model_id ? String(row.vehicle_model_id) : '', name: row.vehicle_model || '' });
  const [cb, setCb] = useState(blank(CO_FIELDS));
  const [gs, setGs] = useState([]);
  const [open, setOpen] = useState({});
  const toggle = (k) => setOpen((p) => ({ ...p, [k]: !p[k] }));

  useEffect(() => {
    listDealers().then((d) => setDealers(d.dealers || [])).catch((e) => setError(e.message));
    listVehicleModelsAdmin().then((d) => setModels(d.items || [])).catch(() => {});
    getLoanProfile(row.id)
      .then((d) => {
        setLoaded(true);
        setApp(fromSrc(APPLICANT_FIELDS, d.applicant));
        if (d.co_borrower) setCb(fromSrc(CO_FIELDS, d.co_borrower));
        setGs((d.guarantors || []).map((g) => ({ id: g.id, ...fromSrc(G_FIELDS, g) })));
        setF((p) => ({
          ...p, vehicle_no: v(d.loan?.vehicle_no), chassis_no: v(d.loan?.chassis_no),
          vehicle_price: v(d.loan?.vehicle_price ?? p.vehicle_price), down_payment: v(d.loan?.down_payment ?? p.down_payment),
        }));
      })
      .catch(() => setError('Could not load applicant / co-borrower / guarantor details. Refresh the page and try again.'))
      .finally(() => setLoading(false));
  }, [row.id]);

  const set = (k, val) => setF((p) => ({ ...p, [k]: val }));
  const field = (label, control, wide) => <div className={`qe-field${wide ? ' wide' : ''}`}><label>{label}</label>{control}</div>;
  const input = (k, label, type = 'text') => field(label, <input type={type} value={f[k]} onChange={(e) => set(k, e.target.value)} />);
  const section = (k, title, summary, body, extra) => (
    <div className={`qe-acc${open[k] ? ' open' : ''}`} key={k}>
      <div className="qe-acc-bar">
        <button type="button" className="qe-acc-head" aria-expanded={!!open[k]} onClick={() => toggle(k)}>
          <span className="qe-chev">▶</span><b>{title}</b><small>{summary}</small>
        </button>
        {extra}
      </div>
      {open[k] && <div className="qe-acc-body"><div className="qe-grid">{body}</div></div>}
    </div>
  );
  const render = (fields, obj, onChange) => fields.map(([k, label, type = 'text', wide]) => (
    <div key={k} style={{ display: 'contents' }}>{field(label, <input type={type} value={obj[k]} onChange={(e) => onChange(k, e.target.value)} />, wide)}</div>
  ));

  function pickModel(id) {
    const m = models.find((x) => String(x.id) === String(id));
    setModel({ id, name: m ? m.model_name : '' });
  }

  async function save(e) {
    e.preventDefault(); setSaving(true); setError('');
    const { grd_dealer_id, ...loan } = f;
    if (!loaded) { delete loan.vehicle_no; delete loan.chassis_no; }
    try {
      const r = await fetch('/api/admin/applicants', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({
          id: row.id,
          customer: loaded ? app : { full_name: app.full_name, phone: app.phone },
          loan, grd_dealer_id,
          vehicle_model: model.id || model.name ? model : undefined,
          co_borrower: loaded ? cb : undefined, guarantors: loaded ? gs : undefined,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'Could not save.');
      onSaved();
    } catch (err) { setError(err.message); setSaving(false); }
  }

  const sameModelInList = models.some((m) => String(m.id) === String(model.id));

  return <div className="admin-modal-backdrop"><style>{QE_CSS}</style><form className="admin-modal large qe" onSubmit={save}>
    <div className="qe-top"><h2>Edit {row.application_no}</h2><button type="button" className="admin-btn secondary" onClick={onClose}>✕</button></div>
    <div className="qe-body">
      {error && <div className="admin-alert error">⚠ {error}</div>}
      {loading && <div className="admin-alert">Loading details…</div>}
      <div className="qe-tools">
        <button type="button" onClick={() => setOpen(Object.fromEntries(['applicant', 'vehicle', 'co', ...gs.map((_, i) => `g${i}`)].map((k) => [k, true])))}>Sab kholo</button>
        <button type="button" onClick={() => setOpen({})}>Close all</button>
      </div>
      {section('applicant', 'Applicant', [app.full_name, app.phone].filter(Boolean).join(' · ') || '—', <>
        {render(APPLICANT_FIELDS, app, (k, val) => setApp((p) => ({ ...p, [k]: val })))}
        {field(`Dealer (current: ${row.dealer_name || '—'})`, <select value={f.grd_dealer_id} onChange={(e) => set('grd_dealer_id', e.target.value)}><option value="">Do not change</option>{dealers.map((d) => <option key={d.id} value={d.grd_dealer_id}>{d.dealer_name}</option>)}</select>, true)}
      </>)}
      {section('vehicle', 'Vehicle & Loan', [model.name, f.loan_amount_requested ? `₹${Number(f.loan_amount_requested).toLocaleString('en-IN')}` : '', f.tenure_months ? `${f.tenure_months} months` : ''].filter(Boolean).join(' · ') || '—', <>
        {field('Old / New', <select value={f.vehicle_condition} onChange={(e) => set('vehicle_condition', e.target.value)}><option value="">Select…</option><option value="new">New</option><option value="old">Old</option></select>)}
        {field('Vehicle Model', <select value={model.id} onChange={(e) => pickModel(e.target.value)}>
          <option value="">{model.name ? `${model.name} (current)` : 'Select…'}</option>
          {!sameModelInList && model.id && model.name && <option value={model.id}>{model.name} (current)</option>}
          {models.map((m) => <option key={m.id} value={m.id}>{m.model_name}</option>)}
        </select>)}
        {input('vehicle_price', 'Vehicle Price (₹)', 'number')}{input('down_payment', 'Down Payment (₹)', 'number')}
        {input('loan_amount_requested', 'Loan Amount (₹)', 'number')}{input('tenure_months', 'Tenure (months)', 'number')}
        {input('vehicle_no', 'Vehicle No.')}{input('chassis_no', 'Chassis No.')}
      </>)}
      {section('co', 'Co-borrower', cb.full_name || 'Could not add', render(CO_FIELDS, cb, (k, val) => setCb((p) => ({ ...p, [k]: val }))))}
      {gs.map((g, i) => section(`g${i}`, `Guarantor ${i + 1}${g.id ? '' : ' (new)'}`, [g.full_name, g.phone].filter(Boolean).join(' · ') || 'New', render(G_FIELDS, g, (k, val) => setGs(gs.map((x, j) => (j === i ? { ...x, [k]: val } : x)))),
        !g.id && <button type="button" className="qe-rm" onClick={() => setGs(gs.filter((_, j) => j !== i))}>Remove</button>))}
      {!loading && gs.length === 0 && <div className="muted" style={{ marginTop: 12 }}>There is no guarantor.</div>}
      <div style={{ marginTop: 12 }}><button type="button" className="admin-btn small secondary" onClick={() => { setGs([...gs, blankG()]); setOpen((p) => ({ ...p, [`g${gs.length}`]: true })); }}>＋ Add Guarantor</button></div>
    </div>
    <div className="qe-foot">
      <button type="button" className="admin-btn secondary" onClick={onClose}>Cancel</button>
      <button className="admin-btn" disabled={saving || loading}>{saving ? 'Saving…' : 'Save'}</button>
    </div>
  </form></div>;
}
