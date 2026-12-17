import { useEffect, useState } from 'react';
import { searchPerson, updatePerson, getLoanProfile, uploadLoanProfileDocument } from './api';
import { LoanDocsPanel } from '../../components/LoanProfileModal';

const ROLE = { B: 'Borrower', C: 'Co-borrower', G: 'Guarantor' };
const PARTY_OF = { B: 'applicant', C: 'co_borrower', G: 'guarantor' };
const EDIT_FIELDS = [['full_name', 'Name'], ['father_name', 'Father Name'], ['phone', 'Mobile'], ['pan', 'PAN'], ['email', 'Email'], ['dob', 'DOB', 'date'], ['gender', 'Gender'], ['address', 'Address'], ['city', 'City'], ['state', 'State'], ['pincode', 'Pincode']];
const inputStyle = { width: '100%', boxSizing: 'border-box', padding: '9px 11px', border: '1px solid var(--line)', borderRadius: 8, background: 'var(--surface)', color: 'var(--ink)', font: 'inherit' };
const realDob = (v) => (v && !String(v).startsWith('1900') ? String(v).slice(0, 10) : '');
const FIELDS = [['full_name', 'Name'], ['father_name', 'Father Name'], ['phone', 'Mobile'], ['pan', 'PAN'], ['aadhaar_masked', 'Aadhaar'], ['email', 'Email'], ['dob', 'DOB'], ['gender', 'Gender'], ['address', 'Address'], ['city', 'City'], ['state', 'State'], ['pincode', 'Pincode']];

