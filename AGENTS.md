# AGENTS.md — MotoViento

PWA de planificación y navegación en moto con análisis de viento lateral, rachas, lluvia y sensación térmica a la hora exacta de paso. Sin claves de pago ni backend propio; desplegada en GitHub Pages (`https://amacia-pixel.github.io/motoviento/`).

## Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`).
- **Mapa:** MapLibre GL JS con mapas vectoriales limpios de OpenFreeMap sin edificios (`positron` en claro y `dark` en oscuro, filtrados en `src/lib/mapStyle.ts`), con interfaz editorial papel cálido / carbón mate inspirada en Reverso y Mi Colección.
- **PWA:** `vite-plugin-pwa` (manifest + Service Worker con `autoUpdate`, `base: '/motoviento/'`).
- **Tests:** Vitest (`npm test`).
- **Despliegue:** GitHub Actions (`.github/workflows/deploy.yml`) hacia GitHub Pages en cada push a `main`.

## APIs externas (todas gratuitas, sin API key y con CORS `*`)

- **Rutas (principal):** Valhalla (`https://valhalla1.openstreetmap.de/route`) con `costing: "motorcycle"`, `use_highways`, `use_tolls`, `alternates` e instrucciones en `es-ES`.
- **Rutas (respaldo):** OSRM (`https://router.project-osrm.org/route/v1/driving`) si Valhalla falla o agota tiempo.
- **Meteorología:** Open-Meteo (`https://api.open-meteo.com/v1/forecast`), petición única por lotes para todos los puntos de muestreo de todas las rutas candidatas, interpolando a la hora exacta estimada de paso (hasta 7 días).
- **Radar de lluvia:** RainViewer (`https://api.rainviewer.com/public/weather-maps.json`), tiles ráster gratuitos y animados debajo de la ruta (activables desde el menú superior).
- **Geocodificación:** Buscador híbrido bilingüe **castellano / catalán** con **CartoCiudad (IGN España)** + **Photon** (`photon.komoot.io`), soporte de abreviaturas (`c/`, `pg.`, `pl.`, `pça.`, `rbla.`, `trav.`, `ptge.`, `av.`, `avgda.`) y apóstrofes (`d'`, `l'`).

## Estructura

- `src/types.ts` — Tipos de dominio (rutas, muestras de viento, segmentos y niveles de riesgo).
- `src/lib/windPhysics.ts` — Física de viento relativo a la dirección de la carretera (lateral, en contra, a favor), sensación térmica en moto y puntuación de seguridad (`0..100`).
- `src/lib/routing.ts` — Cliente Valhalla (perfil moto + comparativa rápida vs. secundarias) + fallback OSRM + decodificador de polilíneas y deduplicación.
- `src/lib/weather.ts` — Muestreo de rutas por distancia/ETA, consulta por lotes de 7 días a Open-Meteo, reanálisis local sin llamadas extra y cálculo de ventanas horarias («¿A qué hora conviene salir?»).
- `src/lib/geocoding.ts` — Autocompletado y geocodificación inversa con Photon.
- `src/lib/exportRoute.ts` — Enlaces a Google Maps (con waypoints intermedios), Waze, descarga GPX 1.1 y enlaces compartibles por URL.
- `src/lib/radar.ts` — Cliente RainViewer (últimos 7 fotogramas de lluvia en vivo).
- `src/lib/storage.ts` — Persistencia local (`localStorage`) de lugares favoritos (`Casa`, `Trabajo`, personalizados) y rutas recientes.
- `src/components/TopBar.tsx` — Barra superior fija con menú unificado de opciones: preferencias de ruta (`Sin autovías`, `Sin peajes`), perfil de rachas (`Prudente / Estándar / Experto`), frecuencia de indicadores en tramo, radar de lluvia en vivo y apariencia (`Claro / Oscuro`), todo persistido en `localStorage`.
- `src/components/MotoMap.tsx` — Mapa MapLibre, segmentos coloreados, flechas de viento con popups y seguimiento GPS en marcha.
- `src/components/RoutePanel.tsx` — Buscador, opciones (sin autovías/peajes, hora de salida), comparador de rutas y acciones.
- `src/components/NavigationOverlay.tsx` — HUD en marcha con GPS (`watchPosition`), modo Demo, Screen Wake Lock y avisos por voz (`speechSynthesis`).

## Comandos

En Windows PowerShell, añade Node 22 al PATH si no está:
```powershell
$env:PATH = "C:\Users\alexm\node-v22.22.0-win-x64;$env:PATH"
```

- `npm run dev` — Servidor local en `http://localhost:5173/motoviento/`.
- `npm run typecheck` — Comprobación estricta de TypeScript.
- `npm test` — Tests unitarios (física del viento y decodificador).
- `npm run build` — `tsc --noEmit && vite build` (genera `dist/` con Service Worker listo para GitHub Pages).

## Convenciones

- Toda la interfaz y mensajes de usuario van en español.
- Mantener la app 100% cliente y sin secretos ni API keys obligatorias para que cualquiera pueda usarla desde GitHub Pages.
- Priorizar legibilidad en móvil (botones amplios para guantes y contraste alto en modo día/noche).
