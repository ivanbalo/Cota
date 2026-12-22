/* Cota sin conexión: guarda la aplicación y las rutas para abrirla sin internet, y las fotos aéreas que ya has visto.
   Con conexión siempre se pide la versión nueva primero, así las actualizaciones llegan enseguida. */
'use strict';
const APP = 'cota-app-3', TILES = 'cota-teselas-2', MAXT = 80; // las fotos de otros sitios cuentan como unos 7 MB cada una en el espacio del navegador: se guardan pocas
const CORE = ['/', '/app.js', '/core.js', '/app.css', '/leaflet.js', '/leaflet.css', '/music.js', '/planes.js', '/vuelo.js', '/spotify.js', '/imagen.js', '/zonas.js', '/rutas-asturias.js', '/rutas-espana.js', '/ruta-ejemplo.js', '/mapa.js', '/manifest.webmanifest', '/manual',
  '/fuentes/barlow-latin-400-normal.woff2', '/fuentes/barlow-latin-500-normal.woff2', '/fuentes/barlow-latin-600-normal.woff2', '/fuentes/barlow-condensed-latin-600-normal.woff2', '/fuentes/barlow-condensed-latin-700-normal.woff2', '/icono-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(APP).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== APP && n !== TILES).map(n => caches.delete(n)))).then(() => self.clients.claim())); });
const TILE = /(^|\.)ign\.es$|arcgisonline\.com$|elevation-tiles-prod|tile\.openstreetmap\.org$/;
let trimming = false;
async function trim() { if (trimming) return; trimming = true; try { const c = await caches.open(TILES), k = await c.keys(); for (let i = 0; i < k.length - MAXT; i++) await c.delete(k[i]); } finally { trimming = false; } }
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return; const u = new URL(r.url);
  if (u.origin !== location.origin) {
    if (!TILE.test(u.hostname) && !TILE.test(u.pathname) || /ign-base/.test(u.pathname)) return; // los nombres del mapa no se guardan
    e.respondWith(caches.open(TILES).then(async c => { const hit = await c.match(r); if (hit) return hit; const res = await fetch(r); if (res.ok || res.type === 'opaque') { c.put(r, res.clone()).then(trim).catch(() => {}); } return res; }));
    return;
  }
  if (/^\/(api|strava|spotify|tv)(\/|$)/.test(u.pathname) || u.pathname === '/sw.js') return; // datos y TV, siempre en directo
  e.respondWith((async () => {
    const c = await caches.open(APP);
    try { const res = await Promise.race([fetch(r), new Promise((_, ko) => setTimeout(() => ko(new Error('lento')), 6000))]); if (res.ok && res.type === 'basic') c.put(u.pathname === '/' || r.mode === 'navigate' && u.pathname === '/' ? '/' : r, res.clone()).catch(() => {}); return res; }
    catch (err) { const hit = await c.match(r, { ignoreSearch: true }) || (r.mode === 'navigate' ? await c.match('/') : null); if (hit) return hit; throw err; }
  })());
});
