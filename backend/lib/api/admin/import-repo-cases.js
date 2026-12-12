// POST /api/admin/import-repo-cases
// Bulk import of the historical REPO sheet (REPO NEW) into vehicle_repossessions.
//
// body: { rows: [...], dry_run?: boolean, include_released?: boolean }   (max 150 rows per call)
// - dry_run=true  -> validates + matches only, writes nothing (used for the preview step)
// - Each row is matched to an existing loan by Loan No (CHFxxxx), then by Ledger No.
// - Rows that cannot be matched, already have a repo, or are duplicates are skipped/failed with a reason.
// - Loan case_status is NOT changed. No GRD webhook is fired.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { resolveParkedDealer } from '../_lib/grd.js';
import { canonicalFeName } from '../_lib/repoFe.js';

const MAX_ROWS = 150;
const BLANKS = new Set(['', 'NA', 'N/A', 'NO', 'NIL', '-', '/', 'WITHOUT', 'WITHOUT BILLING', '#N/A', 'NONE']);
const BATTERY_TYPES = new Set(['LITHIUM', 'LEAD ACID', 'SMART', 'LOCAL']);
const NOT_A_DEALER = new Set(['FACTORY', 'CASH SALE', 'REFINANCE', 'RELEASE', 'SCRAP', 'CLOSED']);

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const upper = (v) => clean(v).toUpperCase();
const isBlank = (v) => BLANKS.has(upper(v));

