# MotoViento

PWA gratuita y sin paywalls para planificar y recorrer rutas en moto teniendo en cuenta el **viento lateral, las rachas, la lluvia y la sensación térmica en moto** a la hora exacta a la que pasarás por cada tramo.

## Funciones principales

- **Comparativa de rutas para moto:** compara rutas rápidas y alternativas por carreteras secundarias (con opciones para evitar autovías y peajes) ordenadas por puntuación de seguridad frente al viento (`0–100`).
- **Previsión por hora exacta de paso:** elige salir ahora, dentro de unas horas o cualquier día de los próximos 6 días; el viento de cada tramo se calcula para tu hora estimada de llegada a ese punto.
- **Mapa limpio para móvil:** tramos coloreados por nivel de riesgo (verde / amarillo / naranja / rojo) y flechas direccionales de viento con popups detallados. Incluye modo noche y modo día (sol en manillar).
- **Modo GPS en marcha:** seguimiento GPS, mantenimiento de pantalla encendida (*Wake Lock*), avisos por voz de giros y rachas laterales fuertes, y modo **Demo** para probarlo sin moverte.
- **Exportar y compartir:** abre la ruta elegida en Google Maps (conservando puntos intermedios) o Waze, descarga el archivo GPX o comparte un enlace directo con tus compañeros de ruta.

## Desarrollo local

```bash
npm install
npm run dev
```

Abre `http://localhost:5173/motoviento/`.

## Tests y build

```bash
npm test
npm run build
```
