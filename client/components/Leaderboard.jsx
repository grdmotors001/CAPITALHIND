import { useEffect, useRef, useState } from 'react';
import { apiGet } from '../utils/appUserAuth';

const PERIODS = [['today', 'Aaj'], ['week', 'Is hafte'], ['month', 'Is mahine'], ['last_month', 'Pichla mahina']];
const METRICS = [['collection', 'Collection'], ['calls', 'Calls'], ['connected', 'Connected'], ['ptp', 'PTP']];
const money = v => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export default function Leaderboard({ base }) {
  const [period, setPeriod] = useState('month');
  const [metric, setMetric] = useState('collection');
  const [data, setData] = useState({ callers: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const latest = useRef(0);

  async function load() {
    const request = ++latest.current;
    setLoading(true); setError('');
    try {
      const result = await apiGet(base, `leaderboard?period=${period}`);
      if (request === latest.current) setData(result);
    } catch (e) {
      if (request === latest.current) { setError(e.message); setData({ callers: [] }); }
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }
  useEffect(() => { load(); }, [period]);

  const rows = [...data.callers].sort((a, b) => b[metric] - a[metric] || b.collection - a.collection || String(a.name).localeCompare(String(b.name)));
  const best = rows[0]?.[metric] || 0;
  // Barabar score = barabar rank; zero par koi medal nahi.
  const rankOf = t => (t[metric] > 0 ? rows.filter(x => x[metric] > t[metric]).length + 1 : null);
  const show = t => (metric === 'collection' ? money(t[metric]) : t[metric]);
  const medal = r => ({ 1: '🥇', 2: '🥈', 3: '🥉' }[r] || (r ? `#${r}` : '—'));
  const top = rows.filter(t => rankOf(t) && rankOf(t) <= 3).slice(0, 3);

  return <section id="leaderboard" className="lb">
    <div className="lb-head"><div><h2>🏆 Top Collector</h2><p>Tele Caller performance — ek nazar me</p></div>
      <div className="lb-chips">{PERIODS.map(([key, text]) => <button key={key} className={period === key ? 'active' : ''} onClick={() => setPeriod(key)}>{text}</button>)}<button onClick={load} disabled={loading} aria-label="Refresh">↻</button></div></div>
    <div className="lb-chips lb-metrics"><span>Ranking:</span>{METRICS.map(([key, text]) => <button key={key} className={metric === key ? 'active' : ''} onClick={() => setMetric(key)}>{text}</button>)}</div>
    {error && <div className="lb-note">⚠ {error}</div>}
    {loading ? <div className="lb-note">Loading…</div> : <>
      {top.length > 0 && <div className="lb-podium">{top.map(t => <div key={t.id} className={`lb-winner rank-${rankOf(t)}${t.id === data.me ? ' me' : ''}`}><span>{medal(rankOf(t))}</span><strong>{t.name}{t.id === data.me ? ' (Aap)' : ''}</strong><b>{show(t)}</b></div>)}</div>}
      <div className="lb-table"><table><thead><tr>{['Rank', 'Tele Caller', 'Collection', 'Receipts', 'Calls', 'Connected', 'PTP', 'Repo'].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(t => <tr key={t.id} className={t.id === data.me ? 'me' : ''}>
          <td>{medal(rankOf(t))}</td>
          <td><strong>{t.name}{t.id === data.me ? ' (Aap)' : ''}</strong><div className="lb-bar"><i style={{ width: best ? `${(t[metric] / best) * 100}%` : 0 }} /></div></td>
          <td>{money(t.collection)}</td><td>{t.receipts}</td><td>{t.calls}</td><td>{t.connected}</td><td>{t.ptp}</td><td>{t.repos}</td></tr>)}
          {!rows.length && <tr><td colSpan="8" className="lb-note">Koi Tele Caller nahi.</td></tr>}</tbody></table></div>
    </>}
  </section>;
}
