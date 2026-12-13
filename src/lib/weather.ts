import type {
  AnalyzedRoute,
  RawRoute,
  RoutePreferences,
  RouteSegment,
  WindSample,
  WindSensitivity,
} from '../types';
import {
  bearingDeg,
  calcMotoWindChill,
  computeRelativeWind,
  computeRouteSafety,
  evaluateSegmentRisk,
  haversineKm,
} from './windPhysics';

const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';

interface OpenMeteoHourly {
  time: string[];
  temperature_2m: number[];
  apparent_temperature: number[];
  precipitation_probability: number[];
  precipitation: number[];
  wind_speed_10m: number[];
  wind_direction_10m: number[];
  wind_gusts_10m: number[];
  weather_code: number[];
}

interface OpenMeteoLocationResult {
  latitude: number;
  longitude: number;
  hourly: OpenMeteoHourly;
}

interface SampleAnchor {
  routeIdx: number;
  sampleIdx: number;
  coordIndex: number;
  distanceFromStartKm: number;
  etaMs: number;
  lat: number;
  lon: number;
  roadBearingDeg: number;
}

export function resolveRouteSchedule(
  durationMin: number,
  prefs: Pick<RoutePreferences, 'timeMode' | 'targetTime'>,
  nowMs = Date.now()
): { departureMs: number; arrivalMs: number; departureInPast: boolean } {
  const durationMs = durationMin * 60 * 1000;
  if (prefs.timeMode === 'now') {
    return {
      departureMs: nowMs,
      arrivalMs: nowMs + durationMs,
      departureInPast: false,
    };
  }
  const parsedTarget = new Date(prefs.targetTime).getTime();
  const targetMs = Number.isNaN(parsedTarget) ? nowMs : parsedTarget;

  if (prefs.timeMode === 'arrive_by') {
    const rawDeparture = targetMs - durationMs;
    const departureInPast = rawDeparture < nowMs - 60_000;
    return {
      departureMs: rawDeparture,
      arrivalMs: targetMs,
      departureInPast,
    };
  }

  // depart_at
  return {
    departureMs: targetMs,
    arrivalMs: targetMs + durationMs,
    departureInPast: targetMs < nowMs - 60_000,
  };
}

function buildSampleAnchors(
  route: RawRoute,
  routeIdx: number,
  departureMs: number
): SampleAnchor[] {
  const coords = route.coordinates;
  if (coords.length < 2) return [];

  const cumKm: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    const d = haversineKm(
      { lat: coords[i - 1][1], lon: coords[i - 1][0] },
      { lat: coords[i][1], lon: coords[i][0] }
    );
    cumKm.push(cumKm[i - 1] + d);
  }

  const totalKm = Math.max(0.1, cumKm[cumKm.length - 1]);
  // Dense enough (~5–8 km) to support "Muy frecuente" marker density while keeping Open-Meteo batched fast
  const targetSamples = Math.max(5, Math.min(20, Math.round(totalKm / 6) + 2));
  const stepKm = totalKm / (targetSamples - 1);

  const chosenIndices: number[] = [0];
  let nextTarget = stepKm;
  for (let i = 1; i < coords.length - 1; i++) {
    if (cumKm[i] >= nextTarget) {
      chosenIndices.push(i);
      nextTarget += stepKm;
    }
  }
  if (chosenIndices[chosenIndices.length - 1] !== coords.length - 1) {
    chosenIndices.push(coords.length - 1);
  }

  const totalDurationMs = route.durationMin * 60 * 1000;

  return chosenIndices.map((coordIndex, sampleIdx) => {
    const distKm = cumKm[coordIndex];
    const progress = distKm / totalKm;
    const etaMs = departureMs + Math.round(progress * totalDurationMs);

    const lookBack = Math.max(0, coordIndex - 4);
    const lookAhead = Math.min(coords.length - 1, coordIndex + 4);
    const roadBearingDeg = bearingDeg(
      { lat: coords[lookBack][1], lon: coords[lookBack][0] },
      { lat: coords[lookAhead][1], lon: coords[lookAhead][0] }
    );

    return {
      routeIdx,
      sampleIdx,
      coordIndex,
      distanceFromStartKm: Math.round(distKm * 10) / 10,
      etaMs,
      lat: coords[coordIndex][1],
      lon: coords[coordIndex][0],
      roadBearingDeg,
    };
  });
}

