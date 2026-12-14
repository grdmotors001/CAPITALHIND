// Supabase ek request me max 1000 rows deta hai; ye saare pages padh leta hai.
export async function fetchAllRows(build, size = 1000) {
  const rows = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await build().range(from, from + size - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < size) return rows;
  }
}

// Lambi .in() list URL limit todti hai, isliye tukdon me.
export async function fetchByIds(ids, build, size = 200) {
  const rows = [];
  for (let i = 0; i < ids.length; i += size) {
    const chunk = ids.slice(i, i + size);
    rows.push(...await fetchAllRows(() => build(chunk)));
  }
  return rows;
}
