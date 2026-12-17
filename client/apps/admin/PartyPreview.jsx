import { useEffect, useState } from 'react';
import { getLoanProfile } from './api';

const FIELDS = [['full_name','Name'],['father_name','Father Name'],['relation_with_customer','Relation'],['phone','Mobile'],['dob','DOB'],['gender','Gender'],['address','Address'],['landmark','Landmark'],['city','City'],['state','State'],['pincode','Pincode'],['pan','PAN'],['aadhaar_masked','Aadhaar'],['occupation','Occupation'],['monthly_income','Monthly income'],['ownership_status','Ownership'],['electricity_ca_no','Electricity CA No.']];

function Party({ title, person }) {
  return (
    <details style={{ marginTop: 8 }}>
      <summary><strong>{title}</strong> — {person?.full_name || 'Not added'}</summary>
      {person && <div className="form-grid" style={{ marginTop: 8 }}>
        {FIELDS.filter(([k]) => person[k]).map(([k, label]) => <div key={k}><span className="muted">{label}</span><div>{person[k]}</div></div>)}
      </div>}
    </details>
  );
}

export default function PartyPreview({ loanId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setData(null); setError('');
    getLoanProfile(loanId).then((d) => live && setData(d)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [loanId]);
  if (error) return <div className="admin-alert error">⚠ {error}</div>;
  if (!data) return <p className="muted">Loading details…</p>;
  const guarantors = data.guarantors.length ? data.guarantors : [null];
  return (
    <div style={{ marginTop: 16 }}>
      <Party title="Applicant" person={data.applicant} />
      <Party title="Co-borrower" person={data.co_borrower} />
      {guarantors.map((g, i) => <Party key={g?.id || i} title={guarantors.length > 1 ? `Guarantor ${i + 1}` : 'Guarantor'} person={g} />)}
    </div>
  );
}
