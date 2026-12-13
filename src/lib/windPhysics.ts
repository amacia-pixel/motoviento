import type { LatLng, RelativeWindType, RiskLevel, WindSample } from '../types';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371;

export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = (b.lat - a.lat) * DEG2RAD;
  const dLon = (b.lon - a.lon) * DEG2RAD;
  const lat1 = a.lat * DEG2RAD;
  const lat2 = b.lat * DEG2RAD;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Compass bearing from a -> b in [0, 360) */
export function bearingDeg(a: LatLng, b: LatLng): number {
  const lat1 = a.lat * DEG2RAD;
  const lat2 = b.lat * DEG2RAD;
  const dLon = (b.lon - a.lon) * DEG2RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (Math.atan2(y, x) * RAD2DEG + 360) % 360;
}

/** Normalize angle into (-180, 180] */
export function normalizeSignedDeg(angle: number): number {
  let a = ((angle + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  return a;
}

export function compassLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const idx = Math.round(((deg % 360 + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export interface RelativeWindBreakdown {
  crosswindKmh: number;
  crosswindGustKmh: number;
  headwindKmh: number;
  relativeWindLabel: RelativeWindType;
}

/**
 * Computes crosswind and headwind components relative to motorcycle heading.
 * windFromDeg is the meteorological angle FROM which wind originates (0 = from North).
 */
export function computeRelativeWind(
  roadBearingDeg: number,
  windSpeedKmh: number,
  windGustKmh: number,
  windFromDeg: number
): RelativeWindBreakdown {
  const deltaDeg = normalizeSignedDeg(windFromDeg - roadBearingDeg);
  const deltaRad = deltaDeg * DEG2RAD;
  const sinA = Math.sin(deltaRad);
  const cosA = Math.cos(deltaRad);

  const crosswindKmh = Math.abs(windSpeedKmh * sinA);
  const crosswindGustKmh = Math.abs(windGustKmh * sinA);
  const headwindKmh = windSpeedKmh * cosA;

  let relativeWindLabel: RelativeWindType = 'Calma';
  if (windGustKmh >= 14 || windSpeedKmh >= 10) {
    const absDelta = Math.abs(deltaDeg);
    if (absDelta <= 35) {
      relativeWindLabel = 'En contra';
    } else if (absDelta >= 145) {
      relativeWindLabel = 'A favor';
    } else if (deltaDeg > 0) {
      relativeWindLabel = 'Lateral der.';
    } else {
      relativeWindLabel = 'Lateral izq.';
    }
  }

  return {
    crosswindKmh: round1(crosswindKmh),
    crosswindGustKmh: round1(crosswindGustKmh),
    headwindKmh: round1(headwindKmh),
    relativeWindLabel,
  };
}

/**
 * Motorcycle wind chill formula (NWS/Environment Canada wind chill equation)
 * using effective relative airflow (bike speed + headwind).
 */
export function calcMotoWindChill(
  tempC: number,
  apparentTempC: number,
  cruiseSpeedKmh: number,
  headwindKmh: number
): number {
  if (tempC > 16) {
    return round1(apparentTempC);
  }
  const effectiveWind = Math.max(4.8, cruiseSpeedKmh + Math.max(-25, headwindKmh));
  const vPow = Math.pow(effectiveWind, 0.16);
  const chill = 13.12 + 0.6215 * tempC - 11.37 * vPow + 0.3965 * tempC * vPow;
  return round1(Math.min(tempC, chill));
}

/**
 * Evaluates motorcycle hazard level at a route point.
 * Crosswind gusts weigh heavily because sudden lateral gusts destabilize two-wheelers.
 */
export function evaluateSegmentRisk(params: {
  windSpeedKmh: number;
  windGustKmh: number;
  crosswindKmh: number;
  crosswindGustKmh: number;
  precipitationMm: number;
  weatherCode: number;
}): { riskLevel: RiskLevel; riskScore: number } {
  const {
    windSpeedKmh,
    windGustKmh,
    crosswindKmh,
    crosswindGustKmh,
    precipitationMm,
    weatherCode,
  } = params;

  const isThunderstorm = weatherCode >= 95;
  const isFreezingOrSnow =
    (weatherCode >= 66 && weatherCode <= 77) || (weatherCode >= 85 && weatherCode <= 86);

  // Component scores 0..100
  const crossGustScore = clamp(((crosswindGustKmh - 14) / 48) * 100, 0, 100);
  const crossSustainedScore = clamp(((crosswindKmh - 10) / 36) * 100, 0, 100);
  const totalGustScore = clamp(((windGustKmh - 20) / 55) * 100, 0, 100);
  const sustainedScore = clamp(((windSpeedKmh - 15) / 45) * 100, 0, 100);
  const rainScore = clamp((precipitationMm / 5) * 85, 0, 90);
  const severeWeatherBonus = isThunderstorm ? 35 : isFreezingOrSnow ? 40 : 0;

  // Weighted worst-factor oriented risk
  const windRisk = Math.max(
    crossGustScore * 0.95,
    totalGustScore * 0.85,
    crossSustainedScore * 0.78 + sustainedScore * 0.22
  );

  const combined = clamp(
    Math.max(windRisk, rainScore) +
      Math.min(windRisk, rainScore) * 0.25 +
      severeWeatherBonus,
    0,
    100
  );

  let riskLevel: RiskLevel = 'safe';
  if (
    combined >= 72 ||
    crosswindGustKmh >= 58 ||
    windGustKmh >= 68 ||
    precipitationMm >= 6 ||
    isThunderstorm
  ) {
    riskLevel = 'danger';
  } else if (
    combined >= 48 ||
    crosswindGustKmh >= 42 ||
    windGustKmh >= 52 ||
    precipitationMm >= 2.5
  ) {
    riskLevel = 'high';
  } else if (
    combined >= 24 ||
    crosswindGustKmh >= 28 ||
    windGustKmh >= 38 ||
    precipitationMm >= 0.5
  ) {
    riskLevel = 'caution';
  }

  return {
    riskLevel,
    riskScore: Math.round(combined),
  };
}

/**
 * Overall route safety score: 100 = ideal calm moto conditions, 0 = dangerous.
 * Balances peak hazard (45%) and average exposure (55%).
 */
export function computeRouteSafety(samples: WindSample[]): {
  safetyScore: number;
  overallRisk: RiskLevel;
  warnings: string[];
} {
  if (samples.length === 0) {
    return { safetyScore: 100, overallRisk: 'safe', warnings: [] };
  }

  const maxRisk = Math.max(...samples.map((s) => s.riskScore));
  const avgRisk = samples.reduce((acc, s) => acc + s.riskScore, 0) / samples.length;
  const worstRisk = Math.round(maxRisk * 0.5 + avgRisk * 0.5);
  const safetyScore = Math.round(clamp(100 - worstRisk, 0, 100));

  let overallRisk: RiskLevel = 'safe';
  if (samples.some((s) => s.riskLevel === 'danger') || safetyScore < 35) {
    overallRisk = 'danger';
  } else if (samples.some((s) => s.riskLevel === 'high') || safetyScore < 58) {
    overallRisk = 'high';
  } else if (samples.some((s) => s.riskLevel === 'caution') || safetyScore < 80) {
    overallRisk = 'caution';
  }

  const warnings: string[] = [];
  const worstCross = samples.reduce(
    (best, s) => (s.crosswindGustKmh > best.crosswindGustKmh ? s : best),
    samples[0]
  );
  if (worstCross.crosswindGustKmh >= 42) {
    warnings.push(
      `Rachas laterales de ${Math.round(worstCross.crosswindGustKmh)} km/h cerca del km ${Math.round(
        worstCross.distanceFromStartKm
      )} (${worstCross.etaLabel})`
    );
  } else if (worstCross.crosswindGustKmh >= 28) {
    warnings.push(
      `Viento lateral moderado (${Math.round(worstCross.crosswindGustKmh)} km/h en rachas) hacia el km ${Math.round(
        worstCross.distanceFromStartKm
      )}`
    );
  }

  const worstRain = samples.reduce(
    (best, s) => (s.precipitationMm > best.precipitationMm ? s : best),
    samples[0]
  );
  if (worstRain.precipitationMm >= 0.5 || worstRain.precipitationProb >= 50) {
    warnings.push(
      `Probable lluvia (${worstRain.precipitationProb}%, ${worstRain.precipitationMm.toFixed(
        1
      )} mm/h) sobre las ${worstRain.etaLabel}`
    );
  }

  const coldest = samples.reduce(
    (best, s) => (s.motoWindChillC < best.motoWindChillC ? s : best),
    samples[0]
  );
  if (coldest.motoWindChillC <= 5) {
    warnings.push(
      `Frío intenso en moto: sensación de ${Math.round(coldest.motoWindChillC)} °C (${Math.round(
        coldest.temperatureC
      )} °C reales)`
    );
  }

  return { safetyScore, overallRisk, warnings };
}

export const RISK_COLORS: Record<RiskLevel, string> = {
  safe: '#10b981',
  caution: '#eab308',
  high: '#f97316',
  danger: '#ef4444',
};

export const RISK_LABELS: Record<RiskLevel, string> = {
  safe: 'Favorable',
  caution: 'Moderado',
  high: 'Precaución',
  danger: 'Peligroso',
};

export function describeWeatherCode(code: number): string {
  if (code === 0) return 'Despejado';
  if (code <= 2) return 'Poco nuboso';
  if (code === 3) return 'Nublado';
  if (code === 45 || code === 48) return 'Niebla';
  if (code >= 51 && code <= 57) return 'Llovizna';
  if (code >= 61 && code <= 65) return 'Lluvia';
  if (code >= 66 && code <= 67) return 'Lluvia helada';
  if (code >= 71 && code <= 77) return 'Nieve';
  if (code >= 80 && code <= 82) return 'Chubascos';
  if (code >= 85 && code <= 86) return 'Nieve intensa';
  if (code >= 95) return 'Tormenta';
  return 'Variable';
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
