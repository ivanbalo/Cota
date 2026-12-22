/* Sobrevuelo de una ruta o de un entreno: una cámara recorre el relieve en 3D sobre la foto aérea, como los vídeos de Strava.
   Foto aérea del IGN en España y de Esri fuera; relieve de Mapzen (AWS). Necesita WebGL y MapLibre.
   new Vuelo(caja, { rt, name, sub, samples, climbs, onClose }) — rt: ruta de Core.buildRoute; samples: el entreno, si lo hay. */
(function (root) {
'use strict';
const IGN = 'https://www.ign.es/wmts/pnoa-ma?layer=OI.OrthoimageCoverage&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix={z}&TileCol={x}&TileRow={y}';
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const RAD = Math.PI / 180, wrap = a => ((a % 360) + 540) % 360 - 180, lerp = (a, b, f) => a + (b - a) * f, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = f => f < .5 ? 4 * f * f * f : 1 - (-2 * f + 2) ** 3 / 2, smooth = f => f * f * (3 - 2 * f);
const slope = g => g < -1 ? '#3b82b8' : g < 3 ? '#4fa362' : g < 6 ? '#f5c518' : g < 9 ? '#f0802b' : g < 12 ? '#e23b2e' : '#c0267a';
const nf = (x, d = 0) => x.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
const hms = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inSpain = (a, o) => (a > 35.1 && a < 43.9 && o > -9.5 && o < 4.6) || (a > 27.5 && a < 29.6 && o > -18.3 && o < -13.3);
const bearing = (a, b) => { const y = Math.sin((b[1] - a[1]) * RAD) * Math.cos(b[0] * RAD), x = Math.cos(a[0] * RAD) * Math.sin(b[0] * RAD) - Math.sin(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.cos((b[1] - a[1]) * RAD); return Math.atan2(y, x) / RAD; };
const CSS = `.vu.v916{background:#111}.vu.v916 .vm{position:absolute;box-shadow:0 0 0 2px #ffd60a}
.vu.live{position:absolute;z-index:2}.vu.live .vc,.vu.live .vplay,.vu.live .vb,.vu.live .vt,.vu.live .vend,.vu.live .vmsg{display:none!important}.vu.live .maplibregl-ctrl-attrib{font-size:10px}
.vu{position:fixed;inset:0;z-index:50;background:#000;color:#fff;font:400 16px/1.4 Barlow,system-ui,sans-serif;overflow:hidden;user-select:none;-webkit-user-select:none}
.vu .vm{position:absolute;inset:0}.vu .vm canvas{outline:none}
.vu .vt{position:absolute;left:max(24px,env(safe-area-inset-left));top:max(20px,env(safe-area-inset-top));max-width:min(620px,70vw);pointer-events:none;text-shadow:0 2px 14px #000c;transition:opacity .6s,transform .6s}
.vu .vt h1{font:700 clamp(30px,5vw,64px)/.95 "Barlow Condensed",sans-serif;margin:0 0 8px;letter-spacing:-.01em}.vu .vt p{margin:0;color:#e6e6e6;font-weight:500;font-size:clamp(15px,1.6vw,20px)}
.vu .vt.in{opacity:0;transform:translateY(-12px)}
.vu .vb{position:absolute;left:0;right:0;bottom:0;padding:28px max(24px,env(safe-area-inset-right)) max(18px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left));background:linear-gradient(transparent,#000c 38%)}
.vu .vr{display:flex;gap:clamp(14px,3vw,40px);align-items:flex-end;margin-bottom:10px;flex-wrap:wrap}
.vu .vr div{display:flex;flex-direction:column}.vu .vr span{font-size:13px;color:#cfcfcf;font-weight:600;letter-spacing:.02em}
.vu .vr b{font:700 clamp(26px,3.4vw,44px)/1 "Barlow Condensed",sans-serif}.vu .vr b i{font-style:normal;font-size:.5em;color:#cfcfcf;margin-left:3px}
.vu .vr .cl{margin-left:auto;text-align:right;max-width:40vw}.vu .vr .cl b{color:#ffd60a;font-size:clamp(20px,2.4vw,30px)}
.vu canvas.vp{width:100%;height:clamp(54px,11vh,96px);display:block;cursor:pointer;touch-action:none}
.vu .vc{position:absolute;right:max(18px,env(safe-area-inset-right));top:max(16px,env(safe-area-inset-top));display:flex;gap:8px}
.vu .vc button{min-height:44px;min-width:44px;padding:8px 14px;border:0;border-radius:22px;background:#000a;color:#fff;font:600 15px Barlow,sans-serif;cursor:pointer;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);display:inline-flex;align-items:center;justify-content:center;gap:6px}
.vu .vc button:hover{background:#222d}.vu .vc button.on{background:#ffd60a;color:#000}.vu button:focus-visible{outline:3px solid #fff;outline-offset:2px}
.vu .vplay{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:88px;height:88px;border-radius:50%;border:0;background:#ffd60a;color:#000;cursor:pointer;display:none;align-items:center;justify-content:center;box-shadow:0 8px 40px #0008}
.vu .vplay.sh{display:flex}.vu .vplay svg{width:38px;height:38px;margin-left:6px}
.vu .vmsg{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#000c;padding:18px 26px;border-radius:10px;font-weight:600;text-align:center;max-width:80vw}
.vu .vend{position:absolute;inset:auto 0 0 0;top:0;display:flex;align-items:center;justify-content:center;pointer-events:none;opacity:0;transition:opacity .8s}
.vu .vend.sh{opacity:1}.vu .vend div{background:#000b;border-radius:14px;padding:26px 34px;text-align:center;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.vu .vend h2{font:700 clamp(28px,4vw,48px)/1 "Barlow Condensed",sans-serif;margin:0 0 14px}.vu .vend p{display:flex;gap:28px;justify-content:center;margin:0}.vu .vend p span{display:flex;flex-direction:column;color:#cfcfcf;font-size:14px}.vu .vend p b{font:700 34px/1 "Barlow Condensed",sans-serif;color:#fff}
.vu .vpin{font:700 14px/1 Barlow,sans-serif;background:#000d;color:#fff;border-radius:6px;padding:6px 9px;white-space:nowrap;border-left:4px solid #ffd60a;pointer-events:none}
.vu .vpin small{display:block;font-weight:500;color:#ddd;font-size:12px;margin-top:3px}
.vu .vyo{width:18px;height:18px;border-radius:50%;background:#ffd60a;border:3px solid #000;box-shadow:0 0 0 0 #ffd60a99;animation:vyo 1.6s ease-out infinite;will-change:transform}@keyframes vyo{to{box-shadow:0 0 0 18px #ffd60a00}}@media (prefers-reduced-motion:reduce){.vu .vyo{animation:none}}
.vu .vflag{width:16px;height:16px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 2px #000}
.vu .maplibregl-ctrl-bottom-right{bottom:auto;top:calc(max(16px,env(safe-area-inset-top)) + 54px)}.vu .maplibregl-ctrl-attrib{font-size:11px;background:#0008!important;color:#ccc}.vu .maplibregl-ctrl-attrib a{color:#ddd}
@media (max-width:640px){.vu .vr .cl{display:none}.vu .vc button span{display:none}}`;
const ICO = { play: '<svg viewBox="0 0 24 24"><path d="M6 4l15 8-15 8z" fill="currentColor"/></svg>', x: '<svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>' };

class Vuelo {
  static ok() { try { const c = document.createElement('canvas'); return !!root.maplibregl && !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } }
  constructor(box, o) {
    if (!document.getElementById('vuCss')) { const s = document.createElement('style'); s.id = 'vuCss'; s.textContent = CSS; document.head.append(s); }
    this.o = o; this.rt = o.rt; this.speed = 1; this.f = 0; this.state = 'intro'; this.alive = true; this.t0 = 0; this.paused = false; this.wait = 0;
    const rt = this.rt, mid = rt.at(rt.total / 2);
    this.el = document.createElement('div'); this.el.className = o.live ? 'vu live' : 'vu'; this.el.setAttribute('role', 'dialog'); this.el.setAttribute('aria-label', 'Sobrevuelo de ' + o.name);
    this.el.innerHTML = `<div class="vm"></div><div class="vt in"><h1>${esc(o.name)}</h1><p>${esc(o.sub || '')}</p></div>
      <div class="vc"><button data-a="speed" aria-label="Velocidad del sobrevuelo">x1</button><button data-a="rec" aria-label="Grabar un vídeo del sobrevuelo"><span>Vídeo</span>⏺</button><button data-a="rec9" aria-label="Grabar un vídeo vertical para Instagram o TikTok"><span>Vertical 9:16</span>⏺</button>${o.share ? '<button data-a="share" aria-label="Copiar el enlace"><span>Compartir</span>↗</button>' : ''}${o.noClose ? '' : `<button data-a="x" aria-label="Cerrar el sobrevuelo">${ICO.x}</button>`}</div>
      <button class="vplay" aria-label="Reproducir">${ICO.play}</button><div class="vend" aria-live="polite"></div>
      <div class="vb"><div class="vr"></div><canvas class="vp" role="slider" aria-label="Avance del sobrevuelo" tabindex="0"></canvas></div>`;
    box.append(this.el); this.q = s => this.el.querySelector(s);
    this.prepare(); this.bind();
    const spain = [0, .25, .5, .75, 1].every(f => { const p = rt.at(rt.total * f); return inSpain(p.lat, p.lon); });
    this.map = new maplibregl.Map({
      container: this.q('.vm'), center: [mid.lon, mid.lat], zoom: 11, pitch: 45, bearing: 0, maxPitch: 80, interactive: false, fadeDuration: 0, attributionControl: { compact: true }, pixelRatio: Math.min(devicePixelRatio || 1, 2, 2600 / Math.max(innerWidth, innerHeight)), maxTileCacheSize: 600,
      antialias: true, preserveDrawingBuffer: true, canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true },
      style: { version: 8, sources: {
        sat: { type: 'raster', tiles: [spain ? IGN : ESRI], tileSize: 256, maxzoom: 17, attribution: spain ? 'PNOA © Instituto Geográfico Nacional de España' : 'Imágenes © Esri, Maxar, Earthstar Geographics' },
        dem: { type: 'raster-dem', tiles: [o.dem || DEM], encoding: 'terrarium', tileSize: 256, maxzoom: 14, attribution: 'Relieve: Mapzen, AWS' } },
        layers: [{ id: 'fondo', type: 'background', paint: { 'background-color': '#1b2a1b' } }, { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 0, 'raster-saturation': .08, 'raster-contrast': .06 } }],
        sky: { 'sky-color': '#5d8fc4', 'horizon-color': '#cfdbe6', 'fog-color': '#cfdbe6', 'sky-horizon-blend': .5, 'horizon-fog-blend': .6, 'fog-ground-blend': .55 } }
    });
    this.spain = spain; this.satErr = 0;
    /* Si la foto del IGN no carga (por ejemplo, porque el navegador la bloquea), se cambia a la de Esri */
    this.map.on('error', e => { this.err = e.error?.message || 'error'; if (e.sourceId === 'sat' && this.spain && !this.alt && ++this.satErr >= 3 && this.map.getLayer('sat')) { this.alt = true; const m = this.map; m.removeLayer('sat'); m.removeSource('sat'); m.addSource('sat', { type: 'raster', tiles: [ESRI], tileSize: 256, maxzoom: 18, attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics' }); m.addLayer({ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 0, 'raster-saturation': .08, 'raster-contrast': .06 } }, m.getLayer('r-sombra') ? 'r-sombra' : undefined); } });
    this.map.on('load', () => this.layers());
    const loop = t => { if (!this.alive) return; try { this.frame(t); } catch (e) { this.err = e.message; } requestAnimationFrame(loop); }; requestAnimationFrame(loop);
    this.profile(); this.readouts(0);
  }
  /* Recorrido: un punto cada 20 m y el rumbo suavizado de la cámara */
  prepare() {
    const rt = this.rt, N = Math.max(60, Math.min(6000, Math.round(rt.total / 20))); this.N = N; this.P = [];
    for (let i = 0; i <= N; i++) { const q = rt.at(rt.total * i / N); this.P.push([q.lat, q.lon, q.ele]); }
    const look = clamp(rt.total * .025, 250, 1200), k = Math.max(1, Math.round(look / (rt.total / N))), H = [];
    for (let i = 0; i <= N; i++) H.push(bearing(this.P[Math.max(0, i - 1)], this.P[Math.min(N, i + k)]));
    this.H = H.map((_, i) => { let x = 0, y = 0; for (let j = Math.max(0, i - k); j <= Math.min(N, i + k); j++) { x += Math.cos(H[j] * RAD); y += Math.sin(H[j] * RAD); } return Math.atan2(y, x) / RAD; });
    let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (const p of this.P) { a = Math.min(a, p[1]); b = Math.max(b, p[1]); c = Math.min(c, p[0]); e = Math.max(e, p[0]); } this.bb = [[a, c], [b, e]];
    const km = rt.total / 1000; this.zoom = clamp(16.1 - Math.log2(Math.max(1, km)) * .42, 13.4, 15.6); this.pitch = 60;
    this.dur = clamp(16 + km * .55, 18, 55); // segundos de seguimiento a x1
    this.cl = (this.o.climbs || []).filter(c => c.cat || c.gain >= 60).slice(0, 8);
    if (this.o.samples?.length) { const s = this.o.samples; this.st = s; this.sD = s.map(x => x.d); }
  }
  layers() {
    const m = this.map, line = { type: 'Feature', geometry: { type: 'LineString', coordinates: this.P.map(p => [p[1], p[0]]) } };
    try { m.setTerrain({ source: 'dem', exaggeration: 1.35 }); } catch (e) { this.err = 'relieve: ' + e.message; }
    m.addSource('ruta', { type: 'geojson', data: line, lineMetrics: true });
    m.addLayer({ id: 'r-sombra', type: 'line', source: 'ruta', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#000', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 16, 12], 'line-opacity': .45, 'line-blur': 3 } });
    m.addLayer({ id: 'r-base', type: 'line', source: 'ruta', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 16, 6], 'line-opacity': .75 } });
    m.addLayer({ id: 'r-brillo', type: 'line', source: 'ruta', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 10, 16, 26], 'line-blur': 8, 'line-gradient': this.grad(0, .55) } });
    m.addLayer({ id: 'r-hecho', type: 'line', source: 'ruta', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4, 16, 9], 'line-gradient': this.grad(0, 1) } });
    const yo = document.createElement('div'); yo.className = 'vyo'; this.yo = new maplibregl.Marker({ element: yo }).setLngLat([this.P[0][1], this.P[0][0]]).addTo(m);
    const pin = (html, at, cls) => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; return new maplibregl.Marker({ element: e, anchor: cls === 'vpin' ? 'bottom' : 'center', offset: cls === 'vpin' ? [0, -10] : [0, 0] }).setLngLat([at[1], at[0]]).addTo(m); };
    pin('', this.P[0], 'vflag').getElement().style.background = '#4cc268'; pin('', this.P[this.N], 'vflag').getElement().style.background = '#e23b2e';
    this.pins = this.cl.map(c => { const q = this.rt.at(c.to); return pin(`${c.cat ? (c.cat === 'HC' ? 'HC' : 'Cat. ' + c.cat) : 'Subida'}<small>${nf(c.len / 1000, 1)} km al ${nf(c.avg, 1)} %</small>`, [q.lat, q.lon], 'vpin'); });
    const at = this.el.querySelector('.maplibregl-ctrl-attrib'); if (at) { at.classList.remove('maplibregl-compact-show'); at.removeAttribute('open'); }
    this.ready = true; this.overview(true);
  }
  grad(f, alpha) { const a = clamp(f, 0, 1), c = `rgba(255,214,10,${alpha})`; return a <= 0 ? ['step', ['line-progress'], 'rgba(255,214,10,0)', 1, 'rgba(255,214,10,0)'] : a >= 1 ? ['step', ['line-progress'], c, 1, c] : ['step', ['line-progress'], c, a, 'rgba(255,214,10,0)']; }
  pt(i) { const p = this.P[Math.round(clamp(i, 0, this.N))]; return { type: 'Feature', geometry: { type: 'Point', coordinates: [p[1], p[0]] } }; }
  /* Cámara que encuadra toda la ruta */
  overview(now) { const c = this.map.cameraForBounds(this.bb, { padding: { top: 140, bottom: 220, left: 60, right: 60 }, pitch: 50, bearing: this.H[0] - 20 }) || { center: this.map.getCenter(), zoom: 11 }; this.ov = { center: [c.center.lng ?? c.center[0], c.center.lat ?? c.center[1]], zoom: Math.min(c.zoom, 14) - .15, pitch: 50, bearing: this.H[0] - 20, padding: { top: 0, bottom: 0, left: 0, right: 0 } }; if (now) this.map.jumpTo(this.ov); }
  /* Cámara detrás del ciclista en el punto i (fracción del recorrido) */
  chase(i, dt) {
    const k = clamp(i, 0, this.N), j = Math.floor(k), f = k - j, p = this.P[j], q = this.P[Math.min(this.N, j + 1)], h = this.H[j] + wrap(this.H[Math.min(this.N, j + 1)] - this.H[j]) * f;
    this.cb = this.cb == null ? h : this.cb + wrap(h - this.cb) * clamp(dt * 1.4, 0, 1); // giro suave
    return { center: [lerp(p[1], q[1], f), lerp(p[0], q[0], f)], zoom: this.zoom, pitch: this.pitch, bearing: this.cb, padding: { top: Math.round(this.el.clientHeight * .3), bottom: 0, left: 0, right: 0 } };
  }
  mix(a, b, f) { const g = ease(clamp(f, 0, 1)), pa = a.padding?.top || 0, pb = b.padding?.top || 0; return { center: [lerp(a.center[0], b.center[0], g), lerp(a.center[1], b.center[1], g)], zoom: lerp(a.zoom, b.zoom, g) - Math.sin(g * Math.PI) * .9, pitch: lerp(a.pitch, b.pitch, g), bearing: a.bearing + wrap(b.bearing - a.bearing) * g, padding: { top: Math.round(lerp(pa, pb, g)), bottom: 0, left: 0, right: 0 } }; }
  /* Fases: vista general (3 s), descenso a la salida (3 s), seguimiento, y vuelta a la vista general con el resumen */
  frame(t) {
    const dt = this.last ? Math.min(.25, (t - this.last) / 1000) : 0; this.last = t; if (!this.ready) return;
    if (!this.map.isStyleLoaded()) return;
    if (this.o.live) return this.liveFrame(t, dt);
    const busy = !this.map.areTilesLoaded(); this.wait = busy ? this.wait + dt : 0;
    // si faltan fotos, el tiempo va más despacio para que no se vea borroso (al grabar, se para del todo un rato)
    const kt = this.paused ? 0 : (busy ? (this.rec ? (this.wait < 3 ? 0 : .3) : (this.wait < .6 ? 1 : .55)) : 1) * this.speed; this.kk = this.paused ? 0 : (this.kk ?? kt) + (kt - (this.kk ?? kt)) * clamp(dt * 2.5, 0, 1); const k = this.kk; this.T = (this.T || 0) + dt * k;
    const T = this.T, A = 3, Bt = 3, F = this.dur, E = 3.5; let cam;
    if (T < A) { this.q('.vt').classList.remove('in'); cam = { ...this.ov, bearing: this.ov.bearing + T * 4 }; this.f = 0; }
    else if (T < A + Bt) { this.cb = null; const c = this.chase(0, 1); cam = this.mix({ ...this.ov, bearing: this.ov.bearing + A * 4 }, c, (T - A) / Bt); this.f = 0; }
    else if (T < A + Bt + F) { const g = (T - A - Bt) / F, a = .05, e = g < a ? g * g / (2 * a * (1 - a)) : g > 1 - a ? 1 - (1 - g) ** 2 / (2 * a * (1 - a)) : (g - a / 2) / (1 - a); this.f = clamp(e, 0, 1); cam = this.chase(this.f * this.N, dt * k); this.q('.vt').classList.toggle('in', this.f > .06 && this.f < .97); }
    else { const g = (T - A - Bt - F) / E; this.f = 1; cam = this.mix(this.chase(this.N, 0), { ...this.ov, bearing: this.ov.bearing + 30 }, g); if (g >= 1) { cam = { ...this.ov, bearing: this.ov.bearing + 30 + (g - 1) * 3 * E }; if (!this.endShown) this.end(); } }
    this.map.jumpTo(cam);
    const i = this.f * this.N, k0 = Math.min(this.N - 1, Math.floor(i)), fr = i - k0, a = this.P[k0], b = this.P[k0 + 1]; this.yo.setLngLat([lerp(a[1], b[1], fr), lerp(a[0], b[0], fr)]);
    if (this.lf == null || (Math.abs(this.f - this.lf) > .0015 && t - (this.lt || 0) > 120) || (this.f !== this.lf && (this.f === 0 || this.f === 1))) { this.lf = this.f; this.lt = t; this.map.setPaintProperty('r-hecho', 'line-gradient', this.grad(this.f, 1)); this.map.setPaintProperty('r-brillo', 'line-gradient', this.grad(this.f, .55)); }
    if (t - (this.ld || 0) > 120 || this.f === 1) { this.ld = t; this.readouts(this.f); this.profile(); }
    if (this.rec) this.v9 ? this.paint9() : this.paint();
  }
  /* En directo, durante la ruta: la cámara va detrás de ti, en el punto por el que pedaleas */
  goTo(f) { this.liveF = clamp(f, 0, 1); }
  liveFrame(t, dt) {
    const f = this.liveF ?? 0, ff = this.ff == null ? f : this.ff + (f - this.ff) * clamp(dt * 3, 0, 1); this.ff = ff; this.f = ff; // suaviza los saltos de un dato a otro
    this.map.jumpTo(this.chase(ff * this.N, dt)); const i = ff * this.N, k0 = Math.min(this.N - 1, Math.floor(i)), fr = i - k0, a = this.P[k0], b = this.P[k0 + 1]; this.yo.setLngLat([lerp(a[1], b[1], fr), lerp(a[0], b[0], fr)]);
    if (this.lf == null || (Math.abs(ff - this.lf) > .001 && t - (this.lt || 0) > 400)) { this.lf = ff; this.lt = t; this.map.setPaintProperty('r-hecho', 'line-gradient', this.grad(ff, 1)); this.map.setPaintProperty('r-brillo', 'line-gradient', this.grad(ff, .55)); }
  }
  /* Datos de abajo: lo recorrido, la altitud y la pendiente; con un entreno, además el tiempo, la potencia y la velocidad */
  readouts(f) {
    const rt = this.rt, d = rt.total * f, q = rt.at(d), c = (this.o.climbs || []).find(x => d >= x.from && d <= x.to), s = this.sample(d);
    const it = [['Recorrido', nf(d / 1000, 1), 'km'], ['Altitud', nf(q.ele), 'm'], ['Pendiente', nf(rt.gradeAt(d), 1), '%']];
    if (s) it.push(['Tiempo', hms(s.i), ''], ['Potencia', nf(s.p || 0), 'W'], ['Velocidad', nf((s.v || 0) * 3.6, 1), 'km/h']); else it.push(['Subido', nf(q.up), 'm']);
    this.now = { d, q, c, s, it };
    const h = it.map(([a, b, u]) => `<div><span>${a}</span><b>${b}${u ? `<i>${u}</i>` : ''}</b></div>`).join('') + (c ? `<div class="cl"><span>${c.cat ? (c.cat === 'HC' ? 'Puerto HC' : 'Puerto de ' + c.cat + ' categoría') : 'Subida'}</span><b>${nf(c.len / 1000, 1)} km al ${nf(c.avg, 1)} %</b></div>` : '');
    const e = this.q('.vr'); if (e._h !== h) { e._h = h; e.innerHTML = h; }
  }
  sample(d) { if (!this.st) return null; const D = this.sD; let a = 0, b = D.length - 1; if (d <= D[0]) return { ...this.st[0], i: 1 }; while (a < b) { const m = (a + b) >> 1; if (D[m] < d) a = m + 1; else b = m; } return { ...this.st[a], i: a + 1 }; }
  /* Perfil de abajo, que también sirve para saltar a cualquier punto */
  profile() {
    const cv = this.q('.vp'), r = cv.getBoundingClientRect(), k = devicePixelRatio || 1, w = Math.round(r.width * k), h = Math.round(r.height * k); if (!w || !h) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; this.pc = null; }
    const x = cv.getContext('2d'), rt = this.rt;
    if (!this.pc) { // el fondo se dibuja una vez
      const o = document.createElement('canvas'); o.width = w; o.height = h; const y = o.getContext('2d'), n = Math.min(600, Math.round(w / 3)); let lo = 1e9, hi = -1e9; const E = []; for (let i = 0; i <= n; i++) { const e = rt.at(rt.total * i / n).ele; E.push(e); lo = Math.min(lo, e); hi = Math.max(hi, e); }
      const span = Math.max(60, hi - lo), Y = e => h - 4 * k - (e - lo) / span * (h - 22 * k); this.Y = Y; this.lo = lo;
      for (let i = 0; i < n; i++) { y.fillStyle = slope(rt.gradeAt(rt.total * (i + .5) / n)); y.globalAlpha = .85; y.beginPath(); y.moveTo(w * i / n, h); y.lineTo(w * i / n, Y(E[i])); y.lineTo(w * (i + 1) / n + 1, Y(E[i + 1])); y.lineTo(w * (i + 1) / n + 1, h); y.fill(); }
      y.globalAlpha = 1; y.strokeStyle = '#fff'; y.lineWidth = 2 * k; y.beginPath(); E.forEach((e, i) => y[i ? 'lineTo' : 'moveTo'](w * i / n, Y(e))); y.stroke(); this.pc = o;
    }
    x.clearRect(0, 0, w, h); x.globalAlpha = .45; x.drawImage(this.pc, 0, 0); x.globalAlpha = 1; const X = this.f * w;
    x.save(); x.beginPath(); x.rect(0, 0, X, h); x.clip(); x.drawImage(this.pc, 0, 0); x.restore();
    const e = this.Y(rt.at(rt.total * this.f).ele); x.fillStyle = '#ffd60a'; x.fillRect(X - 1.5 * k, 0, 3 * k, h); x.strokeStyle = '#000'; x.lineWidth = 3 * k; x.beginPath(); x.arc(X, e, 7 * k, 0, 7); x.fill(); x.stroke();
    cv.setAttribute('aria-valuenow', Math.round(this.f * 100)); cv.setAttribute('aria-valuetext', `km ${nf(rt.total * this.f / 1000, 1)} de ${nf(rt.total / 1000, 1)}`);
  }
  end() {
    this.endShown = true; const s = this.o.samples, rt = this.rt, items = [['Distancia', nf(rt.total / 1000, 1) + ' km'], ['Subida', nf(rt.gain) + ' m']];
    if (s?.length) items.push(['Tiempo', hms(s.length)]); else if (this.o.est) items.push(['Tiempo estimado', this.o.est]);
    const e = this.q('.vend'); e.innerHTML = `<div><h2>${esc(this.o.name)}</h2><p>${items.map(([a, b]) => `<span><b>${b}</b>${a}</span>`).join('')}</p></div>`; e.classList.add('sh'); this.q('.vt').classList.add('in');
    this.q('.vplay').classList.add('sh'); this.q('.vplay').setAttribute('aria-label', 'Repetir'); this.done = true; if (this.rec) setTimeout(() => this.stopRec(), 1500);
  }
  restart() { this.T = 0; this.endShown = false; this.done = false; this.cb = null; this.q('.vend').classList.remove('sh'); this.q('.vplay').classList.remove('sh'); this.paused = false; }
  seek(f) { const A = 3, Bt = 3; this.T = A + Bt + clamp(f, 0, 1) * this.dur; this.cb = null; this.endShown = false; this.done = false; this.q('.vend').classList.remove('sh'); this.q('.vplay').classList.remove('sh'); }
  bind() {
    const cv = this.q('.vp'), at = e => { const r = cv.getBoundingClientRect(); this.seek((e.clientX - r.left) / r.width); };
    cv.onpointerdown = e => { if (this.rec) return; cv.setPointerCapture(e.pointerId); this.drag = true; at(e); }; cv.onpointermove = e => { if (this.drag) at(e); }; cv.onpointerup = () => { this.drag = false; };
    cv.onkeydown = e => { const n = { ArrowRight: .02, ArrowLeft: -.02, PageUp: .1, PageDown: -.1 }[e.key]; if (n) { e.preventDefault(); this.seek(this.f + n); } };
    this.q('.vplay').onclick = () => { if (this.done) this.restart(); else { this.paused = false; this.q('.vplay').classList.remove('sh'); } };
    this.q('.vm').onclick = () => { if (this.rec || this.done) return; this.paused = !this.paused; this.q('.vplay').classList.toggle('sh', this.paused); this.q('.vplay').setAttribute('aria-label', this.paused ? 'Seguir' : 'Pausar'); };
    this.key = e => { if (this.o.live) return; if (e.key === 'Escape' && !this.o.noClose) this.close(); else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); this.q('.vm').click(); } }; addEventListener('keydown', this.key);
    this.el.querySelector('.vc').onclick = e => { const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a;
      if (a === 'x') this.close();
      else if (a === 'speed') { this.speed = this.speed === 1 ? 2 : this.speed === 2 ? .5 : 1; b.textContent = 'x' + nf(this.speed, this.speed % 1 ? 1 : 0); }
      else if (a === 'rec' || a === 'rec9') this.rec ? this.stopRec() : this.startRec(b, a === 'rec9');
      else if (a === 'share') this.o.share(); };
    this.rz = () => { this.pc = null; this.profile(); }; addEventListener('resize', this.rz);
  }
  /* Vídeo: el mapa y los datos se pintan juntos en otro lienzo, que se graba. Antes se recorre la ruta una vez para cargar las fotos. */
  async startRec(btn, v9) {
    if (!root.MediaRecorder) return this.say('Este navegador no puede grabar vídeo.', 3000);
    const types = ['video/mp4;codecs=avc1.4d002a', 'video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'], type = types.find(t => MediaRecorder.isTypeSupported(t)); if (!type) return this.say('Este navegador no puede grabar vídeo.', 3000);
    this.v9 = !!v9; if (v9) this.box916(true); // vertical: el mapa se pinta en una caja 9:16 para que el encuadre sea el de verdad
    this.paused = true; const keep = this.T || 0; await this.preload(); this.T = keep;
    const mc = this.map.getCanvas(), c = this.rc = document.createElement('canvas'); if (v9) { c.width = 1080; c.height = 1920; this.logo ||= await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = '/icono-512.png'; }); } else { c.width = mc.width; c.height = mc.height; if (c.width > 1920) { c.height = Math.round(c.height * 1920 / c.width); c.width = 1920; } }
    this.chunks = []; this.mr = new MediaRecorder(c.captureStream(30), { mimeType: type, videoBitsPerSecond: 8e6 }); this.mr.ondataavailable = e => e.data.size && this.chunks.push(e.data);
    this.mr.onstop = () => { const b = new Blob(this.chunks, { type: type.split(';')[0] }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = (this.o.file || 'sobrevuelo') + (this.v9 ? '-vertical' : '') + (type.includes('mp4') ? '.mp4' : '.webm'); this.el.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 30000); this.say('Vídeo guardado en tus descargas.', 3000); this.o.onVideo?.(b); };
    this.restart(); this.rec = true; this.r0 = performance.now(); this.recBtn = btn; this.recHtml = btn.innerHTML; btn.classList.add('on'); btn.innerHTML = '<span>Grabando</span>⏹'; this.mr.start(500);
  }
  stopRec() { if (!this.rec) return; this.rec = false; if (this.v9) { this.paint9(true); setTimeout(() => this.mr?.stop(), 2600); } else this.mr?.stop(); const b = this.recBtn; if (b) { b.classList.remove('on'); b.innerHTML = this.recHtml; } if (this.v9) setTimeout(() => this.box916(false), 2700); }
  box916(on) { const e = this.q('.vm'); if (!on) { e.removeAttribute('style'); this.el.classList.remove('v916'); } else { const cw = this.el.clientWidth, ch = this.el.clientHeight, W = Math.min(cw, ch * 9 / 16), H = W * 16 / 9; Object.assign(e.style, { left: (cw - W) / 2 + 'px', top: (ch - H) / 2 + 'px', width: W + 'px', height: H + 'px', right: 'auto', bottom: 'auto' }); this.el.classList.add('v916'); } this.map.resize(); this.pc = null; this.profile(); }
  /* Fotograma del vídeo vertical: logo de Cota que se difumina, el mapa, los datos de la ruta encima y el perfil */
  paint9(end) {
    const c = this.rc, x = c.getContext('2d'), W = 1080, H = 1920, t = (performance.now() - this.r0) / 1000, mc = this.map.getCanvas(); if (end) this.endAt ||= performance.now();
    const sw = mc.width, sh = mc.height, k = Math.max(W / sw, H / sh); x.fillStyle = '#000'; x.fillRect(0, 0, W, H); x.drawImage(mc, (W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k);
    const top = x.createLinearGradient(0, 0, 0, 420); top.addColorStop(0, 'rgba(0,0,0,.75)'); top.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = top; x.fillRect(0, 0, W, 420);
    const bot = x.createLinearGradient(0, H - 820, 0, H); bot.addColorStop(0, 'rgba(0,0,0,0)'); bot.addColorStop(.35, 'rgba(0,0,0,.72)'); bot.addColorStop(1, 'rgba(0,0,0,.9)'); x.fillStyle = bot; x.fillRect(0, H - 820, W, 820);
    for (const e of this.el.querySelectorAll('.vyo')) { const er = this.q('.vm').getBoundingClientRect(), r = e.getBoundingClientRect(), s = sw * k / er.width; x.beginPath(); x.arc((W - sw * k) / 2 + (r.left + r.width / 2 - er.left) * s, (H - sh * k) / 2 + (r.top + r.height / 2 - er.top) * s, 18, 0, 7); x.fillStyle = '#ffd60a'; x.fill(); x.lineWidth = 6; x.strokeStyle = '#000'; x.stroke(); }
    x.textBaseline = 'alphabetic'; x.shadowColor = 'rgba(0,0,0,.8)'; x.shadowBlur = 16; x.fillStyle = '#fff'; x.font = '700 84px "Barlow Condensed",sans-serif';
    const name = this.o.name.length > 26 ? this.o.name.slice(0, 25) + '…' : this.o.name; x.fillText(name, 60, 170); x.font = '500 34px Barlow,sans-serif'; x.fillStyle = '#e6e6e6'; x.fillText((this.o.sub || '').slice(0, 52), 60, 222); x.shadowBlur = 0;
    const rt = this.rt, d = rt.total * this.f, q = rt.at(d), s = this.sample(d), it = [['Distancia', nf(d / 1000, 1), 'km'], ['Desnivel', nf(q.up), 'm'], ['Pendiente', nf(rt.gradeAt(d), 1), '%']];
    if (s) it.push(['Velocidad', nf((s.v || 0) * 3.6, 1), 'km/h'], ['Potencia', nf(s.p || 0), 'W'], s.h ? ['Pulso', nf(s.h), 'ppm'] : ['Tiempo', hms(s.i), '']); else it.push(['Altitud', nf(q.ele), 'm']);
    const cols = 3, cw = (W - 120) / cols; it.forEach(([a, b, u], i) => { const X = 60 + (i % cols) * cw, Y = H - 560 + Math.floor(i / cols) * 170; x.font = '600 30px Barlow,sans-serif'; x.fillStyle = '#cfcfcf'; x.fillText(a, X, Y); x.font = '700 92px "Barlow Condensed",sans-serif'; x.fillStyle = i ? '#fff' : '#ffd60a'; x.fillText(b, X, Y + 88); const bw = x.measureText(b).width; x.font = '700 38px "Barlow Condensed",sans-serif'; x.fillStyle = '#cfcfcf'; x.fillText(u, X + bw + 8, Y + 88); });
    { const pv = this.q('.vp'); x.drawImage(pv, 60, H - 230, W - 120, 150); }
    x.font = '700 40px "Barlow Condensed",sans-serif'; x.fillStyle = '#ffd60a'; x.textAlign = 'right'; x.fillText('Cota', W - 60, H - 40); x.textAlign = 'left';
    const intro = t < 2.6 ? 1 - smooth(clamp((t - 1.3) / 1.3, 0, 1)) : 0, outro = this.endAt ? smooth(clamp((performance.now() - this.endAt) / 1200, 0, 1)) : 0, a = Math.max(intro, outro); // entrada y salida con el logo
    if (a > 0) { x.fillStyle = `rgba(0,0,0,${a})`; x.fillRect(0, 0, W, H); const la = outro ? outro : clamp(t / .5, 0, 1) * (1 - smooth(clamp((t - 1.1) / 1.1, 0, 1))), sc = 1 + (outro ? 0 : t * .04);
      x.globalAlpha = la; if (this.logo) { const L = 360 * sc; x.drawImage(this.logo, (W - L) / 2, H / 2 - L / 2 - 90, L, L); } x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = `700 ${Math.round(120 * sc)}px "Barlow Condensed",sans-serif`; x.fillText('Cota', W / 2, H / 2 + 220);
      if (outro) { x.font = '600 44px Barlow,sans-serif'; x.fillStyle = '#ffd60a'; x.fillText(`${nf(rt.total / 1000, 1)} km · ${nf(rt.gain)} m de desnivel`, W / 2, H / 2 + 300); } x.textAlign = 'left'; x.globalAlpha = 1; }
    if (end && performance.now() - this.endAt < 2500) requestAnimationFrame(() => this.paint9(true)); else if (end) this.endAt = 0;
  }
  async preload() {
    const m = this.map, n = 16; for (let i = 0; i <= n && this.alive; i++) { this.say(`Preparando el vídeo, ${Math.round(i / n * 100)} %`); this.cb = null; m.jumpTo(this.chase(this.N * i / n, 1)); await new Promise(ok => { const t = setTimeout(ok, 2000); m.once('idle', () => { clearTimeout(t); ok(); }); }); }
    m.jumpTo(this.ov); await new Promise(ok => { const t = setTimeout(ok, 2500); m.once('idle', () => { clearTimeout(t); ok(); }); }); this.say(''); this.paused = false;
  }
  paint() { // fotograma del vídeo: mapa, título, datos y perfil
    const c = this.rc, x = c.getContext('2d'), w = c.width, h = c.height, s = w / Math.max(1, this.el.clientWidth); x.drawImage(this.map.getCanvas(), 0, 0, w, h);
    const g = x.createLinearGradient(0, h * .62, 0, h); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.45, 'rgba(0,0,0,.7)'); g.addColorStop(1, 'rgba(0,0,0,.85)'); x.fillStyle = g; x.fillRect(0, h * .62, w, h * .38);
    x.textBaseline = 'alphabetic'; x.shadowColor = 'rgba(0,0,0,.8)'; x.shadowBlur = 12 * s; x.fillStyle = '#fff'; x.font = `700 ${Math.round(Math.min(64 * s, w / 16))}px "Barlow Condensed",sans-serif`;
    if (!this.q('.vt').classList.contains('in') || this.done) { x.fillText(this.o.name, 26 * s, 70 * s); x.font = `500 ${Math.round(18 * s)}px Barlow,sans-serif`; x.fillText(this.o.sub || '', 26 * s, 100 * s); }
    x.shadowBlur = 0; { const er0 = this.el.getBoundingClientRect(); for (const e of this.el.querySelectorAll('.vflag,.vyo')) { const r = e.getBoundingClientRect(), cx = (r.left + r.width / 2 - er0.left) * s, cy = (r.top + r.height / 2 - er0.top) * s; x.beginPath(); x.arc(cx, cy, r.width / 2 * s, 0, 7); x.fillStyle = getComputedStyle(e).backgroundColor; x.fill(); x.lineWidth = 3 * s; x.strokeStyle = e.classList.contains('vyo') ? '#000' : '#fff'; x.stroke(); } }
    const pv = this.q('.vp'), pr = pv.getBoundingClientRect(), er = this.el.getBoundingClientRect();
    x.drawImage(pv, (pr.left - er.left) * s, (pr.top - er.top) * s, pr.width * s, pr.height * s);
    const it = this.now?.it || []; let X = 26 * s; const Y = (pr.top - er.top) * s - 14 * s;
    for (const [a, b, u] of it) { x.font = `600 ${Math.round(13 * s)}px Barlow,sans-serif`; x.fillStyle = '#cfcfcf'; x.fillText(a, X, Y - 40 * s); x.font = `700 ${Math.round(40 * s)}px "Barlow Condensed",sans-serif`; x.fillStyle = '#fff'; x.fillText(b, X, Y); const bw = x.measureText(b).width; x.font = `700 ${Math.round(20 * s)}px "Barlow Condensed",sans-serif`; x.fillStyle = '#cfcfcf'; x.fillText(u, X + bw + 4 * s, Y); X += Math.max(bw + x.measureText(u).width + 40 * s, 110 * s); }
    if (this.done) { x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = `700 ${Math.round(48 * s)}px "Barlow Condensed",sans-serif`; x.fillText(this.o.name, w / 2, h / 2 - 20 * s); x.font = `600 ${Math.round(26 * s)}px Barlow,sans-serif`; x.fillText(`${nf(this.rt.total / 1000, 1)} km · ${nf(this.rt.gain)} m`, w / 2, h / 2 + 26 * s); x.textAlign = 'left'; }
    x.font = `600 ${Math.round(14 * s)}px Barlow,sans-serif`; x.fillStyle = '#ffd60a'; x.textAlign = 'right'; x.fillText('Cota', w - 20 * s, h - 14 * s); x.textAlign = 'left';
  }
  say(t, ms) { let e = this.q('.vmsg'); if (!t) { e?.remove(); return; } if (!e) { e = document.createElement('div'); e.className = 'vmsg'; e.setAttribute('role', 'status'); this.el.append(e); } e.textContent = t; if (ms) setTimeout(() => e.remove(), ms); }
  close() { if (this.rec) this.stopRec(); this.alive = false; removeEventListener('keydown', this.key); removeEventListener('resize', this.rz); try { this.map.remove(); } catch {} this.el.remove(); this.o.onClose?.(); }
}
root.Vuelo = Vuelo;
})(typeof self !== 'undefined' ? self : globalThis);
