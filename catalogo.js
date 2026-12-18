/* Catálogo de rutas de España: el servidor traza cada ruta de rutas-espana-lista.js por carretera para bici
   (Valhalla, con OpenStreetMap y altitudes), la guarda en la carpeta de datos y la sirve como /rutas-espana.js.
   Se hace una sola vez, poco a poco para no saturar el servicio; si cambian los puntos de una ruta, se repite. */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const Core = require('./core.js'), LISTA = require('./rutas-espana-lista.js');
const CREDIT = 'Trazado © colaboradores de OpenStreetMap. Altitud aproximada.';

module.exports = function catalogo({ dir, traza, version, log = console.log }) {
  const file = path.join(dir, 'catalogo-espana.json'), out = path.join(dir, 'rutas-espana.js');
  let C = {}; try { C = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const fits = (r, s) => s.km > r[3] * .6 && s.km < r[3] * 1.5 && s.up < Math.max(r[4] * 1.6, r[4] + 250) && s.up > Math.min(r[4] * .5, r[4] - 150);
  const tries = {}, hash = r => crypto.createHash('sha1').update(JSON.stringify(r[2])).digest('hex').slice(0, 12);
  const write = () => {
    fs.mkdirSync(dir, { recursive: true }); const t = file + '.tmp'; fs.writeFileSync(t, JSON.stringify(C)); fs.renameSync(t, file);
    const rutas = LISTA.filter(r => C[r[0]] && C[r[0]].h === hash(r) && fits(r, C[r[0]])).map(r => ({ id: r[0], name: r[1], v: 0, p: C[r[0]].p }));
    const s = '// Generado por el servidor a partir de rutas-espana-lista.js\nself.COTA_RUTAS_ES=' + JSON.stringify({ credit: CREDIT, rutas }) + ';\n';
    if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== s) { fs.writeFileSync(out + '.tmp', s); fs.renameSync(out + '.tmp', out); }
  };
  /* Puntos cada 60 m como mínimo (100 m en rutas largas), coordenadas a 5 decimales */
  const thin = (p, gap) => { const o = [p[0]]; let acc = 0; for (let i = 1; i < p.length; i++) { acc += Core.haversine(p[i - 1], p[i]); if (acc >= gap || i === p.length - 1) { o.push(p[i]); acc = 0; } } return o.map(q => [+q[0].toFixed(5), +q[1].toFixed(5), Math.round(q[2] * 10) / 10]); };
  const stats = p => { let d = 0, up = 0; const e = p.map((q, i) => (p[Math.max(0, i - 1)][2] + q[2] + p[Math.min(p.length - 1, i + 1)][2]) / 3); for (let i = 1; i < p.length; i++) { d += Core.haversine(p[i - 1], p[i]); if (e[i] > e[i - 1]) up += e[i] - e[i - 1]; } return { km: Math.round(d / 100) / 10, up: Math.round(up) }; };
  async function trace(r) {
    const loc = r[2].map((c, i) => ({ lat: c[0], lon: c[1], type: i === 0 || i === r[2].length - 1 ? 'break' : 'through', radius: 150 }));
    const q = { locations: loc, costing: 'bicycle', costing_options: { bicycle: { bicycle_type: 'Road', use_roads: .9, use_hills: .5, avoid_bad_surfaces: .9 } }, directions_type: 'none', elevation_interval: 30 };
    const res = await fetch(traza + encodeURIComponent(JSON.stringify(q)), { headers: { 'user-agent': `Cota/${version} (catalogo de rutas)` }, signal: AbortSignal.timeout(60000) });
    const j = await res.json(); if (!j.trip) throw new Error(j.error || 'sin trazado');
    let p = []; for (const leg of j.trip.legs) { const a = Core.legPoints(leg); p = p.concat(p.length ? a.slice(1) : a); }
    if (p.length < 2 || p.some(q => !Number.isFinite(q[2]))) throw new Error('sin altitudes');
    const first = stats(p); p = thin(p, first.km > 80 ? 100 : 60); const s = stats(p);
    return { h: hash(r), p, km: s.km, up: s.up, at: Date.now() };
  }
  let busy = false;
  async function run() {
    if (busy) return; busy = true;
    try {
      for (const r of LISTA) {
        if (C[r[0]] && C[r[0]].h === hash(r)) continue;
        if ((tries[r[0]] = (tries[r[0]] || 0) + 1) > 4) continue;
        try { C[r[0]] = await trace(r); const c = C[r[0]]; log(`Ruta ${r[1]}: ${c.km} km, ${c.up} m${fits(r, c) ? '' : ' (no cuadra con lo esperado; no se muestra)'}`); write(); }
        catch (e) { log(`Ruta ${r[1]}: no se ha podido trazar (${e.message}). Se reintentará.`); }
        await new Promise(ok => setTimeout(ok, 2500));
      }
    } finally { busy = false; }
  }
  write();
  if (process.env.COTA_CATALOGO !== '0') { setTimeout(run, 5000); setInterval(run, 15 * 60000).unref(); }
  return {
    file: out,
    status: () => LISTA.map(r => { const c = C[r[0]]; return { id: r[0], name: r[1], esperado: [r[3], r[4]], km: c?.km, up: c?.up, ok: !!c && fits(r, c), al_dia: c?.h === hash(r) }; })
  };
};
