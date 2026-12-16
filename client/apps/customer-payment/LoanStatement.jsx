import { useEffect, useState } from 'react';
import { apiGet } from '../../utils/appUserAuth';
import CustomerShell from './CustomerShell';
import { getCurrentUser } from '../../utils/session';
import { buildReceiptHtml, modeLabel } from './customerReceipt';

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const fmtDate = (v) => { if (!v) return '—'; const d = new Date(String(v).length === 10 ? `${v}T00:00:00` : v); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };

export default function CustomerLoanStatement() {
  const [loans, setLoans] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [preview, setPreview] = useState(null); // { receipt, loan }
  const user = getCurrentUser() || {};
  const printPreview = () => { const f = document.getElementById('receiptFrame'); if (f?.contentWindow) { f.contentWindow.focus(); f.contentWindow.print(); } };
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
                <thead><tr><th>Date</th><th>Receipt no.</th><th>Mode</th><th>Amount</th><th>Receipt</th></tr></thead>
                <tbody>
                  {receipts.map((r) => <tr key={r.id}><td>{fmtDate(r.receipt_date)}</td><td>{r.receipt_no || '—'}</td><td>{modeLabel(r)}</td><td>{money(r.amount)}</td><td><button type="button" onClick={() => setPreview({ receipt: r, loan: l })} style={{ border: '1px solid #4c1d95', background: '#fff', color: '#4c1d95', borderRadius: 8, padding: '6px 12px', fontWeight: 700, cursor: 'pointer' }}>View / Download</button></td></tr>)}
                  {!receipts.length && <tr><td colSpan="5" className="customer-empty">Abhi tak koi payment receipt nahi hai.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      {preview && (
        <div role="dialog" aria-modal="true" onClick={() => setPreview(null)} style={{ position: 'fixed', inset: 0, background: '#000a', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#fff', borderRadius: 14, width: 'min(860px,100%)', height: 'min(92vh,900px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #eee', gap: 10, flexWrap: 'wrap' }}>
              <strong>Receipt {preview.receipt.receipt_no}</strong>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={printPreview} style={{ background: '#4c1d95', color: '#fff', border: 0, borderRadius: 8, padding: '8px 14px', fontWeight: 700, cursor: 'pointer' }}>⬇ Download PDF / Print</button>
                <button type="button" onClick={() => setPreview(null)} style={{ background: '#fff', border: '1px solid #ccc', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }}>Close</button>
              </div>
            </div>
            <iframe id="receiptFrame" title="Receipt preview" style={{ flex: 1, border: 0, width: '100%', background: '#eee' }}
              srcDoc={buildReceiptHtml({ receipt: preview.receipt, loan: preview.loan, customerName: user.full_name || user.name || '' })} />
            <div style={{ padding: '8px 16px', fontSize: 12, color: '#666', borderTop: '1px solid #eee' }}>PDF save karne ke liye print window mein "Save as PDF" chunein.</div>
          </div>
        </div>
      )}
    </CustomerShell>
  );
}
