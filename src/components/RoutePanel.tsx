import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Briefcase,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudRain,
  Compass,
  Download,
  ExternalLink,
  History,
  Home,
  Loader2,
  Minus,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Star,
  Thermometer,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import type {
  AnalyzedRoute,
  DepartureWindowSlot,
  FavoritePlace,
  LatLng,
  Place,
  RecentRoute,
  RoutePreferences,
  TimeMode,
  WindSample,
} from '../types';
import { PlaceSearchInput } from './PlaceSearchInput';
import { compassLabel, RISK_COLORS, RISK_LABELS } from '../lib/windPhysics';
import {
  buildGoogleMapsUrl,
  buildShareUrl,
  buildWazeUrl,
  downloadGpx,
} from '../lib/exportRoute';

interface RoutePanelProps {
  origin: Place | null;
  destination: Place | null;
  waypoints: Array<Place | null>;
  prefs: RoutePreferences;
  routes: AnalyzedRoute[];
  selectedRouteId: string | null;
  departureWindows: DepartureWindowSlot[];
  favorites: FavoritePlace[];
  recentRoutes: RecentRoute[];
  panelHidden: boolean;
  loading: boolean;
  error: string | null;
  locating: boolean;
  mapCenterBias?: LatLng;
  onChangeOrigin: (p: Place | null) => void;
  onChangeDestination: (p: Place | null) => void;
  onAddWaypoint: () => void;
  onChangeWaypoint: (index: number, place: Place | null) => void;
  onRemoveWaypoint: (index: number) => void;
  onMoveWaypoint: (index: number, direction: -1 | 1) => void;
  onSwap: () => void;
  onRequestMyLocation: () => void;
  onChangePrefs: (next: RoutePreferences) => void;
  onSaveFavorite: (place: Place, preset: 'home' | 'work' | 'custom', customName?: string) => void;
  onRemoveFavorite: (id: string) => void;
  onLoadRecentRoute: (recent: RecentRoute) => void;
  onRemoveRecentRoute: (id: string) => void;
  onTogglePanelHidden: (hidden: boolean) => void;
  onCalculate: () => void;
  onSelectRoute: (id: string) => void;
  onSelectDepartureWindow: (departureMs: number) => void;
  onFocusSample: (s: WindSample) => void;
  onStartNavigation: (simulate: boolean) => void;
}

