import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudRain,
  Compass,
  Download,
  ExternalLink,
  Gauge,
  Loader2,
  Minus,
  Navigation,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Thermometer,
  Wind,
} from 'lucide-react';
import type {
  AnalyzedRoute,
  LatLng,
  Place,
  RoutePreferences,
  TimeMode,
  WindSample,
  WindSensitivity,
} from '../types';
import { PlaceSearchInput } from './PlaceSearchInput';
import { compassLabel, RISK_COLORS, RISK_LABELS, WIND_PROFILES } from '../lib/windPhysics';
import {
  buildGoogleMapsUrl,
  buildShareUrl,
  buildWazeUrl,
  downloadGpx,
} from '../lib/exportRoute';

interface RoutePanelProps {
  theme: 'dark' | 'light';
  origin: Place | null;
  destination: Place | null;
  prefs: RoutePreferences;
  routes: AnalyzedRoute[];
  selectedRouteId: string | null;
  loading: boolean;
  error: string | null;
  locating: boolean;
  mapCenterBias?: LatLng;
  onChangeOrigin: (p: Place | null) => void;
  onChangeDestination: (p: Place | null) => void;
  onSwap: () => void;
  onRequestMyLocation: () => void;
  onChangePrefs: (next: RoutePreferences) => void;
  onChangeWindProfile: (profile: WindSensitivity) => void;
  onCalculate: () => void;
  onSelectRoute: (id: string) => void;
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
  theme,
  origin,
  destination,
  prefs,
  routes,
  selectedRouteId,
  loading,
  error,
  locating,
  mapCenterBias,
  onChangeOrigin,
  onChangeDestination,
  onSwap,
  onRequestMyLocation,
  onChangePrefs,
  onChangeWindProfile,
  onCalculate,
  onSelectRoute,
  onFocusSample,
  onStartNavigation,
}: RoutePanelProps) {
  const isDark = theme === 'dark';
  // On mobile, start compact so >70% of the map stays visible!
  const [mobileSnap, setMobileSnap] = useState<MobileSnap>('compact');
  const [showWindPanel, setShowWindPanel] = useState(false);
  const [copied, setCopied] = useState(false);

  const touchStartYRef = useRef<number | null>(null);
  const prevRoutesCountRef = useRef<number>(0);

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;
  const { dateStr, timeStr } = parseTargetParts(prefs.targetTime);
  const dayOffset = relativeDayOffset(dateStr);
  const activeProfile = WIND_PROFILES[prefs.windProfile];

  // Auto-snap to compact map-first view on mobile right after routes finish calculating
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
    if (delta < -35) setMobileSnap('expanded');
    else if (delta > 35) setMobileSnap('compact');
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

  const handleShare = async () => {
    if (!origin || !destination) return;
    const url = buildShareUrl(origin, destination, prefs);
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

  const timeSummaryText =
    prefs.timeMode === 'now'
      ? 'Salir ahora'
      : `${prefs.timeMode === 'arrive_by' ? 'Llegar' : 'Salir'} ${
          dayOffset === 0 ? 'hoy' : dayOffset === 1 ? 'mañana' : dateStr.slice(5)
        } ${timeStr}`;

  // Apple Maps adaptive frosted-glass design tokens
  const glassPanel = isDark
    ? 'bg-slate-900/80 text-slate-50 border-white/12 shadow-[0_20px_56px_rgba(0,0,0,0.55)]'
    : 'bg-white/82 text-slate-900 border-white/75 shadow-[0_18px_48px_rgba(15,23,42,0.16)]';
  const surfaceInner = isDark
    ? 'bg-white/[0.06] border-white/10'
    : 'bg-slate-900/[0.045] border-slate-900/[0.07]';
  const cardIdle = isDark
    ? 'bg-white/[0.05] border-white/10 hover:bg-white/[0.08]'
    : 'bg-white/65 border-slate-200/80 hover:bg-white/90';
  const cardSelected = isDark
    ? 'bg-sky-500/14 border-sky-400/70 shadow-[0_8px_24px_rgba(14,165,233,0.18)]'
    : 'bg-white/95 border-sky-500/80 shadow-[0_10px_28px_rgba(14,165,233,0.16)]';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const divider = isDark ? 'border-white/10' : 'border-slate-900/[0.08]';

  const isMobileCompact = mobileSnap === 'compact';

  return (
    <aside
      className={`fixed bottom-0 left-0 right-0 z-20 flex flex-col border-t backdrop-blur-2xl backdrop-saturate-150 transition-all duration-300 rounded-t-[26px] md:bottom-4 md:left-4 md:right-auto md:top-4 md:w-[404px] md:rounded-[26px] md:border ${glassPanel} ${
        isMobileCompact ? 'max-h-[42vh] md:max-h-none' : 'h-[82vh] md:h-auto'
      }`}
    >
      {/* Mobile drag handle & compact header */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="shrink-0 touch-none select-none md:touch-auto"
      >
        <div className="flex justify-center pt-2 pb-1 md:hidden">
          <button
            type="button"
            aria-label={isMobileCompact ? 'Expandir panel' : 'Minimizar panel'}
            onClick={() => setMobileSnap((s) => (s === 'compact' ? 'expanded' : 'compact'))}
            className={`h-1.5 w-11 rounded-full ${isDark ? 'bg-white/30' : 'bg-slate-900/20'}`}
          />
        </div>

        {/* Desktop Header / Mobile Expanded Header */}
        <div
          className={`items-center justify-between px-4 pb-2.5 pt-1 md:pt-3.5 border-b ${divider} ${
            isMobileCompact && selectedRoute ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 md:h-8 md:w-8 items-center justify-center rounded-[10px] md:rounded-[12px] bg-gradient-to-br from-sky-500 to-emerald-500 text-white shadow-md shadow-sky-500/25">
              <Wind className="h-4 w-4 md:h-4.5 md:w-4.5 stroke-[2.4]" />
            </div>
            <div>
              <h1 className="text-[14px] md:text-[15px] font-bold leading-none tracking-tight">
                MotoViento
              </h1>
              <p className={`mt-0.5 text-[10px] md:text-[11px] ${textMuted}`}>
                Perfil {activeProfile.label} · {timeSummaryText}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileSnap((s) => (s === 'compact' ? 'expanded' : 'compact'))}
            className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors md:hidden ${
              isDark
                ? 'bg-white/10 text-slate-100 hover:bg-white/15'
                : 'bg-slate-900/[0.07] text-slate-700 hover:bg-slate-900/12'
            }`}
          >
            {isMobileCompact ? (
              <>
                Opciones <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Ver mapa <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* MOBILE COMPACT ROUTE SUMMARY (shown on mobile when routes are loaded & sheet is compact -> >68% map visible!) */}
      {isMobileCompact && selectedRoute && (
        <div className="px-3.5 pb-3.5 pt-1 space-y-2.5 md:hidden">
          {/* Quick route switcher pills + Search/Expand button */}
          <div className="flex items-center gap-1.5 overflow-x-auto moto-scroll pb-0.5">
            {routes.map((r, idx) => {
              const active = r.id === selectedRoute.id;
              const col = RISK_COLORS[r.overallRisk];
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectRoute(r.id)}
                  className={`shrink-0 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-all ${
                    active
                      ? isDark
                        ? 'border-sky-400 bg-sky-500/20 text-white'
                        : 'border-sky-500 bg-sky-500/12 text-slate-900'
                      : isDark
                        ? 'border-white/10 bg-white/[0.06] text-slate-300'
                        : 'border-slate-200 bg-white/75 text-slate-600'
                  }`}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: col }} />
                  <span>{idx === 0 ? 'Óptima' : r.avoidedHighways ? 'Secundarias' : `Alt. ${idx}`}</span>
                  <span style={{ color: col }}>{r.safetyScore}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileSnap('expanded')}
              aria-label="Editar búsqueda y opciones"
              className={`ml-auto shrink-0 flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                isDark
                  ? 'border-white/12 bg-white/10 text-slate-200'
                  : 'border-slate-200 bg-white/85 text-slate-700'
              }`}
            >
              <Search className="h-3 w-3" /> Editar
            </button>
          </div>

          {/* Active route headline + GPS CTA */}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <span className="text-lg font-black tabular-nums">{selectedRoute.durationMin} min</span>
                <span className={`text-xs font-medium ${textMuted}`}>· {selectedRoute.distanceKm} km</span>
                <span
                  className="text-xs font-bold"
                  style={{ color: RISK_COLORS[selectedRoute.overallRisk] }}
                >
                  · {RISK_LABELS[selectedRoute.overallRisk]}
                </span>
              </div>
              <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] ${textMuted}`}>
                <span>
                  {selectedRoute.departureLabel}→{selectedRoute.arrivalLabel}
                </span>
                <span>· Lat. {selectedRoute.maxCrosswindGustKmh} km/h</span>
                <span>· Lluvia {selectedRoute.maxRainProb}%</span>
                <span>· Moto {selectedRoute.minMotoChillC}°C</span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onStartNavigation(false)}
                className="flex items-center gap-1.5 rounded-2xl bg-emerald-500 px-3.5 py-2.5 text-xs font-bold text-white shadow-md shadow-emerald-500/25 active:scale-95"
              >
                <Navigation className="h-3.5 w-3.5 fill-white" />
                GPS
              </button>
              <button
                type="button"
                onClick={() => setMobileSnap('expanded')}
                className={`flex items-center gap-0.5 rounded-2xl border px-2.5 py-2.5 text-xs font-semibold ${
                  isDark
                    ? 'border-white/12 bg-white/10 text-slate-200'
                    : 'border-slate-200 bg-white/85 text-slate-700'
                }`}
              >
                Más <ChevronUp className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search Group (Always shown on desktop; on mobile shown when no routes yet OR when expanded) */}
      <div
        className={`shrink-0 px-4 pt-2.5 ${
          isMobileCompact && selectedRoute ? 'hidden md:block' : 'block'
        }`}
      >
        <div className={`relative rounded-2xl border ${surfaceInner}`}>
          <PlaceSearchInput
            placeholder="Origen (calle, ciudad o GPS)"
            value={origin}
            onSelect={onChangeOrigin}
            accentColor="emerald"
            theme={theme}
            bias={mapCenterBias}
            onRequestMyLocation={onRequestMyLocation}
            locating={locating}
            onFocusInput={() => setMobileSnap('expanded')}
          />
          <div className={`mx-3.5 border-t ${divider}`} />
          <PlaceSearchInput
            placeholder="Destino (calle o toca en el mapa)"
            value={destination}
            onSelect={onChangeDestination}
            accentColor="sky"
            theme={theme}
            bias={origin ?? mapCenterBias}
            onFocusInput={() => setMobileSnap('expanded')}
          />
          {origin && destination && (
            <button
              type="button"
              title="Intercambiar origen y destino"
              onClick={onSwap}
              className={`absolute right-11 top-1/2 -translate-y-1/2 z-10 rounded-full border p-1.5 shadow-md transition-transform active:scale-95 ${
                isDark
                  ? 'border-white/15 bg-slate-800/95 text-slate-200 hover:text-white'
                  : 'border-slate-200 bg-white/95 text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Mobile Compact Quick Action Row (when no routes calculated yet) */}
        {isMobileCompact && !selectedRoute && (
          <div className="flex items-center gap-2 py-2.5 md:hidden">
            {origin && destination ? (
              <button
                type="button"
                onClick={handleCalculateClick}
                disabled={loading}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-sky-500/25 disabled:opacity-50"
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
              <div className={`flex-1 text-[11px] ${textMuted}`}>
                Toca en el mapa para marcar tu destino o pulsa{' '}
                <button
                  type="button"
                  onClick={() => setMobileSnap('expanded')}
                  className="font-semibold text-sky-500 underline"
                >
                  Opciones
                </button>
                .
              </div>
            )}
          </div>
        )}
      </div>

      {/* Full Scrollable Body (Always visible on desktop; on mobile visible ONLY when expanded) */}
      <div
        className={`flex-1 overflow-y-auto px-4 py-3 space-y-3 moto-scroll ${
          isMobileCompact ? 'hidden md:block' : 'block'
        }`}
      >
        {/* Google Maps–style Time Selector */}
        <div className={`rounded-2xl border p-2.5 space-y-2.5 ${surfaceInner}`}>
          <div
            className={`grid grid-cols-3 gap-1 rounded-xl p-1 ${
              isDark ? 'bg-black/25' : 'bg-slate-900/[0.06]'
            }`}
          >
            {TIME_MODES.map((m) => {
              const active = prefs.timeMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleTimeModeChange(m.id)}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition-all ${
                    active
                      ? isDark
                        ? 'bg-slate-700 text-white shadow-sm'
                        : 'bg-white text-slate-900 shadow-sm'
                      : isDark
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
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
                ].map((d) => (
                  <button
                    key={d.offset}
                    type="button"
                    onClick={() => setDayOffset(d.offset)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      dayOffset === d.offset
                        ? 'bg-sky-500 text-white shadow-sm'
                        : isDark
                          ? 'bg-white/8 text-slate-300 hover:bg-white/14'
                          : 'bg-white/80 text-slate-700 hover:bg-white'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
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
                  className={`ml-auto w-[118px] rounded-xl border px-2 py-1 text-[11px] font-medium focus:border-sky-500 focus:outline-none ${
                    isDark
                      ? 'border-white/12 bg-slate-950/60 text-slate-100 [color-scheme:dark]'
                      : 'border-slate-200 bg-white/90 text-slate-800'
                  }`}
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className={`flex items-center gap-1.5 text-xs font-medium ${textMuted}`}>
                  <Clock className="h-3.5 w-3.5 text-sky-500" />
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
                    className={`rounded-lg p-1.5 transition-colors ${
                      isDark
                        ? 'bg-white/10 text-slate-200 hover:bg-white/16'
                        : 'bg-white/90 text-slate-700 hover:bg-white shadow-xs'
                    }`}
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
                    className={`rounded-xl border px-2.5 py-1 text-xs font-bold tabular-nums focus:border-sky-500 focus:outline-none ${
                      isDark
                        ? 'border-white/12 bg-slate-950/60 text-white [color-scheme:dark]'
                        : 'border-slate-200 bg-white/95 text-slate-900'
                    }`}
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
                    className={`rounded-lg p-1.5 transition-colors ${
                      isDark
                        ? 'bg-white/10 text-slate-200 hover:bg-white/16'
                        : 'bg-white/90 text-slate-700 hover:bg-white shadow-xs'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Filter chips + Wind sensitivity */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() =>
                onChangePrefs({ ...prefs, avoidHighways: !prefs.avoidHighways })
              }
              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                prefs.avoidHighways
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-500'
                  : isDark
                    ? 'border-white/12 bg-white/[0.06] text-slate-300 hover:bg-white/10'
                    : 'border-slate-200/90 bg-white/80 text-slate-600 hover:bg-white'
              }`}
            >
              {prefs.avoidHighways ? '✓ ' : ''}Sin autovías
            </button>
            <button
              type="button"
              onClick={() => onChangePrefs({ ...prefs, avoidTolls: !prefs.avoidTolls })}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                prefs.avoidTolls
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-500'
                  : isDark
                    ? 'border-white/12 bg-white/[0.06] text-slate-300 hover:bg-white/10'
                    : 'border-slate-200/90 bg-white/80 text-slate-600 hover:bg-white'
              }`}
            >
              {prefs.avoidTolls ? '✓ ' : ''}Sin peajes
            </button>
            <button
              type="button"
              onClick={() => setShowWindPanel((v) => !v)}
              className={`ml-auto flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                showWindPanel
                  ? 'border-sky-500/60 bg-sky-500/15 text-sky-500'
                  : isDark
                    ? 'border-white/12 bg-white/[0.06] text-slate-300 hover:bg-white/10'
                    : 'border-slate-200/90 bg-white/80 text-slate-600 hover:bg-white'
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" />
              {activeProfile.label}
            </button>
          </div>

          {showWindPanel && (
            <div
              className={`rounded-xl border p-2.5 space-y-2 ${
                isDark ? 'border-white/10 bg-black/25' : 'border-slate-200/80 bg-white/75'
              }`}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1 font-semibold">
                  <Gauge className="h-3.5 w-3.5 text-sky-500" /> Sensibilidad al viento
                </span>
                <span className={textMuted}>{activeProfile.shortDesc}</span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['prudent', 'balanced', 'experienced'] as WindSensitivity[]).map((id) => {
                  const prof = WIND_PROFILES[id];
                  const active = prefs.windProfile === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onChangeWindProfile(id)}
                      className={`rounded-lg py-1.5 text-[11px] font-semibold transition-all ${
                        active
                          ? 'bg-sky-500 text-white shadow-sm'
                          : isDark
                            ? 'bg-white/8 text-slate-300 hover:bg-white/14'
                            : 'bg-slate-900/[0.06] text-slate-700 hover:bg-slate-900/10'
                      }`}
                    >
                      {prof.label}
                    </button>
                  );
                })}
              </div>
              <div className={`grid grid-cols-3 gap-1 text-center text-[10px] ${textMuted}`}>
                <div>
                  <span className="font-bold text-yellow-500">Moderado</span>
                  <div>
                    ≥{activeProfile.cautionCross} lat · {activeProfile.cautionGust} racha
                  </div>
                </div>
                <div>
                  <span className="font-bold text-orange-500">Precaución</span>
                  <div>
                    ≥{activeProfile.highCross} lat · {activeProfile.highGust} racha
                  </div>
                </div>
                <div>
                  <span className="font-bold text-red-500">Peligroso</span>
                  <div>
                    ≥{activeProfile.dangerCross} lat · {activeProfile.dangerGust} racha
                  </div>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleCalculateClick}
            disabled={!origin || !destination || loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-sky-500/25 hover:bg-sky-400 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 transition-all"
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

        {/* Empty-state hint (desktop only) */}
        {!error && routes.length === 0 && !loading && (
          <div className={`hidden md:block rounded-2xl border p-3.5 text-xs leading-relaxed ${surfaceInner} ${textMuted}`}>
            <p className={`font-semibold mb-1 ${isDark ? 'text-slate-100' : 'text-slate-800'}`}>
              Planifica tu ruta sin sustos de viento
            </p>
            <p>
              Busca cualquier <strong>calle o ciudad</strong>, elige si quieres salir ahora o{' '}
              <strong>llegar a una hora concreta</strong>, o toca directamente en el mapa.
            </p>
          </div>
        )}

        {/* Error banner */}
        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-500/12 p-3 text-xs font-medium text-red-500">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Candidate Routes Comparison */}
        {routes.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <h2 className={`text-[11px] font-bold uppercase tracking-wider ${textMuted}`}>
                Rutas ({routes.length})
              </h2>
              <span className={`text-[11px] ${textMuted}`}>Ordenadas por viento</span>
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
                    className={`w-full rounded-2xl border p-3 text-left transition-all ${
                      isSelected ? cardSelected : cardIdle
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[14px] font-bold">{route.name}</span>
                          {route.isWindOptimal && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-500">
                              <ShieldCheck className="h-3 w-3" /> Óptima
                            </span>
                          )}
                          {route.isFastest && !route.isWindOptimal && (
                            <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-500">
                              Más rápida
                            </span>
                          )}
                        </div>

                        <div className={`mt-1 flex flex-wrap items-center gap-1.5 text-xs ${textMuted}`}>
                          <span className={`font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
                            {route.durationMin} min
                          </span>
                          <span>·</span>
                          <span>{route.distanceKm} km</span>
                          <span>·</span>
                          <span style={{ color: riskColor }} className="font-bold">
                            {RISK_LABELS[route.overallRisk]}
                          </span>
                        </div>
                        <div className={`mt-1 flex items-center gap-1 text-[11px] font-medium ${textMuted}`}>
                          <span>Salida {route.departureLabel}</span>
                          <ArrowRight className="h-3 w-3" />
                          <span>Llegada {route.arrivalLabel}</span>
                          {route.departureInPast && (
                            <span className="ml-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-500">
                              Hora pasada
                            </span>
                          )}
                        </div>
                      </div>

                      <div
                        className="flex flex-col items-center justify-center rounded-2xl px-2.5 py-1.5 border"
                        style={{
                          borderColor: `${riskColor}55`,
                          backgroundColor: `${riskColor}15`,
                        }}
                      >
                        <span
                          className="text-sm font-black leading-none tabular-nums"
                          style={{ color: riskColor }}
                        >
                          {route.safetyScore}
                        </span>
                        <span className={`text-[9px] ${textMuted}`}>/100</span>
                      </div>
                    </div>

                    <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-[11px]">
                      <div
                        className={`rounded-xl px-2 py-1.5 ${
                          isDark ? 'bg-black/25' : 'bg-slate-900/[0.04]'
                        }`}
                      >
                        <div className={`flex items-center gap-1 ${textMuted}`}>
                          <Wind className="h-3 w-3 text-sky-500" /> Lat. máx
                        </div>
                        <div className="font-bold tabular-nums">
                          {route.maxCrosswindGustKmh} km/h
                        </div>
                      </div>
                      <div
                        className={`rounded-xl px-2 py-1.5 ${
                          isDark ? 'bg-black/25' : 'bg-slate-900/[0.04]'
                        }`}
                      >
                        <div className={`flex items-center gap-1 ${textMuted}`}>
                          <CloudRain className="h-3 w-3 text-blue-500" /> Lluvia
                        </div>
                        <div className="font-bold tabular-nums">{route.maxRainProb}%</div>
                      </div>
                      <div
                        className={`rounded-xl px-2 py-1.5 ${
                          isDark ? 'bg-black/25' : 'bg-slate-900/[0.04]'
                        }`}
                      >
                        <div className={`flex items-center gap-1 ${textMuted}`}>
                          <Thermometer className="h-3 w-3 text-amber-500" /> En moto
                        </div>
                        <div className="font-bold tabular-nums">
                          {route.minMotoChillC}°C{' '}
                          <span className={`font-normal ${textMuted}`}>({route.minTempC}°)</span>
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
          <div className={`space-y-3 border-t pt-3 ${divider}`}>
            {selectedRoute.warnings.length > 0 && (
              <div
                className={`space-y-1.5 rounded-2xl border p-2.5 ${
                  isDark
                    ? 'border-amber-500/35 bg-amber-500/12 text-amber-200'
                    : 'border-amber-400/50 bg-amber-500/10 text-amber-900'
                }`}
              >
                {selectedRoute.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs font-medium">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            <div>
              <div className={`mb-1.5 flex items-center justify-between text-[11px] ${textMuted}`}>
                <span className="font-semibold uppercase tracking-wider">Viento por tramo</span>
                <span>Rachas máx. {selectedRoute.maxGustKmh} km/h</span>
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
                      className={`shrink-0 rounded-2xl border px-2.5 py-2 text-left transition-all ${
                        isDark
                          ? 'border-white/10 bg-white/[0.06] hover:border-sky-400/60'
                          : 'border-slate-200/90 bg-white/80 hover:border-sky-500/60'
                      }`}
                      style={{ borderTop: `3px solid ${color}` }}
                    >
                      <div className={`flex items-center justify-between gap-2 text-[10px] ${textMuted}`}>
                        <span>Km {Math.round(s.distanceFromStartKm)}</span>
                        <span className="tabular-nums">{s.etaLabel}</span>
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
                      <div className={`mt-0.5 text-[10px] ${textMuted}`}>{s.relativeWindLabel}</div>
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
                  className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-500/25 hover:bg-emerald-400 active:scale-[0.99] transition-all"
                >
                  <Navigation className="h-4 w-4 fill-white" />
                  Iniciar GPS
                </button>
                <button
                  type="button"
                  title="Simular recorrido en marcha (demo sin moverte)"
                  onClick={() => onStartNavigation(true)}
                  className={`rounded-2xl border px-3.5 py-3 text-xs font-bold transition-colors ${
                    isDark
                      ? 'border-white/15 bg-white/8 text-slate-200 hover:bg-white/14'
                      : 'border-slate-200/90 bg-white/85 text-slate-700 hover:bg-white'
                  }`}
                >
                  Demo
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {[
                  {
                    href: buildGoogleMapsUrl(selectedRoute, origin, destination),
                    label: 'Maps',
                    icon: <ExternalLink className="h-3.5 w-3.5 text-sky-500" />,
                  },
                  {
                    href: buildWazeUrl(destination),
                    label: 'Waze',
                    icon: <ExternalLink className="h-3.5 w-3.5 text-cyan-500" />,
                  },
                ].map((btn) => (
                  <a
                    key={btn.label}
                    href={btn.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex flex-col items-center justify-center gap-1 rounded-2xl border py-2 text-[11px] font-semibold transition-colors ${
                      isDark
                        ? 'border-white/10 bg-white/[0.06] text-slate-200 hover:bg-white/12'
                        : 'border-slate-200/80 bg-white/80 text-slate-700 hover:bg-white'
                    }`}
                  >
                    {btn.icon}
                    {btn.label}
                  </a>
                ))}
                <button
                  type="button"
                  onClick={() => downloadGpx(selectedRoute, origin, destination)}
                  className={`flex flex-col items-center justify-center gap-1 rounded-2xl border py-2 text-[11px] font-semibold transition-colors ${
                    isDark
                      ? 'border-white/10 bg-white/[0.06] text-slate-200 hover:bg-white/12'
                      : 'border-slate-200/80 bg-white/80 text-slate-700 hover:bg-white'
                  }`}
                >
                  <Download className="h-3.5 w-3.5 text-emerald-500" />
                  GPX
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  className={`flex flex-col items-center justify-center gap-1 rounded-2xl border py-2 text-[11px] font-semibold transition-colors ${
                    isDark
                      ? 'border-white/10 bg-white/[0.06] text-slate-200 hover:bg-white/12'
                      : 'border-slate-200/80 bg-white/80 text-slate-700 hover:bg-white'
                  }`}
                >
                  <Share2 className="h-3.5 w-3.5 text-amber-500" />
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
