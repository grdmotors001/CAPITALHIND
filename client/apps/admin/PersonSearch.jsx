import { useEffect, useState } from 'react';
import { searchPerson } from './api';

const ROLE = { B: 'Borrower', C: 'Co-borrower', G: 'Guarantor' };
const FIELDS = [['full_name', 'Name'], ['phone', 'Mobile'], ['pan', 'PAN'], ['aadhaar_masked', 'Aadhaar'], ['email', 'Email'], ['dob', 'DOB'], ['gender', 'Gender'], ['address', 'Address'], ['city', 'City'], ['state', 'State'], ['pincode', 'Pincode']];

// As you type, a dropdown shows the person and all their cases.
export default function PersonSearch({ onCase, onUse, showDetail = false }) {
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState(null); // person whose "Applicant details" popup is open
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
        <div className="admin-modal-backdrop" style={{ position: 'fixed', zIndex: 60 }} onMouseDown={(e) => e.target === e.currentTarget && setDetail(null)}>
          <section className="admin-modal" onKeyDown={(e) => e.key === 'Escape' && setDetail(null)}>
            <div className="admin-modal-head">
              <div><div className="admin-eyebrow">APPLICANT DETAILS</div><h2>{detail.kyc.full_name}</h2></div>
              <button type="button" className="admin-btn secondary" onClick={() => setDetail(null)}>✕ Close</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
              {FIELDS.map(([k, label]) => {
                const v = k === 'aadhaar_masked' ? detail.aadhaar_masked : detail.kyc[k];
                if (!v) return null;
                return <div key={k} style={{ gridColumn: k === 'address' ? '1 / -1' : undefined, border: '1px solid var(--line)', borderRadius: 10, padding: 12 }}>
                  <div style={{ fontSize: 11, color: 'var(--ink-soft)', textTransform: 'uppercase' }}>{label}</div>
                  <strong style={{ display: 'block', marginTop: 5, wordBreak: 'break-word' }}>{v}</strong>
                </div>;
              })}
            </div>
            <div style={{ marginTop: 14 }}>
              <div className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Linked loans ({detail.cases.length})</div>
              {detail.cases.length === 0 && <div className="muted" style={{ marginTop: 4 }}>No loan linked.</div>}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {detail.cases.map((c, j) => (
                  <button key={j} type="button" className="admin-btn small secondary" disabled={!onCase}
                    onClick={() => { onCase(c.loan_account_no || c.application_no); setDetail(null); setQ(''); }}>
                    {c.loan_account_no || c.application_no} · {ROLE[c.role]} · {c.status || '—'}
                  </button>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
