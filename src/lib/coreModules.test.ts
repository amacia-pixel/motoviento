import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadCleanMapStyle } from './mapStyle';
import { buildGoogleMapsUrl, buildShareUrl, parseShareUrl } from './exportRoute';
import {
  analyzeFromWeatherBundle,
  computeDepartureWindows,
  reEvaluateRoutesWithProfile,
  type RouteWeatherBundle,
} from './weather';
import {
  loadFavorites,
  loadRecentRoutes,
  recordRecentRoute,
  removeFavorite,
  removeRecentRoute,
  saveFavorite,
} from './storage';
import type { AnalyzedRoute, Place, RoutePreferences, WindSample } from '../types';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mapStyle.loadCleanMapStyle', () => {
  it('strips building and building-3d layers while preserving roads and labels', async () => {
    const fakeStyle = {
      version: 8,
      sources: {},
      layers: [
        { id: 'background', type: 'background' },
        { id: 'water', type: 'fill', 'source-layer': 'water' },
        { id: 'building', type: 'fill', 'source-layer': 'building' },
        { id: 'building-3d', type: 'fill-extrusion', 'source-layer': 'building' },
        { id: 'highway-motorway', type: 'line', 'source-layer': 'transportation' },
        { id: 'place-city', type: 'symbol', 'source-layer': 'place' },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(fakeStyle), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const cleaned = await loadCleanMapStyle('dark');
    expect(typeof cleaned).toBe('object');
    if (typeof cleaned === 'object') {
      const ids = cleaned.layers.map((l) => l.id);
      expect(ids).toContain('background');
      expect(ids).toContain('highway-motorway');
      expect(ids).toContain('place-city');
      expect(ids).not.toContain('building');
      expect(ids).not.toContain('building-3d');
    }
  });
});

describe('exportRoute & share URLs', () => {
  const origin: Place = { lat: 41.3917, lon: 2.1649, label: 'Passeig de Gràcia 40' };
  const dest: Place = { lat: 41.1189, lon: 1.2445, label: 'Rambla Nova 20' };

  it('builds Google Maps URL with sampled intermediate waypoints', () => {
    const coords: [number, number][] = Array.from({ length: 30 }, (_, i) => [
      2.16 - i * 0.03,
      41.39 - i * 0.01,
    ]);
    const fakeRoute = { coordinates: coords } as AnalyzedRoute;
    const url = buildGoogleMapsUrl(fakeRoute, origin, dest);
    expect(url).toContain('https://www.google.com/maps/dir/');
    expect(url).toContain('origin=41.39170%2C2.16490');
    expect(url).toContain('destination=41.11890%2C1.24450');
    expect(url).toContain('waypoints=');
  });

  it('round-trips origin, destination, timeMode, windProfile and windDensity in share URL', () => {
    const originalWindow = globalThis.window;
    // Minimal window.location stub for Node test environment
    (globalThis as unknown as { window: { location: { href: string; search: string } } }).window = {
      location: {
        href: 'https://amacia-pixel.github.io/motoviento/',
        search: '',
      },
    };

    try {
      const prefs: RoutePreferences = {
        avoidHighways: true,
        avoidTolls: true,
        timeMode: 'arrive_by',
        targetTime: '2026-12-14T20:30',
        windProfile: 'prudent',
        windDensity: 'very_high',
      };
      const stop: Place = { lat: 41.3462, lon: 1.6971, label: 'Vilafranca del Penedès' };
      const share = buildShareUrl(origin, dest, prefs, [stop]);
      const parsedUrl = new URL(share);
      (globalThis as unknown as { window: { location: { href: string; search: string } } }).window.location.search =
        parsedUrl.search;

      const parsed = parseShareUrl();
      expect(parsed.origin?.label).toBe('Passeig de Gràcia 40');
      expect(parsed.dest?.label).toBe('Rambla Nova 20');
      expect(parsed.waypoints?.length).toBe(1);
      expect(parsed.waypoints?.[0].label).toBe('Vilafranca del Penedès');
      expect(parsed.avoidHighways).toBe(true);
      expect(parsed.avoidTolls).toBe(true);
      expect(parsed.timeMode).toBe('arrive_by');
      expect(parsed.targetTime).toBe('2026-12-14T20:30');
      expect(parsed.windProfile).toBe('prudent');
      expect(parsed.windDensity).toBe('very_high');
    } finally {
      (globalThis as unknown as { window: typeof originalWindow }).window = originalWindow;
    }
  });
});

