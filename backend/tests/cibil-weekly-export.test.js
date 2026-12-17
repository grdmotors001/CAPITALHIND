// Run with: node --experimental-test-module-mocks --test tests/cibil-weekly-export.test.js
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import ExcelJS from 'exceljs';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-secret-do-not-use-in-prod';
process.env.AADHAAR_ENC_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOKEN = jwt.sign({ type: 'admin_user', role: 'admin', user_id: 'a1' }, process.env.JWT_SECRET, { expiresIn: '1h' });

const loan = (id, extra) => ({
  id, application_no: `A${id}`, loan_account_no: `CHF${id}`, loan_amount_requested: 4000,
  submitted_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', application_status: 'disbursed',
  customer: { full_name: `Cust ${id}`, pan: 'ABCDE1234F' }, guarantors: [], ...extra,
});
const DATA = {
  loan_applications: [loan(1, { disbursement_date: '2026-01-05' }), loan(2, { disbursement_date: '2026-11-12' })],
  emi_schedule: [1, 2, 3, 4].map((n) => ({ loan_application_id: 1, emi_no: n, due_date: `2026-0${n}-05`, emi_amount: 1000, principal_amount: 800, paid_amount: 0 })),
  loan_receipts: [{ loan_application_id: 1, receipt_date: '2026-02-06', amount: 2000 }, { loan_application_id: 1, receipt_date: '2026-11-20', amount: 2000 }],
};
const fake = { from: (t) => { const b = { select: () => b, in: () => b, eq: () => b, lte: () => b, order: () => b, range: () => b, then: (r) => r({ data: DATA[t] || [], error: null }) }; return b; } };
mock.module(path.join(__dirname, '../lib/api/_lib/supabase.js'), { namedExports: { getSupabase: () => fake } });

test('week 1 of Nov 2026: Date Reported 09-11-2026, later loan skipped, receipts after the date ignored', async () => {
  const { default: handler } = await import('../lib/api/admin/export-cibil.js');
  const res = { headers: {}, status(c) { this.statusCode = c; return this; }, json(p) { this.body = p; return this; }, setHeader(k, v) { this.headers[k] = v; }, send(p) { this.buf = p; return this; } };
  await handler({ method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: { month: '2026-11', week: 1 } }, res);
  assert.equal(res.statusCode, 200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(res.buf);
  const ws = wb.getWorksheet('Data Submission Form');
  assert.equal(ws.getCell('D6').value, '09112026');
  assert.equal(ws.getCell('C6').value, 'W1');
  assert.match(res.headers['Content-Disposition'], /filename="NB85090001_CONSUMER_09112026_\d{12}W1\.xlsx"/);
  assert.equal(ws.getRow(11).getCell(1).value, 'Cust 1');
  assert.equal(ws.getRow(12).getCell(1).value, null); // loan 2 opened 12-11, not in week 1
  const hdr = ws.getRow(10).values;
  const col = (n) => hdr.indexOf(n);
  assert.equal(ws.getRow(11).getCell(col('Amt Overdue')).value, 2000); // EMIs 3,4 unpaid (Nov receipt not yet counted)
  assert.equal(ws.getRow(11).getCell(col('Date of Last Payment')).value, '06022026');
});

test('schedule action lists the 4 cycles; header block matches TransUnion template; future cycle refused', async () => {
  const { default: handler } = await import('../lib/api/admin/export-cibil.js');
  const mk = () => ({ headers: {}, status(c) { this.statusCode = c; return this; }, json(p) { this.body = p; return this; }, setHeader(k, v) { this.headers[k] = v; }, send(p) { this.buf = p; return this; } });
  const r1 = mk();
  await handler({ method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: { action: 'schedule', month: '2026-11' } }, r1);
  assert.equal(r1.statusCode, 200);
  assert.deepEqual(r1.body.cycles.map((c) => c.cycle), ['W1', 'W2', 'W3', 'ME']);
  const r2 = mk();
  await handler({ method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: { month: '2026-11', cycle: 'W1' } }, r2);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r2.buf);
  const ws = wb.getWorksheet('Data Submission Form');
  assert.equal(ws.getCell('C5').value, 'Reporting Cycle');
  assert.equal(ws.getCell('E5').value, 'Future Use');
  assert.equal(ws.getCell('BT10').value, 'G RAM G');
  assert.equal(ws.getCell('BQ7').value, 0);
  const r3 = mk();
  await handler({ method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: { month: '2099-01', cycle: 'ME' } }, r3);
  assert.equal(r3.statusCode, 422);
});
