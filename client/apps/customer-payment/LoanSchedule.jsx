import { useEffect, useState } from 'react';
import { apiGet } from '../../utils/appUserAuth';
import CustomerShell from './CustomerShell';

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const fmtDate = (v) => { if (!v) return '—'; const d = new Date(String(v).length === 10 ? `${v}T00:00:00` : v); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
const todayIst = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

function rowState(e, today) {
  const emi = Number(e.emi_amount || 0), paid = Number(e.paid_amount || 0);
  if (emi > 0 && paid >= emi) return { key: 'paid', text: 'Paid', color: '#1e6b2f', bg: '#e6f4ea' };
  if (String(e.due_date) < today) return { key: 'overdue', text: paid > 0 ? 'Partly paid · overdue' : 'Overdue', color: '#b42318', bg: '#fde7e7' };
  if (paid > 0) return { key: 'partial', text: 'Partly paid', color: '#8a6a1d', bg: '#fdf3d8' };
  return { key: 'upcoming', text: 'Upcoming', color: '#4c1d95', bg: '#ece3f9' };
}

export default function CustomerLoanSchedule() {
  const [loans, setLoans] = useState([]), [odRate, setOdRate] = useState(0.05), [sel, setSel] = useState(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  useEffect(() => {
    apiGet('/api/customer', 'loan-schedule').then((d) => { setLoans(d.loans || []); if (d.penal_rate_per_day != null) setOdRate(Number(d.penal_rate_per_day)); setSel((d.loans || [])[0]?.id ?? null); }).catch((e) => setError(e.message || 'Could not load the schedule.')).finally(() => setLoading(false));
  }, []);
  const loan = loans.find((l) => l.id === sel);
  const today = todayIst();
  const daysLate = (due) => Math.max(0, Math.round((Date.parse(today) - Date.parse(String(due).slice(0, 10))) / 864e5));
  const rows = (loan?.emi || []).map((e) => {
    const st = rowState(e, today), pending = Math.max(0, Number(e.emi_amount || 0) - Number(e.paid_amount || 0));
    const late = st.key === 'overdue' ? daysLate(e.due_date) : 0;
    return { ...e, st, pending, late, od: Math.round(pending * (odRate / 100) * late * 100) / 100 };
  });
  const odTotal = rows.reduce((n, r) => n + r.od, 0);
  const paidCount = rows.filter((r) => r.st.key === 'paid').length;
  const overdue = rows.filter((r) => r.st.key === 'overdue').reduce((n, r) => n + r.pending, 0);
  const pendingTotal = rows.reduce((n, r) => n + r.pending, 0);
  const next = rows.find((r) => r.st.key !== 'paid' && String(r.due_date) >= today);

  return (
    <CustomerShell eyebrow="LOAN SCHEDULE" title="EMI schedule" subtitle="Aapke loan ki har EMI ki due date aur payment status.">
      {error && <div className="customer-error">⚠ {error}</div>}
      {loans.length > 1 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '16px 0 0' }}>
          {loans.map((l) => <button key={l.id} type="button" onClick={() => setSel(l.id)} style={{ padding: '8px 14px', borderRadius: 999, border: '1px solid var(--maroon,#8b1238)', cursor: 'pointer', fontWeight: 700, background: l.id === sel ? 'var(--maroon,#8b1238)' : 'transparent', color: l.id === sel ? '#fff' : 'var(--maroon,#8b1238)' }}>{l.loan_account_no}</button>)}
        </div>
      )}
      <section className="customer-kpis" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))' }}>
        <div><span>Total EMIs</span><strong>{loading ? '—' : rows.length}</strong></div>
        <div><span>Paid EMIs</span><strong>{loading ? '—' : `${paidCount} / ${rows.length}`}</strong></div>
        <div><span>Overdue</span><strong style={overdue > 0 ? { color: '#b42318' } : undefined}>{loading ? '—' : money(overdue)}</strong></div>
        <div><span>{`OD charges @ ${odRate}% / day`}</span><strong style={odTotal > 0 ? { color: '#b42318' } : undefined}>{loading ? '—' : money(odTotal)}</strong></div>
        <div><span>{next ? `Next due ${fmtDate(next.due_date)}` : 'Total pending'}</span><strong>{loading ? '—' : money(next ? next.pending : pendingTotal)}</strong></div>
      </section>
      <section className="customer-card">
        <div className="customer-card-head"><h2>{loan ? `Loan ${loan.loan_account_no}` : 'Schedule'}</h2><p>{loan ? `${money(loan.loan_amount_requested)} · ${loan.tenure_months || '—'} months · EMI ${loan.emi_amount ? money(loan.emi_amount) : '—'}` : ' '}</p></div>
        <div className="customer-table-wrap">
          <table className="customer-table">
            <thead><tr><th>#</th><th>Due date</th><th>EMI</th><th>Paid</th><th>Pending</th><th>Late days</th><th>OD</th><th>Status</th></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan="8" className="customer-empty">Loading…</td></tr> : rows.map((r) => (
                <tr key={r.emi_no}>
                  <td>{r.emi_no}</td><td>{fmtDate(r.due_date)}</td><td>{money(r.emi_amount)}</td><td>{money(r.paid_amount)}</td><td>{money(r.pending)}</td><td>{r.late > 0 ? r.late : '—'}</td><td style={r.od > 0 ? { color: '#b42318', fontWeight: 700 } : undefined}>{r.od > 0 ? money(r.od) : '—'}</td>
                  <td><span className="customer-status" style={{ background: r.st.bg, color: r.st.color }}>{r.st.text}</span></td>
                </tr>
              ))}
              {!loading && !rows.length && <tr><td colSpan="8" className="customer-empty">{loan ? 'The EMI schedule for this loan has not been created yet.' : 'No loan found.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </CustomerShell>
  );
}
