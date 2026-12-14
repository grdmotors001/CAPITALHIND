// Shared gate: a customer account must be admin-approved before it can log in / use the portal.
// Returns null when the account may proceed, or { status, code, message } to send back.
export function customerApprovalBlock(user) {
  if (!user || user.role !== 'customer') return null;
  const st = user.approval_status || 'approved';
  if (st === 'pending') {
    return {
      status: 403,
      code: 'PENDING_APPROVAL',
      message: 'Aapka account admin approval ke liye bhej diya gaya hai. Approve hone ke baad hi aap login kar payenge.',
    };
  }
  if (st === 'rejected') {
    return {
      status: 403,
      code: 'ACCOUNT_REJECTED',
      message: 'Aapka login request approve nahi hua. Branch se sampark karein.',
    };
  }
  return null;
}
