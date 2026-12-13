import { useCallback, useEffect, useState } from 'react';
import type {
  AnalyzedRoute,
  LatLng,
  Place,
  RoutePreferences,
  WindMarkerDensity,
  WindSample,
  WindSensitivity,
} from './types';
import { MotoMap, type RiderState } from './components/MotoMap';
import { TopBar } from './components/TopBar';
import { RoutePanel } from './components/RoutePanel';
import { NavigationOverlay } from './components/NavigationOverlay';
import { fetchCandidateRoutes } from './lib/routing';
import { analyzeRoutesWithWeather, reEvaluateRoutesWithProfile } from './lib/weather';
import { reverseGeocode } from './lib/geocoding';
import { parseShareUrl } from './lib/exportRoute';

const LS_PROFILE = 'mv_wind_profile';
const LS_DENSITY = 'mv_wind_density';
const LS_THEME = 'mv_theme';
const LS_NO_HIGHWAYS = 'mv_no_highways';
const LS_NO_TOLLS = 'mv_no_tolls';

function loadStoredBool(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function loadStoredProfile(): WindSensitivity {
  try {
    const v = localStorage.getItem(LS_PROFILE);
    if (v === 'prudent' || v === 'balanced' || v === 'experienced') return v;
  } catch {
    // ignore storage errors
  }
  return 'prudent';
}

function loadStoredDensity(): WindMarkerDensity {
  try {
    const v = localStorage.getItem(LS_DENSITY);
    if (v === 'very_high' || v === 'high' || v === 'medium' || v === 'alerts_only') return v;
  } catch {
    // ignore storage errors
  }
  return 'high';
}

function loadStoredTheme(): 'dark' | 'light' {
  try {
    const v = localStorage.getItem(LS_THEME);
    if (v === 'dark' || v === 'light') return v;
  } catch {
    // ignore storage errors
  }
  return 'light';
}

function defaultTargetTime(): string {
  const d = new Date();
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15 + 30);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(loadStoredTheme);
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [prefs, setPrefs] = useState<RoutePreferences>(() => ({
    avoidHighways: loadStoredBool(LS_NO_HIGHWAYS),
    avoidTolls: loadStoredBool(LS_NO_TOLLS),
    timeMode: 'now',
    targetTime: defaultTargetTime(),
    windProfile: loadStoredProfile(),
    windDensity: loadStoredDensity(),
  }));

  const [routes, setRoutes] = useState<AnalyzedRoute[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [focusSample, setFocusSample] = useState<WindSample | null>(null);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mapTip, setMapTip] = useState<string | null>(null);

  const [navigating, setNavigating] = useState(false);
  const [simulateNav, setSimulateNav] = useState(false);
  const [riderState, setRiderState] = useState<RiderState | null>(null);

  const handleChangeTheme = useCallback((next: 'dark' | 'light') => {
    setTheme(next);
    try {
      localStorage.setItem(LS_THEME, next);
    } catch {
      // ignore
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next = t === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(LS_THEME, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const calculate = useCallback(
    async (orig: Place, dest: Place, routePrefs: RoutePreferences) => {
      setLoading(true);
      setError(null);
      try {
        const raw = await fetchCandidateRoutes(orig, dest, routePrefs);
        if (raw.length === 0) {
          throw new Error('No se encontró ninguna ruta transitable entre esos dos puntos.');
        }
        const analyzed = await analyzeRoutesWithWeather(raw, routePrefs);
        setRoutes(analyzed);
        setSelectedRouteId(analyzed[0]?.id ?? null);
        setFocusSample(null);
      } catch (err) {
        console.error(err);
        setError(
          err instanceof Error
            ? `No se pudo calcular la ruta: ${err.message}`
            : 'Error al consultar la ruta o la previsión del viento. Reintenta en unos segundos.'
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Load shared route from URL query params on mount
  useEffect(() => {
    const shared = parseShareUrl();
    if (shared.origin || shared.dest) {
      const nextPrefs: RoutePreferences = {
        avoidHighways: shared.avoidHighways ?? false,
        avoidTolls: shared.avoidTolls ?? false,
        timeMode: shared.timeMode ?? 'now',
        targetTime: shared.targetTime ?? defaultTargetTime(),
        windProfile: shared.windProfile ?? loadStoredProfile(),
        windDensity: shared.windDensity ?? loadStoredDensity(),
      };
      setPrefs(nextPrefs);
      if (shared.origin) setOrigin(shared.origin);
      if (shared.dest) setDestination(shared.dest);
      if (shared.origin && shared.dest) {
        calculate(shared.origin, shared.dest, nextPrefs);
      }
    }
  }, [calculate]);

  const handleChangeWindProfile = useCallback((profile: WindSensitivity) => {
    try {
      localStorage.setItem(LS_PROFILE, profile);
    } catch {
      // ignore
    }
    setPrefs((prev) => ({ ...prev, windProfile: profile }));
    setRoutes((prevRoutes) => {
      if (prevRoutes.length === 0) return prevRoutes;
      return reEvaluateRoutesWithProfile(prevRoutes, profile);
    });
  }, []);

  const handleChangeWindDensity = useCallback((density: WindMarkerDensity) => {
    try {
      localStorage.setItem(LS_DENSITY, density);
    } catch {
      // ignore
    }
    setPrefs((prev) => ({ ...prev, windDensity: density }));
  }, []);

  const handleToggleAvoidHighways = useCallback(() => {
    const nextPrefs = { ...prefs, avoidHighways: !prefs.avoidHighways };
    try {
      localStorage.setItem(LS_NO_HIGHWAYS, nextPrefs.avoidHighways ? '1' : '0');
    } catch {
      // ignore
    }
    setPrefs(nextPrefs);
    if (origin && destination && routes.length > 0) {
      calculate(origin, destination, nextPrefs);
    }
  }, [prefs, origin, destination, routes.length, calculate]);

  const handleToggleAvoidTolls = useCallback(() => {
    const nextPrefs = { ...prefs, avoidTolls: !prefs.avoidTolls };
    try {
      localStorage.setItem(LS_NO_TOLLS, nextPrefs.avoidTolls ? '1' : '0');
    } catch {
      // ignore
    }
    setPrefs(nextPrefs);
    if (origin && destination && routes.length > 0) {
      calculate(origin, destination, nextPrefs);
    }
  }, [prefs, origin, destination, routes.length, calculate]);

  const handleRequestMyLocation = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setError('Tu navegador no soporta geolocalización.');
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const coord = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        const place = await reverseGeocode(coord);
        const labeled: Place = {
          ...place,
          label: `Mi ubicación (${place.label})`,
        };
        setOrigin(labeled);
        setLocating(false);
        if (destination) {
          calculate(labeled, destination, prefs);
        }
      },
      () => {
        setLocating(false);
        setError('No se pudo obtener tu ubicación. Activa el permiso de GPS o escribe tu origen.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, [destination, prefs, calculate]);

  const handleMapClick = useCallback(
    async (coord: LatLng) => {
      const place = await reverseGeocode(coord);
      if (!origin) {
        setOrigin(place);
        setMapTip('Origen fijado. Ahora toca en el mapa tu destino.');
        setTimeout(() => setMapTip(null), 3500);
      } else {
        setDestination(place);
        calculate(origin, place, prefs);
      }
    },
    [origin, prefs, calculate]
  );

  const handleSwap = () => {
    if (!origin || !destination) return;
    setOrigin(destination);
    setDestination(origin);
    calculate(destination, origin, prefs);
  };

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;

  return (
    <div
      className={`relative h-full w-full overflow-hidden ${
        theme === 'dark' ? 'theme-dark' : 'theme-light'
      }`}
    >
      {/* Top Editorial Utility Bar (hidden during full-screen GPS navigation) */}
      {!navigating && (
        <TopBar
          theme={theme}
          avoidHighways={prefs.avoidHighways}
          avoidTolls={prefs.avoidTolls}
          windProfile={prefs.windProfile}
          windDensity={prefs.windDensity}
          onChangeTheme={handleChangeTheme}
          onToggleAvoidHighways={handleToggleAvoidHighways}
          onToggleAvoidTolls={handleToggleAvoidTolls}
          onChangeWindProfile={handleChangeWindProfile}
          onChangeWindDensity={handleChangeWindDensity}
        />
      )}

      <MotoMap
        theme={theme}
        origin={origin}
        destination={destination}
        routes={routes}
        selectedRouteId={selectedRouteId}
        windDensity={prefs.windDensity}
        focusSample={focusSample}
        onSelectRoute={setSelectedRouteId}
        onMapClick={handleMapClick}
        navigating={navigating}
        riderState={riderState}
      />

      {/* Map tap helper toast */}
      {mapTip && !navigating && (
        <div className="fixed left-1/2 top-16 z-30 -translate-x-1/2 rounded-lg border px-4 py-2 text-xs font-bold mv-surface">
          {mapTip}
        </div>
      )}

      {!navigating ? (
        <RoutePanel
          origin={origin}
          destination={destination}
          prefs={prefs}
          routes={routes}
          selectedRouteId={selectedRouteId}
          loading={loading}
          error={error}
          locating={locating}
          mapCenterBias={origin ?? undefined}
          onChangeOrigin={setOrigin}
          onChangeDestination={setDestination}
          onSwap={handleSwap}
          onRequestMyLocation={handleRequestMyLocation}
          onChangePrefs={setPrefs}
          onCalculate={() => {
            if (origin && destination) calculate(origin, destination, prefs);
          }}
          onSelectRoute={setSelectedRouteId}
          onFocusSample={setFocusSample}
          onStartNavigation={(sim) => {
            if (!selectedRoute) return;
            setSimulateNav(sim);
            setNavigating(true);
          }}
        />
      ) : (
        selectedRoute && (
          <NavigationOverlay
            route={selectedRoute}
            simulate={simulateNav}
            theme={theme}
            onToggleTheme={toggleTheme}
            onRiderUpdate={setRiderState}
            onExit={() => {
              setNavigating(false);
              setSimulateNav(false);
              setRiderState(null);
            }}
          />
        )
      )}
    </div>
  );
}
