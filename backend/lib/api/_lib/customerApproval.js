// Shared gate: a customer account must be admin-approved before it can log in / use the portal.
// Returns null when the account may proceed, or { status, code, message } to send back.
export function customerApprovalBlock(user) {
  if (!user || user.role !== 'customer') return null;
  const st = user.approval_status || 'approved';
  if (st === 'pending') {
    return {
      status: 403,
      code: 'PENDING_APPROVAL',
      message: 'Your account has been sent to the admin for approval. You will be able to log in only after it is approved.',
    };
  }
  if (st === 'rejected') {
    return {
      status: 403,
      code: 'ACCOUNT_REJECTED',
      message: 'Your login request was not approved. Please contact the branch.',
    };
  }
  return null;
}
