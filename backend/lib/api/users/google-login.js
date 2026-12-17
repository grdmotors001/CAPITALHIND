// POST /api/users/google-login   (also reachable as /api/customer/google-login)
// Body: { credential }  — Google Identity Services ID token.
//
// One "Continue with Google" for everyone. Needs GOOGLE_CLIENT_ID on the server
// (same value as NEXT_PUBLIC_GOOGLE_CLIENT_ID on the frontend). Works for any verified Google
// account, including Google Workspace mail on the company domain (@chfpl.com).
//
// Who gets in, decided by the verified Google e-mail:
//  1. Staff-type account whose e-mail is saved on it (admin, field_executive, tele_caller, do,
//     team_leader in `users`; staff / cashier in `staff_accounts`)  -> signed in directly.
//     (Dealer logins have no e-mail on file, so they stay on password.)
//  2. Existing CUSTOMER (a `users` row, or a loan applicant in customer_profiles with this e-mail)
//     -> first Google sign-in goes to the admin as a request; login works only after approval.
//  3. Nobody knows this e-mail -> an "apply_only" customer account is created: the person can
//     only submit a new-loan request (see /api/customer/apply-loan).
import { getSupabase } from '../_lib/supabase.js';
import { signToken, sendError, methodGuard } from '../_lib/auth.js';
import { customerApprovalBlock } from '../_lib/customerApproval.js';

const USER_COLS = 'id, full_name, phone, email, role, is_active, approval_status, account_scope, google_sub, google_link_status';
const APP_USER_ROLES = ['field_executive', 'tele_caller', 'do', 'team_leader'];

// ILIKE treats _ and % as wildcards; e-mails often contain "_".
const likeExact = (v) => String(v).replace(/[\\%_]/g, (m) => `\\${m}`);

const PENDING_LINK_MESSAGE =
  'Your Google login request has been sent to the admin. You will be able to log in only after it is approved.';

