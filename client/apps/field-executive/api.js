import { apiGet, apiPost, authHeaders } from '../../utils/appUserAuth';
import { compressImage } from '../../utils/imageCompress';
import { appendPhotoLocation } from '../../utils/geo';

const BASE = '/api/field-executive';

export function getLoanStatement(id) { return apiGet(BASE, `loan-statement?loan_application_id=${id}`); }
export function searchLoans(q) { return apiPost(BASE, 'search', { q }); }
export function listAssignedVisits() { return apiGet(BASE, 'list-assigned'); }
export function submitFieldInvestigation(payload) { return apiPost(BASE, 'submit-fi', payload); }
export function collectCash(payload) { return apiPost(BASE, 'collect-cash', payload); }
export function getCollectionHistory() { return apiGet(BASE, 'collection-history'); }
export function getRepoOptions() { return apiGet(BASE, 'repossession'); }
export function recordRepo(payload) { return apiPost(BASE, 'repossession', payload); }

export function getLoanProfile(id) { return apiGet(BASE, `loan-profile?loan_application_id=${id}`); }
export async function uploadLoanProfileDocument({ loanApplicationId, party, docType, file, replaceId, remarks }) {
  const small = await compressImage(file);
  const fd = new FormData();
  fd.append('loan_application_id', String(loanApplicationId));
  fd.append('party', party);
  fd.append('doc_type', docType);
  if (replaceId) fd.append('replace_id', String(replaceId));
  if (remarks) fd.append('remarks', remarks);
  await appendPhotoLocation(fd, file);
  fd.append('file', small, small.name);
  const res = await fetch(`${BASE}/upload-document`, { method: 'POST', headers: { ...authHeaders() }, body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.error || 'Upload failed');
  return data;
}
export function getLoanDocuments(id) { return apiGet(BASE, `documents?loan_application_id=${id}`); }

// docType: 'fe_supporting' | 'repo_photo'
export async function uploadLoanDocument(loanId, file, { docType = 'fe_supporting', remarks = '' } = {}) {
  const small = await compressImage(file);
  const fd = new FormData();
  fd.append('loan_application_id', String(loanId));
  fd.append('doc_type', docType);
  if (remarks) fd.append('remarks', remarks);
  await appendPhotoLocation(fd, file);
  fd.append('file', small, small.name);
  const res = await fetch(`${BASE}/upload-document`, { method: 'POST', headers: { ...authHeaders() }, body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.error || 'Upload failed');
  return data;
}

export function listTVR() { return apiGet('/api/field-executive', 'list-tvr'); }
export function submitTVR(payload) { return apiPost('/api/field-executive', 'submit-tvr', payload); }

// ---- Trip planning ----
export function getTripPlan(date) { return apiGet(BASE, `trip-plan${date ? `?date=${date}` : ''}`); }
export function tripAction(payload) { return apiPost(BASE, 'trip-plan', payload); }
export function geocodeAddress(address) { return apiPost(BASE, 'geocode', { address }); }
