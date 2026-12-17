// Auth (login) -> new Node/Vercel serverless endpoint at /api/admin/login,
// JWT-based, same pattern as src/apps/dealer/api.js.
//
// Staff management uses JWT-authenticated Vercel/Supabase endpoints.

const AUTH_API_BASE = '/api/admin';
const TOKEN_KEY = 'chfpl_admin_token';

export function getAdminToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAdminToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearAdminToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export function loginAdmin({ identifier, password }) {
  return fetch(`${AUTH_API_BASE}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  })
    .then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Admin login failed');
      }
      return data;
    })
    .then((data) => {
      setAdminToken(data.token);
      return data;
    });
}

// Export loan-applications data to CIBIL's TUDF "Data Submission Form"
// layout -> new Node/Vercel serverless endpoint at /api/admin/export-cibil
// (Supabase-backed, JWT-authenticated). Triggers a real file download in
// the browser; throws on failure so the caller can show an error.
//
// `asOnDate` is entered by the admin (native <input type="date"> value,
// 'YYYY-MM-DD') and becomes the CIBIL "Date Reported" on every row.
export async function exportCibilData({ asOnDate, dealerId, month, cycle } = {}) {
  const token = getAdminToken();
  const response = await fetch(`${AUTH_API_BASE}/export-cibil`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    // month + cycle (W1/W2/W3/ME) = TransUnion reporting cycle; asOnDate = old free-date export
    body: JSON.stringify(cycle ? { month, cycle, dealerId } : { asOnDate, dealerId }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Export failed');
  }

  const disposition = response.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : 'cibil-export.xlsx';

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  return { filename };
}

// Reporting calendar of one month: 4 cycles (W1 9th, W2 16th, W3 23rd, ME month-end) with
// reference date, file kind (incremental/full), due date and status (upcoming/due/past).
export async function getCibilSchedule(month) {
  const token = getAdminToken();
  const response = await fetch(`${AUTH_API_BASE}/export-cibil`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ action: 'schedule', month }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Schedule load failed');
  return data;
}

// --- Users (field_executive / tele_caller / customer / admin) -------------
// New Node/Vercel serverless endpoints backed by Supabase `users` table —
// the same table used by /api/admin/login and RoleGuard everywhere else in
// the app. JWT-authenticated (admin token from loginAdmin above).

async function usersRequest(path, { method = 'GET', body } = {}) {
  const token = getAdminToken();
  const response = await fetch(`${AUTH_API_BASE}/${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

export function listUsers() {
  return usersRequest('list-users');
}

export function createUser(payload) {
  return usersRequest('create-user', { method: 'POST', body: payload });
}

export function resetPassword(payload) {
  // payload: { id, table: 'users' | 'staff_accounts', new_password }
  return usersRequest('reset-password', { method: 'POST', body: payload });
}

export function updateUser(payload) {
  return usersRequest('update-user', { method: 'POST', body: payload });
}

export function deleteUser(id) {
  return usersRequest('delete-user', { method: 'POST', body: { id } });
}

export function listDealers() { return usersRequest('dealers'); }
export function createDealer(payload) { return usersRequest('dealers', { method: 'POST', body: payload }); }
export function updateDealer(payload) { return usersRequest('dealers', { method: 'PATCH', body: payload }); }
export function deleteDealer(id) { return usersRequest('dealers', { method: 'DELETE', body: { id } }); }

export function listLoanApplicationsAdmin() {
  return usersRequest('list-loan-applications');
}

export function listGrdLoanApplicationsAdmin() {
  return usersRequest('list-loan-applications?grd_only=1');
}

// Server-side paginated lists. tab: 'all' | 'bill' | 'fe' | 'do' | 'tvr' | 'grd'
export function listLoanApplicationsPaged({ page = 1, limit = 25, q = '', tab = 'all', sort = '', dir = 'asc' } = {}) {
  const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (q) qs.set('q', q);
  if (sort) { qs.set('sort', sort); qs.set('dir', dir); }
  if (tab === 'grd') qs.set('grd_only', '1');
  else if (tab === 'salaryking') qs.set('source', 'salaryking');
  else if (tab && tab !== 'all') qs.set('tab', tab);
  return usersRequest(`list-loan-applications?${qs.toString()}`);
}

export function importRepoCases({ rows, dryRun = false, includeReleased = false }) {
  return usersRequest('import-repo-cases', { method: 'POST', body: { rows, dry_run: dryRun, include_released: includeReleased } });
}

export function listLoanCasesPaged({ page = 1, limit = 25, q = '', caseStatus = '', sort = '', dir = '' } = {}) {
  const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (q) qs.set('q', q);
  if (sort) { qs.set('sort', sort); qs.set('dir', dir || 'asc'); }
  // 'src:salaryking' is a pseudo status used by the Salary King header tab (filters by source, not case status)
  if (caseStatus === 'src:repo') qs.set('repo', '1');
  else if (caseStatus && caseStatus.startsWith('src:')) qs.set('source', caseStatus.slice(4));
  else if (caseStatus) qs.set('case_status', caseStatus);
  return usersRequest(`loan-cases?${qs.toString()}`);
}

// Header status tabs: { counts: { active: n, theft: n, ... }, total }
export function listLoanCaseCounts() {
  return usersRequest('loan-cases?counts=1');
}

export function assignFieldExecutive(payload) {
  return usersRequest('assign-fe', { method: 'POST', body: payload });
}

export function listApprovedLoans(id) {
  return usersRequest(id ? `list-approved-loans?id=${encodeURIComponent(id)}` : 'list-approved-loans');
}

export function listRegisters() {
  return usersRequest('registers');
}

export function createRegister(payload) {
  return usersRequest('registers', { method: 'POST', body: payload });
}

export function createLoan(payload) {
  return usersRequest('create-loan', { method: 'POST', body: payload });
}

export function createManualLoan(payload) {
  return usersRequest('create-manual-loan', { method: 'POST', body: payload });
}

export function createAdminLoanApplication(payload) {
  return usersRequest('create-loan-application', { method: 'POST', body: payload });
}

export function updatePerson(records, fields) {
  return usersRequest('update-person', { method: 'POST', body: { records, fields } });
}

export function searchPerson(q) {
  return usersRequest('person-search', { method: 'POST', body: { q } });
}

export function uploadAdminKycDocument({ loanApplicationId, customerId, docType, file }) {
  const token = getAdminToken();
  const body = new FormData();
  body.append('loan_application_id', String(loanApplicationId));
  body.append('customer_id', String(customerId));
  body.append('doc_type', docType);
  if (replaceId) body.append('replace_id', String(replaceId));
  if (remarks) body.append('remarks', remarks);
  body.append('file', file);
  return fetch(`${AUTH_API_BASE}/upload-kyc-document`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
  }).then(async (response) => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error(data.error || 'KYC upload failed');
    return data;
  });
}

export function createGrdTestApproved() {
  return usersRequest('create-grd-test-approved', { method: 'POST' });
}

export function getLoanProfile(id) { return usersRequest(`loan-profile?loan_application_id=${id}`); }
export function uploadLoanProfileDocument({ loanApplicationId, party, docType, file, replaceId, remarks }) {
  const token = getAdminToken();
  const body = new FormData();
  body.append('loan_application_id', String(loanApplicationId));
  body.append('party', party);
  body.append('doc_type', docType);
  body.append('file', file);
  return fetch(`${AUTH_API_BASE}/upload-kyc-document`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
  }).then(async (response) => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error(data.error || 'Upload failed');
    return data;
  });
}
export function getCashBook({ from, to, feId } = {}) {
  const qs = new URLSearchParams();
  if (from) qs.set('from', from);
  if (to) qs.set('to', to);
  if (feId) qs.set('fe_id', feId);
  return usersRequest(`cash-book?${qs.toString()}`);
}
export function getLoanDocuments(id) { return usersRequest(`documents?loan_application_id=${id}`); }
export function getFeTimeline({ feId, date } = {}) { return usersRequest(feId ? `fe-timeline?fe_id=${encodeURIComponent(feId)}&date=${date}` : 'fe-timeline'); }
export function getTeamReport(params) { return usersRequest(`team-report?${new URLSearchParams(params)}`); }
export function listHPUsage() { return usersRequest('masters/hp-merge'); }
export function mergeHP(payload) { return usersRequest('masters/hp-merge', { method: 'POST', body: payload }); }
export function getDashboardStats() { return usersRequest('dashboard-stats'); }
export function getLoanLedger(loanId) { return usersRequest(`loan-ledger?loan_application_id=${encodeURIComponent(loanId)}`); }
export function addReceipt(payload) { return usersRequest('add-receipt', { method: 'POST', body: payload }); }
const oneLoan = (id) => (id ? `?loan_application_id=${encodeURIComponent(id)}` : '');
export function listReceiptLoans(loanId) { return usersRequest(`receipt-loans${oneLoan(loanId)}`); }
export function listReceipts(loanId) { return usersRequest(`receipts${oneLoan(loanId)}`); }
export function listBankAccounts() { return usersRequest('bank-accounts'); }
export function saveBankAccount(payload) { return usersRequest('bank-accounts', { method: payload.id ? 'PUT' : 'POST', body: payload }); }
export function getBankBook({ bankId, from, to } = {}) {
  const qs = new URLSearchParams({ bank_account_id: bankId });
  if (from) qs.set('from', from);
  if (to) qs.set('to', to);
  return usersRequest(`bank-book?${qs.toString()}`);
}
export function setReceiptBank(payload) { return usersRequest('receipt-bank', { method: 'POST', body: payload }); }
export function addBankEntry(payload) { return usersRequest('bank-entries', { method: 'POST', body: payload }); }
export function deleteBankEntry(id) { return usersRequest(`bank-entries?id=${id}`, { method: 'DELETE' }); }
export function listPaymentVouchers() { return usersRequest('payment-vouchers'); }
export function getPaymentReceivable() { return usersRequest('payment-receivable'); }
export function createPaymentVoucher(payload) { return usersRequest('payment-vouchers', { method: 'POST', body: payload }); }

