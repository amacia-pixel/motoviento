import { describe, expect, it } from 'vitest';
import {
  bearingDeg,
  calcMotoWindChill,
  computeRelativeWind,
  evaluateSegmentRisk,
  haversineKm,
} from './windPhysics';
import { decodePolyline } from './routing';

describe('windPhysics', () => {
  it('computes pure headwind when wind blows from ahead', () => {
    // Riding North (0°), wind coming from North (0°)
    const rel = computeRelativeWind(0, 30, 45, 0);
    expect(rel.crosswindKmh).toBeCloseTo(0, 1);
    expect(rel.headwindKmh).toBeCloseTo(30, 1);
    expect(rel.relativeWindLabel).toBe('En contra');
  });

  it('computes pure right crosswind when riding North and wind blows from East', () => {
    // Riding North (0°), wind from East (90°)
    const rel = computeRelativeWind(0, 25, 50, 90);
    expect(rel.crosswindKmh).toBeCloseTo(25, 1);
    expect(rel.crosswindGustKmh).toBeCloseTo(50, 1);
    expect(rel.headwindKmh).toBeCloseTo(0, 1);
    expect(rel.relativeWindLabel).toBe('Lateral der.');
  });

  it('computes left crosswind when riding East and wind blows from North', () => {
    // Riding East (90°), wind from North (0°) -> delta = -90 -> left crosswind
    const rel = computeRelativeWind(90, 20, 40, 0);
    expect(rel.crosswindGustKmh).toBeCloseTo(40, 1);
    expect(rel.relativeWindLabel).toBe('Lateral izq.');
  });

  it('flags severe crosswind gusts as danger for motorcycles', () => {
    const res = evaluateSegmentRisk({
      windSpeedKmh: 38,
      windGustKmh: 62,
      crosswindKmh: 36,
      crosswindGustKmh: 60,
      precipitationMm: 0,
      weatherCode: 1,
    });
    expect(res.riskLevel).toBe('danger');
    expect(res.riskScore).toBeGreaterThanOrEqual(72);
  });

  it('flags calm dry weather as safe', () => {
    const res = evaluateSegmentRisk({
      windSpeedKmh: 10,
      windGustKmh: 16,
      crosswindKmh: 5,
      crosswindGustKmh: 8,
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

  it('decodes precision-6 polyline correctly', () => {
    // Simple smoke test verifying non-empty decoded points
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
    expect(pts.length).toBe(3);
    expect(pts[0][1]).toBeCloseTo(38.5, 1);
    expect(pts[0][0]).toBeCloseTo(-120.2, 1);
  });
});
