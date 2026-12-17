import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { buildTudfRows, buildExportFilename } from '../_lib/cibilExport.js';
import { buildCibilWorkbook } from '../_lib/cibilWorkbook.js';
import { fetchByIds } from '../_lib/fetchAllRows.js';
import {
  weekAsOnDate, openedOn, computeSnapshot, monthCycles, weekForCycle, cycleCodeForWeek,
  prevReferenceDate, isIncrementalAccount, isInFullFile,
} from '../_lib/cibilSnapshot.js';

// Applications in these statuses are considered "live" loan accounts worth
// reporting to the bureau. Adjust to match your actual reporting policy.
const REPORTABLE_STATUSES = ['submitted', 'fi_pending', 'fi_done', 'approved', 'sanctioned', 'disbursed'];

function toDDMMYYYY(input) {
  // Accepts 'YYYY-MM-DD' (native <input type="date">) or already-formatted 'DDMMYYYY'.
  if (/^\d{8}$/.test(input)) return input;
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}${mm}${d.getFullYear()}`;
}

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;

  const admin = requireAdminAuth(req, res);
  if (!admin) return;

  try {
    const body = req.body || {};
    const todayISO = new Date(Date.now() + 19800000).toISOString().slice(0, 10); // IST date

    // Which files can be downloaded when: POST { action: 'schedule', month: 'YYYY-MM' }
    if (body.action === 'schedule') {
      const cycles = monthCycles(body.month || todayISO.slice(0, 7), todayISO);
      if (!cycles) return sendError(res, 422, 'month must be YYYY-MM');
      return res.status(200).json({ month: body.month || todayISO.slice(0, 7), today: todayISO, cycles });
    }

    const { asOnDate: rawAsOn, dealerId, month } = body;
    // `cycle` (W1/W2/W3/ME) is the friendly form of `week` (1..4).
    const week = body.week !== undefined ? body.week : (body.cycle ? weekForCycle(body.cycle) : undefined);

    // Weekly mode: { month: 'YYYY-MM', week: 1..4 } -> Date Reported = last day of that week's range
    // (1-9, 10-16, 17-23, 24-month end). Figures are rebuilt "as on" that date.
    const weekly = month !== undefined || week !== undefined;
    const cycleCode = weekly ? cycleCodeForWeek(week) : null;
    let asOnDate = rawAsOn;
    if (weekly) {
      asOnDate = weekAsOnDate(month, week);
      if (!asOnDate) return sendError(res, 422, 'month (YYYY-MM) and cycle (W1/W2/W3/ME) are required');
      // A cycle cannot be generated before its reference date - the figures would not exist yet.
      if (asOnDate > todayISO) return sendError(res, 422, `The reference date for ${cycleCode} (${asOnDate}) has not arrived yet.`);
    }

    if (!asOnDate) {
      return sendError(res, 422, 'asOnDate is required (the date this export is "as on")');
    }

    const asOnDateDDMMYYYY = toDDMMYYYY(asOnDate);
    if (!asOnDateDDMMYYYY) {
      return sendError(res, 422, 'asOnDate must be a valid date');
    }

    const supabase = getSupabase();

    // Only loans with CIBIL = Yes. Fetched in small keyset pages (id > last id) so each query stays fast
    // and never hits the database statement timeout.
    const applications = [];
    const PAGE = 200;
    for (let lastId = 0; ; ) {
      let query = supabase
        .from('loan_applications')
        .select(
          `
          id, application_no, loan_account_no, loan_amount_requested, submitted_at, created_at, application_status, disbursement_date, case_status,
          customer:customer_profiles(full_name, dob, gender, pan, aadhaar_enc, phone, email, address, state, pincode, occupation, monthly_income),
          dealer:dealer_master(dealer_name, dealer_code),
          guarantors:guarantor_details(full_name, phone, address, pan, aadhaar_enc)
        `
        )
        .in('application_status', REPORTABLE_STATUSES)
        .eq('cibil_report', true)
        .gt('id', lastId)
        .order('id', { ascending: true })
        .limit(PAGE);
      if (dealerId) query = query.eq('dealer_id', dealerId);
      const { data, error } = await query;
      if (error) {
        console.error('[admin/export-cibil]', error.message);
        return sendError(res, 500, 'Failed to load loan applications for export.');
      }
      applications.push(...(data || []));
      if (!data || data.length < PAGE) break;
      lastId = data[data.length - 1].id;
    }

    // Weekly mode: only loans already open on asOnDate, and not written off.
    let reportable = applications;
    let snapshots = null;
    if (weekly) {
      const asOn = asOnDate.length === 8 ? `${asOnDate.slice(4)}-${asOnDate.slice(2, 4)}-${asOnDate.slice(0, 2)}` : asOnDate;
      reportable = applications.filter((a) => a.case_status !== 'written_off' && openedOn(a) && openedOn(a) <= asOn);
    }

    if (!reportable || reportable.length === 0) {
      return sendError(res, 404, 'No reportable loan applications found for export.');
    }

    if (weekly) {
      const ids = reportable.map((a) => a.id);
      const emis = await fetchByIds(ids, (c) => supabase.from('emi_schedule')
        .select('loan_application_id, emi_no, due_date, emi_amount, principal_amount, paid_amount, paid_date').in('loan_application_id', c).order('id'));
      const receipts = await fetchByIds(ids, (c) => supabase.from('loan_receipts')
        .select('loan_application_id, receipt_date, amount, applies_to').in('loan_application_id', c).lte('receipt_date', asOnDate).order('id'));
      const emisBy = new Map();
      const recBy = new Map();
      emis.forEach((e) => { (emisBy.get(e.loan_application_id) || emisBy.set(e.loan_application_id, []).get(e.loan_application_id)).push(e); });
      receipts.forEach((r) => { (recBy.get(r.loan_application_id) || recBy.set(r.loan_application_id, []).get(r.loan_application_id)).push(r); });
      snapshots = new Map(reportable.map((a) => [a.id, computeSnapshot({ asOn: asOnDate, emis: emisBy.get(a.id), receipts: recBy.get(a.id) })]));
      // W1-W3 = incremental file only; ME = full file (RBI reporting directions).
      const prevRef = prevReferenceDate(month, week);
      const recBy2 = recBy;
      reportable = reportable.filter((a) => (cycleCode === 'ME'
        ? isInFullFile({ snapshot: snapshots.get(a.id), prevRef })
        : isIncrementalAccount({ application: a, snapshot: snapshots.get(a.id), receipts: recBy2.get(a.id), prevRef, asOn: asOnDate })));
      res.setHeader('X-Cibil-File-Kind', cycleCode === 'ME' ? 'full' : 'incremental');
      const noSchedule = [...snapshots.values()].filter((x) => !x.hasSchedule).length;
      if (noSchedule) res.setHeader('X-Cibil-No-Schedule', String(noSchedule));
    }

    if (!reportable.length) return sendError(res, 404, 'No reportable accounts found for this cycle.');
    console.info('[admin/export-cibil] export by user', admin?.user_id, 'loans', reportable.length);
    const rows = buildTudfRows(reportable, asOnDateDDMMYYYY, snapshots);
    const workbook = buildCibilWorkbook({ rows, asOnDateDDMMYYYY, cycleId: cycleCode });
    const buffer = await workbook.xlsx.writeBuffer();
    const filename = buildExportFilename({ asOnDateDDMMYYYY, cycleCode });

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(Buffer.from(buffer));
  } catch (err) {
    console.error('[admin/export-cibil] unhandled', err);
    return sendError(res, 500, 'Export failed. Please try again.');
  }
}
