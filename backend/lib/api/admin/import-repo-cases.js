// POST /api/admin/import-repo-cases
// Bulk import of the historical REPO sheet (REPO NEW) into vehicle_repossessions.
//
// body: { rows: [...], dry_run?: boolean, include_released?: boolean }   (max 150 rows per call)
// - dry_run=true  -> validates + matches only, writes nothing (used for the preview step)
// - Each row is matched to an existing loan by Loan No (CHFxxxx), then by Ledger No.
// - Rows that cannot be matched or are duplicates are skipped/failed with a reason.
// - If the repo already exists and the sheet row is sold, only its missing SALE DETAIL is filled in.
//   Entries with a GRD DO no. and "Available for Sale" vehicles are left untouched.
// - Loan case_status is NOT changed. After a real import, sold rows are sent to GRD (/api/repo-sale-webhook).
// - REPO FE: matched to a Field Executive by canonical name; a name that does not exist yet is CREATED (inactive FE account).
// - BRANCH: matched to a dealer (dealer master / merge alias / GRD dealer with the same name); otherwise a local dealer is created
//   (code IMP-...) which admin can later merge into the real GRD dealer (Merge Dealers).
// - Sheet fields are stored as columns: sheet_status, repo_fe_name, factory_slip_no, branch_name.
// - CASH SALE / REFINANCE / SCRAP rows are SOLD. REFINANCE keeps refinance_ledger_no (new ledger) for admin to fill.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { resolveParkedDealer, fetchGrdMasters, resolveGrdDealer, sendRepoSaleWebhook } from '../_lib/grd.js';
import { canonicalFeName, createInactiveFe, titleCase } from '../_lib/repoFe.js';

const MAX_ROWS = 150;
const BLANKS = new Set(['', 'NA', 'N/A', 'NO', 'NIL', '-', '/', 'WITHOUT', 'WITHOUT BILLING', '#N/A', 'NONE']);
const BATTERY_TYPES = new Set(['LITHIUM', 'LEAD ACID', 'SMART', 'LOCAL']);
const NOT_A_DEALER = new Set(['FACTORY', 'CASH SALE', 'REFINANCE', 'RELEASE', 'SCRAP', 'CLOSED']);

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const normName = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const slug = (v) => normName(v).replace(/ /g, '-').slice(0, 40);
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

// Some cells hold the sale as text: "CASH SALE ( 41000/- RCPT NO- 50633 SALE CUSTOMER NAME- MUNESH)"
function parseSaleNote(...cells) {
  const text = cells.map(clean).find((t) => /SALE CUSTOMER NAME/i.test(t)) || '';
  return {
    buyer: (text.match(/SALE CUSTOMER NAME\s*[-:]?\s*([^)]+)/i)?.[1] || '').trim(),
    amount: num(text.match(/(\d[\d,]*)\s*\/-/)?.[1]),
  };
}

