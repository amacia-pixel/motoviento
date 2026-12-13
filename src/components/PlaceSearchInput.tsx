import { useEffect, useRef, useState } from 'react';
import { Crosshair, Loader2, MapPin, X } from 'lucide-react';
import type { LatLng, Place } from '../types';
import { searchPlaces } from '../lib/geocoding';

interface PlaceSearchInputProps {
  placeholder: string;
  value: Place | null;
  onSelect: (place: Place | null) => void;
  accentColor: 'emerald' | 'sky';
  bias?: LatLng;
  onRequestMyLocation?: () => void;
  locating?: boolean;
}

export function PlaceSearchInput({
  placeholder,
  value,
  onSelect,
  accentColor,
  bias,
  onRequestMyLocation,
  locating,
}: PlaceSearchInputProps) {
  const [query, setQuery] = useState(value?.label ?? '');
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!open) return;
    if (query.trim().length < 2 || query === value?.label) {
      setResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const list = await searchPlaces(query, bias);
        setResults(list);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 320);

    return () => clearTimeout(timer);
  }, [query, open, bias, value?.label]);

  const dotClass = accentColor === 'emerald' ? 'bg-emerald-400' : 'bg-sky-400';

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-2.5 focus-within:border-sky-500/80 transition-colors">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`} />
        <input
          type="text"
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none"
        />
        {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-400" />}
        {!loading && query && (
          <button
            type="button"
            aria-label="Borrar"
            onClick={() => {
              setQuery('');
              setResults([]);
              onSelect(null);
            }}
            className="rounded-md p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        {onRequestMyLocation && (
          <button
            type="button"
            title="Usar mi ubicación actual"
            onClick={onRequestMyLocation}
            disabled={locating}
            className="rounded-lg bg-slate-800 p-1.5 text-sky-400 hover:bg-slate-700 disabled:opacity-50"
          >
            {locating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Crosshair className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {open && results.length > 0 && (
        <ul className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900/98 shadow-2xl backdrop-blur moto-scroll">
          {results.map((place, idx) => (
            <li key={`${place.lat}-${place.lon}-${idx}`}>
              <button
                type="button"
                onClick={() => {
                  onSelect(place);
                  setQuery(place.label);
                  setOpen(false);
                }}
                className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left hover:bg-slate-800/90 transition-colors"
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-100">{place.label}</div>
                  {place.subtitle && (
                    <div className="truncate text-xs text-slate-400">{place.subtitle}</div>
                  )}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
