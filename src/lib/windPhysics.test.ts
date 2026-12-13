import { describe, expect, it } from 'vitest';
import {
  bearingDeg,
  calcMotoWindChill,
  computeRelativeWind,
  evaluateSegmentRisk,
  haversineKm,
  selectVisibleWindSamples,
} from './windPhysics';
import type { WindSample } from '../types';
import { decodePolyline } from './routing';
import { resolveRouteSchedule } from './weather';
import { cleanTitleCase, isCatalanQuery, normalizeStreetQuery } from './geocoding';

describe('windPhysics', () => {
  it('computes pure headwind when wind blows from ahead', () => {
    const rel = computeRelativeWind(0, 30, 45, 0);
    expect(rel.crosswindKmh).toBeCloseTo(0, 1);
    expect(rel.headwindKmh).toBeCloseTo(30, 1);
    expect(rel.relativeWindLabel).toBe('En contra');
  });

  it('computes pure right crosswind when riding North and wind blows from East', () => {
    const rel = computeRelativeWind(0, 25, 50, 90);
    expect(rel.crosswindKmh).toBeCloseTo(25, 1);
    expect(rel.crosswindGustKmh).toBeCloseTo(50, 1);
    expect(rel.headwindKmh).toBeCloseTo(0, 1);
    expect(rel.relativeWindLabel).toBe('Lateral der.');
  });

  it('computes left crosswind when riding East and wind blows from North', () => {
    const rel = computeRelativeWind(90, 20, 40, 0);
    expect(rel.crosswindGustKmh).toBeCloseTo(40, 1);
    expect(rel.relativeWindLabel).toBe('Lateral izq.');
  });

  it('applies prudent thresholds by default (20/25 caution, 30/38 high, 45/55 danger)', () => {
    const caution = evaluateSegmentRisk(
      {
        windSpeedKmh: 16,
        windGustKmh: 26,
        crosswindKmh: 12,
        crosswindGustKmh: 21,
        precipitationMm: 0,
        weatherCode: 0,
      },
      'prudent'
    );
    expect(caution.riskLevel).toBe('caution');

    const high = evaluateSegmentRisk(
      {
        windSpeedKmh: 22,
        windGustKmh: 35,
        crosswindKmh: 20,
        crosswindGustKmh: 32,
        precipitationMm: 0,
        weatherCode: 1,
      },
      'prudent'
    );
    expect(high.riskLevel).toBe('high');

    const danger = evaluateSegmentRisk(
      {
        windSpeedKmh: 30,
        windGustKmh: 48,
        crosswindKmh: 28,
        crosswindGustKmh: 46,
        precipitationMm: 0,
        weatherCode: 1,
      },
      'prudent'
    );
    expect(danger.riskLevel).toBe('danger');
  });

  it('rates the same 32 km/h lateral gust more leniently in experienced profile', () => {
    const prudent = evaluateSegmentRisk(
      {
        windSpeedKmh: 20,
        windGustKmh: 34,
        crosswindKmh: 18,
        crosswindGustKmh: 32,
        precipitationMm: 0,
        weatherCode: 0,
      },
      'prudent'
    );
    const experienced = evaluateSegmentRisk(
      {
        windSpeedKmh: 20,
        windGustKmh: 34,
        crosswindKmh: 18,
        crosswindGustKmh: 32,
        precipitationMm: 0,
        weatherCode: 0,
      },
      'experienced'
    );
    expect(prudent.riskLevel).toBe('high');
    expect(experienced.riskLevel).toBe('caution');
    expect(experienced.riskScore).toBeLessThan(prudent.riskScore);
  });

  it('flags calm dry weather as safe', () => {
    const res = evaluateSegmentRisk({
      windSpeedKmh: 8,
      windGustKmh: 14,
      crosswindKmh: 4,
      crosswindGustKmh: 7,
      precipitationMm: 0,
      weatherCode: 0,
    });
    expect(res.riskLevel).toBe('safe');
  });

  it('calculates colder motorcycle wind chill at 80 km/h when temp is 10 C', () => {
    const chill = calcMotoWindChill(10, 9, 80, 10);
    expect(chill).toBeLessThan(6);
  });

  it('computes Madrid -> Segovia distance and northwest bearing accurately', () => {
    const madrid = { lat: 40.4168, lon: -3.7038 };
    const segovia = { lat: 40.9429, lon: -4.1088 };
    const dist = haversineKm(madrid, segovia);
    const brg = bearingDeg(madrid, segovia);
    expect(dist).toBeGreaterThan(60);
    expect(dist).toBeLessThan(75);
    expect(brg).toBeGreaterThan(315);
    expect(brg).toBeLessThan(345);
  });

  it('resolves arrive_by schedule by subtracting route duration from arrival time', () => {
    const now = new Date('2026-12-14T08:00:00').getTime();
    const sched = resolveRouteSchedule(
      75,
      { timeMode: 'arrive_by', targetTime: '2026-12-14T11:00' },
      now
    );
    expect(new Date(sched.arrivalMs).getHours()).toBe(11);
    expect(new Date(sched.departureMs).getHours()).toBe(9);
    expect(new Date(sched.departureMs).getMinutes()).toBe(45);
    expect(sched.departureInPast).toBe(false);
  });

  it('filters visible wind samples from most frequent to least frequent', () => {
    const mk = (idx: number, km: number, gust: number, risk: WindSample['riskLevel'] = 'safe'): WindSample => ({
      index: idx,
      coordIndex: idx * 10,
      distanceFromStartKm: km,
      etaMs: 0,
      etaLabel: '10:00',
      lat: 40,
      lon: -3,
      roadBearingDeg: 0,
      windSpeedKmh: gust * 0.7,
      windGustKmh: gust,
      windFromDeg: 90,
      windToDeg: 270,
      crosswindKmh: gust * 0.5,
      crosswindGustKmh: gust * 0.7,
      headwindKmh: 0,
      relativeWindLabel: 'Lateral der.',
      temperatureC: 15,
      apparentTempC: 14,
      motoWindChillC: 10,
      precipitationMm: 0,
      precipitationProb: 0,
      weatherCode: 0,
      riskLevel: risk,
      riskScore: 10,
    });
    const samples = Array.from({ length: 16 }, (_, i) => mk(i, i * 6, 15 + (i === 8 ? 20 : 0), i === 8 ? 'high' : 'safe'));
    const veryHigh = selectVisibleWindSamples(samples, 'very_high');
    const high = selectVisibleWindSamples(samples, 'high');
    const medium = selectVisibleWindSamples(samples, 'medium');
    const alertsOnly = selectVisibleWindSamples(samples, 'alerts_only');

    expect(veryHigh.length).toBeGreaterThan(high.length);
    expect(high.length).toBeGreaterThan(medium.length);
    expect(alertsOnly.length).toBe(1);
    expect(alertsOnly[0].index).toBe(8);
  });

  it('decodes polyline correctly', () => {
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
    expect(pts.length).toBe(3);
    expect(pts[0][1]).toBeCloseTo(38.5, 1);
    expect(pts[0][0]).toBeCloseTo(-120.2, 1);
  });

  it('normalizes Catalan and Spanish street abbreviations and elisions cleanly', () => {
    expect(isCatalanQuery('Pg. de Gràcia 40 Barcelona')).toBe(true);
    expect(normalizeStreetQuery('Pg. de Gràcia 40 Barcelona')).toBe('passeig de Gràcia 40 Barcelona');
    expect(normalizeStreetQuery('Pl. Catalunya')).toBe('plaça Catalunya');
    expect(normalizeStreetQuery('c/ Balmes 50 Barcelona')).toBe('carrer Balmes 50 Barcelona');
    expect(normalizeStreetQuery('Rbla. Nova 20 Tarragona')).toBe('rambla Nova 20 Tarragona');
    expect(normalizeStreetQuery('c/ Serrano 45 Madrid')).toBe('calle Serrano 45 Madrid');
    expect(cleanTitleCase("CARRER D'ARAGO 200")).toBe("Carrer d'Arago 200");
    expect(cleanTitleCase("L'HOSPITALET DE LLOBREGAT")).toBe("L'Hospitalet de Llobregat");
  });
});
