/* Editor de rutas: se tocan puntos en el mapa y el trazado va por la carretera, con su altitud. */
(() => {
'use strict';
const { C, $, cfg, PREVIEW, IGN, ask, toast, home, put, del, uid, facts, profile, ctx2, clearFilters } = self.COTA_APP;
const MK = { map: null, w: [], undo: [], legs: new Map(), line: null, marks: [], edit: null, run: 0, pts: null, sat: false, dirty: false };
const MODES = { road: { bicycle_type: 'Road', use_hills: .5, use_roads: .9 }, path: { bicycle_type: 'Hybrid', use_hills: .5, use_roads: .2 } };
const mkKey = (a, b) => `${$('mkMode').value}|${a}|${b}`;
const mkSay = (t, bad) => { $('mkSt').textContent = t; $('mkSt').classList.toggle('err', !!bad); };
/* Primero pregunta el navegador; si no puede, lo intenta el servidor de Cota. */
async function mkAsk(kind, q) {
  const url = (kind === 'lugar' ? 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=es&q=' : 'https://valhalla1.openstreetmap.de/route?json=') + encodeURIComponent(q); let j = null;
  try { const r = await fetch(url, { signal: AbortSignal.timeout(12000) }); if (r.status < 500 && r.status !== 429) j = await r.json(); } catch {}
  if (!j) { let r; try { r = await fetch(`/api/mapa?t=${kind}&q=${encodeURIComponent(q)}`); j = await r.json(); } catch { throw new Error('No hay conexión con el servicio de mapas.'); } if (!r.ok) throw new Error(j.error || 'El servicio de mapas no responde.'); }
  return j;
}
async function mkLeg(a, b) {
  const k = mkKey(a, b); if (MK.legs.has(k)) return MK.legs.get(k);
  const p = c => ({ lat: c[0], lon: c[1] }), j = await mkAsk('trazado', JSON.stringify({ locations: [p(a), p(b)], costing: 'bicycle', costing_options: { bicycle: MODES[$('mkMode').value] }, directions_type: 'none', elevation_interval: 60 }));
  if (!j.trip) throw new Error(j.error_code === 171 ? 'No hay ninguna carretera cerca de ese punto.' : j.error_code === 154 ? 'Esos dos puntos están demasiado lejos.' : 'No hay camino entre esos dos puntos.');
  const q = C.legPoints(j.trip.legs[0]); MK.legs.set(k, q); return q;
}
const mkSnap = () => { MK.undo.push(JSON.stringify(MK.w)); if (MK.undo.length > 60) MK.undo.shift(); MK.dirty = true; };
function mkMarks() {
  for (const m of MK.marks) m.remove(); const n = MK.w.length;
  MK.marks = MK.w.map((c, i) => {
    const m = L.marker(c, { draggable: true, keyboard: false, title: 'Arrastra para mover. Toca para quitar.', icon: L.divIcon({ className: 'wp' + (i ? i === n - 1 ? ' z' : '' : ' a'), html: String(i + 1) }) }).addTo(MK.map);
    m.on('dragend', () => { mkSnap(); const q = m.getLatLng(); MK.w[i] = mkC(q); mkDraw(); }); m.on('click', () => { mkSnap(); MK.w.splice(i, 1); mkDraw(); }); return m;
  });
}
const mkC = q => [+q.lat.toFixed(5), +q.wrap().lng.toFixed(5)];
/* Calcula solo los tramos que faltan. Si mientras tanto hay otro cambio, este cálculo se abandona. */
async function mkDraw() {
  const run = ++MK.run; mkMarks(); $('mkSave').disabled = true; const w = MK.w, legs = []; MK.pts = null;
  try {
    for (let i = 1; i < w.length; i++) { if (!MK.legs.has(mkKey(w[i - 1], w[i]))) mkSay('Calculando el trazado'); legs.push(await mkLeg(w[i - 1], w[i])); if (run !== MK.run) return; mkLine(legs); }
  } catch (e) { if (run !== MK.run) return; if (MK.mode && MK.mode !== $('mkMode').value) { $('mkMode').value = MK.mode; await mkDraw(); return mkSay('Con ese tipo de vía no hay camino entre todos los puntos.', true); } const was = MK.undo.pop(); MK.w = was ? JSON.parse(was) : []; await mkDraw(); return mkSay(e.message, true); }
  if (run !== MK.run) return; mkLine(legs); MK.mode = $('mkMode').value;
  if (w.length > 1) MK.pts = legs.flatMap((l, i) => i ? l.slice(1) : l); mkStats();
}
function mkLine(legs) {
  for (const l of MK.line || []) l.remove(); MK.line = [];
  legs.forEach((l, i) => { const p = l.map(q => [q[0], q[1]]); MK.line.push(L.polyline(p, { color: '#000', weight: 9, opacity: .55, interactive: false }).addTo(MK.map)); const y = L.polyline(p, { color: '#ffd60a', weight: 5 }).addTo(MK.map); y.on('click', e => { L.DomEvent.stop(e); mkSnap(); MK.w.splice(i + 1, 0, mkC(e.latlng)); mkDraw(); }); MK.line.push(y); });
}
function mkStats() {
  for (const b of ['mkBack', 'mkLoop', 'mkRev']) $(b).disabled = MK.w.length < 2; $('mkUndo').disabled = !MK.undo.length;
  const [x, w, h] = ctx2($('mkCv')); let rt = null; if (MK.pts) try { rt = C.buildRoute(MK.pts, cfg); } catch {}
  $('mkF').innerHTML = rt ? facts(rt) : ''; $('mkF').hidden = $('mkCv').hidden = !rt; $('mkSave').disabled = !rt || rt.total < 500;
  if (rt) { const [x2, w2, h2] = ctx2($('mkCv')); profile(x2, w2, 0, h2, rt, 0, rt.total, 80); }
  mkSay(!MK.w.length ? 'Toca el mapa para poner la salida.' : MK.w.length < 2 ? 'Toca el siguiente punto. El trazado irá por la carretera.' : rt && rt.total < 500 ? 'Es demasiado corta. Añade más puntos.' : 'Toca para seguir, arrastra un punto para moverlo o tócalo para quitarlo.');
}
async function mkOpen(r) {
  if (PREVIEW) return toast('Las rutas se crean en la versión instalada. La vista previa no puede cargar mapas.');
  MK.edit = r || null; MK.w = r ? r.mk.w.map(c => [...c]) : []; MK.undo = []; MK.dirty = false; MK.mode = $('mkMode').value = r ? r.mk.mode : 'road'; $('mkName').value = r ? r.name : ''; $('mkQ').value = '';
  scrollTo(0, 0); $('home').hidden = true; $('mk').hidden = false;
  if (!MK.map) {
    MK.map = L.map('mkMap', { zoomControl: false, doubleClickZoom: false }); L.control.zoom({ position: 'topright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(MK.map);
    MK.osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© colaboradores de OpenStreetMap' }); MK.ign = L.tileLayer(IGN, { maxZoom: 19, minZoom: 5, attribution: 'PNOA, © Instituto Geográfico Nacional de España' }); MK.osm.addTo(MK.map);
    MK.map.on('click', e => { mkSnap(); MK.w.push(mkC(e.latlng)); mkDraw(); });
    MK.map.on('moveend', () => { const c = MK.map.getCenter(); try { localStorage.setItem('cota-mapa', JSON.stringify([c.lat, c.lng, MK.map.getZoom()])); } catch {} });
  }
  MK.map.invalidateSize(); let v = null; try { v = JSON.parse(localStorage.getItem('cota-mapa')); } catch {}
  if (r) MK.map.fitBounds(r.pts.filter(p => p).map(p => [p[0], p[1]]), { padding: [40, 40] }); else MK.map.setView(v ? [v[0], v[1]] : [43.2, -5.75], v ? v[2] : 11);
  mkDraw();
}
function mkClose() { MK.run++; $('mk').hidden = true; home(); }
$('bMk').onclick = () => mkOpen();
$('mkX').onclick = async () => { if (MK.dirty && MK.w.length > 1 && !await ask('¿Salir sin guardar la ruta?')) return; mkClose(); };
$('mkUndo').onclick = () => { const q = MK.undo.pop(); if (q) { MK.w = JSON.parse(q); mkDraw(); } };
$('mkRev').onclick = () => { mkSnap(); MK.w.reverse(); mkDraw(); };
$('mkLoop').onclick = () => { mkSnap(); MK.w.push([...MK.w[0]]); mkDraw(); };
$('mkBack').onclick = () => { // la vuelta va por el mismo sitio, aunque haya tramos de sentido único
  if (!MK.pts) return; mkSnap(); const w = MK.w; for (let i = 1; i < w.length; i++) { const k = mkKey(w[i], w[i - 1]), a = MK.legs.get(mkKey(w[i - 1], w[i])); if (a) MK.legs.set(k, [...a].reverse()); } MK.w = w.concat(w.slice(0, -1).reverse().map(c => [...c])); mkDraw(); };
$('mkMode').onchange = () => { MK.dirty = true; mkDraw(); };
$('mkLay').onclick = () => { MK.sat = !MK.sat; MK.map.removeLayer(MK.sat ? MK.osm : MK.ign); (MK.sat ? MK.ign : MK.osm).addTo(MK.map); $('mkLay').textContent = MK.sat ? 'Mapa' : 'Satélite'; };
$('mkGo').onsubmit = async e => { e.preventDefault(); const q = $('mkQ').value.trim(); if (!q) return; try { const j = await mkAsk('lugar', q); if (!j.length) return mkSay(`No encuentro «${q}».`, true); MK.map.setView([+j[0].lat, +j[0].lon], 14); $('mkQ').blur(); } catch (x) { mkSay(x.message, true); } };
$('mkSave').onclick = async () => {
  if (!MK.pts) return; const n = $('mkName').value.trim(); if (!n) { mkSay('Ponle un nombre a la ruta.', true); return $('mkName').focus(); }
  // al editar se guarda como ruta nueva: las marcas de la anterior ya no se podrían comparar
  const old = MK.edit, r = { id: uid(), name: n, credit: 'Trazado © colaboradores de OpenStreetMap. Altitud aproximada.', created: old ? old.created : Date.now(), pts: MK.pts, mk: { w: MK.w, mode: $('mkMode').value } };
  await put('routes', r); if (old) await del('routes', old.id); MK.dirty = false; clearFilters(); mkClose(); toast(old ? 'Ruta actualizada.' : 'Ruta guardada.');
};
addEventListener('resize', () => { if (!$('mk').hidden) mkStats(); });
self.mkOpen = mkOpen; self.COTA_MK = MK;
})();
