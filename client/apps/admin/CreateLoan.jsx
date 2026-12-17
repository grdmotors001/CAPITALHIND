import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { listApprovedLoans, createLoan, listRegisters, listHPOptions, getLoanProfile, uploadLoanProfileDocument } from './api';
import PartyPreview from './PartyPreview';
import { LoanDocsPanel } from '../../components/LoanProfileModal';
import LoanCalcFields, { calcDefaults } from './LoanCalcFields';
import { CASE_STATUS } from './caseStatus';
import { remainingPages } from './masters/ManageRegisters';
import { stateFromPincode } from './pincodeState';

const today = () => new Date().toISOString().slice(0, 10);

function money(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? `₹${n.toLocaleString('en-IN')}` : '—';
}

const emptyEntry = {
  ...calcDefaults,
  cibil_report: '',
  loan_account_no: '',
  register_id: '',
  register_page_no: '',
  security_type: '',
  loan_product: '',
  case_type: '',
  priority: 'normal',
  branch: '',
  hypothecation: '',
  vehicle_no: '',
  chassis_no: '',
  engine_no: '',
  file_no: '',
  file_record_no: '',
  cheques_qty: 0,
  case_status: 'active',
  disbursement_date: today(),
  interest_rate: '',
  first_emi_date: '',
  remarks: '',
};

