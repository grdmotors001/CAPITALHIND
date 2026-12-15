import { useEffect, useState } from 'react';
import { apiGet } from '../../utils/appUserAuth';
import CustomerShell from './CustomerShell';

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const fmtDate = (v) => { if (!v) return '—'; const d = new Date(String(v).length === 10 ? `${v}T00:00:00` : v); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
const label = (v) => String(v || '—').replaceAll('_', ' ');

export default function CustomerLoanStatement() {
  const [loans, setLoans] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState('');
  useEffect(() => { apiGet('/api/customer', 'my-loans').then((d) => setLoans(d.loans || [])).catch((e) => setError(e.message || 'Loan load nahi hua.')).finally(() => setLoading(false)); }, []);
  return (
    <CustomerShell eyebrow="LOAN STATEMENT" title="Loan statement" subtitle="Aapke loan ki details aur ab tak ki saari payments (receipts).">
      {error && <div className="customer-error">⚠ {error}</div>}
      {loading && <div className="customer-empty">Loading…</div>}
      {!loading && !loans.length && !error && <div className="customer-empty">No loan found for this registered mobile number.</div>}
      {loans.map((l) => {
        const receipts = [...(l.loan_receipts || [])].sort((a, b) => String(b.receipt_date).localeCompare(String(a.receipt_date)));
        const paid = receipts.reduce((n, r) => n + Number(r.amount || 0), 0);
        return (
          <section className="customer-card" key={l.id}>
            <div className="customer-card-head">
              <h2>{l.loan_account_no || l.application_no}</h2>
              <p>{l.vehicle_model_master?.model_name || '—'} {l.vehicle_no || l.chassis_no ? `· ${l.vehicle_no || l.chassis_no}` : ''} · {l.dealer_master?.dealer_name || ''}</p>
            </div>
            <div className="customer-kpis" style={{ margin: 0, padding: 20 }}>
              <div><span>Loan amount</span><strong>{money(l.loan_amount_requested)}</strong></div>
              <div><span>Date of finance</span><strong style={{ fontSize: 18 }}>{fmtDate(l.disbursement_date)}</strong></div>
              <div><span>Total paid</span><strong>{money(paid)}</strong></div>
              <div><span>Balance</span><strong>{l.balance_amount != null ? money(l.balance_amount) : '—'}</strong>{Number(l.overdue_amount || 0) > 0 && <small style={{ color: '#b42318' }}>Overdue {money(l.overdue_amount)}</small>}</div>
            </div>
            <div className="customer-table-wrap">
              <table className="customer-table">
                <thead><tr><th>Date</th><th>Receipt no.</th><th>Mode</th><th>Amount</th></tr></thead>
                <tbody>
                  {receipts.map((r) => <tr key={r.id}><td>{fmtDate(r.receipt_date)}</td><td>{r.receipt_no || '—'}</td><td>{label(r.payment_mode)}</td><td>{money(r.amount)}</td></tr>)}
                  {!receipts.length && <tr><td colSpan="4" className="customer-empty">Abhi tak koi payment receipt nahi hai.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </CustomerShell>
  );
}
