// POST /api/customer/wa-verify-otp  { phone, otp }  — Salary King WhatsApp login, step 2.
import bcrypt from 'bcryptjs';
import { getSupabase } from '../_lib/supabase.js';
import { signToken, sendError, methodGuard } from '../_lib/auth.js';
import { customerApprovalBlock } from '../_lib/customerApproval.js';

const COLS = 'id, full_name, phone, email, role, is_active, approval_status, account_scope';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  try {
    const phone = String(req.body?.phone || '');
    const otp = String(req.body?.otp || '');
    if (!/^[6-9]\d{9}$/.test(phone) || !/^\d{6}$/.test(otp)) return sendError(res, 422, 'Enter the 6-digit OTP.');
    const s = getSupabase();
    const { data: row, error } = await s.from('otp_codes').select('id, otp_hash, attempts, expires_at, consumed_at')
      .eq('phone', phone).eq('purpose', 'salaryking_login').order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    if (!row || row.consumed_at || new Date(row.expires_at) < new Date()) return sendError(res, 401, 'The OTP has expired. Please request a new one.');
    if (row.attempts >= 5) return sendError(res, 429, 'Too many incorrect attempts. Please request a new OTP.');
    if (!(await bcrypt.compare(otp, row.otp_hash))) {
      await s.from('otp_codes').update({ attempts: row.attempts + 1 }).eq('id', row.id);
      return sendError(res, 401, 'Incorrect OTP. Please try again.');
    }
    await s.from('otp_codes').update({ consumed_at: new Date().toISOString() }).eq('id', row.id);

    let { data: user, error: ue } = await s.from('users').select(COLS).eq('phone', phone).maybeSingle();
    if (ue) throw ue;
    if (user && user.role !== 'customer') return sendError(res, 409, 'This number belongs to a staff account. Please contact the branch.');
    if (!user) {
      // Existing loan customers need admin approval (same rule as Google login). New people can only apply.
      const { data: profile, error: pe } = await s.from('customer_profiles').select('full_name').eq('phone', phone).limit(1).maybeSingle();
      if (pe) throw pe;
      const { data: created, error: ce } = await s.from('users').insert({
        full_name: profile?.full_name || 'Customer', phone, role: 'customer', auth_provider: 'otp', is_active: true,
        approval_status: profile ? 'pending' : 'approved', account_scope: profile ? 'full' : 'apply_only',
      }).select(COLS).single();
      if (ce) throw ce;
      user = created;
    }
    if (!user.is_active) return sendError(res, 403, 'This account is deactivated. Please contact the branch.');
    const block = customerApprovalBlock(user);
    if (block) return sendError(res, block.status, block.message, { code: block.code });

    const token = signToken({ type: 'app_user', user_id: user.id, role: user.role });
    const { id, full_name, email, role } = user;
    return res.status(200).json({ success: true, token, role, user: { id, full_name, phone, email, role } });
  } catch (e) {
    console.error('[customer/wa-verify-otp]', e?.message || e);
    return sendError(res, 500, 'Login failed. Please try again.');
  }
}
