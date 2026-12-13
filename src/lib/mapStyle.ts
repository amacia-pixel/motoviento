import type { StyleSpecification } from 'maplibre-gl';

const STYLE_URLS: Record<'light' | 'dark', string> = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

const styleCache: Partial<Record<'light' | 'dark', StyleSpecification>> = {};

/**
 * Fetches an OpenFreeMap vector style (Positron for light, Dark for dark) and
 * strips building layers so the map stays ultra-clean and the colored wind route
 * and arrow markers stand out with maximum clarity.
 */
export async function loadCleanMapStyle(
  theme: 'light' | 'dark'
): Promise<StyleSpecification | string> {
  const cached = styleCache[theme];
  if (cached) return cached;

  const url = STYLE_URLS[theme];
  try {
    const res = await fetch(url);
    if (!res.ok) return url;
    const json = (await res.json()) as StyleSpecification;
    const cleaned: StyleSpecification = {
      ...json,
      layers: (json.layers ?? []).filter((layer) => {
        const id = layer.id ?? '';
        const srcLayer = 'source-layer' in layer ? String(layer['source-layer'] ?? '') : '';
        if (/building/i.test(id) || srcLayer === 'building') return false;
        return true;
      }),
    };
    styleCache[theme] = cleaned;
    return cleaned;
  } catch {
    return url;
  }
}