export default function CreateLoan() {
  // The id comes in the URL from "Open / Start EMI" in the Loan Application list.
  const [params] = useSearchParams();
  const requestedId = params.get('application') || '';
  const [applications, setApplications] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [entry, setEntry] = useState(emptyEntry);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [registers, setRegisters] = useState([]);
  const [financers, setFinancers] = useState([]);
  const [changeLedger, setChangeLedger] = useState(false); // so it can be changed again even after register+page are selected
  const [createdId, setCreatedId] = useState(null); // so that documents can be uploaded even after the loan is opened

  const loadRegisters = () => listRegisters().then((d) => setRegisters(d.registers)).catch((e) => setError(e.message));
  useEffect(() => {
    loadRegisters();
    // HP / Financer: active HP records created in Masters -> Hypothecation (earlier it wrongly came from the GRD loan-type list, so the dropdown stayed empty).
    listHPOptions().then((d) => setFinancers((d.items || []).filter((h) => h.is_active !== false))).catch((e) => setError(e.message));
  }, []);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const data = await listApprovedLoans(requestedId);
      setApplications(data.applications || []);
      setSelectedId((current) =>
        current && (data.applications || []).some((a) => String(a.id) === String(current)) ? current : ''
      );
    } catch (err) {
      setError(err.message || 'Could not load approved loan applications.');
    } finally {
      setLoading(false);
    }
  }

  function fillForm(app) {
    setSelectedId(String(app.id));
    setEntry({
      ...emptyEntry,
      disbursement_date: today(),
      asset_cost: app.vehicle_price ?? '',
      loan_amount: app.loan_amount_requested ?? '',
      duration: app.tenure_months ?? '',
      interest_rate: app.interest_rate ?? '',
      // Branch (State): from the pincode of the customer address; if no pincode, customer state, then dealer state.
      branch: stateFromPincode(app.customer?.pincode) || stateFromPincode(app.customer?.address) || app.customer?.state || app.dealer_state || '',
      case_type: app.vehicle_condition || '',
      hypothecation: app.hypothecation || '',
      vehicle_no: app.vehicle_no || '',
      chassis_no: app.chassis_no || '',
      engine_no: app.engine_no || '',
    });
  }

  useEffect(() => { load(); }, []);

  // Open the form directly for the case we came from (only once).
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !requestedId || loading) return;
    const app = applications.find((a) => String(a.id) === requestedId);
    if (app) { opened.current = true; fillForm(app); }
  }, [applications, loading, requestedId]);

  const selected = applications.find((a) => String(a.id) === String(selectedId)) || null;

  function selectApplication(id) {
    const app = applications.find((a) => String(a.id) === String(id));
    setMessage('');
    setError('');
    if (app) fillForm(app);
    else { setSelectedId(''); setEntry(emptyEntry); }
  }

  async function handleCreate(e) {
    e.preventDefault();
    if (!selected) {
      setError('Please select an approved loan application.');
      return;
    }
    if (!entry.first_emi_date) {
      setError('Please select the First EMI Date.');
      return;
    }

    setSaving(true);
    setError('');
    setMessage('');
    try {
      const data = await createLoan({
        loan_application_id: selected.id,
        ...entry,
      });
      setMessage(
        `${data.message || 'Loan activated and EMI schedule started.'} EMI: ${money(data.emi_amount)} × ${data.emi_count || selected.tenure_months}.`
      );
      setCreatedId(selected.id);
      setSelectedId('');
      setEntry(emptyEntry);
      await Promise.all([load(), loadRegisters()]);
    } catch (err) {
      setError(err.message || 'Could not activate loan.');
    } finally {
      setSaving(false);
    }
  }

  const register = registers.find((r) => String(r.id) === String(entry.register_id));
  // Same ledger no as the backend: ER/023 + page 30 => ER/023-030
  const ledgerNo = register && entry.register_page_no
    ? (register.code.includes('/') ? `${register.code}-${String(entry.register_page_no).padStart(3, '0')}` : `${register.code}/${entry.register_page_no}`)
    : '';
  const field = (key) => ({ value: entry[key], onChange: (e) => setEntry({ ...entry, [key]: e.target.value }) });
  const choose = (label, key, options) => (
    <div><label>{label} *</label><select required {...field(key)}>
      <option value="">Select…</option>
      {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select></div>
  );

  return (
    <div className="admin-page">
      <div className="admin-page-head">
        <div>
          <div className="admin-eyebrow">LOAN CREATION</div>
          <h1>Create Loan</h1>
          <p>Select an Approved Loan Application. Its common details will be used automatically; here you only need to fill in the remaining loan-file, disbursement and EMI details.</p>
        </div>
        <div className="admin-count">{applications.length} approved</div>
      </div>

      {message && <div className="admin-alert success">✓ {message}</div>}
      {error && <div className="admin-alert error">⚠ {error}</div>}

      <section className="admin-card staff-list-card">
        <div className="admin-card-title">
          <div>
            <h2>Approved Loan</h2>
            <span>Select an approved application from the Loan Application dropdown.</span>
          </div>
          <button type="button" className="admin-btn secondary" onClick={load} disabled={loading}>↻ Refresh</button>
        </div>

        <form className="staff-form" onSubmit={handleCreate}>
          <div className="form-grid">
            <div className="form-field-full">
              <label>Loan Application *</label>
              <select required value={selectedId} onChange={(e) => selectApplication(e.target.value)} disabled={loading}>
                <option value="">{loading ? 'Loading approved applications…' : 'Select Approved Loan Application'}</option>
                {applications.map((app) => (
                  <option key={app.id} value={app.id}>
                    {app.application_no} — {app.customer?.full_name || 'Customer'} — {app.dealer_name || 'Dealer'} — {money(app.loan_amount_requested)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selected && (
            <>
              <div className="admin-alert" style={{ marginTop: 16 }}>
                <strong>{selected.application_no}</strong> selected. Common application details such as customer/dealer/model/loan amount/tenure do not need to be entered again.
              </div>

              <PartyPreview loanId={selected.id} />

              <h2 style={{ marginTop: 22 }}>Loan Details</h2>
              <div className="form-grid">
                <div><label>Loan No. *</label><input required maxLength={40} value={entry.loan_account_no} onChange={e=>setEntry({...entry,loan_account_no:e.target.value.toUpperCase()})} /></div>
                <div><label>Ledger No. *</label>
                  {ledgerNo && !changeLedger ? (
                    <div className="register-page-row ledger-picked">
                      <input readOnly required value={ledgerNo} aria-label="Ledger No." style={{ fontWeight: 700 }} />
                      <button type="button" className="admin-btn secondary" onClick={() => setChangeLedger(true)}>Change</button>
                    </div>
                  ) : (
                    <div className="register-page-row">
                      <select required aria-label="Register" value={entry.register_id} onChange={e=>setEntry({...entry,register_id:e.target.value,register_page_no:''})}>
                        <option value="">{registers.length ? 'Register…' : 'First create a register in Masters → Registers'}</option>
                        {registers.map(r => <option key={r.id} value={r.id} disabled={!remainingPages(r).length}>{r.code} · {remainingPages(r).length} baaki</option>)}
                      </select>
                      <select required aria-label="Page No." disabled={!register} value={entry.register_page_no} onChange={e=>{setEntry({...entry,register_page_no:e.target.value});setChangeLedger(false);}}>
                        <option value="">Page…</option>
                        {register && remainingPages(register).map(p => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </div>
                  )}
                </div>
                <div><label>Dealer Name</label><input readOnly value={selected.dealer_name || ''} /></div>
                <div><label>Branch (State) *</label><input required {...field('branch')} /></div>
                <div><label>HP / Financer *</label><select required {...field('hypothecation')}>
                  <option value="">Select HP…</option>
                  {entry.hypothecation && !financers.some(f => f.hp_name === entry.hypothecation) && <option>{entry.hypothecation}</option>}
                  {financers.map(f => <option key={f.id} value={f.hp_name}>{f.hp_name}</option>)}
                </select></div>
                {choose('Loan Type', 'security_type', [['secure','Secure'],['unsecure','Unsecure']])}
                {choose('Type of Loan', 'loan_product', ['Rickshaw','Loader','3 Wheeler','Personal','Property'].map(v => [v, v]))}
                {choose('Case Type', 'case_type', [['new','New'],['old','Old']])}
                {choose('Priority', 'priority', [['normal','Normal'],['high','High']])}
              </div>

              <h2 style={{ marginTop: 22 }}>Vehicle & File Details</h2>
              <div className="form-grid">
                <div><label>Vehicle No.</label><input value={entry.vehicle_no} onChange={e=>setEntry({...entry,vehicle_no:e.target.value.toUpperCase()})} placeholder="Vehicle number" /></div>
                <div><label>Chassis No.</label><input value={entry.chassis_no} onChange={e=>setEntry({...entry,chassis_no:e.target.value.toUpperCase()})} placeholder="Chassis number" /></div>
                <div><label>Engine No.</label><input value={entry.engine_no} onChange={e=>setEntry({...entry,engine_no:e.target.value.toUpperCase()})} placeholder="Engine number" /></div>
                <div><label>File No.</label><input value={entry.file_no} onChange={e=>setEntry({...entry,file_no:e.target.value})} placeholder="File number" /></div>
                <div><label>File Record No.</label><input value={entry.file_record_no} onChange={e=>setEntry({...entry,file_record_no:e.target.value})} placeholder="File record number" /></div>
                <div><label>Cheques Qty</label><input type="number" min="0" value={entry.cheques_qty} onChange={e=>setEntry({...entry,cheques_qty:e.target.value})} /></div>
              </div>

              <h2 style={{ marginTop: 22 }}>Loan & EMI</h2>
              <LoanCalcFields entry={entry} setEntry={setEntry} />

              <div className="form-grid" style={{ marginTop: 16 }}>
                <div><label>Loan Status</label><select {...field('case_status')}>{CASE_STATUS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
                {choose('CIBIL', 'cibil_report', [['yes', 'Yes'], ['no', 'No']])}
                <div className="form-field-full"><label>Remarks</label><textarea rows="3" {...field('remarks')} placeholder="Remarks" /></div>
              </div>

              <div className="admin-alert" style={{ marginTop: 16 }}>
                <strong>EMI:</strong> The EMI schedule will be created automatically when the loan is activated. The interest rate and First EMI Date entered here will be used for the schedule.
              </div>

              <button type="submit" className="admin-btn" disabled={saving}>
                {saving ? 'Activating & Starting EMI…' : '✓ Create Loan & Start EMI'}
              </button>
            </>
          )}

          {!selected && !loading && applications.length === 0 && (
            <div className="empty-cell" style={{ marginTop: 18 }}>
              No approved loan is ready.
            </div>
          )}
        </form>
      </section>

      {/* Form ke bahar: upload se loan form submit na ho. */}
      {(selected?.id || createdId) && (
        <section className="admin-card staff-list-card">
          <div className="admin-card-title"><div>
            <h2>Loan documents</h2>
            <span>{selected ? selected.application_no : 'Of currently open loans'} · RC, Insurance, HSRP, Disclaimer, Invoice — upload now or later.</span>
          </div></div>
          <LoanDocsPanel key={selected?.id || createdId} loanId={selected?.id || createdId} loadProfile={getLoanProfile} uploadDoc={uploadLoanProfileDocument} parties={['vehicle']} />
        </section>
      )}
    </div>
  );
}
