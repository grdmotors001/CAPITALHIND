import { useState } from 'react';
import ExcelJS from 'exceljs';
import { importRepoCases } from './api';

// Drop-in button + modal for the Repo page:   <RepoImport onDone={reloadRepoList} />
// Reads the "REPO NEW" sheet of REPO_SHEET-2023-2024.xlsx, previews (dry run), then imports in chunks.

const CHUNK = 50;
const HEADER_MAP = {
  month: 'month', factoryslipno: 'slip_no', repodate: 'repo_date', dealer: 'dealer', modal: 'model', colour: 'colour',
  batterycompany: 'battery_company', batteryname: 'battery_name', rcorcharger: 'rc_charger', vehicleno: 'vehicle_no',
  chassisno: 'chassis_no', ledgerno: 'ledger_no', loanamt: 'loan_amt', customername: 'customer_name', repofe: 'repo_fe',
  branch: 'branch', status: 'status', loanno: 'loan_no', resaledate: 'resale_date', resalesaleamt: 'resale_amt',
  salecustomername: 'sale_customer', newloanamt: 'new_loan_amt', newledgerno: 'new_ledger', dono: 'do_no', salenote: 'sale_note',
};
const norm = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function cellValue(v) {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result);
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return String(v.text);
    return '';
  }
  return v;
}

