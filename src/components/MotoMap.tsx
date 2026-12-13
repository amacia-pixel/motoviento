import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { AnalyzedRoute, Place, WindMarkerDensity, WindSample } from '../types';
import {
  compassLabel,
  describeWeatherCode,
  RISK_COLORS,
  RISK_LABELS,
  selectVisibleWindSamples,
} from '../lib/windPhysics';
import { loadCleanMapStyle } from '../lib/mapStyle';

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
  waypoints: Place[];
  routes: AnalyzedRoute[];
  selectedRouteId: string | null;
  windDensity: WindMarkerDensity;
  radarTileUrl: string | null;
  panelHidden: boolean;
  focusSample: WindSample | null;
  onSelectRoute: (routeId: string) => void;
  navigating: boolean;
  riderState: RiderState | null;
}

function getFallbackStyleUrl(theme: 'dark' | 'light'): string {
  return theme === 'dark'
    ? 'https://tiles.openfreemap.org/styles/dark'
    : 'https://tiles.openfreemap.org/styles/positron';
}

function buildWindMarkerElement(sample: WindSample, theme: 'dark' | 'light'): HTMLDivElement {
  const isDark = theme === 'dark';
  const color = RISK_COLORS[sample.riskLevel];
  const wrapper = document.createElement('div');
  wrapper.className = 'flex flex-col items-center cursor-pointer select-none group';
  wrapper.style.transform = 'translate(-50%, -50%)';

  const circleBg = isDark ? 'rgba(28, 28, 25, 0.94)' : 'rgba(250, 248, 243, 0.96)';
  const labelBg = isDark ? 'rgba(28, 28, 25, 0.94)' : 'rgba(250, 248, 243, 0.96)';
  const labelText = isDark ? '#ecebe6' : '#161614';

  const circle = document.createElement('div');
  circle.style.cssText = `
    width: 30px;
    height: 30px;
    border-radius: 9999px;
    background: ${circleBg};
    backdrop-filter: blur(8px);
    border: 2px solid ${color};
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 4px 12px rgba(15, 23, 42, 0.28);
    transition: transform 0.15s ease;
  `;

  circle.innerHTML = `
    <svg width="16" height="16" viewBox="0 0 24 24" style="transform: rotate(${sample.windToDeg}deg);">
      <path d="M12 3l6 15-6-3.5L6 18 12 3z" fill="${color}" />
    </svg>
  `;

  const label = document.createElement('div');
  label.style.cssText = `
    margin-top: 2px;
    padding: 1px 6px;
    border-radius: 9999px;
    background: ${labelBg};
    border: 1px solid ${color}88;
    color: ${labelText};
    font-size: 10px;
    font-weight: 700;
    line-height: 1.3;
    white-space: nowrap;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.18);
  `;
  label.textContent = `${Math.round(sample.windGustKmh)} km/h`;

  wrapper.appendChild(circle);
  wrapper.appendChild(label);
  return wrapper;
}

function buildWindPopupHtml(sample: WindSample, theme: 'dark' | 'light'): string {
  const isDark = theme === 'dark';
  const color = RISK_COLORS[sample.riskLevel];
  const riskText = RISK_LABELS[sample.riskLevel];
  const weatherText = describeWeatherCode(sample.weatherCode);

  const titleColor = isDark ? '#ecebe6' : '#161614';
  const mutedColor = isDark ? '#a09d93' : '#5d5952';
  const cardBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(22,22,20,0.05)';
  const divider = isDark ? 'rgba(236,235,230,0.14)' : 'rgba(22,22,20,0.12)';

  return `
    <div style="min-width: 210px; font-size: 12px; line-height: 1.45;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:7px; gap:8px;">
        <span style="font-weight:700; color:${titleColor};">Km ${Math.round(sample.distanceFromStartKm)} · ${sample.etaLabel}</span>
        <span style="padding:1px 8px; border-radius:999px; font-size:10px; font-weight:700; background:${color}22; color:${color}; border:1px solid ${color}55;">
          ${riskText}
        </span>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:7px;">
        <div style="background:${cardBg}; padding:6px 8px; border-radius:10px;">
          <div style="color:${mutedColor}; font-size:10px;">Viento / Rachas</div>
          <div style="font-weight:700; color:${titleColor};">${Math.round(sample.windSpeedKmh)} / ${Math.round(sample.windGustKmh)} km/h</div>
          <div style="color:${mutedColor}; font-size:10px;">Desde ${compassLabel(sample.windFromDeg)}</div>
        </div>
        <div style="background:${cardBg}; padding:6px 8px; border-radius:10px;">
          <div style="color:${mutedColor}; font-size:10px;">${sample.relativeWindLabel}</div>
          <div style="font-weight:700; color:${color};">${Math.round(sample.crosswindGustKmh)} km/h lat.</div>
          <div style="color:${mutedColor}; font-size:10px;">Sostenido ${Math.round(sample.crosswindKmh)} km/h</div>
        </div>
      </div>
      <div style="display:flex; justify-content:space-between; color:${mutedColor}; font-size:11px; border-top:1px solid ${divider}; padding-top:6px;">
        <span>${weatherText} · Lluvia ${sample.precipitationProb}%</span>
        <span style="color:${titleColor}; font-weight:600;">${Math.round(sample.temperatureC)}°C (moto ${Math.round(sample.motoWindChillC)}°C)</span>
      </div>
    </div>
  `;
}