function parseDate(v) {
  const s = clean(v);
  if (!s) return null;
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);                 // ISO from the browser
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);        // dd-mm-yyyy / dd/mm/yyyy (first date wins)
  if (!m) return null;
  let [, d, mo, y] = m; d = +d; mo = +mo; y = +y;
  if (y < 100) y += 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2015 || y > 2035) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const num = (v) => { const n = Number(String(v ?? '').replace(/[₹,\s]/g, '')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : null; };

const STATUS_MAP = {
  'REPO':      { resale: 'SEIZED', released: false },
  'CASH SALE': { resale: 'SOLD',   released: false },
  'REFINANCE': { resale: 'SOLD',   released: false },
  'SCRAP':     { resale: 'SOLD',   released: false },
  'RELEASE':   { resale: 'SEIZED', released: true },
  'CLOSED':    { resale: 'SEIZED', released: true },
};

export function parseRepoRow(raw) {
  const loanNo = (upper(raw.loan_no).match(/CHF\s*\d+/) || [''])[0].replace(/\s+/g, '');
  const ledger = (upper(raw.ledger_no).match(/ER\/\d+-\d+/) || [''])[0];
  const status = upper(raw.status);
  const batteryCompany = isBlank(raw.battery_company) ? '' : upper(raw.battery_company);
  const batteryType = isBlank(raw.battery_name) ? '' : upper(raw.battery_name).replace('LED ACID', 'LEAD ACID');
  // The sheet's battery columns are free text. Use the battery TYPE as the master name when it is a known type,
  // keep the raw company/maker text in remarks instead of creating dozens of junk battery masters.
  const batteryName = (batteryCompany || batteryType) ? (BATTERY_TYPES.has(batteryType) ? batteryType : 'OTHER') : '';
  const rcc = upper(raw.rc_charger);
  return {
    row: raw.row, loanNo, ledger, status,
    vehicleNo: isBlank(raw.vehicle_no) ? '' : upper(raw.vehicle_no),
    repoDate: parseDate(raw.repo_date), monthDate: parseDate(raw.month),
    model: isBlank(raw.model) ? null : clean(raw.model),
    colour: isBlank(raw.colour) ? null : clean(raw.colour),
    batteryName, batteryType, batteryCompany,
    rc: /\bRC\b/.test(rcc) && !/DEALER KE PASS/.test(rcc),
    charger: /CHARGER/.test(rcc),
    fe: upper(raw.repo_fe), branch: upper(raw.branch),
    slip: clean(raw.slip_no), customer: clean(raw.customer_name),
    loanAmt: num(raw.loan_amt), resaleDate: parseDate(raw.resale_date), resaleAmt: num(raw.resale_amt),
  };
}

function matchFe(feName, fes) {
  if (!feName) return null;
  const canon = canonicalFeName(feName);        // CHANNA / JAIPAL / PARDEEP / NEW PARDEEP ... -> one FE
  if (canon) { const hit = fes.filter((u) => upper(u.full_name) === canon); if (hit.length === 1) return hit[0]; }
  const tokens = feName.split(/[/,&+]| AND /).map((t) => t.trim()).filter(Boolean);
  for (const t of tokens) {
    const exact = fes.filter((u) => upper(u.full_name) === t);
    if (exact.length === 1) return exact[0];
    const first = fes.filter((u) => upper(u.full_name).split(' ')[0] === t.split(' ')[0]);
    if (first.length === 1) return first[0];
  }
  return null;
}

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  const session = requireAdminAuth(req, res);
  if (!session) return;

  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const dryRun = req.body?.dry_run === true;
  const includeReleased = req.body?.include_released === true;
  if (!rows.length) return sendError(res, 422, 'No rows supplied.');
  if (rows.length > MAX_ROWS) return sendError(res, 422, `Maximum ${MAX_ROWS} rows per request.`);

  try {
    const s = getSupabase();
    const parsed = rows.map(parseRepoRow);

    // ---- match loans: Loan No first, then Ledger No
    const loanNos = [...new Set(parsed.map((p) => p.loanNo).filter(Boolean))];
    const ledgers = [...new Set(parsed.map((p) => p.ledger).filter(Boolean))];
    const loanSel = 'id,loan_account_no,ledger_no,vehicle_no,application_status';
    const [byNo, byLedger] = await Promise.all([
      loanNos.length ? s.from('loan_applications').select(loanSel).in('loan_account_no', loanNos) : { data: [] },
      ledgers.length ? s.from('loan_applications').select(loanSel).in('ledger_no', ledgers).not('loan_account_no', 'is', null) : { data: [] },
    ]);
    const loanByNo = new Map((byNo.data || []).map((l) => [upper(l.loan_account_no), l]));
    const loansByLedger = new Map();
    for (const l of byLedger.data || []) {
      const k = upper(l.ledger_no); loansByLedger.set(k, [...(loansByLedger.get(k) || []), l]);
    }

    const matched = parsed.map((p) => loanByNo.get(p.loanNo) || ((loansByLedger.get(p.ledger) || []).length === 1 ? loansByLedger.get(p.ledger)[0] : null));
    const ids = [...new Set(matched.filter(Boolean).map((l) => l.id))];
    const { data: existing } = ids.length ? await s.from('vehicle_repossessions').select('loan_application_id').in('loan_application_id', ids) : { data: [] };
    const hasRepo = new Set((existing || []).map((r) => String(r.loan_application_id)));

    // ---- lookups (FE users, dealers, batteries, factory dealer)
    const [{ data: feUsers }, { data: dealers }, { data: batteries }] = await Promise.all([
      s.from('users').select('id,full_name').eq('role', 'field_executive').limit(2000),
      s.from('dealer_master').select('id,dealer_name').limit(5000),
      s.from('battery_master').select('id,battery_name'),
    ]);
    const dealerByName = new Map((dealers || []).map((d) => [upper(d.dealer_name), d.id]));
    const batteryByName = new Map((batteries || []).map((b) => [upper(b.battery_name), b.id]));
    const factory = await resolveParkedDealer(s, 'factory');

    const results = []; const toInsert = []; const seen = new Set();
    for (let i = 0; i < parsed.length; i += 1) {
      const p = parsed[i]; const loan = matched[i];
      const fail = (status, reason) => results.push({ row: p.row, loan_no: p.loanNo || p.ledger || '', status, reason });
      const st = STATUS_MAP[p.status];
      if (!st) { fail('error', `Unknown STATUS "${p.status || 'blank'}"`); continue; }
      if (st.released && !includeReleased) { fail('skipped', `${p.status} row (released/closed) — not imported`); continue; }
      if (!loan) { fail('error', 'Loan not found in system (check Loan No / Ledger No)'); continue; }
      if (hasRepo.has(String(loan.id))) { fail('skipped', 'Repo already exists for this loan'); continue; }
      if (seen.has(loan.id)) { fail('skipped', 'Loan repeated in sheet — first entry used'); continue; }
      const repoDate = p.repoDate || p.monthDate;
      if (!repoDate) { fail('error', 'Repo date missing/invalid'); continue; }
      seen.add(loan.id);

      const fe = matchFe(p.fe, feUsers || []);
      const branchDealerId = p.branch && !NOT_A_DEALER.has(p.branch) ? dealerByName.get(p.branch) : null;
      let batteryId = null;
      if (p.batteryName) {
        batteryId = batteryByName.get(p.batteryCompany) || batteryByName.get(p.batteryName) || null;
        if (!batteryId && !dryRun) {
          const { data: nb, error: nbErr } = await s.from('battery_master').insert({ battery_name: p.batteryName }).select('id').maybeSingle();
          if (nbErr) { const { data: again } = await s.from('battery_master').select('id').eq('battery_name', p.batteryName).maybeSingle(); batteryId = again?.id || null; }
          else batteryId = nb?.id || null;
          if (batteryId) batteryByName.set(p.batteryName, batteryId);
        }
      }
      const batteryOn = !!p.batteryName && (dryRun || !!batteryId);
      const remarks = [
        'Imported from REPO sheet 2023-24', `Sheet status: ${p.status}`, p.slip && `Factory slip: ${p.slip}`,
        p.fe && `Repo FE: ${p.fe}${fe ? '' : ' (not matched, set to importing admin)'}`,
        p.branch && `Branch: ${p.branch}`, (p.batteryCompany || p.batteryType) && `Battery (sheet): ${[p.batteryCompany, p.batteryType].filter(Boolean).join(' / ')}`,
        !p.repoDate && 'Repo date taken from sheet month',
      ].filter(Boolean).join(' · ').slice(0, 480);

      toInsert.push({ row: p.row, loan_no: loan.loan_account_no, rec: {
        loan_application_id: loan.id, repo_date: repoDate, repo_time: '00:00',
        seized_by_fe_id: fe?.id || session.user_id,
        vehicle_no: p.vehicleNo || upper(loan.vehicle_no) || 'NA',
        battery_available: batteryOn, battery_no: batteryOn ? 'NOT RECORDED' : null, battery_master_id: batteryOn ? batteryId : null,
        rc_available: p.rc, charger_available: p.charger,
        parked_dealer_id: branchDealerId || factory.id, remarks,
        resale_status: st.resale, model_name: p.model, colour: p.colour,
        ...(st.resale === 'SOLD' ? { sold_date: p.resaleDate, sold_amount: p.resaleAmt, sold_loan_amount: p.loanAmt, sold_ledger_no: p.ledger || null, sold_customer_name: p.customer || null } : {}),
      } });
    }

    if (dryRun) {
      toInsert.forEach((t) => results.push({ row: t.row, loan_no: t.loan_no, status: 'ok', reason: '' }));
    } else if (toInsert.length) {
      const { error: bulkErr } = await s.from('vehicle_repossessions').insert(toInsert.map((t) => t.rec));
      if (!bulkErr) toInsert.forEach((t) => results.push({ row: t.row, loan_no: t.loan_no, status: 'ok', reason: '' }));
      else for (const t of toInsert) {            // isolate the bad row(s)
        const { error } = await s.from('vehicle_repossessions').insert(t.rec);
        results.push({ row: t.row, loan_no: t.loan_no, status: error ? 'error' : 'ok', reason: error ? (error.code === '23505' ? 'Repo already exists for this loan' : error.message) : '' });
      }
    }

    results.sort((a, b) => a.row - b.row);
    const count = (k) => results.filter((r) => r.status === k).length;
    return res.status(200).json({ success: true, dry_run: dryRun, summary: { total: results.length, ok: count('ok'), skipped: count('skipped'), failed: count('error') }, results });
  } catch (err) {
    console.error('[admin/import-repo-cases]', err);
    return sendError(res, 500, err.message || 'Repo import failed.');
  }
}
