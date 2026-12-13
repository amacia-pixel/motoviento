import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudRain,
  Compass,
  Download,
  ExternalLink,
  Loader2,
  Navigation,
  Share2,
  ShieldCheck,
  Thermometer,
  Wind,
} from 'lucide-react';
import type { AnalyzedRoute, LatLng, Place, RoutePreferences, WindSample } from '../types';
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

function toLocalDatetimeValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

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
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;

  const setQuickDeparture = (offsetHours: number | 'tomorrow9') => {
    const d = new Date();
    if (offsetHours === 'tomorrow9') {
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
    } else {
      d.setMinutes(d.getMinutes() + offsetHours * 60);
    }
    onChangePrefs({ ...prefs, departureTime: toLocalDatetimeValue(d) });
  };

  const handleShare = async () => {
    if (!origin || !destination) return;
    const url = buildShareUrl(origin, destination, prefs);
    if (navigator.share) {
      try {
        await navigator.share({
          title: `MotoViento: ${origin.label} → ${destination.label}`,
          text: selectedRoute
            ? `Ruta en moto (${selectedRoute.distanceKm} km) · Puntuación viento ${selectedRoute.safetyScore}/100 · Rachas máx. ${selectedRoute.maxGustKmh} km/h`
            : 'Revisa el viento en esta ruta en moto',
          url,
        });
        return;
      } catch {
        // User cancelled share sheet -> fallback to clipboard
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

  const minDate = toLocalDatetimeValue(new Date());
  const maxDateObj = new Date();
  maxDateObj.setDate(maxDateObj.getDate() + 6);
  const maxDate = toLocalDatetimeValue(maxDateObj);

  return (
    <aside
      className={`fixed bottom-0 left-0 right-0 z-20 flex flex-col border-t border-slate-700/80 bg-slate-950/94 backdrop-blur-xl transition-all duration-300 md:bottom-4 md:left-4 md:right-auto md:top-4 md:w-[410px] md:rounded-2xl md:border ${
        collapsed ? 'max-h-[72px]' : 'max-h-[78vh] md:max-h-none'
      }`}
    >
      {/* Mobile drag/collapse bar + Brand header */}
      <div className="flex shrink-0 items-center justify-between px-4 py-3 border-b border-slate-800/80">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-emerald-500 text-slate-950 shadow-lg shadow-sky-500/20">
            <Wind className="h-5 w-5 stroke-[2.5]" />
          </div>
          <div>
            <h1 className="text-base font-bold leading-none tracking-tight text-white">
              MotoViento
            </h1>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Rutas en moto · Viento lateral y rachas
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="flex items-center gap-1 rounded-lg bg-slate-800/90 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 md:hidden"
        >
          {collapsed ? (
            <>
              Abrir <ChevronUp className="h-4 w-4" />
            </>
          ) : (
            <>
              Mapa <ChevronDown className="h-4 w-4" />
            </>
          )}
        </button>
      </div>

      {/* Scrollable panel body */}
      <div className={`flex-1 overflow-y-auto px-4 py-3 space-y-3.5 moto-scroll ${collapsed ? 'hidden md:block' : ''}`}>
        {/* Origin & Destination inputs */}
        <div className="relative space-y-2">
          <PlaceSearchInput
            placeholder="Origen (o pulsa GPS)"
            value={origin}
            onSelect={onChangeOrigin}
            accentColor="emerald"
            bias={mapCenterBias}
            onRequestMyLocation={onRequestMyLocation}
            locating={locating}
          />
          <PlaceSearchInput
            placeholder="Destino (o toca directamente en el mapa)"
            value={destination}
            onSelect={onChangeDestination}
            accentColor="sky"
            bias={origin ?? mapCenterBias}
          />
          {origin && destination && (
            <button
              type="button"
              title="Intercambiar origen y destino"
              onClick={onSwap}
              className="absolute right-11 top-1/2 -translate-y-1/2 z-10 rounded-full border border-slate-700 bg-slate-900 p-1.5 text-slate-300 shadow-md hover:border-sky-500 hover:text-white"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Route options & Departure time */}
        <div className="space-y-2.5 rounded-xl border border-slate-800/90 bg-slate-900/60 p-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                onChangePrefs({ ...prefs, avoidHighways: !prefs.avoidHighways })
              }
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                prefs.avoidHighways
                  ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600'
              }`}
            >
              {prefs.avoidHighways ? '✓ ' : ''}Evitar autovías
            </button>
            <button
              type="button"
              onClick={() => onChangePrefs({ ...prefs, avoidTolls: !prefs.avoidTolls })}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                prefs.avoidTolls
                  ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600'
              }`}
            >
              {prefs.avoidTolls ? '✓ ' : ''}Sin peajes
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" /> Hora de salida
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setQuickDeparture(0)}
                  className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                >
                  Ahora
                </button>
                <button
                  type="button"
                  onClick={() => setQuickDeparture(2)}
                  className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                >
                  +2h
                </button>
                <button
                  type="button"
                  onClick={() => setQuickDeparture('tomorrow9')}
                  className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                >
                  Mañana 9:00
                </button>
              </div>
            </div>
            <input
              type="datetime-local"
              value={prefs.departureTime}
              min={minDate}
              max={maxDate}
              onChange={(e) =>
                e.target.value && onChangePrefs({ ...prefs, departureTime: e.target.value })
              }
              className="w-full rounded-lg border border-slate-700/80 bg-slate-950/90 px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none [color-scheme:dark]"
            />
          </div>

          <button
            type="button"
            onClick={onCalculate}
            disabled={!origin || !destination || loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-lg shadow-sky-500/20 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 transition-all"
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

        {/* Helpful empty-state hint */}
        {!error && routes.length === 0 && !loading && (
          <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-3 text-xs text-slate-400 leading-relaxed">
            <p className="font-medium text-slate-200 mb-1">Cómo usar MotoViento:</p>
            <p>
              1. Indica tu origen (o pulsa el botón GPS) y busca tu destino o{' '}
              <strong className="text-sky-400">toca directamente en el mapa</strong>.
            </p>
            <p className="mt-1">
              2. Comparamos rutas rápidas y secundarias para avisarte dónde hay{' '}
              <strong className="text-slate-200">viento lateral, rachas, lluvia o frío</strong> a
              la hora exacta en que pasarás.
            </p>
          </div>
        )}

        {/* Error banner */}
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Candidate Routes Comparison */}
        {routes.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Comparativa de rutas ({routes.length})
              </h2>
              <span className="text-[11px] text-slate-500">Ordenadas por seguridad</span>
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
                    className={`w-full rounded-xl border p-3 text-left transition-all ${
                      isSelected
                        ? 'border-sky-400/80 bg-slate-800/90 shadow-lg shadow-sky-950/50'
                        : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold text-slate-100">{route.name}</span>
                          {route.isWindOptimal && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300 border border-emerald-500/30">
                              <ShieldCheck className="h-3 w-3" /> Óptima
                            </span>
                          )}
                          {route.isFastest && !route.isWindOptimal && (
                            <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                              Más rápida
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                          <span className="font-semibold text-slate-200">{route.durationMin} min</span>
                          <span>·</span>
                          <span>{route.distanceKm} km</span>
                          <span>·</span>
                          <span style={{ color: riskColor }} className="font-semibold">
                            {RISK_LABELS[route.overallRisk]}
                          </span>
                        </div>
                      </div>

                      <div
                        className="flex flex-col items-center justify-center rounded-xl px-2.5 py-1.5 border"
                        style={{
                          borderColor: `${riskColor}66`,
                          backgroundColor: `${riskColor}18`,
                        }}
                      >
                        <span className="text-sm font-extrabold leading-none" style={{ color: riskColor }}>
                          {route.safetyScore}
                        </span>
                        <span className="text-[9px] text-slate-400">/100</span>
                      </div>
                    </div>

                    {/* Key moto metrics row */}
                    <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-[11px]">
                      <div className="rounded-lg bg-slate-950/70 px-2 py-1.5">
                        <div className="flex items-center gap-1 text-slate-400">
                          <Wind className="h-3 w-3 text-sky-400" /> Lat. máx
                        </div>
                        <div className="font-bold text-slate-100">
                          {route.maxCrosswindGustKmh} km/h
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-950/70 px-2 py-1.5">
                        <div className="flex items-center gap-1 text-slate-400">
                          <CloudRain className="h-3 w-3 text-blue-400" /> Lluvia
                        </div>
                        <div className="font-bold text-slate-100">{route.maxRainProb}%</div>
                      </div>
                      <div className="rounded-lg bg-slate-950/70 px-2 py-1.5">
                        <div className="flex items-center gap-1 text-slate-400">
                          <Thermometer className="h-3 w-3 text-amber-400" /> En moto
                        </div>
                        <div className="font-bold text-slate-100">
                          {route.minMotoChillC}°C{' '}
                          <span className="font-normal text-slate-400">({route.minTempC}°)</span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Selected Route Details: Warnings, Timeline & Action buttons */}
        {selectedRoute && origin && destination && (
          <div className="space-y-3 border-t border-slate-800 pt-3">
            {/* Warnings */}
            {selectedRoute.warnings.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-950/25 p-2.5">
                {selectedRoute.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Interactive segment timeline */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-semibold uppercase tracking-wider">
                  Viento por tramo (toca para centrar)
                </span>
                <span>Rachas máx. {selectedRoute.maxGustKmh} km/h</span>
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-1.5 moto-scroll">
                {selectedRoute.samples.map((s) => {
                  const color = RISK_COLORS[s.riskLevel];
                  return (
                    <button
                      key={s.index}
                      type="button"
                      onClick={() => onFocusSample(s)}
                      className="shrink-0 rounded-xl border border-slate-800 bg-slate-900/90 px-2.5 py-2 text-left hover:border-sky-500/60 transition-colors"
                      style={{ borderTop: `3px solid ${color}` }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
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
                        <span className="text-xs font-bold text-slate-100">
                          {Math.round(s.windGustKmh)} km/h
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        {s.relativeWindLabel}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Primary Navigation + Export actions */}
            <div className="space-y-2">
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <button
                  type="button"
                  onClick={() => onStartNavigation(false)}
                  className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 transition-colors"
                >
                  <Navigation className="h-4 w-4 fill-slate-950" />
                  Iniciar GPS en MotoViento
                </button>
                <button
                  type="button"
                  title="Simular recorrido en marcha (demo sin moverte)"
                  onClick={() => onStartNavigation(true)}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-3 text-xs font-semibold text-slate-300 hover:border-sky-500 hover:text-white"
                >
                  Demo
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                <a
                  href={buildGoogleMapsUrl(selectedRoute, origin, destination)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-900/90 py-2 text-[11px] font-medium text-slate-200 hover:border-slate-600"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-sky-400" />
                  Maps
                </a>
                <a
                  href={buildWazeUrl(destination)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-900/90 py-2 text-[11px] font-medium text-slate-200 hover:border-slate-600"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-cyan-400" />
                  Waze
                </a>
                <button
                  type="button"
                  onClick={() => downloadGpx(selectedRoute, origin, destination)}
                  className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-900/90 py-2 text-[11px] font-medium text-slate-200 hover:border-slate-600"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-400" />
                  GPX
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-900/90 py-2 text-[11px] font-medium text-slate-200 hover:border-slate-600"
                >
                  <Share2 className="h-3.5 w-3.5 text-amber-400" />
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
