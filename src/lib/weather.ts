import type { AnalyzedRoute, RawRoute, RouteSegment, WindSample } from '../types';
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

function buildSampleAnchors(route: RawRoute, routeIdx: number, departureMs: number): SampleAnchor[] {
  const coords = route.coordinates;
  if (coords.length < 2) return [];

  // Cumulative distance array
  const cumKm: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    const d = haversineKm(
      { lat: coords[i - 1][1], lon: coords[i - 1][0] },
      { lat: coords[i][1], lon: coords[i][0] }
    );
    cumKm.push(cumKm[i - 1] + d);
  }

  const totalKm = Math.max(0.1, cumKm[cumKm.length - 1]);
  // Aim for 6..14 samples per route depending on distance
  const targetSamples = Math.max(4, Math.min(14, Math.round(totalKm / 12) + 2));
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

    // Compute local road bearing over a smoothed window so micro-bends don't skew crosswind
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

  if (targetMs <= timesMs[0]) {
    return pickAt(hourly, 0);
  }
  const last = timesMs.length - 1;
  if (targetMs >= timesMs[last]) {
    return pickAt(hourly, last);
  }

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

  // Circular interpolation for wind direction
  let diffDeg = ((b.windDirectionDeg - a.windDirectionDeg + 540) % 360) - 180;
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

function formatTimeHHMM(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Enriches all candidate routes with real-time/forecast wind, gusts, crosswind,
 * rain and motorcycle wind chill at the exact ETA of every segment — in a single batched Open-Meteo call.
 */
export async function analyzeRoutesWithWeather(
  rawRoutes: RawRoute[],
  departureTimeIso: string
): Promise<AnalyzedRoute[]> {
  const departureMs = new Date(departureTimeIso).getTime() || Date.now();
  const anchorsByRoute = rawRoutes.map((route, idx) =>
    buildSampleAnchors(route, idx, departureMs)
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
    const avgSpeedKmh = Math.max(40, Math.min(110, (route.distanceKm / Math.max(1, route.durationMin)) * 60));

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
      const { riskLevel, riskScore } = evaluateSegmentRisk({
        windSpeedKmh: w.windSpeedKmh,
        windGustKmh: w.windGustKmh,
        crosswindKmh: rel.crosswindKmh,
        crosswindGustKmh: rel.crosswindGustKmh,
        precipitationMm: w.precipitationMm,
        weatherCode: w.weatherCode,
      });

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

    // Build contiguous colored polyline segments between sample midpoints
    const segments: RouteSegment[] = [];
    for (let i = 0; i < samples.length; i++) {
      const startCoordIndex =
        i === 0 ? 0 : Math.floor((samples[i - 1].coordIndex + samples[i].coordIndex) / 2);
      const endCoordIndex =
        i === samples.length - 1
          ? route.coordinates.length - 1
          : Math.floor((samples[i].coordIndex + samples[i + 1].coordIndex) / 2);

      const slice = route.coordinates.slice(startCoordIndex, endCoordIndex + 1);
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

    const { safetyScore, overallRisk, warnings } = computeRouteSafety(samples);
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

  // Sort by highest wind safety score first, then shortest duration
  analyzed.sort((a, b) => {
    if (b.safetyScore !== a.safetyScore) return b.safetyScore - a.safetyScore;
    return a.durationMin - b.durationMin;
  });

  if (analyzed.length > 0) {
    analyzed[0].isWindOptimal = true;
    const fastest = analyzed.reduce((best, r) => (r.durationMin < best.durationMin ? r : best), analyzed[0]);
    fastest.isFastest = true;

    analyzed.forEach((r, idx) => {
      if (idx === 0) {
        r.name = r.avoidedHighways ? 'Óptima (secundarias)' : 'Ruta óptima frente al viento';
      } else if (r.avoidedHighways) {
        r.name = `Alternativa secundarias`;
      } else if (r.isFastest) {
        r.name = 'Alternativa más rápida';
      } else {
        r.name = `Alternativa ${idx}`;
      }
    });
  }

  return analyzed;
}
