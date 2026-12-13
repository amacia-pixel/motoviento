import type { LatLng, Maneuver, RawRoute, RoutePreferences } from '../types';
import { haversineKm } from './windPhysics';

const VALHALLA_URL = 'https://valhalla1.openstreetmap.de/route';
const OSRM_URL = 'https://router.project-osrm.org/route/v1/driving';

/** Decodes Valhalla precision-6 (or OSRM precision-5) encoded polyline into GeoJSON [lon, lat][] */
export function decodePolyline(encoded: string, precision = 6): [number, number][] {
  const factor = Math.pow(10, precision);
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let b = 0;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lon += result & 1 ? ~(result >> 1) : result >> 1;

    coords.push([lon / factor, lat / factor]);
  }
  return coords;
}

interface ValhallaManeuver {
  instruction: string;
  length: number;
  time: number;
  begin_shape_index: number;
  type: number;
}

interface ValhallaTrip {
  summary: { length: number; time: number };
  legs: Array<{
    shape: string;
    maneuvers: ValhallaManeuver[];
  }>;
}

interface ValhallaResponse {
  trip: ValhallaTrip;
  alternates?: Array<{ trip: ValhallaTrip }>;
}

/** Stitches all legs of a multi-waypoint Valhalla trip cleanly into one continuous route */
function parseValhallaTrip(
  trip: ValhallaTrip,
  id: string,
  profileTag: string,
  avoidedHighways: boolean
): RawRoute {
  const coordinates: [number, number][] = [];
  const maneuvers: Maneuver[] = [];

  for (let legIdx = 0; legIdx < trip.legs.length; legIdx++) {
    const leg = trip.legs[legIdx];
    const legCoords = decodePolyline(leg.shape, 6);
    const offset = legIdx === 0 ? 0 : Math.max(0, coordinates.length - 1);

    if (legIdx === 0) {
      coordinates.push(...legCoords);
    } else if (legCoords.length > 1) {
      coordinates.push(...legCoords.slice(1));
    }

    for (const m of leg.maneuvers) {
      const idx = Math.min(offset + m.begin_shape_index, Math.max(0, coordinates.length - 1));
      const [lon, lat] = coordinates[idx] ?? [0, 0];
      maneuvers.push({
        instruction: m.instruction,
        distanceMeters: Math.round(m.length * 1000),
        durationSeconds: Math.round(m.time),
        location: { lat, lon },
        shapeIndex: idx,
        type: m.type,
      });
    }
  }

  return {
    id,
    provider: 'valhalla',
    profileTag,
    avoidedHighways,
    distanceKm: Math.round(trip.summary.length * 10) / 10,
    durationMin: Math.max(1, Math.round(trip.summary.time / 60)),
    coordinates,
    maneuvers,
  };
}

async function fetchValhallaVariant(
  points: LatLng[],
  opts: {
    useHighways: number;
    useTolls: number;
    alternates: number;
    tag: string;
    avoidedHighways: boolean;
  }
): Promise<RawRoute[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    // Valhalla only supports alternates for 2-location trips
    const effectiveAlternates = points.length === 2 ? opts.alternates : 0;

    const res = await fetch(VALHALLA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        locations: points.map((p) => ({ lat: p.lat, lon: p.lon, type: 'break' })),
        costing: 'motorcycle',
        costing_options: {
          motorcycle: {
            use_highways: opts.useHighways,
            use_tolls: opts.useTolls,
            use_trails: 0.0,
          },
        },
        ...(effectiveAlternates > 0 ? { alternates: effectiveAlternates } : {}),
        directions_options: {
          units: 'kilometers',
          language: 'es-ES',
        },
      }),
    });

    if (!res.ok) {
      throw new Error(`Valhalla HTTP ${res.status}`);
    }
    const data = (await res.json()) as ValhallaResponse;
    const routes: RawRoute[] = [
      parseValhallaTrip(data.trip, `${opts.tag}-0`, opts.tag, opts.avoidedHighways),
    ];
    if (Array.isArray(data.alternates)) {
      data.alternates.forEach((alt, idx) => {
        routes.push(
          parseValhallaTrip(
            alt.trip,
            `${opts.tag}-${idx + 1}`,
            `${opts.tag} alt. ${idx + 1}`,
            opts.avoidedHighways
          )
        );
      });
    }
    return routes;
  } finally {
    clearTimeout(timeout);
  }
}

interface OsrmStep {
  distance: number;
  duration: number;
  name: string;
  maneuver: {
    location: [number, number];
    type: string;
    modifier?: string;
  };
}

interface OsrmResponse {
  routes: Array<{
    distance: number;
    duration: number;
    geometry: string;
    legs: Array<{ steps: OsrmStep[] }>;
  }>;
}

function formatOsrmStep(step: OsrmStep): string {
  const road = step.name ? ` por ${step.name}` : '';
  const mod = step.maneuver.modifier;
  const dirMap: Record<string, string> = {
    left: 'Gira a la izquierda',
    right: 'Gira a la derecha',
    'slight left': 'Mantente ligeramente a la izquierda',
    'slight right': 'Mantente ligeramente a la derecha',
    'sharp left': 'Giro cerrado a la izquierda',
    'sharp right': 'Giro cerrado a la derecha',
    uturn: 'Cambia de sentido',
    straight: 'Sigue recto',
  };
  if (step.maneuver.type === 'depart') return `Inicia la ruta${road}`;
  if (step.maneuver.type === 'arrive') return 'Has llegado a tu parada o destino';
  if (step.maneuver.type === 'roundabout' || step.maneuver.type === 'rotary') {
    return `Entra en la rotonda y continúa${road}`;
  }
  const base = (mod && dirMap[mod]) || 'Continúa';
  return `${base}${road}`;
}

