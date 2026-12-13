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
  Loader2,
  Minus,
  Navigation,
  Plus,
  Search,
  Share2,
  ShieldCheck,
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
  onCalculate,
  onSelectRoute,
  onFocusSample,
  onStartNavigation,
}: RoutePanelProps) {
  const [mobileSnap, setMobileSnap] = useState<MobileSnap>('compact');
  const [copied, setCopied] = useState(false);

  const touchStartYRef = useRef<number | null>(null);
  const prevRoutesCountRef = useRef<number>(0);

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;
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

  const isMobileCompact = mobileSnap === 'compact';

  return (
    <aside
      className={`fixed bottom-0 left-0 right-0 z-20 flex flex-col border-t transition-all duration-300 rounded-t-2xl mv-surface md:bottom-4 md:left-4 md:right-auto md:top-[60px] md:w-[396px] md:rounded-xl md:border ${
        isMobileCompact ? 'max-h-[42vh] md:max-h-none' : 'h-[calc(100vh-58px)] md:h-auto'
      }`}
    >
      {/* Mobile drag bar + toggle */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="shrink-0 touch-none select-none md:hidden"
      >
        <div className="flex items-center justify-between px-4 pt-2 pb-1">
          <div className="w-16" />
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
            style={{ color: 'var(--ink-2)' }}
          >
            {isMobileCompact ? (
              <>
                Más <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Mapa <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* MOBILE COMPACT ROUTE SUMMARY (leaves >80% of map visible!) */}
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

      {/* Non-clipped Search Group */}
      <div
        className={`shrink-0 px-3.5 pt-2.5 md:pt-3.5 ${
          isMobileCompact && selectedRoute ? 'hidden md:block' : 'block'
        }`}
      >
        <div
          className="relative rounded-xl border"
          style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
        >
          <PlaceSearchInput
            placeholder="Origen (calle, ciudad o GPS)"
            value={origin}
            onSelect={onChangeOrigin}
            accentColor="emerald"
            bias={mapCenterBias}
            onRequestMyLocation={onRequestMyLocation}
            locating={locating}
            onFocusInput={() => setMobileSnap('expanded')}
          />
          <div className="mx-3 border-t" style={{ borderColor: 'var(--line)' }} />
          <PlaceSearchInput
            placeholder="Destino (calle o toca en el mapa)"
            value={destination}
            onSelect={onChangeDestination}
            accentColor="amber"
            bias={origin ?? mapCenterBias}
            onFocusInput={() => setMobileSnap('expanded')}
          />
          {origin && destination && (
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

        {/* Mobile Compact Quick Action Row (before routes exist) */}
        {isMobileCompact && !selectedRoute && (
          <div className="flex items-center gap-2 py-2.5 md:hidden">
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
                Toca en el mapa tu destino o pulsa{' '}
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
        {/* Schedule + Road Options Card */}
        <div
          className="rounded-xl border p-2.5 space-y-2.5"
          style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
        >
          {/* Google Maps–style 3-way Time Mode */}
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

          {/* Road filter toggles */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onChangePrefs({ ...prefs, avoidHighways: !prefs.avoidHighways })
              }
              className="rounded-md border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer"
              style={{
                borderColor: prefs.avoidHighways ? 'var(--line-strong)' : 'var(--line)',
                background: prefs.avoidHighways ? 'var(--ink)' : 'var(--surface-solid)',
                color: prefs.avoidHighways ? 'var(--bg)' : 'var(--ink-2)',
              }}
            >
              {prefs.avoidHighways ? '✓ ' : ''}Sin autovías
            </button>
            <button
              type="button"
              onClick={() => onChangePrefs({ ...prefs, avoidTolls: !prefs.avoidTolls })}
              className="rounded-md border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer"
              style={{
                borderColor: prefs.avoidTolls ? 'var(--line-strong)' : 'var(--line)',
                background: prefs.avoidTolls ? 'var(--ink)' : 'var(--surface-solid)',
                color: prefs.avoidTolls ? 'var(--bg)' : 'var(--ink-2)',
              }}
            >
              {prefs.avoidTolls ? '✓ ' : ''}Sin peajes
            </button>
          </div>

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

        {/* Empty-state editorial guide (desktop) */}
        {!error && routes.length === 0 && !loading && (
          <div
            className="hidden md:block rounded-xl border p-3.5 text-xs leading-relaxed"
            style={{ borderColor: 'var(--line)', background: 'var(--surface-solid)', color: 'var(--ink-2)' }}
          >
            <p className="mv-etiqueta mb-1.5" style={{ color: 'var(--accent)' }}>
              Planificación con viento real
            </p>
            <p>
              Busca cualquier <strong style={{ color: 'var(--ink)' }}>calle o ciudad</strong>, elige
              hora de salida o llegada, o toca directamente en el mapa. Ajusta el perfil de rachas y
              la frecuencia de avisos desde el menú superior.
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
                    href: buildGoogleMapsUrl(selectedRoute, origin, destination),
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
                  onClick={() => downloadGpx(selectedRoute, origin, destination)}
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
