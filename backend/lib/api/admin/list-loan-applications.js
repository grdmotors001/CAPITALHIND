// GET /api/admin/list-loan-applications
//
// Lists loan applications across dealers for the admin "Loan Application" screen.
// Admin-only (JWT).
//
// Query params (all optional):
//   page, limit      server-side pagination (without `page` => old behaviour, first 200 rows)
//   q                search: loan a/c no, application no, register no, customer name/mobile
//   tab              bill | fe | do | tvr   (same buckets as the UI tabs)
//   grd_only=1       only GRD Motors dealers
//   source=salaryking|grd|manual   only loans that came from that source
//
// With `page`, response also carries { total, page, limit, counts } where counts
// holds the tab totals { all, bill, fe, do, tvr, grd } for the tab badges.

import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
import { parsePaging, cleanSearch, customerIdsMatching } from './_paging.js';

// Header sorting: UI sort key -> DB order column (whitelist).
const SORT_COLUMNS = {
  application: 'application_no',
  customer: 'customer_profiles(full_name)',
  dealer: 'dealer_master(dealer_name)',
  vehicle: 'vehicle_model_master(model_name)',
  amount: 'loan_amount_requested',
  approved_at: 'approved_at',
  do_valid: 'approval_valid_until',
  tvr: 'tvr_done_at',
  status: 'application_status',
  cibil: 'cibil_score',
  fi_recommendation: 'fi_reports(recommendation)',
  fi_remarks: 'fi_reports(remarks)',
  loan_account_no: 'loan_account_no',
  fe: 'users(full_name)',
  assigned_at: 'assigned_at',
  submitted_at: 'submitted_at',
  created_at: 'created_at',
  hold_remarks: 'do_hold_remarks',
};

const TVR_DONE_OR_PENDING = '(submitted,hold,failed,verified)';

