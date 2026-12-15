// One Google sign-in for every role (POST /api/users/google-login).
// The server says which kind of token it issued, so we store it where that app expects it:
//   admin_user -> admin token, staff_user -> staff token, app_user -> app-user token (customer, FE, tele caller, DO, TL).
import { setAppUserToken } from './appUserAuth';
import { setStaffToken } from './staffAuth';
import { setAdminToken } from '../apps/admin/api';

export async function loginWithGoogle(credential) {
  const res = await fetch('/api/users/google-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data.error || 'Google login fail hua.');
    err.code = data.code; // e.g. PENDING_APPROVAL, ACCOUNT_REJECTED
    throw err;
  }
  if (data.token_type === 'admin_user') setAdminToken(data.token);
  else if (data.token_type === 'staff_user') setStaffToken(data.token);
  else setAppUserToken(data.token);
  return data;
}