// --- Masters: HP (Hypothecation) / Vehicle Model / Loan Type --------------
// New Node/Vercel serverless endpoints backed by Supabase (see
// supabase/migrations/0004_admin_masters.sql for HP + Loan Type, and
// 0001_init.sql for the existing Vehicle Model master). JWT-authenticated,
// same `usersRequest` pattern as above.

function mastersRequest(path, opts) {
  return usersRequest(`masters/${path}`, opts);
}

// HP (Hypothecation)
// HP dropdown: local HP master + GRD Financer Master (same name only once).
// If the GRD bridge is down, only the local HP is shown.
export async function listHPOptions() {
  const [local, grd] = await Promise.all([
    mastersRequest('list-hp'),
    mastersRequest('list-loan-types').catch(() => ({ items: [] })),
  ]);
  const all = local.items || [];
  const seen = new Set(all.map((h) => String(h.hp_name).trim().toLowerCase()));
  const extra = [];
  for (const f of grd.items || []) {
    const name = String(f.financer_name || '').trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    extra.push({ id: `grd-${f.id}`, hp_name: name, is_active: true, source: 'grd' });
  }
  const items = [...all.filter((h) => h.is_active !== false), ...extra]
    .sort((a, b) => a.hp_name.localeCompare(b.hp_name));
  return { items };
}

