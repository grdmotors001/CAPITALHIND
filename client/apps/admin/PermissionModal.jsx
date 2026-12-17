import { useEffect, useState } from 'react';
import { getPermissions, savePermissions } from './api';

// Tick = allowed. "—" = this option does not apply in this module.
export default function PermissionModal({ account, onClose, onSaved }) {
  const [data, setData] = useState(null);
  const [denied, setDenied] = useState(new Set());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const target = { account_type: account.kind === 'staff' ? 'staff' : 'user', id: account.id };

  useEffect(() => {
    getPermissions(target).then((d) => { setData(d); setDenied(new Set(d.denied)); }).catch((e) => setError(e.message));
  }, [account.id]); // eslint-disable-line

  const actions = data ? Object.keys(data.labels).filter((a) => data.catalog.some((m) => m.actions.includes(a))) : [];
  const all = data ? data.catalog.flatMap((m) => m.actions.map((a) => `${m.key}.${a}`)) : [];
  const toggle = (p) => setDenied((old) => { const n = new Set(old); if (n.has(p)) n.delete(p); else n.add(p); return n; });

  async function save() {
    setSaving(true); setError('');
    try { const d = await savePermissions({ ...target, denied: [...denied] }); onSaved(d.message); }
    catch (e) { setError(e.message); setSaving(false); }
  }

  return (
    <div className="admin-modal-backdrop">
      <div className="admin-modal" role="dialog" aria-modal="true" aria-label="Permissions" style={{ width: 'min(900px, 96vw)', maxWidth: '96vw', maxHeight: '90vh', overflow: 'auto' }}>
        <div className="admin-modal-head"><div><h2>Permission — {account.username || account.full_name}</h2><span>Tick = allowed. Remove the tick to block that action.</span></div><button type="button" aria-label="Close" onClick={onClose}>×</button></div>
        {error && <div className="admin-alert error">⚠ {error}</div>}
        {!data ? (!error && <div className="muted">Loading…</div>) : <>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
            <button type="button" className="admin-btn small secondary" onClick={() => setDenied(new Set())}>Sab allow</button>
            {all.some((p) => p.endsWith('.view')) && <button type="button" className="admin-btn small secondary" onClick={() => setDenied(new Set(all.filter((p) => !p.endsWith('.view'))))}>View only</button>}
            <button type="button" className="admin-btn small secondary" onClick={() => setDenied(new Set(all))}>Sab band</button>
          </div>
          <div className="admin-table-wrap"><table className="admin-table">
            <thead><tr><th>Module</th>{actions.map((a) => <th key={a}>{data.labels[a]}</th>)}</tr></thead>
            <tbody>{data.catalog.map((m) => <tr key={m.key}><td><strong>{m.label}</strong></td>{actions.map((a) => <td key={a}>
              {m.actions.includes(a)
                ? <input type="checkbox" aria-label={`${m.label} ${data.labels[a]}`} checked={!denied.has(`${m.key}.${a}`)} onChange={() => toggle(`${m.key}.${a}`)} />
                : <span className="muted">—</span>}
            </td>)}</tr>)}</tbody>
          </table></div>
          <div className="edit-actions"><button type="button" className="admin-btn" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save permission'}</button><button type="button" className="admin-btn secondary" onClick={onClose}>Cancel</button></div>
        </>}
      </div>
    </div>
  );
}
