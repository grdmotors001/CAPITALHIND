// GET /api/users/my-attendance?month=YYYY-MM
// Any logged-in CHFPL user sees THEIR OWN attendance. The data lives in GRD (source of truth);
// we look the employee up there by this account's own mobile number, never a client-supplied id.
import jwt from 'jsonwebtoken';
import { getSupabase } from '../_lib/supabase.js';
import { sendError } from '../_lib/auth.js';
import { fetchGrdEmployeeAttendance } from '../_lib/grd.js';
import { buildAttendanceDays, summarizeDays } from '../_lib/hrAttendance.js';

const JWT_SECRET = process.env.JWT_SECRET;
const USER_ROLES = ['field_executive', 'tele_caller', 'customer', 'do', 'team_leader', 'admin'];

function getAccount(req, res) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) { sendError(res, 401, 'Not logged in. Please login again.'); return null; }
  if (!JWT_SECRET) { sendError(res, 500, 'JWT_SECRET env var is not set'); return null; }
  try {
    const d = jwt.verify(token, JWT_SECRET);
    if (d.type === 'admin_user' && d.role === 'admin' && d.user_id) return { table: 'users', id: d.user_id, col: 'phone' };
    if (d.type === 'app_user' && d.user_id && USER_ROLES.includes(d.role)) return { table: 'users', id: d.user_id, col: 'phone' };
    if (d.type === 'dealer_user' && d.dealer_user_id) return { table: 'dealer_users', id: d.dealer_user_id, col: 'phone' };
    if (d.type === 'staff_user' && d.staff_user_id) return { table: 'staff_accounts', id: d.staff_user_id, col: 'contact_mobile' };
    sendError(res, 401, 'Invalid session. Please login again.');
    return null;
  } catch {
    sendError(res, 401, 'Session expired. Please login again.');
    return null;
  }
}

const istNow = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString();

export default async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return sendError(res, 405, 'Method not allowed'); }
  const account = getAccount(req, res);
  if (!account) return;

  let month = String(req.query?.month || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) month = istNow().slice(0, 7);

  try {
    const supabase = getSupabase();
    const { data: row, error } = await supabase.from(account.table).select(account.col).eq('id', account.id).maybeSingle();
    if (error) { console.error('[users/my-attendance] account lookup', error.message); return sendError(res, 500, 'Could not load your account.'); }
    const mobile = String(row?.[account.col] || '').replace(/\D/g, '').slice(-10);
    if (mobile.length < 10) return res.status(200).json({ success: true, linked: false, reason: 'no_mobile', month });

    let grd;
    try {
      grd = await fetchGrdEmployeeAttendance({ mobile, month });
    } catch (e) {
      console.error('[users/my-attendance] GRD', e.message);
      return sendError(res, 502, 'Attendance service is not reachable right now. Please try again shortly.');
    }
    if (!grd.linked) return res.status(200).json({ success: true, linked: false, reason: grd.reason || 'not_found', month });

    const today = grd.today || istNow().slice(0, 10);
    const days = buildAttendanceDays({ month, employee: grd.employee, attendance: grd.attendance, off: grd.off, today });
    return res.status(200).json({ success: true, linked: true, month, employee: grd.employee, stats: summarizeDays(days), days });
  } catch (err) {
    console.error('[users/my-attendance] unhandled', err);
    return sendError(res, 500, 'Could not load attendance');
  }
}
