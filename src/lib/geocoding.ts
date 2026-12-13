import type { LatLng, Place } from '../types';
import { haversineKm } from './windPhysics';

const CARTOCIUDAD_CANDIDATES_URL =
  'https://www.cartociudad.es/geocoder/api/geocoder/candidates';
const PHOTON_URL = 'https://photon.komoot.io/api/';
const PHOTON_REVERSE_URL = 'https://photon.komoot.io/reverse';

interface CartoCiudadCandidate {
  id: string;
  address?: string;
  tip_via?: string;
  portalNumber?: number | string;
  postalCode?: string;
  muni?: string;
  poblacion?: string;
  province?: string;
  type?: string;
  lat?: number;
  lng?: number;
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    town?: string;
    village?: string;
    county?: string;
    state?: string;
    country?: string;
    countrycode?: string;
    postcode?: string;
    type?: string;
  };
}

interface RankedPlace {
  place: Place;
  score: number;
}

/** Expands common Spanish street abbreviations so both geocoders match cleanly */
function normalizeStreetQuery(raw: string): string {
  return raw
    .trim()
    .replace(/^c\/\s*/i, 'calle ')
    .replace(/\bc\/\s*/gi, 'calle ')
    .replace(/\bavda?\.?\s+/gi, 'avenida ')
    .replace(/\bpza\.?\s+/gi, 'plaza ')
    .replace(/\bp[ºo°]\.?\s+/gi, 'paseo ')
    .replace(/\bctra\.?\s+/gi, 'carretera ')
    .replace(/\s+/g, ' ');
}

function looksLikeStreetQuery(q: string): boolean {
  return (
    /\d/.test(q) ||
    /\b(calle|avenida|paseo|plaza|carrer|avinguda|ronda|camino|carretera|traves[ií]a|glorieta|v[ií]a|kalea|r[uú]a)\b/i.test(
      q
    )
  );
}

/** Converts ALL-CAPS CartoCiudad labels into readable Spanish title case */
function cleanSpanishTitleCase(input: string): string {
  const lowerWords = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'a', 'en', 'd', 'i']);
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((word, idx) => {
      if (!word) return word;
      if (/^\d+[a-z]?$/i.test(word)) return word.toUpperCase();
      // Preserve parenthesized city names cleanly
      const leading = word.startsWith('(') ? '(' : '';
      const trailing = word.endsWith(')') ? ')' : word.endsWith(',') ? ',' : '';
      const core = word.slice(leading.length, word.length - trailing.length);
      if (!core) return word;
      const lower = core.toLowerCase();
      if (idx > 0 && lowerWords.has(lower)) {
        return `${leading}${lower}${trailing}`;
      }
      return `${leading}${lower.charAt(0).toUpperCase()}${lower.slice(1)}${trailing}`;
    })
    .join(' ');
}

function formatCartoCiudad(item: CartoCiudadCandidate): Place | null {
  if (typeof item.lat !== 'number' || typeof item.lng !== 'number') return null;

  let label = item.address ? item.address.trim() : '';
  // Remove redundant trailing ", Municipality" from address if we put it in subtitle
  if (item.muni && label.toLowerCase().endsWith(`, ${item.muni.toLowerCase()}`)) {
    label = label.slice(0, -(item.muni.length + 2)).trim();
  }
  label = cleanSpanishTitleCase(label || item.muni || `${item.lat.toFixed(4)}, ${item.lng.toFixed(4)}`);

  const locality = item.poblacion || item.muni;
  const subParts = [
    item.postalCode,
    locality && locality.toLowerCase() !== label.toLowerCase() ? locality : null,
    item.province && item.province.toLowerCase() !== (locality || '').toLowerCase()
      ? item.province
      : null,
  ].filter(Boolean);

  let kind: Place['kind'] = 'poi';
  if (item.type === 'portal' || item.type === 'pk') kind = 'address';
  else if (item.type === 'callejero' || item.type === 'tramo') kind = 'street';
  else if (item.type === 'municipio' || item.type === 'poblacion') kind = 'city';

  return {
    label,
    subtitle: subParts.join(', ') || 'España',
    lat: item.lat,
    lon: item.lng,
    kind,
  };
}

