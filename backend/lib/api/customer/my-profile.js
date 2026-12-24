// GET/PATCH/POST /api/customer/my-profile — Salary King profile.
// Phone and e-mail are read-only: they identify the account and are not re-verified here.
import bcrypt from 'bcryptjs';
import { getSupabase } from '../_lib/supabase.js';
import { sendError, requireUserAuth } from '../_lib/auth.js';

export default async function handler(req, res) {
  const session = requireUserAuth(req, res, ['customer']);
  if (!session) return;
  try {
    const s = getSupabase();
    const { data: u, error } = await s.from('users')
      .select('id, full_name, phone, email, profile_photo, password_hash, is_active').eq('id', session.user_id).maybeSingle();
    if (error) throw error;
    if (!u || !u.is_active) return sendError(res, 403, 'This account is not active.');
    const b = req.body || {};

    if (req.method === 'PATCH') {
      const full_name = String(b.full_name || '').trim().slice(0, 120);
      if (full_name.length < 2) return sendError(res, 422, 'Please enter your name.');
      const changes = { full_name };
      if (b.profile_photo) {
        const photo = String(b.profile_photo);
        if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > 300000) return sendError(res, 422, 'Please choose a smaller photo.');
        changes.profile_photo = photo;
      }
      const { error: e } = await s.from('users').update(changes).eq('id', u.id);
      if (e) throw e;
      Object.assign(u, changes);
    } else if (req.method === 'POST') {
      const next = String(b.new_password || '');
      if (next.length < 8 || next.length > 72) return sendError(res, 422, 'Password must be 8 to 72 characters.');
      if (u.password_hash && !(await bcrypt.compare(String(b.current_password || ''), u.password_hash))) return sendError(res, 422, 'Current password is incorrect.');
      u.password_hash = await bcrypt.hash(next, 10);
      const { error: e } = await s.from('users').update({ password_hash: u.password_hash }).eq('id', u.id);
      if (e) throw e;
    } else if (req.method !== 'GET') return sendError(res, 405, 'Method not allowed');

    const { full_name, phone, email, profile_photo } = u;
    return res.status(200).json({ success: true, profile: { full_name, phone, email, profile_photo, has_password: !!u.password_hash } });
  } catch (e) {
    console.error('[customer/my-profile]', e?.message || e);
    return sendError(res, 500, 'Could not process the request. Please try again.');
  }
}
