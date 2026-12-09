// Shared helpers for FE cash handover (cashier panel + admin Cash Book).

// Supabase ek baar me max 1000 rows deta hai, isliye page-by-page.
export async function fetchAll(supabase, table, cols, apply) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(table).select(cols);
    if (apply) q = apply(q);
    const { data, error } = await q.range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// FE ne jo cash collect ki (collect-cash endpoint 'field_executive' source set karta hai).
export const feCashOnly = (q) => q.eq('collection_source', 'field_executive');

export const num = (v) => Number(v || 0);
