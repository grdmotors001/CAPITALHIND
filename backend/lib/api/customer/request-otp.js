// POST /api/customer/request-otp
// Body: { phone, vehicle_no, pan }  — 10-digit Indian mobile number (no country code).
//
// Login needs Mobile + (Vehicle No. or PAN) to match the same customer / loan record
// (checked below) before any OTP is sent.

import bcrypt from 'bcryptjs';
import { getSupabase } from '../_lib/supabase.js';
import { sendError, methodGuard } from '../_lib/auth.js';
import { sendOtpSms, generateOtp } from '../_lib/sms.js';

const OTP_TTL_MINUTES = 5;
const MAX_REQUESTS_PER_WINDOW = 3;
const WINDOW_MINUTES = 10;
const MAX_DETAIL_FAILS = 5;
const normVehicle = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;

  try {
    const { phone, vehicle_no, pan } = req.body || {};

    if (!phone || !/^[6-9]\d{9}$/.test(phone)) {
      return sendError(res, 422, 'Valid 10-digit mobile number required');
    }
    const vehicleNo = normVehicle(vehicle_no);
    const panNo = String(pan || '').trim().toUpperCase();
    if (!vehicleNo && !panNo) return sendError(res, 422, 'Please enter either the vehicle number or the PAN number.');
    if (panNo && !/^[A-Z]{5}\d{4}[A-Z]$/.test(panNo)) return sendError(res, 422, 'Please enter a valid PAN number (e.g. ABCDE1234F).');

    const supabase = getSupabase();

    // Too many wrong detail attempts for this phone -> temporarily block (stops guessing PAN / vehicle).
    const failStart = new Date(Date.now() - WINDOW_MINUTES * 60 * 1000).toISOString();
    const { count: failCount } = await supabase
      .from('otp_codes')
      .select('id', { count: 'exact', head: true })
      .eq('phone', phone)
      .eq('purpose', 'customer_detail_fail')
      .gte('created_at', failStart);
    if ((failCount || 0) >= MAX_DETAIL_FAILS) {
      return sendError(res, 429, 'Too many incorrect attempts. Please try again after some time.');
    }

    // Mobile is required + whichever of (Vehicle No. or PAN) was given must match a single customer / loan.
    const { data: profiles } = await supabase
      .from('customer_profiles')
      .select('id, pan')
      .eq('phone', phone);
    const profileIds = (profiles || [])
      .filter((p) => !panNo || String(p.pan || '').trim().toUpperCase() === panNo)
      .map((p) => p.id);

    let matched = false;
    if (profileIds.length) {
      if (!vehicleNo) {
        matched = true; // mobile + PAN match
      } else {
        const { data: loans } = await supabase
          .from('loan_applications')
          .select('vehicle_no')
          .in('customer_id', profileIds);
        matched = (loans || []).some((l) => normVehicle(l.vehicle_no) === vehicleNo);
      }
    }

    if (!matched) {
      await supabase.from('otp_codes').insert({
        phone, otp_hash: 'x', purpose: 'customer_detail_fail',
        expires_at: new Date(Date.now() + WINDOW_MINUTES * 60 * 1000).toISOString(),
      });
      return sendError(res, 404, 'Details did not match. Please enter the mobile number and vehicle number / PAN exactly as in the loan record, or contact the branch.');
    }

    // Rate-limit: max MAX_REQUESTS_PER_WINDOW OTP requests per phone per window.
    const windowStart = new Date(Date.now() - WINDOW_MINUTES * 60 * 1000).toISOString();
    const { count } = await supabase
      .from('otp_codes')
      .select('id', { count: 'exact', head: true })
      .eq('phone', phone)
      .gte('created_at', windowStart);

    if ((count || 0) >= MAX_REQUESTS_PER_WINDOW) {
      return sendError(res, 429, 'Too many attempts. Please try again after some time.');
    }

    const otp = generateOtp();
    const otpHash = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000).toISOString();

    const { error: insertError } = await supabase.from('otp_codes').insert({
      phone,
      otp_hash: otpHash,
      purpose: 'customer_login',
      expires_at: expiresAt,
    });

    if (insertError) {
      console.error('[customer/request-otp] insert', insertError.message);
      return sendError(res, 500, 'There was a problem sending the OTP. Please try again.');
    }

    await sendOtpSms(phone, otp);

    return res.status(200).json({
      success: true,
      message: `OTP has been sent to ${phone}. It is valid for ${OTP_TTL_MINUTES} minutes.`,
      expires_in_seconds: OTP_TTL_MINUTES * 60,
    });
  } catch (err) {
    console.error('[customer/request-otp] unhandled', err);
    return sendError(res, 500, 'There was a problem sending the OTP. Please try again.');
  }
}
