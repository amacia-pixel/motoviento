import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadCleanMapStyle } from './mapStyle';
import { buildGoogleMapsUrl, buildShareUrl, parseShareUrl } from './exportRoute';
import { reEvaluateRoutesWithProfile } from './weather';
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
      const share = buildShareUrl(origin, dest, prefs);
      const parsedUrl = new URL(share);
      (globalThis as unknown as { window: { location: { href: string; search: string } } }).window.location.search =
        parsedUrl.search;

      const parsed = parseShareUrl();
      expect(parsed.origin?.label).toBe('Passeig de Gràcia 40');
      expect(parsed.dest?.label).toBe('Rambla Nova 20');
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
});
