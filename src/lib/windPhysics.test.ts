import { describe, expect, it } from 'vitest';
import {
  bearingDeg,
  calcMotoWindChill,
  computeRelativeWind,
  evaluateSegmentRisk,
  haversineKm,
} from './windPhysics';
import { decodePolyline } from './routing';
import { resolveRouteSchedule } from './weather';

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

  it('decodes polyline correctly', () => {
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
    expect(pts.length).toBe(3);
    expect(pts[0][1]).toBeCloseTo(38.5, 1);
    expect(pts[0][0]).toBeCloseTo(-120.2, 1);
  });
});
