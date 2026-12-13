import type {
  LatLng,
  RelativeWindType,
  RiskLevel,
  WindMarkerDensity,
  WindSample,
  WindSensitivity,
} from '../types';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371;

export interface WindThresholdProfile {
  id: WindSensitivity;
  label: string;
  shortDesc: string;
  cautionCross: number;
  cautionGust: number;
  highCross: number;
  highGust: number;
  dangerCross: number;
  dangerGust: number;
}

export const WIND_PROFILES: Record<WindSensitivity, WindThresholdProfile> = {
  prudent: {
    id: 'prudent',
    label: 'Prudente',
    shortDesc: '125cc / Naked / Ciudad',
    cautionCross: 20,
    cautionGust: 25,
    highCross: 30,
    highGust: 38,
    dangerCross: 45,
    dangerGust: 55,
  },
  balanced: {
    id: 'balanced',
    label: 'Estándar',
    shortDesc: 'Media cilindrada / Sport',
    cautionCross: 25,
    cautionGust: 32,
    highCross: 38,
    highGust: 48,
    dangerCross: 52,
    dangerGust: 62,
  },
  experienced: {
    id: 'experienced',
    label: 'Experto',
    shortDesc: 'Trail / Touring pesada',
    cautionCross: 30,
    cautionGust: 40,
    highCross: 45,
    highGust: 56,
    dangerCross: 60,
    dangerGust: 72,
  },
};

export interface WindDensityOption {
  id: WindMarkerDensity;
  label: string;
  shortLabel: string;
  desc: string;
  /** Minimum km spacing between displayed markers along the route */
  minSpacingKm: number;
}

/** Ordered strictly from most frequent to least frequent */
export const WIND_DENSITY_OPTIONS: WindDensityOption[] = [
  {
    id: 'very_high',
    label: 'Muy frecuente',
    shortLabel: '~5 km',
    desc: 'Máximo detalle a lo largo de la ruta',
    minSpacingKm: 5,
  },
  {
    id: 'high',
    label: 'Frecuente',
    shortLabel: '~12 km',
    desc: 'Equilibrio entre detalle y claridad',
    minSpacingKm: 12,
  },
  {
    id: 'medium',
    label: 'Espaciada',
    shortLabel: '~25 km',
    desc: 'Solo puntos clave y zonas con rachas',
    minSpacingKm: 25,
  },
  {
    id: 'alerts_only',
    label: 'Solo alertas',
    shortLabel: 'Alertas',
    desc: 'Muestra solo tramos con viento o pico máximo',
    minSpacingKm: Infinity,
  },
];

export function selectVisibleWindSamples(
  samples: WindSample[],
  density: WindMarkerDensity
): WindSample[] {
  if (samples.length === 0) return [];
  if (density === 'alerts_only') {
    const alerts = samples.filter(
      (s) => s.riskLevel === 'caution' || s.riskLevel === 'high' || s.riskLevel === 'danger'
    );
    if (alerts.length > 0) return alerts;
    // If the entire route is calm, show just the single peak gust point so the map isn't blank
    const peak = samples.reduce(
      (best, s) => (s.windGustKmh > best.windGustKmh ? s : best),
      samples[0]
    );
    return [peak];
  }

  const opt =
    WIND_DENSITY_OPTIONS.find((o) => o.id === density) ?? WIND_DENSITY_OPTIONS[1];
  const minGap = opt.minSpacingKm;
  const chosen: WindSample[] = [];
  let lastDistKm = -Infinity;

  samples.forEach((sample, idx) => {
    const isEndpoint = idx === 0 || idx === samples.length - 1;
    // Skip exact endpoints when there are intermediate points so A/B pins stay unobstructed
    if (isEndpoint && samples.length > 3) return;
    const isSevere = sample.riskLevel === 'high' || sample.riskLevel === 'danger';
    if (isSevere || sample.distanceFromStartKm - lastDistKm >= minGap) {
      chosen.push(sample);
      lastDistKm = sample.distanceFromStartKm;
    }
  });

  if (chosen.length === 0 && samples.length > 0) {
    chosen.push(samples[Math.floor(samples.length / 2)]);
  }
  return chosen;
}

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
  let a = (((angle + 180) % 360) + 360) % 360 - 180;
  if (a === -180) a = 180;
  return a;
}

