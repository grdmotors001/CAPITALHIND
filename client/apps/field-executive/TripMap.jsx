import { useEffect, useRef, useState } from 'react';
import { buildMapStyle, DELHI_CENTER, DELHI_BOUNDS } from './offlineMap';
import { hasCoords } from './tripUtils';

const COLORS = { collection: '#1f8a4c', fi: '#1f5fbf', other: '#d9822b', done: '#8a8a8a' };

// Numbered stop markers + dotted route line + "you are here" dot. Tap-to-pin when `pinMode` is on.
export default function TripMap({ stops, selectedId, onSelect, myPos, pinMode, onPin, reloadKey }) {
  const box = useRef(null), mapRef = useRef(null), lib = useRef(null), markers = useRef([]), meMarker = useRef(null);
  const pinModeRef = useRef(pinMode), onPinRef = useRef(onPin);
  const [ready, setReady] = useState(false), [kind, setKind] = useState('');
  pinModeRef.current = pinMode; onPinRef.current = onPin;

  useEffect(() => {
    let cancelled = false, map;
    (async () => {
      const maplibregl = (await import('maplibre-gl')).default;
      lib.current = maplibregl;
      const { style, kind } = await buildMapStyle(maplibregl);
      if (cancelled || !box.current) return;
      setKind(kind);
      map = new maplibregl.Map({ container: box.current, style, center: DELHI_CENTER, zoom: 10.5, maxBounds: kind === 'osm-online' ? undefined : [[76.2, 28.0], [78.0, 29.4]], attributionControl: { compact: true } });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      map.on('click', (e) => { if (pinModeRef.current && onPinRef.current) onPinRef.current(e.lngLat.lat, e.lngLat.lng); });
      map.on('load', () => {
        map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': '#7b1e3a', 'line-width': 3, 'line-dasharray': [2, 2] } });
        mapRef.current = map; setReady(true);
      });
    })();
    return () => { cancelled = true; if (map) map.remove(); mapRef.current = null; setReady(false); };
  }, [reloadKey]);

  // markers + route
  useEffect(() => {
    const map = mapRef.current, ml = lib.current;
    if (!ready || !map || !ml) return;
    markers.current.forEach(m => m.remove()); markers.current = [];
    const pts = [];
    stops.forEach((s, i) => {
      if (!hasCoords(s)) return;
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = String(i + 1);
      const col = s.status !== 'pending' ? COLORS.done : (s.visit_type === 'fi' ? COLORS.fi : (s.location_type === 'other' ? COLORS.other : COLORS.collection));
      el.style.cssText = `width:30px;height:30px;border-radius:50%;border:3px solid ${s.id === selectedId ? '#000' : '#fff'};background:${col};color:#fff;font-weight:800;font-size:13px;box-shadow:0 2px 8px rgba(0,0,0,.4);cursor:pointer;padding:0`;
      el.onclick = (ev) => { ev.stopPropagation(); onSelect && onSelect(s.id); };
      markers.current.push(new ml.Marker({ element: el }).setLngLat([s.longitude, s.latitude]).addTo(map));
      if (s.status === 'pending') pts.push([s.longitude, s.latitude]);
    });
    const src = map.getSource('route');
    if (src) src.setData({ type: 'FeatureCollection', features: pts.length > 1 ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: myPos ? [[myPos.longitude, myPos.latitude], ...pts] : pts } }] : [] });
  }, [ready, stops, selectedId, myPos, onSelect]);

  // fit once when stops first appear
  const fitted = useRef(false);
  useEffect(() => {
    const map = mapRef.current, ml = lib.current;
    if (!ready || !map || fitted.current) return;
    const pts = stops.filter(hasCoords).map(s => [s.longitude, s.latitude]);
    if (!pts.length) return;
    fitted.current = true;
    const b = pts.reduce((bb, p) => bb.extend(p), new ml.LngLatBounds(pts[0], pts[0]));
    map.fitBounds(b, { padding: 50, maxZoom: 15, duration: 0 });
  }, [ready, stops]);

  // focus selected
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return;
    const s = stops.find(x => x.id === selectedId);
    if (s && hasCoords(s)) map.easeTo({ center: [s.longitude, s.latitude], zoom: Math.max(map.getZoom(), 14), duration: 400 });
  }, [selectedId]); // eslint-disable-line

  // my position
  useEffect(() => {
    const map = mapRef.current, ml = lib.current;
    if (!ready || !map || !ml) return;
    if (meMarker.current) { meMarker.current.remove(); meMarker.current = null; }
    if (myPos) {
      const el = document.createElement('div');
      el.style.cssText = 'width:16px;height:16px;border-radius:50%;background:#2a7fff;border:3px solid #fff;box-shadow:0 0 0 6px rgba(42,127,255,.25)';
      meMarker.current = new ml.Marker({ element: el }).setLngLat([myPos.longitude, myPos.latitude]).addTo(map);
    }
  }, [ready, myPos]);

  return (
    <div className="trip-map-wrap">
      <div ref={box} className={`trip-map${pinMode ? ' pin-mode' : ''}`} />
      {pinMode && <div className="trip-map-banner">📍 Map par us jagah tap karein jahan jana hai</div>}
      <div className="trip-map-kind">{kind === 'offline' ? '● Offline map' : kind === 'online-file' ? '● Map (online)' : kind === 'osm-online' ? '● OSM online' : 'Loading map…'}</div>
    </div>
  );
}