export function listHP() {
  return mastersRequest('list-hp');
}
export function createHP(payload) {
  return mastersRequest('create-hp', { method: 'POST', body: payload });
}
export function updateHP(payload) {
  return mastersRequest('update-hp', { method: 'POST', body: payload });
}
export function deleteHP(id) {
  return mastersRequest('delete-hp', { method: 'POST', body: { id } });
}

// Vehicle Model
export function listOems() { return mastersRequest('list-oems'); }
export function createOEM(payload) { return mastersRequest('create-oem', { method: 'POST', body: payload }); }
export function updateOEM(payload) { return mastersRequest('update-oem', { method: 'POST', body: payload }); }
export function deleteOEM(id) { return mastersRequest('delete-oem', { method: 'POST', body: { id } }); }
export function listVehicleModelsAdmin() {
  return mastersRequest('list-vehicle-models');
}
export function createVehicleModel(payload) {
  return mastersRequest('create-vehicle-model', { method: 'POST', body: payload });
}
export function updateVehicleModel(payload) {
  return mastersRequest('update-vehicle-model', { method: 'POST', body: payload });
}
export function deleteVehicleModel(id) {
  return mastersRequest('delete-vehicle-model', { method: 'POST', body: { id } });
}

// Loan Type
export function listLoanTypes() {
  return mastersRequest('list-loan-types');
}
export function createLoanType(payload) {
  return mastersRequest('create-loan-type', { method: 'POST', body: payload });
}
export function updateLoanType(payload) {
  return mastersRequest('update-loan-type', { method: 'POST', body: payload });
}
export function deleteLoanType(id) {
  return mastersRequest('delete-loan-type', { method: 'POST', body: { id } });
}