function interpolateHourly(hourly: OpenMeteoHourly, targetMs: number) {
  const timesMs = hourly.time.map((t) => new Date(t).getTime());
  if (timesMs.length === 0) {
    return {
      temperatureC: 18,
      apparentTempC: 18,
      precipitationProb: 0,
      precipitationMm: 0,
      windSpeedKmh: 0,
      windDirectionDeg: 0,
      windGustKmh: 0,
      weatherCode: 0,
    };
  }

  if (targetMs <= timesMs[0]) return pickAt(hourly, 0);
  const last = timesMs.length - 1;
  if (targetMs >= timesMs[last]) return pickAt(hourly, last);

  let idx = 0;
  for (let i = 0; i < last; i++) {
    if (timesMs[i] <= targetMs && targetMs <= timesMs[i + 1]) {
      idx = i;
      break;
    }
  }

  const a = pickAt(hourly, idx);
  const b = pickAt(hourly, idx + 1);
  const span = Math.max(1, timesMs[idx + 1] - timesMs[idx]);
  const f = (targetMs - timesMs[idx]) / span;

  const diffDeg = ((b.windDirectionDeg - a.windDirectionDeg + 540) % 360) - 180;
  const windDirectionDeg = (a.windDirectionDeg + diffDeg * f + 360) % 360;

  return {
    temperatureC: lerp(a.temperatureC, b.temperatureC, f),
    apparentTempC: lerp(a.apparentTempC, b.apparentTempC, f),
    precipitationProb: Math.round(lerp(a.precipitationProb, b.precipitationProb, f)),
    precipitationMm: Math.round(lerp(a.precipitationMm, b.precipitationMm, f) * 10) / 10,
    windSpeedKmh: Math.round(lerp(a.windSpeedKmh, b.windSpeedKmh, f) * 10) / 10,
    windDirectionDeg: Math.round(windDirectionDeg),
    windGustKmh: Math.round(lerp(a.windGustKmh, b.windGustKmh, f) * 10) / 10,
    weatherCode: f < 0.5 ? a.weatherCode : b.weatherCode,
  };
}

