import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { AnalyzedRoute, LatLng, Place, WindSample } from '../types';
import { compassLabel, describeWeatherCode, RISK_COLORS, RISK_LABELS } from '../lib/windPhysics';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

export interface RiderState {
  lat: number;
  lon: number;
  heading: number | null;
  speedKmh: number;
}

interface MotoMapProps {
  theme: 'dark' | 'light';
  origin: Place | null;
  destination: Place | null;
  routes: AnalyzedRoute[];
  selectedRouteId: string | null;
  focusSample: WindSample | null;
  onSelectRoute: (routeId: string) => void;
  onMapClick: (coord: LatLng) => void;
  navigating: boolean;
  riderState: RiderState | null;
}

function getMapStyleUrl(theme: 'dark' | 'light'): string {
  return theme === 'dark'
    ? 'https://tiles.openfreemap.org/styles/dark'
    : 'https://tiles.openfreemap.org/styles/liberty';
}

function buildWindMarkerElement(sample: WindSample): HTMLDivElement {
  const color = RISK_COLORS[sample.riskLevel];
  const wrapper = document.createElement('div');
  wrapper.className = 'flex flex-col items-center cursor-pointer select-none group';
  wrapper.style.transform = 'translate(-50%, -50%)';

  const circle = document.createElement('div');
  circle.style.cssText = `
    width: 30px;
    height: 30px;
    border-radius: 9999px;
    background: rgba(15, 23, 42, 0.92);
    border: 2px solid ${color};
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.45);
    transition: transform 0.15s ease;
  `;

  // Arrow points in the direction the wind is BLOWING TOWARD (windToDeg)
  circle.innerHTML = `
    <svg width="16" height="16" viewBox="0 0 24 24" style="transform: rotate(${sample.windToDeg}deg);">
      <path d="M12 3l6 15-6-3.5L6 18 12 3z" fill="${color}" />
    </svg>
  `;

  const label = document.createElement('div');
  label.style.cssText = `
    margin-top: 2px;
    padding: 1px 5px;
    border-radius: 9999px;
    background: rgba(15, 23, 42, 0.92);
    border: 1px solid ${color}88;
    color: #f8fafc;
    font-size: 10px;
    font-weight: 700;
    line-height: 1.25;
    white-space: nowrap;
  `;
  label.textContent = `${Math.round(sample.windGustKmh)} km/h`;

  wrapper.appendChild(circle);
  wrapper.appendChild(label);
  return wrapper;
}

function buildWindPopupHtml(sample: WindSample): string {
  const color = RISK_COLORS[sample.riskLevel];
  const riskText = RISK_LABELS[sample.riskLevel];
  const weatherText = describeWeatherCode(sample.weatherCode);

  return `
    <div style="min-width: 200px; font-size: 12px; line-height: 1.45;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:8px;">
        <span style="font-weight:700; color:#f8fafc;">Km ${Math.round(sample.distanceFromStartKm)} · ${sample.etaLabel}</span>
        <span style="padding:1px 7px; border-radius:999px; font-size:10px; font-weight:700; background:${color}22; color:${color}; border:1px solid ${color}66;">
          ${riskText}
        </span>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:6px;">
        <div style="background:rgba(30,41,59,0.85); padding:5px 7px; border-radius:8px;">
          <div style="color:#94a3b8; font-size:10px;">Viento / Rachas</div>
          <div style="font-weight:700; color:#f8fafc;">${Math.round(sample.windSpeedKmh)} / ${Math.round(sample.windGustKmh)} km/h</div>
          <div style="color:#94a3b8; font-size:10px;">Desde ${compassLabel(sample.windFromDeg)}</div>
        </div>
        <div style="background:rgba(30,41,59,0.85); padding:5px 7px; border-radius:8px;">
          <div style="color:#94a3b8; font-size:10px;">${sample.relativeWindLabel}</div>
          <div style="font-weight:700; color:${color};">${Math.round(sample.crosswindGustKmh)} km/h lat.</div>
          <div style="color:#94a3b8; font-size:10px;">Sostenido ${Math.round(sample.crosswindKmh)} km/h</div>
        </div>
      </div>
      <div style="display:flex; justify-content:space-between; color:#cbd5e1; font-size:11px; border-top:1px solid rgba(148,163,184,0.2); padding-top:5px;">
        <span>${weatherText} · Lluvia ${sample.precipitationProb}%</span>
        <span>${Math.round(sample.temperatureC)}°C (moto ${Math.round(sample.motoWindChillC)}°C)</span>
      </div>
    </div>
  `;
}

function buildPinElement(letter: 'A' | 'B', bg: string): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cssText = `
    width: 30px;
    height: 30px;
    border-radius: 9999px;
    background: ${bg};
    color: #ffffff;
    font-weight: 800;
    font-size: 13px;
    border: 2.5px solid #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 4px 14px rgba(0,0,0,0.45);
  `;
  el.textContent = letter;
  return el;
}

