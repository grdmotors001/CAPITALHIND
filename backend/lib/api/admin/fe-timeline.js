// GET /api/admin/fe-timeline                      -> { executives }
// GET /api/admin/fe-timeline?fe_id=&date=YYYY-MM-DD -> { events } for that IST day:
//   attendance punches (from GRD), photo uploads and EMI receipts. No live tracking.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { getGrdBaseUrl, fetchGrdEmployeeAttendance } from '../_lib/grd.js';
import { DOC_SLOTS } from '../_lib/kycDocs.js';

const DOC_LABELS = Object.fromEntries([...Object.values(DOC_SLOTS).flat(), ['repo_photo', 'Repo photo']]);
const clean = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
const coord = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

// GRD punch rows of one employee. Match by id / code; by name only when GRD gives neither.
export function ownPunches(rows, employee) {
  const e = employee || {};
  const same = (a, b) => a != null && b != null && a !== '' && clean(a) === clean(b);
  return (rows || []).filter((r) => {
    if (r.employee_id != null && e.id != null) return same(r.employee_id, e.id);
    if (r.employee_code && (e.employee_code || e.code)) return same(r.employee_code, e.employee_code || e.code);
    return same(r.employee_name, e.employee_name || e.full_name || e.name);
  });
}

async function attendancePunches(fe, date, session) {
  const secret = process.env.CHFPL_GRD_BRIDGE_SECRET || '';
  if (!secret) return { punches: [], note: 'Attendance: CHFPL_GRD_BRIDGE_SECRET is not set.' };
  const mobile = String(fe.phone || '').replace(/\D/g, '').slice(-10);
  if (mobile.length < 10) return { punches: [], note: 'Attendance: this FE has no mobile number, so HR record cannot be matched.' };
  const found = await fetchGrdEmployeeAttendance({ mobile, month: date.slice(0, 7) });
  if (!found.linked) return { punches: [], note: 'Attendance: no single HR employee has this FE\'s mobile number.' };

  const prefix = String(process.env.GRD_HR_BRIDGE_PREFIX || 'integration').replace(/^\/+|\/+$/g, '');
  const res = await fetch(`${getGrdBaseUrl()}/${prefix}/hr/punch-log?from=${date}&to=${date}`, {
    headers: { 'X-GRD-BRIDGE-SECRET': secret, 'X-CHFPL-USER-ID': String(session.user_id), 'X-CHFPL-USER-NAME': 'Admin', Accept: 'application/json' },
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new Error(data.error || `GRD punch log failed (${res.status})`);
  return { punches: ownPunches(data.rows, found.employee), note: '' };
}

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireAdminAuth(req, res);
  if (!session) return;
  try {
    const s = getSupabase();
    const feId = String(req.query?.fe_id || '').trim();
    if (!feId) {
      const { data, error } = await s.from('users').select('id, full_name, is_active').eq('role', 'field_executive').order('full_name');
      if (error) throw error;
      return res.status(200).json({ success: true, executives: data || [] });
    }
    const date = String(req.query?.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return sendError(res, 422, 'Please select a date.');
    const start = new Date(`${date}T00:00:00+05:30`);
    if (Number.isNaN(start.getTime())) return sendError(res, 422, 'Please select a valid date.');
    const from = start.toISOString();
    const to = new Date(start.getTime() + 24 * 3600 * 1000).toISOString();

    const { data: fe, error: feErr } = await s.from('users').select('id, full_name, phone')
      .eq('id', feId).eq('role', 'field_executive').maybeSingle();
    if (feErr) throw feErr;
    if (!fe) return sendError(res, 404, 'Field Executive not found.');

    const loanCols = 'loan_applications(application_no, loan_account_no, vehicle_no, customer_profiles(full_name))';
    const [receipts, photos, attendance] = await Promise.all([
      s.from('loan_receipts').select(`receipt_no, amount, collected_at, collect_latitude, collect_longitude, collect_accuracy_m, collect_location_status, ${loanCols}`)
        .eq('entered_by', feId).eq('collection_source', 'field_executive').gte('collected_at', from).lt('collected_at', to),
      s.from('fe_location_events').select(`happened_at, doc_type, latitude, longitude, accuracy_m, location_status, ${loanCols}`)
        .eq('fe_user_id', feId).gte('happened_at', from).lt('happened_at', to),
      attendancePunches(fe, date, session).catch((e) => {
        console.error('[admin/fe-timeline] attendance', e.message);
        return { punches: [], note: 'Attendance could not be loaded from HR right now.' };
      }),
    ]);

    const notes = [];
    if (receipts.error) { console.error('[admin/fe-timeline]', receipts.error.message); notes.push('Receipts not loaded (run migration 0063).'); }
    if (photos.error) { console.error('[admin/fe-timeline]', photos.error.message); notes.push('Photos not loaded (run migration 0064).'); }
    if (attendance.note) notes.push(attendance.note);

    const loanText = (l) => [l?.customer_profiles?.full_name, l?.loan_account_no || l?.application_no, l?.vehicle_no].filter(Boolean).join(' · ');
    const events = [
      ...(receipts.data || []).map((r) => ({
        type: 'receipt', time: r.collected_at, title: `Receipt ₹${Number(r.amount || 0).toLocaleString('en-IN')} (${r.receipt_no})`, detail: loanText(r.loan_applications),
        latitude: coord(r.collect_latitude), longitude: coord(r.collect_longitude), accuracy_m: coord(r.collect_accuracy_m), location_status: r.collect_location_status,
      })),
      ...(photos.data || []).map((p) => ({
        type: 'photo', time: p.happened_at, title: DOC_LABELS[p.doc_type] || 'Photo / document', detail: loanText(p.loan_applications),
        latitude: coord(p.latitude), longitude: coord(p.longitude), accuracy_m: coord(p.accuracy_m), location_status: p.location_status,
      })),
      ...attendance.punches.map((x) => ({
        type: 'attendance', time: x.punched_at, title: x.kind === 'in' ? 'Punch In' : 'Punch Out',
        detail: [x.location, x.distance_m != null ? `${Math.round(x.distance_m)} m from outlet` : ''].filter(Boolean).join(' · '),
        latitude: coord(x.latitude), longitude: coord(x.longitude), accuracy_m: null, location_status: null,
      })),
    ].sort((a, b) => new Date(a.time) - new Date(b.time));

    return res.status(200).json({ success: true, events, notes });
  } catch (e) {
    console.error('[admin/fe-timeline] unhandled', e);
    return sendError(res, 500, 'Could not load FE timeline.');
  }
}
