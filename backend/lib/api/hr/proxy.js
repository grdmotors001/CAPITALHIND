// /api/hr/*  -  HR module (admin only).
//
// GRD owns the HR data (employees, punches, attendance, salary, outlets, department timing,
// off/holidays). This handler checks the CHFPL admin session and forwards the call
// server-to-server to GRD with the bridge secret:
//
//   /api/hr/hr/employees?x=1  ->  <GRD_API_BASE_URL>/<GRD_HR_BRIDGE_PREFIX>/hr/employees?x=1
//
// Two helper calls are answered locally from CHFPL data:
//   GET /api/hr/auth/me  -> logged-in admin's name (salary slip "Issued by")
//   GET /api/hr/users    -> CHFPL accounts for the "Fill from User Master" picker
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';
import { getGrdBaseUrl } from '../_lib/grd.js';
import { checkPermission } from '../_lib/permissions.js';

const PREFIX = () => String(process.env.GRD_HR_BRIDGE_PREFIX || 'integration').replace(/^\/+|\/+$/g, '');
const trim10 = (v) => String(v || '').replace(/\D/g, '').slice(-10);

async function adminName(session) {
  const { data } = await getSupabase().from('users').select('full_name, phone').eq('id', session.user_id).maybeSingle();
  return { name: data?.full_name || 'Admin', phone: data?.phone || '' };
}

export default async function handler(req, res) {
  const session = requireAdminAuth(req, res);
  if (!session) return;

  const raw = req.query?.path;
  const path = (Array.isArray(raw) ? raw.join('/') : String(raw || '')).replace(/^\/+|\/+$/g, '');
  if (!path) return sendError(res, 404, 'HR route not found');

  if (path !== 'auth/me' && !(await checkPermission(req, res, 'hr', '/'))) return;

  try {
    if (path === 'auth/me' && req.method === 'GET') {
      const me = await adminName(session);
      return res.status(200).json({ success: true, user: { id: session.user_id, full_name: me.name, name: me.name } });
    }

    if (path === 'users' && req.method === 'GET') {
      const { data, error } = await getSupabase().from('users')
        .select('id, full_name, phone, role, is_active').order('full_name', { ascending: true });
      if (error) return sendError(res, 500, 'Could not load users.');
      const rows = (data || []).filter((u) => u.is_active !== false).map((u) => ({
        id: u.id, full_name: u.full_name || '', username: trim10(u.phone), mobile: trim10(u.phone), department: '', role: u.role,
      }));
      return res.status(200).json({ success: true, rows });
    }

    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return sendError(res, 405, 'Method not allowed');
    }

    const secret = process.env.CHFPL_GRD_BRIDGE_SECRET || '';
    if (!secret) return sendError(res, 500, 'CHFPL_GRD_BRIDGE_SECRET is not configured.');

    const incoming = new URL(req.url, 'http://local');
    const target = new URL(`${getGrdBaseUrl()}/${PREFIX()}/${path}`);
    incoming.searchParams.forEach((v, k) => { if (k !== 'path') target.searchParams.append(k, v); });

    const me = await adminName(session);
    const headers = {
      'X-GRD-BRIDGE-SECRET': secret,
      'X-CHFPL-USER-ID': String(session.user_id),
      'X-CHFPL-USER-NAME': encodeURIComponent(me.name),
      Accept: 'application/json',
    };
    let body;
    if (req.method === 'POST') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : {});
    }

    let upstream;
    try {
      upstream = await fetch(target, { method: req.method, headers, body, cache: 'no-store' });
    } catch (e) {
      console.error('[hr/proxy] GRD unreachable', e.message);
      return sendError(res, 502, 'HR service (GRD) is not reachable right now. Please try again shortly.');
    }

    const text = await upstream.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = null; }
    if (data === null) {
      console.error('[hr/proxy] non-JSON from GRD', upstream.status, target.pathname);
      return sendError(res, 502, `HR service returned an unexpected response (${upstream.status}). The GRD HR bridge may not be deployed yet.`);
    }
    if (!upstream.ok && data.success === undefined) data = { success: false, error: data.error || data.message || `HR request failed (${upstream.status})` };
    return res.status(upstream.status).json(data);
  } catch (err) {
    console.error('[hr/proxy] unhandled', err);
    return sendError(res, 500, 'Could not process HR request.');
  }
}
