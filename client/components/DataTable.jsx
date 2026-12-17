import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

// Styles are embedded (Next.js does not allow importing global .css from components).
const DT_CSS = `
.dt-toolbar{display:flex;justify-content:flex-end;padding:0 0 10px}
.dt-colwrap{position:relative}
.dt-colmenu{position:absolute;right:0;top:calc(100% + 6px);z-index:60;min-width:230px;max-height:360px;overflow:auto;padding:12px;display:grid;gap:8px;background:var(--surface,#1a160a);border:1px solid var(--line,#4a3f1c);border-radius:12px;box-shadow:0 10px 28px rgba(0,0,0,.35)}
.dt-colwrap .dt-colmenu{justify-items:stretch;text-align:left}
.dt-colwrap .dt-colmenu label{display:flex;flex-direction:row;justify-content:flex-start;align-items:center;gap:10px;margin:0;padding:4px 2px;width:100%;text-align:left;font-size:13px;font-weight:500;cursor:pointer}
.dt-colwrap .dt-colmenu label input[type=checkbox]{flex:0 0 auto;width:16px;height:16px;min-width:16px;margin:0;padding:0;border-radius:3px;accent-color:var(--maroon,#15803d)}
.dt-colmenu label.locked{opacity:.55;cursor:default}
.dt-colactions{display:flex;gap:6px;position:sticky;bottom:-12px;padding:8px 0 2px;background:var(--surface,#1a160a)}
.dt .admin-table th,.dt .admin-table td{white-space:nowrap}
.admin-shell .dt .admin-table-wrap{max-height:calc(100vh - 420px);min-height:320px;overflow:auto}
.dt .admin-table thead th{position:sticky;top:0;z-index:2;background:var(--bg,#f6f1fb);box-shadow:0 1px 0 var(--line,#e2d9f2)}
.dt-sort{background:none;border:0;padding:0;font:inherit;color:inherit;text-transform:inherit;letter-spacing:inherit;cursor:pointer;white-space:nowrap}
.dt-dim{opacity:.55;transition:opacity .15s}
.dt-pager{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-end;padding:14px 0 2px}
.dt-pager .admin-btn[disabled]{opacity:.4;cursor:not-allowed}
.dt-info{margin-right:auto;font-size:13px}
.dt-dots{padding:0 4px;opacity:.6}
.dt-select{border:1px solid var(--line,#4a3f1c);background:var(--surface,#1a160a);color:inherit;border-radius:8px;padding:6px 8px}
`;

