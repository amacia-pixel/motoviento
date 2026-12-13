import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CloudRain,
  Moon,
  Navigation2,
  Sun,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import type { AnalyzedRoute } from '../types';
import type { RiderState } from './MotoMap';
import { bearingDeg, haversineKm, RISK_COLORS } from '../lib/windPhysics';

interface NavigationOverlayProps {
  route: AnalyzedRoute;
  simulate: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onRiderUpdate: (state: RiderState | null) => void;
  onExit: () => void;
}

function speakSpanish(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'es-ES';
    u.rate = 1.02;
    window.speechSynthesis.speak(u);
  } catch {
    // Ignore speech errors on restricted devices
  }
}

export function NavigationOverlay({
  route,
  simulate,
  theme,
  onToggleTheme,
  onRiderUpdate,
  onExit,
}: NavigationOverlayProps) {
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [rider, setRider] = useState<RiderState | null>(null);
  const [progressIdx, setProgressIdx] = useState(0);

  const lastSpokenManeuverRef = useRef<number>(-1);
  const lastSpokenWarningRef = useRef<number>(-1);
  const voiceEnabledRef = useRef(voiceEnabled);
  voiceEnabledRef.current = voiceEnabled;

  useEffect(() => {
    let wakeLock: WakeLockSentinel | null = null;
    const requestLock = async () => {
      try {
        if ('wakeLock' in navigator) {
          wakeLock = await navigator.wakeLock.request('screen');
          setWakeLockActive(true);
        }
      } catch {
        setWakeLockActive(false);
      }
    };
    requestLock();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') requestLock();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeLock) wakeLock.release().catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (simulate) {
      let idx = 0;
      const stepSize = Math.max(1, Math.floor(route.coordinates.length / 120));
      const tick = () => {
        const cur = route.coordinates[idx];
        const next = route.coordinates[Math.min(route.coordinates.length - 1, idx + stepSize)];
        const heading = bearingDeg(
          { lat: cur[1], lon: cur[0] },
          { lat: next[1], lon: next[0] }
        );
        const state: RiderState = {
          lat: cur[1],
          lon: cur[0],
          heading,
          speedKmh: 78,
        };
        setRider(state);
        setProgressIdx(idx);
        onRiderUpdate(state);
        idx = idx + stepSize;
        if (idx >= route.coordinates.length) {
          idx = route.coordinates.length - 1;
        }
      };
      tick();
      const interval = setInterval(tick, 1000);
      return () => {
        clearInterval(interval);
        onRiderUpdate(null);
      };
    }

    if (!('geolocation' in navigator)) {
      setGpsError('Tu navegador no soporta geolocalización GPS.');
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError(null);
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const speedKmh =
          pos.coords.speed != null && pos.coords.speed >= 0
            ? Math.round(pos.coords.speed * 3.6)
            : 0;

        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < route.coordinates.length; i++) {
          const d = haversineKm(
            { lat, lon },
            { lat: route.coordinates[i][1], lon: route.coordinates[i][0] }
          );
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        const nextCoord = route.coordinates[Math.min(route.coordinates.length - 1, bestIdx + 3)];
        const fallbackHeading = bearingDeg(
          { lat, lon },
          { lat: nextCoord[1], lon: nextCoord[0] }
        );

        const state: RiderState = {
          lat,
          lon,
          heading: pos.coords.heading ?? fallbackHeading,
          speedKmh,
        };
        setRider(state);
        setProgressIdx(bestIdx);
        onRiderUpdate(state);
      },
      (err) => {
        setGpsError(
          err.code === 1
            ? 'Permiso de GPS denegado. Actívalo en el navegador o prueba el modo Demo.'
            : 'Buscando señal GPS…'
        );
      },
      { enableHighAccuracy: true, maximumAge: 1500, timeout: 10000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
      onRiderUpdate(null);
    };
  }, [route, simulate, onRiderUpdate]);

  const navInfo = useMemo(() => {
    const ratio = progressIdx / Math.max(1, route.coordinates.length - 1);
    const remainingKm = Math.max(0, route.distanceKm * (1 - ratio));
    const remainingMin = Math.max(0, Math.round(route.durationMin * (1 - ratio)));
    const coveredKm = route.distanceKm * ratio;

    const nextManIdx = route.maneuvers.findIndex((m) => m.shapeIndex > progressIdx);
    const activeManIdx = nextManIdx === -1 ? route.maneuvers.length - 1 : nextManIdx;
    const nextManeuver = route.maneuvers[activeManIdx] ?? null;

    let distToManeuverM = 0;
    if (nextManeuver && rider) {
      distToManeuverM = Math.round(
        haversineKm({ lat: rider.lat, lon: rider.lon }, nextManeuver.location) * 1000
      );
    }

    const currentSample = route.samples.reduce(
      (best, s) =>
        Math.abs(s.distanceFromStartKm - coveredKm) < Math.abs(best.distanceFromStartKm - coveredKm)
          ? s
          : best,
      route.samples[0]
    );

    const upcomingHazard = route.samples.find(
      (s) =>
        s.distanceFromStartKm >= coveredKm - 1 &&
        s.distanceFromStartKm <= coveredKm + 15 &&
        (s.riskLevel === 'high' || s.riskLevel === 'danger')
    );

    return {
      remainingKm,
      remainingMin,
      coveredKm,
      activeManIdx,
      nextManeuver,
      distToManeuverM,
      currentSample,
      upcomingHazard,
    };
  }, [progressIdx, route, rider]);

  useEffect(() => {
    if (!voiceEnabledRef.current) return;
    if (
      navInfo.nextManeuver &&
      navInfo.activeManIdx !== lastSpokenManeuverRef.current &&
      navInfo.distToManeuverM <= 650
    ) {
      lastSpokenManeuverRef.current = navInfo.activeManIdx;
      const distText =
        navInfo.distToManeuverM >= 150
          ? `En ${Math.round(navInfo.distToManeuverM / 50) * 50} metros, `
          : '';
      speakSpanish(`${distText}${navInfo.nextManeuver.instruction}`);
    }
  }, [navInfo.activeManIdx, navInfo.distToManeuverM, navInfo.nextManeuver]);

  useEffect(() => {
    if (!voiceEnabledRef.current || !navInfo.upcomingHazard) return;
    if (navInfo.upcomingHazard.index !== lastSpokenWarningRef.current) {
      lastSpokenWarningRef.current = navInfo.upcomingHazard.index;
      speakSpanish(
        `Atención, viento ${navInfo.upcomingHazard.relativeWindLabel.toLowerCase()} con rachas de ${Math.round(
          navInfo.upcomingHazard.windGustKmh
        )} kilómetros por hora más adelante.`
      );
    }
  }, [navInfo.upcomingHazard]);

  const sample = navInfo.currentSample;
  const riskColor = sample ? RISK_COLORS[sample.riskLevel] : '#1e6e43';
  const distDisplay =
    navInfo.distToManeuverM >= 1000
      ? `${(navInfo.distToManeuverM / 1000).toFixed(1)} km`
      : `${Math.max(10, Math.round(navInfo.distToManeuverM / 10) * 10)} m`;

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between p-3 sm:p-4">
      {/* TOP MANEUVER + HAZARD BANNERS */}
      <div className="pointer-events-auto mx-auto w-full max-w-lg space-y-2">
        <div className="flex items-center gap-3 rounded-xl border px-4 py-3.5 mv-surface">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-white"
            style={{ background: 'var(--go)' }}
          >
            <Navigation2 className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-black tabular-nums">{distDisplay}</span>
              {simulate && (
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  Demo
                </span>
              )}
              {wakeLockActive && (
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                  style={{ background: 'rgba(30,110,67,0.14)', color: 'var(--go)' }}
                >
                  Pantalla activa
                </span>
              )}
            </div>
            <p className="mt-0.5 line-clamp-2 text-sm font-semibold" style={{ color: 'var(--ink-2)' }}>
              {navInfo.nextManeuver?.instruction || 'Sigue la ruta marcada'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setVoiceEnabled((v) => !v)}
            aria-label={voiceEnabled ? 'Silenciar voz' : 'Activar voz'}
            className="rounded-lg border p-3 cursor-pointer"
            style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
          >
            {voiceEnabled ? (
              <Volume2 className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            ) : (
              <VolumeX className="h-5 w-5" style={{ color: 'var(--ink-3)' }} />
            )}
          </button>
        </div>

        {gpsError && (
          <div
            className="rounded-xl border px-4 py-2 text-xs font-bold mv-surface"
            style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
          >
            {gpsError}
          </div>
        )}

        {navInfo.upcomingHazard && (
          <div className="flex items-center gap-2.5 rounded-xl border border-orange-600 bg-orange-600 px-4 py-2.5 text-xs font-bold text-white shadow-xl">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <span>
              Viento {navInfo.upcomingHazard.relativeWindLabel.toLowerCase()}: rachas de{' '}
              <strong>{Math.round(navInfo.upcomingHazard.windGustKmh)} km/h</strong> (lat.{' '}
              {Math.round(navInfo.upcomingHazard.crosswindGustKmh)} km/h)
            </span>
          </div>
        )}
      </div>

      {/* BOTTOM MOTO COCKPIT HUD */}
      <div className="pointer-events-auto mx-auto w-full max-w-lg rounded-xl border p-3.5 mv-surface">
        <div className="flex items-center justify-between gap-2.5">
          <div
            className="flex items-baseline gap-1 rounded-lg border px-3.5 py-2"
            style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
          >
            <span className="text-3xl font-black tabular-nums">{rider?.speedKmh ?? 0}</span>
            <span className="text-xs font-bold" style={{ color: 'var(--ink-2)' }}>
              km/h
            </span>
          </div>

          {sample && (
            <div
              className="flex flex-1 items-center justify-around rounded-lg border px-3 py-2"
              style={{
                borderColor: `${riskColor}66`,
                backgroundColor: `${riskColor}14`,
              }}
            >
              <div className="flex items-center gap-1.5">
                <Wind className="h-4 w-4" style={{ color: riskColor }} />
                <div>
                  <div className="text-xs font-extrabold tabular-nums">
                    {Math.round(sample.windGustKmh)} km/h
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--ink-2)' }}>
                    {sample.relativeWindLabel}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 text-xs font-bold tabular-nums">
                <CloudRain className="h-4 w-4 text-sky-600" />
                {sample.precipitationProb}%
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleTheme}
              title="Cambiar modo claro/oscuro"
              className="rounded-lg border p-3 cursor-pointer"
              style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
            >
              {theme === 'dark' ? (
                <Sun className="h-5 w-5" style={{ color: 'var(--accent)' }} />
              ) : (
                <Moon className="h-5 w-5" style={{ color: 'var(--ink-2)' }} />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                if ('speechSynthesis' in window) window.speechSynthesis.cancel();
                onExit();
              }}
              className="flex items-center gap-1 rounded-lg bg-red-600 px-3.5 py-3 text-xs font-extrabold uppercase tracking-wider text-white hover:bg-red-500 cursor-pointer"
            >
              <X className="h-4 w-4" /> Salir
            </button>
          </div>
        </div>

        <div
          className="mt-2 flex items-center justify-between px-1 text-xs tabular-nums"
          style={{ color: 'var(--ink-2)' }}
        >
          <span>
            Restan <strong style={{ color: 'var(--ink)' }}>{navInfo.remainingKm.toFixed(1)} km</strong>{' '}
            · <strong style={{ color: 'var(--ink)' }}>{navInfo.remainingMin} min</strong>
          </span>
          {sample && (
            <span>
              Sensación moto{' '}
              <strong style={{ color: 'var(--ink)' }}>{Math.round(sample.motoWindChillC)}°C</strong>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
