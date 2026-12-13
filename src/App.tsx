import { useCallback, useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import type {
  AnalyzedRoute,
  LatLng,
  Place,
  RoutePreferences,
  WindSample,
  WindSensitivity,
} from './types';
import { MotoMap, type RiderState } from './components/MotoMap';
import { RoutePanel } from './components/RoutePanel';
import { NavigationOverlay } from './components/NavigationOverlay';
import { fetchCandidateRoutes } from './lib/routing';
import { analyzeRoutesWithWeather, reEvaluateRoutesWithProfile } from './lib/weather';
import { reverseGeocode } from './lib/geocoding';
import { parseShareUrl } from './lib/exportRoute';

function defaultTargetTime(): string {
  const d = new Date();
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15 + 30);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export default function App() {
  // Apple Maps frosted-glass aesthetic: crisp light theme by default, 1-tap dark switch
  const [theme, setTheme] = useState<'dark' | 'light'>('light');
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [prefs, setPrefs] = useState<RoutePreferences>({
    avoidHighways: false,
    avoidTolls: false,
    timeMode: 'now',
    targetTime: defaultTargetTime(),
    windProfile: 'prudent',
  });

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
        windProfile: shared.windProfile ?? 'prudent',
      };
      setPrefs(nextPrefs);
      if (shared.origin) setOrigin(shared.origin);
      if (shared.dest) setDestination(shared.dest);
      if (shared.origin && shared.dest) {
        calculate(shared.origin, shared.dest, nextPrefs);
      }
    }
  }, [calculate]);

  // Changing wind sensitivity re-scores routes instantaneously with zero extra API calls
  const handleChangeWindProfile = useCallback((profile: WindSensitivity) => {
    setPrefs((prev) => ({ ...prev, windProfile: profile }));
    setRoutes((prevRoutes) => {
      if (prevRoutes.length === 0) return prevRoutes;
      const updated = reEvaluateRoutesWithProfile(prevRoutes, profile);
      return updated;
    });
  }, []);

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

  const isDark = theme === 'dark';
  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;

  const floatingGlass = isDark
    ? 'border-white/14 bg-slate-900/78 text-slate-100 shadow-[0_10px_30px_rgba(0,0,0,0.45)]'
    : 'border-white/75 bg-white/80 text-slate-800 shadow-[0_10px_30px_rgba(15,23,42,0.14)]';

  return (
    <div
      className={`relative h-full w-full overflow-hidden ${
        isDark ? 'theme-dark bg-slate-950' : 'theme-light bg-slate-100'
      }`}
    >
      <MotoMap
        theme={theme}
        origin={origin}
        destination={destination}
        routes={routes}
        selectedRouteId={selectedRouteId}
        focusSample={focusSample}
        onSelectRoute={setSelectedRouteId}
        onMapClick={handleMapClick}
        navigating={navigating}
        riderState={riderState}
      />

      {/* Floating Apple-style translucent controls (Theme + Risk Legend) */}
      {!navigating && (
        <div className="pointer-events-none fixed right-14 top-3 z-10 flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className={`flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold backdrop-blur-2xl backdrop-saturate-150 transition-all hover:scale-[1.02] ${floatingGlass}`}
            >
              {isDark ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" /> Claro
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-sky-500" /> Oscuro
                </>
              )}
            </button>
          </div>

          <div
            className={`pointer-events-auto hidden sm:flex items-center gap-2.5 rounded-full border px-3.5 py-1.5 text-[11px] font-semibold backdrop-blur-2xl backdrop-saturate-150 ${floatingGlass}`}
          >
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Favorable
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-yellow-500" /> Moderado
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-orange-500" /> Precaución
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-red-500" /> Peligroso
            </span>
          </div>
        </div>
      )}

      {/* Map tap helper toast */}
      {mapTip && !navigating && (
        <div
          className={`fixed left-1/2 top-4 z-30 -translate-x-1/2 rounded-full border px-4 py-2 text-xs font-semibold backdrop-blur-2xl ${floatingGlass}`}
        >
          {mapTip}
        </div>
      )}

      {/* Planner Panel vs Live Navigation HUD */}
      {!navigating ? (
        <RoutePanel
          theme={theme}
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
          onChangeWindProfile={handleChangeWindProfile}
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
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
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
