import { useEffect, useRef, useState } from 'react';
import { Building2, Crosshair, Home, Loader2, MapPin, Navigation, X } from 'lucide-react';
import type { LatLng, Place } from '../types';
import { searchPlaces } from '../lib/geocoding';

interface PlaceSearchInputProps {
  placeholder: string;
  value: Place | null;
  onSelect: (place: Place | null) => void;
  accentColor: 'emerald' | 'amber';
  bias?: LatLng;
  onRequestMyLocation?: () => void;
  locating?: boolean;
  onFocusInput?: () => void;
}

function KindBadge({ kind }: { kind?: Place['kind'] }) {
  const style = { color: 'var(--ink-2)' };
  if (kind === 'address') return <Home className="h-4 w-4 shrink-0" style={style} />;
  if (kind === 'street') return <Navigation className="h-4 w-4 shrink-0" style={style} />;
  if (kind === 'city') return <Building2 className="h-4 w-4 shrink-0" style={style} />;
  return <MapPin className="h-4 w-4 shrink-0" style={style} />;
}

function kindLabel(kind?: Place['kind']): string | null {
  if (kind === 'address') return 'Portal';
  if (kind === 'street') return 'Calle';
  if (kind === 'city') return 'Localidad';
  return null;
}

export function PlaceSearchInput({
  placeholder,
  value,
  onSelect,
  accentColor,
  bias,
  onRequestMyLocation,
  locating,
  onFocusInput,
}: PlaceSearchInputProps) {
  const [query, setQuery] = useState(value?.label ?? '');
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setQuery(value?.label ?? '');
  }, [value?.label, value?.lat, value?.lon]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const runSearch = async (text: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const list = await searchPlaces(text, bias, controller.signal);
      if (!controller.signal.aborted) {
        setResults(list);
        setActiveIndex(list.length > 0 ? 0 : -1);
        setSearchedOnce(true);
      }
      return list;
    } catch {
      if (!controller.signal.aborted) {
        setResults([]);
        setSearchedOnce(true);
      }
      return [];
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2 || trimmed === value?.label) {
      setResults([]);
      setSearchedOnce(false);
      return;
    }

    const timer = setTimeout(() => {
      runSearch(trimmed);
    }, 240);

    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open, bias?.lat, bias?.lon, value?.label]);

  const commitPlace = (place: Place) => {
    onSelect(place);
    setQuery(place.label);
    setResults([]);
    setOpen(false);
    setSearchedOnce(false);
  };

  const handleKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : -1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length > 0 ? (prev - 1 + results.length) % results.length : -1
      );
    } else if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (results.length > 0) {
        commitPlace(results[activeIndex >= 0 ? activeIndex : 0]);
      } else if (query.trim().length >= 2) {
        const list = await runSearch(query.trim());
        if (list.length > 0) {
          commitPlace(list[0]);
        } else {
          setOpen(true);
        }
      }
    }
  };

  const dotColor = accentColor === 'emerald' ? '#1e6e43' : 'var(--accent)';

  const showDropdown =
    open &&
    (results.length > 0 ||
      (searchedOnce && !loading && query.trim().length >= 2 && query !== value?.label));

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ background: dotColor }}
        />
        <input
          type="text"
          value={query}
          placeholder={placeholder}
          autoComplete="off"
          onFocus={() => {
            setOpen(true);
            onFocusInput?.();
          }}
          onKeyDown={handleKeyDown}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          className="w-full bg-transparent text-[14px] font-medium focus:outline-none placeholder:text-[var(--ink-3)]"
          style={{ color: 'var(--ink)' }}
        />
        {loading && (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: 'var(--ink-2)' }} />
        )}
        {!loading && query && (
          <button
            type="button"
            aria-label="Borrar"
            onClick={() => {
              setQuery('');
              setResults([]);
              setSearchedOnce(false);
              onSelect(null);
            }}
            className="rounded-md p-1 transition-colors hover:bg-[var(--surface-hover)] cursor-pointer"
            style={{ color: 'var(--ink-2)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        {onRequestMyLocation && (
          <button
            type="button"
            title="Usar mi ubicación actual"
            onClick={onRequestMyLocation}
            disabled={locating}
            className="rounded-md border p-1.5 transition-colors disabled:opacity-50 cursor-pointer"
            style={{
              borderColor: 'var(--line)',
              background: 'var(--surface-solid)',
              color: 'var(--accent)',
            }}
          >
            {locating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Crosshair className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>

      {showDropdown && (
        <div
          className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-64 overflow-y-auto rounded-xl border p-1.5 shadow-2xl moto-scroll"
          style={{
            borderColor: 'var(--line-strong)',
            background: 'var(--surface-solid)',
            color: 'var(--ink)',
          }}
        >
          {results.length > 0 ? (
            <ul className="space-y-0.5">
              {results.map((place, idx) => {
                const isActive = idx === activeIndex;
                const badge = kindLabel(place.kind);
                return (
                  <li key={`${place.lat}-${place.lon}-${idx}`}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => commitPlace(place)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer"
                      style={{
                        background: isActive ? 'var(--surface-2)' : 'transparent',
                      }}
                    >
                      <div
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border"
                        style={{
                          borderColor: 'var(--line)',
                          background: 'var(--bg)',
                        }}
                      >
                        <KindBadge kind={place.kind} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-bold">{place.label}</span>
                          {badge && (
                            <span
                              className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider"
                              style={{
                                background: 'var(--accent-soft)',
                                color: 'var(--accent)',
                              }}
                            >
                              {badge}
                            </span>
                          )}
                        </div>
                        {place.subtitle && (
                          <div className="truncate text-[11px]" style={{ color: 'var(--ink-2)' }}>
                            {place.subtitle}
                          </div>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="px-3 py-3 text-center text-xs" style={{ color: 'var(--ink-2)' }}>
              No se encontraron calles con ese nombre. Prueba añadir la ciudad (ej.{' '}
              <strong style={{ color: 'var(--ink)' }}>Calle Mayor 10, Madrid</strong> o{' '}
              <strong style={{ color: 'var(--ink)' }}>Pg. de Gràcia 40, Barcelona</strong>).
            </div>
          )}
        </div>
      )}
    </div>
  );
}
