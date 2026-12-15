import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  createUser, deleteUser,
  listDealers, listUsers, updateDealer, updateUser, listStaff, createStaff, deleteStaff, updateStaffContact, resetPassword,
} from './api';
import DealerMerge from './DealerMerge';
import PermissionModal from './PermissionModal';

const EMPTY = { full_name: '', phone: '', password: '', role: 'field_executive', email: '', dealer_name: '', dealer_code: '' };
// Tab (URL) -> role. Keys must match the header tabs in adminNav.js.
const TAB_ROLE = {
  admin: 'admin', 'team-leader': 'team_leader', 'field-executive': 'field_executive',
  'tele-caller': 'tele_caller', do: 'do', cashiers: 'cashier', staff: 'staff', customer: 'customer',
};
const CREATE_ROLES = ['admin', 'team_leader', 'field_executive', 'tele_caller', 'do', 'cashier', 'customer'];
const ROLE_LABELS = {
  staff: 'Staff', admin: 'Admin', field_executive: 'Field Executive', tele_caller: 'Tele Caller',
  customer: 'Customer', do: 'Disbursement Officer', team_leader: 'Team Leader', dealer: 'Dealer', cashier: 'Cashier',
};

export default function ManageAccounts() {
  const { tab } = useParams(); // all | <role> | dealers — switched from the header tabs
  const [users, setUsers] = useState([]);
  const [dealers, setDealers] = useState([]);
  const [staffRows, setStaffRows] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [query, setQuery] = useState('');
  const [dealerWarning, setDealerWarning] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [editing, setEditing] = useState(null);
  const [permFor, setPermFor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function load() {
    setLoading(true); setError('');
    try {
      const [u, d, st] = await Promise.all([listUsers(), listDealers(), listStaff()]);
      setUsers(u.users || []); setDealers(d.dealers || []); setDealerWarning(d.warning || '');
      setStaffRows((st.users || []).filter(x => x.source === 'staff_accounts'));
    } catch (e) { setError(e.message || 'Could not load accounts.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  const total = users.length + dealers.length + staffRows.length;
  const dealerLogins = useMemo(() => dealers.reduce((n, d) => n + (d.users || []).length, 0), [dealers]);
  function setField(k, v) { setForm(x => ({ ...x, [k]: v })); }
  function openCreate() {
    const role = CREATE_ROLES.includes(TAB_ROLE[tab]) ? TAB_ROLE[tab] : 'field_executive';
    setForm({ ...EMPTY, role }); setCreateError(''); clearAlerts(); setCreating(true);
  }
  function clearAlerts() { setError(''); setMessage(''); }

  async function createAccount(e) {
    e.preventDefault(); setSaving(true); clearAlerts(); setCreateError('');
    try {
      const data = form.role === 'cashier'
        ? await createStaff({ username: form.full_name, contact_mobile: form.phone, password: form.password, role: 'cashier', email: form.email })
        : await createUser({ full_name: form.full_name, phone: form.phone, password: form.password, role: form.role, email: form.email });
      setMessage(data.message || 'Account created successfully.'); setCreating(false); await load();
    } catch (e) { setCreateError(e.message || 'Could not create account.'); }
    finally { setSaving(false); }
  }

  async function saveEdit(e) {
    e.preventDefault(); setSaving(true); clearAlerts();
    try {
      let data;
      if (editing.kind === 'dealer') {
        setError('Dealer data is fetched from GRD and cannot be edited here.');
        return;
      } else if (editing.kind === 'staff') {
        data = await updateStaffContact({ id: editing.id, role: editing.role, source: 'staff_accounts', contact_mobile: editing.contact_mobile || '', email: editing.email || '' });
      } else {
        data = await updateUser({ id: editing.id, phone: editing.phone || '', email: editing.email || '' });
      }
      setMessage(data.message || 'Account updated.'); setEditing(null); await load();
    } catch (e) { setError(e.message || 'Could not update account.'); }
    finally { setSaving(false); }
  }

  async function resetPw(item) {
    clearAlerts();
    const label = item.username || item.full_name;
    const next = window.prompt(`"${label}" ka naya password (kam se kam 8 characters):`);
    if (next === null) return;
    if (next.length < 8) { setError('Password kam se kam 8 characters ka hona chahiye.'); return; }
    if (window.prompt('Naya password dobara likhein:') !== next) { setError('Dono password match nahi hue.'); return; }
    try {
      const data = await resetPassword({ id: item.id, table: item.kind === 'staff' ? 'staff_accounts' : 'users', new_password: next });
      setMessage(data.message || `${label} ka password reset ho gaya.`);
    } catch (e) { setError(e.message || 'Password reset nahi hua.'); }
  }

  // Import wale FE inactive + 0000xxxxxx placeholder phone ke saath bante hain.
  async function toggleActive(item) {
    clearAlerts();
    const next = !item.is_active;
    if (next && !/^[1-9]\d{9}$/.test(item.phone || '')) { setError(`${item.full_name}: pehle Edit se asli 10-digit mobile number daalein, phir Activate karein.`); return; }
    if (!next && !window.confirm(`Deactivate "${item.full_name}"?`)) return;
    try {
      await updateUser({ id: item.id, is_active: next });
      setMessage(`${item.full_name} ${next ? 'active ho gaya.' : 'inactive ho gaya.'}`); await load();
    } catch (e) { setError(e.message || 'Status update nahi hua.'); }
  }

  async function remove(item) {
    const label = item.kind === 'dealer' ? item.dealer_name : (item.full_name || item.username);
    if (!window.confirm(`Remove "${label}"?`)) return;
    clearAlerts();
    try {
      if (item.kind === 'dealer') {
        setError('Dealer data is fetched from GRD and cannot be removed here.');
        return;
      }
      const data = item.kind === 'staff' ? await deleteStaff(item) : await deleteUser(item.id);
      setMessage(data.message || 'Account removed.'); await load();
    } catch (e) { setError(e.message || 'Could not remove account.'); }
  }

  const userRows = users.map(u => ({ ...u, kind: 'user' }));
  const staff = staffRows.map(u => ({ ...u, kind: 'staff' }));
  const dealerRows = dealers.map(d => {
    const u = (d.users || [])[0];
    return { id: d.id, kind: 'dealer', role: 'dealer', dealer_name: d.dealer_name, full_name: d.dealer_name, phone: u?.phone, email: u?.email, created_at: d.created_at };
  });
  const everyone = [...userRows, ...staff, ...dealerRows];
  const role = TAB_ROLE[tab];
  const q = query.trim().toLowerCase();
  const matches = (...values) => !q || values.some(v => String(v || '').toLowerCase().includes(q));
  const rows = everyone.filter(u => (!role || u.role === role)
    && matches(u.username, u.full_name, u.dealer_name, u.contact_mobile, u.phone, u.email, ROLE_LABELS[u.role], u.signup_source === 'salaryking' ? 'salary king' : ''));
  const shownDealers = dealers.filter(d => matches(d.dealer_name, d.dealer_code, ...(d.users || []).flatMap(u => [u.full_name, u.phone])));

  return <div className="admin-page">
    <div className="admin-page-head">
      <div><div className="admin-eyebrow">ADMINISTRATION</div><h1>Manage Accounts</h1><p>Sabhi role ke accounts yahin se manage honge.</p></div>
      <div className="account-head-actions">
        <div className="admin-count">{total} accounts · {dealers.length} dealers</div>
        <button type="button" className="admin-btn secondary" onClick={load} disabled={loading}>↻ Refresh</button>
        {tab !== 'dealers' && <button type="button" className="admin-btn" onClick={openCreate}>+ Create New Account</button>}
      </div>
    </div>
    {message && <div className="admin-alert success">✓ {message}</div>}
    {error && <div className="admin-alert error">⚠ {error}</div>}

    <input type="search" className="account-search" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search accounts"
      placeholder={tab === 'dealers' ? 'Search dealer name, code or mobile' : 'Search name, mobile or email'} />

    {tab === 'dealers' && dealerWarning && <div className="admin-alert error">⚠ GRD se dealer list load nahi hui. Neeche CHFPL me saved copy dikh rahi hai.</div>}

    {tab === 'dealers'
      ? <DealerTable loading={loading} rows={shownDealers} onEdit={setEditing} onRemove={remove} onMerged={load} />
      : <AccountTable loading={loading} rows={rows} title={role ? `${ROLE_LABELS[role]} Accounts` : 'All Accounts'} onEdit={setEditing} onRemove={remove} onReset={resetPw} onToggle={toggleActive} onPermission={(u) => { clearAlerts(); setPermFor(u); }} />}

    {permFor && <PermissionModal account={permFor} onClose={() => setPermFor(null)} onSaved={(text) => { setPermFor(null); setMessage(text); }} />}

    {creating && <div className="admin-modal-backdrop"><form className="admin-modal account-modal" onSubmit={createAccount} autoComplete="off" role="dialog" aria-modal="true" aria-label="Create new account" onKeyDown={e => e.key === 'Escape' && !saving && setCreating(false)}>
      <div className="admin-modal-head"><div><h2>Create New Account</h2><span>Dealer accounts are fetched from GRD and cannot be created here.</span></div><button type="button" aria-label="Close" onClick={() => setCreating(false)} disabled={saving}>×</button></div>
      {createError && <div className="admin-alert error">⚠ {createError}</div>}
      <div className="form-grid">
        <div><label>Role</label><select value={form.role} onChange={e => setField('role', e.target.value)}>{CREATE_ROLES.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></div>
        <div><label>{form.role === 'cashier' ? 'Cashier Name / Username' : 'Full Name'}</label><input value={form.full_name} onChange={e => setField('full_name', e.target.value)} autoFocus required /></div>
        <div><label>Phone <span>(10 digits)</span></label><input value={form.phone} onChange={e => setField('phone', e.target.value.replace(/\D/g, '').slice(0, 10))} maxLength="10" autoComplete="off" required={!['cashier', 'admin'].includes(form.role)} /></div>
        <div><label>Password <span>(minimum 8 characters)</span></label><input type="password" value={form.password} onChange={e => setField('password', e.target.value)} minLength="8" autoComplete="new-password" required /></div>
        <div className="full"><label>Email <span>(optional)</span></label><input type="email" value={form.email} onChange={e => setField('email', e.target.value)} /></div>
      </div>
      <div className="edit-actions"><button className="admin-btn" disabled={saving}>{saving ? 'Creating…' : 'Create account'}</button><button type="button" className="admin-btn secondary" onClick={() => setCreating(false)} disabled={saving}>Cancel</button></div>
    </form></div>}

    {editing && <div className="admin-modal-backdrop"><form className="admin-modal account-modal" onSubmit={saveEdit}>
      <div className="admin-modal-head"><div><h2>Edit Account</h2><p>Contact / dealer details update karein.</p></div><button type="button" onClick={() => setEditing(null)}>×</button></div>
      {editing.kind === 'dealer' ? <div className="form-grid"><div><label>Dealer Name</label><input value={editing.dealer_name || ''} onChange={e => setEditing({...editing, dealer_name:e.target.value})} required /></div><div><label>Dealer Code</label><input value={editing.dealer_code || ''} onChange={e => setEditing({...editing, dealer_code:e.target.value.toUpperCase()})} required /></div></div> : <div className="form-grid"><div><label>Name</label><input value={editing.username || editing.full_name || ''} disabled /></div><div><label>Phone</label><input value={editing.contact_mobile ?? editing.phone ?? ''} onChange={e => setEditing({...editing, ...({phone:e.target.value.replace(/\D/g,'').slice(0,10)})})} maxLength="10" /></div><div className="full"><label>Email</label><input type="email" value={editing.email || ''} onChange={e => setEditing({...editing,email:e.target.value})} /></div></div>}
      <div className="edit-actions"><button className="admin-btn" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button><button type="button" className="admin-btn secondary" onClick={() => setEditing(null)}>Cancel</button></div>
    </form></div>}
  </div>;
}

function AccountTable({ loading, rows, title, onEdit, onRemove, onReset, onToggle, onPermission }) {
  return <section className="admin-card staff-list-card"><div className="admin-card-title"><div><h2>{title}</h2><span>{loading ? 'Loading…' : `${rows.length} accounts`}</span></div></div><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Name</th><th>Role</th><th>Phone / Email</th><th>Added</th><th>Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan="5" className="empty-cell">Loading accounts…</td></tr> : rows.length === 0 ? <tr><td colSpan="5" className="empty-cell">No accounts found.</td></tr> : rows.map(u => <tr key={`${u.kind}-${u.id}`}><td><strong>{u.username || u.full_name}</strong>{u.is_active === false && <div className="muted">Inactive</div>}</td><td><span className={`role-pill ${u.role}`}>{ROLE_LABELS[u.role] || u.role}</span>{u.signup_source === 'salaryking' && <span className="role-pill" style={{ marginLeft: 6, background: '#0a5a47', color: '#fff' }}>Salary King</span>}</td><td className="contact-text"><div>{u.contact_mobile || u.phone || <span className="muted">No phone</span>}</div><div>{u.email || <span className="muted">No email</span>}</div></td><td>{String(u.created_at || '').slice(0,10) || '—'}</td><td className="actions-cell">{u.kind === 'dealer' ? <span className="muted">Fetched from GRD</span> : <><button className="admin-btn small secondary" onClick={() => onEdit(u)}>Edit</button><button className="admin-btn small secondary" onClick={() => onReset(u)}>Reset Password</button>{['admin', 'do', 'staff'].includes(u.role) && !u.is_current && <button className="admin-btn small secondary" onClick={() => onPermission(u)}>Permission</button>}{u.kind === 'user' && !u.is_current && <button className="admin-btn small secondary" onClick={() => onToggle(u)}>{u.is_active ? 'Deactivate' : 'Activate'}</button>}{u.is_current ? <span className="you-tag">You</span> : <button className="admin-btn small danger" onClick={() => onRemove(u)}>Remove</button>}</>}</td></tr>)}</tbody></table></div></section>;
}

function DealerTable({ loading, rows, onEdit, onRemove, onMerged }) {
  return <section className="admin-card staff-list-card"><div className="admin-card-title"><div><h2>Dealer Accounts</h2><span>Dealer master + dealer login</span></div><DealerMerge onDone={onMerged} /></div><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Dealer</th><th>Code</th><th>Login User</th><th>Mobile</th><th>Added</th><th>Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan="6" className="empty-cell">Loading dealers…</td></tr> : rows.length === 0 ? <tr><td colSpan="6" className="empty-cell">No dealers found.</td></tr> : rows.map(d => { const u=(d.users||[])[0]; return <tr key={d.id}><td><strong>{d.dealer_name}</strong></td><td>{d.dealer_code ? <span className="role-pill dealer">{d.dealer_code}</span> : '—'}</td><td>{u?.full_name || '—'}</td><td>{u?.phone || '—'}</td><td>{String(d.created_at || '').slice(0,10) || '—'}</td><td className="actions-cell"><span className="muted">Fetched from GRD</span></td></tr>; })}</tbody></table></div></section>;
}