function formatPhotonFeature(f: PhotonFeature): Place {
  const p = f.properties;
  const [lon, lat] = f.geometry.coordinates;
  const locality = p.city || p.town || p.village || p.county;
  const streetFull = p.street
    ? `${p.street}${p.housenumber ? ` ${p.housenumber}` : ''}`
    : '';

  // For houses/streets, always lead with street + house number instead of building name
  const isAddress = p.type === 'house' || Boolean(p.street && p.housenumber);
  const primary =
    (isAddress && streetFull) ||
    (p.name && streetFull && p.name !== p.street ? `${p.name} (${streetFull})` : '') ||
    p.name ||
    streetFull ||
    locality ||
    `${lat.toFixed(4)}, ${lon.toFixed(4)}`;

  const parts = [
    p.postcode,
    locality && locality !== primary ? locality : null,
    p.state && p.state !== locality ? p.state : null,
    p.country && p.countrycode !== 'ES' ? p.country : null,
  ].filter(Boolean);

  let kind: Place['kind'] = 'poi';
  if (isAddress) kind = 'address';
  else if (p.type === 'street') kind = 'street';
  else if (p.type === 'city' || p.type === 'locality' || p.type === 'district') kind = 'city';

  return {
    label: primary,
    subtitle: parts.slice(0, 3).join(', '),
    lat,
    lon,
    kind,
  };
}

async function fetchCartoCiudad(query: string, signal?: AbortSignal): Promise<RankedPlace[]> {
  try {
    const params = new URLSearchParams({
      q: query,
      limit: '6',
    });
    const res = await fetch(`${CARTOCIUDAD_CANDIDATES_URL}?${params.toString()}`, { signal });
    if (!res.ok) return [];
    const data = (await res.json()) as CartoCiudadCandidate[];
    if (!Array.isArray(data)) return [];
    const streetIntent = looksLikeStreetQuery(query);
    return data
      .map((item, idx) => {
        const place = formatCartoCiudad(item);
        if (!place) return null;
        let score = 60 - idx * 4;
        if (streetIntent && (place.kind === 'address' || place.kind === 'street')) score += 35;
        if (place.kind === 'address') score += 10;
        return { place, score };
      })
      .filter((x): x is RankedPlace => x !== null);
  } catch {
    return [];
  }
}

async function fetchPhoton(
  query: string,
  bias?: LatLng,
  signal?: AbortSignal
): Promise<RankedPlace[]> {
  try {
    const params = new URLSearchParams({
      q: query,
      limit: '6',
      lang: 'default',
    });
    const ref = bias ?? { lat: 40.4168, lon: -3.7038 };
    params.set('lat', ref.lat.toFixed(4));
    params.set('lon', ref.lon.toFixed(4));

    const res = await fetch(`${PHOTON_URL}?${params.toString()}`, { signal });
    if (!res.ok) return [];
    const data = (await res.json()) as { features?: PhotonFeature[] };
    const streetIntent = looksLikeStreetQuery(query);

    return (data.features ?? []).map((f, idx) => {
      const place = formatPhotonFeature(f);
      let score = 55 - idx * 4;
      if (f.properties.countrycode === 'ES') score += 18;
      if (!streetIntent && (place.kind === 'city' || place.kind === 'poi')) score += 22;
      if (streetIntent && (place.kind === 'address' || place.kind === 'street')) score += 20;
      if (bias) {
        const distKm = haversineKm(bias, place);
        if (distKm < 50) score += 16;
        else if (distKm < 200) score += 8;
      }
      return { place, score };
    });
  } catch {
    return [];
  }
}

/**
 * Hybrid geocoder combining Spain's official CartoCiudad (IGN) for exact streets & house numbers
 * with Photon (OpenStreetMap) for cities, mountain passes, POIs and international places.
 */
export async function searchPlaces(
  query: string,
  bias?: LatLng,
  signal?: AbortSignal
): Promise<Place[]> {
  const normalized = normalizeStreetQuery(query);
  if (normalized.length < 2) return [];

  const [ccResults, photonResults] = await Promise.all([
    fetchCartoCiudad(normalized, signal),
    fetchPhoton(normalized, bias, signal),
  ]);

  const combined = [...ccResults, ...photonResults].sort((a, b) => b.score - a.score);

  // Deduplicate entries within ~120m of an already selected higher-ranked result
  const unique: Place[] = [];
  for (const item of combined) {
    const duplicate = unique.some(
      (existing) => haversineKm(existing, item.place) < 0.12
    );
    if (!duplicate) {
      unique.push(item.place);
    }
    if (unique.length >= 6) break;
  }

  return unique;
}

export async function reverseGeocode(coord: LatLng): Promise<Place> {
  try {
    const params = new URLSearchParams({
      lat: coord.lat.toFixed(5),
      lon: coord.lon.toFixed(5),
    });
    const res = await fetch(`${PHOTON_REVERSE_URL}?${params.toString()}`);
    if (res.ok) {
      const data = (await res.json()) as { features?: PhotonFeature[] };
      if (data.features && data.features.length > 0) {
        return formatPhotonFeature(data.features[0]);
      }
    }
  } catch {
    // Fallback to coordinates
  }
  return {
    label: `${coord.lat.toFixed(4)}, ${coord.lon.toFixed(4)}`,
    subtitle: 'Punto en el mapa',
    lat: coord.lat,
    lon: coord.lon,
    kind: 'poi',
  };
}
