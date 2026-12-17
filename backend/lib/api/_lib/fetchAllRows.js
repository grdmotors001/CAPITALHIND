// Supabase returns at most 1000 rows per request; this reads all the pages.
export async function fetchAllRows(build, size = 1000) {
  const rows = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await build().range(from, from + size - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < size) return rows;
  }
}

// A long .in() list exceeds the URL limit, so it is done in chunks.
export async function fetchByIds(ids, build, size = 200) {
  const rows = [];
  for (let i = 0; i < ids.length; i += size) {
    const chunk = ids.slice(i, i + size);
    rows.push(...await fetchAllRows(() => build(chunk)));
  }
  return rows;
}
