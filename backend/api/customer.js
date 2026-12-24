// Hobby-plan grouped Vercel Function. One function per API domain/role.
import route_google_login_0 from '../lib/api/customer/google-login.js';
import route_my_loans_1 from '../lib/api/customer/my-loans.js';
import route_request_otp_2 from '../lib/api/customer/request-otp.js';
import route_verify_otp_3 from '../lib/api/customer/verify-otp.js';
import route_apply_loan_4 from '../lib/api/customer/apply-loan.js';
import route_loan_schedule_5 from '../lib/api/customer/loan-schedule.js';

import route_wa_request from '../lib/api/customer/wa-request-otp.js';
import route_wa_verify from '../lib/api/customer/wa-verify-otp.js';

import route_my_profile from '../lib/api/customer/my-profile.js';
import route_password_login from '../lib/api/customer/password-login.js';

const routes = {
  '/my-profile': route_my_profile,
  '/password-login': route_password_login,
  '/wa-request-otp': route_wa_request,
  '/wa-verify-otp': route_wa_verify,
  '/google-login': route_google_login_0,
  '/my-loans': route_my_loans_1,
  '/request-otp': route_request_otp_2,
  '/verify-otp': route_verify_otp_3,
  '/apply-loan': route_apply_loan_4,
  '/loan-schedule': route_loan_schedule_5,
};

export default async function handler(req, res) {
  const rawPath = req.query?.path;
  const routePath = '/' + (Array.isArray(rawPath) ? rawPath.join('/') : String(rawPath || '').replace(/^\/+|\/+$/g, ''));
  const route = routes[routePath];

  if (!route) {
    return res.status(404).json({ success: false, error: `API route not found: ${routePath}` });
  }

  return route(req, res);
}
