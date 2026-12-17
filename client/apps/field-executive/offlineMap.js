// Offline Delhi basemap (PMTiles vector tiles) for the FE trip planner.
//
//  * File lives at  /public/maps/delhi.pmtiles  (made with scripts/download-delhi-map.sh).
//  * "Download Delhi map" copies that file into the browser's Cache Storage once.
//    After that the map renders with NO internet (fonts + icons are also local, in /public/maps).
//  * If the file is not deployed at all, the map falls back to online OpenStreetMap tiles.
import { layers, namedFlavor } from '@protomaps/basemaps';

export const MAP_URL = '/maps/delhi.pmtiles';
const CACHE_NAME = 'fe-delhi-map-v1';
export const DELHI_CENTER = [77.209, 28.6139]; // lng, lat
export const DELHI_BOUNDS = [[76.75, 28.35], [77.6, 28.95]];

const hasCache = () => typeof window !== 'undefined' && 'caches' in window;

export async function isMapDownloaded() {
  if (!hasCache()) return false;
  try { return !!(await (await caches.open(CACHE_NAME)).match(MAP_URL)); } catch { return false; }
}

export async function isMapAvailableOnServer() {
  try { const r = await fetch(MAP_URL, { method: 'HEAD' }); return r.ok; } catch { return false; }
}

export async function deleteDownloadedMap() {
  if (hasCache()) await caches.delete(CACHE_NAME);
}

// Streams the file so we can show progress; stores it in Cache Storage.
export async function downloadDelhiMap(onProgress) {
  if (!hasCache()) throw new Error('This browser cannot store offline maps.');
  const res = await fetch(MAP_URL, { cache: 'no-store' });
  if (!res.ok) throw new Error('Delhi map file is not uploaded on the server yet.');
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (onProgress) onProgress(total ? Math.min(100, Math.round((got / total) * 100)) : null, got);
  }
  const blob = new Blob(chunks, { type: 'application/octet-stream' });
  const cache = await caches.open(CACHE_NAME);
  await cache.put(MAP_URL, new Response(blob, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(blob.size) } }));
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  return blob.size;
}

// pmtiles "Source" that reads byte ranges from the cached Blob (works offline).
class CachedBlobSource {
  constructor() { this.blobPromise = null; }
  getKey() { return MAP_URL; }
  async getBytes(offset, length) {
    if (!this.blobPromise) {
      this.blobPromise = caches.open(CACHE_NAME).then(c => c.match(MAP_URL)).then(r => r.blob());
    }
    const blob = await this.blobPromise;
    return { data: await blob.slice(offset, offset + length).arrayBuffer() };
  }
}

let protocolReady = false;
let activeKind = null;

// Returns { style, kind: 'offline' | 'online-file' | 'osm-online' }
export async function buildMapStyle(maplibregl) {
  const { Protocol, PMTiles } = await import('pmtiles');
  const origin = window.location.origin;
  if (!protocolReady) {
    const protocol = new Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
    window.__fePmtilesProtocol = protocol;
    protocolReady = true;
  }
  const protocol = window.__fePmtilesProtocol;

  const downloaded = await isMapDownloaded();
  const onServer = downloaded || (await isMapAvailableOnServer());

  if (onServer) {
    const source = downloaded ? new CachedBlobSource() : null;
    protocol.add(source ? new PMTiles(source) : new PMTiles(origin + MAP_URL));
    activeKind = downloaded ? 'offline' : 'online-file';
    return {
      kind: activeKind,
      style: {
        version: 8,
        glyphs: `${origin}/maps/fonts/{fontstack}/{range}.pbf`,
        sprite: `${origin}/maps/sprites/light`,
        sources: {
          protomaps: {
            type: 'vector',
            url: `pmtiles://${downloaded ? MAP_URL : origin + MAP_URL}`,
            attribution: '<a href="https://openstreetmap.org/copyright">© OpenStreetMap</a>',
          },
        },
        layers: layers('protomaps', namedFlavor('light'), { lang: 'en' }),
      },
    };
  }

  // No map file deployed -> plain online OSM raster tiles (needs internet).
  return {
    kind: 'osm-online',
    style: {
      version: 8,
      sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, attribution: '© OpenStreetMap contributors' } },
      layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
    },
  };
}
