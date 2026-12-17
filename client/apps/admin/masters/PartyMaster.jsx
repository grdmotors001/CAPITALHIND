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
          <p>Loan me jude applicant, co-borrower ya guarantor ko naam / mobile / PAN / Aadhaar se dhundein. Case par click karke loan kholein.</p>
        </div>
      </div>
      <PersonSearch onCase={(no) => navigate(`/app/admin/loan-cases?q=${encodeURIComponent(no || '')}`)} />
    </div>
  );
}
