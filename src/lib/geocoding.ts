import type { LatLng, Place } from '../types';

const PHOTON_URL = 'https://photon.komoot.io/api/';
const PHOTON_REVERSE_URL = 'https://photon.komoot.io/reverse';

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
    postcode?: string;
  };
}

function formatPhotonFeature(f: PhotonFeature): Place {
  const p = f.properties;
  const [lon, lat] = f.geometry.coordinates;
  const locality = p.city || p.town || p.village || p.county;
  const primary =
    p.name ||
    (p.street ? `${p.street}${p.housenumber ? ` ${p.housenumber}` : ''}` : '') ||
    locality ||
    `${lat.toFixed(4)}, ${lon.toFixed(4)}`;

  const parts = [locality && locality !== primary ? locality : null, p.state, p.country].filter(
    Boolean
  );
  return {
    label: primary,
    subtitle: parts.slice(0, 2).join(', '),
    lat,
    lon,
  };
}

export async function searchPlaces(query: string, bias?: LatLng): Promise<Place[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const params = new URLSearchParams({
    q: trimmed,
    limit: '6',
    lang: 'default',
  });
  if (bias) {
    params.set('lat', bias.lat.toFixed(4));
    params.set('lon', bias.lon.toFixed(4));
  } else {
    // Bias lightly toward Spain
    params.set('lat', '40.4168');
    params.set('lon', '-3.7038');
  }

  const res = await fetch(`${PHOTON_URL}?${params.toString()}`);
  if (!res.ok) return [];
  const data = (await res.json()) as { features?: PhotonFeature[] };
  return (data.features ?? []).map(formatPhotonFeature);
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
    // Fallback to raw coordinates
  }
  return {
    label: `${coord.lat.toFixed(4)}, ${coord.lon.toFixed(4)}`,
    subtitle: 'Punto en el mapa',
    lat: coord.lat,
    lon: coord.lon,
  };
}
