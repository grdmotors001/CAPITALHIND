// Smart Office "Monthly Detailed Report" parser used by Attendance > Import.
// PLACEHOLDER: the original GRD parser (lib/hrImport) was not supplied yet, so import is
// switched off with a clear message. Replace this file with GRD's hrImport.js - the page
// already calls parseSmartOfficeReport(arrayBuffer) and expects
//   { period, year, month, presentDays, employees:[{ code, name, rows:[{ status, ... }] }] }
export function parseSmartOfficeReport() {
  throw new Error('Smart Office report import is not enabled yet. Copy hrImport.js from GRD into client/apps/admin/hr/.');
}