function publicUser(u) {
  return {
    id: u.id,
    full_name: u.full_name,
    phone: u.phone || null,
    email: u.email,
    role: u.role,
    account_scope: u.account_scope || 'full',
  };
}

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;

  try {
    const { credential } = req.body || {};
    // Which app the login button lives in. Only used as a label on brand-new accounts (Manage Accounts badge).
    const signupSource = req.body?.source === 'salaryking' ? 'salaryking' : null;
    if (!credential) return sendError(res, 422, 'Google credential missing');

    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) return sendError(res, 500, 'Google login is not configured yet.');

    const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    const payload = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || payload.aud !== clientId) return sendError(res, 401, 'Invalid Google login. Please try again.');
    if (payload.email_verified !== 'true' && payload.email_verified !== true) return sendError(res, 401, 'Google email is not verified.');

    const email = String(payload.email || '').trim().toLowerCase();
    const googleSub = payload.sub;
    const googleName = payload.name || 'Customer';
    if (!email || !googleSub) return sendError(res, 401, 'Invalid Google login. Please try again.');

    const s = getSupabase();
    const parkPending = async (userId) => {
      const { error } = await s.from('users').update({ pending_google_sub: googleSub, google_link_status: 'pending' }).eq('id', userId);
      if (error) throw error;
      return sendError(res, 403, PENDING_LINK_MESSAGE, { code: 'PENDING_APPROVAL' });
    };

    // 1) Already linked to this Google account.
    let { data: user, error: e1 } = await s.from('users').select(USER_COLS).eq('google_sub', googleSub).maybeSingle();
    if (e1) throw e1;

    // 2) Same e-mail on a users row.
    if (!user) {
      const { data: byEmail, error } = await s.from('users').select(USER_COLS).ilike('email', likeExact(email)).maybeSingle();
      if (error) throw error;
      if (byEmail) {
        if (byEmail.role === 'customer') return await parkPending(byEmail.id); // existing customer -> admin approval
        user = byEmail;                                                         // staff-type: e-mail was saved by admin
      }
    }

    // 3) staff_accounts (staff / cashier) with this e-mail.
    if (!user) {
      const { data: staffRows, error } = await s
        .from('staff_accounts')
        .select('id, username, contact_mobile, email, role, is_active')
        .ilike('email', likeExact(email))
        .eq('is_active', true)
        .limit(2);
      if (error) throw error;
      if (staffRows?.length > 1) return sendError(res, 401, 'Multiple accounts exist for this email. Please log in with your password.');
      if (staffRows?.length === 1) {
        const st = staffRows[0];
        const token = signToken({ type: 'staff_user', staff_user_id: st.id, role: st.role });
        return res.status(200).json({
          success: true, token, token_type: 'staff_user', role: st.role,
          user: { id: st.id, full_name: st.username, phone: st.contact_mobile, email: st.email, role: st.role },
        });
      }
    }

    // Company-domain mail (default @chfpl.com) that is not saved on any staff account must never become a customer.
    if (!user) {
      const staffDomains = String(process.env.GOOGLE_STAFF_DOMAINS || 'chfpl.com').toLowerCase().split(',').map((d) => d.trim()).filter(Boolean);
      const domain = email.split('@')[1] || '';
      if (staffDomains.includes(domain) || (payload.hd && staffDomains.includes(String(payload.hd).toLowerCase()))) {
        return sendError(res, 403, 'This email is not linked to any staff account. Ask the admin to add your email in Manage Accounts, or log in with your password.', { code: 'STAFF_EMAIL_NOT_LINKED' });
      }
    }

    // 4) Customer who is known only through a loan application (customer_profiles).
    if (!user) {
      const { data: profile, error } = await s
        .from('customer_profiles').select('full_name, phone').ilike('email', likeExact(email)).limit(1).maybeSingle();
      if (error) throw error;

      if (profile) {
        const { data: byPhone, error: pe } = await s.from('users').select('id, role').eq('phone', profile.phone).maybeSingle();
        if (pe) throw pe;
        if (byPhone) {
          if (byPhone.role !== 'customer') {
            return sendError(res, 409, 'A staff/admin account already exists for this mobile number, so customer login is not possible. Please contact the branch.');
          }
          return await parkPending(byPhone.id); // customer already logs in by OTP -> link Google only after approval
        }
        const { data: created, error: ce } = await s.from('users').insert({
          full_name: profile.full_name || googleName, phone: profile.phone, email, role: 'customer',
          auth_provider: 'google', google_sub: googleSub, is_active: true,
          approval_status: 'pending', account_scope: 'full',
        }).select(USER_COLS).single();
        if (ce) throw ce;
        user = created; // falls into the approval gate below -> "pending"
      } else {
        // 5) Brand-new person: can only apply for a loan.
        const newRow = {
          full_name: googleName, phone: null, email, role: 'customer',
          auth_provider: 'google', google_sub: googleSub, is_active: true,
          approval_status: 'approved', account_scope: 'apply_only',
        };
        let { data: created, error: ce } = await s.from('users')
          .insert(signupSource ? { ...newRow, signup_source: signupSource } : newRow).select(USER_COLS).single();
        // signup_source needs migration 0058; until it is run, create the account without it.
        if (ce && signupSource && /signup_source|column|schema cache/i.test(ce.message || '')) {
          ({ data: created, error: ce } = await s.from('users').insert(newRow).select(USER_COLS).single());
        }
        if (ce) throw ce;
        user = created;
      }
    }

    // Common gate + token.
    if (!user.is_active) return sendError(res, 403, 'This account is deactivated. Please contact the branch.');
    const block = customerApprovalBlock(user);
    if (block) return sendError(res, block.status, block.message, { code: block.code });

    const isAdmin = user.role === 'admin';
    if (!isAdmin && user.role !== 'customer' && !APP_USER_ROLES.includes(user.role)) {
      return sendError(res, 403, 'Google login is not allowed for this account type. Please log in with your password.');
    }
    const tokenType = isAdmin ? 'admin_user' : 'app_user';
    const token = signToken({ type: tokenType, user_id: user.id, role: user.role });
    return res.status(200).json({ success: true, token, token_type: tokenType, role: user.role, user: publicUser(user) });
  } catch (err) {
    console.error('[users/google-login]', err?.code, err?.message || err);
    return sendError(res, 500, 'Google login failed. Please try again.');
  }
}