export function compassLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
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
  if (windGustKmh >= 12 || windSpeedKmh >= 9) {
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
 * Evaluates motorcycle hazard level at a route point using the active sensitivity preset.
 * Default preset is 'prudent':
 *   Moderado:   >=20 km/h lat. or >=25 km/h gusts
 *   Precaución: >=30 km/h lat. or >=38 km/h gusts
 *   Peligroso:  >=45 km/h lat. or >=55 km/h gusts
 */
export function evaluateSegmentRisk(
  params: {
    windSpeedKmh: number;
    windGustKmh: number;
    crosswindKmh: number;
    crosswindGustKmh: number;
    precipitationMm: number;
    weatherCode: number;
  },
  profileId: WindSensitivity = 'prudent'
): { riskLevel: RiskLevel; riskScore: number } {
  const {
    windSpeedKmh,
    windGustKmh,
    crosswindKmh,
    crosswindGustKmh,
    precipitationMm,
    weatherCode,
  } = params;

  const p = WIND_PROFILES[profileId];
  const isThunderstorm = weatherCode >= 95;
  const isFreezingOrSnow =
    (weatherCode >= 66 && weatherCode <= 77) || (weatherCode >= 85 && weatherCode <= 86);

  // Normalize crosswind gusts & total gusts smoothly against active profile bands
  const crossGustScore = piecewiseScore(
    crosswindGustKmh,
    p.cautionCross * 0.45,
    p.cautionCross,
    p.highCross,
    p.dangerCross
  );
  const totalGustScore = piecewiseScore(
    windGustKmh,
    p.cautionGust * 0.45,
    p.cautionGust,
    p.highGust,
    p.dangerGust
  );
  const sustainedCrossScore = piecewiseScore(
    crosswindKmh,
    p.cautionCross * 0.35,
    p.cautionCross * 0.75,
    p.highCross * 0.78,
    p.dangerCross * 0.8
  );
  const sustainedWindScore = piecewiseScore(
    windSpeedKmh,
    p.cautionGust * 0.35,
    p.cautionGust * 0.78,
    p.highGust * 0.8,
    p.dangerGust * 0.82
  );
  const rainScore = clamp((precipitationMm / 4.5) * 85, 0, 92);
  const severeWeatherBonus = isThunderstorm ? 35 : isFreezingOrSnow ? 40 : 0;

  const windRisk = Math.max(
    crossGustScore,
    totalGustScore,
    sustainedCrossScore * 0.85 + sustainedWindScore * 0.15
  );

  const combined = clamp(
    Math.max(windRisk, rainScore) +
      Math.min(windRisk, rainScore) * 0.22 +
      severeWeatherBonus,
    0,
    100
  );

  let riskLevel: RiskLevel = 'safe';
  if (
    crosswindGustKmh >= p.dangerCross ||
    windGustKmh >= p.dangerGust ||
    precipitationMm >= 5.5 ||
    isThunderstorm ||
    isFreezingOrSnow ||
    combined >= 75
  ) {
    riskLevel = 'danger';
  } else if (
    crosswindGustKmh >= p.highCross ||
    windGustKmh >= p.highGust ||
    precipitationMm >= 2.2 ||
    combined >= 50
  ) {
    riskLevel = 'high';
  } else if (
    crosswindGustKmh >= p.cautionCross ||
    windGustKmh >= p.cautionGust ||
    precipitationMm >= 0.4 ||
    combined >= 25
  ) {
    riskLevel = 'caution';
  }

  return {
    riskLevel,
    riskScore: Math.round(combined),
  };
}

/** Maps a metric cleanly onto 0 -> 25 (caution) -> 50 (high) -> 75 (danger) -> 100 */
function piecewiseScore(val: number, zeroAt: number, c: number, h: number, d: number): number {
  if (val <= zeroAt) return 0;
  if (val < c) return ((val - zeroAt) / Math.max(1, c - zeroAt)) * 25;
  if (val < h) return 25 + ((val - c) / Math.max(1, h - c)) * 25;
  if (val < d) return 50 + ((val - h) / Math.max(1, d - h)) * 25;
  return clamp(75 + ((val - d) / Math.max(1, d * 0.35)) * 25, 75, 100);
}

/**
 * Overall route safety score: 100 = ideal calm moto conditions, 0 = dangerous.
 */
export function computeRouteSafety(
  samples: WindSample[],
  profileId: WindSensitivity = 'prudent'
): {
  safetyScore: number;
  overallRisk: RiskLevel;
  warnings: string[];
} {
  if (samples.length === 0) {
    return { safetyScore: 100, overallRisk: 'safe', warnings: [] };
  }

  const p = WIND_PROFILES[profileId];
  const maxRisk = Math.max(...samples.map((s) => s.riskScore));
  const avgRisk = samples.reduce((acc, s) => acc + s.riskScore, 0) / samples.length;
  const worstRisk = Math.round(maxRisk * 0.55 + avgRisk * 0.45);
  const safetyScore = Math.round(clamp(100 - worstRisk, 0, 100));

  let overallRisk: RiskLevel = 'safe';
  if (samples.some((s) => s.riskLevel === 'danger') || safetyScore < 30) {
    overallRisk = 'danger';
  } else if (samples.some((s) => s.riskLevel === 'high') || safetyScore < 55) {
    overallRisk = 'high';
  } else if (samples.some((s) => s.riskLevel === 'caution') || safetyScore < 78) {
    overallRisk = 'caution';
  }

  const warnings: string[] = [];
  const worstCross = samples.reduce(
    (best, s) => (s.crosswindGustKmh > best.crosswindGustKmh ? s : best),
    samples[0]
  );
  if (worstCross.crosswindGustKmh >= p.highCross) {
    warnings.push(
      `Rachas laterales fuertes (${Math.round(worstCross.crosswindGustKmh)} km/h) cerca del km ${Math.round(
        worstCross.distanceFromStartKm
      )} (${worstCross.etaLabel})`
    );
  } else if (worstCross.crosswindGustKmh >= p.cautionCross) {
    warnings.push(
      `Viento lateral moderado (${Math.round(worstCross.crosswindGustKmh)} km/h en rachas) hacia el km ${Math.round(
        worstCross.distanceFromStartKm
      )}`
    );
  }

  const worstGust = samples.reduce(
    (best, s) => (s.windGustKmh > best.windGustKmh ? s : best),
    samples[0]
  );
  if (worstGust.windGustKmh >= p.highGust && worstCross.crosswindGustKmh < p.highCross) {
    warnings.push(
      `Rachas generales de ${Math.round(worstGust.windGustKmh)} km/h hacia el km ${Math.round(
        worstGust.distanceFromStartKm
      )} (${worstGust.etaLabel})`
    );
  }

  const worstRain = samples.reduce(
    (best, s) => (s.precipitationMm > best.precipitationMm ? s : best),
    samples[0]
  );
  if (worstRain.precipitationMm >= 0.4 || worstRain.precipitationProb >= 50) {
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
