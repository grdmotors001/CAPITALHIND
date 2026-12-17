import { useEffect, useState } from 'react';
import { searchPerson } from './api';

const ROLE = { B: 'Borrower', C: 'Co-borrower', G: 'Guarantor' };

// Type karte hi dropdown: person aur uske saare cases.
export default function PersonSearch({ onCase, onUse }) {
  const [q, setQ] = useState('');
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
        placeholder="👤 Person search: naam / mobile / PAN / Aadhaar" />
      {q.trim().length >= 3 && (
        <div className="admin-card" style={{ position: 'absolute', zIndex: 30, left: 0, right: 0, maxHeight: 380, overflowY: 'auto' }}>
          {error && <div>⚠ {error}</div>}
          {!error && persons === null && <div className="muted">Dhoondh rahe hain…</div>}
          {persons?.length === 0 && <div className="muted">Koi record nahi mila.</div>}
          {persons?.map((p, i) => (
            <div key={i} style={{ padding: '8px 0', borderBottom: '1px solid rgba(128,128,128,.3)' }}>
              <div><strong>{p.kyc.full_name}</strong> · {p.kyc.phone} {p.kyc.pan && `· ${p.kyc.pan}`} {p.aadhaar_masked && `· ${p.aadhaar_masked}`}</div>
              <div className="muted">{p.kyc.address}</div>
              {p.cases.map((c, j) => (
                <div key={j}>
                  <button type="button" className="admin-btn small secondary" style={{ marginTop: 4 }} disabled={!onCase}
                    onClick={() => { onCase(c.loan_account_no || c.application_no); setQ(''); }}>
                    {c.loan_account_no || c.application_no} · {ROLE[c.role]} · {c.status || '—'}
                  </button>
                </div>
              ))}
              {onUse && <button type="button" className="admin-btn small" style={{ marginTop: 6 }} onClick={() => use(p)}>Ye data bharein</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
