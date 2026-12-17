// lib/api/_lib/cibilSnapshot.js
//
// Point-in-time ("as on") loan figures for the weekly CIBIL/TransUnion files.
// Nothing here reads the DB: callers pass the EMI rows and receipts of ONE loan.
// Only receipts dated <= asOn are counted, so a file for an older date can be
// rebuilt next month and still shows the balance / overdue / DPD of that day.
import { allocateReceipts, sumReceipts } from './emiAllocation.js';

const r2 = (n) => Math.round(n * 100) / 100;
const day = (v) => (v ? String(v).slice(0, 10) : '');

// Weekly cut-offs: 1-9, 10-16, 17-23, 24-month end. Date Reported = last day of the range.
const WEEK_END_DAYS = { 1: 9, 2: 16, 3: 23 };

// month 'YYYY-MM', week 1..4 -> 'YYYY-MM-DD'
export function weekAsOnDate(month, week) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  const w = Number(week);
  if (!m || ![1, 2, 3, 4].includes(w)) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  const d = w === 4 ? new Date(Date.UTC(y, mo, 0)).getUTCDate() : WEEK_END_DAYS[w];
  return `${m[1]}-${m[2]}-${String(d).padStart(2, '0')}`;
}

// ---- Reporting calendar (RBI Credit Information Reporting Directions, eff. 01-Jul-2026) ----
// Reference dates: 9th, 16th, 23rd and month-end.
//  - Month-end (ME)  = FULL file (all active accounts + accounts closed since last reference date), due by the 5th of next month.
//  - 9th/16th/23rd (W1/W2/W3) = INCREMENTAL file only, due within 4 calendar days of the reference date.
const CYCLE_META = {
  W1: { week: 1, kind: 'incremental', dueAfterDays: 4, label: 'Week 1 (9th)' },
  W2: { week: 2, kind: 'incremental', dueAfterDays: 4, label: 'Week 2 (16th)' },
  W3: { week: 3, kind: 'incremental', dueAfterDays: 4, label: 'Week 3 (23rd)' },
  ME: { week: 4, kind: 'full', label: 'Month End (full file)' },
};

const addDays = (isoDay, n) => new Date(Date.parse(`${isoDay}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function cycleCodeForWeek(week) {
  return Number(week) === 4 ? 'ME' : `W${Number(week)}`;
}

export function weekForCycle(code) {
  return CYCLE_META[String(code || '').toUpperCase()]?.week || null;
}

// Previous reference date of a cycle (W1 -> last day of previous month, W2 -> 9th, ...).
export function prevReferenceDate(month, week) {
  const w = Number(week);
  if (w === 1) {
    const [y, m] = String(month).split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1, 0)); // last day of previous month
    return d.toISOString().slice(0, 10);
  }
  return weekAsOnDate(month, w - 1);
}

// All 4 cycles of a month with reference date, file kind, due date and status as of `today` (YYYY-MM-DD).
export function monthCycles(month, today) {
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) return null;
  const [y, m] = month.split('-').map(Number);
  if (m < 1 || m > 12) return null;
  return [1, 2, 3, 4].map((week) => {
    const code = cycleCodeForWeek(week);
    const meta = CYCLE_META[code];
    const asOn = weekAsOnDate(month, week);
    const prev = prevReferenceDate(month, week);
    let dueBy;
    if (code === 'ME') dueBy = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-05`;
    else dueBy = addDays(asOn, meta.dueAfterDays);
    let status;
    if (today < asOn) status = 'upcoming'; // reference date not reached yet - cannot be generated
    else if (today <= dueBy) status = 'due'; // generate & upload now
    else status = 'past'; // window over (can still be regenerated for re-submission)
    return {
      cycle: code, week, label: meta.label, kind: meta.kind,
      referenceDate: asOn, windowFrom: addDays(prev, 1), dueBy, status,
    };
  });
}

const daysBetween = (fromDay, toDay) =>
  Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86400000);

// Loan is reportable in a snapshot only if it was already open on asOn.
export function openedOn(application) {
  return day(application.disbursement_date) || day(application.submitted_at) || day(application.created_at);
}

export function computeSnapshot({ asOn, emis, receipts }) {
  const list = emis || [];
  const paidReceipts = (receipts || []).filter((r) => day(r.receipt_date) <= asOn);
  const receiptsPaid = sumReceipts(paidReceipts);
  // Legacy EMIs paid before receipts existed: count only those paid on/before asOn.
  const legacyPaid = list.reduce((n, e) => (e.paid_date && day(e.paid_date) <= asOn ? n + Number(e.paid_amount || 0) : n), 0);

  const lastReceipt = paidReceipts.filter((r) => r.applies_to !== 'charges').map((r) => day(r.receipt_date)).sort().pop() || '';
  const lastLegacy = list.filter((e) => e.paid_date && day(e.paid_date) <= asOn).map((e) => day(e.paid_date)).sort().pop() || '';
  const lastPaymentDate = [lastReceipt, lastLegacy].sort().pop() || '';

  if (!list.length) return { hasSchedule: false, lastPaymentDate };

  const allocated = allocateReceipts(list.map((e) => ({ ...e, paid_amount: 0 })), Math.max(receiptsPaid, legacyPaid));

  let overdue = 0;
  let firstUnpaidDue = '';
  let balance = 0;
  let allPaid = true;
  for (const e of allocated) {
    const due = Number(e.emi_amount || 0);
    const rem = Math.max(0, due - Number(e.paid_amount || 0));
    if (rem > 0.5) allPaid = false;
    if (day(e.due_date) <= asOn && rem > 0.5) {
      overdue += rem;
      if (!firstUnpaidDue || day(e.due_date) < firstUnpaidDue) firstUnpaidDue = day(e.due_date);
    }
    const principal = Number(e.principal_amount || 0) > 0 ? Number(e.principal_amount) : due;
    balance += due > 0 ? principal * (rem / due) : 0;
  }

  return {
    hasSchedule: true,
    currentBalance: allPaid ? 0 : Math.round(balance),
    amtOverdue: Math.round(overdue),
    dpd: overdue > 0.5 && firstUnpaidDue ? Math.max(0, daysBetween(firstUnpaidDue, asOn)) : 0,
    lastPaymentDate,
    closedDate: allPaid ? lastPaymentDate : '',
  };
}

// Incremental accounts for W1/W2/W3 files (RBI: opened, closed, borrower-initiated change/repayment,
// or interest/instalment overdue (incl. DPD change) since the previous reference date).
// Pure: pass the loan, its snapshot as on asOn and the receipts of the loan.
export function isIncrementalAccount({ application, snapshot, receipts, prevRef, asOn }) {
  const opened = openedOn(application);
  if (opened && opened > prevRef && opened <= asOn) return true; // new account
  if (!snapshot || !snapshot.hasSchedule) return false;
  if (snapshot.closedDate && day(snapshot.closedDate) > prevRef) return true; // relationship ended in window
  if (snapshot.amtOverdue > 0) return true; // overdue / DPD accounts are always reported
  return (receipts || []).some((r) => day(r.receipt_date) > prevRef && day(r.receipt_date) <= asOn); // repayment in window
}

// Full (month-end) file keeps all active accounts + those closed since the last reference date.
export function isInFullFile({ snapshot, prevRef }) {
  if (!snapshot || !snapshot.hasSchedule) return true;
  return !(snapshot.closedDate && day(snapshot.closedDate) <= prevRef);
}
