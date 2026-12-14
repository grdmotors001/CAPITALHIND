import { useEffect, useState } from 'react';
import { apiGet } from '../../utils/appUserAuth';
import ReceiptsModal, { pageLabel } from '../../components/ReceiptsModal';

const money = v => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const date = v => (v ? new Date(v).toLocaleDateString('en-IN') : '—');
const dateTime = v => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const label = v => String(v || '').replaceAll('_', ' ');
const istDay = (offset = 0) => new Date(Date.now() + 330 * 60000 + offset * 86400000).toISOString().slice(0, 10);

function downloadCsv(name, head, rows) {
  // =,+,-,@ se shuru text Excel me formula ban sakta hai.
  const cell = v => { let t = String(v ?? ''); if (/^[=+\-@]/.test(t)) t = `'${t}`; return `"${t.replaceAll('"', '""')}"`; };
  const blob = new Blob(['\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `${name}-${istDay()}.csv`; a.click();
  URL.revokeObjectURL(a.href);
}

const reg = x => `${x.register || '—'} · ${pageLabel(x.page_no)}`;

function Table({ head, rows, empty }) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / 50));
  const current = Math.min(page, pages);
  return <>
    <div className="team-table-wrap"><table className="team-table"><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.slice((current - 1) * 50, current * 50)}{!rows.length && <tr><td colSpan={head.length} className="team-empty">{empty}</td></tr>}</tbody></table></div>
    {pages > 1 && <div className="team-pager"><button disabled={current === 1} onClick={() => setPage(current - 1)}>‹ Prev</button><span>Page {current} / {pages}</span><button disabled={current === pages} onClick={() => setPage(current + 1)}>Next ›</button></div>}
  </>;
}

const customer = x => <td><strong>{x.customer_name || '—'}</strong><small>{x.customer_phone ? <a href={`tel:${x.customer_phone}`}>{x.customer_phone}</a> : '—'}</small></td>;
const lastCall = l => <td>{l.last_call ? <><b>{label(l.last_call.outcome)}</b><small>{dateTime(l.last_call.called_at)}</small></> : <span className="team-muted">Call nahi hui</span>}</td>;