// Same bucket logic as statusFor() in client/apps/admin/LoanApplications.jsx
// Opened loans (loan_account_no set) never show in pending buckets; they live in Loan Cases.
// DO validity is 30 days (approval_valid_until, set in do/decide). Same date rule as create-loan.
function applyTab(query, tab) {
  const today = new Date().toISOString().slice(0, 10);
  const open = () => query.is('loan_account_no', null);
  const valid = `approval_valid_until.is.null,approval_valid_until.gte.${today}`;
  switch (tab) {
    case 'assign':
      return open().in('application_status', ['submitted', 'fi_pending']).is('assigned_fe_id', null);
    case 'pending':
      return open().or(`application_status.in.(draft,submitted,fi_pending,fi_done),and(application_status.in.(approved,sanctioned),or(${valid}))`);
    case 'fe':
      return open().in('application_status', ['fi_pending', 'submitted']).not('assigned_fe_id', 'is', null);
    case 'do':
      return open().or(`and(application_status.eq.fi_done,tvr_status.eq.verified,do_hold_remarks.is.null),and(application_status.eq.approved,tvr_status.eq.submitted,or(${valid}))`);
    case 'hold':
      return open().eq('application_status', 'fi_done').not('do_hold_remarks', 'is', null);
    case 'tvr':
      return open().or(`and(application_status.eq.fi_done,or(tvr_status.is.null,tvr_status.neq.verified)),and(application_status.eq.approved,tvr_status.in.(hold,failed),or(${valid}))`);
    case 'bill':
      return open().eq('application_status', 'approved').not('tvr_status', 'in', '(submitted,hold,failed)').or(valid);
    case 'review':
      return open().not('grd_billed_at', 'is', null).neq('application_status', 'rejected');
    case 'loan':
      return query.not('loan_account_no', 'is', null);
    case 'expired':
      return open().in('application_status', ['approved', 'sanctioned']).lt('approval_valid_until', today);
    case 'rejected':
      return query.eq('application_status', 'rejected');
    default:
      return query;
  }
}

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;

  const session = requireAdminAuth(req, res);
  if (!session) return;

  try {
    const supabase = getSupabase();
    const grdOnly = String(req.query?.grd_only || '') === '1';
    const sourceRaw = String(req.query?.source || '').toLowerCase();
    const sourceFilter = ['salaryking', 'grd', 'manual'].includes(sourceRaw) ? sourceRaw : '';
    const pg = parsePaging(req.query, { defaultLimit: 25, maxLimit: 200 });
    const q = cleanSearch(req.query?.q);
    const tab = String(req.query?.tab || '');
    const sortKey = String(req.query?.sort || '');
    const sortColumn = Object.hasOwn(SORT_COLUMNS, sortKey) ? SORT_COLUMNS[sortKey] : null;
    const ascending = req.query?.dir !== 'desc';

    // !inner makes the GRD filter really filter the applications (not only blank the embedded dealer)
    const dealerEmbed = grdOnly
      ? 'dealer_master!inner ( dealer_name, dealer_code, grd_dealer_id )'
      : 'dealer_master ( dealer_name, dealer_code, grd_dealer_id )';

    const searchIds = q ? await customerIdsMatching(supabase, q) : [];

    // Keep the list working even if the new columns (migration 0043 / 0044) are not in the DB yet.
    const OPTIONAL_COLS = 'grd_bill_no, grd_billed_at, tvr_remarks, tvr_done_by_name, tvr_done_at, vehicle_condition, do_hold_remarks, source,';
    const buildQuery = (optionalCols) => {
      let query = supabase
        .from('loan_applications')
        .select(`
        id, application_no, application_status, tvr_status, physical_register_serial_no, cibil_score, cibil_checked_at,
        loan_amount_requested, tenure_months, submitted_at, created_at, assigned_fe_id, assigned_at,
        loan_account_no, case_status, lifecycle_status, approval_valid_until, approved_at, approved_by, ${optionalCols} vehicle_model_id, vehicle_price, down_payment,
        ${dealerEmbed},
        customer_profiles ( full_name, phone ),
        vehicle_model_master ( model_name ),
        fi_reports ( recommendation, remarks, created_at )${sortKey === 'fe' ? ', users!assigned_fe_id ( full_name )' : ''}
      `, { count: 'exact' });

      if (grdOnly) query = query.not('dealer_master.grd_dealer_id', 'is', null);
      if (sourceFilter) query = query.eq('source', sourceFilter);
      query = applyTab(query, tab);

      if (q) {
        const parts = [`application_no.ilike.%${q}%`, `loan_account_no.ilike.%${q}%`, `physical_register_serial_no.ilike.%${q}%`];
        if (searchIds.length) parts.push(`customer_id.in.(${searchIds.join(',')})`);
        query = query.or(parts.join(','));
      }

      if (sortColumn) query = query.order(sortColumn, { ascending, nullsFirst: false }).order('id', { ascending: false });
      else query = query.order('created_at', { ascending: false });
      return pg.hasPage ? query.range(pg.from, pg.to) : query.limit(200);
    };

    let { data, count, error } = await buildQuery(OPTIONAL_COLS);
    if (error && /column|does not exist|schema cache/i.test(error.message || '')) {
      console.warn('[admin/list-loan-applications] optional columns missing, retrying without them:', error.message);
      ({ data, count, error } = await buildQuery(''));
    }
    if (error) {
      console.error('[admin/list-loan-applications]', error.message);
      return sendError(res, 500, 'Could not load applications');
    }

    const feIds = [...new Set((data || []).map((r) => r.assigned_fe_id).filter(Boolean))];
    let feNames = {};
    if (feIds.length) {
      const { data: feUsers } = await supabase.from('users').select('id, full_name').in('id', feIds);
      feNames = Object.fromEntries((feUsers || []).map((u) => [u.id, u.full_name]));
    }

    // If a DO approved it, their name (from application_status_history); for old imported cases, the `approved_by` text from Excel.
    let approverNames = {};
    try {
      const rowIds = (data || []).map((r) => r.id);
      if (rowIds.length) {
        const { data: hist } = await supabase.from('application_status_history')
          .select('loan_application_id, changed_by, created_at').in('loan_application_id', rowIds).eq('to_status', 'approved').not('changed_by', 'is', null)
          .order('created_at', { ascending: true });
        const latest = {};
        (hist || []).forEach((h) => { latest[h.loan_application_id] = h.changed_by; });
        const userIds = [...new Set(Object.values(latest))];
        if (userIds.length) {
          const { data: us } = await supabase.from('users').select('id, full_name').in('id', userIds);
          const byId = Object.fromEntries((us || []).map((u) => [u.id, u.full_name]));
          approverNames = Object.fromEntries(Object.entries(latest).map(([appId, uid]) => [appId, byId[uid] || null]));
        }
      }
    } catch (e) { console.warn('[admin/list-loan-applications] approver lookup:', e.message || e); }

    const applications = (data || []).map((row) => {
      const fi = Array.isArray(row.fi_reports) ? row.fi_reports[0] : row.fi_reports;
      return {
        id: row.id,
        application_no: row.application_no,
        application_status: row.application_status,
        tvr_status: row.tvr_status,
        physical_register_serial_no: row.physical_register_serial_no,
        cibil_score: row.cibil_score,
        cibil_checked_at: row.cibil_checked_at,
        loan_amount_requested: row.loan_amount_requested,
        tenure_months: row.tenure_months,
        submitted_at: row.submitted_at,
        created_at: row.created_at,
        loan_account_no: row.loan_account_no ?? null,
        case_status: row.case_status ?? null,
        lifecycle_status: row.lifecycle_status ?? null,
        vehicle_condition: row.vehicle_condition ?? null,
        tvr_remarks: row.tvr_remarks ?? null,
        tvr_done_by_name: row.tvr_done_by_name ?? null,
        tvr_done_at: row.tvr_done_at ?? null,
        do_hold_remarks: row.do_hold_remarks ?? null,
        source: row.source ?? null,
        grd_bill_no: row.grd_bill_no ?? null,
        grd_billed_at: row.grd_billed_at ?? null,
        vehicle_model_id: row.vehicle_model_id ?? null,
        vehicle_price: row.vehicle_price ?? null,
        down_payment: row.down_payment ?? null,
        approval_valid_until: row.approval_valid_until ?? null,
        approved_at: row.approved_at ?? null,
        do_approved_by_name: approverNames[row.id] || row.approved_by || null,
        dealer_name: row.dealer_master?.dealer_name ?? null,
        dealer_code: row.dealer_master?.dealer_code ?? null,
        grd_dealer_id: row.dealer_master?.grd_dealer_id ?? null,
        customer_name: row.customer_profiles?.full_name ?? null,
        customer_phone: row.customer_profiles?.phone ?? null,
        vehicle_model: row.vehicle_model_master?.model_name ?? null,
        assigned_fe_id: row.assigned_fe_id,
        assigned_fe_name: row.assigned_fe_id ? (feNames[row.assigned_fe_id] || null) : null,
        assigned_at: row.assigned_at,
        fi_recommendation: fi?.recommendation ?? null,
        fi_remarks: fi?.remarks ?? null,
      };
    });

    // Tab badge counts: cheap head-only count queries, run only for paginated calls
    let counts = null;
    if (pg.hasPage) {
      const head = () => supabase.from('loan_applications').select('id', { count: 'exact', head: true });
      const keys = ['assign', 'pending', 'fe', 'do', 'hold', 'tvr', 'bill', 'review', 'loan', 'expired', 'rejected'];
      const results = await Promise.all([
        ...keys.map((k) => applyTab(head(), k)),
        supabase.from('loan_applications')
          .select('id, dealer_master!inner(grd_dealer_id)', { count: 'exact', head: true })
          .not('dealer_master.grd_dealer_id', 'is', null),
        // 0 when migration 0057 has not been run yet (the query just errors, count stays null)
        supabase.from('loan_applications').select('id', { count: 'exact', head: true }).eq('source', 'salaryking'),
      ]);
      counts = Object.fromEntries([...keys, 'grd', 'salaryking'].map((k, i) => [k, results[i].count || 0]));
    }

    res.status(200).json({
      success: true,
      applications,
      total: count ?? applications.length,
      page: pg.hasPage ? pg.page : 1,
      limit: pg.hasPage ? pg.limit : applications.length,
      counts,
    });
  } catch (err) {
    console.error('[admin/list-loan-applications] unhandled', err);
    return sendError(res, 500, 'Could not load applications');
  }
}