describe('weather.reEvaluateRoutesWithProfile', () => {
  it('re-scores existing routes instantaneously when switching between prudent and experienced', () => {
    const sample: WindSample = {
      index: 0,
      coordIndex: 0,
      distanceFromStartKm: 10,
      etaMs: 0,
      etaLabel: '12:00',
      lat: 41.3,
      lon: 2.0,
      roadBearingDeg: 0,
      windSpeedKmh: 24,
      windGustKmh: 38,
      windFromDeg: 90,
      windToDeg: 270,
      crosswindKmh: 24,
      crosswindGustKmh: 38,
      headwindKmh: 0,
      relativeWindLabel: 'Lateral der.',
      temperatureC: 14,
      apparentTempC: 13,
      motoWindChillC: 8,
      precipitationMm: 0,
      precipitationProb: 0,
      weatherCode: 1,
      riskLevel: 'high',
      riskScore: 60,
    };

    const route: AnalyzedRoute = {
      id: 'r1',
      name: 'Ruta 1',
      provider: 'valhalla',
      profileTag: 'Rápida',
      avoidedHighways: false,
      distanceKm: 50,
      durationMin: 40,
      coordinates: [
        [2.0, 41.3],
        [1.9, 41.2],
      ],
      maneuvers: [],
      departureMs: 0,
      arrivalMs: 40 * 60_000,
      departureLabel: '12:00',
      arrivalLabel: '12:40',
      departureInPast: false,
      samples: [sample],
      segments: [],
      safetyScore: 40,
      overallRisk: 'high',
      maxGustKmh: 38,
      maxCrosswindGustKmh: 38,
      avgWindKmh: 24,
      maxRainProb: 0,
      maxRainMm: 0,
      minTempC: 14,
      minMotoChillC: 8,
      isWindOptimal: true,
      isFastest: true,
      warnings: [],
    };

    const prudent = reEvaluateRoutesWithProfile([route], 'prudent')[0];
    const experienced = reEvaluateRoutesWithProfile([route], 'experienced')[0];
    expect(prudent.overallRisk).toBe('high');
    expect(experienced.overallRisk).toBe('caution');
    expect(experienced.safetyScore).toBeGreaterThan(prudent.safetyScore);
  });

  it('identifies the calmest departure window and re-analyzes synchronously from weather bundle', () => {
    // 24 hours on 2026-12-15: calm at 09:00 (8 km/h), stormy at 13:00 (55 km/h gusts)
    const times = Array.from({ length: 24 }, (_, h) => `2026-12-15T${String(h).padStart(2, '0')}:00`);
    const gusts = times.map((_, h) => (h >= 12 && h <= 16 ? 55 : h >= 8 && h <= 10 ? 10 : 28));
    const speeds = gusts.map((g) => Math.round(g * 0.65));

    const locWeather = {
      latitude: 41.3,
      longitude: 2.0,
      hourly: {
        time: times,
        temperature_2m: times.map(() => 15),
        apparent_temperature: times.map(() => 14),
        precipitation_probability: times.map(() => 0),
        precipitation: times.map(() => 0),
        wind_speed_10m: speeds,
        wind_direction_10m: times.map(() => 90), // pure crosswind for North bearing
        wind_gusts_10m: gusts,
        weather_code: times.map(() => 0),
      },
    };

    const bundle: RouteWeatherBundle = {
      rawRoutes: [
        {
          id: 'r1',
          provider: 'valhalla',
          profileTag: 'Rápida',
          avoidedHighways: false,
          distanceKm: 60,
          durationMin: 60,
          coordinates: [
            [2.0, 41.0],
            [2.0, 41.5],
          ],
          maneuvers: [],
        },
      ],
      anchorsByRoute: [
        [
          { coordIndex: 0, distanceFromStartKm: 0, progress: 0, lat: 41.0, lon: 2.0, roadBearingDeg: 0 },
          { coordIndex: 1, distanceFromStartKm: 60, progress: 1, lat: 41.5, lon: 2.0, roadBearingDeg: 0 },
        ],
      ],
      weatherByRoute: [[locWeather, locWeather]],
    };

    const nowMs = new Date('2026-12-14T20:00:00').getTime();
    const activeDepMs = new Date('2026-12-15T13:00:00').getTime();
    const windows = computeDepartureWindows(bundle, 'r1', activeDepMs, 'prudent', nowMs);

    expect(windows.length).toBe(8); // 07:00 .. 21:00 every 2h
    const best = windows.find((w) => w.isBest);
    expect(best?.departureLabel).toBe('09:00');
    expect(best!.safetyScore).toBeGreaterThan(85);

    const slot13 = windows.find((w) => w.departureLabel === '13:00');
    expect(slot13?.overallRisk).toBe('danger');

    // Selecting 09:00 re-analyzes synchronously with high safety score
    const reanalyzed = analyzeFromWeatherBundle(
      bundle,
      { timeMode: 'depart_at', targetTime: '2026-12-15T09:00', windProfile: 'prudent' },
      nowMs
    );
    expect(reanalyzed[0].safetyScore).toBeGreaterThan(85);
    expect(reanalyzed[0].departureLabel).toBe('09:00');
  });
});

describe('storage (favorites & recent routes)', () => {
  it('saves, replaces preset home/work, deduplicates recent routes, and removes entries', () => {
    const store = new Map<string, string>();
    const originalLs = globalThis.localStorage;
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    };

    try {
      const home1: Place = { lat: 41.39, lon: 2.16, label: 'Carrer Balmes 50' };
      const home2: Place = { lat: 41.40, lon: 2.17, label: 'Avinguda Diagonal 400' };
      const work: Place = { lat: 41.12, lon: 1.24, label: 'Rambla Nova 20' };

      saveFavorite({ id: 'h1', name: 'Casa', preset: 'home', place: home1 });
      saveFavorite({ id: 'w1', name: 'Trabajo', preset: 'work', place: work });
      // Replacing 'home' preset should keep only the newest Casa
      const afterReplace = saveFavorite({ id: 'h2', name: 'Casa', preset: 'home', place: home2 });
      expect(afterReplace.length).toBe(2);
      expect(afterReplace[0].place.label).toBe('Avinguda Diagonal 400');

      const afterRemoveFav = removeFavorite('w1');
      expect(afterRemoveFav.length).toBe(1);
      expect(loadFavorites().length).toBe(1);

      recordRecentRoute(home2, work, []);
      recordRecentRoute(home2, work, []); // duplicate should collapse to 1
      const recents = loadRecentRoutes();
      expect(recents.length).toBe(1);
      const afterRemoveRec = removeRecentRoute(recents[0].id);
      expect(afterRemoveRec.length).toBe(0);
    } finally {
      (globalThis as unknown as { localStorage: typeof originalLs }).localStorage = originalLs;
    }
  });
});
