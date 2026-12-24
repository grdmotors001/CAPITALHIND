// POST /api/customer/wa-request-otp  { phone }  — Salary King WhatsApp login, step 1.
import bcrypt from 'bcryptjs';
import { getSupabase } from '../_lib/supabase.js';
import { sendError, methodGuard } from '../_lib/auth.js';
import { sendViaWhatsApp, generateOtp } from '../_lib/sms.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  try {
    const phone = String(req.body?.phone || '');
    if (!/^[6-9]\d{9}$/.test(phone)) return sendError(res, 422, 'Please enter a valid 10-digit mobile number.');
    const s = getSupabase();
    // Limits: this endpoint is open to anyone and every message costs money.
    const sent = async (minutes, onlyPhone) => {
      let q = s.from('otp_codes').select('id', { count: 'exact', head: true }).eq('purpose', 'salaryking_login')
        .gte('created_at', new Date(Date.now() - minutes * 60000).toISOString());
      if (onlyPhone) q = q.eq('phone', phone);
      const { count, error } = await q;
      if (error) throw error;
      return count || 0;
    };
    if (await sent(10, true) >= 3 || await sent(1440, true) >= 8 || await sent(60, false) >= 100) {
      return sendError(res, 429, 'Too many OTP requests. Please try again later.');
    }
    const otp = generateOtp();
    const { error } = await s.from('otp_codes').insert({
      phone, otp_hash: await bcrypt.hash(otp, 10), purpose: 'salaryking_login',
      expires_at: new Date(Date.now() + 5 * 60000).toISOString(),
    });
    if (error) throw error;
    await sendViaWhatsApp(phone, otp);
    return res.status(200).json({ success: true, message: 'OTP sent on WhatsApp. It is valid for 5 minutes.' });
  } catch (e) {
    console.error('[customer/wa-request-otp]', e?.message || e);
    return sendError(res, 500, 'Could not send the OTP on WhatsApp. Please try again.');
  }
}
