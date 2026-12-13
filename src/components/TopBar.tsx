import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  CloudRain,
  Gauge,
  MapPin,
  Moon,
  Route,
  SlidersHorizontal,
  Sun,
  Wind,
} from 'lucide-react';
import type { WindMarkerDensity, WindSensitivity } from '../types';
import { WIND_DENSITY_OPTIONS, WIND_PROFILES } from '../lib/windPhysics';

interface TopBarProps {
  theme: 'dark' | 'light';
  avoidHighways: boolean;
  avoidTolls: boolean;
  radarEnabled: boolean;
  windProfile: WindSensitivity;
  windDensity: WindMarkerDensity;
  onChangeTheme: (theme: 'dark' | 'light') => void;
  onToggleAvoidHighways: () => void;
  onToggleAvoidTolls: () => void;
  onToggleRadar: () => void;
  onChangeWindProfile: (profile: WindSensitivity) => void;
  onChangeWindDensity: (density: WindMarkerDensity) => void;
}

export function TopBar({
  theme,
  avoidHighways,
  avoidTolls,
  radarEnabled,
  windProfile,
  windDensity,
  onChangeTheme,
  onToggleAvoidHighways,
  onToggleAvoidTolls,
  onToggleRadar,
  onChangeWindProfile,
  onChangeWindDensity,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeProfile = WIND_PROFILES[windProfile];
  const activeDensity =
    WIND_DENSITY_OPTIONS.find((o) => o.id === windDensity) ?? WIND_DENSITY_OPTIONS[1];
  const activeRoadCount = (avoidHighways ? 1 : 0) + (avoidTolls ? 1 : 0);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, []);

  return (
    <header className="fixed left-0 right-0 top-0 z-30 h-12 border-b mv-surface">
      <div className="flex h-full items-center justify-between gap-2 px-3 sm:px-4">
        {/* Editorial Brand Wordmark */}
        <div className="flex items-center gap-2 shrink-0">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
            style={{ background: 'var(--ink)', color: 'var(--bg)' }}
          >
            <Wind className="h-4 w-4 stroke-[2.5]" />
          </div>
          <span className="mv-rotulo text-[14px] sm:text-[15px] leading-none tracking-wide">
            MotoViento
          </span>
        </div>

        {/* Desktop inline risk legend */}
        <div
          className="hidden lg:flex items-center gap-3 text-[11px] font-semibold"
          style={{ color: 'var(--ink-2)' }}
        >
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Favorable
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-yellow-500" /> Moderado
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-orange-500" /> Precaución
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-red-600" /> Peligroso
          </span>
        </div>

        {/* Unified Options Menu Button */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-haspopup="true"
            onClick={() => setMenuOpen((o) => !o)}
            className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer"
            style={{
              borderColor: menuOpen ? 'var(--line-strong)' : 'var(--line)',
              background: menuOpen ? 'var(--surface-2)' : 'var(--surface-solid)',
              color: 'var(--ink)',
            }}
          >
            <SlidersHorizontal
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: 'var(--accent)' }}
            />
            <span className="whitespace-nowrap">
              {activeProfile.label} · {activeDensity.shortLabel}
            </span>
            {radarEnabled && (
              <span
                className="h-2 w-2 rounded-full bg-sky-500 shrink-0"
                title="Radar de lluvia activo"
              />
            )}
            {activeRoadCount > 0 && (
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-extrabold leading-none"
                style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}
                title="Filtros de vía activos"
              >
                +{activeRoadCount}
              </span>
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
              style={{ color: 'var(--ink-2)' }}
            />
          </button>

          {menuOpen && (
            <div
              className="absolute right-0 top-full mt-2 max-h-[calc(100vh-72px)] w-[324px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl border p-3.5 space-y-4 mv-surface moto-scroll"
              style={{ background: 'var(--surface-solid)' }}
            >
              {/* Section 1: Opciones de vía (Sin autovías / Sin peajes) */}
              <div className="space-y-2">
                <div
                  className="flex items-center justify-between border-b pb-1.5"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <span className="mv-etiqueta flex items-center gap-1.5">
                    <Route className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    Preferencias de ruta
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    aria-pressed={avoidHighways}
                    onClick={onToggleAvoidHighways}
                    className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-bold transition-colors cursor-pointer"
                    style={{
                      borderColor: avoidHighways ? 'var(--line-strong)' : 'var(--line)',
                      background: avoidHighways ? 'var(--ink)' : 'transparent',
                      color: avoidHighways ? 'var(--bg)' : 'var(--ink)',
                    }}
                  >
                    <span>Sin autovías</span>
                    {avoidHighways && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                  <button
                    type="button"
                    aria-pressed={avoidTolls}
                    onClick={onToggleAvoidTolls}
                    className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-bold transition-colors cursor-pointer"
                    style={{
                      borderColor: avoidTolls ? 'var(--line-strong)' : 'var(--line)',
                      background: avoidTolls ? 'var(--ink)' : 'transparent',
                      color: avoidTolls ? 'var(--bg)' : 'var(--ink)',
                    }}
                  >
                    <span>Sin peajes</span>
                    {avoidTolls && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                </div>
              </div>

              {/* Section 2: Perfil de rachas de viento */}
              <div className="space-y-2">
                <div
                  className="flex items-center justify-between border-b pb-1.5"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <span className="mv-etiqueta flex items-center gap-1.5">
                    <Gauge className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    Perfil de rachas de viento
                  </span>
                </div>

                <div className="space-y-1.5">
                  {(['prudent', 'balanced', 'experienced'] as WindSensitivity[]).map((id) => {
                    const p = WIND_PROFILES[id];
                    const active = windProfile === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onChangeWindProfile(id)}
                        className="w-full rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer"
                        style={{
                          borderColor: active ? 'var(--line-strong)' : 'var(--line)',
                          background: active ? 'var(--surface-2)' : 'transparent',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-bold">{p.label}</span>
                            <span className="text-[11px]" style={{ color: 'var(--ink-2)' }}>
                              {p.shortDesc}
                            </span>
                          </div>
                          {active && (
                            <Check
                              className="h-4 w-4 shrink-0"
                              style={{ color: 'var(--accent)' }}
                            />
                          )}
                        </div>
                        <div
                          className="mt-1 flex items-center gap-2 text-[10px] tabular-nums"
                          style={{ color: 'var(--ink-2)' }}
                        >
                          <span>
                            <strong className="text-yellow-600 dark:text-yellow-400">Mod</strong> ≥
                            {p.cautionCross}/{p.cautionGust}
                          </span>
                          <span>·</span>
                          <span>
                            <strong className="text-orange-600 dark:text-orange-400">Prec</strong> ≥
                            {p.highCross}/{p.highGust}
                          </span>
                          <span>·</span>
                          <span>
                            <strong className="text-red-600 dark:text-red-400">Pel</strong> ≥
                            {p.dangerCross}/{p.dangerGust} km/h
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section 3: Frecuencia de indicadores en tramo */}
              <div className="space-y-2">
                <div
                  className="flex items-center justify-between border-b pb-1.5"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <span className="mv-etiqueta flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    Frecuencia en tramo
                  </span>
                  <span className="text-[10px]" style={{ color: 'var(--ink-3)' }}>
                    Más → Menos
                  </span>
                </div>

                <div className="space-y-1">
                  {WIND_DENSITY_OPTIONS.map((opt) => {
                    const active = windDensity === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeWindDensity(opt.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-left transition-colors cursor-pointer"
                        style={{
                          borderColor: active ? 'var(--line-strong)' : 'transparent',
                          background: active ? 'var(--surface-2)' : 'transparent',
                        }}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-bold">{opt.label}</span>
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums"
                              style={{
                                background: active ? 'var(--ink)' : 'var(--surface-2)',
                                color: active ? 'var(--bg)' : 'var(--ink-2)',
                              }}
                            >
                              {opt.shortLabel}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-2)' }}>
                            {opt.desc}
                          </p>
                        </div>
                        {active && (
                          <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section 4: Radar de lluvia y Apariencia */}
              <div className="space-y-2.5">
                <div
                  className="flex items-center justify-between border-b pb-1.5"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <span className="mv-etiqueta">Mapa y capas</span>
                </div>

                <button
                  type="button"
                  aria-pressed={radarEnabled}
                  onClick={onToggleRadar}
                  className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs font-bold transition-colors cursor-pointer"
                  style={{
                    borderColor: radarEnabled ? 'var(--line-strong)' : 'var(--line)',
                    background: radarEnabled ? 'var(--ink)' : 'transparent',
                    color: radarEnabled ? 'var(--bg)' : 'var(--ink)',
                  }}
                >
                  <span className="flex items-center gap-2">
                    <CloudRain className="h-4 w-4 text-sky-500" />
                    Radar de lluvia en vivo
                  </span>
                  {radarEnabled ? (
                    <Check className="h-4 w-4 shrink-0" />
                  ) : (
                    <span className="text-[10px] font-semibold" style={{ color: 'var(--ink-2)' }}>
                      RainViewer
                    </span>
                  )}
                </button>

                <div
                  className="grid grid-cols-2 gap-1 rounded-lg border p-0.5"
                  style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}
                >
                  <button
                    type="button"
                    aria-pressed={theme === 'light'}
                    onClick={() => onChangeTheme('light')}
                    className="flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-bold transition-colors cursor-pointer"
                    style={{
                      background: theme === 'light' ? 'var(--ink)' : 'transparent',
                      color: theme === 'light' ? 'var(--bg)' : 'var(--ink-2)',
                    }}
                  >
                    <Sun className="h-3.5 w-3.5" /> Claro
                  </button>
                  <button
                    type="button"
                    aria-pressed={theme === 'dark'}
                    onClick={() => onChangeTheme('dark')}
                    className="flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-bold transition-colors cursor-pointer"
                    style={{
                      background: theme === 'dark' ? 'var(--ink)' : 'transparent',
                      color: theme === 'dark' ? 'var(--bg)' : 'var(--ink-2)',
                    }}
                  >
                    <Moon className="h-3.5 w-3.5" /> Oscuro
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
