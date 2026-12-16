import { useCallback, useEffect, useState } from 'react';
import { addBankEntry, deleteBankEntry, getBankBook, listBankAccounts, saveBankAccount } from '../../apps/admin/api';

// Bank Book — (1) bank-wise statement with running balance, (2) Bank Accounts master (add / edit / close).
// Receipts of mode Bank / UPI / Cheque and online (Cashfree) payments show up here as credits.

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmt = (v) => { const d = new Date(`${v}T00:00:00`); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
const iso = (d) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
const today = () => iso(new Date());
const monthStart = () => today().slice(0, 8) + '01';
const bankLabel = (b) => `${b.bank_name}${b.account_last4 ? ` ····${b.account_last4}` : ''}`;
const EMPTY_BANK = { id: null, bank_name: '', account_holder: '', account_last4: '', ifsc: '', opening_balance: '', opening_date: today(), notes: '', is_active: true, is_cashfree_settlement: false };

export default function BankBook() {
  const [tab, setTab] = useState('book');
  const [banks, setBanks] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadBanks = useCallback(async () => {
    try { setBanks((await listBankAccounts()).banks || []); } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { loadBanks(); }, [loadBanks]);

  return (
    <div className="admin-page">
      <div className="admin-page-head">
        <div><div className="admin-eyebrow">ACCOUNTING</div><h1>Bank Book</h1><p>Bank-wise credits, debits aur running balance. Bank accounts yahin se add / edit karein.</p></div>
      </div>
      <div style={{ display: 'flex', gap: 8, margin: '4px 0 14px' }}>
        <button className={`admin-btn${tab === 'book' ? '' : ' secondary'}`} onClick={() => setTab('book')}>🏦 Bank Book</button>
        <button className={`admin-btn${tab === 'accounts' ? '' : ' secondary'}`} onClick={() => setTab('accounts')}>⚙ Bank Accounts</button>
      </div>
      {error && <div className="admin-alert error">⚠ {error}</div>}
      {message && <div className="admin-alert success">✓ {message}</div>}
      {tab === 'accounts'
        ? <Accounts banks={banks} reload={loadBanks} setError={setError} setMessage={setMessage} />
        : <Book banks={banks.filter((b) => b.is_active)} reload={loadBanks} setError={setError} setMessage={setMessage} goAccounts={() => setTab('accounts')} />}
    </div>
  );
}

// Standalone version used by Masters → Bank Master (same screen as Bank Book → Bank Accounts).
export function BankMaster() {
  const [banks, setBanks] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const reload = useCallback(async () => { try { setBanks((await listBankAccounts()).banks || []); } catch (e) { setError(e.message); } }, []);
  useEffect(() => { reload(); }, [reload]);
  return (
    <div className="admin-page">
      <div className="admin-page-head"><div><div className="admin-eyebrow">MASTERS</div><h1>Bank Master</h1><p>Company bank accounts. Receipts aur Bank Book inhi se jude hain.</p></div></div>
      {error && <div className="admin-alert error">⚠ {error}</div>}
      {message && <div className="admin-alert success">✓ {message}</div>}
      <Accounts banks={banks} reload={reload} setError={setError} setMessage={setMessage} />
    </div>
  );
}

function Accounts({ banks, reload, setError, setMessage }) {
  const [form, setForm] = useState(EMPTY_BANK);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e) {
    e.preventDefault(); setSaving(true); setError(''); setMessage('');
    try {
      const d = await saveBankAccount({ ...form, opening_balance: form.opening_balance === '' ? 0 : Number(form.opening_balance) });
      setMessage(d.message); setForm({ ...EMPTY_BANK, opening_date: today() }); await reload();
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }
  async function toggle(b, patch) {
    setError(''); setMessage('');
    try { const d = await saveBankAccount({ id: b.id, ...patch }); setMessage(d.message); await reload(); } catch (err) { setError(err.message); }
  }

  return (
    <>
      <section className="admin-card create-card">
        <div className="admin-card-title"><div><h2>{form.id ? 'Edit Bank Account' : 'Add Bank Account'}</h2><span>Account number ke sirf last 4 digit rakhe jaate hain</span></div></div>
        <form className="staff-form" onSubmit={submit}>
          <div className="form-grid">
            <div><label>Bank Name</label><input required value={form.bank_name} onChange={(e) => set('bank_name', e.target.value)} placeholder="e.g. HDFC Bank" /></div>
            <div><label>Account Holder <span>(optional)</span></label><input value={form.account_holder || ''} onChange={(e) => set('account_holder', e.target.value)} /></div>
            <div><label>Account No. (last 4 digits)</label><input inputMode="numeric" maxLength={4} value={form.account_last4 || ''} onChange={(e) => set('account_last4', e.target.value.replace(/\D/g, ''))} /></div>
            <div><label>IFSC <span>(optional)</span></label><input maxLength={11} value={form.ifsc || ''} onChange={(e) => set('ifsc', e.target.value.toUpperCase())} placeholder="SBIN0001234" /></div>
            <div><label>Opening Balance</label><input type="number" step="0.01" value={form.opening_balance} onChange={(e) => set('opening_balance', e.target.value)} /></div>
            <div><label>Opening Date</label><input type="date" value={form.opening_date || today()} onChange={(e) => set('opening_date', e.target.value)} /></div>
            <div className="form-field-full"><label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={!!form.is_cashfree_settlement} onChange={(e) => set('is_cashfree_settlement', e.target.checked)} style={{ width: 'auto' }} />
              Cashfree settlement bank (online payments is bank se jud jaayengi)</label></div>
            <div className="form-field-full"><label>Notes <span>(optional)</span></label><input value={form.notes || ''} onChange={(e) => set('notes', e.target.value)} /></div>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="admin-btn" disabled={saving}>{saving ? 'Saving…' : form.id ? '✓ Update Bank' : '+ Add Bank'}</button>
            {form.id && <button type="button" className="admin-btn secondary" onClick={() => setForm({ ...EMPTY_BANK, opening_date: today() })}>Cancel</button>}
          </div>
        </form>
      </section>

      <section className="admin-card staff-list-card">
        <div className="admin-card-title"><div><h2>Bank Accounts</h2><span>{banks.length} account(s)</span></div></div>
        <div className="admin-table-wrap"><table className="admin-table">
          <thead><tr><th>Bank</th><th>IFSC</th><th>Opening</th><th>Current Balance</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {banks.map((b) => (
              <tr key={b.id}>
                <td><strong>{bankLabel(b)}</strong>{b.account_holder && <small style={{ display: 'block', opacity: .7 }}>{b.account_holder}</small>}{b.is_cashfree_settlement && <small style={{ display: 'block', color: '#17815e' }}>✓ Cashfree settlement</small>}</td>
                <td>{b.ifsc || '—'}</td><td>{money(b.opening_balance)}</td><td><strong>{money(b.current_balance)}</strong></td>
                <td>{b.is_active ? 'Active' : 'Closed'}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="admin-btn small" onClick={() => { setForm({ ...EMPTY_BANK, ...b, opening_balance: b.opening_balance }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button>{' '}
                  <button className="admin-btn small secondary" onClick={() => toggle(b, { is_active: !b.is_active })}>{b.is_active ? 'Close' : 'Re-open'}</button>
                </td>
              </tr>
            ))}
            {!banks.length && <tr><td colSpan="6" className="empty-cell">Abhi koi bank account nahi hai. Upar se add karein.</td></tr>}
          </tbody>
        </table></div>
      </section>
    </>
  );
}

function Book({ banks, reload, setError, setMessage, goAccounts }) {
  const [bankId, setBankId] = useState('');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [entry, setEntry] = useState({ entry_date: today(), type: 'debit', amount: '', particulars: '', reference_no: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (!bankId && banks.length) setBankId(String(banks[0].id)); }, [banks, bankId]);

  const load = useCallback(async () => {
    if (!bankId) return;
    setLoading(true); setError('');
    try { setData(await getBankBook({ bankId, from, to })); } catch (e) { setError(e.message); setData(null); } finally { setLoading(false); }
  }, [bankId, from, to, setError]);
  useEffect(() => { load(); }, [load]);

  async function saveEntry(e) {
    e.preventDefault(); setSaving(true); setError(''); setMessage('');
    try {
      const d = await addBankEntry({ ...entry, bank_account_id: Number(bankId), amount: Number(entry.amount) });
      setMessage(d.message); setEntry((x) => ({ ...x, amount: '', particulars: '', reference_no: '' })); await Promise.all([load(), reload()]);
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }
  async function remove(id) {
    if (!window.confirm('Ye bank entry delete karein?')) return;
    setError(''); setMessage('');
    try { await deleteBankEntry(id); await Promise.all([load(), reload()]); } catch (err) { setError(err.message); }
  }

  if (!banks.length) return (
    <section className="admin-card"><div className="empty-cell" style={{ padding: 28, textAlign: 'center' }}>
      Pehle ek bank account add karein. <button className="admin-btn small" onClick={goAccounts}>+ Add Bank Account</button>
    </div></section>
  );

  const t = data?.totals;
  return (
    <>
      <section className="admin-card create-card">
        <div className="form-grid">
          <div><label>Bank Account</label><select value={bankId} onChange={(e) => setBankId(e.target.value)}>{banks.map((b) => <option key={b.id} value={b.id}>{bankLabel(b)}</option>)}</select></div>
          <div><label>From</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><label>To</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
      </section>

      {t && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12, margin: '14px 0' }}>
          {[['Opening Balance', t.opening], ['Total Credit', t.credits], ['Total Debit', t.debits], ['Closing Balance', t.closing]].map(([k, v]) => (
            <div key={k} className="admin-card" style={{ padding: 16 }}><small style={{ opacity: .7 }}>{k}</small><div style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>{money(v)}</div></div>
          ))}
        </div>
      )}

      <section className="admin-card staff-list-card">
        <div className="admin-card-title"><div><h2>Transactions</h2><span>{data ? `${fmt(data.from)} – ${fmt(data.to)}` : ''}</span></div><button className="admin-btn secondary" onClick={load}>↻ Refresh</button></div>
        <div className="admin-table-wrap"><table className="admin-table">
          <thead><tr><th>Date</th><th>Particulars</th><th>Ref / Receipt</th><th>Mode</th><th>Credit</th><th>Debit</th><th>Balance</th><th></th></tr></thead>
          <tbody>
            {loading && <tr><td colSpan="8" className="empty-cell">Loading…</td></tr>}
            {!loading && data && <tr><td colSpan="6"><em>Opening balance</em></td><td><strong>{money(t.opening)}</strong></td><td></td></tr>}
            {!loading && data?.rows.map((r) => (
              <tr key={r.key}>
                <td>{fmt(r.date)}</td><td>{r.particulars}</td><td>{r.ref}</td><td>{r.mode}</td>
                <td style={{ color: '#17815e' }}>{r.credit ? money(r.credit) : '—'}</td>
                <td style={{ color: '#b42318' }}>{r.debit ? money(r.debit) : '—'}</td>
                <td><strong>{money(r.balance)}</strong></td>
                <td>{r.kind === 'entry' && <button className="admin-btn small secondary" onClick={() => remove(r.entry_id)}>✕</button>}</td>
              </tr>
            ))}
            {!loading && data && !data.rows.length && <tr><td colSpan="8" className="empty-cell">Is period mein koi transaction nahi.</td></tr>}
          </tbody>
        </table></div>
      </section>

      <section className="admin-card create-card">
        <div className="admin-card-title"><div><h2>New Bank Entry</h2><span>Bank charges, transfer, vendor payment jaisi manual entry. Loan receipts yahan nahi, Receipts page se aati hain.</span></div></div>
        <form className="staff-form" onSubmit={saveEntry}>
          <div className="form-grid">
            <div><label>Date</label><input type="date" required value={entry.entry_date} onChange={(e) => setEntry({ ...entry, entry_date: e.target.value })} /></div>
            <div><label>Type</label><select value={entry.type} onChange={(e) => setEntry({ ...entry, type: e.target.value })}><option value="debit">Debit (paise gaye)</option><option value="credit">Credit (paise aaye)</option></select></div>
            <div><label>Amount</label><input type="number" min="0.01" step="0.01" required value={entry.amount} onChange={(e) => setEntry({ ...entry, amount: e.target.value })} /></div>
            <div><label>Reference No. <span>(optional)</span></label><input value={entry.reference_no} onChange={(e) => setEntry({ ...entry, reference_no: e.target.value })} /></div>
            <div className="form-field-full"><label>Particulars</label><input required value={entry.particulars} onChange={(e) => setEntry({ ...entry, particulars: e.target.value })} placeholder="e.g. Bank charges" /></div>
          </div>
          <button className="admin-btn" disabled={saving}>{saving ? 'Saving…' : '✓ Save Entry'}</button>
        </form>
      </section>
    </>
  );
}