export function listBatteries() { return mastersRequest('batteries'); }
export function createBattery(payload) { return mastersRequest('batteries', { method: 'POST', body: payload }); }
export function updateBattery(payload) { return mastersRequest('batteries', { method: 'PATCH', body: payload }); }
export function deleteBattery(id) { return mastersRequest('batteries', { method: 'DELETE', body: { id } }); }

const STAFF_API_BASE = '/api/admin/staff';

async function staffRequest(path, { method = 'GET', body } = {}) {
  const token = getAdminToken();
  const response = await fetch(`${STAFF_API_BASE}/${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

export function listStaff() {
  return staffRequest('list');
}

export function createStaff(payload) {
  if (payload.role === 'admin') {
    return createUser({
      full_name: payload.username,
      phone: payload.contact_mobile,
      password: payload.password,
      role: 'admin',
      email: payload.email,
    });
  }
  return staffRequest('create', { method: 'POST', body: payload });
}

export function updateStaffContact(payload) {
  if (payload.source === 'users' || payload.role === 'admin') {
    return updateUser({
      id: payload.id,
      phone: payload.contact_mobile || '',
      email: payload.email || '',
    });
  }
  return staffRequest('update', { method: 'POST', body: payload });
}

export function deleteStaff(user) {
  if (user.source === 'users' || user.role === 'admin') {
    return deleteUser(user.id);
  }
  return staffRequest('delete', { method: 'POST', body: { id: user.id } });
}

// --- Reports ---------------------------------------------------------------
export async function listReport(filters = {}) {
  const token = getAdminToken();
  const qs = new URLSearchParams();
  Object.entries(filters).forEach(([k,v]) => { if (v && v !== 'All') qs.set(k, v); });
  const response = await fetch(`${AUTH_API_BASE}/reports?${qs.toString()}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(data.error || 'Could not load report');
  return data;
}

export async function downloadReportCsv(filters = {}) {
  const token = getAdminToken();
  const qs = new URLSearchParams({ ...filters, download: 'csv' });
  const response = await fetch(`${AUTH_API_BASE}/reports?${qs.toString()}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (!response.ok) { const data = await response.json().catch(()=>({})); throw new Error(data.error || 'Report download failed'); }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href=url; a.download=`CHFPL_${filters.report || 'report'}_${filters.from || 'from'}_${filters.to || 'to'}.csv`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

// --- Collection & Risk -------------------------------------------------------
async function collectionRiskRequest(method, params, body) {
  const token = getAdminToken();
  const qs = params ? `?${new URLSearchParams(params).toString()}` : '';
  const response = await fetch(`${AUTH_API_BASE}/collection-risk${qs}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(data.error || 'Request failed');
  return data;
}

export const listFeCash = () => collectionRiskRequest('GET', { view: 'fe-cash' });
export const listNpaAgeing = () => collectionRiskRequest('GET', { view: 'npa' });
export const listRestructureRequests = (status = 'All') => collectionRiskRequest('GET', { view: 'requests', status });
export const getRiskConfig = () => collectionRiskRequest('GET', { view: 'config' });
export const updateRiskConfig = (patch) => collectionRiskRequest('POST', null, { action: 'update-config', ...patch });
export const createRestructureRequest = (body) => collectionRiskRequest('POST', null, body);
export const decideRestructureRequest = (id, status, remarks) => collectionRiskRequest('PATCH', null, { id, status, remarks });

export function decideApplication(payload) {
  return usersRequest('decide-application', { method: 'POST', body: payload });
}

export function submitTvr(payload) {
  return usersRequest('submit-tvr', { method: 'POST', body: payload });
}

export function getPermissions({ account_type, id }) {
  return usersRequest(`permissions?${new URLSearchParams({ account_type, id: String(id) })}`);
}

export function savePermissions(payload) {
  return usersRequest('permissions', { method: 'POST', body: payload });
}

export function getMyPermissions() {
  return usersRequest('my-permissions');
}
