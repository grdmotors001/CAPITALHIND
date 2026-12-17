// Permission module: catalog + server side enforcement.
import { getSupabase } from './supabase.js';
import { getBearerToken, verifyToken, sendError } from './auth.js';

export const ACTION_LABELS = { view: 'View', create: 'Add', edit: 'Edit', delete: 'Delete', approve: 'Approve', hold: 'Hold', reject: 'Reject', tvr: 'TVR', export: 'Export', permission: 'Give Permission' };

// Only actions that the server can actually block are listed.
const ADMIN_MODULES = [
  ['accounts', 'Manage Accounts', ['create', 'edit', 'delete', 'permission']],
  ['loan_applications', 'Loan Application', ['view', 'create', 'edit', 'tvr', 'approve', 'hold', 'reject']],
  ['loans', 'Loans', ['view', 'create', 'edit']],
  ['repo', 'Repo', ['view', 'edit']],
  ['payments', 'Payments', ['view', 'create']],
  ['data_import', 'Data Import', ['create']],
  ['reports', 'Reports', ['view', 'export']],
  ['collection_risk', 'Collection & Risk', ['view', 'edit', 'approve']],
  ['masters', 'Masters', ['create', 'edit', 'delete']],
  ['accounting', 'Accounting (Cash Book)', ['view']],
  ['hr', 'HR', ['view', 'edit']],
];
const ROLE_MODULES = {
  admin: ADMIN_MODULES,
  do: [['loan_applications', 'Loan Application', ['tvr', 'approve', 'hold', 'reject']]],
  staff: [['loan_applications', 'Loan Application', ['tvr']]],
};

export const catalogFor = (role) => (ROLE_MODULES[role] || []).map(([key, label, actions]) => ({ key, label, actions }));

const DECISION = { approved: 'approve', hold: 'hold', rejected: 'reject', tvr_positive: 'tvr', tvr_negative: 'tvr' };

const ADMIN_RULES = {
  '/create-user': (r) => (r.body?.role === 'admin' ? ['accounts.create', 'accounts.permission'] : 'accounts.create'),
  '/staff/create': 'accounts.create',
  '/update-user': 'accounts.edit',
  '/staff/update': 'accounts.edit',
  '/reset-password': 'accounts.edit',
  '/delete-user': 'accounts.delete',
  '/staff/delete': 'accounts.delete',
  '/dealer-merge': (r) => (r.method === 'GET' ? null : 'accounts.edit'),
  '/list-loan-applications': 'loan_applications.view',
  '/create-loan-application': 'loan_applications.create',
  '/create-grd-test-approved': 'loan_applications.create',
  '/assign-fe': 'loan_applications.edit',
  '/applicants': (r) => (r.method === 'GET' ? null : 'loan_applications.edit'),
  '/upload-kyc-document': 'loan_applications.edit',
  '/submit-tvr': 'loan_applications.tvr',
  '/decide-application': (r) => `loan_applications.${DECISION[r.body?.decision] || 'approve'}`,
  '/loan-cases': (r) => (r.method === 'GET' ? 'loans.view' : 'loans.edit'),
  '/create-loan': 'loans.create',
  '/registers': (r) => (r.method === 'GET' ? null : 'masters.create'),
  '/create-manual-loan': 'loans.create',
  '/loan-ledger': (r) => (r.method === 'GET' ? null : 'loans.edit'),
  '/repo-cases': (r) => (r.method === 'GET' ? 'repo.view' : 'repo.edit'),
  '/repo-fe-sync': (r) => (r.method === 'GET' ? null : 'repo.edit'),
  '/payment-receivable': 'payments.view',
  '/receipts': 'payments.view',
  '/payment-vouchers': (r) => (r.method === 'GET' ? 'payments.view' : 'payments.create'),
  '/add-receipt': 'payments.create',
  '/bank-accounts': (r) => (r.method === 'GET' ? 'payments.view' : 'payments.create'),
  '/bank-entries': 'payments.create',
  '/bank-book': 'payments.view',
  '/receipt-bank': 'payments.create',
  '/import-loan-cases': 'data_import.create',
  '/import-receipts': 'data_import.create',
  '/import-repo-cases': 'data_import.create',
  '/reports': 'reports.view',
  '/masters/hp-merge': (r) => (r.method === 'GET' ? null : 'masters.edit'),
  '/team-report': 'reports.view',
  '/export-cibil': 'reports.export',
  '/collection-risk': (r) => (r.method === 'GET' ? 'collection_risk.view' : r.method === 'PATCH' ? 'collection_risk.approve' : 'collection_risk.edit'),
  '/cash-book': 'accounting.view',
  '/fe-timeline': 'collection_risk.view',
  '/expense-master': (r) => (r.method === 'GET' ? null : r.method === 'POST' ? 'masters.create' : 'masters.edit'),
  '/masters/batteries': (r) => ({ POST: 'masters.create', PATCH: 'masters.edit', DELETE: 'masters.delete' }[r.method] || null),
};
for (const name of ['hp', 'loan-type', 'oem', 'vehicle-model']) {
  ADMIN_RULES[`/masters/create-${name}`] = 'masters.create';
  ADMIN_RULES[`/masters/update-${name}`] = 'masters.edit';
  ADMIN_RULES[`/masters/delete-${name}`] = 'masters.delete';
}

const RULES = {
  admin: ADMIN_RULES,
  do: {
    '/decide': (r) => `loan_applications.${DECISION[r.body?.decision] || 'approve'}`,
    '/decide-tvr': 'loan_applications.tvr',
  },
  staff: { '/submit-tvr': 'loan_applications.tvr' },
  hr: { '/': (r) => (r.method === 'GET' ? 'hr.view' : 'hr.edit') },
};

export function requiredPermissions(portal, route, req) {
  const rule = RULES[portal]?.[route];
  const value = typeof rule === 'function' ? rule(req) : rule;
  return value ? [].concat(value) : [];
}

export async function getDenied(accountType, accountId) {
  const { data, error } = await getSupabase().from('account_permissions').select('denied')
    .eq('account_type', accountType).eq('account_id', String(accountId)).maybeSingle();
  if (error) {
    // Migration 0045 has not been run yet: full access as before.
    if (['42P01', 'PGRST205'].includes(error.code)) return [];
    throw error;
  }
  return data?.denied || [];
}

// true = proceed. false = a response has already been sent.
export async function checkPermission(req, res, portal, route) {
  const needed = requiredPermissions(portal, route, req);
  const adminAccountChange = portal === 'admin' && ['/update-user', '/staff/update', '/reset-password', '/delete-user', '/staff/delete'].includes(route);
  if (!needed.length) return true;

  let session;
  try { session = verifyToken(getBearerToken(req)); } catch { return true; } // the handler will return 401 itself
  const accountId = session.staff_user_id || session.user_id;
  if (!accountId) return true;

  try {
    const denied = await getDenied(session.staff_user_id ? 'staff' : 'user', accountId);
    // Changing another admin's account also needs the "Give Permission" right.
    if (adminAccountChange && denied.includes('accounts.permission') && req.body?.id !== session.user_id && req.body?.table !== 'staff_accounts') {
      const { data, error } = await getSupabase().from('users').select('role').eq('id', req.body?.id).maybeSingle();
      if (!error && data?.role === 'admin') needed.push('accounts.permission');
    }
    if (needed.some((p) => denied.includes(p))) {
      sendError(res, 403, 'You do not have permission for this action.');
      return false;
    }
    return true;
  } catch (e) {
    console.error('[permissions]', e.message || e);
    sendError(res, 503, 'Could not check permission. Please try again.');
    return false;
  }
}
