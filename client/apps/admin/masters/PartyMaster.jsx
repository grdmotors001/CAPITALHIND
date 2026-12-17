import { useNavigate } from 'react-router-dom';
import PersonSearch from '../PersonSearch';

export default function PartyMaster() {
  const navigate = useNavigate();
  return (
    <div className="admin-page" style={{ minHeight: '75vh' }}>
      <div className="admin-page-head">
        <div>
          <div className="admin-eyebrow">MASTERS</div>
          <h1>Party Master</h1>
          <p>Find an applicant, co-borrower or guarantor linked to a loan by name / mobile / PAN / Aadhaar. Open the applicant's details only, or open any linked loan.</p>
        </div>
      </div>
      <PersonSearch showDetail onCase={(no) => navigate(`/app/admin/loan-cases?q=${encodeURIComponent(no || '')}`)} />
    </div>
  );
}