// columns: [{ key, label, render?(row), locked?, defaultHidden? }]
// Hidden columns are remembered per `storageKey` in localStorage.
export default function DataTable({
  storageKey, columns, rows, loading, page, totalPages, total, limit, setPage, setLimit, emptyText = 'No records found',
  sort, onSort, // optional: columns with `sortKey` get clickable headers (sorting is done by the caller)
  toolbarPortalId, // optional: id of an element elsewhere on the page where the Columns button should be rendered
}) {
  const [slot, setSlot] = useState(null);
  useEffect(() => { if (toolbarPortalId) setSlot(document.getElementById(toolbarPortalId)); }, [toolbarPortalId]);
  const [hidden, setHidden] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (Array.isArray(saved)) return saved;
    } catch { /* ignore */ }
    return columns.filter((c) => c.defaultHidden).map((c) => c.key);
  });
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify(hidden)); } catch { /* ignore */ } }, [hidden, storageKey]);
  useEffect(() => {
    const h = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const toggle = (k) => setHidden((h) => (h.includes(k) ? h.filter((x) => x !== k) : [...h, k]));
  const visible = columns.filter((c) => c.locked || !hidden.includes(c.key));

  const pages = [];
  for (let p = 1; p <= totalPages; p += 1) {
    if (p === 1 || p === totalPages || Math.abs(p - page) <= 1) pages.push(p);
    else if (pages[pages.length - 1] !== '…') pages.push('…');
  }
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);

  return (
    <div className="dt">
      <style>{DT_CSS}</style>
      {toolbarPortalId
        ? (slot ? createPortal(
        <div className="dt-colwrap" ref={menuRef}>
          <button type="button" className={`admin-btn ${toolbarPortalId ? '' : 'small '}secondary`} onClick={() => setOpen((o) => !o)}>
            ⚙ Columns ({visible.length}/{columns.length})
          </button>
          {open && (
            <div className="dt-colmenu">
              {columns.map((c) => (
                <label key={c.key} className={c.locked ? 'locked' : ''}>
                  <input type="checkbox" checked={c.locked || !hidden.includes(c.key)} disabled={c.locked} onChange={() => toggle(c.key)} />
                  {c.label}
                </label>
              ))}
              <div className="dt-colactions">
                <button type="button" className="admin-btn small secondary" onClick={() => setHidden([])}>Show all</button>
                <button type="button" className="admin-btn small secondary" onClick={() => setHidden(columns.filter((c) => !c.locked).map((c) => c.key))}>Hide all</button>
              </div>
            </div>
          )}
        </div>
        , slot) : null)
        : <div className="dt-toolbar">
        <div className="dt-colwrap" ref={menuRef}>
          <button type="button" className={`admin-btn ${toolbarPortalId ? '' : 'small '}secondary`} onClick={() => setOpen((o) => !o)}>
            ⚙ Columns ({visible.length}/{columns.length})
          </button>
          {open && (
            <div className="dt-colmenu">
              {columns.map((c) => (
                <label key={c.key} className={c.locked ? 'locked' : ''}>
                  <input type="checkbox" checked={c.locked || !hidden.includes(c.key)} disabled={c.locked} onChange={() => toggle(c.key)} />
                  {c.label}
                </label>
              ))}
              <div className="dt-colactions">
                <button type="button" className="admin-btn small secondary" onClick={() => setHidden([])}>Show all</button>
                <button type="button" className="admin-btn small secondary" onClick={() => setHidden(columns.filter((c) => !c.locked).map((c) => c.key))}>Hide all</button>
              </div>
            </div>
          )}
        </div>
      </div>}

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr>{visible.map((c) => {
            if (!c.sortKey || !onSort) return <th key={c.key}>{c.label}</th>;
            const dir = sort?.key === c.sortKey ? sort.dir : '';
            return (
              <th key={c.key} aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}>
                <button type="button" className="dt-sort" title="Sort" onClick={() => onSort(c.sortKey)}>
                  {c.label} <span aria-hidden="true">{dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : '↕'}</span>
                </button>
              </th>
            );
          })}</tr></thead>
          <tbody className={loading ? 'dt-dim' : ''}>
            {loading && rows.length === 0
              ? <tr><td colSpan={visible.length} className="empty-cell">Loading…</td></tr>
              : rows.length === 0
                ? <tr><td colSpan={visible.length} className="empty-cell">{emptyText}</td></tr>
                : rows.map((r, i) => (
                  <tr key={r.id ?? i}>
                    {visible.map((c) => <td key={c.key}>{c.render ? c.render(r) : (r[c.key] ?? '—')}</td>)}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      <div className="dt-pager">
        <span className="dt-info muted">{from}–{to} of {total}</span>
        <select className="dt-select" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
          {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}
        </select>
        <button type="button" className="admin-btn small secondary" disabled={page <= 1} onClick={() => setPage(1)}>«</button>
        <button type="button" className="admin-btn small secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
        {pages.map((p, i) => (p === '…'
          ? <span key={`e${i}`} className="dt-dots">…</span>
          : <button type="button" key={p} className={`admin-btn small${p === page ? '' : ' secondary'}`} onClick={() => setPage(p)}>{p}</button>))}
        <button type="button" className="admin-btn small secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>›</button>
        <button type="button" className="admin-btn small secondary" disabled={page >= totalPages} onClick={() => setPage(totalPages)}>»</button>
      </div>
    </div>
  );
}