function pickAt(h: OpenMeteoHourly, i: number) {
  return {
    temperatureC: h.temperature_2m[i] ?? 18,
    apparentTempC: h.apparent_temperature[i] ?? h.temperature_2m[i] ?? 18,
    precipitationProb: h.precipitation_probability[i] ?? 0,
    precipitationMm: h.precipitation[i] ?? 0,
    windSpeedKmh: h.wind_speed_10m[i] ?? 0,
    windDirectionDeg: h.wind_direction_10m[i] ?? 0,
    windGustKmh: h.wind_gusts_10m[i] ?? h.wind_speed_10m[i] ?? 0,
    weatherCode: h.weather_code[i] ?? 0,
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function formatTimeHHMM(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function buildSegments(coordinates: [number, number][], samples: WindSample[]): RouteSegment[] {
  const segments: RouteSegment[] = [];
  for (let i = 0; i < samples.length; i++) {
    const startCoordIndex =
      i === 0 ? 0 : Math.floor((samples[i - 1].coordIndex + samples[i].coordIndex) / 2);
    const endCoordIndex =
      i === samples.length - 1
        ? coordinates.length - 1
        : Math.floor((samples[i].coordIndex + samples[i + 1].coordIndex) / 2);

    const slice = coordinates.slice(startCoordIndex, endCoordIndex + 1);
    if (slice.length >= 2) {
      segments.push({
        startCoordIndex,
        endCoordIndex,
        coordinates: slice,
        sample: samples[i],
        riskLevel: samples[i].riskLevel,
      });
    }
  }
  return segments;
}

function rankAndLabelRoutes(routes: AnalyzedRoute[]): AnalyzedRoute[] {
  const sorted = [...routes].sort((a, b) => {
    if (b.safetyScore !== a.safetyScore) return b.safetyScore - a.safetyScore;
    return a.durationMin - b.durationMin;
  });

  if (sorted.length > 0) {
    const fastest = sorted.reduce(
      (best, r) => (r.durationMin < best.durationMin ? r : best),
      sorted[0]
    );
    sorted.forEach((r, idx) => {
      r.isWindOptimal = idx === 0;
      r.isFastest = r.id === fastest.id;
      if (idx === 0) {
        r.name = r.avoidedHighways ? 'Óptima (secundarias)' : 'Ruta óptima frente al viento';
      } else if (r.avoidedHighways) {
        r.name = 'Alternativa secundarias';
      } else if (r.isFastest) {
        r.name = 'Alternativa más rápida';
      } else {
        r.name = `Alternativa ${idx}`;
      }
    });
  }
  return sorted;
}

/**
 * Re-scores already-fetched routes immediately when the user switches wind sensitivity preset
 * (zero extra API calls!).
 */
export function reEvaluateRoutesWithProfile(
  routes: AnalyzedRoute[],
  profileId: WindSensitivity
): AnalyzedRoute[] {
  const updated = routes.map((route) => {
    const samples: WindSample[] = route.samples.map((s) => {
      const { riskLevel, riskScore } = evaluateSegmentRisk(
        {
          windSpeedKmh: s.windSpeedKmh,
          windGustKmh: s.windGustKmh,
          crosswindKmh: s.crosswindKmh,
          crosswindGustKmh: s.crosswindGustKmh,
          precipitationMm: s.precipitationMm,
          weatherCode: s.weatherCode,
        },
        profileId
      );
      return { ...s, riskLevel, riskScore };
    });

    const segments = buildSegments(route.coordinates, samples);
    const { safetyScore, overallRisk, warnings } = computeRouteSafety(samples, profileId);
    return {
      ...route,
      samples,
      segments,
      safetyScore,
      overallRisk,
      warnings,
    };
  });

  return rankAndLabelRoutes(updated);
}

/**
 * Enriches all candidate routes with real-time/forecast wind, gusts, crosswind,
 * rain and motorcycle wind chill at the exact ETA of every segment — supporting
 * "Salir ahora", "Salir a las..." and "Llegar antes de..." modes.
 */
export async function analyzeRoutesWithWeather(
  rawRoutes: RawRoute[],
  prefs: Pick<RoutePreferences, 'timeMode' | 'targetTime' | 'windProfile'>
): Promise<AnalyzedRoute[]> {
  const nowMs = Date.now();
  const schedules = rawRoutes.map((route) =>
    resolveRouteSchedule(route.durationMin, prefs, nowMs)
  );
  const anchorsByRoute = rawRoutes.map((route, idx) =>
    buildSampleAnchors(route, idx, schedules[idx].departureMs)
  );
  const allAnchors = anchorsByRoute.flat();

  if (allAnchors.length === 0) return [];

  const lats = allAnchors.map((a) => a.lat.toFixed(4)).join(',');
  const lons = allAnchors.map((a) => a.lon.toFixed(4)).join(',');

  const params = new URLSearchParams({
    latitude: lats,
    longitude: lons,
    hourly:
      'temperature_2m,apparent_temperature,precipitation_probability,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code',
    wind_speed_unit: 'kmh',
    forecast_days: '7',
    timezone: 'auto',
  });

  const res = await fetch(`${OPEN_METEO_URL}?${params.toString()}`);
  if (!res.ok) {
    throw new Error(`Open-Meteo HTTP ${res.status}`);
  }
  const payload = (await res.json()) as OpenMeteoLocationResult | OpenMeteoLocationResult[];
  const weatherList = Array.isArray(payload) ? payload : [payload];

  let cursor = 0;
  const analyzed: AnalyzedRoute[] = rawRoutes.map((route, routeIdx) => {
    const anchors = anchorsByRoute[routeIdx];
    const sched = schedules[routeIdx];
    const avgSpeedKmh = Math.max(
      40,
      Math.min(110, (route.distanceKm / Math.max(1, route.durationMin)) * 60)
    );

    const samples: WindSample[] = anchors.map((anchor, sIdx) => {
      const wData = weatherList[cursor++];
      const w = interpolateHourly(wData.hourly, anchor.etaMs);
      const rel = computeRelativeWind(
        anchor.roadBearingDeg,
        w.windSpeedKmh,
        w.windGustKmh,
        w.windDirectionDeg
      );
      const motoWindChillC = calcMotoWindChill(
        w.temperatureC,
        w.apparentTempC,
        avgSpeedKmh,
        rel.headwindKmh
      );
      const { riskLevel, riskScore } = evaluateSegmentRisk(
        {
          windSpeedKmh: w.windSpeedKmh,
          windGustKmh: w.windGustKmh,
          crosswindKmh: rel.crosswindKmh,
          crosswindGustKmh: rel.crosswindGustKmh,
          precipitationMm: w.precipitationMm,
          weatherCode: w.weatherCode,
        },
        prefs.windProfile
      );

      return {
        index: sIdx,
        coordIndex: anchor.coordIndex,
        distanceFromStartKm: anchor.distanceFromStartKm,
        etaMs: anchor.etaMs,
        etaLabel: formatTimeHHMM(anchor.etaMs),
        lat: anchor.lat,
        lon: anchor.lon,
        roadBearingDeg: anchor.roadBearingDeg,
        windSpeedKmh: w.windSpeedKmh,
        windGustKmh: w.windGustKmh,
        windFromDeg: w.windDirectionDeg,
        windToDeg: (w.windDirectionDeg + 180) % 360,
        crosswindKmh: rel.crosswindKmh,
        crosswindGustKmh: rel.crosswindGustKmh,
        headwindKmh: rel.headwindKmh,
        relativeWindLabel: rel.relativeWindLabel,
        temperatureC: Math.round(w.temperatureC * 10) / 10,
        apparentTempC: Math.round(w.apparentTempC * 10) / 10,
        motoWindChillC,
        precipitationMm: w.precipitationMm,
        precipitationProb: w.precipitationProb,
        weatherCode: w.weatherCode,
        riskLevel,
        riskScore,
      };
    });

    const segments = buildSegments(route.coordinates, samples);
    const { safetyScore, overallRisk, warnings } = computeRouteSafety(samples, prefs.windProfile);
    const maxGustKmh = Math.max(...samples.map((s) => s.windGustKmh));
    const maxCrosswindGustKmh = Math.max(...samples.map((s) => s.crosswindGustKmh));
    const avgWindKmh =
      Math.round((samples.reduce((sum, s) => sum + s.windSpeedKmh, 0) / samples.length) * 10) / 10;
    const maxRainProb = Math.max(...samples.map((s) => s.precipitationProb));
    const maxRainMm = Math.max(...samples.map((s) => s.precipitationMm));
    const minTempC = Math.min(...samples.map((s) => s.temperatureC));
    const minMotoChillC = Math.min(...samples.map((s) => s.motoWindChillC));

    return {
      ...route,
      name: route.profileTag,
      departureMs: sched.departureMs,
      arrivalMs: sched.arrivalMs,
      departureLabel: formatTimeHHMM(sched.departureMs),
      arrivalLabel: formatTimeHHMM(sched.arrivalMs),
      departureInPast: sched.departureInPast,
      samples,
      segments,
      safetyScore,
      overallRisk,
      maxGustKmh: Math.round(maxGustKmh),
      maxCrosswindGustKmh: Math.round(maxCrosswindGustKmh),
      avgWindKmh,
      maxRainProb,
      maxRainMm,
      minTempC: Math.round(minTempC),
      minMotoChillC: Math.round(minMotoChillC),
      isWindOptimal: false,
      isFastest: false,
      warnings,
    };
  });

  return rankAndLabelRoutes(analyzed);
}