export function parseRepoRow(raw) {
  const note = parseSaleNote(raw.sale_note, raw.resale_date, raw.resale_amt);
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
    fe: upper(raw.repo_fe), feCanon: canonicalFeName(raw.repo_fe), branch: isBlank(raw.branch) ? '' : upper(raw.branch),
    slip: clean(raw.slip_no), customer: clean(raw.customer_name),
    loanAmt: num(raw.loan_amt), resaleDate: parseDate(raw.resale_date), resaleAmt: num(raw.resale_amt) ?? note.amount, buyer: clean(raw.sale_customer) || note.buyer,
    newLoan: num(raw.new_loan_amt), newLedger: upper(raw.new_ledger), doNo: clean(raw.do_no),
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
    const { data: existing, error: exErr } = ids.length
      ? await s.from('vehicle_repossessions').select('id,loan_application_id,resale_status,sheet_status,sold_customer_name,sold_date,sold_amount,sold_loan_amount,sold_ledger_no,sold_do_no').in('loan_application_id', ids)
      : { data: [] };
    if (exErr) throw new Error(exErr.message);
    const repoByLoan = new Map((existing || []).map((r) => [String(r.loan_application_id), r]));

    // ---- lookups (FE users, dealers, batteries, factory dealer)
    const [{ data: feUsers }, { data: dealers }, { data: batteries }] = await Promise.all([
      s.from('users').select('id,full_name').eq('role', 'field_executive').limit(2000),
      s.from('dealer_master').select('id,dealer_name').limit(5000),
      s.from('battery_master').select('id,battery_name'),
    ]);
    const dealerByName = new Map((dealers || []).map((d) => [normName(d.dealer_name), d.id]));
    const { data: aliasRows } = await s.from('dealer_name_alias').select('alias,dealer_id');   // table missing => ignored
    const aliasByName = new Map((aliasRows || []).map((a) => [a.alias, a.dealer_id]));
    let grdMasters = null;
    try { grdMasters = await fetchGrdMasters(); } catch { /* GRD bridge down: fall back to local dealers only */ }
    const grdByName = new Map(((grdMasters?.dealers) || []).map((d) => [normName(d.name), d]));
    const feByCanon = new Map();
    for (const u of feUsers || []) { const k = upper(u.full_name); if (k && !feByCanon.has(k)) feByCanon.set(k, u); }
    const created = { fes: new Set(), dealers: new Set(), grdLinked: new Set() };
    const dealerCache = new Map();
    async function resolveBranchDealer(branch) {
      const n = normName(branch);
      if (dealerCache.has(n)) return dealerCache.get(n);
      let id = aliasByName.get(n) || dealerByName.get(n) || null;
      if (!id) {
        const g = grdByName.get(n);
        if (g) {
          created.grdLinked.add(n);
          if (!dryRun) { const row = await resolveGrdDealer(s, g.id, grdMasters); id = row?.id || null; }
        }
      }
      if (!id) {
        created.dealers.add(titleCase(branch));
        if (!dryRun) {
          const rec = { dealer_name: titleCase(branch), dealer_code: `IMP-${slug(branch)}`, is_active: true };
          const { data: nd, error: ne } = await s.from('dealer_master').insert(rec).select('id').maybeSingle();
          if (ne) { const { data: again } = await s.from('dealer_master').select('id').eq('dealer_code', rec.dealer_code).maybeSingle(); id = again?.id || null; }
          else id = nd?.id || null;
        }
      }
      if (id) { dealerByName.set(n, id); dealerCache.set(n, id); }
      else if (!dryRun) dealerCache.set(n, null);
      return id;
    }
    const batteryByName = new Map((batteries || []).map((b) => [upper(b.battery_name), b.id]));
    const factory = await resolveParkedDealer(s, 'factory');

    const results = []; const toInsert = []; const toUpdate = []; const seen = new Set(); const forGrd = new Map();   // loan id -> sheet row
    for (let i = 0; i < parsed.length; i += 1) {
      const p = parsed[i]; const loan = matched[i];
      const fail = (status, reason) => results.push({ row: p.row, loan_no: p.loanNo || p.ledger || '', status, reason });
      const st = STATUS_MAP[p.status];
      if (!st) { fail('error', `Unknown STATUS "${p.status || 'blank'}"`); continue; }
      if (st.released && !includeReleased) { fail('skipped', `${p.status} row (released/closed) — not imported`); continue; }
      if (!loan) { fail('error', 'Loan not found in system (check Loan No / Ledger No)'); continue; }
      if (seen.has(loan.id)) { fail('skipped', 'Loan repeated in sheet — first entry used'); continue; }
      const old = repoByLoan.get(String(loan.id));
      if (old) {
        if (st.resale !== 'SOLD') { fail('skipped', 'Repo already exists for this loan'); continue; }
        if (clean(old.sold_do_no)) { fail('skipped', 'Sale already entered from GRD (DO no. present) — not changed'); continue; }
        const oldStatus = upper(old.resale_status) || 'SEIZED';
        if (oldStatus === 'AVAILABLE_FOR_SALE') { fail('skipped', 'Vehicle is Available for Sale (GRD stock) — enter this sale from GRD'); continue; }

        // fill blanks only; never overwrite an existing value
        const patch = {};
        if (oldStatus !== 'SOLD') patch.resale_status = 'SOLD';
        if (upper(old.sheet_status) !== p.status) patch.sheet_status = p.status;
        if (!old.sold_date && p.resaleDate) patch.sold_date = p.resaleDate;
        if (!Number(old.sold_amount) && p.resaleAmt) patch.sold_amount = p.resaleAmt;
        // the first import stored the old borrower as buyer: replace it when the sheet names the real buyer
        const oldName = upper(old.sold_customer_name);
        if (p.buyer && oldName !== upper(p.buyer) && (!oldName || oldName === upper(p.customer))) patch.sold_customer_name = p.buyer;
        // new loan / ledger columns: the first import had copied the OLD loan values here
        const oldLoan = Number(old.sold_loan_amount || 0);
        if (p.newLoan != null && oldLoan !== p.newLoan && (!oldLoan || oldLoan === p.loanAmt)) patch.sold_loan_amount = p.newLoan;
        const oldLed = upper(old.sold_ledger_no);
        if (p.newLedger && oldLed !== p.newLedger && (!oldLed || oldLed === p.ledger)) patch.sold_ledger_no = p.newLedger;
        if (p.doNo) patch.sold_do_no = p.doNo;
        seen.add(loan.id); forGrd.set(loan.id, p);   // sent to GRD even when CHFPL already has everything
        toUpdate.push({ row: p.row, loan_no: loan.loan_account_no, id: old.id, patch });
        continue;
      }
      const repoDate = p.repoDate || p.monthDate;
      if (!repoDate) { fail('error', 'Repo date missing/invalid'); continue; }
      seen.add(loan.id);
      if (st.resale === 'SOLD') forGrd.set(loan.id, p);

      let fe = p.feCanon ? feByCanon.get(p.feCanon) : null;
      if (!fe && p.feCanon) {
        created.fes.add(titleCase(p.feCanon));
        if (!dryRun) { fe = await createInactiveFe(s, p.feCanon); feByCanon.set(p.feCanon, fe); }
      }
      const branchDealerId = p.branch && !NOT_A_DEALER.has(p.branch) ? await resolveBranchDealer(p.branch) : null;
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
        'Imported from REPO sheet 2023-24', `Sheet status: ${p.status}`,
        !p.feCanon && `Repo FE "${p.fe || '-'}" is not a person — set to importing admin`,
        (p.batteryCompany || p.batteryType) && `Battery (sheet): ${[p.batteryCompany, p.batteryType].filter(Boolean).join(' / ')}`,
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
        sheet_status: p.status, repo_fe_name: p.fe || null, factory_slip_no: p.slip || null, branch_name: p.branch || null,
        ...(st.resale === 'SOLD' ? { sold_date: p.resaleDate, sold_amount: p.resaleAmt, sold_loan_amount: p.newLoan ?? p.loanAmt, sold_ledger_no: p.newLedger || (p.status === 'REFINANCE' ? null : (p.ledger || null)), sold_customer_name: p.buyer || p.customer || null, sold_do_no: p.doNo || null } : {}),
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

    for (const t of toUpdate) {
      let error = null;
      if (!dryRun && Object.keys(t.patch).length) ({ error } = await s.from('vehicle_repossessions').update(t.patch).eq('id', t.id));
      results.push({ row: t.row, loan_no: t.loan_no, action: 'update', status: error ? 'error' : 'ok', reason: error ? error.message : '' });
    }

    // send sale detail to GRD (only the real buyer / new loan from the sheet, never the old borrower)
    const grd = { pending: forGrd.size, ok: 0, failed: 0, error: '' };
    if (!dryRun && forGrd.size) {
      try {
        const { data: saved, error: se } = await s.from('vehicle_repossessions')
          .select('id,loan_application_id,vehicle_no,model_name,colour,repo_date,sold_date,sold_amount,dealer_master(dealer_name,dealer_code,grd_dealer_id)')
          .in('loan_application_id', [...forGrd.keys()]).eq('resale_status', 'SOLD');
        if (se) throw new Error(se.message);
        const vehicles = (saved || []).map((r) => {
          const p = forGrd.get(r.loan_application_id);
          return {
            id: r.id, vehicle_no: r.vehicle_no, model_name: r.model_name, colour: r.colour, repo_date: r.repo_date,
            dealer_name: r.dealer_master?.dealer_name || '', dealer_code: r.dealer_master?.dealer_code || '', grd_dealer_id: r.dealer_master?.grd_dealer_id || null,
            sale: { customer_name: p?.buyer || '', sale_date: r.sold_date || '', sale_amount: Number(r.sold_amount || 0), loan_amount: p?.newLoan || 0, ledger_no: p?.newLedger || '', do_number: p?.doNo || '' },
          };
        });
        const out = await sendRepoSaleWebhook(vehicles);
        grd.ok = out.filter((x) => x.ok).length;
        grd.failed = out.length - grd.ok;
        grd.error = out.find((x) => !x.ok)?.error || '';
      } catch (e) { grd.failed = forGrd.size; grd.error = e.message || 'GRD sync failed'; }
    }

    results.sort((a, b) => a.row - b.row);
    const count = (k) => results.filter((r) => r.status === k).length;
    return res.status(200).json({ success: true, grd, dry_run: dryRun, summary: { total: results.length, ok: count('ok'), skipped: count('skipped'), failed: count('error') },
      created_fes: [...created.fes], created_dealers: [...created.dealers], linked_grd_dealers: [...created.grdLinked], results });
  } catch (err) {
    console.error('[admin/import-repo-cases]', err);
    return sendError(res, 500, err.message || 'Repo import failed.');
  }
}
