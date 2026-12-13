import { useCallback, useEffect, useMemo, useState } from 'react';
import { CloudRain, Pause, Play, X } from 'lucide-react';
import type {
  AnalyzedRoute,
  FavoritePlace,
  Place,
  RadarFrame,
  RecentRoute,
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
import {
  analyzeFromWeatherBundle,
  analyzeRoutesWithWeather,
  computeDepartureWindows,
  reEvaluateRoutesWithProfile,
  type RouteWeatherBundle,
} from './lib/weather';
import { reverseGeocode } from './lib/geocoding';
import { parseShareUrl } from './lib/exportRoute';
import { fetchRadarFrames, formatRadarTime } from './lib/radar';
import {
  loadFavorites,
  loadRecentRoutes,
  recordRecentRoute,
  removeFavorite,
  removeRecentRoute,
  saveFavorite,
} from './lib/storage';

const LS_PROFILE = 'mv_wind_profile';
const LS_DENSITY = 'mv_wind_density';
const LS_THEME = 'mv_theme';
const LS_NO_HIGHWAYS = 'mv_no_highways';
const LS_NO_TOLLS = 'mv_no_tolls';
const LS_RADAR = 'mv_radar';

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
  const [waypoints, setWaypoints] = useState<Array<Place | null>>([]);
  const [prefs, setPrefs] = useState<RoutePreferences>(() => ({
    avoidHighways: loadStoredBool(LS_NO_HIGHWAYS),
    avoidTolls: loadStoredBool(LS_NO_TOLLS),
    timeMode: 'now',
    targetTime: defaultTargetTime(),
    windProfile: loadStoredProfile(),
    windDensity: loadStoredDensity(),
  }));

  const [favorites, setFavorites] = useState<FavoritePlace[]>(loadFavorites);
  const [recentRoutes, setRecentRoutes] = useState<RecentRoute[]>(loadRecentRoutes);
  const [panelHidden, setPanelHidden] = useState(false);

  // Live RainViewer radar state
  const [radarEnabled, setRadarEnabled] = useState<boolean>(() => loadStoredBool(LS_RADAR));
  const [radarFrames, setRadarFrames] = useState<RadarFrame[]>([]);
  const [radarFrameIdx, setRadarFrameIdx] = useState<number>(0);
  const [radarPlaying, setRadarPlaying] = useState<boolean>(false);

  const [routes, setRoutes] = useState<AnalyzedRoute[]>([]);
  const [weatherBundle, setWeatherBundle] = useState<RouteWeatherBundle | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [focusSample, setFocusSample] = useState<WindSample | null>(null);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [navigating, setNavigating] = useState(false);
  const [simulateNav, setSimulateNav] = useState(false);
  const [riderState, setRiderState] = useState<RiderState | null>(null);

  // Fetch RainViewer frames whenever radar is enabled (and refresh every 10 min)
  useEffect(() => {
    if (!radarEnabled) {
      setRadarPlaying(false);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const frames = await fetchRadarFrames();
        if (!cancelled && frames.length > 0) {
          setRadarFrames(frames);
          setRadarFrameIdx(frames.length - 1); // start on latest live frame
        }
      } catch (err) {
        console.warn('RainViewer load error:', err);
      }
    };
    load();
    const refreshId = setInterval(load, 10 * 60_000);
    return () => {
      cancelled = true;
      clearInterval(refreshId);
    };
  }, [radarEnabled]);

  // Animate radar frames when playing
  useEffect(() => {
    if (!radarEnabled || !radarPlaying || radarFrames.length < 2) return;
    const id = setInterval(() => {
      setRadarFrameIdx((prev) => (prev + 1) % radarFrames.length);
    }, 900);
    return () => clearInterval(id);
  }, [radarEnabled, radarPlaying, radarFrames.length]);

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

  const handleToggleRadar = useCallback(() => {
    setRadarEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(LS_RADAR, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const calculate = useCallback(
    async (orig: Place, dest: Place, routePrefs: RoutePreferences, stops: Place[] = []) => {
      setLoading(true);
      setError(null);
      try {
        const raw = await fetchCandidateRoutes(orig, dest, routePrefs, stops);
        if (raw.length === 0) {
          throw new Error('No se encontró ninguna ruta transitable entre esos puntos.');
        }
        const { routes: analyzed, bundle } = await analyzeRoutesWithWeather(raw, routePrefs);
        setWeatherBundle(bundle);
        setRoutes(analyzed);
        setSelectedRouteId(analyzed[0]?.id ?? null);
        setFocusSample(null);
        setRecentRoutes(recordRecentRoute(orig, dest, stops));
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
        avoidHighways: shared.avoidHighways ?? loadStoredBool(LS_NO_HIGHWAYS),
        avoidTolls: shared.avoidTolls ?? loadStoredBool(LS_NO_TOLLS),
        timeMode: shared.timeMode ?? 'now',
        targetTime: shared.targetTime ?? defaultTargetTime(),
        windProfile: shared.windProfile ?? loadStoredProfile(),
        windDensity: shared.windDensity ?? loadStoredDensity(),
      };
      setPrefs(nextPrefs);
      if (shared.origin) setOrigin(shared.origin);
      if (shared.dest) setDestination(shared.dest);
      if (shared.waypoints) setWaypoints(shared.waypoints);
      if (shared.origin && shared.dest) {
        calculate(shared.origin, shared.dest, nextPrefs, shared.waypoints ?? []);
      }
    }
  }, [calculate]);

  const filledWaypoints = waypoints.filter((w): w is Place => w !== null);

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
      calculate(origin, destination, nextPrefs, filledWaypoints);
    }
  }, [prefs, origin, destination, routes.length, calculate, filledWaypoints]);

  const handleToggleAvoidTolls = useCallback(() => {
    const nextPrefs = { ...prefs, avoidTolls: !prefs.avoidTolls };
    try {
      localStorage.setItem(LS_NO_TOLLS, nextPrefs.avoidTolls ? '1' : '0');
    } catch {
      // ignore
    }
    setPrefs(nextPrefs);
    if (origin && destination && routes.length > 0) {
      calculate(origin, destination, nextPrefs, filledWaypoints);
    }
  }, [prefs, origin, destination, routes.length, calculate, filledWaypoints]);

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
          calculate(labeled, destination, prefs, filledWaypoints);
        }
      },
      () => {
        setLocating(false);
        setError('No se pudo obtener tu ubicación. Activa el permiso de GPS o escribe tu origen.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, [destination, prefs, calculate, filledWaypoints]);

  const handleSwap = () => {
    if (!origin || !destination) return;
    const revWaypoints = [...waypoints].reverse();
    setOrigin(destination);
    setDestination(origin);
    setWaypoints(revWaypoints);
    calculate(
      destination,
      origin,
      prefs,
      revWaypoints.filter((w): w is Place => w !== null)
    );
  };

  const handleAddWaypoint = () => {
    if (waypoints.length >= 4) return;
    setWaypoints((prev) => [...prev, null]);
  };

  const handleChangeWaypoint = (idx: number, place: Place | null) => {
    setWaypoints((prev) => prev.map((w, i) => (i === idx ? place : w)));
  };

  const handleRemoveWaypoint = (idx: number) => {
    setWaypoints((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleMoveWaypoint = (idx: number, direction: -1 | 1) => {
    setWaypoints((prev) => {
      const target = idx + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  };

  const handleSaveFavorite = (
    place: Place,
    preset: 'home' | 'work' | 'custom',
    customName?: string
  ) => {
    const name =
      preset === 'home' ? 'Casa' : preset === 'work' ? 'Trabajo' : customName || place.label;
    const fav: FavoritePlace = {
      id: `${preset}-${Date.now()}`,
      name,
      preset,
      place,
    };
    setFavorites(saveFavorite(fav));
  };

  const handleRemoveFavorite = (id: string) => {
    setFavorites(removeFavorite(id));
  };

  const handleLoadRecentRoute = (recent: RecentRoute) => {
    setOrigin(recent.origin);
    setDestination(recent.destination);
    setWaypoints(recent.waypoints ?? []);
    calculate(recent.origin, recent.destination, prefs, recent.waypoints ?? []);
  };

  const handleRemoveRecentRoute = (id: string) => {
    setRecentRoutes(removeRecentRoute(id));
  };

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;

  // Compute "¿A qué hora conviene salir?" strip from cached 7-day Open-Meteo bundle (0 extra API calls)
  const departureWindows = useMemo(() => {
    if (!weatherBundle || !selectedRoute) return [];
    return computeDepartureWindows(
      weatherBundle,
      selectedRoute.id,
      selectedRoute.departureMs,
      prefs.windProfile
    );
  }, [weatherBundle, selectedRoute, prefs.windProfile]);

  // Tapping a time window updates departure time & re-scores every route instantaneously
  const handleSelectDepartureWindow = useCallback(
    (departureMs: number) => {
      const d = new Date(departureMs);
      const pad = (n: number) => String(n).padStart(2, '0');
      const targetTime = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
        d.getHours()
      )}:${pad(d.getMinutes())}`;
      const nextPrefs: RoutePreferences = {
        ...prefs,
        timeMode: 'depart_at',
        targetTime,
      };
      setPrefs(nextPrefs);
      if (weatherBundle) {
        const reanalyzed = analyzeFromWeatherBundle(weatherBundle, nextPrefs);
        setRoutes(reanalyzed);
        if (selectedRouteId && reanalyzed.some((r) => r.id === selectedRouteId)) {
          setSelectedRouteId(selectedRouteId);
        } else {
          setSelectedRouteId(reanalyzed[0]?.id ?? null);
        }
      }
    },
    [prefs, weatherBundle, selectedRouteId]
  );

  const activeRadarFrame =
    radarEnabled && radarFrames.length > 0
      ? radarFrames[Math.min(radarFrameIdx, radarFrames.length - 1)]
      : null;

  return (
    <div
      className={`relative h-full w-full overflow-hidden ${
        theme === 'dark' ? 'theme-dark' : 'theme-light'
      }`}
    >
      {/* Top Editorial Utility Bar */}
      {!navigating && (
        <TopBar
          theme={theme}
          avoidHighways={prefs.avoidHighways}
          avoidTolls={prefs.avoidTolls}
          radarEnabled={radarEnabled}
          windProfile={prefs.windProfile}
          windDensity={prefs.windDensity}
          onChangeTheme={handleChangeTheme}
          onToggleAvoidHighways={handleToggleAvoidHighways}
          onToggleAvoidTolls={handleToggleAvoidTolls}
          onToggleRadar={handleToggleRadar}
          onChangeWindProfile={handleChangeWindProfile}
          onChangeWindDensity={handleChangeWindDensity}
        />
      )}

      <MotoMap
        theme={theme}
        origin={origin}
        destination={destination}
        waypoints={filledWaypoints}
        routes={routes}
        selectedRouteId={selectedRouteId}
        windDensity={prefs.windDensity}
        radarTileUrl={activeRadarFrame?.tileUrl ?? null}
        panelHidden={panelHidden}
        focusSample={focusSample}
        onSelectRoute={setSelectedRouteId}
        navigating={navigating}
        riderState={riderState}
      />

      {/* Compact Floating Rain Radar Control Pill when Radar is active */}
      {!navigating && activeRadarFrame && (
        <div className="fixed right-3 top-[168px] z-20 flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold mv-surface">
          <CloudRain className="h-3.5 w-3.5 text-sky-500 shrink-0" />
          <span className="tabular-nums">{formatRadarTime(activeRadarFrame.time)}</span>
          {radarFrames.length > 1 && (
            <button
              type="button"
              aria-label={radarPlaying ? 'Pausar radar' : 'Animar radar'}
              onClick={() => setRadarPlaying((p) => !p)}
              className="rounded p-1 hover:bg-[var(--surface-2)] cursor-pointer"
              style={{ color: 'var(--accent)' }}
            >
              {radarPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            </button>
          )}
          <button
            type="button"
            aria-label="Ocultar radar de lluvia"
            onClick={handleToggleRadar}
            className="rounded p-0.5 hover:bg-[var(--surface-2)] cursor-pointer"
            style={{ color: 'var(--ink-2)' }}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {!navigating ? (
        <RoutePanel
          origin={origin}
          destination={destination}
          waypoints={waypoints}
          prefs={prefs}
          routes={routes}
          selectedRouteId={selectedRouteId}
          departureWindows={departureWindows}
          favorites={favorites}
          recentRoutes={recentRoutes}
          panelHidden={panelHidden}
          loading={loading}
          error={error}
          locating={locating}
          mapCenterBias={origin ?? undefined}
          onChangeOrigin={setOrigin}
          onChangeDestination={setDestination}
          onAddWaypoint={handleAddWaypoint}
          onChangeWaypoint={handleChangeWaypoint}
          onRemoveWaypoint={handleRemoveWaypoint}
          onMoveWaypoint={handleMoveWaypoint}
          onSwap={handleSwap}
          onRequestMyLocation={handleRequestMyLocation}
          onChangePrefs={setPrefs}
          onSaveFavorite={handleSaveFavorite}
          onRemoveFavorite={handleRemoveFavorite}
          onLoadRecentRoute={handleLoadRecentRoute}
          onRemoveRecentRoute={handleRemoveRecentRoute}
          onTogglePanelHidden={setPanelHidden}
          onCalculate={() => {
            if (origin && destination) calculate(origin, destination, prefs, filledWaypoints);
          }}
          onSelectRoute={setSelectedRouteId}
          onSelectDepartureWindow={handleSelectDepartureWindow}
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
