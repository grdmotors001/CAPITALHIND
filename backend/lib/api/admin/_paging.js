// Shared helpers for server-side pagination (admin list endpoints).
export function parsePaging(query, { defaultLimit = 25, maxLimit = 200 } = {}) {
  const hasPage = query?.page !== undefined;
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query?.limit, 10) || defaultLimit));
  const page = Math.max(1, parseInt(query?.page, 10) || 1);
  return { hasPage, page, limit, from: (page - 1) * limit, to: (page - 1) * limit + limit - 1 };
}

// strip chars that would break PostgREST or()/ilike filters
export function cleanSearch(q) {
  return String(q || '').trim().replace(/[,()%*\\]/g, ' ').replace(/\s+/g, ' ').slice(0, 60);
}

// customer ids whose name/phone matches the search text
export async function customerIdsMatching(supabase, q) {
  const { data } = await supabase
    .from('customer_profiles')
    .select('id')
    .or(`full_name.ilike.%${q}%,phone.ilike.%${q}%`)
    .limit(500);
  return (data || []).map((r) => r.id);
}

// dealer ids whose name / code matches the search text (so loans can be found by dealer)
export async function dealerIdsMatching(supabase, q) {
  const { data } = await supabase
    .from('dealer_master')
    .select('id')
    .or(`dealer_name.ilike.%${q}%,dealer_code.ilike.%${q}%`)
    .limit(200);
  return (data || []).map((r) => r.id);
}
