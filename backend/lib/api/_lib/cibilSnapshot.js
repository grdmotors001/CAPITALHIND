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
