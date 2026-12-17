// Run with: node --test tests/cibil-snapshot.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekAsOnDate, computeSnapshot, openedOn } from '../lib/api/_lib/cibilSnapshot.js';

test('week cut-off dates', () => {
  assert.equal(weekAsOnDate('2026-11', 1), '2026-11-09');
  assert.equal(weekAsOnDate('2026-11', 2), '2026-11-16');
  assert.equal(weekAsOnDate('2026-11', 3), '2026-11-23');
  assert.equal(weekAsOnDate('2026-11', 4), '2026-11-30');
  assert.equal(weekAsOnDate('2026-12', 4), '2026-12-31');
  assert.equal(weekAsOnDate('2028-02', 4), '2028-02-29');
  assert.equal(weekAsOnDate('2026-13', 1), null);
  assert.equal(weekAsOnDate('2026-11', 5), null);
});

const emis = [1, 2, 3, 4].map((n) => ({
  emi_no: n, due_date: `2026-0${n + 4}-05`, emi_amount: 1000, principal_amount: 800, paid_amount: 0,
}));

test('balance, overdue and DPD are as on the given date, not today', () => {
  const receipts = [{ receipt_date: '2026-05-06', amount: 1000 }, { receipt_date: '2026-08-01', amount: 3000 }];
  // As on 2026-07-20: 1 receipt counted, EMI 2 (June 5) and EMI 3 (July 5) unpaid.
  const a = computeSnapshot({ asOn: '2026-07-20', emis, receipts });
  assert.equal(a.amtOverdue, 2000);
  assert.equal(a.dpd, 45); // 5 Jun -> 20 Jul
  assert.equal(a.currentBalance, 2400); // 3 EMIs left x 800
  assert.equal(a.lastPaymentDate, '2026-05-06');
  assert.equal(a.closedDate, '');
  // As on 2026-08-31 the August receipt is counted: everything paid.
  const b = computeSnapshot({ asOn: '2026-08-31', emis, receipts });
  assert.equal(b.amtOverdue, 0);
  assert.equal(b.dpd, 0);
  assert.equal(b.currentBalance, 0);
  assert.equal(b.closedDate, '2026-08-01');
});

test('charge receipts do not reduce EMI balance; no schedule is flagged', () => {
  const s = computeSnapshot({ asOn: '2026-07-20', emis, receipts: [{ receipt_date: '2026-05-06', amount: 500, applies_to: 'charges' }] });
  assert.equal(s.amtOverdue, 3000);
  assert.equal(computeSnapshot({ asOn: '2026-07-20', emis: [], receipts: [] }).hasSchedule, false);
});

test('loan opened after the date is not reportable', () => {
  assert.equal(openedOn({ disbursement_date: '2026-11-12' }), '2026-11-12');
  assert.ok(openedOn({ submitted_at: '2026-03-10T00:00:00Z' }) <= '2026-11-09');
});