function buildPinElement(label: string, bg: string, small = false): HTMLDivElement {
  const size = small ? 26 : 32;
  const el = document.createElement('div');
  el.style.cssText = `
    width: ${size}px;
    height: ${size}px;
    border-radius: 9999px;
    background: ${bg};
    color: #ffffff;
    font-weight: 800;
    font-size: ${small ? 11 : 13}px;
    border: 2.5px solid #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 6px 16px rgba(15, 23, 42, 0.35);
  `;
  el.textContent = label;
  return el;
}

export function MotoMap({
  theme,
  origin,
  destination,
  waypoints,
  routes,
  selectedRouteId,
  windDensity,
  radarTileUrl,
  panelHidden,
  focusSample,
  onSelectRoute,
  navigating,
  riderState,
}: MotoMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef(false);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const pinMarkersRef = useRef<maplibregl.Marker[]>([]);
  const riderMarkerRef = useRef<maplibregl.Marker | null>(null);
  const onSelectRouteRef = useRef(onSelectRoute);
  const navigatingRef = useRef(navigating);
  const prevNavigatingRef = useRef(navigating);
  const lastFittedRouteKeyRef = useRef<string>('');
  const themeInitializedRef = useRef(false);

  onSelectRouteRef.current = onSelectRoute;
  navigatingRef.current = navigating;

  // Initialize MapLibre instance with clean building-free Positron/Dark style
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    let cancelled = false;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getFallbackStyleUrl(theme),
      center: [-3.7038, 40.4168],
      zoom: 6.2,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');

    map.on('load', () => {
      styleReadyRef.current = true;
    });

    // Replace with building-free cleaned style JSON as soon as fetched
    loadCleanMapStyle(theme).then((cleanStyle) => {
      if (cancelled || typeof cleanStyle === 'string') return;
      map.once('style.load', () => {
        styleReadyRef.current = true;
        renderRoutesRef.current(true);
        renderRadarRef.current(true);
      });
      map.setStyle(cleanStyle);
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      if (navigatingRef.current) return;
      const features = map.queryRenderedFeatures(e.point, {
        layers: map.getLayer('alt-routes-hit') ? ['alt-routes-hit'] : [],
      });
      if (features.length > 0 && features[0].properties?.routeId) {
        onSelectRouteRef.current(String(features[0].properties.routeId));
      }
    });

    mapRef.current = map;

    return () => {
      cancelled = true;
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Render live RainViewer precipitation radar layer beneath routes
  const renderRadarOnMap = (force = false) => {
    const map = mapRef.current;
    if (!map || (!force && !map.isStyleLoaded())) return;

    if (map.getLayer('rainviewer-radar-layer')) map.removeLayer('rainviewer-radar-layer');
    if (map.getSource('rainviewer-radar-src')) map.removeSource('rainviewer-radar-src');

    if (!radarTileUrl) return;

    map.addSource('rainviewer-radar-src', {
      type: 'raster',
      tiles: [radarTileUrl],
      tileSize: 256,
      maxzoom: 7,
    });

    const beforeId = map.getLayer('alt-routes-hit')
      ? 'alt-routes-hit'
      : map.getLayer('selected-route-casing')
        ? 'selected-route-casing'
        : undefined;

    map.addLayer(
      {
        id: 'rainviewer-radar-layer',
        type: 'raster',
        source: 'rainviewer-radar-src',
        paint: {
          'raster-opacity': theme === 'dark' ? 0.56 : 0.62,
          'raster-fade-duration': 150,
        },
      },
      beforeId
    );
  };

  const renderRadarRef = useRef(renderRadarOnMap);
  renderRadarRef.current = renderRadarOnMap;

  // Draw route polylines & wind arrow markers
  const renderRoutesOnMap = (force = false) => {
    const map = mapRef.current;
    if (!map || (!force && !map.isStyleLoaded())) return;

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
          'line-opacity': 0.62,
          'line-dasharray': [2, 2],
        },
      });
    }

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
        'line-opacity': 0.92,
      },
    });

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

    const visibleSamples = selectVisibleWindSamples(selected.samples, windDensity);
    visibleSamples.forEach((sample) => {
      const el = buildWindMarkerElement(sample, theme);
      const popup = new maplibregl.Popup({ offset: 18, maxWidth: '260px' }).setHTML(
        buildWindPopupHtml(sample, theme)
      );
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([sample.lon, sample.lat])
        .setPopup(popup)
        .addTo(map);
      markersRef.current.push(marker);
    });

    const routeSetKey = routes.map((r) => `${r.id}:${r.distanceKm}`).join('|');
    if (!navigating && routeSetKey !== lastFittedRouteKeyRef.current) {
      lastFittedRouteKeyRef.current = routeSetKey;
      const bounds = new maplibregl.LngLatBounds();
      routes.forEach((r) => {
        for (
          let i = 0;
          i < r.coordinates.length;
          i += Math.max(1, Math.floor(r.coordinates.length / 80))
        ) {
          bounds.extend(r.coordinates[i]);
        }
        bounds.extend(r.coordinates[r.coordinates.length - 1]);
      });
      const isDesktop = window.innerWidth >= 768;
      map.fitBounds(bounds, {
        padding: isDesktop
          ? { top: 96, bottom: 70, left: panelHidden ? 70 : 450, right: 70 }
          : { top: 88, bottom: panelHidden ? 90 : 255, left: 36, right: 36 },
        maxZoom: 13,
        duration: 650,
        pitch: 0,
        bearing: 0,
      });
    }
    // Keep radar cleanly layered beneath routes whenever routes redraw
    renderRadarRef.current(true);
  };

  const renderRoutesRef = useRef(renderRoutesOnMap);
  renderRoutesRef.current = renderRoutesOnMap;

  // Switch basemap theme cleanly using cached building-free Positron/Dark style
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!themeInitializedRef.current) {
      themeInitializedRef.current = true;
      return;
    }
    let cancelled = false;
    styleReadyRef.current = false;
    loadCleanMapStyle(theme).then((cleanStyle) => {
      if (cancelled || !mapRef.current) return;
      map.once('style.load', () => {
        styleReadyRef.current = true;
        renderRoutesRef.current(true);
        renderRadarRef.current(true);
      });
      map.setStyle(cleanStyle);
    });
    return () => {
      cancelled = true;
    };
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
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
  }, [routes, selectedRouteId, windDensity, navigating]);

  // Update radar layer when toggled or animated
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.isStyleLoaded()) {
      renderRadarOnMap();
    } else {
      map.once('load', () => renderRadarRef.current(true));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radarTileUrl, theme]);

  // Origin, Intermediate Waypoints & Destination pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    pinMarkersRef.current.forEach((m) => m.remove());
    pinMarkersRef.current = [];

    if (origin) {
      const m = new maplibregl.Marker({ element: buildPinElement('A', '#1e6e43') })
        .setLngLat([origin.lon, origin.lat])
        .addTo(map);
      pinMarkersRef.current.push(m);
    }
    waypoints.forEach((wp, idx) => {
      const m = new maplibregl.Marker({
        element: buildPinElement(String(idx + 1), '#161614', true),
      })
        .setLngLat([wp.lon, wp.lat])
        .addTo(map);
      pinMarkersRef.current.push(m);
    });
    if (destination) {
      const m = new maplibregl.Marker({ element: buildPinElement('B', '#b45309') })
        .setLngLat([destination.lon, destination.lat])
        .addTo(map);
      pinMarkersRef.current.push(m);
    }
    if (origin && !destination && routes.length === 0) {
      map.flyTo({ center: [origin.lon, origin.lat], zoom: 11, duration: 600 });
    }
  }, [origin, destination, waypoints, routes.length]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusSample || navigating) return;
    map.flyTo({
      center: [focusSample.lon, focusSample.lat],
      zoom: Math.max(map.getZoom(), 11),
      duration: 500,
    });
  }, [focusSample, navigating]);

  // Live rider GPS puck & camera follow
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
  }, [navigating, riderState, routes.length]);

  return <div ref={containerRef} className="h-full w-full" />;
}
