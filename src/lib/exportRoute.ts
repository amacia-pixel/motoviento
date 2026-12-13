import type {
  AnalyzedRoute,
  Place,
  RoutePreferences,
  TimeMode,
  WindMarkerDensity,
  WindSensitivity,
} from '../types';

/**
 * Opens Google Maps preserving explicit user waypoints first, or sampling intermediate
 * coordinates along the wind-optimized path when no explicit stops were added.
 */
export function buildGoogleMapsUrl(
  route: AnalyzedRoute,
  origin: Place,
  dest: Place,
  explicitWaypoints: Place[] = []
): string {
  const waypoints: string[] = [];

  if (explicitWaypoints.length > 0) {
    explicitWaypoints.slice(0, 8).forEach((wp) => {
      waypoints.push(`${wp.lat.toFixed(5)},${wp.lon.toFixed(5)}`);
    });
  } else {
    const coords = route.coordinates;
    const maxWaypoints = 6;
    if (coords.length > 10) {
      for (let i = 1; i <= maxWaypoints; i++) {
        const idx = Math.floor((coords.length * i) / (maxWaypoints + 1));
        const [lon, lat] = coords[idx];
        waypoints.push(`${lat.toFixed(5)},${lon.toFixed(5)}`);
      }
    }
  }

  const params = new URLSearchParams({
    api: '1',
    origin: `${origin.lat.toFixed(5)},${origin.lon.toFixed(5)}`,
    destination: `${dest.lat.toFixed(5)},${dest.lon.toFixed(5)}`,
    travelmode: 'driving',
  });
  if (waypoints.length > 0) {
    params.set('waypoints', waypoints.join('|'));
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function buildWazeUrl(dest: Place): string {
  return `https://waze.com/ul?ll=${dest.lat.toFixed(5)},${dest.lon.toFixed(5)}&navigate=yes`;
}

export function downloadGpx(
  route: AnalyzedRoute,
  origin: Place,
  dest: Place,
  explicitWaypoints: Place[] = []
): void {
  const safe = (s: string) => s.replace(/[<>&"']/g, '');
  const safeName = safe(`MotoViento ${origin.label} - ${dest.label}`);

  const wptsXml = explicitWaypoints
    .map(
      (w, idx) =>
        `  <wpt lat="${w.lat.toFixed(6)}" lon="${w.lon.toFixed(6)}"><name>Parada ${idx + 1}: ${safe(w.label)}</name></wpt>`
    )
    .join('\n');

  const pointsXml = route.coordinates
    .map(([lon, lat]) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"></trkpt>`)
    .join('\n');

  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="MotoViento PWA" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${safeName}</name>
    <desc>Puntuación viento: ${route.safetyScore}/100 | Rachas máx: ${route.maxGustKmh} km/h</desc>
  </metadata>
${wptsXml ? `${wptsXml}\n` : ''}  <trk>
    <name>${safeName}</name>
    <trkseg>
${pointsXml}
    </trkseg>
  </trk>
</gpx>`;

  const blob = new Blob([gpx], { type: 'application/gpx+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `motoviento-${slugify(dest.label)}.gpx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Builds a shareable URL preserving origin, destination, intermediate stops, time mode, and preferences */
export function buildShareUrl(
  origin: Place,
  dest: Place,
  prefs: RoutePreferences,
  waypoints: Place[] = []
): string {
  const url = new URL(window.location.href);
  url.searchParams.set('olat', origin.lat.toFixed(5));
  url.searchParams.set('olon', origin.lon.toFixed(5));
  url.searchParams.set('oname', origin.label);
  url.searchParams.set('dlat', dest.lat.toFixed(5));
  url.searchParams.set('dlon', dest.lon.toFixed(5));
  url.searchParams.set('dname', dest.label);
  if (waypoints.length > 0) {
    const encodedWps = waypoints
      .map((w) => `${w.lat.toFixed(5)},${w.lon.toFixed(5)},${encodeURIComponent(w.label)}`)
      .join('|');
    url.searchParams.set('wps', encodedWps);
  } else {
    url.searchParams.delete('wps');
  }
  url.searchParams.set('nh', prefs.avoidHighways ? '1' : '0');
  url.searchParams.set('nt', prefs.avoidTolls ? '1' : '0');
  url.searchParams.set('tm', prefs.timeMode);
  if (prefs.timeMode !== 'now') {
    url.searchParams.set('tt', prefs.targetTime);
  } else {
    url.searchParams.delete('tt');
  }
  url.searchParams.set('wp', prefs.windProfile);
  url.searchParams.set('wd', prefs.windDensity);
  return url.toString();
}

export function parseShareUrl(): {
  origin?: Place;
  dest?: Place;
  waypoints?: Place[];
  avoidHighways?: boolean;
  avoidTolls?: boolean;
  timeMode?: TimeMode;
  targetTime?: string;
  windProfile?: WindSensitivity;
  windDensity?: WindMarkerDensity;
} {
  const params = new URLSearchParams(window.location.search);
  const olat = Number(params.get('olat'));
  const olon = Number(params.get('olon'));
  const dlat = Number(params.get('dlat'));
  const dlon = Number(params.get('dlon'));

  const result: {
    origin?: Place;
    dest?: Place;
    waypoints?: Place[];
    avoidHighways?: boolean;
    avoidTolls?: boolean;
    timeMode?: TimeMode;
    targetTime?: string;
    windProfile?: WindSensitivity;
    windDensity?: WindMarkerDensity;
  } = {};

  if (!Number.isNaN(olat) && !Number.isNaN(olon) && params.get('olat')) {
    result.origin = {
      lat: olat,
      lon: olon,
      label: params.get('oname') || `${olat.toFixed(4)}, ${olon.toFixed(4)}`,
    };
  }
  if (!Number.isNaN(dlat) && !Number.isNaN(dlon) && params.get('dlat')) {
    result.dest = {
      lat: dlat,
      lon: dlon,
      label: params.get('dname') || `${dlat.toFixed(4)}, ${dlon.toFixed(4)}`,
    };
  }
  const wpsRaw = params.get('wps');
  if (wpsRaw) {
    const parsedWps: Place[] = [];
    for (const part of wpsRaw.split('|')) {
      const [latS, lonS, ...nameParts] = part.split(',');
      const lat = Number(latS);
      const lon = Number(lonS);
      if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
        const rawLabel = nameParts.join(',');
        parsedWps.push({
          lat,
          lon,
          label: rawLabel ? decodeURIComponent(rawLabel) : `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
        });
      }
    }
    if (parsedWps.length > 0) result.waypoints = parsedWps;
  }

  if (params.has('nh')) result.avoidHighways = params.get('nh') === '1';
  if (params.has('nt')) result.avoidTolls = params.get('nt') === '1';

  const tm = params.get('tm');
  if (tm === 'now' || tm === 'depart_at' || tm === 'arrive_by') {
    result.timeMode = tm;
  }
  const tt = params.get('tt');
  if (tt) result.targetTime = tt;

  const wp = params.get('wp');
  if (wp === 'prudent' || wp === 'balanced' || wp === 'experienced') {
    result.windProfile = wp;
  }

  const wd = params.get('wd');
  if (wd === 'very_high' || wd === 'high' || wd === 'medium' || wd === 'alerts_only') {
    result.windDensity = wd;
  }

  return result;
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || 'ruta'
  );
}