type MobileSnap = 'compact' | 'expanded';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function toLocalTimeStr(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseTargetParts(isoLocal: string): { dateStr: string; timeStr: string } {
  const [datePart, timePart] = isoLocal.split('T');
  const now = new Date();
  return {
    dateStr: datePart || toLocalDateStr(now),
    timeStr: (timePart || toLocalTimeStr(now)).slice(0, 5),
  };
}

function addMinutesToIso(isoLocal: string, deltaMin: number): string {
  const d = new Date(isoLocal);
  if (Number.isNaN(d.getTime())) {
    const now = new Date(Date.now() + deltaMin * 60_000);
    return `${toLocalDateStr(now)}T${toLocalTimeStr(now)}`;
  }
  d.setMinutes(d.getMinutes() + deltaMin);
  return `${toLocalDateStr(d)}T${toLocalTimeStr(d)}`;
}

function relativeDayOffset(dateStr: string): number | null {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const diff = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  return diff >= 0 && diff <= 2 ? diff : null;
}

const TIME_MODES: Array<{ id: TimeMode; label: string }> = [
  { id: 'now', label: 'Salir ahora' },
  { id: 'depart_at', label: 'Salir a las' },
  { id: 'arrive_by', label: 'Llegar a las' },
];

export function RoutePanel({
  origin,
  destination,
  waypoints,
  prefs,
  routes,
  selectedRouteId,
  departureWindows,
  favorites,
  recentRoutes,
  panelHidden,
  loading,
  error,
  locating,
  mapCenterBias,
  onChangeOrigin,
  onChangeDestination,
  onAddWaypoint,
  onChangeWaypoint,
  onRemoveWaypoint,
  onMoveWaypoint,
  onSwap,
  onRequestMyLocation,
  onChangePrefs,
  onSaveFavorite,
  onRemoveFavorite,
  onLoadRecentRoute,
  onRemoveRecentRoute,
  onTogglePanelHidden,
  onCalculate,
  onSelectRoute,
  onSelectDepartureWindow,
  onFocusSample,
  onStartNavigation,
}: RoutePanelProps) {
  const [mobileSnap, setMobileSnap] = useState<MobileSnap>('compact');
  const [copied, setCopied] = useState(false);
  const [activeSlot, setActiveSlot] = useState<'origin' | 'destination' | number>('destination');
  const [savingFavTarget, setSavingFavTarget] = useState<'origin' | 'destination' | null>(null);
  const [customFavName, setCustomFavName] = useState('');
  const [managingFavs, setManagingFavs] = useState(false);

  const touchStartYRef = useRef<number | null>(null);
  const prevRoutesCountRef = useRef<number>(0);

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;
  const filledWaypoints = waypoints.filter((w): w is Place => w !== null);
  const { dateStr, timeStr } = parseTargetParts(prefs.targetTime);
  const dayOffset = relativeDayOffset(dateStr);

  useEffect(() => {
    if (routes.length > 0 && prevRoutesCountRef.current === 0) {
      setMobileSnap('compact');
    }
    prevRoutesCountRef.current = routes.length;
  }, [routes.length]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null) return;
    const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
    const delta = endY - touchStartYRef.current;
    touchStartYRef.current = null;
    if (delta < -35) {
      setMobileSnap('expanded');
    } else if (delta > 35) {
      if (mobileSnap === 'expanded') setMobileSnap('compact');
      else onTogglePanelHidden(true);
    }
  };

  const todayStr = toLocalDateStr(new Date());
  const maxDateObj = new Date();
  maxDateObj.setDate(maxDateObj.getDate() + 6);
  const maxDateStr = toLocalDateStr(maxDateObj);

  const setDayOffset = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    onChangePrefs({ ...prefs, targetTime: `${toLocalDateStr(d)}T${timeStr}` });
  };

  const handleTimeModeChange = (mode: TimeMode) => {
    if (mode === 'now') {
      onChangePrefs({ ...prefs, timeMode: 'now' });
      return;
    }
    let nextTarget = prefs.targetTime;
    if (prefs.timeMode === 'now') {
      const base = new Date();
      base.setMinutes(Math.ceil(base.getMinutes() / 15) * 15 + (mode === 'arrive_by' ? 120 : 30));
      nextTarget = `${toLocalDateStr(base)}T${toLocalTimeStr(base)}`;
    }
    onChangePrefs({ ...prefs, timeMode: mode, targetTime: nextTarget });
  };

  const handleApplyFavorite = (fav: FavoritePlace) => {
    if (typeof activeSlot === 'number' && activeSlot < waypoints.length) {
      onChangeWaypoint(activeSlot, fav.place);
      return;
    }
    if (activeSlot === 'origin' || !origin) {
      onChangeOrigin(fav.place);
      setActiveSlot('destination');
    } else {
      onChangeDestination(fav.place);
    }
  };

  const handleShare = async () => {
    if (!origin || !destination) return;
    const url = buildShareUrl(origin, destination, prefs, filledWaypoints);
    if (navigator.share) {
      try {
        await navigator.share({
          title: `MotoViento: ${origin.label} → ${destination.label}`,
          text: selectedRoute
            ? `Ruta en moto (${selectedRoute.distanceKm} km) · ${selectedRoute.departureLabel}→${selectedRoute.arrivalLabel} · Viento ${selectedRoute.safetyScore}/100`
            : 'Revisa el viento en esta ruta en moto',
          url,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt('Copia este enlace:', url);
    }
  };

  const handleCalculateClick = () => {
    onCalculate();
    setMobileSnap('compact');
  };

  // COLLAPSED STATE (BOTH DESKTOP & MOBILE!) -> clears ~95% of the map!
  if (panelHidden) {
    return (
      <>
        {/* Desktop floating expand pill (top-left below top bar) */}
        <div className="fixed left-4 top-[60px] z-20 hidden md:flex items-center gap-2">
          <button
            type="button"
            onClick={() => onTogglePanelHidden(false)}
            className="flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-extrabold uppercase tracking-wider transition-transform hover:scale-[1.01] cursor-pointer mv-surface"
          >
            <PanelLeftOpen className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <span>Mostrar rutas</span>
            {selectedRoute && (
              <span
                className="ml-1 flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-bold normal-case tracking-normal tabular-nums"
                style={{ background: 'var(--surface-2)', color: 'var(--ink)' }}
              >
                <span>{selectedRoute.durationMin} min</span>
                <span>·</span>
                <span style={{ color: RISK_COLORS[selectedRoute.overallRisk] }}>
                  {selectedRoute.safetyScore}/100
                </span>
              </span>
            )}
          </button>
          {selectedRoute && (
            <button
              type="button"
              onClick={() => onStartNavigation(false)}
              className="flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white shadow-lg cursor-pointer"
              style={{ background: 'var(--go)' }}
            >
              <Navigation className="h-3.5 w-3.5 fill-white" />
              GPS
            </button>
          )}
        </div>

        {/* Mobile floating collapsed bar at very bottom (>92% map open!) */}
        <div className="fixed bottom-4 left-3 right-3 z-20 flex items-center justify-between gap-2 md:hidden">
          <button
            type="button"
            onClick={() => {
              onTogglePanelHidden(false);
              setMobileSnap('compact');
            }}
            className="flex flex-1 items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left cursor-pointer mv-surface"
          >
            <div className="flex items-center gap-2 min-w-0">
              <ChevronUp className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
              {selectedRoute ? (
                <div className="truncate text-xs font-bold tabular-nums">
                  <span>{selectedRoute.durationMin} min · {selectedRoute.distanceKm} km · </span>
                  <span style={{ color: RISK_COLORS[selectedRoute.overallRisk] }}>
                    {selectedRoute.safetyScore}/100
                  </span>
                </div>
              ) : (
                <span className="text-xs font-extrabold uppercase tracking-wider">
                  Mostrar rutas
                </span>
              )}
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider shrink-0" style={{ color: 'var(--ink-2)' }}>
              Abrir
            </span>
          </button>
          {selectedRoute && (
            <button
              type="button"
              onClick={() => onStartNavigation(false)}
              className="flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white shadow-lg cursor-pointer"
              style={{ background: 'var(--go)' }}
            >
              <Navigation className="h-3.5 w-3.5 fill-white" />
              GPS
            </button>
          )}
        </div>
      </>
    );
  }

  const isMobileCompact = mobileSnap === 'compact';
  const favTargetPlace = savingFavTarget === 'origin' ? origin : savingFavTarget === 'destination' ? destination : null;

  return (
    <aside
      className={`fixed bottom-0 left-0 right-0 z-20 flex flex-col border-t transition-all duration-300 rounded-t-2xl mv-surface md:bottom-4 md:left-4 md:right-auto md:top-[60px] md:w-[396px] md:rounded-xl md:border ${
        isMobileCompact ? 'max-h-[44vh] md:max-h-none' : 'h-[calc(100vh-58px)] md:h-auto'
      }`}
    >
      {/* Desktop Panel Collapse Header */}
      <div
        className="hidden md:flex shrink-0 items-center justify-between border-b px-3.5 py-2"
        style={{ borderColor: 'var(--line)' }}
      >
        <span className="mv-etiqueta">Planificador de ruta</span>
        <button
          type="button"
          onClick={() => onTogglePanelHidden(true)}
          title="Ocultar panel para ver todo el mapa"
          className="flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold transition-colors hover:bg-[var(--surface-2)] cursor-pointer"
          style={{ borderColor: 'var(--line)', color: 'var(--ink-2)' }}
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
          Ocultar
        </button>
      </div>

      {/* Mobile drag bar + clear Collapse / Expand buttons */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="shrink-0 touch-none select-none md:hidden"
      >
        <div className="flex items-center justify-between px-3.5 pt-2 pb-1">
          <button
            type="button"
            onClick={() => onTogglePanelHidden(true)}
            className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider cursor-pointer"
            style={{ color: 'var(--ink-2)' }}
          >
            <ChevronDown className="h-3.5 w-3.5" /> Ocultar
          </button>

          <button
            type="button"
            aria-label={isMobileCompact ? 'Expandir panel' : 'Minimizar panel'}
            onClick={() => setMobileSnap((s) => (s === 'compact' ? 'expanded' : 'compact'))}
            className="h-1.5 w-11 rounded-full cursor-pointer"
            style={{ background: 'var(--line)' }}
          />

          <button
            type="button"
            onClick={() => setMobileSnap((s) => (s === 'compact' ? 'expanded' : 'compact'))}
            className="flex items-center gap-0.5 text-[11px] font-bold uppercase tracking-wider cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            {isMobileCompact ? (
              <>
                Más <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Compactar <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* MOBILE COMPACT ROUTE SUMMARY */}
      {isMobileCompact && selectedRoute && (
        <div className="px-3.5 pb-3.5 pt-1 space-y-2.5 md:hidden">
          <div className="flex items-center gap-1.5 overflow-x-auto moto-scroll pb-0.5">
            {routes.map((r, idx) => {
              const active = r.id === selectedRoute.id;
              const col = RISK_COLORS[r.overallRisk];
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectRoute(r.id)}
                  className="shrink-0 flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer"
                  style={{
                    borderColor: active ? 'var(--line-strong)' : 'var(--line)',
                    background: active ? 'var(--surface-2)' : 'var(--surface-solid)',
                    color: 'var(--ink)',
                  }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: col }} />
                  <span>{idx === 0 ? 'Óptima' : r.avoidedHighways ? 'Secundarias' : `Alt. ${idx}`}</span>
                  <span className="tabular-nums" style={{ color: col }}>
                    {r.safetyScore}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileSnap('expanded')}
              aria-label="Editar búsqueda y opciones"
              className="ml-auto shrink-0 flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer"
              style={{
                borderColor: 'var(--line)',
                background: 'var(--surface-solid)',
                color: 'var(--ink-2)',
              }}
            >
              <Search className="h-3 w-3" /> Editar
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <span className="text-lg font-black tabular-nums">{selectedRoute.durationMin} min</span>
                <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--ink-2)' }}>
                  · {selectedRoute.distanceKm} km
                </span>
                <span
                  className="text-xs font-bold"
                  style={{ color: RISK_COLORS[selectedRoute.overallRisk] }}
                >
                  · {RISK_LABELS[selectedRoute.overallRisk]}
                </span>
              </div>
              <div
                className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums"
                style={{ color: 'var(--ink-2)' }}
              >
                <span>
                  {selectedRoute.departureLabel}→{selectedRoute.arrivalLabel}
                </span>
                <span>· Lat. {selectedRoute.maxCrosswindGustKmh} km/h</span>
                <span>· Lluvia {selectedRoute.maxRainProb}%</span>
                <span>· Moto {selectedRoute.minMotoChillC}°C</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onStartNavigation(false)}
              className="flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition-opacity active:opacity-85 cursor-pointer"
              style={{ background: 'var(--go)' }}
            >
              <Navigation className="h-3.5 w-3.5 fill-white" />
              GPS
            </button>
          </div>
        </div>
      )}

      {/* Non-clipped Search Group + Favorites + Waypoints */}
      <div
        className={`shrink-0 px-3.5 pt-2.5 space-y-2 ${
          isMobileCompact && selectedRoute ? 'hidden md:block' : 'block'
        }`}
      >
        {/* Quick Favorites Strip */}
        {(favorites.length > 0 || origin || destination) && (
          <div className="flex items-center gap-1.5 overflow-x-auto moto-scroll pb-0.5">
            {favorites.map((fav) => (
              <div
                key={fav.id}
                className="shrink-0 flex items-center rounded-lg border text-[11px] font-bold"
                style={{
                  borderColor: 'var(--line)',
                  background: 'var(--surface-solid)',
                  color: 'var(--ink)',
                }}
              >
                <button
                  type="button"
                  onClick={() => handleApplyFavorite(fav)}
                  title={`Usar ${fav.name} (${fav.place.label})`}
                  className="flex items-center gap-1 px-2 py-1 hover:bg-[var(--surface-2)] rounded-l-lg cursor-pointer"
                >
                  {fav.preset === 'home' ? (
                    <Home className="h-3 w-3" style={{ color: 'var(--go)' }} />
                  ) : fav.preset === 'work' ? (
                    <Briefcase className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                  ) : (
                    <Star className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                  )}
                  <span className="max-w-[96px] truncate">{fav.name}</span>
                </button>
                {managingFavs && (
                  <button
                    type="button"
                    aria-label={`Eliminar ${fav.name}`}
                    onClick={() => onRemoveFavorite(fav.id)}
                    className="border-l px-1.5 py-1 text-red-600 hover:bg-red-500/10 rounded-r-lg cursor-pointer"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}

            {(origin || destination) && (
              <button
                type="button"
                onClick={() => {
                  const target = destination ? 'destination' : 'origin';
                  setSavingFavTarget((cur) => (cur ? null : target));
                  setCustomFavName('');
                }}
                className="shrink-0 flex items-center gap-1 rounded-lg border border-dashed px-2 py-1 text-[11px] font-bold transition-colors hover:bg-[var(--surface-2)] cursor-pointer"
                style={{ borderColor: 'var(--line)', color: 'var(--accent)' }}
              >
                <Star className="h-3 w-3" /> Guardar lugar
              </button>
            )}

            {favorites.length > 0 && (
              <button
                type="button"
                onClick={() => setManagingFavs((m) => !m)}
                className="ml-auto shrink-0 text-[10px] font-bold uppercase tracking-wider px-1.5 py-1 cursor-pointer"
                style={{ color: 'var(--ink-3)' }}
              >
                {managingFavs ? 'Listo' : 'Editar'}
              </button>
            )}
          </div>
        )}

        {/* Inline Save Favorite mini-bar */}
        {savingFavTarget && favTargetPlace && (
          <div
            className="rounded-lg border p-2 space-y-2 text-xs"
            style={{ borderColor: 'var(--line-strong)', background: 'var(--surface-solid)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-bold">
                Guardar: <span style={{ color: 'var(--accent)' }}>{favTargetPlace.label}</span>
              </span>
              <div className="flex items-center gap-1 shrink-0">
                {origin && destination && (
                  <button
                    type="button"
                    onClick={() =>
                      setSavingFavTarget((t) => (t === 'origin' ? 'destination' : 'origin'))
                    }
                    className="rounded border px-1.5 py-0.5 text-[10px] font-bold cursor-pointer"
                    style={{ borderColor: 'var(--line)', color: 'var(--ink-2)' }}
                  >
                    {savingFavTarget === 'origin' ? 'Cambiar a destino' : 'Cambiar a origen'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSavingFavTarget(null)}
                  className="p-0.5 cursor-pointer"
                  style={{ color: 'var(--ink-2)' }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onSaveFavorite(favTargetPlace, 'home');
                  setSavingFavTarget(null);
                }}
                className="flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold cursor-pointer"
                style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
              >
                <Home className="h-3 w-3" style={{ color: 'var(--go)' }} /> Casa
              </button>
              <button
                type="button"
                onClick={() => {
                  onSaveFavorite(favTargetPlace, 'work');
                  setSavingFavTarget(null);
                }}
                className="flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold cursor-pointer"
                style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
              >
                <Briefcase className="h-3 w-3" style={{ color: 'var(--accent)' }} /> Trabajo
              </button>
              <div className="flex flex-1 items-center gap-1 min-w-[140px]">
                <input
                  type="text"
                  value={customFavName}
                  onChange={(e) => setCustomFavName(e.target.value)}
                  placeholder="Nombre (ej. Navacerrada)"
                  className="w-full rounded-md border px-2 py-1 text-[11px] focus:outline-none"
                  style={{
                    borderColor: 'var(--line)',
                    background: 'var(--bg)',
                    color: 'var(--ink)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    onSaveFavorite(favTargetPlace, 'custom', customFavName.trim() || favTargetPlace.label);
                    setSavingFavTarget(null);
                    setCustomFavName('');
                  }}
                  className="rounded-md px-2 py-1 text-[11px] font-bold cursor-pointer"
                  style={{ background: 'var(--ink)', color: 'var(--bg)' }}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Origin + Waypoints + Destination grouped box */}
        <div
          className="relative rounded-xl border"
          style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
        >
          <PlaceSearchInput
            placeholder="Origen (calle, carrer, ciudad o GPS)"
            value={origin}
            onSelect={onChangeOrigin}
            accentColor="emerald"
            bias={mapCenterBias}
            onRequestMyLocation={onRequestMyLocation}
            locating={locating}
            onFocusInput={() => {
              setActiveSlot('origin');
              setMobileSnap('expanded');
            }}
          />

          {/* Intermediate Waypoints */}
          {waypoints.map((wp, idx) => (
            <div key={`wp-${idx}`}>
              <div className="mx-3 border-t" style={{ borderColor: 'var(--line)' }} />
              <div className="flex items-center pr-1.5">
                <div className="flex-1 min-w-0">
                  <PlaceSearchInput
                    placeholder={`Parada ${idx + 1} (puerto, gasolinera, pueblo…)`}
                    value={wp}
                    onSelect={(p) => onChangeWaypoint(idx, p)}
                    accentColor="amber"
                    bias={origin ?? mapCenterBias}
                    onFocusInput={() => {
                      setActiveSlot(idx);
                      setMobileSnap('expanded');
                    }}
                  />
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  {waypoints.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label="Subir parada"
                        disabled={idx === 0}
                        onClick={() => onMoveWaypoint(idx, -1)}
                        className="rounded p-1 disabled:opacity-25 hover:bg-[var(--surface-hover)] cursor-pointer"
                        style={{ color: 'var(--ink-2)' }}
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="Bajar parada"
                        disabled={idx === waypoints.length - 1}
                        onClick={() => onMoveWaypoint(idx, 1)}
                        className="rounded p-1 disabled:opacity-25 hover:bg-[var(--surface-hover)] cursor-pointer"
                        style={{ color: 'var(--ink-2)' }}
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    aria-label="Quitar parada"
                    onClick={() => onRemoveWaypoint(idx)}
                    className="rounded p-1 hover:bg-red-500/10 text-red-600 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}

          <div className="mx-3 border-t" style={{ borderColor: 'var(--line)' }} />
          <PlaceSearchInput
            placeholder="Destino (calle, carrer o ciudad)"
            value={destination}
            onSelect={onChangeDestination}
            accentColor="amber"
            bias={origin ?? mapCenterBias}
            onFocusInput={() => {
              setActiveSlot('destination');
              setMobileSnap('expanded');
            }}
          />

          {origin && destination && waypoints.length === 0 && (
            <button
              type="button"
              title="Intercambiar origen y destino"
              onClick={onSwap}
              className="absolute right-11 top-1/2 -translate-y-1/2 z-10 rounded-md border p-1.5 shadow-sm transition-transform active:scale-95 cursor-pointer"
              style={{
                borderColor: 'var(--line)',
                background: 'var(--surface-solid)',
                color: 'var(--ink)',
              }}
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Add intermediate waypoint button */}
        <div className="flex items-center justify-between">
          {waypoints.length < 4 ? (
            <button
              type="button"
              onClick={() => {
                onAddWaypoint();
                setMobileSnap('expanded');
              }}
              className="flex items-center gap-1 text-[11px] font-bold transition-colors hover:underline cursor-pointer"
              style={{ color: 'var(--accent)' }}
            >
              <Plus className="h-3.5 w-3.5" /> Añadir parada intermedia
            </button>
          ) : (
            <span className="text-[10px]" style={{ color: 'var(--ink-3)' }}>
              Máximo 4 paradas
            </span>
          )}
          {waypoints.length > 0 && (
            <span className="text-[10px] font-semibold" style={{ color: 'var(--ink-2)' }}>
              {filledWaypoints.length}/{waypoints.length} paradas fijadas
            </span>
          )}
        </div>

        {/* Mobile Compact Quick Action Row (before routes exist) */}
        {isMobileCompact && !selectedRoute && (
          <div className="flex items-center gap-2 pb-2.5 md:hidden">
            {origin && destination ? (
              <button
                type="button"
                onClick={handleCalculateClick}
                disabled={loading}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider disabled:opacity-45 cursor-pointer"
                style={{ background: 'var(--ink)', color: 'var(--bg)' }}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Analizando…
                  </>
                ) : (
                  <>
                    <Compass className="h-4 w-4" /> Calcular ruta óptima
                  </>
                )}
              </button>
            ) : (
              <div className="flex-1 text-[11px]" style={{ color: 'var(--ink-2)' }}>
                Escribe tu origen y destino o pulsa{' '}
                <button
                  type="button"
                  onClick={() => setMobileSnap('expanded')}
                  className="font-bold underline underline-offset-2 cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Más opciones
                </button>
                .
              </div>
            )}
          </div>
        )}
      </div>

      {/* Full Scrollable Body */}
      <div
        className={`flex-1 overflow-y-auto px-3.5 py-3 space-y-3 moto-scroll ${
          isMobileCompact ? 'hidden md:block' : 'block'
        }`}
      >
        {/* Schedule + Calculate Card */}
        <div
          className="rounded-xl border p-2.5 space-y-2.5"
          style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
        >
          <div
            className="grid grid-cols-3 gap-1 rounded-lg border p-0.5"
            style={{ borderColor: 'var(--line)', background: 'var(--surface-solid)' }}
          >
            {TIME_MODES.map((m) => {
              const active = prefs.timeMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleTimeModeChange(m.id)}
                  className="rounded-md py-1.5 text-[11px] font-bold transition-colors cursor-pointer"
                  style={{
                    background: active ? 'var(--ink)' : 'transparent',
                    color: active ? 'var(--bg)' : 'var(--ink-2)',
                  }}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          {prefs.timeMode !== 'now' && (
            <div className="space-y-2 pt-0.5">
              <div className="flex items-center gap-1.5">
                {[
                  { offset: 0, label: 'Hoy' },
                  { offset: 1, label: 'Mañana' },
                  { offset: 2, label: 'Pasado' },
                ].map((d) => {
                  const active = dayOffset === d.offset;
                  return (
                    <button
                      key={d.offset}
                      type="button"
                      onClick={() => setDayOffset(d.offset)}
                      className="rounded-md border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer"
                      style={{
                        borderColor: active ? 'var(--accent)' : 'var(--line)',
                        background: active ? 'var(--accent)' : 'var(--surface-solid)',
                        color: active ? 'var(--accent-ink)' : 'var(--ink)',
                      }}
                    >
                      {d.label}
                    </button>
                  );
                })}
                <input
                  type="date"
                  aria-label="Fecha"
                  value={dateStr}
                  min={todayStr}
                  max={maxDateStr}
                  onChange={(e) =>
                    e.target.value &&
                    onChangePrefs({ ...prefs, targetTime: `${e.target.value}T${timeStr}` })
                  }
                  className="ml-auto w-[118px] rounded-md border px-2 py-1 text-[11px] font-semibold focus:outline-none"
                  style={{
                    borderColor: 'var(--line)',
                    background: 'var(--surface-solid)',
                    color: 'var(--ink)',
                  }}
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--ink-2)' }}>
                  <Clock className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  {prefs.timeMode === 'arrive_by' ? 'Llegar antes de:' : 'Hora de salida:'}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Restar 30 minutos"
                    onClick={() =>
                      onChangePrefs({
                        ...prefs,
                        targetTime: addMinutesToIso(prefs.targetTime, -30),
                      })
                    }
                    className="rounded-md border p-1.5 cursor-pointer"
                    style={{
                      borderColor: 'var(--line)',
                      background: 'var(--surface-solid)',
                      color: 'var(--ink)',
                    }}
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="time"
                    aria-label="Hora"
                    value={timeStr}
                    onChange={(e) =>
                      e.target.value &&
                      onChangePrefs({ ...prefs, targetTime: `${dateStr}T${e.target.value}` })
                    }
                    className="rounded-md border px-2.5 py-1 text-xs font-bold tabular-nums focus:outline-none"
                    style={{
                      borderColor: 'var(--line)',
                      background: 'var(--surface-solid)',
                      color: 'var(--ink)',
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Sumar 30 minutos"
                    onClick={() =>
                      onChangePrefs({
                        ...prefs,
                        targetTime: addMinutesToIso(prefs.targetTime, 30),
                      })
                    }
                    className="rounded-md border p-1.5 cursor-pointer"
                    style={{
                      borderColor: 'var(--line)',
                      background: 'var(--surface-solid)',
                      color: 'var(--ink)',
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {(prefs.avoidHighways || prefs.avoidTolls) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {prefs.avoidHighways && (
                <span
                  className="rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  Sin autovías
                </span>
              )}
              {prefs.avoidTolls && (
                <span
                  className="rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  Sin peajes
                </span>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleCalculateClick}
            disabled={!origin || !destination || loading}
            className="flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider transition-opacity hover:opacity-90 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            style={{ background: 'var(--ink)', color: 'var(--bg)' }}
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Analizando rutas y viento…
              </>
            ) : (
              <>
                <Compass className="h-4 w-4" />
                Calcular ruta óptima
              </>
            )}
          </button>
        </div>

        {/* Recent Routes (1-tap reload when no routes shown yet) */}
        {routes.length === 0 && !loading && recentRoutes.length > 0 && (
          <div className="space-y-1.5">
            <div
              className="flex items-center justify-between border-b pb-1"
              style={{ borderColor: 'var(--line)' }}
            >
              <span className="mv-etiqueta flex items-center gap-1.5">
                <History className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                Rutas recientes
              </span>
            </div>
            <div className="space-y-1.5">
              {recentRoutes.map((rec) => (
                <div
                  key={rec.id}
                  className="flex items-center gap-1 rounded-xl border transition-colors"
                  style={{ borderColor: 'var(--line)', background: 'var(--surface-solid)' }}
                >
                  <button
                    type="button"
                    onClick={() => onLoadRecentRoute(rec)}
                    className="flex-1 min-w-0 px-3 py-2 text-left hover:bg-[var(--surface-2)] rounded-l-xl cursor-pointer"
                  >
                    <div className="flex items-center gap-1 text-xs font-bold truncate">
                      <span className="truncate">{rec.origin.label}</span>
                      <ArrowRight className="h-3 w-3 shrink-0" style={{ color: 'var(--accent)' }} />
                      <span className="truncate">{rec.destination.label}</span>
                    </div>
                    {rec.waypoints && rec.waypoints.length > 0 && (
                      <div className="mt-0.5 text-[10px] truncate" style={{ color: 'var(--ink-2)' }}>
                        Por {rec.waypoints.map((w) => w.label).join(' · ')}
                      </div>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Borrar ruta reciente"
                    onClick={() => onRemoveRecentRoute(rec.id)}
                    className="p-2.5 text-[var(--ink-3)] hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Empty-state editorial guide (when no recents and no routes) */}
        {!error && routes.length === 0 && !loading && recentRoutes.length === 0 && (
          <div
            className="hidden md:block rounded-xl border p-3.5 text-xs leading-relaxed"
            style={{ borderColor: 'var(--line)', background: 'var(--surface-solid)', color: 'var(--ink-2)' }}
          >
            <p className="mv-etiqueta mb-1.5" style={{ color: 'var(--accent)' }}>
              Planificación con viento real
            </p>
            <p>
              Busca cualquier <strong style={{ color: 'var(--ink)' }}>calle, carrer o ciudad</strong>,
              añade paradas intermedias si haces ruta de curvas, y guarda <strong style={{ color: 'var(--ink)' }}>Casa</strong> o{' '}
              <strong style={{ color: 'var(--ink)' }}>Trabajo</strong> para consultar el viento en 1 toque.
            </p>
          </div>
        )}

        {/* Error banner */}
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-600/40 bg-red-600/10 p-3 text-xs font-semibold text-red-600 dark:text-red-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Candidate Routes Comparison */}
        {routes.length > 0 && (
          <div className="space-y-2">
            <div
              className="flex items-center justify-between border-b pb-1"
              style={{ borderColor: 'var(--line)' }}
            >
              <h2 className="mv-etiqueta">Rutas ({routes.length})</h2>
              <span className="text-[11px]" style={{ color: 'var(--ink-2)' }}>
                Ordenadas por viento
              </span>
            </div>

            <div className="space-y-2">
              {routes.map((route) => {
                const isSelected = selectedRoute?.id === route.id;
                const riskColor = RISK_COLORS[route.overallRisk];
                return (
                  <button
                    key={route.id}
                    type="button"
                    onClick={() => onSelectRoute(route.id)}
                    className="w-full rounded-xl border p-3 text-left transition-all cursor-pointer"
                    style={{
                      borderColor: isSelected ? 'var(--line-strong)' : 'var(--line)',
                      borderWidth: isSelected ? '1.5px' : '1px',
                      background: isSelected ? 'var(--surface-solid)' : 'var(--surface-2)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[14px] font-bold">{route.name}</span>
                          {route.isWindOptimal && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                              style={{
                                background: 'rgba(30, 110, 67, 0.14)',
                                color: '#1e6e43',
                              }}
                            >
                              <ShieldCheck className="h-3 w-3" /> Óptima
                            </span>
                          )}
                          {route.isFastest && !route.isWindOptimal && (
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                              style={{
                                background: 'var(--accent-soft)',
                                color: 'var(--accent)',
                              }}
                            >
                              Más rápida
                            </span>
                          )}
                        </div>

                        <div
                          className="mt-1 flex flex-wrap items-center gap-1.5 text-xs tabular-nums"
                          style={{ color: 'var(--ink-2)' }}
                        >
                          <span className="font-extrabold" style={{ color: 'var(--ink)' }}>
                            {route.durationMin} min
                          </span>
                          <span>·</span>
                          <span>{route.distanceKm} km</span>
                          <span>·</span>
                          <span style={{ color: riskColor }} className="font-bold">
                            {RISK_LABELS[route.overallRisk]}
                          </span>
                        </div>
                        <div
                          className="mt-1 flex items-center gap-1 text-[11px] font-medium tabular-nums"
                          style={{ color: 'var(--ink-2)' }}
                        >
                          <span>Salida {route.departureLabel}</span>
                          <ArrowRight className="h-3 w-3" />
                          <span>Llegada {route.arrivalLabel}</span>
                          {route.departureInPast && (
                            <span
                              className="ml-1 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
                              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                            >
                              Pasada
                            </span>
                          )}
                        </div>
                      </div>

                      <div
                        className="flex flex-col items-center justify-center rounded-lg px-2.5 py-1.5 border"
                        style={{
                          borderColor: `${riskColor}77`,
                          backgroundColor: `${riskColor}14`,
                        }}
                      >
                        <span
                          className="text-sm font-black leading-none tabular-nums"
                          style={{ color: riskColor }}
                        >
                          {route.safetyScore}
                        </span>
                        <span className="text-[9px]" style={{ color: 'var(--ink-2)' }}>
                          /100
                        </span>
                      </div>
                    </div>

                    <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-[11px]">
                      <div className="rounded-lg px-2 py-1.5" style={{ background: 'var(--bg)' }}>
                        <div className="flex items-center gap-1" style={{ color: 'var(--ink-2)' }}>
                          <Wind className="h-3 w-3" style={{ color: 'var(--accent)' }} /> Lat. máx
                        </div>
                        <div className="font-bold tabular-nums">
                          {route.maxCrosswindGustKmh} km/h
                        </div>
                      </div>
                      <div className="rounded-lg px-2 py-1.5" style={{ background: 'var(--bg)' }}>
                        <div className="flex items-center gap-1" style={{ color: 'var(--ink-2)' }}>
                          <CloudRain className="h-3 w-3 text-sky-600" /> Lluvia
                        </div>
                        <div className="font-bold tabular-nums">{route.maxRainProb}%</div>
                      </div>
                      <div className="rounded-lg px-2 py-1.5" style={{ background: 'var(--bg)' }}>
                        <div className="flex items-center gap-1" style={{ color: 'var(--ink-2)' }}>
                          <Thermometer className="h-3 w-3" style={{ color: 'var(--accent)' }} /> En moto
                        </div>
                        <div className="font-bold tabular-nums">
                          {route.minMotoChillC}°C{' '}
                          <span className="font-normal" style={{ color: 'var(--ink-2)' }}>
                            ({route.minTempC}°)
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Selected Route Details */}
        {selectedRoute && origin && destination && (
          <div className="space-y-3 border-t pt-3" style={{ borderColor: 'var(--line)' }}>
            {selectedRoute.warnings.length > 0 && (
              <div
                className="space-y-1.5 rounded-xl border p-2.5"
                style={{
                  borderColor: 'var(--accent)',
                  background: 'var(--accent-soft)',
                }}
              >
                {selectedRoute.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs font-semibold">
                    <AlertTriangle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0"
                      style={{ color: 'var(--accent)' }}
                    />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Best Departure Time Window Strip ("¿A qué hora conviene salir?") */}
            {departureWindows.length > 0 && (() => {
              const bestSlot = departureWindows.find((w) => w.isBest) ?? departureWindows[0];
              return (
                <div
                  className="rounded-xl border p-2.5 space-y-2"
                  style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="mv-etiqueta flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                      ¿A qué hora conviene salir?
                    </span>
                    {bestSlot && (
                      <span
                        className="text-[10px] font-bold tabular-nums"
                        style={{ color: RISK_COLORS[bestSlot.overallRisk] }}
                      >
                        Mejor: {bestSlot.dayTag} {bestSlot.departureLabel} ({bestSlot.safetyScore})
                      </span>
                    )}
                  </div>

                  <div className="flex gap-1.5 overflow-x-auto pb-1 moto-scroll">
                    {departureWindows.map((slot, idx) => {
                      const col = RISK_COLORS[slot.overallRisk];
                      const showDay =
                        idx === 0 || departureWindows[idx - 1].dayTag !== slot.dayTag;
                      const barHeightPct = Math.max(18, slot.safetyScore);
                      return (
                        <button
                          key={slot.departureMs}
                          type="button"
                          onClick={() => onSelectDepartureWindow(slot.departureMs)}
                          title={`Salir ${slot.dayTag} a las ${slot.departureLabel} · Puntuación ${slot.safetyScore}/100 · Rachas lat. ${slot.maxCrosswindGustKmh} km/h`}
                          className="shrink-0 w-[56px] flex flex-col items-center rounded-lg border px-1.5 py-1.5 transition-all cursor-pointer"
                          style={{
                            borderColor: slot.isSelected ? 'var(--line-strong)' : 'var(--line)',
                            borderWidth: slot.isSelected ? '1.5px' : '1px',
                            background: slot.isSelected
                              ? 'var(--surface-solid)'
                              : 'var(--bg)',
                          }}
                        >
                          <span
                            className="h-3 text-[9px] font-bold uppercase tracking-wide leading-none"
                            style={{ color: showDay ? 'var(--accent)' : 'transparent' }}
                          >
                            {showDay ? slot.dayTag : '.'}
                          </span>
                          <span className="text-[11px] font-extrabold tabular-nums">
                            {slot.departureLabel}
                          </span>

                          {/* Editorial vertical score bar */}
                          <div
                            className="my-1.5 flex h-7 w-2.5 items-end overflow-hidden rounded-sm"
                            style={{ background: 'var(--surface-2)' }}
                          >
                            <div
                              className="w-full rounded-sm transition-all"
                              style={{
                                height: `${barHeightPct}%`,
                                backgroundColor: col,
                              }}
                            />
                          </div>

                          <span
                            className="text-[11px] font-black leading-none tabular-nums"
                            style={{ color: col }}
                          >
                            {slot.safetyScore}
                          </span>

                          <div
                            className="mt-0.5 flex items-center gap-0.5 text-[9px] tabular-nums"
                            style={{ color: 'var(--ink-2)' }}
                          >
                            <span>{slot.maxCrosswindGustKmh}</span>
                            {slot.maxRainProb >= 35 && (
                              <CloudRain className="h-2.5 w-2.5 text-sky-600" />
                            )}
                          </div>

                          {slot.isBest && (
                            <span
                              className="mt-0.5 rounded px-1 text-[8px] font-extrabold uppercase tracking-wider"
                              style={{ background: 'rgba(30,110,67,0.16)', color: '#1e6e43' }}
                            >
                              Mejor
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="mv-etiqueta">Viento por tramo</span>
                <span className="text-[11px] font-semibold tabular-nums" style={{ color: 'var(--ink-2)' }}>
                  Rachas máx. {selectedRoute.maxGustKmh} km/h
                </span>
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-1.5 moto-scroll">
                {selectedRoute.samples.map((s) => {
                  const color = RISK_COLORS[s.riskLevel];
                  return (
                    <button
                      key={s.index}
                      type="button"
                      onClick={() => {
                        onFocusSample(s);
                        setMobileSnap('compact');
                      }}
                      className="shrink-0 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer"
                      style={{
                        borderColor: 'var(--line)',
                        borderTop: `3px solid ${color}`,
                        background: 'var(--surface-solid)',
                      }}
                    >
                      <div
                        className="flex items-center justify-between gap-2 text-[10px] tabular-nums"
                        style={{ color: 'var(--ink-2)' }}
                      >
                        <span>Km {Math.round(s.distanceFromStartKm)}</span>
                        <span>{s.etaLabel}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span
                          className="inline-block text-sm font-bold leading-none"
                          style={{
                            color,
                            transform: `rotate(${s.windToDeg}deg)`,
                          }}
                          title={`Viento desde ${compassLabel(s.windFromDeg)}`}
                        >
                          ↑
                        </span>
                        <span className="text-xs font-bold tabular-nums">
                          {Math.round(s.windGustKmh)} km/h
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10px]" style={{ color: 'var(--ink-2)' }}>
                        {s.relativeWindLabel}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <button
                  type="button"
                  onClick={() => onStartNavigation(false)}
                  className="flex items-center justify-center gap-2 rounded-lg px-4 py-3 text-xs font-extrabold uppercase tracking-wider text-white transition-opacity hover:opacity-90 active:translate-y-px cursor-pointer"
                  style={{ background: 'var(--go)' }}
                >
                  <Navigation className="h-4 w-4 fill-white" />
                  Iniciar GPS
                </button>
                <button
                  type="button"
                  title="Simular recorrido en marcha (demo sin moverte)"
                  onClick={() => onStartNavigation(true)}
                  className="rounded-lg border px-3.5 py-3 text-xs font-extrabold uppercase tracking-wider cursor-pointer"
                  style={{
                    borderColor: 'var(--line-strong)',
                    background: 'var(--surface-solid)',
                    color: 'var(--ink)',
                  }}
                >
                  Demo
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {[
                  {
                    href: buildGoogleMapsUrl(selectedRoute, origin, destination, filledWaypoints),
                    label: 'Maps',
                    icon: <ExternalLink className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />,
                  },
                  {
                    href: buildWazeUrl(destination),
                    label: 'Waze',
                    icon: <ExternalLink className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />,
                  },
                ].map((btn) => (
                  <a
                    key={btn.label}
                    href={btn.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center justify-center gap-1 rounded-lg border py-2 text-[11px] font-bold transition-colors"
                    style={{
                      borderColor: 'var(--line)',
                      background: 'var(--surface-solid)',
                      color: 'var(--ink)',
                    }}
                  >
                    {btn.icon}
                    {btn.label}
                  </a>
                ))}
                <button
                  type="button"
                  onClick={() => downloadGpx(selectedRoute, origin, destination, filledWaypoints)}
                  className="flex flex-col items-center justify-center gap-1 rounded-lg border py-2 text-[11px] font-bold cursor-pointer"
                  style={{
                    borderColor: 'var(--line)',
                    background: 'var(--surface-solid)',
                    color: 'var(--ink)',
                  }}
                >
                  <Download className="h-3.5 w-3.5" style={{ color: 'var(--go)' }} />
                  GPX
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  className="flex flex-col items-center justify-center gap-1 rounded-lg border py-2 text-[11px] font-bold cursor-pointer"
                  style={{
                    borderColor: 'var(--line)',
                    background: 'var(--surface-solid)',
                    color: 'var(--ink)',
                  }}
                >
                  <Share2 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  {copied ? '¡Copiado!' : 'Compartir'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
