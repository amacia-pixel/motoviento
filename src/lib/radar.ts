import type { RadarFrame } from '../types';

const RAINVIEWER_API = 'https://api.rainviewer.com/public/weather-maps.json';

interface RainViewerResponse {
  host: string;
  radar?: {
    past?: Array<{ time: number; path: string }>;
    nowcast?: Array<{ time: number; path: string }>;
  };
}

/**
 * Fetches live RainViewer precipitation radar frames (free, no API key, CORS *).
 * Returns the latest ~7 frames (~60 min of live radar movement) ready for MapLibre raster tiles.
 */
export async function fetchRadarFrames(): Promise<RadarFrame[]> {
  const res = await fetch(RAINVIEWER_API);
  if (!res.ok) throw new Error(`RainViewer HTTP ${res.status}`);
  const data = (await res.json()) as RainViewerResponse;
  const host = data.host || 'https://tilecache.rainviewer.com';
  const raw = [...(data.radar?.past ?? []), ...(data.radar?.nowcast ?? [])];
  const recent = raw.slice(-7);

  return recent.map((f) => ({
    time: f.time,
    path: f.path,
    // 256px tile, color scheme 2 (Universal Blue), smooth=1, snow=1
    tileUrl: `${host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`,
  }));
}

export function formatRadarTime(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