export function MotoMap({
  theme,
  origin,
  destination,
  routes,
  selectedRouteId,
  focusSample,
  onSelectRoute,
  onMapClick,
  navigating,
  riderState,
}: MotoMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef(false);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const pinMarkersRef = useRef<maplibregl.Marker[]>([]);
  const riderMarkerRef = useRef<maplibregl.Marker | null>(null);
  const onMapClickRef = useRef(onMapClick);
  const onSelectRouteRef = useRef(onSelectRoute);
  const navigatingRef = useRef(navigating);
  const prevNavigatingRef = useRef(navigating);
  const lastFittedRouteKeyRef = useRef<string>('');
  const themeInitializedRef = useRef(false);

  onMapClickRef.current = onMapClick;
  onSelectRouteRef.current = onSelectRoute;
  navigatingRef.current = navigating;

  // Initialize MapLibre instance
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getMapStyleUrl(theme),
      center: [-3.7038, 40.4168], // Spain center (Madrid)
      zoom: 6.2,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');

    map.on('load', () => {
      styleReadyRef.current = true;
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      if (navigatingRef.current) return;
      // Ignore click if user clicked an alternative route layer
      const features = map.queryRenderedFeatures(e.point, {
        layers: map.getLayer('alt-routes-hit') ? ['alt-routes-hit'] : [],
      });
      if (features.length > 0 && features[0].properties?.routeId) {
        onSelectRouteRef.current(String(features[0].properties.routeId));
        return;
      }
      onMapClickRef.current({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch basemap theme cleanly (skip initial mount since map already loaded initial theme)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!themeInitializedRef.current) {
      themeInitializedRef.current = true;
      return;
    }
    styleReadyRef.current = false;
    map.setStyle(getMapStyleUrl(theme));
    const onStyleLoad = () => {
      styleReadyRef.current = true;
      renderRoutesRef.current(true);
    };
    map.once('style.load', onStyleLoad);
    return () => {
      map.off('style.load', onStyleLoad);
    };
  }, [theme]);

  // Draw route polylines & wind arrow markers
  const renderRoutesOnMap = (force = false) => {
    const map = mapRef.current;
    if (!map || (!force && !map.isStyleLoaded())) return;

    // Clear existing wind markers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const layerIds = [
      'selected-route-segments',
      'selected-route-casing',
      'alt-routes-line',
      'alt-routes-hit',
    ];
    for (const id of layerIds) {
      if (map.getLayer(id)) map.removeLayer(id);
    }
    for (const src of ['selected-route-src', 'selected-casing-src', 'alt-routes-src']) {
      if (map.getSource(src)) map.removeSource(src);
    }

    if (routes.length === 0) return;

    const selected = routes.find((r) => r.id === selectedRouteId) ?? routes[0];
    const alternatives = routes.filter((r) => r.id !== selected.id);

    // 1. Unselected alternative routes (dashed, clickable)
    if (alternatives.length > 0) {
      map.addSource('alt-routes-src', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: alternatives.map((r) => ({
            type: 'Feature',
            properties: { routeId: r.id },
            geometry: {
              type: 'LineString',
              coordinates: r.coordinates,
            },
          })),
        },
      });

      map.addLayer({
        id: 'alt-routes-hit',
        type: 'line',
        source: 'alt-routes-src',
        paint: {
          'line-color': '#000000',
          'line-opacity': 0,
          'line-width': 18,
        },
      });

      map.addLayer({
        id: 'alt-routes-line',
        type: 'line',
        source: 'alt-routes-src',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': theme === 'dark' ? '#64748b' : '#475569',
          'line-width': 4.5,
          'line-opacity': 0.65,
          'line-dasharray': [2, 2],
        },
      });
    }

    // 2. Selected route high-contrast casing
    map.addSource('selected-casing-src', {
      type: 'geojson',
      data: {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: selected.coordinates,
        },
      },
    });
    map.addLayer({
      id: 'selected-route-casing',
      type: 'line',
      source: 'selected-casing-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': theme === 'dark' ? '#020617' : '#ffffff',
        'line-width': 10,
        'line-opacity': 0.9,
      },
    });

    // 3. Selected route colored wind-risk segments
    map.addSource('selected-route-src', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: selected.segments.map((seg) => ({
          type: 'Feature',
          properties: {
            color: RISK_COLORS[seg.riskLevel],
            risk: seg.riskLevel,
          },
          geometry: {
            type: 'LineString',
            coordinates: seg.coordinates,
          },
        })),
      },
    });
    map.addLayer({
      id: 'selected-route-segments',
      type: 'line',
      source: 'selected-route-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': 6,
        'line-opacity': 0.98,
      },
    });

    // 4. Clean wind arrows along the route (skip endpoints if crowded, show up to ~9 crisp arrows)
    const samples = selected.samples;
    const stride = samples.length > 9 ? 2 : 1;
    samples.forEach((sample, idx) => {
      const isEndpoint = idx === 0 || idx === samples.length - 1;
      const isHighRisk = sample.riskLevel === 'high' || sample.riskLevel === 'danger';
      if (!isEndpoint && idx % stride !== 0 && !isHighRisk) return;
      if (isEndpoint && samples.length > 3) return; // Origin/Dest pins sit at endpoints

      const el = buildWindMarkerElement(sample);
      const popup = new maplibregl.Popup({ offset: 18, maxWidth: '250px' }).setHTML(
        buildWindPopupHtml(sample)
      );
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([sample.lon, sample.lat])
        .setPopup(popup)
        .addTo(map);
      markersRef.current.push(marker);
    });

    // Fit map bounds once per new route calculation (not when navigating)
    const routeSetKey = routes.map((r) => `${r.id}:${r.distanceKm}`).join('|');
    if (!navigating && routeSetKey !== lastFittedRouteKeyRef.current) {
      lastFittedRouteKeyRef.current = routeSetKey;
      const bounds = new maplibregl.LngLatBounds();
      routes.forEach((r) => {
        for (let i = 0; i < r.coordinates.length; i += Math.max(1, Math.floor(r.coordinates.length / 80))) {
          bounds.extend(r.coordinates[i]);
        }
        bounds.extend(r.coordinates[r.coordinates.length - 1]);
      });
      const isDesktop = window.innerWidth >= 768;
      map.fitBounds(bounds, {
        padding: isDesktop
          ? { top: 70, bottom: 70, left: 450, right: 70 }
          : { top: 70, bottom: 320, left: 45, right: 45 },
        maxZoom: 13,
        duration: 650,
        pitch: 0,
        bearing: 0,
      });
    }
  };

  const renderRoutesRef = useRef(renderRoutesOnMap);
  renderRoutesRef.current = renderRoutesOnMap;

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // When exiting navigation mode, force re-fitting the route bounds
    if (prevNavigatingRef.current && !navigating) {
      lastFittedRouteKeyRef.current = '';
    }
    prevNavigatingRef.current = navigating;

    if (map.isStyleLoaded()) {
      renderRoutesOnMap();
    } else {
      map.once('load', () => renderRoutesRef.current(true));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routes, selectedRouteId, navigating]);

  // Origin & Destination markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    pinMarkersRef.current.forEach((m) => m.remove());
    pinMarkersRef.current = [];

    if (origin) {
      const m = new maplibregl.Marker({ element: buildPinElement('A', '#10b981') })
        .setLngLat([origin.lon, origin.lat])
        .addTo(map);
      pinMarkersRef.current.push(m);
    }
    if (destination) {
      const m = new maplibregl.Marker({ element: buildPinElement('B', '#0ea5e9') })
        .setLngLat([destination.lon, destination.lat])
        .addTo(map);
      pinMarkersRef.current.push(m);
    }
    if (origin && !destination && routes.length === 0) {
      map.flyTo({ center: [origin.lon, origin.lat], zoom: 11, duration: 600 });
    }
  }, [origin, destination, routes.length]);

  // Focus map when user taps a sample in the timeline
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusSample || navigating) return;
    map.flyTo({
      center: [focusSample.lon, focusSample.lat],
      zoom: Math.max(map.getZoom(), 11),
      duration: 500,
    });
  }, [focusSample, navigating]);

  // Live rider GPS puck & camera follow in navigation mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!navigating || !riderState) {
      if (riderMarkerRef.current) {
        riderMarkerRef.current.remove();
        riderMarkerRef.current = null;
      }
      if (!navigating && routes.length === 0) {
        map.easeTo({ pitch: 0, bearing: 0, duration: 400 });
      }
      return;
    }

    if (!riderMarkerRef.current) {
      const el = document.createElement('div');
      el.innerHTML = `
        <div style="width:42px;height:42px;border-radius:9999px;background:rgba(14,165,233,0.22);display:flex;align-items:center;justify-content:center;">
          <div style="width:24px;height:24px;border-radius:9999px;background:#0ea5e9;border:3px solid #ffffff;display:flex;align-items:center;justify-content:center;box-shadow:0 0 18px rgba(14,165,233,0.85);">
            <svg width="13" height="13" viewBox="0 0 24 24"><path d="M12 2l7 18-7-4-7 4 7-18z" fill="#ffffff"/></svg>
          </div>
        </div>
      `;
      riderMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([riderState.lon, riderState.lat])
        .addTo(map);
    } else {
      riderMarkerRef.current.setLngLat([riderState.lon, riderState.lat]);
    }

    map.easeTo({
      center: [riderState.lon, riderState.lat],
      zoom: 14.5,
      pitch: 48,
      bearing: riderState.heading ?? map.getBearing(),
      duration: 700,
    });
  }, [navigating, riderState]);

  return <div ref={containerRef} className="h-full w-full" />;
}