// As you type, a dropdown shows the person and all their cases.
export default function PersonSearch({ onCase, onUse, showDetail = false }) {
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState(null); // person whose "Applicant details" popup is open
  const [edit, setEdit] = useState(null); // form values while editing
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [openDocs, setOpenDocs] = useState({}); // loan id -> documents opened

  const closeDetail = () => { setDetail(null); setEdit(null); setSaveError(''); setOpenDocs({}); };
  function startEdit() {
    const k = detail.kyc;
    setSaveError('');
    setEdit(Object.fromEntries(EDIT_FIELDS.map(([f]) => [f, f === 'dob' ? realDob(k.dob) : (k[f] || '')])));
  }
  async function saveEdit() {
    setSaving(true); setSaveError('');
    try {
      await updatePerson(detail.records || [], edit);
      const kyc = { ...detail.kyc, ...edit };
      const next = { ...detail, kyc };
      setDetail(next);
      setPersons((list) => (list || []).map((x) => (x === detail ? next : x)));
      setEdit(null);
    } catch (e) { setSaveError(e.message || 'Could not save.'); }
    setSaving(false);
  }
  const [persons, setPersons] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setPersons(null); setError('');
    if (q.trim().length < 3) return undefined;
    let live = true;
    const t = setTimeout(() => {
      searchPerson(q)
        .then((d) => { if (live) setPersons(d.persons); })
        .catch((e) => { if (live) setError(e.message); });
    }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [q]);

  function use(p) {
    const k = Object.fromEntries(Object.entries(p.kyc).filter(([, v]) => v));
    const digits = q.replace(/[\s-]/g, '');
    onUse(/^\d{12}$/.test(digits) ? { ...k, aadhaar: digits } : k);
    setQ('');
  }

  return (
    <div style={{ position: 'relative', margin: '8px 0', maxWidth: 560 }}>
      <input className="admin-search" style={{ width: '100%' }} value={q} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') setQ(''); }}
        placeholder="👤 Person search: name / mobile / PAN / Aadhaar" />
      {q.trim().length >= 3 && (
        <div className="admin-card" style={{ position: 'absolute', zIndex: 30, left: 0, right: 0, maxHeight: 380, overflowY: 'auto' }}>
          {error && <div>⚠ {error}</div>}
          {!error && persons === null && <div className="muted">Searching…</div>}
          {persons?.length === 0 && <div className="muted">No record found.</div>}
          {persons?.map((p, i) => (
            <div key={i} style={{ padding: '12px 4px', borderBottom: '1px solid rgba(128,128,128,.3)' }}>
              <div style={{ fontWeight: 800, fontSize: 15 }}>{p.kyc.full_name}</div>
              <div className="muted" style={{ marginTop: 2 }}>{[p.kyc.phone, p.kyc.pan, p.aadhaar_masked].filter(Boolean).join(' · ') || '—'}</div>
              {p.kyc.address && <div className="muted" style={{ marginTop: 2 }}>{p.kyc.address}</div>}
              {showDetail && <button type="button" className="admin-btn small" style={{ marginTop: 8 }} onClick={() => setDetail(p)}>👤 Applicant details</button>}
              {p.cases.length > 0 && <div style={{ marginTop: 8 }}>
                <div className="muted" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.5px', textTransform: 'uppercase' }}>Loan detail ({p.cases.length})</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                  {p.cases.map((c, j) => (
                    <button key={j} type="button" className="admin-btn small secondary" disabled={!onCase}
                      onClick={() => { onCase(c.loan_account_no || c.application_no); setQ(''); }}>
                      {c.loan_account_no || c.application_no} · {ROLE[c.role]} · {c.status || '—'}
                    </button>
                  ))}
                </div>
              </div>}
              {onUse && <button type="button" className="admin-btn small" style={{ marginTop: 6 }} onClick={() => use(p)}>Ye data bharein</button>}
            </div>
          ))}
        </div>
      )}
      {detail && (
        <div className="admin-modal-backdrop" style={{ position: 'fixed', zIndex: 60 }} onMouseDown={(e) => e.target === e.currentTarget && closeDetail()}>
          <section className="admin-modal large" style={{ maxHeight: '92vh', overflowY: 'auto', overflowX: 'hidden' }} onKeyDown={(e) => e.key === 'Escape' && closeDetail()}>
            <div className="admin-modal-head">
              <div><div className="admin-eyebrow">APPLICANT DETAILS</div><h2>{detail.kyc.full_name}</h2></div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', flexShrink: 0 }}>
                {!edit && <button type="button" className="admin-btn small" onClick={startEdit}>✎ Edit</button>}
                <button type="button" className="admin-btn small secondary" onClick={closeDetail}>✕ Close</button>
              </div>
            </div>

            {saveError && <div className="admin-alert error">⚠ {saveError}</div>}

            {edit ? (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  {EDIT_FIELDS.map(([k, label, type]) => (
                    <label key={k} style={{ gridColumn: k === 'address' ? '1 / -1' : undefined, display: 'block', fontSize: 12, fontWeight: 700 }}>
                      {label}
                      <input type={type || 'text'} value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: k === 'pan' ? e.target.value.toUpperCase() : e.target.value })} style={{ ...inputStyle, marginTop: 5 }} />
                    </label>
                  ))}
                </div>
                <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>Ye badlav is person ke saare linked records (borrower / co-borrower / guarantor) me lagega. Aadhaar yahan se edit nahi hota.</div>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button type="button" className="admin-btn" disabled={saving} onClick={saveEdit}>{saving ? 'Saving…' : '✓ Save'}</button>
                  <button type="button" className="admin-btn secondary" disabled={saving} onClick={() => { setEdit(null); setSaveError(''); }}>Cancel</button>
                </div>
              </>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
                {FIELDS.map(([k, label]) => {
                  const v = k === 'aadhaar_masked' ? detail.aadhaar_masked : k === 'dob' ? realDob(detail.kyc.dob) : detail.kyc[k];
                  if (!v) return null;
                  return <div key={k} style={{ gridColumn: k === 'address' ? '1 / -1' : undefined, border: '1px solid var(--line)', borderRadius: 10, padding: 12 }}>
                    <div style={{ fontSize: 11, color: 'var(--ink-soft)', textTransform: 'uppercase' }}>{label}</div>
                    <strong style={{ display: 'block', marginTop: 5, wordBreak: 'break-word' }}>{v}</strong>
                  </div>;
                })}
              </div>
            )}

            <div style={{ marginTop: 14 }}>
              <div className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Linked loans ({detail.cases.length})</div>
              {detail.cases.length === 0 && <div className="muted" style={{ marginTop: 4 }}>No loan linked.</div>}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {detail.cases.map((c, j) => (
                  <button key={j} type="button" className="admin-btn small secondary" disabled={!onCase}
                    onClick={() => { onCase(c.loan_account_no || c.application_no); closeDetail(); setQ(''); }}>
                    {c.loan_account_no || c.application_no} · {ROLE[c.role]} · {c.status || '—'}
                  </button>
                ))}
              </div>
            </div>

            <h3 className="kyc-section-title" style={{ marginTop: 18 }}>Related documents</h3>
            {detail.cases.length === 0 && <div className="muted">No documents — no loan is linked.</div>}
            {detail.cases.filter((c) => c.loan_id).map((c) => (
              <details key={`${c.loan_id}${c.role}`} style={{ marginTop: 8, border: '1px solid var(--line)', borderRadius: 10, padding: '8px 12px' }}
                onToggle={(e) => { if (e.currentTarget.open) setOpenDocs((o) => ({ ...o, [`${c.loan_id}${c.role}`]: true })); }}>
                <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{c.loan_account_no || c.application_no} · {ROLE[c.role]} · documents</summary>
                {openDocs[`${c.loan_id}${c.role}`] && (
                  <div style={{ marginTop: 10 }}>
                    <LoanDocsPanel loanId={c.loan_id} loadProfile={getLoanProfile} uploadDoc={uploadLoanProfileDocument} parties={[PARTY_OF[c.role]]} />
                  </div>
                )}
              </details>
            ))}
          </section>
        </div>
      )}
    </div>
  );
}
