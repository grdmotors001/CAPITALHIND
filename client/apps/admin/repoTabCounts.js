import { useSyncExternalStore } from 'react';

// Tiny store so the Repo page can show its status counts (All / Hold / Available / Sold) on the header tabs.
let counts = {};
const subs = new Set();
export function setRepoCounts(next) {
  if (!next) return;
  const same = Object.keys(next).length === Object.keys(counts).length && Object.keys(next).every((k) => counts[k] === next[k]);
  if (same) return;
  counts = { ...next };
  subs.forEach((f) => f());
}
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const useRepoCounts = () => useSyncExternalStore(subscribe, () => counts, () => counts);