export default function RepoImport({ onDone }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [includeReleased, setIncludeReleased] = useState(false);
  const [busy, setBusy] = useState('');       // '' | 'parsing' | 'preview' | 'import'
  const [progress, setProgress] = useState(0);
  const [report, setReport] = useState(null); // { dry, summary, results }
  const [error, setError] = useState('');

  function reset() { setRows([]); setFileName(''); setReport(null); setError(''); setProgress(0); setBusy(''); }
  function close() { if (busy) return; setOpen(false); reset(); }

  async function pickFile(e) {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    reset(); setFileName(file.name); setBusy('parsing');
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const ws = wb.worksheets.find((w) => /repo\s*new/i.test(w.name)) || wb.worksheets[0];
      if (!ws) throw new Error('Sheet not found.');
      const keys = (ws.getRow(1).values || []).slice(1).map((h) => HEADER_MAP[norm(cellValue(h))] || null);
      const out = [];
      ws.eachRow((row, n) => {
        if (n === 1) return;
        const vals = (row.values || []).slice(1); const o = { row: n };
        keys.forEach((k, i) => { if (k && o[k] === undefined) o[k] = cellValue(vals[i]); });
        const has = ['loan_no', 'vehicle_no', 'customer_name'].some((k) => String(o[k] ?? '').trim());
        if (has) out.push(o);
      });
      if (!out.length) throw new Error('No data rows found in the sheet.');
      setRows(out);
    } catch (err) { setError(err.message || 'Could not read file'); }
    finally { setBusy(''); }
  }

  async function run(dryRun) {
    setError(''); setReport(null); setBusy(dryRun ? 'preview' : 'import'); setProgress(0);
    const grd = { pending: 0, ok: 0, failed: 0, error: '' }; const results = []; const feNew = new Set(); const dealerNew = new Set(); const dealerGrd = new Set();
    try {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const d = await importRepoCases({ rows: rows.slice(i, i + CHUNK), dryRun, includeReleased });
        results.push(...d.results);
        if (d.grd) { grd.pending += d.grd.pending; grd.ok += d.grd.ok; grd.failed += d.grd.failed; grd.error = grd.error || d.grd.error; }
        (d.created_fes || []).forEach((x) => feNew.add(x)); (d.created_dealers || []).forEach((x) => dealerNew.add(x)); (d.linked_grd_dealers || []).forEach((x) => dealerGrd.add(x));
        setProgress(Math.min(100, Math.round(((i + CHUNK) / rows.length) * 100)));
      }
      // sheet-wide duplicates: a loan can have only one repo record, keep the first row
      const seenLoan = new Set();
      for (const r of results) {
        if (r.status !== 'ok') continue;
        if (seenLoan.has(r.loan_no)) { r.status = 'skipped'; r.reason = 'Loan repeated in sheet — first entry used'; } else seenLoan.add(r.loan_no);
      }
      const count = (k) => results.filter((r) => r.status === k).length;
      setReport({ grd, dry: dryRun, summary: { total: results.length, updates: results.filter((r) => r.status === 'ok' && r.action === 'update').length, ok: count('ok'), skipped: count('skipped'), failed: count('error') }, results, feNew: [...feNew], dealerNew: [...dealerNew], dealerGrd: [...dealerGrd] });
      if (!dryRun) onDone?.();
    } catch (err) { setError(err.message || 'Import failed'); }
    finally { setBusy(''); }
  }

  function downloadIssues() {
    const lines = ['Sheet Row,Loan No,Status,Reason', ...report.results.filter((r) => r.status !== 'ok')
      .map((r) => [r.row, r.loan_no, r.status, `"${String(r.reason).replace(/"/g, '""')}"`].join(','))];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    a.download = 'repo-import-issues.csv'; document.body.appendChild(a); a.click(); a.remove();
  }

  const issues = report ? report.results.filter((r) => r.status !== 'ok') : [];

  return <>
    <button type="button" className="admin-btn secondary" onClick={() => setOpen(true)}>⬆ Import Repo Sheet</button>
    {open && <div className="admin-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className="admin-modal" style={{ width: 'min(760px,96vw)' }}>
        <div className="admin-modal-head">
          <div><div className="admin-eyebrow">REPO · BULK IMPORT</div><h2>Import Repo Sheet</h2>
            <span className="muted">REPO_SHEET-2023-2024.xlsx → “REPO NEW” sheet. Preview runs first; nothing will be saved.</span></div>
          <button type="button" className="admin-btn secondary" onClick={close} disabled={!!busy}>✕</button>
        </div>

        <div style={{ display: 'grid', gap: 12 }}>
          <label className="admin-btn" style={{ cursor: busy ? 'wait' : 'pointer', justifySelf: 'start' }}>
            {busy === 'parsing' ? 'Reading…' : '📂 Choose Excel file'}
            <input type="file" accept=".xlsx" onChange={pickFile} disabled={!!busy} style={{ display: 'none' }} />
          </label>
          {fileName && <div className="muted">{fileName} — {rows.length} rows ready</div>}

          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={includeReleased} onChange={(e) => setIncludeReleased(e.target.checked)} disabled={!!busy} />
            Also import RELEASE / CLOSED rows (with Seized status)
          </label>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="admin-btn secondary" disabled={!rows.length || !!busy} onClick={() => run(true)}>🔍 Preview (no save)</button>
            <button type="button" className="admin-btn" disabled={!report?.dry || !report.summary.ok || !!busy} onClick={() => run(false)}>✓ Import {report?.dry ? `${report.summary.ok} rows` : ''}</button>
          </div>

          {busy && (busy === 'preview' || busy === 'import') && <div>
            <div style={{ height: 8, borderRadius: 6, background: 'var(--line,#3a3320)', overflow: 'hidden' }}><div style={{ width: `${progress}%`, height: '100%', background: 'var(--maroon,#ffc800)' }} /></div>
            <div className="muted" style={{ marginTop: 4 }}>{busy === 'preview' ? 'Checking' : 'Importing'}… {progress}%</div>
          </div>}

          {error && <div className="admin-alert error">⚠ {error}</div>}

          {report && <div>
            <div className={`admin-alert ${report.dry ? '' : 'success'}`}>
              {report.dry ? 'Preview: ' : '✓ Import complete: '}
              <b>{report.summary.ok}</b> {report.dry ? 'import/update honge' : 'imported/updated'} (sale detail update: <b>{report.summary.updates}</b>) · <b>{report.summary.skipped}</b> skipped · <b>{report.summary.failed}</b> failed (of {report.summary.total})
            </div>
            {report.grd.pending > 0 && <div className="muted" style={{ marginTop: 8 }}>
              🔁 GRD sale detail: <b>{report.grd.pending}</b> {report.dry ? 'bheji jayengi' : <>gaadi · {report.grd.ok} OK · {report.grd.failed} failed{report.grd.error ? ` — ${report.grd.error}` : ''}</>}
            </div>}
            {(report.feNew.length > 0 || report.dealerNew.length > 0 || report.dealerGrd.length > 0) && <div className="muted" style={{ marginTop: 8, lineHeight: 1.6 }}>
              {report.feNew.length > 0 && <div>👤 {report.dry ? 'Naye FE bante' : 'New FEs created'} (inactive): <b>{report.feNew.length}</b> — {report.feNew.slice(0, 30).join(', ')}{report.feNew.length > 30 ? '…' : ''}</div>}
              {report.dealerGrd.length > 0 && <div>🔗 GRD dealer se auto-link: <b>{report.dealerGrd.length}</b></div>}
              {report.dealerNew.length > 0 && <div>🏬 {report.dry ? 'New dealers to be created' : 'New dealers created'} (not matched with GRD): <b>{report.dealerNew.length}</b> — later merge into a GRD dealer via Manage Accounts → Dealers → “Merge Dealers”.</div>}
            </div>}
            {issues.length > 0 && <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '10px 0 6px' }}>
                <strong>Skipped / failed rows</strong><button type="button" className="admin-btn small secondary" onClick={downloadIssues}>⬇ CSV</button>
              </div>
              <div style={{ maxHeight: 240, overflow: 'auto' }}>
                <table className="admin-table"><thead><tr><th>Row</th><th>Loan</th><th>Status</th><th>Reason</th></tr></thead>
                  <tbody>{issues.slice(0, 300).map((r, i) => <tr key={i}><td>{r.row}</td><td>{r.loan_no || '—'}</td><td>{r.status}</td><td style={{ whiteSpace: 'normal' }}>{r.reason}</td></tr>)}</tbody></table>
                {issues.length > 300 && <div className="muted">The first 300 are shown — the rest are in the CSV.</div>}
              </div>
            </>}
          </div>}
        </div>
      </section>
    </div>}
  </>;
}
