import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TripMap from './TripMap';
import { getTripPlan, tripAction, geocodeAddress } from './api';
import { downloadDelhiMap, isMapDownloaded, deleteDownloadedMap, isMapAvailableOnServer } from './offlineMap';
import { hasCoords, nearestOrder, totalKm, googleDirectionsUrl, navigateUrl } from './tripUtils';

const money = (v) => (v == null ? '—' : `₹${Number(v).toLocaleString('en-IN')}`);
const todayISO = () => new Date().toISOString().slice(0, 10);
const TYPE_LABEL = { collection: 'Collection', fi: 'FI', other: 'Visit' };

export default function TripPlanner({ onCollect, onStartFi, refreshKey }) {
  const [date, setDate] = useState(todayISO());
  const [stops, setStops] = useState([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [msg, setMsg] = useState('');
  const [selected, setSelected] = useState(null), [pinFor, setPinFor] = useState(null); // stop being pinned
  const [myPos, setMyPos] = useState(null), watchId = useRef(null);
  const [mapState, setMapState] = useState({ downloaded: false, onServer: true, progress: null, busy: false });
  const [mapReload, setMapReload] = useState(0);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const d = await getTripPlan(date); setStops(d.stops || []); } catch (e) { setError(e.message); } finally { setLoading(false); }
  }, [date]);
  useEffect(() => { load(); }, [load, refreshKey]);

  useEffect(() => {
    (async () => { const [downloaded, onServer] = await Promise.all([isMapDownloaded(), isMapAvailableOnServer()]); setMapState(s => ({ ...s, downloaded, onServer: downloaded || onServer })); })();
  }, []);

  // live GPS
  useEffect(() => {
    if (!navigator.geolocation) return;
    watchId.current = navigator.geolocation.watchPosition(
      (p) => setMyPos({ latitude: p.coords.latitude, longitude: p.coords.longitude }), () => {}, { enableHighAccuracy: true, maximumAge: 15000 });
    return () => { if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current); };
  }, []);

  const pending = useMemo(() => stops.filter(s => s.status === 'pending'), [stops]);
  const finished = useMemo(() => stops.filter(s => s.status !== 'pending'), [stops]);
  const ordered = useMemo(() => [...pending, ...finished], [pending, finished]);
  const km = useMemo(() => totalKm(pending, myPos), [pending, myPos]);
  const noLoc = pending.filter(s => !hasCoords(s)).length;

  async function persistOrder(list) {
    setStops([...list, ...finished]);
    try { await tripAction({ action: 'reorder', ids: list.map(s => s.id) }); } catch (e) { setError(e.message); }
  }
  const optimise = () => { persistOrder(nearestOrder(pending, myPos)); setMsg('Route nearest-first order me set ho gaya.'); };
  function move(id, dir) {
    const i = pending.findIndex(s => s.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= pending.length) return;
    const list = [...pending]; [list[i], list[j]] = [list[j], list[i]]; persistOrder(list);
  }

  async function saveLocation(stop, lat, lng, source, saveHome = true) {
    setError('');
    try {
      await tripAction({ action: 'set_location', visit_id: stop.kind === 'visit' ? stop.id : undefined, loan_application_id: stop.loan_application_id, latitude: lat, longitude: lng, geo_source: source, save_home: saveHome && stop.location_type === 'home' });
      setStops(list => list.map(s => (s.loan_application_id === stop.loan_application_id && (s.id === stop.id || (s.location_type === 'home' && !hasCoords(s) && saveHome)) ? { ...s, latitude: lat, longitude: lng, geo_source: source } : s)));
      setMsg('Location save ho gayi.');
    } catch (e) { setError(e.message); }
  }
  function onPin(lat, lng) { if (!pinFor) return; const s = pinFor; setPinFor(null); saveLocation(s, +lat.toFixed(6), +lng.toFixed(6), 'fe_pin'); }
  async function locate(stop) {
    setError(''); setMsg('');
    try { const d = await geocodeAddress(stop.address); await saveLocation(stop, +d.latitude.toFixed(6), +d.longitude.toFixed(6), 'geocoded'); setSelected(stop.id); }
    catch (e) { setError(e.message + ' (offline ho to map par tap karke pin lagayein)'); }
  }
  const useGpsHere = (stop) => myPos ? saveLocation(stop, +myPos.latitude.toFixed(6), +myPos.longitude.toFixed(6), 'gps') : setError('GPS location abhi nahi mili. Location permission allow karein.');

  async function finish(stop, action) {
    const note = action === 'skip' ? window.prompt('Skip karne ka reason?') : '';
    if (action === 'skip' && note === null) return;
    try { await tripAction({ action: action === 'skip' ? 'skip' : 'complete', visit_id: stop.id, outcome_note: note || undefined }); await load(); } catch (e) { setError(e.message); }
  }

  async function downloadMap() {
    setMapState(s => ({ ...s, busy: true, progress: 0 })); setError('');
    try {
      await downloadDelhiMap((pct) => setMapState(s => ({ ...s, progress: pct })));
      setMapState(s => ({ ...s, busy: false, downloaded: true, progress: null })); setMapReload(k => k + 1); setMsg('Delhi map download ho gaya — ab internet ke bina bhi chalega.');
    } catch (e) { setMapState(s => ({ ...s, busy: false, progress: null })); setError(e.message); }
  }
  async function removeMap() { await deleteDownloadedMap(); setMapState(s => ({ ...s, downloaded: false })); setMapReload(k => k + 1); }

  // Google Maps takes ≤ 9 waypoints, so long trips open in chunks of 9 stops.
  const gmapChunks = useMemo(() => { const out = []; for (let i = 0; i < pending.length; i += 9) out.push(pending.slice(i, i + 9)); return out; }, [pending]);

  return (
    <section className="admin-card staff-list-card trip-card">
      <div className="admin-card-title">
        <div><h2>🗺 Trip Plan</h2><span>Aaj ke collection / pickup / FI stops · {pending.length} pending{km > 0 ? ` · ~${km.toFixed(1)} km (seedhi doori)` : ''}</span></div>
        <div className="trip-head-actions"><input type="date" value={date} onChange={e => setDate(e.target.value)} /><button className="admin-btn secondary" onClick={load} disabled={loading}>↻</button></div>
      </div>
      {msg && <div className="admin-alert success">✓ {msg}</div>}{error && <div className="admin-alert error">⚠ {error}</div>}

      <div className="trip-offline">
        {mapState.downloaded
          ? <><b>✅ Delhi offline map downloaded</b><button className="admin-btn small secondary" onClick={removeMap}>Remove</button></>
          : mapState.onServer
            ? <><span>📥 Internet ke bina map chalane ke liye Delhi map download karein (ek baar, WiFi par).</span><button className="admin-btn small" onClick={downloadMap} disabled={mapState.busy}>{mapState.busy ? `Downloading ${mapState.progress ?? ''}${mapState.progress != null ? '%' : '…'}` : 'Download Delhi map'}</button></>
            : <span>ℹ️ Delhi map file server par upload nahi hui — abhi online map dikh raha hai.</span>}
      </div>

      <TripMap stops={ordered} selectedId={selected} onSelect={setSelected} myPos={myPos} pinMode={!!pinFor} onPin={onPin} reloadKey={mapReload} />
      {pinFor && <div className="trip-pin-bar">Pin lagana hai: <b>{pinFor.customer_name}</b> <button className="admin-btn small secondary" onClick={() => setPinFor(null)}>Cancel</button></div>}

      <div className="trip-toolbar">
        <button className="admin-btn small" onClick={optimise} disabled={pending.length < 2}>⚡ Nearest-first order</button>
        {gmapChunks.map((c, i) => <a key={i} className="admin-btn small secondary" target="_blank" rel="noreferrer" href={googleDirectionsUrl(c, i === 0 ? myPos : gmapChunks[i - 1].slice(-1)[0])}>🧭 Google Maps{gmapChunks.length > 1 ? ` (${i * 9 + 1}–${i * 9 + c.length})` : ''}</a>)}
        {noLoc > 0 && <span className="trip-warn">⚠ {noLoc} stop ki location nahi hai</span>}
      </div>

      <div className="trip-list">
        {loading && <div className="empty-cell">Loading…</div>}
        {!loading && ordered.length === 0 && <div className="empty-cell">Is date ke liye koi stop nahi hai.</div>}
        {ordered.map((s, i) => {
          const done = s.status !== 'pending';
          return (
            <div key={s.id} className={`trip-stop${selected === s.id ? ' sel' : ''}${done ? ' done' : ''}`} onClick={() => setSelected(s.id)}>
              <div className={`trip-num t-${s.visit_type}`}>{i + 1}</div>
              <div className="trip-body">
                <div className="trip-line1">
                  <strong>{s.customer_name || 'Customer'}</strong>
                  <span className={`trip-pill t-${s.visit_type}`}>{TYPE_LABEL[s.visit_type]}</span>
                  <span className="trip-pill gray">{s.location_type === 'home' ? '🏠 Home' : '📌 Other'}</span>
                  {done && <span className="trip-pill gray">{s.status}</span>}
                </div>
                <div className="trip-addr">{s.address || 'Address nahi hai'}{s.landmark ? ` · ${s.landmark}` : ''}</div>
                <div className="trip-meta">{s.customer_phone && <a href={`tel:${s.customer_phone}`} onClick={e => e.stopPropagation()}>📞 {s.customer_phone}</a>}{s.vehicle_no ? ` · ${s.vehicle_no}` : ''}{s.expected_amount ? ` · ${money(s.expected_amount)}` : ''}{s.time_slot ? ` · ⏰ ${s.time_slot}` : ''}</div>
                {s.notes && <div className="trip-note">📝 {s.notes}</div>}
                {!done && !hasCoords(s) && (
                  <div className="trip-actions warn">
                    <span>📍 Map location nahi hai:</span>
                    {s.address && <button className="admin-btn small secondary" onClick={e => { e.stopPropagation(); locate(s); }}>Address se dhundo</button>}
                    <button className="admin-btn small secondary" onClick={e => { e.stopPropagation(); setPinFor(s); }}>Map par pin</button>
                    <button className="admin-btn small secondary" onClick={e => { e.stopPropagation(); useGpsHere(s); }}>Main yahin hu (GPS)</button>
                  </div>
                )}
                {!done && (
                  <div className="trip-actions">
                    <a className="admin-btn small secondary" target="_blank" rel="noreferrer" href={navigateUrl(s, myPos) || '#'} onClick={e => e.stopPropagation()}>🧭 Navigate</a>
                    {s.visit_type === 'fi' ? <button className="admin-btn small" onClick={e => { e.stopPropagation(); onStartFi && onStartFi(s); }}>Start FI</button>
                      : <button className="admin-btn small" onClick={e => { e.stopPropagation(); onCollect && onCollect(s); }}>💰 Collect</button>}
                    {s.kind === 'visit' && <button className="admin-btn small secondary" onClick={e => { e.stopPropagation(); finish(s, 'complete'); }}>✓ Done</button>}
                    {s.kind === 'visit' && <button className="admin-btn small secondary" onClick={e => { e.stopPropagation(); finish(s, 'skip'); }}>Skip</button>}
                    {s.kind === 'visit' && hasCoords(s) && <button className="admin-btn small secondary" title="Location galat hai? Dobara pin lagayein" onClick={e => { e.stopPropagation(); setPinFor(s); }}>📍 Re-pin</button>}
                    <span className="trip-move"><button onClick={e => { e.stopPropagation(); move(s.id, -1); }} disabled={i === 0}>↑</button><button onClick={e => { e.stopPropagation(); move(s.id, 1); }} disabled={i >= pending.length - 1}>↓</button></span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
