import { useState } from 'react';

const NOTES = [500, 200, 100, 50, 20, 10];
const money = v => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

// Shaam ka hisaab. Sirf isi phone/browser me save hota hai.
export default function NoteCounter({ userKey, cashInHand, name }) {
  const key = `chf_note_count_${userKey}_${today()}`;
  const [counts, setCounts] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
  });
  const [copied, setCopied] = useState(false);

  function update(next) {
    setCounts(next); setCopied(false);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage band ho to bhi ginti chalegi */ }
  }
  const set = (note, value) => update({ ...counts, [note]: value.replace(/\D/g, '').slice(0, 5) });
  const other = Number(counts.other || 0);
  const total = NOTES.reduce((n, note) => n + note * Number(counts[note] || 0), 0) + other;
  const diff = Math.round((total - Number(cashInHand || 0)) * 100) / 100;
  const result = diff === 0 ? '✓ Hisaab barabar' : diff < 0 ? `${money(-diff)} KAM` : `${money(diff)} ZYADA`;

  const text = [
    `Cash count ${today().split('-').reverse().join('/')} — ${name}`,
    ...NOTES.filter(n => Number(counts[n])).map(n => `₹${n} x ${counts[n]} = ${money(n * counts[n])}`),
    ...(other ? [`Coins / other = ${money(other)}`] : []),
    `Total = ${money(total)}`, `Cash in hand (app) = ${money(cashInHand)}`, result,
  ].join('\n');

  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { window.prompt('Copy karein', text); }
  }

  return <section className="admin-card staff-list-card">
    <div className="admin-card-title"><div><h2>Note Ginti</h2><span>Shaam ko cash jama karne se pehle (zarurat ho to)</span></div><button type="button" className="admin-btn secondary" onClick={() => update({})}>Clear</button></div>
    <div className="fe-notes">
      {NOTES.map(note => <label key={note}><b>₹{note}</b><span>×</span><input inputMode="numeric" value={counts[note] || ''} placeholder="0" onChange={e => set(note, e.target.value)} /><strong>{money(note * Number(counts[note] || 0))}</strong></label>)}
      <label><b>Coins / other ₹</b><span /><input inputMode="numeric" value={counts.other || ''} placeholder="0" onChange={e => set('other', e.target.value)} /><strong>{money(other)}</strong></label>
      <div className="fe-notes-total"><span>Ginti ka total</span><strong>{money(total)}</strong></div>
      <div className={`fe-notes-result ${total ? (diff === 0 ? 'ok' : 'bad') : ''}`}>{total ? result : `App ke hisaab se ${money(cashInHand)} hona chahiye`}</div>
      <div className="fe-tabs"><button type="button" onClick={copy} disabled={!total}>{copied ? '✓ Copied' : 'Copy'}</button><a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">WhatsApp par bhejein</a></div>
    </div>
  </section>;
}
