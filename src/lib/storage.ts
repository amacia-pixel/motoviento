import type { FavoritePlace, Place, RecentRoute } from '../types';

const LS_FAVORITES = 'mv_favorites_v1';
const LS_RECENTS = 'mv_recent_routes_v1';
const MAX_RECENTS = 6;

export function loadFavorites(): FavoritePlace[] {
  try {
    const raw = localStorage.getItem(LS_FAVORITES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveFavorite(fav: FavoritePlace): FavoritePlace[] {
  const existing = loadFavorites();
  // If saving preset 'home' or 'work', replace any previous entry with the same preset
  const filtered = existing.filter((f) => {
    if (fav.preset === 'home' || fav.preset === 'work') {
      return f.preset !== fav.preset;
    }
    return f.id !== fav.id && f.name.toLowerCase() !== fav.name.toLowerCase();
  });
  const next =
    fav.preset === 'home'
      ? [fav, ...filtered]
      : fav.preset === 'work'
        ? [
            ...filtered.filter((f) => f.preset === 'home'),
            fav,
            ...filtered.filter((f) => f.preset !== 'home'),
          ]
        : [...filtered, fav];
  try {
    localStorage.setItem(LS_FAVORITES, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function removeFavorite(id: string): FavoritePlace[] {
  const next = loadFavorites().filter((f) => f.id !== id);
  try {
    localStorage.setItem(LS_FAVORITES, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function loadRecentRoutes(): RecentRoute[] {
  try {
    const raw = localStorage.getItem(LS_RECENTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function routeSignature(origin: Place, destination: Place, waypoints: Place[]): string {
  const wpKey = waypoints.map((w) => `${w.lat.toFixed(3)},${w.lon.toFixed(3)}`).join('|');
  return `${origin.lat.toFixed(3)},${origin.lon.toFixed(3)}>${wpKey}>${destination.lat.toFixed(3)},${destination.lon.toFixed(3)}`;
}

export function recordRecentRoute(
  origin: Place,
  destination: Place,
  waypoints: Place[]
): RecentRoute[] {
  const sig = routeSignature(origin, destination, waypoints);
  const existing = loadRecentRoutes().filter(
    (r) => routeSignature(r.origin, r.destination, r.waypoints ?? []) !== sig
  );
  const entry: RecentRoute = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    origin,
    destination,
    waypoints,
    savedAt: Date.now(),
  };
  const next = [entry, ...existing].slice(0, MAX_RECENTS);
  try {
    localStorage.setItem(LS_RECENTS, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function removeRecentRoute(id: string): RecentRoute[] {
  const next = loadRecentRoutes().filter((r) => r.id !== id);
  try {
    localStorage.setItem(LS_RECENTS, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
