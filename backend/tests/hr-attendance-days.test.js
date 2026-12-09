import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAttendanceDays, summarizeDays } from '../lib/api/_lib/hrAttendance.js';

const employee = { department: 'HR', location: 'Keshavpur', joining_date: '2026-12-01' };
const off = { weekly_off: [{ department: '*', days: '0' }], holidays: [{ holiday_date: '2026-12-25', name: 'Christmas', location: '' }] };

test('classifies present, late, half day, absent, weekly off, holiday and pending', () => {
  const attendance = [
    { work_date: '2026-12-01', status: 'Present', late_minutes: 0, first_in: '2026-12-01T04:00:00Z' },
    { work_date: '2026-12-02', status: 'Present', late_minutes: 25 },
    { work_date: '2026-12-03', status: 'Half Day', late_minutes: 0 },
    { work_date: '2026-12-04', status: 'Present', late_minutes: 0 },
    { work_date: '2026-12-07', status: 'Present', late_minutes: 0 },
    { work_date: '2026-12-08', status: 'Present', late_minutes: 0 },
  ];
  const days = buildAttendanceDays({ month: '2026-12', employee, attendance, off, today: '2026-12-09' });
  const kind = (d) => days.find((x) => x.date === d)?.kind;
  assert.equal(kind('2026-12-01'), 'present');
  assert.equal(kind('2026-12-02'), 'late');
  assert.equal(kind('2026-12-03'), 'half_day');
  assert.equal(kind('2026-12-06'), 'weekly_off'); // Sunday
  assert.equal(kind('2026-12-05'), 'absent'); // no punch, working day
  assert.equal(kind('2026-12-09'), 'pending'); // today, not punched yet
  assert.equal(kind('2026-12-10'), undefined); // future days are not listed
  const s = summarizeDays(days);
  assert.equal(s.late, 1);
  assert.equal(s.half_day, 1);
});

test('skips days before joining and lists holidays', () => {
  const days = buildAttendanceDays({ month: '2026-12', employee: { ...employee, joining_date: '2026-12-20' }, attendance: [], off, today: '2026-12-30' });
  assert.equal(days[0].date, '2026-12-20');
  assert.equal(days.find((d) => d.date === '2026-12-25').kind, 'holiday');
});

test('weekly off between absent days counts as absent', () => {
  const attendance = [{ work_date: '2026-12-01', status: 'Present', late_minutes: 0 }];
  const days = buildAttendanceDays({ month: '2026-12', employee: { ...employee, joining_date: '2026-12-01' }, attendance, off, today: '2026-12-20' });
  const sunday = days.find((d) => d.date === '2026-12-13');
  assert.equal(sunday.kind, 'absent');
});
