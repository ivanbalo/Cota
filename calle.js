/* Vista a pie de calle: una cámara a la altura de los ojos avanza por la ruta, con el relieve y los edificios en 3D.
   No son fotos: es un mapa 3D (OpenStreetMap), y por eso el movimiento es continuo. Necesita WebGL y MapLibre.
   Solo para las rutas marcadas con «calle». */
(function (root) {
'use strict';
const STYLE = 'https://tiles.openfreemap.org/styles/liberty', DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', EYE = 2.2, AHEAD = 35;
const wrap = a => ((a + 540) % 360) - 180;
class Calle {
  static ok() { try { const c = document.createElement('canvas'); return !!root.maplibregl && !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } }
  /* el: contenedor. rt: { total, at(d) -> { lat, lon, ele } }. path: [[lat, lon], ...] para pintar la ruta. */
  constructor(el, rt, path, base = '') {
    this.rt = rt; this.d = 0; this.shown = 0; this.v = 0; this.t = 0; this.head = null; this.alive = true; this.err = null;
    const q = rt.at(0);
    this.map = new maplibregl.Map({ container: el, style: STYLE, center: [q.lon, q.lat], zoom: 17, pitch: 75, maxPitch: 85, interactive: false, fadeDuration: 0, attributionControl: { compact: true }, canvasContextAttributes: { antialias: true } });
    this.map.on('error', e => { this.err = e.error?.message || 'error'; });
    this.map.on('style.load', () => {
      const m = this.map;
      m.addSource('dem', { type: 'raster-dem', tiles: [DEM], encoding: 'terrarium', tileSize: 256, maxzoom: 14, attribution: 'Relieve: Mapzen, AWS' });
      m.setTerrain({ source: 'dem', exaggeration: 1 });
      try { m.setSky({ 'sky-color': '#7fb4e6', 'horizon-color': '#dfeaf3', 'fog-color': '#e9eef2', 'sky-horizon-blend': .6, 'horizon-fog-blend': .7, 'fog-ground-blend': .45 }); } catch {}
      m.addSource('ruta', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: path.map(p => [p[1], p[0]]) } } });
      const below = m.getStyle().layers.find(l => l.type === 'fill-extrusion')?.id;
      m.addLayer({ id: 'ruta', type: 'line', source: 'ruta', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffd60a', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 3, 20, 60], 'line-opacity': .55 } }, below);
      for (const l of m.getStyle().layers) if (l.type === 'fill-extrusion') m.setLayerZoomRange(l.id, 13, 24); // edificios en 3D también de lejos
      this.ready = true;
    });
    const loop = () => { if (!this.alive) return; try { this.frame(); } catch {} requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  }
  /* Dónde va el ciclista: distancia (m), velocidad (m/s) y si avanza */
  set(d, v, moving) { this.d = d; this.v = moving ? v : 0; this.t = performance.now(); }
  frame() {
    const now = performance.now(), dt = Math.min(.1, (now - (this.last || now)) / 1000); this.last = now;
    // avance continuo entre un dato y el siguiente, sin saltos hacia atrás
    this.shown += this.v * dt; const gap = this.d - this.shown; this.shown += Math.abs(gap) > 80 ? gap : gap * Math.min(1, dt * 1.5);
    this.shown = Math.max(0, Math.min(this.rt.total, this.shown));
    if (!this.ready) return;
    const m = this.map, a = this.rt.at(this.shown), b = this.rt.at(Math.min(this.rt.total, this.shown + AHEAD)), c = this.rt.at(Math.max(0, this.shown - 1));
    const y = Math.PI / 180, br = Math.atan2(Math.sin((b.lon - c.lon) * y) * Math.cos(b.lat * y), Math.cos(c.lat * y) * Math.sin(b.lat * y) - Math.sin(c.lat * y) * Math.cos(b.lat * y) * Math.cos((b.lon - c.lon) * y)) / y;
    this.head = this.head == null ? br : this.head + wrap(br - this.head) * Math.min(1, dt * 2.2); // la cámara gira suave en las curvas
    const k = this.head * y, look = [a.lon + Math.sin(k) * AHEAD / 111320 / Math.cos(a.lat * y), a.lat + Math.cos(k) * AHEAD / 111320];
    const gEye = m.queryTerrainElevation([a.lon, a.lat]) ?? a.ele, gLook = m.queryTerrainElevation(look) ?? b.ele;
    const cam = m.calculateCameraOptionsFromTo(new maplibregl.LngLat(a.lon, a.lat), gEye + EYE, new maplibregl.LngLat(look[0], look[1]), gLook + EYE * .6);
    m.jumpTo(cam);
  }
  resize() { this.map.resize(); }
  remove() { this.alive = false; try { this.map.remove(); } catch {} }
}
/* Carga MapLibre solo cuando hace falta */
Calle.load = (base = '') => root.maplibregl ? Promise.resolve() : new Promise((ok, ko) => {
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = base + 'maplibre/maplibre-gl.css'; document.head.appendChild(l);
  const s = document.createElement('script'); s.src = base + 'maplibre/maplibre-gl.js'; s.onload = ok; s.onerror = () => ko(new Error('No se ha podido cargar la vista de calle.')); document.head.appendChild(s);
});
root.Calle = Calle;
})(typeof self !== 'undefined' ? self : globalThis);
