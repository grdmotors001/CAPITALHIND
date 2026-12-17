import { useEffect, useState } from 'react';
import { listRegisters, createRegister } from '../api';

const empty = { register_no: '', state: 'Delhi', register_type: 'new', total_pages: '', used_upto: '' };
export const remainingPages = (r) => {
  const taken = new Set(r.taken);
  const pages = [];
  for (let p = r.used_upto + 1; p <= r.total_pages; p += 1) if (!taken.has(p)) pages.push(p);
  return pages;
};

export default function ManageRegisters() {
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(empty);
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [saving, setSaving] = useState(false);
  const load = () => listRegisters().then((d) => setRows(d.registers)).catch((e) => setNotice({ type: 'error', text: e.message }));
  useEffect(() => { load(); }, []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const d = await createRegister(form);
      setNotice({ type: 'success', text: d.message });
      setForm(empty);
      await load();
    } catch (err) { setNotice({ type: 'error', text: err.message }); }
    finally { setSaving(false); }
  }

  return (
    <div className="admin-page">
      <div className="admin-page-head"><div><h1>Registers</h1><p>Physical loan registers aur unke baaki pages.</p></div></div>
      {notice.text && <div className={`admin-alert ${notice.type}`}>{notice.text}</div>}
      <section className="admin-card staff-list-card">
        <form className="staff-form" onSubmit={save}>
          <div className="form-grid">
            <div><label>Register No. *</label><input required maxLength={30} value={form.register_no} onChange={set('register_no')} /></div>
            <div><label>State *</label><select value={form.state} onChange={set('state')}><option>Delhi</option><option>UP</option></select></div>
            <div><label>Type *</label><select value={form.register_type} onChange={set('register_type')}><option value="new">New</option><option value="old">Old</option></select></div>
            <div><label>Total Pages *</label><input required type="number" min="1" max="5000" value={form.total_pages} onChange={set('total_pages')} /></div>
            <div><label>Already filled pages (up to page no.)</label><input type="number" min="0" value={form.used_upto} onChange={set('used_upto')} placeholder="0" /></div>
          </div>
          <button type="submit" className="admin-btn" disabled={saving}>{saving ? 'Saving…' : 'Add register'}</button>
        </form>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Register</th><th>State</th><th>Type</th><th>Total pages</th><th>Baaki pages</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan="5" className="empty-cell">There are no registers yet.</td></tr>}
              {rows.map((r) => <tr key={r.id}><td><strong>{r.code}</strong></td><td>{r.state || '—'}</td><td>{r.register_type ? (r.register_type === 'new' ? 'New' : 'Old') : '—'}</td><td>{r.total_pages}</td><td>{remainingPages(r).length}</td></tr>)}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