async function fetchOsrmFallback(points: LatLng[]): Promise<RawRoute[]> {
  const coordStr = points.map((p) => `${p.lon},${p.lat}`).join(';');
  const allowAlts = points.length === 2 ? 'true' : 'false';
  const url = `${OSRM_URL}/${coordStr}?alternatives=${allowAlts}&steps=true&overview=full&geometries=polyline`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
  const data = (await res.json()) as OsrmResponse;
  return (data.routes || []).map((r, idx) => {
    const coordinates = decodePolyline(r.geometry, 5);
    const steps = r.legs.flatMap((l) => l.steps ?? []);
    const maneuvers: Maneuver[] = steps.map((s) => ({
      instruction: formatOsrmStep(s),
      distanceMeters: Math.round(s.distance),
      durationSeconds: Math.round(s.duration),
      location: { lat: s.maneuver.location[1], lon: s.maneuver.location[0] },
      shapeIndex: findNearestCoordIndex(coordinates, {
        lat: s.maneuver.location[1],
        lon: s.maneuver.location[0],
      }),
      type: s.maneuver.type === 'arrive' ? 4 : 10,
    }));

    return {
      id: `osrm-${idx}`,
      provider: 'osrm',
      profileTag: idx === 0 ? 'Ruta rápida' : `Alternativa ${idx}`,
      avoidedHighways: false,
      distanceKm: Math.round((r.distance / 1000) * 10) / 10,
      durationMin: Math.max(1, Math.round(r.duration / 60)),
      coordinates,
      maneuvers,
    };
  });
}

function findNearestCoordIndex(coords: [number, number][], target: LatLng): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const d = haversineKm({ lat: coords[i][1], lon: coords[i][0] }, target);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function deduplicateRoutes(routes: RawRoute[]): RawRoute[] {
  const unique: RawRoute[] = [];
  for (const r of routes) {
    if (r.coordinates.length < 2) continue;
    const mid = r.coordinates[Math.floor(r.coordinates.length / 2)];
    const q1 = r.coordinates[Math.floor(r.coordinates.length * 0.25)];
    const q3 = r.coordinates[Math.floor(r.coordinates.length * 0.75)];

    const isDup = unique.some((u) => {
      const distRatio = Math.abs(u.distanceKm - r.distanceKm) / Math.max(1, u.distanceKm);
      if (distRatio > 0.08) return false;
      const uMid = u.coordinates[Math.floor(u.coordinates.length / 2)];
      const uQ1 = u.coordinates[Math.floor(u.coordinates.length * 0.25)];
      const uQ3 = u.coordinates[Math.floor(u.coordinates.length * 0.75)];
      const avgSep =
        (haversineKm({ lat: mid[1], lon: mid[0] }, { lat: uMid[1], lon: uMid[0] }) +
          haversineKm({ lat: q1[1], lon: q1[0] }, { lat: uQ1[1], lon: uQ1[0] }) +
          haversineKm({ lat: q3[1], lon: q3[0] }, { lat: uQ3[1], lon: uQ3[0] })) /
        3;
      return avgSep < Math.max(0.8, r.distanceKm * 0.03);
    });

    if (!isDup) {
      unique.push(r);
    }
  }
  return unique.slice(0, 4);
}

/**
 * Fetches candidate motorcycle routes (supporting optional intermediate waypoints).
 */
export async function fetchCandidateRoutes(
  origin: LatLng,
  destination: LatLng,
  prefs: RoutePreferences,
  waypoints: LatLng[] = []
): Promise<RawRoute[]> {
  const points: LatLng[] = [origin, ...waypoints, destination];

  try {
    const requests: Promise<RawRoute[]>[] = [];

    if (prefs.avoidHighways) {
      requests.push(
        fetchValhallaVariant(points, {
          useHighways: 0.0,
          useTolls: prefs.avoidTolls ? 0.0 : 0.3,
          alternates: 2,
          tag: 'Sin autovías',
          avoidedHighways: true,
        })
      );
    } else {
      requests.push(
        fetchValhallaVariant(points, {
          useHighways: 0.85,
          useTolls: prefs.avoidTolls ? 0.0 : 0.7,
          alternates: 2,
          tag: 'Rápida',
          avoidedHighways: false,
        })
      );
      requests.push(
        fetchValhallaVariant(points, {
          useHighways: 0.0,
          useTolls: 0.0,
          alternates: 0,
          tag: 'Secundarias',
          avoidedHighways: true,
        }).catch(() => [])
      );
    }

    const results = (await Promise.all(requests)).flat();
    const deduped = deduplicateRoutes(results);
    if (deduped.length > 0) return deduped;
  } catch (err) {
    console.warn('Valhalla routing failed, falling back to OSRM:', err);
  }

  return deduplicateRoutes(await fetchOsrmFallback(points));
}
