import { useEffect, useState, useCallback, useRef } from 'react';

// fetchPage({ page, limit, q }) -> { rows, total, extra? }
// deps: extra values (e.g. active tab) that should reset to page 1 and reload.
// refreshMs: optional silent auto-refresh of the current page.
export function usePagedList(fetchPage, { initialLimit = 25, deps = [], refreshMs = 0 } = {}) {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [extra, setExtra] = useState(null);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(initialLimit);
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const reqId = useRef(0);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;

  useEffect(() => { const t = setTimeout(() => setDebouncedQ(q), 350); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(1); }, [debouncedQ, limit, ...deps]); // eslint-disable-line

  const load = useCallback(async (silent = false) => {
    const id = ++reqId.current; // ignore stale responses
    if (!silent) setLoading(true);
    setError('');
    try {
      const r = await fetchRef.current({ page, limit, q: debouncedQ });
      if (id !== reqId.current) return;
      setRows(r.rows || []); setTotal(r.total || 0); setExtra(r.extra ?? null);
    } catch (e) {
      if (id === reqId.current) setError(e.message || 'Could not load data');
    } finally {
      if (id === reqId.current && !silent) setLoading(false);
    }
  }, [page, limit, debouncedQ, ...deps]); // eslint-disable-line

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!refreshMs) return undefined;
    const t = setInterval(() => load(true), refreshMs);
    return () => clearInterval(t);
  }, [load, refreshMs]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [totalPages, page]);

  return { rows, setRows, total, extra, page, setPage, limit, setLimit, q, setQ, loading, error, reload: () => load(), totalPages };
}
