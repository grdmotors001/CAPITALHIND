import { useEffect, useState } from 'react';
import { apiGet } from '../utils/appUserAuth';

const money = v => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const date = v => (v ? new Date(v).toLocaleDateString('en-IN') : '—');

export const pageLabel = page => (page ? `Page ${String(page).padStart(3, '0')}` : 'Page —');

export default function ReceiptsModal({ base, loan, onClose }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    apiGet(base, `receipts?loan_application_id=${loan.id}`)
      .then(d => live && setRows(d.receipts || []))
      .catch(e => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [base, loan.id]);

  const total = rows.reduce((n, r) => n + Number(r.amount || 0), 0);

  return <div className="tele-modal-backdrop rc-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <div className="tele-modal rc-modal" role="dialog" aria-modal="true">
      <div className="tele-modal-head"><div><h2>Receipts</h2><p>{loan.customer_name} • {loan.loan_account_no} • {loan.register} • {pageLabel(loan.page_no)}</p></div><button type="button" onClick={onClose}>×</button></div>
      {error && <div className="tele-error">⚠ {error}</div>}
      {loading ? <p>Loading…</p> : !error && <>
        <p className="rc-total">{rows.length} receipts · Total <strong>{money(total)}</strong>{rows[0] && ` · Last ${date(rows[0].receipt_date)}`}</p>
        <div className="rc-table"><table><thead><tr><th>Date</th><th>Receipt No.</th><th>Amount</th><th>Mode</th><th>Collected by</th><th>Remarks</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.id}><td>{date(r.receipt_date)}</td><td>{r.receipt_no}</td><td><strong>{money(r.amount)}</strong></td><td>{r.payment_mode?.toUpperCase()}</td><td>{r.collected_by || '—'}</td><td>{r.remarks || '—'}</td></tr>)}
            {!rows.length && <tr><td colSpan="6">There is no receipt on this loan.</td></tr>}</tbody></table></div>
      </>}
    </div>
  </div>;
}
