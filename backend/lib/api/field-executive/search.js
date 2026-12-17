// POST /api/field-executive/search { q } : naam / mobile / vehicle / DO / chassis no. se loan record (sirf dekhne ke liye).
import { getSupabase } from '../_lib/supabase.js';
import { requireUserAuth, sendError, methodGuard } from '../_lib/auth.js';
import { cleanSearch, customerIdsMatching } from '../admin/_paging.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;
  if (!requireUserAuth(req, res, ['field_executive'])) return;
  try {
    const q = cleanSearch(req.body?.q);
    const compact = q.replace(/[\s-]/g, '');
    if (compact.length < 4) return res.status(200).json({ success: true, results: [] });
    const s = getSupabase();
    const parts = [...['vehicle_no', 'chassis_no'].map((c) => `${c}.ilike.%${compact}%`),
      ...['do_no', 'application_no', 'loan_account_no'].map((c) => `${c}.ilike.%${q}%`)];
    const ids = await customerIdsMatching(s, q);
    if (ids.length) parts.push(`customer_id.in.(${ids.slice(0, 100).join(',')})`);
    const { data, error } = await s.from('loan_applications')
      .select(`id,application_no,loan_account_no,do_no,vehicle_no,chassis_no,case_status,application_status,
        customer_profiles(full_name,phone,address), vehicle_repossessions(repo_date)`)
      .or(parts.join(',')).order('id', { ascending: false }).limit(15);
    if (error) throw error;
    const results = data.map(({ customer_profiles: c, vehicle_repossessions: r, ...l }) => ({
      ...l, full_name: c?.full_name, phone: c?.phone, address: c?.address,
      repo_date: [r].flat()[0]?.repo_date || null,
    }));
    return res.status(200).json({ success: true, results });
  } catch (e) {
    console.error('[field-executive/search]', e.message || e);
    return sendError(res, 500, 'Search nahi hua.');
  }
}
