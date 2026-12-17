import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { getLoanStatement } from './api';

const money = (v) => (v || v === 0 ? `₹${Number(v).toLocaleString('en-IN')}` : '—');
const Row = ({ k, v }) => (v ? <div style={{ display: 'flex', gap: 8, padding: '3px 0' }}><span className="muted" style={{ minWidth: 110 }}>{k}</span><span>{v}</span></div> : null);

function Table({ head, rows }) {
  if (!rows.length) return <div className="muted">Koi entry nahi.</div>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr>{head.map((h) => <th key={h} style={{ textAlign: 'left', padding: 6 }}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={{ padding: 6, borderTop: '1px solid rgba(128,128,128,.25)' }}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Person({ title, p }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <strong>{title}</strong>
      <Row k="Naam" v={p.full_name} />
      <Row k="Relation" v={p.relation_with_customer} />
      <Row k="Mobile" v={p.phone && <a href={`tel:${p.phone}`}>{p.phone}</a>} />
      <Row k="Address" v={[p.address, p.landmark, p.city, p.state, p.pincode].filter(Boolean).join(', ')} />
    </div>
  );
}

export default function LoanView({ id, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('details');
  useEffect(() => { getLoanStatement(id).then(setData).catch((e) => setError(e.message)); }, [id]);
  const l = data?.loan;

  return createPortal(
    <div role="dialog" aria-modal="true" className="fe-modal-backdrop">
      <div className="fe-collection-modal" style={{ maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="admin-card-title">
          <div><h2>{data?.customer.full_name || 'Loan detail'}</h2><span>{l && `${l.loan_account_no || l.application_no} · ${l.vehicle_no || '—'}`}</span></div>
          <button type="button" className="admin-btn secondary" onClick={onClose}>✕</button>
        </div>
        {error && <div className="admin-alert error">⚠ {error}</div>}
        {!data && !error && <div className="muted">Load ho raha hai…</div>}
        {data && <>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            {[['details', 'Details'], ['ledger', 'Ledger'], ['emi', 'EMI']].map(([k, t]) => (
              <button key={k} type="button" className={`admin-btn small ${tab === k ? '' : 'secondary'}`} onClick={() => setTab(k)}>{t}</button>
            ))}
          </div>
          {tab === 'details' && <>
            <Person title="Customer" p={data.customer} />
            {data.co_borrowers.map((p, i) => <Person key={i} title="Co-borrower" p={p} />)}
            {data.guarantors.map((p, i) => <Person key={i} title={`Guarantor ${i + 1}`} p={p} />)}
            <strong>Loan & vehicle</strong>
            <Row k="DO No." v={l.do_no || l.application_no} />
            <Row k="Status" v={l.case_status || l.application_status} />
            <Row k="Repo date" v={l.repo_date} />
            <Row k="Model" v={l.model_name} />
            <Row k="Chassis" v={l.chassis_no} />
            <Row k="Engine" v={l.engine_no} />
            <Row k="Dealer" v={l.dealer_name} />
            <Row k="HP" v={l.hypothecation} />
            <Row k="Ledger No." v={l.ledger_no} />
            <Row k="Loan amount" v={l.loan_amount_requested && money(l.loan_amount_requested)} />
            <Row k="EMI" v={l.emi_amount && money(l.emi_amount)} />
            <Row k="Tenure" v={l.tenure_months && `${l.tenure_months} months`} />
          </>}
          {tab === 'ledger' && <Table head={['Date', 'Detail', 'Debit', 'Credit', 'Balance']}
            rows={data.ledger.map((r) => [r.date, r.details, r.debit ? money(r.debit) : '', r.credit ? money(r.credit) : '', money(r.balance)])} />}
          {tab === 'emi' && <Table head={['No.', 'Due date', 'EMI', 'Paid', 'Baaki']}
            rows={data.emi.map((e) => [e.emi_no, e.due_date, money(e.emi_amount), money(e.paid_amount), money(Number(e.emi_amount || 0) - e.paid_amount)])} />}
        </>}
      </div>
    </div>,
    document.body,
  );
}
