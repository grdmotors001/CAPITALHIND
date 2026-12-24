// POST /api/customer/password-login  { identifier, password } — Salary King.
import bcrypt from 'bcryptjs';
import { getSupabase } from '../_lib/supabase.js';
import { signToken, sendError, methodGuard } from '../_lib/auth.js';
import { customerApprovalBlock } from '../_lib/customerApproval.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  try {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!identifier || !password) return sendError(res, 422, 'Enter your mobile/e-mail and password.');
    const s = getSupabase();
    const { count } = await s.from('otp_codes').select('id', { count: 'exact', head: true }).eq('phone', identifier)
      .eq('purpose', 'sk_password_fail').gte('created_at', new Date(Date.now() - 600000).toISOString());
    if ((count || 0) >= 5) return sendError(res, 429, 'Too many incorrect attempts. Try again after 10 minutes.');
    const { data, error } = await s.from('users')
      .select('id, full_name, phone, email, role, password_hash, is_active, approval_status')
      .eq('role', 'customer').eq(identifier.includes('@') ? 'email' : 'phone', identifier).limit(2);
    if (error) throw error;
    const user = data.length === 1 ? data[0] : null;
    if (!user?.password_hash || !(await bcrypt.compare(password, user.password_hash))) {
      await s.from('otp_codes').insert({ phone: identifier, otp_hash: 'x', purpose: 'sk_password_fail', expires_at: new Date().toISOString() });
      return sendError(res, 401, 'Incorrect details. If you have not set a password, use Google or WhatsApp login.');
    }
    if (!user.is_active) return sendError(res, 403, 'This account is deactivated. Please contact the branch.');
    const block = customerApprovalBlock(user);
    if (block) return sendError(res, block.status, block.message, { code: block.code });
    const { id, full_name, phone, email, role } = user;
    return res.status(200).json({ success: true, role, token: signToken({ type: 'app_user', user_id: id, role }), user: { id, full_name, phone, email, role } });
  } catch (e) {
    console.error('[customer/password-login]', e?.message || e);
    return sendError(res, 500, 'Login failed. Please try again.');
  }
}