// tab: 'loans' | 'emi' | 'ptp'
export function LoanReports({ tab, initialCaller = '', initialSearch = '' }) {
  const [loans, setLoans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState(initialSearch);
  const [caller, setCaller] = useState(initialCaller);
  const [days, setDays] = useState(7);
  const [status, setStatus] = useState('all');
  const [receiptLoan, setReceiptLoan] = useState(null);

  async function load() {
    setLoading(true); setError('');
    try { setLoans((await apiGet('/api/team-leader', 'loans')).loans || []); }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  const callers = [...new Map(loans.filter(l => l.telecaller_id).map(l => [l.telecaller_id, l.telecaller_name])).entries()];
  const q = search.trim().toLowerCase();
  let rows = loans.filter(l => (!caller || (caller === 'none' ? !l.telecaller_id : l.telecaller_id === caller))
    && (!q || [l.register, reg(l), l.loan_account_no, l.customer_name, l.customer_phone, l.vehicle_no].some(v => String(v || '').toLowerCase().includes(q))));
  if (tab === 'loans') {
    if (status === 'overdue') rows = rows.filter(l => l.overdue > 0);
    if (status === 'uncalled') rows = rows.filter(l => !l.call_count);
    if (status === 'noschedule') rows = rows.filter(l => !l.has_schedule);
  }
  if (tab === 'emi') rows = rows.filter(l => l.days_to_emi !== null && l.days_to_emi <= days).sort((a, b) => a.days_to_emi - b.days_to_emi);
  if (tab === 'ptp') rows = rows.filter(l => l.ptp?.status === 'open').sort((a, b) => String(a.ptp.promised_date).localeCompare(String(b.ptp.promised_date)));

  const receiptBtn = l => <button className="team-link" onClick={() => setReceiptLoan(l)}>Receipts</button>;

  const views = {
    loans: {
      title: 'Loans', head: ['Register / Page', 'Customer', 'Loan / Vehicle', 'Tele Caller', 'Overdue', 'Next EMI', 'Last call', 'Receipts'],
      row: l => <tr key={l.id}><td><strong>{l.register}</strong><small>{pageLabel(l.page_no)}</small></td>{customer(l)}<td><strong>{l.loan_account_no}</strong><small>{l.vehicle_no || l.vehicle_model || '—'}</small></td><td>{l.telecaller_name || <span className="team-muted">Unassigned</span>}</td>
        <td>{l.overdue > 0 ? <><b className="team-bad">{money(l.overdue)}</b><small>{l.overdue_count} EMI · {l.overdue_days} din</small></> : l.has_schedule ? '—' : <span className="team-muted">No schedule</span>}</td>
        <td>{l.next_emi_date ? <><b>{money(l.next_emi_amount)}</b><small>{date(l.next_emi_date)}</small></> : '—'}</td>{lastCall(l)}<td>{receiptBtn(l)}</td></tr>,
    },
    emi: {
      title: 'Upcoming EMI', head: ['EMI date', 'Customer', 'Loan', 'EMI amount', 'Old overdue', 'Tele Caller', 'Last call', 'Receipts'],
      row: l => <tr key={l.id}><td><strong>{date(l.next_emi_date)}</strong><small>{l.days_to_emi === 0 ? 'Aaj' : `${l.days_to_emi} din baad`}</small></td>{customer(l)}<td><strong>{l.loan_account_no}</strong><small>{reg(l)} · EMI #{l.next_emi_no}</small></td><td>{money(l.next_emi_amount)}</td><td className={l.overdue > 0 ? 'team-bad' : ''}>{l.overdue > 0 ? money(l.overdue) : '—'}</td><td>{l.telecaller_name || 'Unassigned'}</td>{lastCall(l)}<td>{receiptBtn(l)}</td></tr>,
    },
    ptp: {
      title: 'Promise to Pay', head: ['Promise date', 'Customer', 'Loan', 'Promised', 'Overdue', 'Tele Caller', 'Receipts'],
      row: l => <tr key={l.id}><td><strong>{date(l.ptp.promised_date)}</strong>{String(l.ptp.promised_date) < istDay() && <small className="team-bad">Date nikal gayi</small>}</td>{customer(l)}<td><strong>{l.loan_account_no}</strong><small>{reg(l)}</small></td><td>{money(l.ptp.promised_amount)}</td><td>{money(l.overdue)}</td><td>{l.telecaller_name || 'Unassigned'}</td><td>{receiptBtn(l)}</td></tr>,
    },
  };
  const view = views[tab];
  const total = rows.reduce((n, l) => n + (tab === 'emi' ? l.next_emi_amount : tab === 'ptp' ? Number(l.ptp.promised_amount) : l.overdue), 0);

  function exportCsv() {
    downloadCsv(`team-${tab}`, ['Register', 'Page', 'Loan No', 'Customer', 'Mobile', 'Tele Caller', 'Overdue', 'Next EMI Date', 'Next EMI Amount', 'Last Call', 'PTP Date', 'PTP Amount'],
      rows.map(l => [l.register, l.page_no, l.loan_account_no, l.customer_name, l.customer_phone, l.telecaller_name, l.overdue, l.next_emi_date, l.next_emi_amount, label(l.last_call?.outcome), l.ptp?.promised_date, l.ptp?.promised_amount]));
  }

  return <section className="team-card">
    <div className="team-card-head"><div><h2>{view.title}</h2><p>{loading ? 'Loading…' : `${rows.length} loans · ${tab === 'emi' ? 'EMI due' : tab === 'ptp' ? 'Promised' : 'Overdue'} ${money(total)}`}</p></div><div className="team-actions"><button className="team-refresh" onClick={load} disabled={loading}>↻ Refresh</button><button className="team-primary" onClick={exportCsv} disabled={!rows.length}>Excel (CSV)</button></div></div>
    {error && <div className="team-error">⚠ {error}</div>}
    <div className="team-filters">
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Customer, mobile, loan, register, vehicle…" />
      <select value={caller} onChange={e => setCaller(e.target.value)}><option value="">All Tele Callers</option><option value="none">Unassigned</option>{callers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      {tab === 'loans' && <select value={status} onChange={e => setStatus(e.target.value)}><option value="all">All loans</option><option value="overdue">Overdue</option><option value="uncalled">Call nahi hui</option><option value="noschedule">EMI schedule nahi</option></select>}
      {tab === 'emi' && <select value={days} onChange={e => setDays(Number(e.target.value))}><option value={0}>Aaj</option><option value={3}>Agle 3 din</option><option value={7}>Agle 7 din</option><option value={15}>Agle 15 din</option><option value={30}>Agle 30 din</option></select>}
    </div>
    <Table key={`${tab}-${q}-${caller}-${days}-${status}`} head={view.head} rows={rows.map(view.row)} empty={loading ? 'Loading…' : 'Koi record nahi.'} />
    {receiptLoan && <ReceiptsModal base="/api/team-leader" loan={receiptLoan} onClose={() => setReceiptLoan(null)} />}
  </section>;
}

export function CallReport() {
  const [range, setRange] = useState({ from: istDay(), to: istDay() });
  const [data, setData] = useState({ summary: [], calls: [] });
  const [caller, setCaller] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load(r = range) {
    setRange(r); setLoading(true); setError('');
    try { setData(await apiGet('/api/team-leader', `calls?from=${r.from}&to=${r.to}`)); }
    catch (e) { setError(e.message); setData({ summary: [], calls: [] }); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  const calls = data.calls.filter(c => !caller || c.telecaller_id === caller);
  const count = o => calls.filter(c => c.outcome === o).length;

  return <>
    <div className="team-card team-filters">
      <button className="team-refresh" onClick={() => load({ from: istDay(), to: istDay() })}>Aaj</button>
      <button className="team-refresh" onClick={() => load({ from: istDay(-1), to: istDay(-1) })}>Kal</button>
      <button className="team-refresh" onClick={() => load({ from: istDay(-6), to: istDay() })}>7 din</button>
      <button className="team-refresh" onClick={() => load({ from: `${istDay().slice(0, 8)}01`, to: istDay() })}>Is mahine</button>
      <input type="date" value={range.from} onChange={e => setRange({ ...range, from: e.target.value })} />
      <input type="date" value={range.to} onChange={e => setRange({ ...range, to: e.target.value })} />
      <button className="team-primary" onClick={() => load()} disabled={loading}>Show</button>
    </div>
    {error && <div className="team-error">⚠ {error}</div>}
    <section className="team-kpis"><div><span>Total Calls</span><strong>{calls.length}</strong></div><div><span>Connected</span><strong>{count('connected')}</strong></div><div><span>Not Connected</span><strong>{count('not_connected')}</strong></div><div><span>Promise to Pay</span><strong>{count('promise_to_pay')}</strong></div></section>
    <section className="team-card team-block"><div className="team-card-head"><div><h2>Tele Caller wise report</h2><p>Naam par click karke sirf uski calls dekhein.</p></div></div>
      <Table head={['Tele Caller', 'Total calls', 'Customers', 'Connected', 'Not connected', 'Callback', 'PTP', 'Paid', 'Wrong no.']} empty="Koi Tele Caller nahi."
        rows={data.summary.map(t => <tr key={t.telecaller_id} className={caller === t.telecaller_id ? 'team-selected' : ''}><td><button className="team-link" onClick={() => setCaller(caller === t.telecaller_id ? '' : t.telecaller_id)}>{t.telecaller_name}</button></td><td><strong>{t.total}</strong></td><td>{t.customers}</td><td>{t.connected}</td><td>{t.not_connected}</td><td>{t.callback}</td><td>{t.promise_to_pay}</td><td>{t.paid}</td><td>{t.wrong_number}</td></tr>)} />
    </section>
    <section className="team-card"><div className="team-card-head"><div><h2>Call details</h2><p>{loading ? 'Loading…' : `${calls.length} calls`}</p></div><button className="team-primary" disabled={!calls.length} onClick={() => downloadCsv('call-report', ['Time', 'Tele Caller', 'Customer', 'Mobile', 'Loan No', 'Register', 'Page', 'Outcome', 'Notes', 'Callback'], calls.map(c => [dateTime(c.called_at), c.telecaller_name, c.customer_name, c.customer_phone, c.loan_account_no, c.register, c.page_no, label(c.outcome), c.notes, c.callback_at ? dateTime(c.callback_at) : '']))}>Excel (CSV)</button></div>
      <Table key={`${caller}-${data.from}-${data.to}`} head={['Time', 'Tele Caller', 'Customer', 'Loan', 'Outcome', 'Notes', 'Callback']} empty={loading ? 'Loading…' : 'Is date me koi call nahi.'}
        rows={calls.map(c => <tr key={c.id}><td>{dateTime(c.called_at)}</td><td>{c.telecaller_name}</td>{customer(c)}<td><strong>{c.loan_account_no || '—'}</strong><small>{reg(c)}</small></td><td><b>{label(c.outcome)}</b></td><td>{c.notes || '—'}</td><td>{dateTime(c.callback_at)}</td></tr>)} />
    </section>
  </>;
}

function periods() {
  const today = istDay();
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthEnd = new Date(Date.parse(monthStart) - 86400000).toISOString().slice(0, 10);
  return [['Aaj', today, today], ['Kal', istDay(-1), istDay(-1)], ['Is hafte', istDay(-weekday), today], ['Is mahine', monthStart, today], ['Pichla mahina', `${lastMonthEnd.slice(0, 8)}01`, lastMonthEnd]];
}

// tab: 'collection' | 'repo'
export function CollectionReport({ tab }) {
  const [range, setRange] = useState(() => { const [, from, to] = periods()[tab === 'repo' ? 3 : 0]; return { from, to }; });
  const [data, setData] = useState({ telecallers: [], receipts: [], repos: [] });
  const [selected, setSelected] = useState('');
  const [receiptLoan, setReceiptLoan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load(r = range) {
    setRange(r); setLoading(true); setError('');
    try { setData(await apiGet('/api/team-leader', `collection?from=${r.from}&to=${r.to}`)); }
    catch (e) { setError(e.message); setData({ telecallers: [], receipts: [], repos: [] }); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  const isRepo = tab === 'repo';
  const inRange = data.from ? data.repos.filter(r => r.repo_date >= data.from && r.repo_date <= data.to) : [];
  const items = isRepo ? inRange : data.receipts;
  const sum = list => list.reduce((n, r) => n + r.amount, 0);
  const summary = data.telecallers.map(t => {
    const mine = items.filter(r => r.telecaller_id === t.id);
    const cash = sum(isRepo ? [] : mine.filter(r => r.payment_mode === 'cash'));
    return {
      ...t, count: mine.length, customers: new Set(mine.map(r => r.loan_id)).size,
      cash, total: isRepo ? 0 : sum(mine), allRepos: data.repos.filter(r => r.telecaller_id === t.id).length,
    };
  }).sort((a, b) => (isRepo ? b.count - a.count || b.allRepos - a.allRepos : b.total - a.total));

  // Total repo par click karne se all-time list khulti hai.
  const [id, all] = selected.split(':');
  const name = data.telecallers.find(t => t.id === id)?.name;
  const details = (all ? data.repos : items).filter(r => !id || r.telecaller_id === id);
  const callerName = r => data.telecallers.find(t => t.id === r.telecaller_id)?.name || '—';
  const pick = (value, text) => <button className="team-link" onClick={() => setSelected(selected === value ? '' : value)}>{text}</button>;

  function exportCsv() {
    if (isRepo) downloadCsv('repo', ['Repo Date', 'Tele Caller', 'Customer', 'Mobile', 'Loan No', 'Register', 'Page', 'Vehicle No', 'Model', 'Repo By', 'Parked At', 'Status'],
      details.map(r => [r.repo_date, callerName(r), r.customer_name, r.customer_phone, r.loan_account_no, r.register, r.page_no, r.vehicle_no, r.model_name, r.seized_by, r.parked_at, label(r.status)]));
    else downloadCsv('collection', ['Date', 'Tele Caller', 'Customer', 'Mobile', 'Loan No', 'Register', 'Page', 'Receipt No', 'Mode', 'Amount', 'Collected By', 'Remarks'],
      details.map(r => [r.receipt_date, callerName(r), r.customer_name, r.customer_phone, r.loan_account_no, r.register, r.page_no, r.receipt_no, r.payment_mode, r.amount, r.collected_by, r.remarks]));
  }

  return <>
    <div className="team-card team-filters">
      {periods().map(([text, from, to]) => <button key={text} className={range.from === from && range.to === to ? 'team-primary' : 'team-refresh'} onClick={() => load({ from, to })}>{text}</button>)}
      <input type="date" value={range.from} onChange={e => setRange({ ...range, from: e.target.value })} />
      <input type="date" value={range.to} onChange={e => setRange({ ...range, to: e.target.value })} />
      <button className="team-primary" onClick={() => load()} disabled={loading}>Show</button>
    </div>
    {error && <div className="team-error">⚠ {error}</div>}
    <section className="team-kpis">{(isRepo
      ? [['Repo (selected date)', inRange.length], ['Repo (ab tak total)', data.repos.length]]
      : [['Total Collection', money(sum(items))], ['Cash', money(sum(items.filter(r => r.payment_mode === 'cash')))], ['UPI / Bank / Other', money(sum(items.filter(r => r.payment_mode !== 'cash')))], ['Receipts', items.length]]
    ).map(([text, value]) => <div key={text}><span>{text}</span><strong>{loading ? '—' : value}</strong></div>)}</section>
    <section className="team-card team-block"><div className="team-card-head"><div><h2>Tele Caller wise {isRepo ? 'Vehicle Repo' : 'Collection'}</h2><p>Naam par click karke detail dekhein.</p></div></div>
      <Table empty={loading ? 'Loading…' : 'Koi Tele Caller nahi.'}
        head={isRepo ? ['Tele Caller', 'Registers', 'Repo (selected date)', 'Repo (ab tak total)'] : ['Tele Caller', 'Registers', 'Receipts', 'Customers', 'Cash', 'UPI / Bank / Other', 'Total']}
        rows={summary.map(t => <tr key={t.id} className={id === t.id ? 'team-selected' : ''}><td>{pick(t.id, t.name)}</td><td>{t.registers}</td>
          {isRepo ? <><td><strong>{t.count}</strong></td><td>{pick(`${t.id}:all`, t.allRepos)}</td></>
            : <><td>{t.count}</td><td>{t.customers}</td><td>{money(t.cash)}</td><td>{money(t.total - t.cash)}</td><td><strong>{money(t.total)}</strong></td></>}</tr>)} />
    </section>
    <section className="team-card"><div className="team-card-head"><div><h2>{name || 'Sabhi Tele Caller'} — detail</h2><p>{loading ? 'Loading…' : `${details.length} ${isRepo ? 'vehicles' : `receipts · ${money(sum(details))}`}${all ? ' · ab tak total' : ` · ${date(data.from)} se ${date(data.to)}`}`}</p></div><div className="team-actions">{selected && <button className="team-refresh" onClick={() => setSelected('')}>Sabhi dekhein</button>}<button className="team-primary" onClick={exportCsv} disabled={!details.length}>Excel (CSV)</button></div></div>
      <Table key={`${tab}-${selected}-${data.from}-${data.to}`} empty={loading ? 'Loading…' : isRepo ? 'Is selection me koi repo nahi.' : 'Is date me koi collection nahi.'}
        head={isRepo ? ['Repo date', 'Customer', 'Loan', 'Vehicle', 'Tele Caller', 'Repo by', 'Parked at', 'Status'] : ['Date', 'Customer', 'Loan', 'Receipt', 'Amount', 'Tele Caller', 'Collected by']}
        rows={details.map(r => <tr key={r.id}><td>{date(isRepo ? r.repo_date : r.receipt_date)}</td>{customer(r)}<td><strong>{r.loan_account_no || '—'}</strong><small>{reg(r)}</small><button className="team-link" onClick={() => setReceiptLoan({ ...r, id: r.loan_id })}>Receipts</button></td>
          {isRepo ? <><td><strong>{r.vehicle_no}</strong><small>{r.model_name || ''}</small></td><td>{callerName(r)}</td><td>{r.seized_by}</td><td>{r.parked_at || '—'}</td><td>{label(r.status)}</td></>
            : <><td>{r.receipt_no}<small>{r.payment_mode?.toUpperCase()}</small></td><td><strong>{money(r.amount)}</strong></td><td>{callerName(r)}</td><td>{r.collected_by}</td></>}</tr>)} />
    </section>
    {receiptLoan && <ReceiptsModal base="/api/team-leader" loan={receiptLoan} onClose={() => setReceiptLoan(null)} />}
  </>;
}
