import ExcelJS from 'exceljs';

const ROLE = { B: 'Borrower', C: 'Co-borrower', G: 'Guarantor' };
const mask = (l4) => (l4 ? `XXXX XXXX ${l4}` : '');
const apps = (r) => r.applications.map((a) => a.application_no).join(', ');

function sheet(wb, name, columns, rows) {
  const ws = wb.addWorksheet(name);
  ws.columns = columns.map(([header, key, width]) => ({ header, key, width: width || 18 }));
  rows.forEach((r) => ws.addRow(r));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return ws;
}

const recordRow = (extra) => (r) => ({
  ...extra,
  source: r.src_table,
  source_id: r.src_id,
  role: ROLE[r.role],
  name: r.name,
  pan: r.panRaw,
  aadhaar: mask(r.last4),
  mobile: r.mobile10 || r.mobile,
  address: r.address,
  applications: apps(r),
});

export async function writeWorkbook(report, filePath) {
  const wb = new ExcelJS.Workbook();
  const { summary, clusters, noId, invalidPan, records } = report;

  sheet(wb, 'Summary', [['Item', 'k', 44], ['Value', 'v', 16]],
    Object.entries({
      ...summary,
      records_by_source: JSON.stringify(summary.records_by_source),
    }).map(([k, v]) => ({ k, v })));

  const recCols = [
    ['Source', 'source', 22], ['Source ID', 'source_id', 10], ['Role', 'role', 13],
    ['Name', 'name', 26], ['PAN', 'pan', 13], ['Aadhaar', 'aadhaar', 16], ['Mobile', 'mobile', 13],
    ['Address', 'address', 40], ['Applications', 'applications', 28],
  ];

  // 1. Auto-merge (nothing for you to do, just a quick look)
  sheet(wb, 'Auto_Merge', [
    ['Cluster', 'id', 9], ['Status', 'status', 12], ['Name', 'name', 26], ['PAN', 'pan', 13],
    ['Aadhaar', 'aadhaar', 16], ['Records', 'n', 9], ['Roles', 'roles', 24],
    ['KYC versions', 'kyc', 12], ['Applications', 'apps', 40],
  ], clusters.filter((c) => ['AUTO_MERGE', 'SINGLE'].includes(c.status)).map((c) => ({
    id: c.id,
    status: c.status,
    name: c.name,
    pan: c.pans.join(', '),
    aadhaar: c.last4s.map(mask).join(', '),
    n: c.records.length,
    roles: Object.entries(c.roles).map(([k, v]) => `${ROLE[k]} x${v}`).join(', '),
    kyc: c.kycVersions,
    apps: [...new Set(c.links.map((l) => l.application_no))].join(', '),
  })));

  // 2. Review: conflict + name mismatch. One row per record, with a Decision dropdown
  const review = [];
  clusters.filter((c) => ['CONFLICT', 'REVIEW_NAME'].includes(c.status)).forEach((c) => {
    c.records.forEach((r) => review.push(recordRow({
      cluster: c.id, status: c.status, reasons: c.reasons.join(' | '),
    })(r)));
  });
  const ws = sheet(wb, 'Review', [
    ['Cluster', 'cluster', 9], ['Status', 'status', 13], ['Wajah', 'reasons', 40], ...recCols,
    ['Decision (you fill)', 'decision', 20],
  ], review);
  for (let i = 2; i <= review.length + 1; i += 1) {
    ws.getCell(`M${i}`).dataValidation = {
      type: 'list', allowBlank: true, formulae: ['"Same person,Different person,Skip"'],
    };
  }

  // 3. Bina PAN/Aadhaar
  sheet(wb, 'No_ID', [
    ['Group', 'grp', 8], ...recCols, ['Suggestion (cluster)', 'sugg', 22],
  ], noId.map((r) => recordRow({
    grp: r.noIdGroup || '', sugg: (r.suggestions || []).join(', '),
  })(r)));

  // 4. Wrong PAN
  sheet(wb, 'Invalid_PAN', recCols, invalidPan.map(recordRow({})));

  // 5. Sab records
  sheet(wb, 'All_Records', recCols, records.map(recordRow({})));

  await wb.xlsx.writeFile(filePath);
  return filePath;
}
