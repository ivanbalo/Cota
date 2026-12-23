{
'use strict';
const C = Core, $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (x, d = 0) => x.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
const hms = s => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const PREVIEW = !!self.COTA_PREVIEW;
let SRV = { web: false, mail: false, invite: false }; // qué servidor hay detrás: este ordenador o uno en internet
const noSrv = () => SRV.casa ? 'No hay conexión con Cota. Comprueba que sigue encendido el ordenador donde está.' : SRV.web ? 'No hay conexión con Cota. Comprueba internet y prueba de nuevo.' : 'No se encuentra el servidor de Cota. Vuelve a abrir «iniciar» y deja abierta la ventana negra.';
let toastT; const toast = m => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, 5000); };

/* Ventana de pregunta. Con «no» sale un tercer botón, y entonces responde 'ok', 'no' o '' */
const askBtns = (ok = 'Aceptar', no = '', cancel = 'Cancelar') => { $('askY').textContent = ok; $('askN').textContent = no; $('askN').hidden = !no; $('askC').textContent = cancel; $('askC').hidden = !cancel; };
const askText = (t, v = '') => new Promise(ok => { const d = $('dAsk'), i = $('askI'); askBtns(); $('askT').textContent = t; i.hidden = false; i.value = v; d.returnValue = ''; d.onclose = () => { i.hidden = true; ok(d.returnValue === 'ok' ? i.value.trim() : null); }; d.showModal(); i.focus(); i.select(); });
const ask3 = (t, y, no, cancel) => new Promise(ok => { const d = $('dAsk'); askBtns(y, no, cancel); $('askI').hidden = true; $('askT').textContent = t; d.returnValue = ''; d.onclose = () => ok(d.returnValue); if (!d.open) d.showModal(); });
const ask = (t, y) => ask3(t, y).then(v => v === 'ok');

/* ---------- Ajustes y almacenamiento ---------- */
const cfg = { pwUnit: 'w', cdown: true, pwClase: false, pwMusic: '', segs: [], tvLay: 'clasico', celeb: true, live3d: false, rider: 75, bike: 8, smooth: 'media', maxGrade: 20, difficulty: 100, ftp: 0, gkey: '', auto: false, music: false, vol: 70, genre: 'sorpresa', tvSound: false, spTv: true, tvWait: true, tvNews: true, coast: false, drive: null, alias: '', color: '', rankOn: true, mailWeek: true, fcMax: 0, fcRep: 0, prof: { win: 2000, col: 'pend', km: true, rivals: true, ex: 1 }, program: null, ftpLog: [] };
let user = null;
let saveT, saveK = new Set(); const saveCfg = only => { // los ajustes van con la cuenta. Con «only» se envía solo ese, para no pisar lo cambiado en otro aparato
  for (const k of only ? [only] : Object.keys(cfg)) saveK.add(k);
  try { localStorage.setItem('cota-' + user.id, JSON.stringify(cfg)); } catch {}
  if (!PREVIEW) { clearTimeout(saveT); saveT = setTimeout(() => { const ks = [...saveK], o = Object.fromEntries(ks.map(k => [k, cfg[k]])); saveK.clear(); fetch('/api/settings', { method: 'POST', body: JSON.stringify(o) }).then(r => { if (!r.ok) throw 0; }).catch(() => { for (const k of ks) saveK.add(k); try { localStorage.setItem('cota-cfgp-' + user.id, JSON.stringify([...saveK])); } catch {} offUi(true); }); }, 400); }
};
const openDb = name => new Promise((ok, ko) => { const r = indexedDB.open(name, 2); r.onupgradeneeded = () => { for (const n of ['routes', 'rides', 'plans']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
let dbP = null;
const db = async (store, fn, mode = 'readonly') => { const d = await dbP; return new Promise((ok, ko) => { const t = d.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => ok(q && q.result); t.onerror = () => ko(t.error); t.onabort = () => ko(t.error); }); };
const all = s => db(s, o => o.getAll());
/* Todo se guarda en el navegador y, además, se copia al disco a través del servidor. */
const seenKey = () => 'cota-t-' + user.id, seen = () => { try { return JSON.parse(localStorage.getItem(seenKey())) || {}; } catch { return {}; } }, saw = o => { try { localStorage.setItem(seenKey(), JSON.stringify({ ...seen(), ...o })); } catch {} }; // versión de cada dato que ya está aquí
const disk = (method, st, id, v) => PREVIEW ? null : fetch(`/api/data/${st}/${id}`, { method, body: v && JSON.stringify(v) }).then(async r => { const j = await r.json(); if (!r.ok) { if (r.status === 507) toast(j.error); return log('copia en disco: ' + j.error); } if (j.t) saw({ [st + '/' + id]: j.t }); }).catch(() => { log('copia en disco: sin servidor'); queue(method, st, id); });
/* ---------- Sin conexión ----------
   Lo que no llega al servidor se apunta y se manda al volver internet: datos, ajustes y marcas para el ranking. */
const PK = () => 'cota-pend-' + user.id, pendL = () => { try { return JSON.parse(localStorage.getItem(PK())) || []; } catch { return []; } }, pendS = q => { try { localStorage.setItem(PK(), JSON.stringify(q.slice(-800))); } catch {} };
function queue(m, st, id) { if (!user) return; pendS(pendL().filter(x => !(x[1] === st && x[2] === id)).concat([[m, st, id]])); offUi(true); }
let OFF = false, flushing = false;
function offUi(v) { if (v != null) OFF = v; $('off').hidden = !OFF && navigator.onLine !== false; }
async function flush() {
  if (!user || PREVIEW || flushing) return; flushing = true;
  try {
    const q = pendL(), rest = []; let ok = true;
    for (const x of q) { const [m, st, id] = x; if (!ok) { rest.push(x); continue; }
      try { if (st === 'rank') { const b = (await db('rides', o => o.get(id)))?.rankQ; if (b) { const r = await fetch('/api/ranking', { method: 'POST', body: JSON.stringify(b) }); if (r.status >= 500) throw 0; const v = await db('rides', o => o.get(id)); if (v && r.ok) { v.rank = await r.json(); delete v.rankQ; await db('rides', o => o.put(v), 'readwrite'); } } continue; }
        const v = m === 'POST' ? await db(st, o => o.get(id)) : null; if (m === 'POST' && !v) continue;
        const r = await fetch(`/api/data/${st}/${id}`, { method: m, body: v ? JSON.stringify(v) : undefined }); if (r.status >= 500) throw 0; if (r.ok) { const j = await r.json(); if (j.t) saw({ [st + '/' + id]: j.t }); } }
      catch { ok = false; rest.push(x); } }
    pendS(rest);
    let ks = []; try { ks = JSON.parse(localStorage.getItem('cota-cfgp-' + user.id)) || []; } catch {}
    if (ok && ks.length) { const r = await fetch('/api/settings', { method: 'POST', body: JSON.stringify(Object.fromEntries(ks.map(k => [k, cfg[k]]))) }).catch(() => null); if (r?.ok) localStorage.removeItem('cota-cfgp-' + user.id); else ok = false; }
    if (ok && OFF) { OFF = false; if (!SRV.version) try { SRV = await (await fetch('/api/version')).json(); } catch {} }
    offUi(!ok);
  } finally { flushing = false; }
}
addEventListener('online', () => setTimeout(flush, 800)); addEventListener('offline', () => offUi()); setInterval(() => { if (OFF || pendL().length) flush(); }, 30000);
const put = async (s, v) => { await db(s, o => o.put(v), 'readwrite'); if (s !== 'rides' || v.state === 'done') disk('POST', s, v.id, v); };
const del = async (s, k) => { await db(s, o => o.delete(k), 'readwrite'); disk('DELETE', s, k); };
const trash = async (s, k) => { const v = await db(s, o => o.get(k)); await db(s, o => o.delete(k), 'readwrite'); await disk('DELETE', s, k, v); }; // a la papelera: 30 días para recuperarlo
async function sync() { // recupera del disco lo que falte aquí y copia al disco lo que falte allí
  if (PREVIEW) return false; const r = await fetch('/api/data'); if (!r.ok) return false; const far = await r.json(), old = seen(), now = {}; let changed = false;
  for (const st of ['routes', 'rides', 'plans']) {
    const here = await all(st), ids = new Set(here.map(x => x.id));
    for (const x of here) if (far.deleted.includes(x.id)) { await db(st, o => o.delete(x.id), 'readwrite'); changed = true; } else if (!far[st].includes(x.id) && (st !== 'rides' || x.state === 'done')) await disk('POST', st, x.id, x);
    for (const id of far[st]) { const k = st + '/' + id, t = far.t?.[k] || 0; if (ids.has(id) && (old[k] == null || old[k] >= t)) { if (old[k] == null) now[k] = t; continue; } const q = await fetch(`/api/data/${st}/${id}`); if (q.ok) { const v = await q.json(); await db(st, o => o.put(v), 'readwrite'); now[k] = t; changed = true; } }
  }
  saw(now); return changed;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
navigator.storage?.persist?.().catch(() => {});

/* ---------- Bluetooth ---------- */
const btLog = [];
const log = (what, b) => { const t = new Date().toISOString().slice(11, 23); btLog.push(t + ' ' + what + (b ? ' ' + [...new Uint8Array(b.buffer || b, b.byteOffset || 0, b.byteLength)].map(x => x.toString(16).padStart(2, '0')).join(' ') : '')); if (btLog.length > 3000) btLog.splice(0, 500); };
const wait = ms => new Promise(r => setTimeout(r, ms));
/* Desarrollo de fábrica para quien no ha elegido otro */
const driveFix = d => { d = d && typeof d === 'object' ? d : {}; return { f: {}, r: {}, ...d, rings: d.rings?.length ? d.rings : [...C.RINGS[0]], cogs: d.cogs?.length ? d.cogs : [...C.CASS[0][1]] }; };
cfg.drive = driveFix();
const live = { p: 0, c: 0, h: null, tBike: 0, tHr: 0, gear: null, gearAt: 0, hist: [], tP: 0, tC: 0, tChg: 0, tC0: 0, key: '', raw: {}, on: false };
function onPower(p, now = Date.now()) { live.p = Math.max(0, p); live.hist.push([now, live.p]); while (live.hist.length && now - live.hist[0][0] > 3000) live.hist.shift(); }

/* Dispositivos recordados por cuenta. Chrome solo deja recuperarlos si Cota se abre con su lanzador (ver openBrowser en server.js). */
const btKey = () => 'cota-bt-' + user.id, btSaved = () => { try { return JSON.parse(localStorage.getItem(btKey())) || {}; } catch { return {}; } };
/* Bluefy (iPhone) rechaza los identificadores cortos y los filtros por nombre: los UUID van siempre completos y allí se enseñan todos los aparatos. */
const UU = n => `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`, FTMS = UU(0x1826), HRS = UU(0x180d);
const IOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), BLUEFY = () => IOS && !window.COTA_IOS;
const why = e => e instanceof Object ? `${e.name || ''} ${e.message || ''}`.trim() || JSON.stringify(e) : String(e); // Bluefy a veces falla con un simple número
const canRemember = () => !!navigator.bluetooth?.getDevices;
let hinted = false;
class Device { // conexión con reintento automático
  constructor(opts, setup, changed, key) { Object.assign(this, { key, opts, setup, changed, dev: null, ok: false, want: false, text: 'Sin conectar' }); }
  set(text, ok) { this.text = text; this.ok = ok; this.changed(); }
  async pick() {
    const all = { acceptAllDevices: true, optionalServices: this.opts.optionalServices }, t0 = Date.now(); let dev;
    try { dev = await navigator.bluetooth.requestDevice(BLUEFY() ? all : this.opts); }
    catch (e) { log('elegir: ' + why(e)); if (!IOS || e?.name === 'CotaError' || Date.now() - t0 > 1000) throw e; dev = await navigator.bluetooth.requestDevice(all); } // rechazada sin llegar a enseñar la lista
    if (!dev) throw new DOMException('', 'NotFoundError');
    if (this.dev && this.dev !== dev) { this.want = false; this.dev.gatt.disconnect(); }
    this.seek?.abort(); this.attach(dev);
    this.set('Conectando con ' + (dev.name || 'el dispositivo'), false);
    try { for (let i = 1; ; i++) try { await Promise.race([this.link(), wait(30000).then(() => { throw new Error('La bici o el reloj no han respondido a tiempo. Acércate y prueba de nuevo.'); })]); break; } catch (e) { log('intento ' + i + ': ' + why(e)); if (e?.why === 'noHr' || i >= (this.tries || 1)) throw e; await wait(900); } } catch (e) { this.want = false; try { dev.gatt.disconnect(); } catch {} this.set('Sin conectar', false); throw e; }
    try { localStorage.setItem(btKey(), JSON.stringify({ ...btSaved(), [this.key]: { id: dev.id || '', name: dev.name || '' } })); } catch {}
    if (!canRemember() && !hinted) { hinted = true; setTimeout(() => toast(SRV.web ? 'Conectado. Este navegador te pedirá elegir el aparato cada vez.' : 'Para que se conecte sola la próxima vez, abre Cota con «iniciar».'), 1500); }
  }
  attach(dev) {
    this.dev = dev; this.want = true;
    if (!dev._cota) { dev._cota = true; dev.addEventListener('gattserverdisconnected', () => { log(dev.name + ' desconectado'); if (this.dev !== dev) return; const was = this.ok; this.ok = false; if (!was) return; if (this.want) this.retry(); else this.set('Sin conectar', false); }); }
  }
  /* Al entrar: espera a que el aparato recordado dé señales y se conecta, sin preguntar. Sigue intentándolo hasta que aparece o se cancela. */
  async auto() {
    const m = btSaved()[this.key]; if (!m || !canRemember() || this.want) return;
    const list = await navigator.bluetooth.getDevices().catch(() => []), dev = list.find(d => d.id === m.id) || list.find(d => m.name && d.name === m.name);
    if (!dev || this.want) return log(m.name + ': Chrome no lo recuerda');
    this.attach(dev); const ac = this.seek = new AbortController();
    for (let i = 1; this.want && !this.ok && !ac.signal.aborted; i++) {
      this.set('Buscando ' + (dev.name || 'el dispositivo'), false); const near = await this.nearby(dev, ac.signal, 15000);
      if (!this.want || ac.signal.aborted) return; if (!near && i % 3) continue;
      try { await Promise.race([this.link(), wait(20000).then(() => { throw new Error('sin respuesta'); })]); } catch (e) { log('automático: ' + e.message); if (ac.signal.aborted) return; try { dev.gatt.disconnect(); } catch {} this.ok = false; await wait(2000); }
    }
  }
  async nearby(dev, stop, ms) {
    if (!dev.watchAdvertisements) { await wait(4000); return true; } const ac = new AbortController(), end = () => ac.abort(); stop.addEventListener('abort', end); let hit = false;
    const seen = new Promise(ok => { dev.addEventListener('advertisementreceived', () => { hit = true; ok(); }, { once: true, signal: ac.signal }); ac.signal.addEventListener('abort', ok); });
    try { await dev.watchAdvertisements({ signal: ac.signal }); await Promise.race([seen, wait(ms)]); } catch (e) { if (!stop.aborted) { log('escucha: ' + e.message); await wait(4000); hit = true; } }
    ac.abort(); stop.removeEventListener('abort', end); return hit;
  }
  async link() { const s = await this.dev.gatt.connect(); await this.setup(s, this.dev); if (this.dev.gatt.connected === false) throw new Error('La conexión se ha cortado.'); this.set(this.dev.name || 'Conectado', true); }
  async retry() { // solo tras una conexión que ya funcionaba
    if (this.retrying) return; this.retrying = true;
    for (let i = 0; this.want && !this.ok; i++) { this.set('Conexión perdida, reconectando', false); await wait(Math.min(1000 * (i + 1), 8000)); if (!this.want) break; try { await this.link(); } catch (e) { log('reintento: ' + e.message); try { this.dev.gatt.disconnect(); } catch {} } }
    this.retrying = false;
  }
  stop() { this.seek?.abort(); this.want = false; this.ok = false; if (this.dev) this.dev.gatt.disconnect(); this.set('Sin conectar', false); }
}

/* Control de la SB20: servicio propio de Stages; si no está, FTMS estándar. */
const ctl = { mode: '', busy: false, next: null, confirmed: null, waiter: null, scaling: null, fails: 0 };
const write = (ch, b) => ch.properties?.write !== false || !ch.writeValueWithoutResponse ? (ch.writeValueWithResponse ? ch.writeValueWithResponse(b) : ch.writeValue(b)) : ch.writeValueWithoutResponse(b);
async function request(b, op, ms = 2000) { // una petición cada vez, como exige la bici
  const ch = ctl.ch; let timer;
  const p = new Promise((ok, ko) => { ctl.waiter = { op, ok, ko }; timer = setTimeout(() => ko(new Error('La bici no ha respondido.')), ms); });
  p.catch(() => {});
  try { log('>', b); await write(ch, b); return await p; } finally { clearTimeout(timer); ctl.waiter = null; }
}
function onStages(v) {
  log('<', v); const m = C.stages.parse(v);
  if (m.gear) gearSet(C.gearOf(m.gear), true);
  if (m.scaling != null) ctl.scaling = m.scaling;
  const w = ctl.waiter; if (w && (!m.event || m.gear) && m.op === w.op) m.error != null ? w.ko(new Error('La bici ha rechazado la orden.')) : w.ok(m);
}
/* ---------- Marchas ----------
   La bici avisa al cambiar. Por si un aviso se pierde, se le pregunta tras pulsar una maneta y cada 5 segundos sin noticias, siempre esperando turno:
   la bici atiende una orden cada vez, y una pregunta a destiempo haría perder un cambio de pendiente. */
function gearSet(g, real) {
  if (!g) return; live.gearAt = Date.now(); live.gear = g;
  if (real) { const ch = C.learnGear(cfg.drive, g), fix = C.fixDrive(cfg.drive, g); if (fix) toast('La bici lleva otro desarrollo. Cota lo ha cambiado en Ajustes.'); if (ch || fix) saveCfg('drive'); }
  gearPaint();
}
/* Como en la app de Stages: líneas para los platos, una separación y líneas para los piñones. La gruesa es la puesta. */
const gearHtml = v => {
  if (!v) return ''; const one = (on, h) => `<i class="${on ? 'on' : ''}" style="height:${h}%"></i>`, col = (a, t) => { const m = Math.max(...a); return a.map(x => one(x === t, Math.round(x / m * 100))).join(''); };
  return v.n ? Array.from({ length: v.of }, (_, i) => one(i + 1 === v.n, Math.round(30 + 70 * (i + 1) / v.of))).join('') : v.rings.length ? col(v.rings, v.ft) + '<u></u>' + col(v.cogs, v.rt) : '';
};
/* Mientras la bici no diga la marcha, se ven las líneas en gris, sin ninguna marcada */
const gearNow = () => live.gear ? C.gearView(live.gear, cfg.drive) : { txt: '', rings: [...cfg.drive.rings].sort((a, b) => a - b), cogs: [...cfg.drive.cogs].sort((a, b) => b - a) };
function gearPaint() {
  const v = gearNow(), h = gearHtml(v), e = $('gear'); e.hidden = !h || !ride;
  if (e._h !== h) { e._h = h; e.innerHTML = h; e.setAttribute('aria-label', live.gear ? 'Marcha puesta: ' + v.txt : 'La bici todavía no ha dicho la marcha'); }
  if ($('dSet').open) gearDlg();
}
function gearPlace() { const p = ride && innerWidth > innerHeight ? $('mid') : $('lft'); if ($('gear').parentNode !== p) p.append($('gear')); }
addEventListener('resize', gearPlace);
async function gearAsk() { if (ctl.mode !== 'stages' || !ctl.ch || ctl.busy || ctl.waiter) return; ctl.busy = true; try { await request(C.stages.gearAsk(), 0x0c, 400); } catch {} ctl.busy = false; if (ctl.next) pushCmd(ctl.next); }
setInterval(() => { if (bike.ok && Date.now() - live.gearAt > 4500) gearAsk(); }, 5000);
/* Desarrollo, dentro de Ajustes */
const sameT = (a, b) => a.length === b.length && a.every(x => b.includes(x));
$('gRing').innerHTML = C.RINGS.map((a, i) => `<option value="${i}">${[...a].reverse().join('/')}</option>`).join('') + '<option value="x">Otros</option>';
$('gCas').innerHTML = C.CASS.map((c, i) => `<option value="${i}">${c[0]}</option>`).join('') + '<option value="x">Otro</option>';
const gearOwn = () => { $('gRingX').hidden = $('gRing').value !== 'x'; $('gCasX').hidden = $('gCas').value !== 'x'; };
for (const i of ['gRing', 'gCas']) $(i).onchange = () => { gearOwn(); gearDlg(); };
function gearDlg() {
  const k = JSON.stringify([cfg.drive.rings, cfg.drive.cogs]); if (gearDlg.k !== k) { gearDlg.k = k; gearFill(); }
  const g = live.gear, pick = gearRead(), v = g && C.gearView(g, { ...cfg.drive, ...pick }); $('gNow').innerHTML = gearHtml(v); $('gNow').hidden = !$('gNow').innerHTML;
  $('gSt').textContent = !bike.ok ? 'Con la bici conectada, aquí verás la marcha puesta.' : !v ? 'La bici todavía no ha enviado la marcha. Cambia una vez. Si tienes abierta la app de Stages, ciérrala.' : v.n ? `${v.txt}. Tu bici está en modo Dream Drive, sin platos ni piñones.` : `Marcha puesta: ${v.txt}. Cambia en la bici y comprueba que coincide.`;
}
function gearFill() {
  const d = cfg.drive, i = C.RINGS.findIndex(a => sameT(a, d.rings)), j = C.CASS.findIndex(c => sameT(c[1], d.cogs));
  $('gRing').value = i < 0 ? 'x' : i; $('gCas').value = j < 0 ? 'x' : j; $('gRingX').value = [...d.rings].sort((a, b) => b - a).join(', '); $('gCasX').value = [...d.cogs].sort((a, b) => a - b).join(', '); gearOwn();
}
/* Lo elegido en Ajustes, o null si lo escrito a mano no vale */
function gearRead() {
  const list = (id, a, b, n) => { const q = [...new Set(($(id).value.match(/\d+/g) || []).map(Number))]; return q.length && q.length <= n && q.every(t => t >= a && t <= b) ? q : null; };
  const rings = $('gRing').value === 'x' ? list('gRingX', 20, 80, 3) : [...C.RINGS[$('gRing').value]], cogs = $('gCas').value === 'x' ? list('gCasX', 8, 60, 14) : [...C.CASS[$('gCas').value][1]];
  return rings && cogs ? { rings, cogs } : null;
}

async function setupBike(server) {
  lastSent = null;
  ctl.mode = ''; ctl.ch = null; ctl.busy = false; ctl.next = null; ctl.confirmed = null; ctl.fails = 0; live.gearAt = 0; live.tP = live.tC = live.tChg = live.tC0 = 0; live.raw = {}; gearPaint();
  const listen = async (svc, id, fn) => { const ch = await svc.getCharacteristic(id); ch.addEventListener('characteristicvaluechanged', e => { const v = e.target?.value || ch.value; if (v) fn(v); }); await ch.startNotifications(); return ch; };
  const ftms = await server.getPrimaryService(FTMS);
  await listen(ftms, UU(0x2ad2), v => { const m = C.parseBikeData(v), now = live.tBike = Date.now(); if (v.byteLength > 1) live.raw[v.getUint16(0, true).toString(16)] = v;
    if (m.cadence != null) { live.c = m.cadence; live.tC = now; if (m.cadence) live.tC0 = now; } if (m.power != null) { onPower(m.power); live.tP = now; }
    if (m.power != null || m.cadence != null) { const k = live.p + '/' + live.c; if (k !== live.key) { live.key = k; live.tChg = now; } } pump(); });
  let st = null; try { st = await server.getPrimaryService(C.stages.SERVICE); } catch { log('sin servicio Stages, uso FTMS'); }
  if (st) try {
    await listen(st, C.stages.RESPONSE, onStages);
    ctl.ch = await st.getCharacteristic(C.stages.REQUEST); ctl.mode = 'stages';
    for (const [b, op] of [[C.stages.hello(), 0], [C.stages.weight(cfg.rider, cfg.bike), 3], [C.stages.gearNotify(), 0x0c], [C.stages.gearAsk(), 0x0c], [C.stages.getScaling(), 5]])
      try { await request(b, op); } catch (e) { log('aviso: ' + e.message); }
    await pushCmd({ k: 'g', v: 0 });
  } catch (e) { ctl.fails++; log('servicio Stages: ' + e.message); }
  if (!st || ctl.fails) try {
    log('control por FTMS'); ctl.mode = ''; ctl.fails = 0;
    ctl.ch = await listen(ftms, UU(0x2ad9), v => { log('<', v); const w = ctl.waiter; if (w && v.byteLength >= 3 && v.getUint8(0) === 0x80 && v.getUint8(1) === w.op) v.getUint8(2) === 1 ? w.ok({}) : w.ko(new Error('La bici ha rechazado la orden.')); });
    await request(Uint8Array.of(0), 0); ctl.mode = 'ftms';
    try { await request(Uint8Array.of(7), 7); } catch (e) { log('aviso: ' + e.message); }
    await pushCmd({ k: 'g', v: 0 });
  } catch (e) { ctl.fails++; log('FTMS: ' + e.message); }
  try { // botones del manillar: suben y bajan la potencia en el entreno por potencia
    let t = 0; const bs = await server.getPrimaryService(C.stages.BUTTONS); await listen(bs, C.stages.BUTTON, v => { const n = C.stages.press(v); if (v.byteLength && v.getUint8(0) === 1) { const t0 = Date.now(); clearTimeout(gearAsk.t); gearAsk.t = setTimeout(() => { if (live.gearAt < t0 - 150) gearAsk(); }, 500); } if (n && ride?.flat && Date.now() - t > 350) { t = Date.now(); adjust(n * 5); } });
  } catch { log('sin botones'); }
  lastSent = null;
  if (ctl.fails) throw new Error('La bici no acepta el control de la resistencia. Cierra Stages Link, Zwift u otra app que la esté usando.');
}
async function pushCmd(x) { // {k:'g', v: pendiente %} o {k:'w', v: vatios}. Si llega otra mientras tanto, solo se envía la última
  if (!ctl.mode) return; ctl.next = x; if (ctl.busy) return; ctl.busy = true;
  try {
    while (ctl.next) {
      const { k, v } = ctl.next, st = ctl.mode === 'stages'; ctl.next = null;
      const [b, op] = k === 'g' ? (st ? [C.stages.grade(v), 0x0f] : [C.ftmsSim(v), 0x11]) : st ? [C.stages.power(v), 2] : [C.ftmsPower(v), 5];
      try { const a = await request(b, op, 1200); ctl.fails = 0; ctl.confirmed = k === 'g' ? a.grade ?? v : null; } catch (e) { ctl.fails++; lastSent = null; log('control: ' + e.message); } // si una orden se pierde, se repite enseguida
    }
  } finally { ctl.busy = false; }
}
const bike = new Device({ filters: [{ namePrefix: 'Stages' }, { services: [FTMS] }], optionalServices: [FTMS, C.stages.SERVICE, C.stages.BUTTONS] }, setupBike, devices, 'bike');
const HR_FILTERS = { filters: [{ services: [HRS] }, ...['fenix', 'fēnix', 'Fenix', 'Garmin', 'Forerunner', 'epix', 'Instinct', 'Venu', 'Enduro', 'HRM'].map(namePrefix => ({ namePrefix }))], optionalServices: [HRS] };
const HR_ALL = { acceptAllDevices: true, optionalServices: [HRS] };
const hrm = new Device(HR_FILTERS, async (s, dev) => {
  live.h = null; let svc;
  for (let i = 0; !svc; i++) try { svc = await s.getPrimaryService(HRS); } catch (e) { log('pulso, servicio: ' + e.name + ' ' + e.message); if (i === 2 || !dev.gatt.connected) throw Object.assign(new Error(), { why: dev.gatt.connected ? 'noHr' : 'cut' }); await wait(700); }
  const ch = await svc.getCharacteristic(UU(0x2a37));
  ch.addEventListener('characteristicvaluechanged', e => { const v = C.parseHr(e.target?.value || ch.value); if (!live.tHr) log('primer pulso', e.target?.value || ch.value); live.tHr = Date.now(); if (v) { live.h = v; if (!ride) devices(); } pump(); });
  try { await ch.startNotifications(); } catch (e) { log('pulso, avisos: ' + e.name + ' ' + e.message); throw Object.assign(new Error(), { why: 'pair' }); }
}, devices, 'hr');
hrm.tries = 3; // los relojes suelen cortar el primer intento
function devices() {
  for (const [d, s, b, label] of [[bike, 'sBike', 'bBike', 'Conectar SB20'], [hrm, 'sHr', 'bHr', 'Conectar pulso']]) {
    let t = d.ok ? d === hrm ? live.h ? live.h + ' ppm' : 'Esperando pulso' : d.dev.name || 'Conectada' : d.want ? /^Buscando/.test(d.text) ? d === bike ? 'Buscando bici' : 'Buscando reloj' : 'Conectando' : label, more = d.ok ? `${d.dev.name || ''} conectado. Pulsa para desconectar.` : d.text;
    if (PREVIEW) { t = d === bike ? 'SB20' : 'Pulso'; more = 'Disponible en la versión para el ordenador'; }
    if (d.ok && d === bike && ctl.scaling != null && ctl.scaling !== 100) more += ` La bici aplica el ${nf(ctl.scaling)} % de cada pendiente; se cambia en Stages Link.`;
    $(s).textContent = t; $(b).className = 'pill' + (d.ok ? ' on' : d.want ? ' wait' : ''); $(b).title = more; $(b).setAttribute('aria-label', (d === bike ? 'Bicicleta: ' : 'Pulsómetro: ') + t);
  }
}
async function toggle(d) {
  if (PREVIEW) return toast('Aquí no se puede usar Bluetooth. Pulsa «Simular» en cualquier ruta o entreno.');
  if (d.want) return d.stop();
  if (!navigator.bluetooth) return toast(IOS ? 'Safari no puede usar Bluetooth. Abre Cota en la app Bluefy.' : 'Este navegador no puede usar Bluetooth. Abre Cota en Chrome o Edge.');
  try { await d.pick(); } catch (e) { log('error: ' + why(e)); if (e?.name === 'CotaError') toast(e.message); else if (e?.name === 'NotFoundError') { if (BLUEFY()) toast('No se ha elegido la bici. Si no salía, cierra Stages y otras apps, y en Ajustes del iPhone, Bluefy, permite el Bluetooth.'); } else toast('No se ha podido conectar. ' + (/^La /.test(e?.message) ? e.message : 'Acércate, comprueba que no esté conectado a otra app y prueba de nuevo.')); }
}
$('bBike').onclick = () => toggle(bike); $('bHr').onclick = () => { if (PREVIEW) return toggle(hrm); if (hrm.want) return hrm.stop(); if (!navigator.bluetooth) return toggle(hrm); $('hrMsg').hidden = true; $('dHr').showModal(); };
async function findHr(opts) {
  const m = $('hrMsg'), say = (t, bad) => { m.hidden = false; m.className = bad ? 'err' : ''; m.textContent = t; }; hrm.opts = opts; live.tHr = 0;
  $('hrFind').disabled = $('hrAll').disabled = true; say('Elige tu reloj en la ventana del navegador.');
  try { const p = hrm.pick(); const iv = setInterval(() => { if (/^Conectando/.test(hrm.text)) say(hrm.text + '. Puede tardar unos segundos.'); }, 300); try { await p; } finally { clearInterval(iv); } $('dHr').close(); toast('Pulsómetro conectado.'); }
  catch (e) { log('pulso: ' + why(e) + ' ' + (e?.why || '')); e = Object(e);
    say(e.name === 'NotFoundError' ? 'No se ha elegido ningún dispositivo. Si el reloj no salía, abre Carrera virtual y vuelve a buscar.'
      : e.why === 'noHr' ? 'Ese dispositivo conecta, pero no está emitiendo el pulso. En el reloj, abre Carrera virtual y repite la búsqueda.'
      : e.why === 'pair' ? 'El reloj no deja leer el pulso. Bórralo de los dispositivos Bluetooth del ordenador, reinícialo y repite la búsqueda.'
      : 'El reloj ha cortado la conexión. Sal de Carrera virtual, vuelve a entrar y repite la búsqueda. Si sigue igual, apaga el Bluetooth del móvil.', true); }
  finally { $('hrFind').disabled = $('hrAll').disabled = false; }
}
$('hrFind').onclick = () => findHr(HR_FILTERS); $('hrAll').onclick = () => findHr(HR_ALL);
if (PREVIEW) { $('noBt').hidden = false; $('noBt').textContent = 'Versión de prueba: aquí no se puede usar Bluetooth ni Strava. Pulsa «Simular» para probar cualquier ruta o entreno con un ciclista inventado.'; }
const TVBOX = /SMART-TV|SmartTV|Web0S|NetCast|BRAVIA|HbbTV|GoogleTV|Android TV|AFT[A-Z]/i.test(navigator.userAgent);
if (window.COTA_IOS) $('tvAir').hidden = false;
function noBt() {
  if (PREVIEW || navigator.bluetooth) return; $('noBt').hidden = false;
  $('noBt').innerHTML = (IOS ? 'Safari no puede conectar con la bici. Para entrenar en este aparato, abre Cota con su app para iPhone o con <a href="https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055" target="_blank" rel="noopener">Bluefy</a>.' : TVBOX ? 'Esta pantalla no tiene Bluetooth para la bici. Elige la ruta en el ordenador que está junto a la bici.' : !isSecureContext ? `Para conectar la bici desde este ordenador, abre Cota con <b>abrir-en-otro-pc.bat</b>, o activa en Chrome <b>chrome://flags/#unsafely-treat-insecure-origin-as-secure</b> con la dirección <b>${esc(location.origin)}</b> y reinícialo.` : 'Este navegador no puede conectar con la bici. Abre Cota en Chrome o Edge.') + (SRV.web ? ' También puedes seguir aquí el entreno de otro aparato. <a class="btn" href="/tv?ver=1">Ver el entreno en directo</a>' : '');
}

/* ---------- Dibujo ---------- */
const slope = g => g < -1 ? '#3b82b8' : g < 3 ? '#4fa362' : g < 6 ? '#f5c518' : g < 9 ? '#f0802b' : g < 12 ? '#e23b2e' : '#c0267a';
function ctx2(cv) { const r = cv.getBoundingClientRect(), k = devicePixelRatio || 1, w = Math.round(r.width * k), h = Math.round(r.height * k); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } const x = cv.getContext('2d'); x.setTransform(k, 0, 0, k, 0, 0); x.clearRect(0, 0, r.width, r.height); return [x, r.width, r.height]; }
/* Perfil relleno por colores de pendiente entre dos distancias. */
/* Colores por altitud: de azul en lo bajo a amarillo en lo alto de la ruta */
const altCol = (rt, e) => { if (rt._lo == null) { rt._lo = Math.min(...rt.ele); rt._hi = Math.max(...rt.ele); } const f = C.clamp((e - rt._lo) / Math.max(50, rt._hi - rt._lo), 0, 1); return `hsl(${Math.round(205 - 155 * f)} ${Math.round(55 + 35 * f)}% ${Math.round(34 + 20 * f)}%)`; };
function profile(x, w, y0, h, rt, a, b, minSpan = 40, doneTo = 0) {
  const pf = cfg.prof || {}, N = Math.max(2, Math.min(Math.round(w / 2), 900)); let lo = 1e9, hi = -1e9; const E = [];
  for (let i = 0; i <= N; i++) { const e = rt.at(a + (b - a) * i / N).ele; E.push(e); lo = Math.min(lo, e); hi = Math.max(hi, e); }
  const span = Math.max(minSpan / (pf.ex || 1), hi - lo), mid = (lo + hi) / 2, Y = e => y0 + h - (e - (mid - span / 2)) / span * h * .78 - h * .14;
  for (let i = 0; i < N; i++) { const d = a + (b - a) * (i + .5) / N; x.fillStyle = d < 0 || d > rt.total ? '#2a2a2a' : pf.col === 'alt' && rt.ele ? altCol(rt, (E[i] + E[i + 1]) / 2) : slope(rt.gradeAt(d)); x.globalAlpha = d < doneTo ? .35 : .9; x.beginPath(); x.moveTo(w * i / N, y0 + h); x.lineTo(w * i / N, Y(E[i])); x.lineTo(w * (i + 1) / N + .6, Y(E[i + 1])); x.lineTo(w * (i + 1) / N + .6, y0 + h); x.fill(); }
  x.globalAlpha = 1; x.strokeStyle = '#fff'; x.lineWidth = 2.5; x.lineJoin = 'round'; x.beginPath(); E.forEach((e, i) => x[i ? 'lineTo' : 'moveTo'](w * i / N, Y(e))); x.stroke();
  return Y;
}
function drawMap(cv, rt, d, mates = []) {
  const [x, w, h] = ctx2(cv), la = rt.lat, lo = rt.lon, k = Math.cos(la[0] * Math.PI / 180);
  let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (let i = 0; i <= rt.n; i++) { a = Math.min(a, lo[i]); b = Math.max(b, lo[i]); c = Math.min(c, la[i]); e = Math.max(e, la[i]); }
  const s = Math.min((w - 20) / ((b - a) * k || 1e-9), (h - 20) / ((e - c) || 1e-9)), X = v => w / 2 + (v - (a + b) / 2) * k * s, Y = v => h / 2 - (v - (c + e) / 2) * s;
  const st = Math.max(1, Math.floor(rt.n / 600)), line = (to, col, lw) => { x.strokeStyle = col; x.lineWidth = lw; x.beginPath(); for (let i = 0; i <= to; i += st) x[i ? 'lineTo' : 'moveTo'](X(lo[i]), Y(la[i])); if (to === rt.n) x.lineTo(X(lo[rt.n]), Y(la[rt.n])); x.stroke(); };
  x.lineJoin = x.lineCap = 'round'; line(rt.n, '#fff', 2.5); line(d / rt.step, '#ffd60a', 4);
  for (const o of mates) { const q = rt.at(o.d); x.fillStyle = o.color; x.strokeStyle = '#000'; x.lineWidth = 2; x.beginPath(); x.arc(X(q.lon), Y(q.lat), 5, 0, 7); x.fill(); x.stroke(); }
  const p = rt.at(d); x.fillStyle = '#ffd60a'; x.strokeStyle = '#000'; x.lineWidth = 3; x.beginPath(); x.arc(X(p.lon), Y(p.lat), 7, 0, 7); x.fill(); x.stroke();
}
/* La ruta como muro en relieve: planta real, altura exagerada y color según la pendiente. */
function shape(rt, N) { // puntos centrados, girados para que el lado largo quede horizontal
  const P = [], k = Math.cos(rt.lat[0] * Math.PI / 180); for (let i = 0; i <= N; i++) { const q = rt.at(rt.total * i / N); P.push([q.lon * k, q.lat, q.ele, rt.gradeAt(rt.total * Math.min(1, (i + .5) / N))]); }
  const mx = P.reduce((a, p) => a + p[0], 0) / P.length, my = P.reduce((a, p) => a + p[1], 0) / P.length; let a = 0, b = 0, c = 0; for (const p of P) { p[0] -= mx; p[1] -= my; a += p[0] ** 2; b += p[0] * p[1]; c += p[1] ** 2; }
  const th = -.5 * Math.atan2(2 * b, a - c), C0 = Math.cos(th), S0 = Math.sin(th); let R = 1e-9, lo = 1e9, hi = -1e9; for (const p of P) { const X = p[0] * C0 - p[1] * S0, Y = p[0] * S0 + p[1] * C0; p[0] = X; p[1] = Y; R = Math.max(R, Math.hypot(X, Y)); lo = Math.min(lo, p[2]); hi = Math.max(hi, p[2]); }
  for (const p of P) { p[0] /= R; p[1] /= R; p[2] = (p[2] - lo) / Math.max(120, hi - lo) * .5 + .05; } return P;
}
const dim = {};
function ribbon(cv, P, { yaw = 0, cx = .5, cy = .62, size = .46, at = null } = {}) {
  const [x, w, h] = ctx2(cv), c = Math.cos(yaw), s = Math.sin(yaw), R = Math.min(w * size, h * 1.05), Q = P.map(p => { const X = p[0] * c - p[1] * s, Y = p[0] * s + p[1] * c; return [w * cx + X * R, h * cy - Y * R * .42, p[2] * R, Y]; });
  const seg = []; for (let i = 0; i < Q.length - 1; i++) seg.push(i); seg.sort((i, j) => Q[j][3] - Q[i][3]);
  for (const i of seg) { const a = Q[i], b = Q[i + 1], e = Math.sign(b[0] - a[0]) * .8, col = slope(P[i][3]); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(a[0], a[1] - a[2]); x.lineTo(b[0] + e, b[1] - b[2]); x.lineTo(b[0] + e, b[1]); x.closePath(); x.fillStyle = '#000'; x.fill(); x.fillStyle = dim[col] ||= '#' + [1, 3, 5].map(n => Math.round(parseInt(col.slice(n, n + 2), 16) * .5).toString(16).padStart(2, '0')).join(''); x.fill(); x.strokeStyle = col; x.lineWidth = Math.max(1.5, w / 420); x.lineCap = 'round'; x.beginPath(); x.moveTo(a[0], a[1] - a[2]); x.lineTo(b[0], b[1] - b[2]); x.stroke(); }
  if (at != null) { const q = Q[Math.round(at * (Q.length - 1))]; x.fillStyle = '#ffd60a'; x.strokeStyle = '#000'; x.lineWidth = 4; x.beginPath(); x.arc(q[0], q[1] - q[2], 12, 0, 7); x.fill(); x.stroke(); }
}
const still = matchMedia('(prefers-reduced-motion:reduce)'); let heroP = null, heroT = 0;
const heroCy = () => { const h = $('hero'), H = h.clientHeight; return C.clamp(($('heroTx').offsetTop - .13 * innerWidth * .47) / H, .25, .42); }; // en el móvil, el dibujo queda encima del nombre aunque ocupe dos líneas
function spin(t) { // la portada gira despacio, solo mientras se ve
  requestAnimationFrame(spin); const on = !$('home').hidden && scrollY < innerHeight * .8, lg = !$('login').hidden; if (!heroP || !(on || lg) || document.hidden || document.querySelector('dialog[open]') || (still.matches && heroT) || t - heroT < 32) return; heroT = t;
  const yaw = still.matches ? .3 : .45 * Math.sin(t / 9000) + .15, phone = innerWidth < 760 || innerHeight > innerWidth; if (lg) ribbon($('loginArt'), heroP, { yaw, size: .44, cy: .6 }); else ribbon($('heroCv'), heroP, phone ? { yaw, cy: heroCy(), size: .47 } : { yaw, cx: .66, cy: .64, size: .34 });
}
/* ---------- Inicio ---------- */
const cache = new Map();
const build = r => { const k = r.id + cfg.smooth + cfg.maxGrade; if (!cache.has(k)) cache.set(k, C.buildRoute(r.pts, cfg)); return cache.get(k); };
let homeN = 0;
const ico = n => `<svg class="i" aria-hidden="true"><use href="#${n}"/></svg>`;
const hm = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + ' min' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
/* Rutas incluidas: no ocupan la cuenta ni se copian al disco */
const CAT = [self.COTA_RUTAS, self.COTA_RUTAS_ES].filter(Boolean).flatMap(C => C.rutas.map(q => ({ id: q.id, name: q.name, credit: C.credit, cat: true, created: 0, pts: q.v ? q.p.concat(q.p.slice(0, -1).reverse()) : q.p })));
const zonas = new Map(), zona = r => { if (!zonas.has(r.id)) { const q = r.pts.find(p => p); zonas.set(r.id, self.COTA_ZONA && q ? COTA_ZONA(q[0], q[1]) : { pais: '', provincia: '' }); } return zonas.get(r.id); };
const zonaTx = z => [z.provincia, z.pais].filter(Boolean).join(', ');
const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const FILT = ['fPais', 'fProv', 'fKm', 'fUp']; let cards = [];
const range = v => v.split('-').map(Number), within = (x, v) => { if (!v) return true; const [a, b] = range(v); return x >= a && x < b; };
function options(id, names, all) { const s = $(id), v = s.value; s.innerHTML = `<option value="">${all}</option>` + names.map(n => `<option>${esc(n)}</option>`).join(''); s.value = names.includes(v) ? v : ''; s.disabled = !names.length; }
const uniq = a => [...new Set(a.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
function filter(move) {
  options('fPais', uniq(cards.map(c => c.z.pais)), 'Todos'); const pais = $('fPais').value;
  options('fProv', uniq(cards.filter(c => !pais || c.z.pais === pais).map(c => c.z.provincia)), 'Todas');
  const words = plain($('fTx').value).split(/\s+/).filter(Boolean), prov = $('fProv').value; let n = 0;
  for (const c of cards) { const ok = words.every(w => c.tx.includes(w)) && (!pais || c.z.pais === pais) && (!prov || c.z.provincia === prov) && within(c.km, $('fKm').value) && within(c.up, $('fUp').value); c.el.hidden = !ok; n += ok; }
  const on = !!words.length || FILT.some(i => $(i).value); for (const i of FILT) $(i).classList.toggle('on', !!$(i).value);
  $('fN').textContent = !on ? `${cards.length} rutas` : n ? `${n} de ${cards.length} rutas` : 'Ninguna ruta cumple estos filtros'; $('fClear').hidden = !on; if (move) $('routes').scrollLeft = 0;
}
function clearFilters() { $('fTx').value = ''; for (const i of FILT) $(i).value = ''; }
for (const i of FILT) $(i).onchange = () => filter(true); $('fTx').oninput = () => filter(true); $('fClear').onclick = () => { clearFilters(); filter(true); $('fTx').focus(); };
const pace = () => cfg.ftp ? Math.round(cfg.ftp * .7) : 150; // vatios con los que se calcula el tiempo estimado
const est = rt => rt._est?.k === pace() + cfg.rider ? rt._est.t : (rt._est = { k: pace() + cfg.rider, t: C.estimate(rt, pace(), cfg.rider + cfg.bike) }).t;
const facts = rt => `<span><b>${nf(rt.total / 1000, 1)}</b>km</span><span><b>${nf(rt.gain)}</b>m de subida</span><span><b>${hm(est(rt))}</b>a ${pace()} W</span>`;
async function home() {
  const me = ++homeN;
  for (const s of ['ride', 'sum', 'login']) $(s).hidden = true; $('home').hidden = false; devices(); $('acc').open = false;
  const [routes, rides, plans] = await Promise.all([all('routes'), all('rides'), all('plans')]); if (me !== homeN) return;
  const ok = []; for (const r of routes.sort((a, b) => b.created - a.created).concat(CAT)) try { build(r); ok.push(r); } catch {}
  const done = rides.filter(r => r.state === 'done' && r.samples.length).sort((a, b) => b.start - a.start), open = rides.find(r => r.state === 'live' && r.samples.length > 10);
  hero(ok, done, open);
  const box = $('routes'); box.textContent = ''; cards = [];
  for (const r of ok) { const rt = build(r), el = document.createElement('button'); el.className = 'card'; el.innerHTML = `<canvas></canvas><div><h3>${esc(r.name)}</h3><small>${nf(rt.total / 1000, 1)} km, ${nf(rt.gain)} m, ${hm(est(rt))}</small>${zonaTx(zona(r)) ? `<small>${esc(zonaTx(zona(r)))}</small>` : ''}</div>`; cards.push({ el, z: zona(r), tx: plain(r.name + ' ' + zonaTx(zona(r))), km: rt.total / 1000, up: rt.gain }); el.onclick = () => routeCard(r); box.append(el); ribbon(el.querySelector('canvas'), shape(rt, 220), { yaw: .25, size: .43, cy: .68 }); }
  const add = document.createElement('button'); add.className = 'card add'; add.innerHTML = ico('i-plus') + '<span>Subir GPX<br><small>o arrastra aquí los archivos</small></span>'; add.onclick = () => $('file').click(); box.append(add);
  if (!routes.length) { const ex = document.createElement('button'); ex.className = 'card add'; ex.innerHTML = ico('i-play') + '<span>Añadir la ruta<br>Gijón - Noreña</span>'; ex.onclick = async () => { await put('routes', example()); home(); }; box.append(ex); }
  filter();
  drawPlans(plans); progress(done.filter(r => !r.demo)); calendar(done.filter(r => !r.demo)); inbox(); drawProgram(ok); drawMyPlans(plans);
  $('logBox').hidden = !done.length; $('log').textContent = '';
  logEdit(false);
  for (const r of done) { const s = C.summarize(r.samples), li = document.createElement('li'); li.dataset.id = r.id; li.innerHTML = `<input type="checkbox" class="sel" aria-label="Elegir ${esc(r.title || r.name)}"><span><b>${esc(r.title || r.name)}</b><br><small>${new Date(r.start).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}${r.demo ? ', simulado' : ''}${r.strava ? ', en Strava' : ''}</small></span><span class="num">${nf(s.dist / 1000, 1)} km &nbsp;${hms(s.time)} &nbsp;${nf(s.avgP)} W</span><span class="row"><button>Ver</button><button class="quiet" aria-label="Borrar el entreno">${ico('i-x')}</button></span>`; const b = li.querySelectorAll('button'); b[0].onclick = () => summary(r); b[1].onclick = async () => { if (await ask('¿Borrar este entreno? Estará 30 días en la papelera por si lo quieres recuperar.')) { await trash('rides', r.id); home(); } }; li.querySelector('.sel').onchange = logCount; li.onclick = e => { if (!$('log').classList.contains('edit') || e.target.matches('.sel')) return; const k = li.querySelector('.sel'); k.checked = !k.checked; logCount(); }; $('log').append(li); }
}
function hero(routes, done, open) {
  const t = $('heroTx'); heroL = [];
  if (open) {
    const at = open.kind ? 'en el minuto ' + Math.floor(open.samples.length / 60) : 'en el km ' + nf(last(open.samples).d / 1000, 1), r = routes.find(q => q.id === open.routeId); heroP = shape(r ? build(r) : C.buildRoute(example().pts, cfg), 520); heroT = 0;
    t.innerHTML = `<h1>${esc(open.name)}</h1><p>Lo dejaste a medias ${at}.</p><div class="row" id="recover"><button class="main">${ico('i-play')}Continuar</button><button class="go">Dar por terminada</button><button class="go">Descartar</button></div>`; const b = t.querySelectorAll('button');
    b[0].onclick = () => { if (open.kind) return openPower(open.plan, open.demo, open); r ? openRide(r, open.demo, open) : toast('La ruta original ya no está. Puedes dar el entreno por terminado.'); };
    b[1].onclick = async () => { open.state = 'done'; await put('rides', open); summary(open); };
    b[2].onclick = async () => { if (await askDrop()) dropRide(open); }; return;
  }
  heroPick(routes); if (heroL.length) return heroShow(heroI);
  heroP = shape(C.buildRoute(example().pts, cfg), 520); heroT = 0; t.innerHTML = `<h1>Sube tu primera ruta</h1><p>Elige un GPX y recórrelo desde casa, con su desnivel real.</p><div class="row"><button class="main">${ico('i-up')}Subir GPX</button></div>`; t.querySelector('button').onclick = () => $('file').click();
}
/* Portada: tres rutas al azar que van pasando. Se eligen al abrir Cota, sin repetir las de las últimas veces, y no cambian mientras sigue abierta */
const HERO_N = 3, HERO_MS = 8000; let heroIds = [], heroL = [], heroI = 0, heroAt = 0, awayT = 0;
const heroNew = () => { heroIds = []; heroI = 0; };
function heroPick(routes) {
  const n = Math.min(HERO_N, routes.length), K = 'cota-portada-' + user?.id; heroIds = heroIds.filter(id => routes.some(r => r.id === id)).slice(0, n);
  if (heroIds.length < n) {
    let old = []; try { old = JSON.parse(localStorage.getItem(K)) || []; } catch {} old = old.slice(-Math.max(0, Math.min(30, routes.length - n)));
    const free = routes.filter(r => !heroIds.includes(r.id)), pool = free.filter(r => !old.includes(r.id)), add = [];
    while (heroIds.length < n) { const from = pool.length ? pool : free.filter(r => !heroIds.includes(r.id)), r = from.splice(Math.floor(Math.random() * from.length), 1)[0]; heroIds.push(r.id); add.push(r.id); }
    try { localStorage.setItem(K, JSON.stringify(old.concat(add).slice(-30))); } catch {}
  }
  heroL = heroIds.map(id => routes.find(r => r.id === id)); if (heroI >= heroL.length) heroI = 0;
}
function heroShow(i, move) {
  const t = $('heroTx'), n = heroL.length, r = heroL[heroI = (i + n) % n], rt = build(r); heroP = shape(rt, 520); heroT = 0; heroAt = Date.now();
  t.innerHTML = `<h1>${esc(r.name)}</h1><div class="facts">${facts(rt)}</div><div class="row">${PREVIEW ? '' : `<button class="main">${ico('i-play')}Hacer la ruta</button>`}<button class="${PREVIEW ? 'main' : 'go'}">${PREVIEW ? ico('i-play') : ''}Simular</button><button class="go">Ver ficha</button></div>${n > 1 ? `<div class="dots" role="group" aria-label="Rutas propuestas">${heroL.map((q, k) => `<button data-i="${k}" aria-label="${esc(q.name)}"${k === heroI ? ' aria-current="true"' : ''}></button>`).join('')}</div>` : ''}`;
  const b = [...t.querySelectorAll('.row button')]; if (!PREVIEW) b.shift().onclick = () => openRide(r); b[0].onclick = () => openRide(r, true); b[1].onclick = () => routeCard(r);
  for (const e of t.querySelectorAll('.dots button')) e.onclick = () => { heroShow(+e.dataset.i, true); t.querySelector('.dots [aria-current]').focus({ preventScroll: true }); };
  if (move && !still.matches) for (const e of [t, $('heroCv')]) e.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: 'ease-out' });
}
setInterval(() => { // pasa sola a la siguiente, salvo que no se vea o la persona esté con ella
  if (heroL.length < 2 || still.matches || $('home').hidden || document.hidden || document.querySelector('dialog[open]') || scrollY > innerHeight * .5 || Date.now() - heroAt < HERO_MS) return;
  if ($('heroTx').querySelector(':focus-visible') || matchMedia('(hover:hover)').matches && $('heroTx').matches(':hover')) return; heroShow(heroI + 1, true);
}, 500);
{ let p = null; const h = $('hero'); // en pantallas táctiles, también deslizando
  h.addEventListener('touchstart', e => { const q = e.touches[0]; heroAt = Date.now(); p = e.touches.length === 1 && q.clientX >= 24 ? { x: q.clientX, y: q.clientY } : null; }, { passive: true });
  h.addEventListener('touchend', e => { if (!p) return; const q = e.changedTouches[0], dx = q.clientX - p.x, dy = q.clientY - p.y; p = null; if (heroL.length > 1 && Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) heroShow(heroI + (dx < 0 ? 1 : -1), true); }, { passive: true });
}
/* Instalada en el móvil, Cota puede quedarse abierta de un día para otro: tras media hora fuera, cuenta como abrirla de nuevo */
document.addEventListener('visibilitychange', () => { if (document.hidden) { awayT = Date.now(); return; } if (awayT && Date.now() - awayT > 18e5) { heroNew(); if (user && !ride && !$('home').hidden && !document.querySelector('dialog[open]')) home(); } awayT = 0; });
function sheet(html) { const d = $('dCard'); d.innerHTML = `<button class="x" aria-label="Cerrar">${ico('i-x')}</button>` + html; d.querySelector('.x').onclick = () => d.close(); d.onclick = e => { if (e.target === d) d.close(); }; d.showModal(); d.scrollTop = 0; return d; }
/* Clave del ranking: la del catálogo, o la huella del trazado para las rutas propias */
const rkey = r => r.cat ? r.id : (r._k ||= C.routeKey(r.pts)), offi = r => r._oc ||= C.officialClimbs(r.pts);
const catName = c => c.cat ? (c.cat === 'HC' ? 'Puerto HC' : `Puerto de ${c.cat} categoría`) : 'Subida';
const medal = n => n >= 1 && n <= 3 ? `<i class="md m${n}" aria-label="${['Oro', 'Plata', 'Bronce'][n - 1]}">${n}</i>` : '';
const fmtT = t => t == null ? '--' : hms(t);
function routeCard(r) {
  const rt = build(r), k = rt._cl ||= C.climbs(rt), d = sheet(`<canvas class="ip" role="img" aria-label="Perfil de la ruta. Pasa el dedo o el ratón para ver cada punto y arrastra para medir un tramo."></canvas><p class="selI soft" aria-live="polite">Pasa el dedo por el perfil para ver cada punto. Arrastra para medir un tramo.</p><div><h2>${esc(r.name)}</h2>${zonaTx(zona(r)) ? `<p class="soft">${esc(zonaTx(zona(r)))}</p>` : ''}<div class="facts">${facts(rt)}</div>
    <div class="row">${PREVIEW ? '' : `<button class="main" data-a="go">${ico('i-play')}Hacer la ruta</button>`}<button class="${PREVIEW ? 'main' : ''}" data-a="sim">Simular</button><button data-a="fly">Sobrevuelo</button>${PREVIEW ? '' : '<button data-a="grp">Rodar en grupo</button>'}<label class="row" style="margin-left:auto">Desde el km <input type="number" min="0" max="${Math.floor(rt.total / 1000)}" step="0.5" value="0" style="width:6em;margin:0"></label></div>
    ${k.length ? `<div class="cl"><small>Subida</small><small>Empieza</small><small>Longitud</small><small>Desnivel</small><small class="h5">Media</small>${k.map((c, i) => `<b>${c.cat || i + 1}</b><b>km ${nf(c.from / 1000, 1)}</b><b>${nf(c.len / 1000, 1)} km</b><b>${nf(c.gain)} m</b><b class="h5">${nf(c.avg, 1)} %</b>`).join('')}</div>` : '<p class="soft">Sin subidas destacadas.</p>'}
    <p class="soft">${rt.noEle ? 'El GPX no trae altitud, así que la ruta será llana.' : `Rampa máxima del ${nf(rt.grade.reduce((m, g) => Math.max(m, g), 0), 1)} %. Sin suavizar, el GPX marcaba ${nf(rt.rawUp)} m de subida.`} ${r.credit ? esc(r.credit) : ''}</p>
    <section class="sgL" aria-label="Tus segmentos"></section>
    <section class="rk" aria-label="Ranking"><h3>Ranking</h3><div class="rkB soft">${PREVIEW ? 'El ranking está en la versión para el ordenador.' : 'Cargando…'}</div></section>
    ${r.cat ? '' : `<div class="row">${r.mk ? '<button data-a="mk">Editar trazado</button>' : ''}${PREVIEW ? '' : '<button data-a="send">Enviar a otra persona</button>'}<button class="quiet" data-a="del">Borrar ruta</button></div>`}</div>`);
  const input = d.querySelector('input[type=number]');
  ipro(d.querySelector('canvas.ip'), rt, k, d.querySelector('.selI'), km => { input.value = (km / 1000).toFixed(1); }, PREVIEW ? null : async (a, b) => {
    const n = await askText(`Nombre del segmento (del km ${nf(a / 1000, 1)} al ${nf(b / 1000, 1)})`, `Tramo del km ${nf(a / 1000, 1)}`); if (n == null) return; if ((cfg.segs || []).length >= 300) return toast('Ya tienes 300 segmentos. Borra alguno para guardar más.');
    cfg.segs = [...(cfg.segs || []), { id: uid(), k: rkey(r), n: n || 'Segmento', a: Math.round(a), b: Math.round(b) }]; saveCfg('segs'); segList(r, d.querySelector('.sgL')); toast('Segmento guardado. Cota te cronometrará cada vez que pases por él.'); });
  segList(r, d.querySelector('.sgL'));
  const km = () => (parseFloat(input.value) || 0) * 1000, on = (a, fn) => { const b = d.querySelector(`[data-a=${a}]`); if (b) b.onclick = fn; };
  on('go', () => { d.close(); openRide(r, false, null, km()); }); on('sim', () => { d.close(); openRide(r, true, null, km()); });
  on('fly', () => openVuelo({ rt, name: r.name, sub: [nf(rt.total / 1000, 1) + ' km', nf(rt.gain) + ' m de subida', zonaTx(zona(r))].filter(Boolean).join(' · '), climbs: k, est: hm(est(rt)), file: 'sobrevuelo-' + plain(r.name).replace(/[^a-z0-9]+/g, '-').slice(0, 50), share: r.cat ? () => copyLink(location.origin + '/vuelo?ruta=' + encodeURIComponent(r.id)) : null }));
  on('grp', () => { d.close(); grpOpen(r); });
  on('mk', () => { d.close(); self.mkOpen(r); });
  on('send', () => shareOpen('route', r, r.name));
  on('del', async () => { if (await ask(`¿Borrar la ruta «${r.name}»? Los entrenos guardados no se borran, y la ruta estará 30 días en la papelera.`)) { d.close(); await trash('routes', r.id); home(); } });
  if (!PREVIEW) rankBox(r, d.querySelector('.rkB'), d);
}
async function copyLink(u) { try { await navigator.clipboard.writeText(u); toast('Enlace copiado. Quien lo abra verá el sobrevuelo, sin necesitar cuenta.'); } catch { toast(u); } }
/* Perfil de la ficha: al pasar el dedo enseña el punto; al arrastrar, mide el tramo y deja empezar desde allí */
function ipro(cv, rt, k, info, pick, saveSeg) {
  let sel = null, hov = null, base = null; const pad = 0;
  const paint = () => {
    const [x, w, h] = ctx2(cv); if (!base || base.w !== w) { const Y = profile(x, w, 0, h, rt, 0, rt.total, 80); x.font = '700 22px "Barlow Condensed",sans-serif'; x.textAlign = 'center'; x.fillStyle = '#fff'; for (const c of k) if (c.cat) x.fillText(c.cat, C.clamp(c.to / rt.total * w, 20, w - 84), Math.max(22, Y(rt.at(c.to).ele) - 12)); base = { w, h, Y, img: x.getImageData(0, 0, cv.width, cv.height) }; } else x.putImageData(base.img, 0, 0);
    const X = m => m / rt.total * w;
    if (sel) { const a = Math.min(sel[0], sel[1]), b = Math.max(sel[0], sel[1]); x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, 0, X(a), h); x.fillRect(X(b), 0, w - X(b), h); x.fillStyle = '#ffd60a'; x.fillRect(X(a) - 1, 0, 2, h); x.fillRect(X(b) - 1, 0, 2, h); }
    if (hov != null) { const q = rt.at(hov), y = base.Y(q.ele); x.strokeStyle = '#fff'; x.lineWidth = 1.5; x.setLineDash([4, 4]); x.beginPath(); x.moveTo(X(hov), 0); x.lineTo(X(hov), h); x.stroke(); x.setLineDash([]); x.fillStyle = '#ffd60a'; x.strokeStyle = '#000'; x.lineWidth = 3; x.beginPath(); x.arc(X(hov), y, 7, 0, 7); x.fill(); x.stroke();
      const t = `km ${nf(hov / 1000, 1)}  ·  ${nf(q.ele)} m  ·  ${nf(rt.gradeAt(hov), 1)} %`; x.font = '600 16px Barlow,sans-serif'; const tw = x.measureText(t).width + 20, tx = C.clamp(X(hov) - tw / 2, 4, w - tw - 4); x.fillStyle = 'rgba(0,0,0,.82)'; x.fillRect(tx, 6, tw, 30); x.fillStyle = '#fff'; x.textAlign = 'left'; x.fillText(t, tx + 10, 27); }
  };
  const at = e => { const b = cv.getBoundingClientRect(); return C.clamp((e.clientX - b.left) / b.width, 0, 1) * rt.total; };
  const say = () => { if (!sel || Math.abs(sel[1] - sel[0]) < 50) { info.innerHTML = hov == null ? 'Pasa el dedo por el perfil para ver cada punto. Arrastra para medir un tramo.' : `En el km ${nf(hov / 1000, 1)}: ${nf(rt.at(hov).ele)} m de altitud y ${nf(rt.gradeAt(hov), 1)} % de pendiente.`; return; }
    const a = Math.min(...sel), b = Math.max(...sel), qa = rt.at(a), qb = rt.at(b), up = qb.up - qa.up, dn = qb.down - qa.down, len = b - a; let mx = -99; for (let m = a; m < b; m += 25) mx = Math.max(mx, rt.gradeAt(m));
    info.innerHTML = `Del km ${nf(a / 1000, 1)} al ${nf(b / 1000, 1)}: <b>${nf(len / 1000, 2)} km</b>, <b>${nf(up)} m</b> de subida${dn > 5 ? ` y ${nf(dn)} de bajada` : ''}, media del <b>${nf((qb.ele - qa.ele) / len * 100, 1)} %</b> y máxima del ${nf(mx, 1)} %. <button class="quiet" type="button">Empezar aquí</button>${saveSeg ? '<button class="quiet" type="button" data-s>Guardar como segmento</button>' : ''}`;
    info.querySelector('button').onclick = () => { pick(a); toast(`Saldrás desde el km ${nf(a / 1000, 1)}.`); }; const sb = info.querySelector('[data-s]'); if (sb) sb.onclick = () => saveSeg(a, b); };
  let down = null;
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); down = at(e); sel = null; hov = down; paint(); say(); };
  cv.onpointermove = e => { hov = at(e); if (down != null && Math.abs(hov - down) > rt.total / 200) sel = [down, hov]; paint(); say(); };
  cv.onpointerup = () => { down = null; paint(); say(); }; cv.onpointerleave = () => { if (down == null) { hov = null; paint(); say(); } };
  cv.tabIndex = 0; cv.onkeydown = e => { const n = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!n) return; e.preventDefault(); hov = C.clamp((hov ?? 0) + n * rt.total / 100, 0, rt.total); paint(); say(); };
  paint();
}
/* Segmentos propios: un tramo que marcas en el perfil. Cota te cronometra cada vez que pasas y guarda tu récord */
const segsOf = k => (cfg.segs || []).filter(g => g.k === k);
function segList(r, box) {
  if (!box) return; const L = segsOf(rkey(r));
  box.innerHTML = `<h3>Tus segmentos</h3>${L.length ? `<div class="sgT">${L.map(g => `<div><span><b>${esc(g.n)}</b><small>Del km ${nf(g.a / 1000, 1)} al ${nf(g.b / 1000, 1)}, ${nf((g.b - g.a) / 1000, 2)} km</small></span><strong>${g.r ? hms(Math.round(g.r.t)) : '--'}<small>${g.r ? `Récord, ${nf(g.r.w)} W` : 'Sin récord aún'}</small></strong><button class="quiet" data-r="${g.id}">Renombrar</button><button class="quiet" data-d="${g.id}">Borrar</button></div>`).join('')}</div>` : '<p class="soft">Arrastra sobre el perfil para marcar un tramo y pulsa «Guardar como segmento».</p>'}`;
  box.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => { const g = cfg.segs.find(x => x.id === b.dataset.r), n = await askText('Nuevo nombre del segmento', g.n); if (!n) return; g.n = n; saveCfg('segs'); segList(r, box); });
  box.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => { const g = cfg.segs.find(x => x.id === b.dataset.d); if (!await ask(`¿Borrar el segmento «${g.n}» y su récord?`)) return; cfg.segs = cfg.segs.filter(x => x !== g); saveCfg('segs'); segList(r, box); });
}
/* Durante la ruta: al cerrar un segmento propio o coronar un puerto, se avisa; si es récord, se celebra */
function segLive() {
  const d = ride.d, p = segLive.d ?? d; segLive.d = d; if (ride.flat || ride.state !== 'riding' || d <= p || !rec?.rkey) return; const s = ride.samples;
  for (const g of segsOf(rec.rkey)) { if (!(p < g.b && d >= g.b)) continue; const q = C.segTime(s, g.a, g.b); if (!q) continue; const best = g.r && !g.r.demo ? g.r.t : null;
    if (best == null) toast(`${g.n}: ${hms(Math.round(q.t))}. Es tu primera marca aquí.`);
    else if (q.t < best && !demo) celebrate('¡Récord!', `${g.n}: ${hms(Math.round(q.t))}, ${hms(Math.round(best - q.t))} mejor que antes`);
    else toast(`${g.n}: ${hms(Math.round(q.t))}${q.t < best ? '' : `, ${hms(Math.round(q.t - best))} más que tu récord`}.`); }
  for (const c of ride.route._cl ||= C.climbs(ride.route)) if (c.cat && p < c.to && d >= c.to && ride.o.d <= c.from + 25) celebrate('¡Puerto coronado!', `${c.cat}: ${nf(c.len / 1000, 1)} km al ${nf(c.avg, 1)} %`);
}
/* Récords del entreno terminado en tus segmentos: se guardan si mejoran */
function segRecords(r) { if (r.demo || !r.rkey) return []; const out = []; let ch = false;
  for (const g of segsOf(r.rkey)) { const q = C.segTime(r.samples, g.a, g.b); if (!q) continue; const was = g.r?.t, pb = was == null || (q.t < was - .4 && g.r.id !== r.id), same = g.r?.id === r.id; if (pb && !same) { g.r = { t: q.t, w: q.w, at: Planes?.ymd?.(r.start || Date.now()) || '', id: r.id }; ch = true; } out.push({ g, q, pb: pb || same, was: same ? null : was }); }
  if (ch) saveCfg('segs'); return out; }
/* Celebraciones: confeti y un rótulo grande, en el móvil y en TV */
function celebrate(t, s) {
  if (cfg.celeb === false) return; celebrate.last = { id: uid(), t, s, at: Date.now() }; const o = $('celeb'); if (!o) return; o.querySelector('b').textContent = t; o.querySelector('span').textContent = s || ''; o.hidden = false;
  clearTimeout(celebrate.T); celebrate.T = setTimeout(() => o.hidden = true, 4200); confetti(o.querySelector('canvas'), 4000);
}
function confetti(cv, ms) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const [x, w, h] = ctx2(cv), cols = ['#ffd60a', '#ff5a4f', '#4cc268', '#5aa6ff', '#fff'], P = Array.from({ length: 140 }, () => ({ x: Math.random() * w, y: -Math.random() * h * .6, vx: (Math.random() - .5) * w / 260, vy: h / 260 + Math.random() * h / 200, r: Math.random() * 6.3, s: 6 + Math.random() * 10, c: cols[Math.random() * 5 | 0] })), t0 = performance.now();
  const f = now => { x.clearRect(0, 0, w, h); for (const p of P) { p.x += p.vx; p.y += p.vy; p.r += .12; x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore(); } if (now - t0 < ms) requestAnimationFrame(f); else x.clearRect(0, 0, w, h); }; requestAnimationFrame(f);
}
/* Ranking de la ruta: la ruta completa y cada puerto, con tus marcas y las de los demás */
async function rankBox(r, box, dlg) {
  const key = rkey(r); let j; try { const q = await fetch('/api/ranking?k=' + encodeURIComponent(key)); if (!q.ok) throw 0; j = await q.json(); } catch { box.textContent = OFF ? 'Sin conexión: el ranking se verá al volver internet.' : 'No se ha podido cargar el ranking.'; return; }
  if (!dlg.open) return;
  const mine = await myTimes(r), row = (e, rival) => `<li class="${e.me ? 'me' : ''}"><span class="ps">${medal(e.pos) || e.pos + '.º'}</span><span class="nm"><i style="background:${esc(e.color)}"></i>${esc(e.name)}${e.me ? ' (tú)' : ''}</span><b>${fmtT(e.t)}</b><small>${e.wkg ? nf(e.wkg, 2) + ' W/kg' : e.w ? nf(e.w) + ' W' : ''}</small>${rival && e.rival && !e.me ? `<button class="quiet" data-r="${esc(e.id)}">Rodar contra</button>` : '<span></span>'}</li>`;
  const list = (b, rival) => b.top.length ? `<ol class="rkL">${b.top.map(e => row(e, rival)).join('')}${b.me && !b.top.some(e => e.me) ? row(b.me, rival) : ''}</ol>` : '<p class="soft">Nadie la ha hecho todavía. La primera marca puede ser la tuya.</p>';
  const tabs = [['Ruta completa', list(j.total, true) + (mine.total.length ? `<p class="soft">Tus vueltas: ${mine.total.slice(0, 5).map((t, i) => medal(i + 1) + ' ' + hms(t)).join(' · ')}</p>` : '')]];
  for (const c of offi(r).climbs) { const g = j.climbs.find(x => x.key === c.key) || { top: [], me: null }, my = mine.climbs[c.key] || []; tabs.push([`${c.cat || 'Subida'}, km ${nf(c.from / 1000, 1)}`, `<p class="soft">${catName(c)}: ${nf(c.len / 1000, 1)} km al ${nf(c.avg, 1)} %, ${nf(c.gain)} m.</p>` + list(g, false) + (my.length ? `<p class="soft">Tus tiempos: ${my.slice(0, 3).map((t, i) => medal(i + 1) + ' ' + hms(t)).join(' · ')}</p>` : '')]); }
  box.className = 'rkB'; box.innerHTML = `<div class="row tabs" role="tablist">${tabs.map((t, i) => `<button role="tab" class="${i ? '' : 'sel'}" aria-selected="${!i}" data-i="${i}">${esc(t[0])}</button>`).join('')}</div><div class="rkP"></div>`;
  const show = i => { box.querySelector('.rkP').innerHTML = tabs[i][1]; for (const b of box.querySelectorAll('[role=tab]')) { b.classList.toggle('sel', +b.dataset.i === i); b.setAttribute('aria-selected', +b.dataset.i === i); } for (const b of box.querySelectorAll('[data-r]')) b.onclick = () => rivalRide(r, b.dataset.r); };
  box.querySelector('.tabs').onclick = e => { const b = e.target.closest('[data-i]'); if (b) show(+b.dataset.i); }; show(0);
}
/* Tus tiempos en esta ruta y en sus puertos, de mejor a peor, con todos tus entrenos guardados */
async function myTimes(r) {
  const key = rkey(r), oc = offi(r), rides = (await all('rides')).filter(x => x.state === 'done' && !x.demo && (x.rkey === key || x.routeId === r.id)), out = { total: [], climbs: {} };
  for (const x of rides) { const s = x.samples; if (!s?.length) continue; const tt = C.segTime(s, 0, oc.total - 5); if (tt && s[0].o?.d < 25) out.total.push(s.length); for (const c of oc.climbs) { const q = C.segTime(s, c.from, c.to); if (q) (out.climbs[c.key] ||= []).push(q.t); } }
  out.total.sort((a, b) => a - b); for (const k in out.climbs) out.climbs[k].sort((a, b) => a - b); return out;
}
let rival = null;
async function rivalRide(r, id) {
  try { const q = await fetch(`/api/ranking/rival?k=${encodeURIComponent(rkey(r))}&u=${encodeURIComponent(id)}`), j = await q.json(); if (!q.ok) throw new Error(j.error); rival = { name: j.name, color: j.color, t: j.t, g: j.g, key: rkey(r) }; }
  catch (e) { return toast(e.message || 'No se ha podido cargar esa marca.'); }
  $('dCard').close(); const d = sheet(`<div style="padding-top:34px"><h2>Contra ${esc(rival.name)}</h2><p>Su marca en esta ruta es de <b>${hms(rival.t)}</b>. Verás su punto en el perfil y en el mapa, y cuánto le sacas o te saca.</p><div class="row">${PREVIEW ? '' : `<button class="main" data-a="go">${ico('i-play')}Hacer la ruta</button>`}<button data-a="sim">Simular</button></div></div>`);
  const rv = rival; for (const b of d.querySelectorAll('[data-a]')) b.onclick = () => { d.close(); openRide(r, b.dataset.a === 'sim', null, 0, { rival: rv }); };
}
/* El sobrevuelo carga MapLibre solo cuando hace falta */
let mlP = null;
const loadMl = () => mlP ||= new Promise((ok, ko) => { if (self.maplibregl) return ok(); const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/maplibre/maplibre-gl.css'; document.head.append(l); const e = document.createElement('script'); e.src = '/maplibre/maplibre-gl.js'; e.onload = ok; e.onerror = () => { mlP = null; ko(new Error('No se ha podido cargar el mapa 3D.')); }; document.head.append(e); });
async function openVuelo(o) {
  if (PREVIEW) return toast('El sobrevuelo está en la versión para el ordenador.'); if (OFF) return toast('El sobrevuelo necesita internet para cargar la foto aérea y el relieve.');
  toast('Preparando el sobrevuelo…'); try { await loadMl(); } catch (e) { return toast(e.message); }
  if (!Vuelo.ok()) return toast('Este navegador no puede mostrar mapas en 3D. Prueba con Chrome, Edge o Safari actualizados.');
  $('toast').hidden = true; const open = document.querySelector('dialog[open]'); open?.close(); self.cotaVuelo = new Vuelo(document.body, { ...o, onClose: () => { self.cotaVuelo = null; } });
}
/* ---------- Progreso ---------- */
const DUR = [[5, '5 segundos'], [60, '1 minuto'], [300, '5 minutos'], [1200, '20 minutos']];
const monday = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; };
/* Calendario mensual: cada entreno con su carga, y la forma (CTL, 42 días), la fatiga (ATL, 7 días) y la frescura (TSB) de cada día */
const cal = { m: null, done: [] };
function fitness(done, from, to) { // del primer entreno a «to», día a día
  const day = t => Planes.ymd(t), L = {}; for (const r of done) { const s = r._sum ||= C.summarize(r.samples), k = day(r.start); L[k] = (L[k] || 0) + C.load(s, r.ftp || cfg.ftp); }
  const first = done.length ? Math.min(...done.map(r => r.start)) : +from, o = {}; let ctl = 0, atl = 0;
  for (let d = new Date(Math.min(first, +from)); d <= to; d.setDate(d.getDate() + 1)) { const k = day(d), l = L[k] || 0, tsb = ctl - atl; ctl += (l - ctl) / 42; atl += (l - atl) / 7; o[k] = { l, ctl, atl, tsb }; }
  return o;
}
function calendar(done) {
  cal.done = done; const now = new Date(); cal.m ||= new Date(now.getFullYear(), now.getMonth(), 1); const m0 = cal.m, m1 = new Date(m0.getFullYear(), m0.getMonth() + 1, 0), today = Planes.ymd(now);
  const lbl = $('calF'); lbl.dataset.m = Planes.ymd(m0); $('calM').textContent = m0.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }).replace(/^./, c => c.toUpperCase());
  const F = fitness(done, m0, new Date(Math.max(+m1, +now))), byDay = {}; for (const r of done) (byDay[Planes.ymd(r.start)] ||= []).push(r);
  const t = F[today] || { ctl: 0, atl: 0, tsb: 0 }; $('calF').innerHTML = cfg.ftp ? [['Forma hoy', nf(t.ctl)], ['Fatiga hoy', nf(t.atl)], ['Frescura hoy', (t.tsb > 0 ? '+' : '') + nf(t.tsb)], ['Carga del mes', nf([...Array(m1.getDate())].reduce((a, _, i) => a + (F[Planes.ymd(new Date(m0.getFullYear(), m0.getMonth(), i + 1))]?.l || 0), 0))]].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('') : '<p class="soft">Pon tu FTP en Ajustes para calcular la carga, la forma y la fatiga.</p>';
  let h = Planes.DIAS ? Planes.DIAS.map(d => `<small>${d.slice(0, 3)}</small>`).join('') : ''; for (let i = 0; i < (m0.getDay() + 6) % 7; i++) h += '<span></span>';
  for (let d = 1; d <= m1.getDate(); d++) { const k = Planes.ymd(new Date(m0.getFullYear(), m0.getMonth(), d)), rs = byDay[k] || [], f = F[k];
    h += `<button type="button" class="calD${k === today ? ' hoy' : ''}${rs.length ? ' con' : ''}" data-k="${k}"${rs.length ? '' : ' tabindex="-1"'} aria-label="${d}${rs.length ? `, ${rs.length} entreno${rs.length > 1 ? 's' : ''}, carga ${nf(f?.l || 0)}` : ''}"><i>${d}</i>${rs.length ? `<b>${nf(f?.l || 0)}</b><small>${rs.length > 1 ? rs.length + ' entrenos' : esc(rs[0].name || '').slice(0, 18)}</small>` : ''}</button>`; }
  $('calG').innerHTML = h;
  $('calG').querySelectorAll('.con').forEach(b => b.onclick = () => { const rs = byDay[b.dataset.k]; if (rs.length === 1) return summary(rs[0]); const d = sheet(`<h2>${Planes.fecha ? Planes.fecha(b.dataset.k) : b.dataset.k}</h2><ul class="calLst">${rs.map(r => `<li><button type="button" data-id="${r.id}">${esc(r.name || 'Entreno')}<small>${hm((r._sum ||= C.summarize(r.samples)).time)}, carga ${nf(C.load(r._sum, r.ftp || cfg.ftp))}</small></button></li>`).join('')}</ul>`); d.querySelectorAll('[data-id]').forEach(x => x.onclick = () => { d.close(); summary(rs.find(r => r.id === x.dataset.id)); }); });
  { const [x, w, h] = ctx2($('calC')), days = m1.getDate(), pts = Array.from({ length: days }, (_, i) => F[Planes.ymd(new Date(m0.getFullYear(), m0.getMonth(), i + 1))] || null), vals = pts.filter(Boolean).flatMap(p => [p.ctl, p.atl, p.tsb]);
    const lo = Math.min(-10, ...vals), hi = Math.max(20, ...vals), Y = v => 10 + (hi - v) / (hi - lo) * (h - 34), X = i => 30 + i / Math.max(1, days - 1) * (w - 44);
    x.strokeStyle = '#333'; x.lineWidth = 1; x.beginPath(); x.moveTo(30, Y(0)); x.lineTo(w - 14, Y(0)); x.stroke(); x.fillStyle = '#888'; x.font = '500 14px Barlow,sans-serif'; x.textAlign = 'right'; x.fillText('0', 24, Y(0) + 5);
    x.textAlign = 'center'; for (const d of [1, 8, 15, 22, days]) x.fillText(d, X(d - 1), h - 6);
    for (const [k, c] of [['ctl', '#5aa6ff'], ['atl', '#ff5a4f'], ['tsb', '#ffd60a']]) { x.strokeStyle = c; x.lineWidth = 3; x.beginPath(); let on = false; pts.forEach((p, i) => { if (!p) return; on ? x.lineTo(X(i), Y(p[k])) : x.moveTo(X(i), Y(p[k])); on = true; }); x.stroke(); }
    const ti = pts.findIndex((_, i) => Planes.ymd(new Date(m0.getFullYear(), m0.getMonth(), i + 1)) === today); if (ti >= 0) { x.fillStyle = '#fff6'; x.fillRect(X(ti) - 1, 8, 2, h - 30); } }
}
$('calP').onclick = () => { cal.m = new Date(cal.m.getFullYear(), cal.m.getMonth() - 1, 1); calendar(cal.done); };
$('calN').onclick = () => { cal.m = new Date(cal.m.getFullYear(), cal.m.getMonth() + 1, 1); calendar(cal.done); };
function progress(done) {
  const w0 = monday(Date.now()), W = Array.from({ length: 8 }, (_, i) => { const d = new Date(w0); d.setDate(d.getDate() - 7 * (7 - i)); return { d, t: 0, km: 0, up: 0, tss: 0 }; });
  for (const r of done) { const s = r._sum ||= C.summarize(r.samples), m = +monday(r.start), w = W.find(q => +q.d === m); if (w) { w.t += s.time; w.km += s.dist / 1000; w.up += s.up; w.tss += C.load(s, r.ftp || cfg.ftp); } }
  const n = W[7]; $('wk').innerHTML = [['Tiempo', n.t ? hm(n.t) : '0 min'], ['Distancia', nf(n.km) + ' km'], ['Subida', nf(n.up) + ' m'], ['Carga', cfg.ftp ? nf(n.tss) : 'Pon tu FTP']].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
  { const [x, w, h] = ctx2($('weeks')), mx = Math.max(3600, ...W.map(q => q.t)), bw = w / 8; x.font = '500 15px Barlow,sans-serif'; x.textAlign = 'center'; W.forEach((q, i) => { const H = q.t / mx * (h - 56), X = i * bw + bw * .14; x.fillStyle = i === 7 ? '#ffd60a' : '#5a5a5a'; x.fillRect(X, h - 28 - Math.max(3, H), bw * .72, Math.max(3, H)); x.fillStyle = '#fff'; if (q.t) x.fillText(q.t < 3600 ? Math.round(q.t / 60) + ' min' : nf(q.t / 3600, 1) + ' h', X + bw * .36, h - 36 - H); x.fillStyle = '#adadad'; if (bw > 46 || i % 2) x.fillText(i === 7 ? 'Ahora' : q.d.getDate() + '/' + (q.d.getMonth() + 1), X + bw * .36, h - 7); }); }
  const B = DUR.map(([sec, name]) => { let m = null; for (const r of done) { const v = (r._best ||= DUR.map(q => C.best(r.samples, q[0])))[DUR.findIndex(q => q[0] === sec)]; if (v && (!m || v > m.v)) m = { v, r }; } return [name, m]; });
  $('recs').innerHTML = B.map(([a, m]) => `<span>${a}</span><b>${m ? nf(m.v) + ' W' : '--'}</b><small>${m ? new Date(m.r.start).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : ''}</small>`).join('');
  let f = 0; for (const r of done) if (Date.now() - r.start < 90 * 864e5 && r._best[3]) f = Math.max(f, Math.round(r._best[3] * .95));
  ftpChart();
  $('ftpTip').innerHTML = f > cfg.ftp ? `<p style="margin-bottom:12px">Tu mejor marca de 20 minutos apunta a un FTP de ${f} W.</p><button class="main">Usar ${f} W</button>` : ''; const b = $('ftpTip').querySelector('button'); if (b) b.onclick = () => useFtp(f);
}
function useFtp(w) { cfg.ftp = w; const t = new Date().toISOString().slice(0, 10); cfg.ftpLog = (cfg.ftpLog || []).filter(x => x[0] !== t).concat([[t, w]]).slice(-100); saveCfg('ftp'); saveCfg('ftpLog'); toast(`FTP actualizado a ${w} W.`); if (!$('home').hidden) home(); }
for (const b of document.querySelectorAll('.arrow')) b.onclick = () => { const q = b.dataset.rail ? $(b.dataset.rail) : b.closest('.shelf').querySelector('.rail'); q.scrollBy({ left: b.dataset.d * q.clientWidth * .8, behavior: still.matches ? 'auto' : 'smooth' }); };
addEventListener('scroll', () => $('bar').classList.toggle('solid', scrollY > 60), { passive: true });
$('bGpx').onclick = () => $('file').click(); $('bPlan').onclick = () => editPlan();
async function addFiles(fs) {
  let n = 0; for (const f of fs) try { const g = C.parseGpx(await f.text()); C.buildRoute(g.pts, cfg); await put('routes', { id: uid(), name: g.name || f.name.replace(/\.gpx$/i, ''), created: Date.now() + n, pts: g.pts }); n++; } catch (e) { toast(`${f.name}: ${e.message}`); }
  if (n) { clearFilters(); home(); }
}
$('file').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
const over = v => document.body.classList.toggle('over', v);
addEventListener('dragover', e => { if ($('home').hidden) return; e.preventDefault(); over(true); });
addEventListener('dragleave', e => { if (!e.relatedTarget) over(false); });
addEventListener('drop', e => { e.preventDefault(); over(false); if (!$('home').hidden) addFiles([...e.dataTransfer.files]); });
function example() { const q = self.COTA_RUTA; return { id: uid(), name: q.name, credit: q.credit, created: Date.now(), pts: q.ida.concat(q.ida.slice(0, -1).reverse()) }; }
async function firstRun() { try { if (localStorage.getItem('cota-ej-' + user.id)) return; localStorage.setItem('cota-ej-' + user.id, '1'); } catch {} if (!(await all('routes')).length) await put('routes', example()); }

/* ---------- Entreno ---------- */
let ride = null, rec = null, demo = false, lastCtl = 0, lastSent = null, lastSentT = 0, lastSave = 0, lastDraw = 0, lock = null, timer = null, finishing = false;
const last = (a, k = 1) => a.length ? a[a.length - k] : null;
const toTop = () => scrollTo({ top: 0, left: 0, behavior: 'instant' }); // sin animación: en el iPhone la subida suave se cortaba al dibujar la página y te dejaba abajo
for (const e of ['touchstart', 'wheel', 'keydown']) addEventListener(e, () => { summary.touched = true; }, { passive: true });
const unzip = () => { clearInterval(timer); timer = setInterval(pump, 200); toTop(); draw(true); };
function openPower(plan, sim = false, prev = null, pct = 60) {
  if (!cfg.ftp) { toast('Primero pon tu FTP.'); return $('bSettings').click(); }
  if (!sim && !bike.ok) return toast('Conecta primero la bicicleta.');
  demo = !!sim; finishing = false; const ftp = prev ? prev.ftp : cfg.ftp;
  ride = new C.PowerRide(plan ? plan.blocks : null, { rider: cfg.rider, bike: cfg.bike, ftp, pct, sim: demo, warp: demo ? +$('warp').value : 1, fcMax: cfg.fcMax || 185 });
  if (plan?.blocks.some(b => b.hz) && !cfg.fcMax) toast('Uso 185 ppm como pulso máximo. Pon el tuyo en tu perfil para que las zonas sean exactas.'); if (plan?.blocks.some(b => b.hz) && !sim && !hrm.ok) toast('Conecta el pulsómetro: en los bloques por pulso, la bici ajusta los vatios según tu pulso.');
  if (prev) { rec = prev; ride.samples = prev.samples; ride.pauses = prev.pauses || []; ride.d = last(prev.samples).d; ride.el = prev.el ?? prev.samples.length; ride.adj = prev.adj ?? ride.adj; if (prev.ftpT) { ride.ftpT = prev.ftpT; ride.cfg.ftp = prev.ftpT.ftp; } const p = last(ride.pauses); if (!p || p[1] != null) ride.pauses.push([last(prev.samples).t + 1000, null]); }
  else rec = { id: uid(), kind: 'power', name: plan ? plan.name : 'Entreno libre por potencia', plan: plan ? { name: plan.name, blocks: plan.blocks, ...(plan.sp ? { sp: plan.sp } : {}) } : null, ftp, demo, state: 'live', start: 0, samples: ride.samples, pauses: ride.pauses, ...(plan?.ps ? { ps: plan.ps } : {}), ...(plan?.pp ? { pp: plan.pp } : {}), ...(plan?.sid ? { sid: plan.sid } : {}) };
  $('home').hidden = $('sum').hidden = true; $('ride').hidden = false; if (demo) live.gear = null; gearPlace(); gearPaint(); $('ride').className = 'pw'; $('warpL').hidden = !demo; $('bSkip').hidden = !plan; $('adjL').textContent = plan ? 'Intensidad' : 'Objetivo'; $('pL1').textContent = plan ? 'Queda del bloque' : 'Trabajo'; lastBlock = ride.block()?.i; $('rName').textContent = rec.name; if (!prev && plan?.test) rec.test = true;
  const sp = pwMus() === 'spotify'; $('ride').classList.toggle('consp', sp); drawPower.cd = -1; $('cdn').hidden = true; // un solo reproductor: Spotify (con la lista del entreno, si tiene) o la música de Cota
  if (sp) { self.CotaSpot?.open(plan?.sp || ''); for (const t of [100, 1200, 4000]) setTimeout(() => ride?.flat && panelFit(), t); } // el reproductor quita alto: se reajustan los números
  $('bGo').textContent = prev ? 'Continuar' : 'Empezar'; lastSent = null; musUi(); unzip(); clsApply();
}
let lastBlock = 0, audio = null;
/* Música: se genera según el bloque actual y el siguiente. Solo en los entrenos por potencia. */
let dj = null;
/* Cada entreno suena distinto: el estilo (si es sorpresa) y la semilla se eligen al empezar. Con «Sonido en TV», la música la toca TV con esa misma semilla. */
let mix = null;
const mixNow = () => { if (!mix || mix.ride !== ride) { const k = MUSIC_GENRES.map(g => g[0]).filter(g => g !== 'sorpresa'); mix = { ride, g: k.includes(cfg.genre) ? cfg.genre : k[Math.floor(Math.random() * k.length)], seed: Math.floor(Math.random() * 1e9) }; } return mix; };
const onTv = () => cfg.tvSound && net.on && net.clients > 0;
function musState() { // lo que necesita TV para tocar
  if (!cfg.music || spOn() || !onTv() || !ride?.flat || ride.state === 'ready') return null; const m = mixNow(), b = ride.block(), w = ride.cfg.warp || 1, nx = b && ride.plan[b.i + 1], run = ride.state === 'riding' && !ride.auto;
  return { g: m.g, seed: m.seed, vol: cfg.vol / 100, run, pct: ride.pct(), key: b ? b.i : 0, nx: run && nx ? { p: nx.p * ride.adj / 100, in: Math.max(0, b.left / w - (Date.now() - ride.last) / 1000) } : null };
}
const spOn = () => !!(ride?.flat && $('ride').classList.contains('consp')); // con Spotify elegido, la música de Cota no suena
const pwMus = () => cfg.pwMusic === 'spotify' || cfg.pwMusic === 'ia' ? cfg.pwMusic : self.CotaSpot?.S.st?.connected ? 'spotify' : 'ia'; // automático: Spotify si está conectado
function djOn() { if (dj || spOn() || !cfg.music || !ride?.flat || ride.state === 'ready' || onTv()) return; try { audio ||= new AudioContext(); audio.resume(); const m = mixNow(); dj = new Techno(audio, { genre: m.g, seed: m.seed }); dj.volume(cfg.vol / 100); } catch (e) { log('música: ' + e.message); toast('No se ha podido iniciar la música.'); } }
function djOff() { if (!dj) return; const d = dj; dj = null; d.volume(0); setTimeout(() => d.vol.disconnect(), 400); }
function djTick() {
  if (dj && (onTv() || spOn())) djOff(); else if (!dj && cfg.music) djOn();
  if (!dj || !ride?.flat) return; const on = ride.state === 'riding' && !ride.auto, b = ride.block(), w = ride.cfg.warp || 1, nx = b && ride.plan[b.i + 1]; if (dj._q !== on) { dj._q = on; dj.muffle(!on); dj.quietAt = Date.now(); }
  if (!on && Date.now() - dj.quietAt > 20000) return; // en pausa suena apagada y a los 20 segundos calla
  dj.advance(audio.currentTime + .8, { pct: ride.pct(), key: b ? b.i : 0, next: on && nx ? { p: nx.p * ride.adj / 100, in: Math.max(0, b.left / w - (Date.now() - ride.last) / 1000) } : null });
}
function musUi() { $('bMus').classList.toggle('lit', cfg.music); $('bMus').setAttribute('aria-pressed', cfg.music); $('musV').value = cfg.vol; $('musG').value = cfg.genre; }
$('musG').innerHTML = MUSIC_GENRES.map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
$('musG').onchange = e => { cfg.genre = e.target.value; saveCfg(); mix = null; djOff(); djOn(); };
function beep() { if (dj) return; if (onTv()) { net.bp = (net.bp || 0) + 1; return; } try { audio ||= new AudioContext(); for (let i = 0; i < 3; i++) { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .18; o.frequency.value = i === 2 ? 990 : 660; g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + .15); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .16); } } catch {} }
function adjust(n) { if (!ride?.flat || ride.state === 'done') return; ride.adjust(n); draw(true); }
function openRide(r, sim = false, prev = null, from = 0, opts = {}) {
  if (!sim && !bike.ok) return toast('Conecta primero la bicicleta.');
  demo = !!sim; finishing = false;
  ride = new C.Ride(build(r), { rider: cfg.rider, bike: cfg.bike, difficulty: cfg.difficulty, coast: cfg.coast, sim: demo, warp: demo ? +$('warp').value : 1 });
  if (prev) { rec = prev; ride.samples = prev.samples; ride.pauses = prev.pauses || []; ride.d = last(prev.samples).d; const p = last(ride.pauses); if (!p || p[1] != null) ride.pauses.push([last(prev.samples).t + 1000, null]); }
  else rec = { id: uid(), routeId: r.id, rkey: rkey(r), name: r.name, demo, ftp: cfg.ftp, state: 'live', start: 0, samples: ride.samples, pauses: ride.pauses, smooth: cfg.smooth, maxGrade: cfg.maxGrade, ...(opts.ps ? { ps: opts.ps } : {}) };
  curRoute = r; rival = opts.rival || null; ride.rival = rival; if (rival) { rec.rival = rival.name; from = 0; }
  $('home').hidden = $('sum').hidden = true; $('ride').hidden = false; if (demo) live.gear = null; gearPlace(); gearPaint(); $('ride').className = ''; $('diff').value = cfg.difficulty; $('diffO').textContent = cfg.difficulty + ' %';
  $('warpL').hidden = !demo; $('fromL').hidden = !!prev; $('from').value = 0; $('from').max = Math.floor(ride.route.total / 1000); if (prev && prev.samples[0].o) ride.o = prev.samples[0].o; $('bGo').textContent = prev ? 'Continuar' : 'Empezar'; lastSent = null; $('rName').textContent = r.name; ghost = rival ? C.ghostSamples(rival.g) : null; $('gL').textContent = rival ? 'Contra ' + rival.name : 'Tu mejor marca'; $('fromL').hidden = !!prev || !!rival; $('bGrp').hidden = !!prev || PREVIEW; if (!prev && from) { ride.from(from); $('from').value = nf(ride.d / 1000, 1).replace(',', '.'); } pastRides = null; const me = ride; all('rides').then(q => { if (ride === me) pastRides = q.filter(x => x.state === 'done' && x.routeId === r.id && !!x.demo === demo && x.samples.length > 30); if (prev && ride === me) pickGhost(); }); unzip(); satOpen(ride.route); self.CotaSpot?.open();
}
let ghost = null, pastRides = null, curRoute = null;
/* Los demás en el perfil y el mapa: tu marca o tu rival, y el grupo. Entre un dato y el siguiente se mueven con su velocidad. */
function others(n) {
  const o = []; if (ghost && n) o.push({ id: 'g', name: rival ? rival.name : '', color: rival ? rival.color : '#b9b9b9', d: ghost[Math.min(n, ghost.length) - 1].d });
  if (grp?.on && grp.key === rec?.rkey) for (const m of grp.others) if (m.d != null && m.ago < 15000) o.push({ id: m.id, name: m.name, color: m.color, d: Math.min(ride.route.total, m.d + (m.st === 'riding' ? (m.v || 0) * Math.min(2, (Date.now() - grp.at) / 1000) : 0)) });
  return o;
}
/* Marca a batir: el entreno que antes llegó más lejos saliendo del mismo punto. */
function pickGhost() {
  if (rival) return; const c = (pastRides || []).filter(x => Math.abs((x.samples[0].o?.d || 0) - ride.o.d) < 50); if (!c.length) return; const far = Math.max(...c.map(x => last(x.samples).d));
  ghost = c.filter(x => last(x.samples).d > far - 100).sort((a, b) => a.samples.length - b.samples.length)[0].samples;
}
const wake = async () => { try { if ((ride || tvOn) && document.visibilityState === 'visible' && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen'); } catch {} };
document.addEventListener('visibilitychange', wake);
let lastSync = Date.now(); document.addEventListener('visibilitychange', async () => { // al volver a la pestaña, trae lo hecho en otro aparato
  if (document.visibilityState !== 'visible' || !user || PREVIEW || ride || $('home').hidden || document.querySelector('dialog[open]') || Date.now() - lastSync < 60000) return; lastSync = Date.now(); if (await sync().catch(() => false) && !ride && !$('home').hidden) home(); });
function reading(now) {
  if (demo && ride.flat) { const w = ride.auto ? ride.watts() / 2 : ride.watts(), p = Math.max(20, w + 9 * Math.sin(now / 700) + 6 * Math.sin(now / 260)), dt = Math.min(5, (now - (live.ht || now)) / 1000) * (ride.cfg.warp || 1); live.ht = now; live.hs ??= 95; live.hs += (62 + p / ride.cfg.ftp * 96 - live.hs) * Math.min(1, dt / 28); onPower(p, now); live.c = reading.cad ?? (ride.cadence() || 88) + 3 * Math.sin(now / 1300); /* reading.cad: cadencia fija para probar */ gearSet(C.gearFor(ride.v, live.c, 0, cfg.drive)); return { p, c: live.c, h: Math.round(live.hs + 2 * Math.sin(now / 5000)) }; }
  if (demo) { const g = ride.route.gradeAt(ride.d), p = 170 + C.clamp(g, -6, 9) * 11 + 14 * Math.sin(now / 900) + 8 * Math.sin(now / 310); onPower(p, now); live.c = 86 - C.clamp(g, 0, 10) * 1.6 + 3 * Math.sin(now / 1300); if (now - live.gearAt > 1500) gearSet(C.gearFor(ride.v, live.c, g, cfg.drive)); return { p, c: live.c, h: Math.round(128 + p / 12 + 4 * Math.sin(now / 5000)) }; }
  /* La bici reparte los datos en avisos distintos y, al parar, puede seguir mandando unos y no otros. Cada dato caduca por su cuenta.
     Además, vatios y cadencia idénticos durante 6 segundos (10 si no hay vatios) son una lectura congelada: pedaleando siempre varían algo. */
  const old = t => !bike.ok || now - t > 3000, frozen = !ride.flat && now - live.tChg > (live.p ? 6000 : 10000);
  if (old(live.tC) || frozen) live.c = 0;
  if (old(live.tP) || frozen || (live.tC0 && !old(live.tC) && now - live.tC0 > 2000)) { live.p = 0; live.hist.length = 0; }
  const on = live.p > 0 || live.c > 0; if (on !== live.on) { live.on = on; log(on ? 'pedaleo' : `parada${frozen ? ', lectura congelada' : ''}: potencia hace ${now - live.tP} ms, cadencia hace ${now - live.tC} ms`); for (const k in live.raw) log('  aviso ' + k, live.raw[k]); }
  return { p: live.p, c: live.c, h: hrm.ok && now - live.tHr < 10000 ? live.h : null };
}
let busyPump = false;
function pump() { // lo llaman el reloj y cada aviso Bluetooth, así no se frena en segundo plano
  if (!ride || finishing || busyPump) return; busyPump = true;
  try {
    const now = Date.now(), r = reading(now); ride.r = r; ride.tick(now, r);
    if (now - lastCtl >= 500) {
      const dt = Math.min(2, (now - lastCtl) / 1000), c = ride.flat ? ride.command(dt, r.c || 0) : { k: 'g', v: ride.bikeGrade(dt) }; lastCtl = now;
      if (!demo && bike.ok && (!lastSent || c.k !== lastSent.k || Math.abs(c.v - lastSent.v) >= (c.k === 'g' ? .05 : 1) || (now - lastSentT > 5000 && (c.k === 'g' || ctl.fails)))) { lastSent = c; lastSentT = now; pushCmd(c); }
    }
    if (ride.plan) { const b = ride.block().i; if (b !== lastBlock) { lastBlock = b; if (ride.state !== 'done') beep(); } }
    djTick();
    if (now - lastSave > 10000 && ride.samples.length) { lastSave = now; persist(); }
    if (ride.state === 'done') return void finish(); if (now - lastDraw > 180) { lastDraw = now; draw(); }
  } finally { busyPump = false; }
}
const persist = () => { if (ride.flat) { rec.el = ride.el; rec.adj = ride.adj; } rec.start = rec.start || ride.samples[0]?.t || Date.now(); return put('rides', rec).catch(() => toast('No se puede guardar el entreno en el navegador. Queda poco espacio.')); };
function climbBox(rt, d, kv) {
  const k = rt._cl ||= C.climbs(rt), i = k.findIndex(c => d < c.to), c = k[i]; let h;
  if (!c) h = k.length ? '<span>Subidas</span><strong>Ya están todas hechas</strong>' : '<span>Subidas</span><strong>Ninguna destacada</strong>';
  else if (d < c.from) h = `<span>Próxima${c.cat ? ', ' + c.cat : ' subida'}</span><strong>En ${nf((c.from - d) / 1000, 1)} km</strong><span>${nf(c.len / 1000, 1)} km al ${nf(c.avg, 1)} %</span>`;
  else h = `<span>Subida ${i + 1} de ${k.length}</span><strong>Quedan ${nf((c.to - d) / 1000, 2)} km y ${nf(Math.max(0, rt.at(c.to).ele - rt.at(d).ele))} m</strong><div><i style="width:${Math.round((d - c.from) / c.len * 100)}%"></i></div>`;
  if ($('climb')._h !== h) { $('climb')._h = h; $('climb').innerHTML = h; }
}
function say(set, ready) {
  let msg = ''; if (demo) msg = 'Simulación, velocidad x' + ride.cfg.warp; if (ride.state === 'ready' && !demo) msg = ready; if (!demo && ride.auto && ride.state === 'riding') msg = rec.test && ride.samples.length > 300 ? 'Si ya no puedes más, pulsa Terminar' : 'Pedalea para avanzar'; if (ride.state === 'paused') msg = 'En pausa';
  $('diffB').textContent = !demo && bike.ok && ctl.confirmed != null ? `La bici está al ${nf(ctl.confirmed, 1)} %` : '';
  if (!demo && !bike.ok) msg = 'Bici desconectada, reconectando'; else if (!demo && ride.state === 'riding' && Date.now() - Math.max(live.tP || 0, live.tC || 0, live.tB || 0) > 8000) msg = 'No llegan datos de la bici. Si está abierta en el ordenador o en otra app, ciérrala allí y vuelve a conectar.'; else if (!demo && ctl.fails > 2) msg = 'La bici no responde a los cambios de pendiente';
  $('msg').hidden = !msg; set('msg', msg);
}
/* Barras de los bloques, con la potencia real encima. `segs`: {s, p} y `trace`: muestras. */
const zone = p => p < 56 ? '#7d7d7d' : p < 76 ? '#3b82b8' : p < 91 ? '#4fa362' : p < 106 ? '#f5c518' : p < 121 ? '#f0802b' : '#e23b2e';
function blocks(cv, segs, ftp, trace = null, pos = null, minSpan = 0, left = 0) {
  const [x, W, h] = ctx2(cv), w = W - left, total = Math.max(minSpan, segs.reduce((t, b) => t + b.s, 0)) || 1, top = Math.max(125, ...segs.map(b => b.p + 12)), Y = p => h - Math.min(p, top) / top * (h - 8); let a = 0;
  x.font = '600 17px "Barlow Condensed",sans-serif'; x.textAlign = 'center';
  for (const b of segs) { const X = left + a / total * w, bw = b.s / total * w; x.fillStyle = zone(b.p); x.globalAlpha = pos != null && a + b.s <= pos ? .55 : 1; x.fillRect(X, Y(b.p), Math.max(1, bw - (bw > 4 && !b.run ? 1.5 : 0)), h); x.globalAlpha = 1; if (bw > 46 && !b.run) { const up = Y(b.p) - 7 < 16; x.fillStyle = up ? '#000' : '#fff'; x.fillText(b.man ? 'A tope' : b.hz ? 'Z' + b.hz + ' pulso' : Math.round(b.p) + ' %', X + bw / 2, up ? Y(b.p) + 20 : Y(b.p) - 7); } if (b.hz && !b.run) { x.fillStyle = 'rgba(255,90,77,.9)'; x.fillRect(X, h - 5, Math.max(1, bw - 1.5), 5); }
    if ((b.pos || b.sw) && bw > 2) for (const [s0, s1] of C.pieSpans(b, b.o || 0, b.s)) { const sx = X + s0 / total * w, sw = (s1 - s0) / total * w, y0 = Y(b.p), bh = h - y0; if (sw < .8) continue; x.save(); x.beginPath(); x.rect(sx, y0, Math.max(1, Math.min(sw, X + bw - 1.5 - sx)), bh); x.clip(); x.strokeStyle = 'rgba(0,0,0,.32)'; x.lineWidth = 4; x.beginPath(); for (let k = -bh; k < sw + bh; k += 14) { x.moveTo(sx + k, h); x.lineTo(sx + k + bh, y0); } x.stroke(); x.restore(); if (sw > 58 && bh > 48) { x.fillStyle = '#000'; x.font = '700 15px "Barlow Condensed",sans-serif'; x.fillText('DE PIE', sx + sw / 2, h - 10); x.font = '600 17px "Barlow Condensed",sans-serif'; } } // de pie: rayado, también en los saltos dentro del bloque
    a += b.s; }
  x.setLineDash([6, 5]); x.strokeStyle = '#ffffffb0'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(left, Y(100)); x.lineTo(W, Y(100)); x.stroke(); x.setLineDash([]); x.textAlign = 'right'; x.fillStyle = '#fff'; if (h > 150) x.fillText('FTP', W - 8, Y(100) - 6);
  if (trace && trace.length > 1) { const st = Math.max(1, Math.round(trace.length / w * 2)), line = (c, lw) => { x.strokeStyle = c; x.lineWidth = lw; x.lineJoin = 'round'; x.beginPath(); for (let i = 0; i < trace.length; i += st) { let q = 0, k = 0; for (let j = i; j < Math.min(trace.length, i + st); j++) { q += trace[j].p; k++; } x.lineTo(left + i / total * w, Y(q / k / ftp * 100)); } x.stroke(); }; line('#000', 6); line('#fff', 2.5); }
  if (pos != null) { // dónde vas: el bloque actual recuadrado y una marca gruesa con flecha
    let s0 = 0; for (const b of segs) { if (pos < s0 + b.s || b === last(segs)) { if (!b.run) { const X = left + s0 / total * w, bw = b.s / total * w; x.strokeStyle = '#fff'; x.lineWidth = 3; x.strokeRect(X + 1.5, Y(b.p) + 1.5, Math.max(2, bw - 3), h - Y(b.p) - 1.5); } break; } s0 += b.s; }
    const px = left + pos / total * w, m = Math.max(5, Math.min(9, h / 30)); x.fillStyle = '#000a'; x.fillRect(px - m / 2 - 2, 0, m + 4, h); x.fillStyle = '#ffd60a'; x.fillRect(px - m / 2, 0, m, h);
    x.beginPath(); x.moveTo(px - m * 1.8, 0); x.lineTo(px + m * 1.8, 0); x.lineTo(px, m * 2.4); x.closePath(); x.fill(); }
}
const doneSegs = (s, ftp, run) => { const o = []; for (const q of s) { const l = last(o); if (l && (l.tg === q.tg || (q.th && l.th)) && l.b === q.b) { l.s++; if (q.th) l.p = (l.p * (l.s - 1) + q.tg / ftp * 100) / l.s; } else o.push({ s: 1, tg: q.tg, th: q.th, b: q.b, p: q.tg / ftp * 100, run }); } return o; };
const pwPct = () => cfg.pwUnit === 'pct' && !!ride?.cfg?.ftp; // mostrar la potencia como % de tu FTP
const posOf = q => C.pieAt(q, 0); // postura con la que empieza el bloque: de pie (salto) o sentado. Con sw, cambia dentro del bloque
function vpLabel() { const l = $('vP').previousElementSibling, t = ride?.flat && pwPct() ? 'Potencia, % de tu FTP' : 'Potencia, W'; if (l.textContent !== t) l.textContent = t; }
function drawPower(set, kv, r, n) {
  const b = ride.block(), ftp = ride.cfg.ftp, w = ride.watts(), km = ride.d / 1000, pc = pwPct(), P = ride.plan, A = ride.adj / 100;
  const tgt = pp => pc ? nf(pp) + ' %' : nf(ftp * pp / 100) + ' W';
  const man = ride.manual(); set('pW', man ? 'A tope' : tgt(ride.pct())); set('pPct', man ? 'Carga a mano: súbela con los botones de la bici' : pc ? `${nf(w)} W, con tu FTP de ${nf(ftp)} W` : `${nf(ride.pct())} % de tu FTP (${nf(ftp)} W)`);
  if (ride.ftpT && !rec.ftpT) { rec.ftpT = ride.ftpT; toast(`Test hecho: ${nf(ride.ftpT.avg)} W de media en 5 minutos. Tu FTP queda en ${nf(ride.ftpT.ftp)} W y los bloques que quedan van con él.`); persist(); }
  const ht = ride.hrTarget(); $('pHr').hidden = !ht; if (ht) { set('pHr', `Pulso ${ht.bpm} ppm, zona ${ht.z} (${ht.lo}-${ht.hi})`); const h = r.h; $('pHr').style.color = !h ? '' : h < ht.lo ? 'var(--soft)' : h > ht.hi ? 'var(--bad)' : 'var(--ok)'; }
  let cd = 0, nx = null, pw = '', frac = 0, pos = false;
  if (b) {
    const q = P[b.i], tb = ride.el - b.start, si = C.swIn(q, tb); pos = C.pieAt(q, tb); nx = P[b.i + 1] || null; frac = C.clamp(b.left / Math.max(1, b.end - b.start), 0, 1);
    if (ride.state === 'riding' && b.left > 0) { // avisa del cambio de postura aunque la potencia no suba: 10 s antes si es al cambiar de bloque, 5 s si es un salto dentro del bloque
      if (si < b.left && si <= 5) pw = pos ? 'Prepárate para sentarte' : 'Prepárate para ponerte de pie';
      else if (b.left <= 10 && nx && posOf(nx) !== C.pieAt(q, q.s - .5)) pw = posOf(nx) ? 'Prepárate para ponerte de pie' : 'Prepárate para sentarte'; }
    set('pBkN', `Bloque ${b.i + 1} de ${P.length}`); $('pPos').hidden = false; set('pPos', pos ? 'De pie' : 'Sentado'); $('pPos').classList.toggle('up', pos); $('posB').hidden = !pos; set('posB', 'De pie'); $('posB').classList.add('up');
    set('pLeft', hms(Math.ceil(b.left))); set('pTot', hms(Math.ceil(ride.length - ride.el)));
    set('pNext', nx ? `${nx.man ? 'Test a tope' : nx.hz ? 'Pulso en zona ' + nx.hz : tgt(nx.p * A)} durante ${hms(nx.s)}` : 'Fin del entreno');
    set('pNextC', nx ? [nx.c ? `a ${nx.c} rpm` : '', nx.sw ? `saltos cada ${nx.sw} s` : posOf(nx) ? 'de pie' : pos ? 'sentado' : '', nx.man ? 'carga a mano' : ''].filter(Boolean).join(', ') : '');
    const up = nx && !nx.hz && !q.hz && (nx.p > q.p || nx.man); // la cuenta atrás solo avisa cuando el siguiente bloque es más duro
    if (cfg.cdown !== false && up && ride.state === 'riding' && !ride.auto && b.left > 0 && b.left <= 5) cd = Math.ceil(b.left);
  } else { set('pBkN', ''); set('pPos', ''); $('pPos').hidden = $('posB').hidden = true; kv('pLeft', nf(ride.samples.reduce((t, q) => t + q.p, 0) / 1000), 'kJ'); set('pNext', 'Libre'); set('pNextC', ''); set('pTot', 'Libre'); }
  set('posW', pw); $('posW').hidden = !pw;
  /* Si la cadencia cae por debajo de la mitad de la que toca (90 rpm si el bloque no dice), sale «Soltar carga» */
  const ctE = (b && P[b.i].c) || 90, cnow = live.c || 0, easeOn = !!ride.ease, showE = ride.state !== 'ready' && ride.state !== 'done' && (easeOn || cnow < ctE * .5);
  $('bEase').hidden = !showE; $('bEase').classList.toggle('on', easeOn); $('bEase').textContent = easeOn ? `Carga suelta: pedalea hasta ${ride.easeTo} rpm` : 'Soltar carga'; drawPower.frac = b ? frac : -1;
  for (const e of [$('pBar'), $('kBar')]) { e.hidden = !b; e.firstElementChild.style.width = (frac * 100).toFixed(1) + '%'; e.classList.toggle('end', !!b && b.left <= 10); }
  /* La potencia en color: verde dentro del ±5 % del objetivo, ámbar si te quedas corto y rojo si te pasas */
  const p3 = draw.p3 || 0, tw = ride.watts(), qb = b && P[b.i], big = panelF()[0], bigE = PWK.includes(big) || big === 'pct' ? $(PF_BASE[big] || 'pf-' + big) : null;
  const pcol = b && !qb.hz && !man && ride.state === 'riding' && tw > 0 && p3 >= 20 ? (p3 < tw * .95 ? 'lo' : p3 > tw * 1.05 ? 'hi' : 'ok') : '', COL = { ok: 'var(--ok)', lo: 'var(--warn)', hi: 'var(--bad)' };
  for (const e of [$('vP'), ...document.querySelectorAll('#lft .pfx b')]) { const c = e === bigE ? COL[pcol] || '' : ''; if (e.style.color !== c) e.style.color = c; }
  drawPower.pcol = bigE || cfg.pwClase ? pcol : '';
  if (cd !== drawPower.cd) { drawPower.cd = cd; const o = $('cdn'); o.hidden = !cd; if (cd) { set('cdnN', String(cd)); set('cdnT', nx.man ? 'Test de 5 minutos: a tope, carga a mano' : `Sube a ${tgt(nx.p * A)}${posOf(nx) ? ', de pie' : ''}`); o.classList.remove('go'); void o.offsetWidth; o.classList.add('go'); } }
  const ct = ride.cadence(), cc = Math.round(r.c || 0), dc = ct && cc >= 30 ? cc - ct : 0; $('pCadB').hidden = !ct; $('pDB').hidden = !!b; // la distancia solo en el entreno libre
  set('pCad', ct ? ct + ' rpm' : ''); set('pCadH', !ct ? '' : cc < 30 ? '' : dc < -3 ? 'Sube la cadencia' : dc > 3 ? 'Baja la cadencia' : 'Bien'); $('pCad').style.color = !ct || cc < 30 ? '' : Math.abs(dc) > 3 ? 'var(--bad)' : 'var(--ok)';
  set('vT', hms(n)); if (b) set('pD', ''); else kv('pD', nf(km, 2), 'km'); $('adjO').textContent = nf(ride.adj) + ' %';
  /* Modo clase: tres datos enormes */
  set('kPl', pc ? 'Potencia, % de tu FTP' : 'Potencia, W'); set('kPv', pc ? nf(p3 / ftp * 100) + ' %' : nf(p3)); set('kPs', man ? 'A tope, carga a mano' : b && qb.hz ? `Pulso en zona ${qb.hz}` : `Objetivo ${tgt(ride.pct())}`); $('kPv').style.color = COL[pcol] || '';
  set('kCv', nf(cc)); set('kCs', ct ? `Objetivo ${ct} rpm` : 'Cadencia libre'); $('kCv').style.color = $('pCad').style.color; drawPower.ccol = !ct || cc < 30 ? '' : Math.abs(dc) > 3 ? 'hi' : 'ok';
  set('kTl', b ? 'Queda del bloque' : 'Tiempo'); set('kTv', b ? hms(Math.ceil(b.left)) : hms(n)); set('kTs', b ? `Bloque ${b.i + 1} de ${P.length}, ${pos ? 'de pie' : 'sentado'}` : 'Entreno libre');
  blocks($('pv'), pvSegs(), ftp, ride.samples, n); say(set, 'Pulsa Empezar');
}
function clsApply() { const on = !!cfg.pwClase && !!ride?.flat; $('ride').classList.toggle('clase', on); $('bCls').setAttribute('aria-pressed', on); if (ride?.flat) { draw(true); requestAnimationFrame(() => ride?.flat && !on && panelFit()); } }
$('bEase').onclick = () => { if (!ride?.flat || ride.ease) return; const b = ride.block(), ct = (b && ride.plan[b.i].c) || 90; ride.ease = true; ride.easeTo = Math.round(ct * .9); lastSent = null; toast(`Carga suelta. Vuelve cuando llegues a ${ride.easeTo} rpm.`); draw(true); };
$('bCls').onclick = () => { cfg.pwClase = !cfg.pwClase; saveCfg('pwClase'); clsApply(); };
function pvSegs() {
  const b = ride.block(), ftp = ride.cfg.ftp, n = ride.samples.length, seen = {}, PS = q => q ? { pos: q.pos, sw: q.sw, so: q.so, man: q.man } : {};
  const past = doneSegs(ride.samples, ftp, true).map(q => { const o = seen[q.b] || 0; seen[q.b] = o + q.s; const pl = ride.plan?.[q.b]; return pl && (pl.pos || pl.sw || pl.man) ? { ...q, ...PS(pl), o } : q; });
  const fut = !b ? [{ s: Math.max(60, 600 - n, n * .12), p: ride.pct() }] : ride.plan.slice(b.i).map((q, i) => ({ s: i ? q.s : b.left, p: i || !q.hz ? q.p * (q.hz ? 1 : ride.adj / 100) : ride.pct(), hz: q.hz, man: q.man, ...PS(q), o: i ? 0 : q.s - b.left })).filter(q => q.s > 0);
  return past.concat(fut);
}
/* Panel a tu gusto: qué datos se ven durante el entreno, en qué orden y a qué tamaño. El primero va en grande */
const PF = { p3: ['Potencia 3 s', 'W'], p: ['Potencia', 'W'], p10: ['Potencia 10 s', 'W'], wkg: ['Vatios por kilo', 'W/kg'], c: ['Cadencia', 'rpm'], h: ['Pulso', 'ppm'], v: ['Velocidad', 'km/h'], g: ['Pendiente', '%'], ele: ['Altitud', 'm'], np: ['Potencia normalizada', 'W'], kj: ['Energía', 'kJ'], pct: ['De tu FTP', '%'] };
const PF_BASE = { p3: 'vP', c: 'vC', h: 'vH', v: 'vV' }, PF_DEF = ['p3', 'c', 'h', 'v'];
const PF_PW = ['p3', 'c', 'h'], PWK = ['p3', 'p', 'p10', 'np']; // en potencia, la velocidad no aporta: por defecto potencia, cadencia y pulso
const panelOwn = () => cfg.panel?.f?.length && cfg.panel.f.join() !== PF_DEF.join(); // elegido a mano (al guardar Ajustes se guarda también el de serie)
const panelF = () => panelOwn() ? cfg.panel.f : ride?.flat ? PF_PW : PF_DEF;
const pfUnit = key => ride?.flat && pwPct() && PWK.includes(key) ? '% FTP' : PF[key][1];
function panelApply() {
  const f = panelF(), lft = $('lft'), k = f.join() + (cfg.panel?.size || 'm') + (ride?.flat && pwPct() ? '%' : ''); if (lft._k === k) return; lft._k = k; lft.dataset.sz = cfg.panel?.size || 'm';
  lft.querySelectorAll('.pfx').forEach(e => e.remove());
  for (const [key, id] of Object.entries(PF_BASE)) { const box = $(id).parentElement, i = f.indexOf(key); box.hidden = i < 0; box.style.order = i < 0 ? '' : i; box.classList.toggle('pw0', i === 0); }
  f.forEach((key, i) => { if (PF_BASE[key]) return; const e = document.createElement('div'); e.className = 'pfx' + (i ? '' : ' pw0'); e.style.order = i; e.innerHTML = `<span>${PF[key][0]}${pfUnit(key) ? ', ' + pfUnit(key) : ''}</span><b id="pf-${key}">--</b><small></small>`; const g = $('gear'); g.parentElement === lft ? lft.insertBefore(e, g) : lft.append(e); });
  if ($('gear').parentElement === lft) $('gear').style.order = 99; requestAnimationFrame(panelFit);
}
/* Que quepan: el tamaño elegido se aplica y, si los números no caben en la columna, se reducen lo justo */
function panelFit() {
  const lft = $('lft'), bs = [...lft.querySelectorAll(':scope>div:not([hidden]) b')]; if (!lft.offsetParent) return; for (const b of bs) b.style.fontSize = '';
  const want = { s: .82, m: 1, l: 1.15 }[cfg.panel?.size || 'm'], base = bs.map(b => parseFloat(getComputedStyle(b).fontSize)); const fits = k => { bs.forEach((b, j) => b.style.fontSize = base[j] * (b.closest('.pw0') ? Math.min(want, k * 1.6) : k) + 'px'); return lft.scrollHeight - lft.clientHeight <= 2; };
  if (fits(want)) return; let lo = .3, hi = want; for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; } fits(lo);
}
addEventListener('resize', () => { clearTimeout(panelFit.t); panelFit.t = setTimeout(panelFit, 200); });
function panelVals(r, q, p3) {
  panelApply(); const s = ride.samples, n = s.length, f = panelF(), out = [];
  const val = key => { switch (key) {
    case 'p3': return nf(p3); case 'p': return nf(r.p || 0); case 'c': return nf(r.c || 0); case 'h': return r.h ? String(r.h) : '--'; case 'v': return nf(ride.v * 3.6, 1);
    case 'p10': { const t = s.slice(-10); return nf(t.length ? t.reduce((a, x) => a + x.p, 0) / t.length : r.p || 0); }
    case 'wkg': return nf(p3 / (cfg.rider || 75), 1); case 'g': return ride.flat ? '--' : nf(q.grade, 1).replace(/^-0,0$/, '0,0'); case 'ele': return ride.flat ? '--' : nf(q.ele);
    case 'np': { if (panelVals.n !== n) { panelVals.n = n; panelVals.np = n >= 30 ? C.summarize(s).np || 0 : 0; } return panelVals.np ? nf(panelVals.np) : '--'; }
    case 'kj': return nf(s.reduce((a, x) => a + x.p, 0) / 1000); case 'pct': return ride.cfg.ftp ? nf(p3 / ride.cfg.ftp * 100) : '--'; } return '--'; };
  const pc = ride.flat && pwPct(), ftp = ride.cfg.ftp, asPct = v => nf(parseFloat(String(v).replace(/\./g, '').replace(',', '.')) / ftp * 100) + ' %';
  for (const key of f) { let v = val(key); if (pc && PWK.includes(key) && v !== '--') v = asPct(v); out.push([key === 'p3' && !panelOwn() ? 'Potencia' : PF[key][0], v, pfUnit(key)]); if (!PF_BASE[key]) { const e = $('pf-' + key); if (e && e.textContent !== v) e.textContent = v; } }
  panelVals.out = panelOwn() || ride.flat ? out : null; // en potencia, TV usa siempre estos datos y sus nombres
}
function draw(force) {
  const rt = ride.route, d = ride.d, q = rt.at(d), r = ride.r || (demo ? { p: 0, c: 0, h: null } : { p: Math.round(live.p || 0), c: Math.round(live.c || 0), h: hrm.ok && Date.now() - (live.tHr || 0) < 10000 ? live.h : null }), s = ride.samples, n = s.length;
  const set = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
  const p3 = live.hist.length && ride.state !== 'ready' || !demo ? live.hist.reduce((a, b) => a + b[1], 0) / (live.hist.length || 1) : 0;
  draw.p3 = p3; set('vP', ride.flat && pwPct() ? nf(p3 / ride.cfg.ftp * 100) + ' %' : nf(p3)); vpLabel(); set('vC', nf(r.c || 0)); set('vH', r.h ? String(r.h) : '--'); set('vV', nf(ride.v * 3.6, 1)); panelVals(r, q, p3);
  if (n && (force || n !== draw.n)) { draw.n = n; const m = C.summarize(s); set('vPa', ride.flat && ride.manual() ? `A tope. Media ${nf(m.avgP)}` : ride.flat && pwPct() ? `Objetivo ${nf(ride.pct())} %. Media ${nf(m.avgP / ride.cfg.ftp * 100)} %` : (ride.flat ? `Objetivo ${nf(ride.watts())}. ` : '') + `Media ${nf(m.avgP)}`); set('vHa', m.avgH ? `Media ${nf(m.avgH)}` : ''); set('vVa', `Media ${nf(m.avgV * 3.6, 1)}`); } else if (!n) for (const k of ['vPa', 'vHa', 'vVa']) set(k, '');
  const kv = (id, v, u) => { const h = `${v} <i>${u}</i>`; if ($(id)._h !== h) { $(id)._h = h; $(id).innerHTML = h; } };
  if (ride.flat) return drawPower(set, kv, r, n);
  kv('kDone', nf((d - ride.o.d) / 1000, 2), 'km'); kv('kLeft', nf((rt.total - d) / 1000, 2), 'km'); kv('uDone', nf(q.up - ride.o.up), 'm'); kv('uLeft', nf(Math.max(0, Math.round(rt.gain) - Math.round(q.up))), 'm'); set('vT', hms(n));
  set('hG', nf(q.grade, 1).replace(/^-0,0$/, '0,0') + ' %'); set('hE', nf(q.ele) + ' m de altitud');
  say(set, 'Pulsa Empezar, o toca el perfil pequeño para salir desde otro punto');
  climbBox(rt, d, kv);
  const gt = ghost && ride.state !== 'ready' && n ? C.timeAt(ghost, d) : null; $('ghost').hidden = gt == null; if (gt != null) { const k = Math.round(n - gt); set('gD', k === 0 ? 'Igualado' : hms(Math.abs(k)) + (k < 0 ? ' mejor' : ' peor')); $('gD').style.color = k <= 0 ? 'var(--ok)' : 'var(--bad)'; }
  const pf = cfg.prof || {}, mates = pf.rivals === false ? [] : others(n);
  { const [x, w, h] = ctx2($('ahead')), L = pf.win || 2000, a = d - L * .22, Y = profile(x, w, 0, h, rt, a, a + L, 110 * L / 2000); // el tramo que se ve se elige en Ajustes o tocando el perfil
    x.font = '600 17px "Barlow Condensed",sans-serif'; x.textAlign = 'center'; x.fillStyle = '#000'; const st = L <= 1000 ? 250 : L <= 2000 ? 500 : L <= 5000 ? 1000 : 2000;
    if (pf.km !== false) for (let k = Math.ceil(a / st) * st; k < a + L; k += st) { const X = (k - a) / L * w; if (k < 0 || k > rt.total || X < 26 || X > w - 26) continue; x.fillText(nf(Math.abs(k) / 1000, st < 1000 ? 2 : 1).replace(/,?0+$/, '') + ' km', X, h - 9); }
    const puck = (m, col, R, name) => { if (m < a || m > a + L) return; const X = (m - a) / L * w, y = Y(rt.at(m).ele) - 3; x.fillStyle = col; x.strokeStyle = '#000'; x.lineWidth = 4; x.beginPath(); x.arc(X, y, R, 0, 7); x.fill(); x.stroke(); if (name) { x.font = '600 15px Barlow,sans-serif'; x.lineWidth = 4; x.strokeText(name, X, y - R - 6); x.fillStyle = '#fff'; x.fillText(name, X, y - R - 6); } };
    for (const o of mates) puck(o.d, o.color, 8, o.name); puck(d, '#ffd60a', 12); }
  hrChart(n);
  { const [x, w, h] = ctx2($('full')); profile(x, w, 0, h, rt, 0, rt.total, 60, d); for (const o of mates) { x.fillStyle = o.color; x.fillRect(o.d / rt.total * w - 1.5, h * .25, 3, h * .75); } x.fillStyle = '#ffd60a'; x.fillRect(d / rt.total * w - 2, 0, 4, h); }
  segLive();
  if (sat.mode === 'rib') ribbon($('rib'), rt._shape ||= shape(rt, 420), { yaw: .25, cy: .64, size: .44, at: d / rt.total });
  drawMap($('map'), rt, d, mates); satMove(q, mates); grpList(d);
}
$('bGo').onclick = () => { const now = Date.now(); if (ride.state === 'riding') { ride.pause(now); $('bGo').textContent = 'Continuar'; persist(); } else { $('fromL').hidden = true; if (ride.state === 'ready' && !ride.flat) pickGhost(); if (ride.state === 'ready' && ride.flat && spOn() && rec?.plan?.sp && self.CotaSpot?.S.st?.connected) self.CotaSpot.startList(rec.plan.sp); ride.state === 'ready' ? ride.start(now) : ride.resume(now); $('bGo').textContent = 'Pausar'; wake(); djOn(); } draw(true); };
$('bEnd').onclick = async () => { if (!ride.samples.length) { leave(); return home(); } const r = rec, v = await ask3('¿Terminar el entreno aquí? Puedes guardar lo que llevas o descartarlo.', 'Guardar', 'Descartar', 'Seguir'); if (!ride || rec !== r || finishing) return; if (v === 'ok') return finish(true); if (v === 'no' && await askDrop() && ride && rec === r && !finishing) { finishing = true; leave(); dropRide(r); } };
$('diff').oninput = e => { cfg.difficulty = +e.target.value; if (ride) ride.cfg.difficulty = cfg.difficulty; $('diffO').textContent = cfg.difficulty + ' %'; saveCfg(); };
const startAt = m => { if (!ride || ride.state !== 'ready' || ride.samples.length) return; ride.from(m); draw(true); };
$('from').oninput = e => startAt((parseFloat(e.target.value) || 0) * 1000);
$('ahead').onclick = () => { if (!ride || ride.flat) return; const W = [1000, 2000, 5000, 10000], i = W.indexOf(cfg.prof.win); cfg.prof = { ...cfg.prof, win: W[(i + 1) % W.length] }; saveCfg('prof'); toast('Perfil: ' + nf(cfg.prof.win / 1000) + ' km a la vista.'); draw(true); };
$('full').onclick = e => { if (!ride || ride.state !== 'ready' || ride.samples.length) return; const b = $('full').getBoundingClientRect(); startAt((e.clientX - b.left) / b.width * ride.route.total); $('from').value = (ride.d / 1000).toFixed(1); };
$('adj').onclick = e => { const n = +e.target.dataset.n; if (n) adjust(n); };
$('bMus').onclick = () => { cfg.music = !cfg.music; musUi(); saveCfg(); cfg.music ? djOn() : djOff(); if (cfg.music && ride?.state === 'ready') toast('Sonará al empezar.'); };
$('musV').oninput = e => { cfg.vol = +e.target.value; dj?.volume(cfg.vol / 100); saveCfg(); };
$('bSkip').onclick = () => { if (ride.state === 'ready') return toast('Empieza el entreno para saltar bloques.'); ride.skip(); if (ride.state === 'done') finish(); else draw(true); };
addEventListener('keydown', e => { if (!ride || /INPUT|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return; if (e.key.toLowerCase() === 'm' && ride.flat && !e.ctrlKey && !e.metaKey) return $('bMus').click(); if (e.key.toLowerCase() === 'k' && ride.flat && !e.ctrlKey && !e.metaKey) return $('bCls').click(); if (e.key === ' ' && (e.target.tagName !== 'BUTTON' || document.documentElement.classList.contains('idle'))) { e.preventDefault(); return $('bGo').click(); } const n = { ArrowUp: 1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key]; if (n && ride.flat) { e.preventDefault(); adjust(n); } });
$('warp').onchange = e => { if (ride && demo) ride.cfg.warp = +e.target.value; };
$('bFs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {});
function leave() { clearInterval(timer); sat.v3?.close(); sat.v3 = null; $('lft')._k = ''; djOff(); self.CotaSpot?.close(); rival = null; if (!demo && bike.ok) pushCmd({ k: 'g', v: 0 }); lock?.release?.().catch(() => {}); lock = null; ride = null; if (document.fullscreenElement && !tvOn) document.exitFullscreen(); }
/* Descartar: un entreno sin terminar solo está en este aparato, así que basta con borrarlo de aquí */
const askDrop = () => ask('¿Seguro que quieres descartar la actividad? No se guardará y no podrás recuperarla.', 'Descartar');
async function dropRide(r) { await db('rides', o => o.delete(r.id), 'readwrite').catch(() => {}); await home(); toast('Actividad descartada.'); }
async function finish(sure) { // sure: ya ha dicho que la guarda. Si no, al llegar al final se pregunta, y sin respuesta en un minuto se guarda
  if (finishing) return; finishing = true; const now = Date.now(), r = rec; if (ride.state === 'riding') ride.pause(now); const p = last(ride.pauses); if (p && p[1] == null) ride.pauses.pop();
  if (sure) r.state = 'done'; await persist(); leave();
  if (!sure) {
    let late = false; const T = setTimeout(() => { late = true; if ($('dAsk').open) $('dAsk').close(''); }, 60000);
    while (!late && await ask3('¡Has terminado! ¿Guardamos la actividad? Si no respondes en un minuto, se guarda sola.', 'Guardar', 'Descartar', '') === 'no') if (await askDrop() && !late) { clearTimeout(T); return dropRide(r); }
    clearTimeout(T);
    r.state = 'done'; await put('rides', r).catch(() => toast('No se puede guardar el entreno en el navegador. Queda poco espacio.'));
  }
  await summary(r); afterRide(r); if (cfg.auto && !r.demo && strava?.connected && r.samples.length >= 60) $('bUp').click();
}
addEventListener('beforeunload', e => { if (ride && ride.samples.length) { persist(); e.preventDefault(); } });

/* ---------- Rodar en grupo ---------- */
let grp = null, grpFor = null;
function grpOpen(r) { grpFor = r; $('grpErr').hidden = true; grpUi(); $('dGrp').showModal(); }
function grpUi() {
  const on = !!grp?.on; $('grpNew').hidden = on; $('grpIn').hidden = !on; $('grpMk').hidden = !grpFor;
  if (on) { $('grpCode').textContent = grp.code; $('grpWho').innerHTML = `<p>${esc(grp.name)}</p>` + (grp.others.length ? `<p>${grp.others.length + 1} en el grupo: ${grp.others.map(o => `<span class="tag"><i style="background:${esc(o.color)}"></i>${esc(o.name)}</span>`).join(' ')}</p>` : '<p class="soft">Esperando a los demás.</p>'); }
  $('bGrp').classList.toggle('lit', on); $('bGrp').textContent = on ? 'Grupo ' + grp.code : 'Rodar en grupo';
}
const grpErr = t => { $('grpErr').textContent = t; $('grpErr').hidden = false; };
$('grpMk').onclick = async () => { const r = grpFor; try { const j = await post('/api/grupo/crear', { key: rkey(r), name: r.name, pts: r.cat ? null : r.pts }); grp = { on: true, code: j.code, key: rkey(r), name: r.name, others: [], at: 0 }; grpUi(); grpPoll(); } catch (e) { grpErr(e instanceof TypeError ? noSrv() : e.message); } };
$('grpJ').onsubmit = async e => {
  e.preventDefault(); const code = $('grpC').value.toUpperCase().replace(/[^A-Z]/g, ''); if (code.length !== 4) return grpErr('El código tiene 4 letras.');
  try { const j = await post('/api/grupo/unir', { code }); let r = await routeByKey(j.key);
    if (!r && j.pts) { r = { id: uid(), name: j.name, created: Date.now(), pts: j.pts }; await put('routes', r); }
    if (!r) throw new Error('No tienes esa ruta. Pide a quien creó el grupo que te pase el GPX.');
    grp = { on: true, code, key: j.key, name: j.name, others: [], at: 0 }; $('grpC').value = ''; $('dGrp').close(); grpPoll();
    if (ride) { if (rec.rkey !== j.key) toast(`Este grupo va en «${j.name}». Termina esta y ábrela para rodar con ellos.`); else toast('Ya estás en el grupo.'); }
    else { routeCard(r); toast('Estás en el grupo. Pulsa Hacer la ruta o Simular.'); }
  } catch (x) { grpErr(x instanceof TypeError ? noSrv() : x.message); }
};
$('grpOut').onclick = async () => { const c = grp?.code; grp = null; grpUi(); $('grp').hidden = true; if (c) post('/api/grupo/salir', { code: c }).catch(() => {}); };
$('bGrp').onclick = () => grpOpen(curRoute);
async function routeByKey(k) { const c = CAT.find(r => r.id === k); if (c) return c; return (await all('routes')).find(r => rkey(r) === k) || null; }
async function grpPoll() {
  const me = grp; while (grp === me && grp?.on) {
    const on = ride && !ride.flat && rec?.rkey === grp.key, st = !on ? 'ready' : ride.state === 'riding' && !ride.auto ? 'riding' : ride.state === 'riding' ? 'paused' : ride.state;
    try { const r = await fetch('/api/grupo/estado', { method: 'POST', body: JSON.stringify({ code: grp.code, d: on ? ride.d : null, v: on ? ride.v * (ride.cfg.warp || 1) : 0, p: on ? ride.r?.p || 0 : 0, h: on ? ride.r?.h || null : null, st, el: on ? ride.samples.length : 0 }) }), j = await r.json();
      if (grp !== me) break; if (r.status === 404 || r.status === 403) { toast(j.error); grp = null; grpUi(); break; } if (r.ok) { grp.others = j.others; grp.at = Date.now(); if ($('dGrp').open) grpUi(); } } catch {}
    await wait(1000);
  }
}
/* Lista del grupo durante la ruta: quién va delante y a cuánto */
function grpList(d) {
  const on = grp?.on && grp.key === rec?.rkey, e = $('grp'); e.hidden = !on; if (!on) return;
  const gap = m => { const a = Math.abs(m); return (m > 0 ? '+' : m < 0 ? '−' : '') + (a < 1000 ? nf(Math.round(a / 10) * 10) + ' m' : nf(a / 1000, 1) + ' km'); };
  const L = grp.others.filter(o => o.d != null).map(o => ({ ...o, g: o.d - d })).sort((a, b) => b.g - a.g);
  const h = `<span>Grupo ${esc(grp.code)}</span>` + (L.length ? `<ul>${L.slice(0, 6).map(o => `<li><i style="background:${esc(o.color)}"></i><span>${esc(o.name)}${o.st === 'done' ? ', en meta' : o.st !== 'riding' ? ', parado' : ''}</span><b class="${o.g > 0 ? 'bad' : 'ok'}">${gap(o.g)}</b></li>`).join('')}</ul>` : '<small>Esperando a los demás</small>');
  if (e._h !== h) { e._h = h; e.innerHTML = h; }
}

/* ---------- Satélite: Google Maps con tu clave, o la foto aérea del IGN ---------- */
const sat = { leaf: null, goog: null, gline: null, mode: '', loading: null, bad: '' };
const IGN = 'https://www.ign.es/wmts/pnoa-ma?layer=OI.OrthoimageCoverage&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix={z}&TileCol={x}&TileRow={y}';
const IGN_NOMBRES = 'https://www.ign.es/wmts/ign-base?layer=IGNBaseOrto&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/png&TileMatrix={z}&TileCol={x}&TileRow={y}';
const inSpain = rt => [0, rt.n >> 1, rt.n].every(i => { const a = rt.lat[i], o = rt.lon[i]; return (a > 35.1 && a < 43.9 && o > -9.5 && o < 4.6) || (a > 27.5 && a < 29.6 && o > -18.3 && o < -13.3); });
function loadGoogle(key) {
  if (self.google?.maps?.Map) return Promise.resolve();
  return sat.loading ||= new Promise((ok, ko) => { self._gmaps = ok; const e = document.createElement('script'); e.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&v=weekly&language=es&loading=async&callback=_gmaps'; e.onerror = () => { sat.loading = null; e.remove(); ko(new Error('Google Maps no carga. Comprueba la conexión a internet.')); }; document.head.append(e); setTimeout(() => ko(new Error('Google Maps tarda demasiado.')), 15000); });
}
self.gm_authFailure = () => { sat.bad = cfg.gkey; toast('Google ha rechazado la clave. Revisa en Ajustes que tenga activada Maps JavaScript API y la facturación.'); if (ride && !ride.flat) satOpen(ride.route); };
async function satOpen(rt) {
  const me = ride; sat.v3?.close(); sat.v3 = null; sat.mode = ''; $('b3d').hidden = PREVIEW || !!ride?.flat; $('b3d').textContent = cfg.live3d ? 'Mapa' : '3D'; $('mapCred').hidden = true; place.name = ''; place.at = null; $('lugar').hidden = true; $('leaf').hidden = $('goog').hidden = $('dot').hidden = $('rib').hidden = true; const relief = t => { $('rib').hidden = false; sat.mode = 'rib'; m(t); draw(true); }; const m = t => { $('satMsg').hidden = !t; $('satMsg').textContent = t || ''; };
  if (PREVIEW) return relief('Vista en relieve. El satélite se ve en la versión para el ordenador.');
  if (cfg.live3d && !OFF) try { // relieve 3D en directo, con la misma cámara que el sobrevuelo
    m('Cargando el relieve 3D'); await loadMl(); if (ride !== me) return; if (!Vuelo.ok()) throw new Error('Este aparato no puede mostrar el mapa en 3D.');
    sat.v3 = new Vuelo($('mid'), { rt, name: rec.name, live: true, noClose: true }); sat.v3.goTo(ride.d / rt.total); sat.mode = '3d'; return m('');
  } catch (e) { if (ride !== me) return; toast(e.message + ' Sigo con el mapa normal.'); }
  if (cfg.gkey && cfg.gkey !== sat.bad) try {
    m('Cargando Google Maps'); await loadGoogle(cfg.gkey); if (ride !== me || cfg.gkey === sat.bad) return;
    const q = rt.at(ride.d), c = { lat: q.lat, lng: q.lon }, path = Array.from(rt.lat, (a, i) => ({ lat: a, lng: rt.lon[i] })); $('goog').hidden = false;
    sat.goog ||= new google.maps.Map($('goog'), { center: c, zoom: 18, mapTypeId: 'hybrid', tilt: 0, gestureHandling: 'none', keyboardShortcuts: false, disableDefaultUI: true, zoomControl: true });
    sat.gline?.setMap(null); sat.gline = new google.maps.Polyline({ path, map: sat.goog, strokeColor: '#ffd60a', strokeWeight: 5, strokeOpacity: .85, clickable: false });
    sat.goog.setCenter(c); sat.mode = 'goog'; $('dot').hidden = false; return m('');
  } catch (e) { if (ride !== me) return; $('goog').hidden = true; toast(e.message); }
  if (!inSpain(rt)) return relief('Vista en relieve. Para ver el satélite fuera de España, añade una clave de Google Maps en Ajustes.');
  if (!self.L) return relief('No se ha podido cargar el mapa.');
  m(''); $('leaf').hidden = false; $('dot').hidden = false; sat.leaf?.remove(); sat.mk = new Map(); const q = rt.at(ride.d);
  sat.leaf = L.map('leaf', { dragging: false, keyboard: false, boxZoom: false, scrollWheelZoom: 'center', doubleClickZoom: 'center', touchZoom: 'center', zoomControl: false, fadeAnimation: false, attributionControl: false }).setView([q.lat, q.lon], 17);
  L.control.zoom({ position: 'bottomright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(sat.leaf);
  L.tileLayer(IGN, { maxNativeZoom: 19, maxZoom: 19, minZoom: 8, keepBuffer: 4 }).addTo(sat.leaf);
  if (cfg.names !== false) L.tileLayer(IGN_NOMBRES, { maxNativeZoom: 19, maxZoom: 19, minZoom: 8, keepBuffer: 2, opacity: .95 }).addTo(sat.leaf); // nombres de pueblos, calles y carreteras
  const path = Array.from(rt.lat, (a, i) => [a, rt.lon[i]]); L.polyline(path, { color: '#000', weight: 9, opacity: .6, interactive: false }).addTo(sat.leaf); L.polyline(path, { color: '#ffd60a', weight: 5, interactive: false }).addTo(sat.leaf);
  sat.mode = 'leaf'; $('mapCred').hidden = false;
}
/* El pueblo o la ciudad por la que pasas, del servicio de direcciones del IGN (a través de Cota) */
const place = { name: '', at: null, t: 0, busy: false };
async function placeTick(q) {
  if (PREVIEW || !ride || ride.flat || cfg.names === false || place.busy || q.lat == null) return;
  const far = !place.at || Math.hypot((q.lat - place.at[0]) * 111e3, (q.lon - place.at[1]) * 111e3 * Math.cos(q.lat * Math.PI / 180)) > 300;
  if (!far && Date.now() - place.t < 60e3) return; place.busy = true; place.t = Date.now(); place.at = [q.lat, q.lon];
  try { const r = await fetch(`/api/lugar?lat=${q.lat.toFixed(5)}&lon=${q.lon.toFixed(5)}`), j = r.ok ? await r.json() : {}; if (j.name && j.name !== place.name) { place.name = j.name; $('lugarN').textContent = j.name; $('lugar').hidden = false; $('lugar').classList.remove('new'); void $('lugar').offsetWidth; $('lugar').classList.add('new'); } } catch {} finally { place.busy = false; }
}
function satMove(q, mates = []) {
  if (sat.mode === '3d') return sat.v3?.goTo(ride.d / ride.route.total);
  placeTick(q);
  if (sat.mode === 'leaf') { sat.mk ||= new Map(); const seen = new Set(); for (const o of mates) { const p = ride.route.at(o.d); seen.add(o.id); let m = sat.mk.get(o.id); if (!m) { m = L.circleMarker([p.lat, p.lon], { radius: 9, color: '#000', weight: 3, fillColor: o.color, fillOpacity: 1, interactive: false }).bindTooltip(esc(o.name), { permanent: true, direction: 'top', offset: [0, -8], className: 'mate' }).addTo(sat.leaf); sat.mk.set(o.id, m); } m.setLatLng([p.lat, p.lon]); } for (const [k, m] of sat.mk) if (!seen.has(k)) { m.remove(); sat.mk.delete(k); } }
  if (sat.mode === 'goog') sat.goog.setCenter({ lat: q.lat, lng: q.lon });
  else if (sat.mode === 'leaf' && !sat.leaf._animatingZoom) { const s = sat.leaf.getSize(), e = $('leaf'); if (s.x !== e.clientWidth || s.y !== e.clientHeight) sat.leaf.invalidateSize({ animate: false }); sat.leaf.setView([q.lat, q.lon], sat.leaf.getZoom(), { animate: false }); }
}

/* ---------- Plan de entrenamiento ---------- */
const GOALTX = { ftp: 'Series de sweet spot, umbral y VO2 máx., un test cada 4 semanas y una semana suave de cada cuatro.', marcha: 'Fondo, tempo y series, con una ruta larga cada semana que crece hasta la distancia y el desnivel de tu marcha. La última semana descansa más.', volver: 'Empieza solo con fondo y va metiendo tempo y sweet spot poco a poco, con varias sesiones guiadas por pulso.', fondo: 'Mucho fondo y algo de tempo, con una sesión larga el fin de semana.', maraton: 'Las sesiones de spinning de tu plan de maratón: suave el lunes, moderado con fuerza el miércoles y muy suave el viernes. Los días de correr no salen aquí.', propio: 'Las actividades que has ido añadiendo, cada una en su día.' };
/* Planes de la cuenta: varios, cada uno con sus actividades. El activo es «Tu plan» del inicio y el del correo semanal */
const progs = () => cfg.programs ||= [], prog = () => progs().find(p => p.id === cfg.progActive) || null, saveProgs = () => { saveCfg('programs'); saveCfg('progActive'); };
const today = () => Planes.ymd(Date.now());
const guideA = (P, x) => P.guide && x?.w ? `<a class="btn quiet" href="${esc(P.guide)}#s${x.w}" target="_blank" rel="noopener">Guía de la clase</a>` : ''; // planes con guía: lo que se busca en cada clase
function drawProgram(routes) {
  const P = prog(), box = $('planBox'); box.textContent = ''; if (!self.Planes) return;
  if (!P) { $('planLine').textContent = 'Un calendario de sesiones para tu objetivo, que se reajusta si te saltas un día.'; box.innerHTML = `<div class="pgNo"><div><h3>Crea tu plan</h3><p class="soft">Elige objetivo, semanas y días, y Cota te dice qué toca cada día: series, fondo, pulso o una ruta.</p></div><button class="main">${ico('i-plus')}Crear un plan</button></div>`; box.querySelector('button').onclick = progNew; return; }
  const t = today(), msg = Planes.replan(P, t); if (msg.length) { saveProgs(); toast(msg.join(' ')); }
  const done = P.s.filter(x => x.done).length, tot = P.s.filter(x => !x.x || x.done).length, cur = Math.max(1, Math.min(P.weeks, Math.floor((Date.parse(t) - Date.parse(Planes.addDays(P.start, -Planes.dow(P.start)))) / 6048e5) + 1));
  $('planLine').textContent = t > P.end ? `Plan terminado: ${done} de ${tot} sesiones hechas.` : `${P.title || Planes.GOALS[P.goal]}. Semana ${cur} de ${P.weeks}, ${done} de ${tot} sesiones hechas.`;
  const now = P.s.find(x => x.date === t && !x.x), next = P.s.find(x => x.date > t && !x.x && !x.done);
  const el = document.createElement('div'); el.className = 'pgNow';
  if (now && !now.done) {
    const r = now.t === 'ruta' ? pickRoute(routes, now) : null, b = Planes.blocksFor(now);
    el.innerHTML = `<div><small>Hoy toca</small><h3>${esc(Planes.nameOf(now))}</h3><p class="soft">${now.t === 'ruta' ? (r ? `Propuesta: ${esc(r.name)}, ${nf(build(r).total / 1000, 1)} km y ${nf(build(r).gain)} m.` : 'Elige una ruta con esa distancia.') : `${hm(planTime(b))}. ${esc(Planes.textOf(now))}`}${now.moved ? ` Movida desde el ${esc(Planes.fecha(now.moved))}.` : ''}</p><div class="row">${PREVIEW ? '' : `<button class="main" data-a="go">${ico('i-play')}Empezar</button>`}<button data-a="sim">Simular</button>${r ? '<button data-a="card">Ver ruta</button>' : ''}${guideA(P, now)}</div></div>${b ? '<canvas></canvas>' : ''}`;
    for (const k of el.querySelectorAll('[data-a]')) k.onclick = () => { const a = k.dataset.a; if (r) { if (a === 'card') return routeCard(r); return openRide(r, a === 'sim', null, 0, { ps: now.date }); } openPower({ name: Planes.nameOf(now), blocks: b, ps: now.date, pp: P.id, sid: now.id, test: now.t === 'test' || undefined, ...(now.sp ? { sp: now.sp } : {}) }, a === 'sim'); };
  } else el.innerHTML = `<div><small>Hoy</small><h3>${now?.done ? 'Sesión hecha' : 'Descanso'}</h3><p class="soft">${next ? `La próxima: ${esc(Planes.fecha(next.date))}, ${esc(Planes.nameOf(next).replace(/\.$/, ''))}.` : 'No quedan sesiones.'}</p></div>`;
  box.append(el); if (now && !now.done && el.querySelector('canvas')) blocks(el.querySelector('canvas'), Planes.blocksFor(now), cfg.ftp || 1);
  const mon = Planes.addDays(t, -Planes.dow(t)), wk = document.createElement('ol'); wk.className = 'pgWk'; wk.setAttribute('aria-label', 'Esta semana');
  for (let i = 0; i < 7; i++) { const d = Planes.addDays(mon, i), x = P.s.find(q => q.date === d && (!q.x || q.done)) || P.s.find(q => q.date === d), st = !x ? 'rest' : x.done ? 'ok' : x.x ? 'skip' : d < t ? 'skip' : d === t ? 'today' : 'next';
    wk.insertAdjacentHTML('beforeend', `<li class="${st}${d === t ? ' hoy' : ''}"><small>${Planes.DIAS[i].slice(0, 3)} ${+d.slice(8)}</small><b>${x ? esc(Planes.nameOf(x).replace(/^Ruta de unos /, 'Ruta ')) : d < P.start ? '<span>Antes del plan</span>' : d > P.end ? '<span>Plan terminado</span>' : 'Descanso'}</b><span>${!x ? '' : x.done ? 'Hecha' : x.x ? 'Saltada' : x.t === 'ruta' ? x.km + ' km' : x.m + ' min'}</span></li>`); }
  box.append(wk);
  const act = document.createElement('div'); act.className = 'row'; act.innerHTML = `<button data-a="all">Ver el plan completo</button>${P.guide ? `<a class="btn" href="${esc(P.guide)}" target="_blank" rel="noopener">Guía del plan</a>` : ''}<button class="quiet" data-a="del">Borrar el plan</button>`; box.append(act);
  act.querySelector('[data-a=all]').onclick = () => progAll(routes); act.querySelector('[data-a=del]').onclick = async () => { if (await ask('¿Borrar tu plan? Los entrenos hechos se quedan.')) { delProg(P.id); home(); } };
}
/* Pulso bajo el perfil, en el mismo tramo y a la misma escala: cada punto del pulso queda justo debajo del trozo de perfil donde lo tuviste */
const HRCOL = ['#5b6b7f', '#5aa6ff', '#4cc268', '#ffd60a', '#ff9f1c', '#ff5a4f'];
function hrDraw(x, w, h, pts, a, L, now, mx, cur, label = true) { // pts: [[metro, ppm]...]
  x.fillStyle = '#121212'; x.fillRect(0, 0, w, h);
  const have = pts.filter(p => p[1] > 0).map(p => p[1]), lo = Math.max(40, Math.min(mx * .5, have.length ? Math.min(...have) - 8 : mx * .5)), hi = Math.max(mx * .95, have.length ? Math.max(...have) + 4 : mx), top = label ? 22 : 6, Y = b => h - 4 - (b - lo) / (hi - lo) * (h - top - 4), X = m => (m - a) / L * w;
  for (let z = 0; z < 5; z++) { const p = Math.max(lo, C.HRZ[z][1] * mx / 100), q = Math.min(hi, C.HRZ[z][2] * mx / 100); if (q <= p) continue; x.fillStyle = HRCOL[z + 1] + '1c'; x.fillRect(0, Y(q), w, Y(p) - Y(q)); }
  x.lineWidth = Math.max(3, h / 30); x.lineJoin = x.lineCap = 'round';
  for (let i = 1; i < pts.length; i++) { const [d0, h0] = pts[i - 1], [d1, h1] = pts[i]; if (!h0 || !h1 || d1 < a || d0 > a + L || d1 - d0 > 120) continue; x.strokeStyle = HRCOL[C.hrZoneOf(h1, mx)]; x.beginPath(); x.moveTo(X(d0), Y(h0)); x.lineTo(X(d1), Y(h1)); x.stroke(); }
  const xn = X(now); x.fillStyle = '#ffd60a'; x.fillRect(xn - 1.5, 0, 3, h); // dónde estás, igual que en el perfil de arriba
  if (!label) return; x.font = `600 ${Math.round(Math.max(14, h * .16))}px Barlow,sans-serif`; x.textBaseline = 'top'; x.textAlign = 'left'; x.fillStyle = '#9aa0a6'; x.fillText('Pulso', 10, 4);
  if (!have.length) { x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(cur ? `${cur} ppm` : 'Sin pulso: conecta el pulsómetro para verlo aquí', w / 2, h / 2 + 6); return; }
  if (cur) { const z = C.hrZoneOf(cur, mx); x.textAlign = 'right'; x.fillStyle = HRCOL[z]; x.font = `700 ${Math.round(Math.max(16, h * .18))}px "Barlow Condensed",sans-serif`; x.fillText(`${cur} ppm${z ? ', Z' + z : ''}`, w - 10, 3); }
}
const hrPts = (s, from) => { const o = []; for (let i = s.length - 1; i >= 0 && s[i].d >= from; i--) if (s[i].h) o.push([s[i].d, s[i].h]); return o.reverse(); };
function hrChart(n) {
  const cv = $('hrc'); if (!cv || !cv.offsetParent) return; const d = ride.d, key = n + ':' + Math.round(d); if (cv._k === key) return; cv._k = key;
  const pf = cfg.prof || {}, L = pf.win || 2000, a = d - L * .22, [x, w, h] = ctx2(cv); hrDraw(x, w, h, hrPts(ride.samples, a - 50), a, L, d, cfg.fcMax || 185, ride.r?.h || null);
}
/* Lista de entrenos: modo edición para borrar varios a la vez */
function logEdit(on) { $('log').classList.toggle('edit', on); $('logBar').hidden = !on; $('bLogEd').setAttribute('aria-pressed', on); $('bLogEd').textContent = on ? 'Terminar de editar' : 'Editar la lista'; for (const k of $('log').querySelectorAll('.sel')) k.checked = false; $('logAll').checked = false; logCount(); }
function logCount() { const all = [...$('log').querySelectorAll('.sel')], n = all.filter(k => k.checked).length; for (const k of all) k.closest('li').classList.toggle('on', k.checked); $('logN').textContent = n ? `${n} ${n === 1 ? 'elegido' : 'elegidos'}` : 'Elige los entrenos que quieres borrar'; $('logDel').disabled = !n; $('logDel').textContent = n ? `Borrar ${n}` : 'Borrar'; $('logAll').checked = n > 0 && n === all.length; }
$('bLogEd').onclick = () => logEdit(!$('log').classList.contains('edit'));
$('logDone').onclick = () => logEdit(false);
$('logAll').onchange = e => { for (const k of $('log').querySelectorAll('.sel')) k.checked = e.target.checked; logCount(); };
/* Compartir con otra persona de Cota: le llega a su buzón y lo añade con un toque */
const clean = o => JSON.parse(JSON.stringify(o, (k, v) => k.startsWith('_') ? undefined : v));
function shareOpen(kind, obj, name) {
  const what = { route: 'la ruta', plan: 'el entrenamiento', program: 'el plan' }[kind], d = sheet(`<form class="stack" style="padding-top:34px"><h2>Enviar ${what}</h2><p>«${esc(name)}» le llegará a otra persona que use Cota. La verá al entrar y la añadirá con un toque.${kind === 'program' ? ' Le llegan las actividades del plan, sin lo que ya has hecho.' : ''}</p><label>Su correo de Cota<input type="email" name="e" required maxlength="200" autocomplete="email" placeholder="nombre@correo.com"></label><div class="row"><button class="main">Enviar</button><button type="button" class="quiet" data-x>Cancelar</button></div><p class="soft" role="status"></p></form>`), f = d.querySelector('form');
  d.querySelector('[data-x]').onclick = () => d.close(); f.e.focus();
  f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector('.main'), st = f.querySelector('[role=status]'); b.disabled = true; st.textContent = 'Enviando…';
    let data = clean(obj); delete data.id; if (kind === 'program') data = { ...data, s: (data.s || []).map(({ done, x, ...q }) => q) };
    try { const r = await fetch('/api/compartir', { method: 'POST', body: JSON.stringify({ email: f.e.value, kind, data }) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); d.close(); toast(`Enviado. Si ${f.e.value} tiene cuenta en Cota, le aparecerá al entrar y le llegará un aviso por correo.`); }
    catch (er) { b.disabled = false; st.textContent = er.message || 'No se ha podido enviar. Comprueba la conexión.'; } };
}
async function inbox() {
  const box = $('buzon'); if (PREVIEW || !box) return; let j; try { const r = await fetch('/api/buzon'); if (!r.ok) return; j = await r.json(); } catch { return; }
  const what = { route: 'una ruta', plan: 'un entrenamiento por potencia', program: 'un plan' };
  box.hidden = !j.items.length; box.innerHTML = j.items.map(x => `<div class="bz"><span><b>${esc(x.from)} te ha enviado ${what[x.kind]}</b>«${esc(x.name)}»</span><button class="main" data-id="${x.id}" data-a="aceptar">Añadir</button><button class="quiet" data-id="${x.id}" data-a="rechazar">No, gracias</button></div>`).join('');
  box.querySelectorAll('button').forEach(b => b.onclick = async () => { b.disabled = true; let r; try { const q = await fetch('/api/buzon', { method: 'POST', body: JSON.stringify({ id: b.dataset.id, a: b.dataset.a }) }); r = await q.json(); if (!q.ok) throw new Error(r.error); } catch (e) { b.disabled = false; return toast(e.message || 'No se ha podido.'); }
    if (b.dataset.a === 'aceptar') { const v = r.data;
      if (r.kind === 'route') { await put('routes', { ...v, id: uid(), cat: undefined }); toast(`Ruta «${v.name}» añadida a tus rutas.`); }
      else if (r.kind === 'plan') { await put('plans', { ...v, id: uid() }); toast(`Entrenamiento «${v.name}» añadido.`); }
      else { if (progs().length >= 20) return toast('Ya tienes 20 planes. Borra alguno para añadir este.'); const P = { ...v, id: 'p' + uid(), s: (v.s || []).map(q => ({ ...q, id: q.id || uid(), done: false })) }; progs().push(P); saveProgs(); toast(`Plan «${P.title || 'nuevo'}» añadido a tus planes.`); }
    } home(); });
}
/* Papelera: lo borrado en los últimos 30 días, para recuperarlo o borrarlo ya */
async function trashOpen() {
  const d = sheet('<h2>Papelera</h2><p class="soft">Lo que borras se guarda aquí 30 días. Después se borra solo.</p><ul class="trL" aria-live="polite"><li class="soft">Cargando…</li></ul>'), ul = d.querySelector('.trL');
  let j; try { const r = await fetch('/api/papelera'); if (!r.ok) throw 0; j = await r.json(); } catch { ul.innerHTML = '<li class="soft">No se ha podido abrir la papelera. Comprueba la conexión.</li>'; return; }
  const kind = { rides: 'Entreno', routes: 'Ruta', plans: 'Entrenamiento por potencia' };
  const paint = () => { ul.innerHTML = j.items.length ? j.items.map((x, i) => `<li><span><b>${esc(x.name)}</b><small>${kind[x.st]}${x.date ? ', ' + new Date(x.date).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}${x.km ? `, ${nf(x.km, 1)} km` : ''}. Se borra del todo en ${x.left} día${x.left === 1 ? '' : 's'}.</small></span><button class="main" data-i="${i}" data-a="recuperar">Recuperar</button><button class="quiet" data-i="${i}" data-a="borrar">Borrar ya</button></li>`).join('') : '<li class="soft">La papelera está vacía.</li>';
    ul.querySelectorAll('button').forEach(b => b.onclick = async () => { const x = j.items[+b.dataset.i], a = b.dataset.a; if (a === 'borrar' && !await ask(`¿Borrar «${x.name}» para siempre? Esto no se puede deshacer.`)) return;
      b.disabled = true; try { const r = await fetch('/api/papelera', { method: 'POST', body: JSON.stringify({ st: x.st, id: x.id, a }) }); if (!r.ok) throw new Error((await r.json()).error); } catch (e) { b.disabled = false; return toast(e.message || 'No se ha podido.'); }
      j.items = j.items.filter(q => q !== x); paint(); if (a === 'recuperar') { await sync().catch(() => {}); toast(`${kind[x.st]} recuperado.`); home(); } else toast('Borrado para siempre.'); }); };
  paint();
}
$('bTrash').onclick = $('bTrash2').onclick = () => { $('dSet').close(); PREVIEW ? toast('La papelera está en la versión con cuenta.') : trashOpen(); };
$('logDel').onclick = async () => { const ids = [...$('log').querySelectorAll('.sel:checked')].map(k => k.closest('li').dataset.id), n = ids.length; if (!n || !await ask(`¿Borrar ${n === 1 ? 'este entreno' : `estos ${n} entrenos`}? Estarán 30 días en la papelera por si los quieres recuperar.`)) return; for (const id of ids) await trash('rides', id).catch(() => {}); toast(n === 1 ? 'Entreno borrado.' : `${n} entrenos borrados.`); home(); };
/* Imagen para compartir y capturas del recorrido */
const imgName = (r, k) => `cota-${new Date(r.start).toLocaleDateString('sv')}-${plain(r.title || r.name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'entreno'}${k}.jpg`;
const IMGS = new WeakMap(); // imágenes ya hechas, solo en memoria (no se guardan con el entreno)
const iosApp = () => self.webkit?.messageHandlers?.cotaImg; // la app de iPhone abre su menú de compartir, con «Guardar imagen»
const dataUrl = b => new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => ok(null); f.readAsDataURL(b); });
async function imgDialog(kind) {
  const r = cur; if (!r || !self.CotaImg) return; const pw = r.kind === 'power', tgt = pw && kind === 'card' && r.plan?.blocks?.length, one = kind === 'card' && !tgt;
  imgShow({ title: tgt ? 'Imágenes del entreno' : one ? 'Imagen para compartir' : 'Capturas del recorrido',
    text: tgt ? 'El entreno que tocaba hacer y lo que hiciste, con tu potencia media, pulso, cadencia, velocidad y más.' : one ? (pw ? 'Tu entreno con la potencia y el resumen, lista para Instagram, WhatsApp o Strava.' : 'Tu mapa con el resumen del entreno, lista para Instagram, WhatsApp o Strava.') : 'Tres momentos de la ruta con el mapa y tus datos en ese punto. Strava no deja que otras aplicaciones añadan fotos: guárdalas y añádelas desde la app de Strava, en «Editar actividad».',
    one, memo: [r, kind], name: k => imgName(r, k),
    make: async () => tgt ? [{ blob: await CotaImg.plan(r.plan, r.ftp, 'Entreno objetivo, ' + new Date(r.start).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })), label: 'Objetivo', k: '-objetivo' }, { blob: await CotaImg.card(r), label: 'Realizado', k: '-realizado' }]
      : one ? [{ blob: await CotaImg.card(r), label: '', k: '' }] : (await CotaImg.shots(r)).map((it, i) => ({ ...it, k: '-captura-' + (i + 1) })) });
}
async function imgShow(o) {
  const box = $('imgBox'); $('imgT').textContent = o.title; $('imgP').textContent = o.text;
  box.className = 'imgs' + (o.one ? ' one' : ''); box.innerHTML = '<div class="wait">Preparando la imagen…</div>'; $('imgS').textContent = ''; $('imgDl').disabled = true; $('imgShare').hidden = true; if (!$('dImg').open) $('dImg').showModal();
  const [mk, kind] = o.memo || [], memo = mk ? IMGS.get(mk) || {} : {}; if (mk) IMGS.set(mk, memo); let list; try { list = kind && memo[kind] || await o.make(); if (kind) memo[kind] = list; } catch (e) { console.error(e); list = []; }
  if (!list.length || list.some(i => !i.blob)) { if (kind) delete memo[kind]; box.innerHTML = '<div class="wait">No se ha podido preparar la imagen.</div>'; return; }
  const files = list.map(it => new File([it.blob], o.name(it.k), { type: 'image/jpeg' }));
  box.innerHTML = ''; list.forEach(it => { const f = document.createElement('figure'), im = document.createElement('img'); im.src = URL.createObjectURL(it.blob); im.alt = it.label ? 'Imagen del entreno: ' + it.label.toLowerCase() : 'Imagen con el resumen del entreno'; f.append(im); if (it.label) { const c = document.createElement('figcaption'); c.textContent = it.label; f.append(c); } box.append(f); });
  $('imgDl').disabled = false; $('imgDl').textContent = files.length > 1 ? `Descargar las ${files.length}` : 'Descargar';
  $('imgDl').onclick = () => files.forEach((f, i) => setTimeout(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.append(a); a.click(); a.remove(); }, i * 400));
  const app = iosApp(), can = !!app || !!navigator.canShare?.({ files }), save = IOS && can; // en el iPhone, «Guardar en Fotos» abre el menú del sistema, donde está «Guardar imagen»
  $('imgShare').hidden = !can; $('imgShare').textContent = save ? (files.length > 1 ? 'Guardar en Fotos' : 'Guardar en Fotos') : 'Compartir'; $('imgDl').hidden = IOS && can; // en el iPhone, descargar no lleva a Fotos
  $('imgShare').onclick = async () => { if (app) { const l = (await Promise.all(list.map(it => dataUrl(it.blob)))).filter(Boolean); try { app.postMessage({ imgs: l }); } catch { toast('No se ha podido abrir el menú de compartir.'); } return; }
    navigator.share({ files }).catch(e => { if (e?.name !== 'AbortError') toast('No se ha podido compartir. Prueba a mantener pulsada la imagen y elegir «Guardar en Fotos».'); }); }; // sin título ni texto: con texto, el iPhone no ofrece «Guardar imagen»
  $('imgS').textContent = save ? `Elige «Guardar imagen»${files.length > 1 ? ' (se guardan las ' + files.length + ')' : ''} y ${files.length > 1 ? 'irán' : 'irá'} a tu galería de Fotos. También puedes mantener pulsada una imagen.` : can ? 'En el móvil, «Compartir» te deja guardarlas en la galería o mandarlas a Strava, Instagram o WhatsApp.' : IOS ? 'Mantén pulsada la imagen y elige «Guardar en Fotos».' : '';
}
$('bImg').onclick = () => imgDialog('card'); $('bShots').onclick = () => imgDialog('shots');
/* Novedades: la primera vez que entras tras una actualización */
async function newsCheck() {
  if (PREVIEW || OFF || !SRV.version) return; const v = +SRV.version, seen = +cfg.seenVer || 0; if (!v || seen >= v) return;
  try {
    const j = await (await fetch('/api/novedades?desde=' + (seen || v - 1))).json(); if (!j.list?.length) { cfg.seenVer = v; return saveCfg('seenVer'); }
    $('newsT').textContent = j.list.length > 1 ? `Novedades de las versiones ${j.list[j.list.length - 1].v} a ${j.list[0].v}` : `Novedades de la versión ${j.list[0].v}`;
    $('newsL').innerHTML = j.list.map(x => `${j.list.length > 1 ? `<h3>Versión ${x.v}</h3>` : ''}<ul>${x.items.map(i => `<li><p style="margin:0">${i.t ? `<b>${esc(i.t)}</b>` : ''}<span>${esc(i.d)}</span></p></li>`).join('')}</ul>`).join('');
    const done = () => { cfg.seenVer = v; saveCfg('seenVer'); }; $('newsOk').onclick = () => $('dNews').close(); $('dNews').onclose = done;
    if (!document.querySelector('dialog[open]')) $('dNews').showModal(); else done();
  } catch {}
}
/* ---------- Mis planes: actividades de cada plan dentro de «Entrenar por potencia» ---------- */
function progMigrate() { // de un solo plan (cfg.program) a varios (cfg.programs); cada actividad con su id
  let ch = false;
  if (cfg.program && typeof cfg.program === 'object' && Array.isArray(cfg.program.s)) { const p = { id: uid(), ...cfg.program }; progs().push(p); if (!prog()) cfg.progActive = p.id; cfg.program = null; ch = true; }
  for (const p of progs()) for (const x of p.s || []) if (!x.id) { x.id = uid(); ch = true; }
  if (cfg.progActive && !prog()) { cfg.progActive = progs()[0]?.id || null; ch = true; }
  if (ch && !PREVIEW) { saveCfg('program'); saveProgs(); }
}
function delProg(id) { cfg.programs = progs().filter(p => p.id !== id); if (cfg.progActive === id) cfg.progActive = cfg.programs[0]?.id || null; if (mp.sel === id) mp.sel = null; saveProgs(); }
const mp = { sel: null, plans: [] }; let newPlanCtx = null;
const mpPlan = () => progs().find(p => p.id === mp.sel) || prog() || progs()[0] || null;
const fechaL = s => { const d = new Date(s + 'T12:00'); return d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, ''); };
function planSpan(P) { const d = P.s.map(x => x.date).sort(); if (!d.length) return; P.start = d[0] < (P.start || d[0]) ? d[0] : P.start || d[0]; P.end = d[d.length - 1] > (P.end || '') ? d[d.length - 1] : P.end; P.weeks = Math.max(1, Math.ceil((Date.parse(P.end) - Date.parse(Planes.addDays(P.start, -Planes.dow(P.start)))) / 6048e5)); }
function drawMyPlans(plans) {
  mp.plans = plans || mp.plans; const L = progs(), P = mpPlan(), box = $('mpRail'), t = today(); box.textContent = ''; mp.sel = P?.id || null;
  $('mpSel').innerHTML = L.map(p => `<option value="${esc(p.id)}">${esc(p.title || Planes.GOALS[p.goal] || 'Plan')}${p.id === cfg.progActive ? ' (tu plan)' : ''}</option>`).join(''); $('mpSel').value = P?.id || ''; $('mpSel').hidden = !L.length;
  $('mpAdd').hidden = $('mpOpt').hidden = !P; $('mpGuide').hidden = !P?.guide; if (P?.guide) $('mpGuide').href = P.guide;
  if (!P) { $('mpLine').textContent = 'Crea un plan y mete en él los entrenamientos por potencia de cada día.'; const el = document.createElement('button'); el.className = 'card add'; el.innerHTML = ico('i-plus') + '<span>Crear un plan<br><small>vacío o hecho por Cota</small></span>'; el.onclick = newPlan; box.append(el); return; }
  const s = P.s.slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0), done = s.filter(x => x.done).length;
  $('mpLine').textContent = s.length ? `${s.length} ${s.length === 1 ? 'actividad' : 'actividades'}, ${done} ${done === 1 ? 'hecha' : 'hechas'}${P.id === cfg.progActive ? '. Es «Tu plan» del inicio.' : '.'}` : 'Este plan aún no tiene actividades.';
  let first = null;
  for (const x of s) {
    const b = Planes.blocksFor(x), st = x.done ? 'Hecha' : x.date === t ? 'Hoy' : x.x || x.date < t ? 'Sin hacer' : '', el = document.createElement('button');
    el.className = 'card mpc' + (x.done ? ' ok' : x.date === t ? ' hoy' : x.date < t ? ' past' : ''); el.dataset.id = x.id;
    el.innerHTML = `${b ? '<canvas></canvas>' : ''}<div><h3>${esc(Planes.nameOf(x))}</h3><small>${esc(fechaL(x.date))}${x.t === 'ruta' ? '' : ', ' + hm(planTime(b))}${st ? ` <b class="st">${st}</b>` : ''}</small></div>`;
    el.onclick = () => actCard(P, x); box.append(el); if (b) blocks(el.querySelector('canvas'), b, cfg.ftp || 1); if (!first && !x.done && x.date >= t) first = el;
  }
  const add = document.createElement('button'); add.className = 'card add'; add.innerHTML = ico('i-plus') + '<span>Añadir actividad</span>'; add.onclick = () => actDialog(P); box.append(add);
  requestAnimationFrame(() => { if (first) box.scrollLeft = Math.max(0, first.offsetLeft - box.offsetLeft - 20); });
}
$('mpSel').onchange = e => { mp.sel = e.target.value; drawMyPlans(); };
$('mpAdd').onclick = () => actDialog(mpPlan()); $('mpNew').onclick = () => newPlan();
$('mpOpt').onclick = () => {
  const P = mpPlan(); if (!P) return; const active = P.id === cfg.progActive;
  const d = sheet(`<div style="padding-top:34px"><h2>Opciones del plan</h2><label>Nombre<input id="mpName" maxlength="60" value="${esc(P.title || Planes.GOALS[P.goal] || 'Plan')}"></label><p class="soft">${active ? 'Es «Tu plan»: sale en el inicio y en el correo semanal.' : 'Solo uno de tus planes sale en el inicio y en el correo semanal.'}</p><div class="row"><button class="main" data-a="save">Guardar el nombre</button>${active ? '' : '<button data-a="act">Usarlo como «Tu plan»</button>'}<button data-a="all">Ver por semanas</button>${PREVIEW ? '' : '<button data-a="send">Enviar a otra persona</button>'}<button class="quiet danger" data-a="del">Borrar el plan</button></div></div>`);
  for (const b of d.querySelectorAll('[data-a]')) b.onclick = async () => {
    const a = b.dataset.a;
    if (a === 'save') { const n = $('mpName').value.trim(); if (n) { P.title = n; saveProgs(); toast('Nombre guardado.'); } d.close(); return home(); }
    if (a === 'act') { cfg.progActive = P.id; saveProgs(); d.close(); toast('Ahora es «Tu plan».'); return home(); }
    if (a === 'all') { d.close(); return progAll(null, P); }
    if (a === 'send') return shareOpen('program', P, P.title || Planes.GOALS[P.goal] || 'Plan');
    if (a === 'del' && await ask(`¿Borrar el plan «${P.title || Planes.GOALS[P.goal]}» con sus ${P.s.length} actividades? Los entrenos que hiciste se quedan.`)) { d.close(); delProg(P.id); toast('Plan borrado.'); home(); }
  };
};
function actCard(P, x) {
  const b = Planes.blocksFor(x), t = today(), d = sheet(`${b ? '<canvas></canvas>' : ''}<div><p class="soft" style="margin:0">${esc(P.title || Planes.GOALS[P.goal] || 'Plan')}</p><h2>${esc(Planes.nameOf(x))}</h2><div class="facts"><span><b>${esc(fechaL(x.date))}</b>${x.date === t ? 'hoy' : ''}</span>${b ? `<span><b>${hm(planTime(b))}</b>duración</span><span><b>${b.length}</b>bloques</span>` : ''}</div>${Planes.textOf(x) ? `<p>${esc(Planes.textOf(x))}</p>` : ''}${x.done ? '<p class="soft">Hecha.</p>' : ''}<div class="row">${x.t === 'ruta' ? '' : startBtns}${guideA(P, x)}<button data-a="ed">Cambiar</button><button class="quiet" data-a="del">Quitar del plan</button></div></div>`);
  if (b) blocks(d.querySelector('canvas'), b, cfg.ftp || 1);
  for (const k of d.querySelectorAll('[data-a]')) k.onclick = async () => {
    const a = k.dataset.a;
    if (a === 'ed') { d.close(); return actDialog(P, x); }
    if (a === 'del') { if (!await ask(`¿Quitar «${Planes.nameOf(x)}» del ${fechaL(x.date)}?`)) return; P.s = P.s.filter(q => q !== x); saveProgs(); d.close(); return home(); }
    d.close(); openPower({ name: Planes.nameOf(x), blocks: b, ps: x.date, pp: P.id, sid: x.id, test: x.t === 'test' || undefined, ...(x.sp ? { sp: x.sp } : {}) }, a === 'sim');
  };
}
/* Añadir o cambiar una actividad: una sesión tipo (con sus minutos), uno de tus entrenamientos o uno de la biblioteca */
const ACT_T = ['spS', 'spM', 'spMS', 'rec', 'z2', 'z2hr', 'largo', 'tempo', 'tempohr', 'ss', 'umbral', 'vo2', 'test'];
let actCtx = null;
function actPick() { const v = $('actW').value, [k, id] = [v.slice(0, 1), v.slice(2)]; if (k === 't') return { t: id }; const w = k === 'p' ? mp.plans.find(p => p.id === id) : LIB.find(p => p.id === id); return w ? { w } : null; }
function actShow() {
  const q = actPick(), fixed = !q || !!q.w || q.t === 'test'; $('actML').hidden = fixed;
  const b = !q ? null : q.w ? q.w.blocks : Planes.blocksFor({ t: q.t, l: 2, m: +$('actM').value || 45 });
  $('actInfo').textContent = !q ? '' : `${hm(planTime(b))}. ${q.w ? q.w.text || '' : Planes.T[q.t].text}`; if (b) blocks($('actCv'), b, cfg.ftp || 1);
}
function actDialog(P, x) {
  if (!P) return newPlan(); actCtx = { P, x }; const L = progs(), t = today();
  $('actT').textContent = x ? 'Cambiar actividad' : 'Añadir actividad'; $('actDel').hidden = !x; $('actErr').hidden = true;
  $('actPlan').innerHTML = L.map(p => `<option value="${esc(p.id)}">${esc(p.title || Planes.GOALS[p.goal] || 'Plan')}</option>`).join(''); $('actPlan').value = P.id; $('actPlan').disabled = !!x;
  const mine = mp.plans.slice().sort((a, b) => b.created - a.created);
  $('actW').innerHTML = `<optgroup label="Sesiones tipo (eliges los minutos)">${ACT_T.map(k => `<option value="t:${k}">${esc(Planes.T[k].name)}</option>`).join('')}</optgroup>${mine.length ? `<optgroup label="Tus entrenamientos">${mine.map(p => `<option value="p:${esc(p.id)}">${esc(p.name)}</option>`).join('')}</optgroup>` : ''}<optgroup label="Biblioteca de Cota">${LIB.map(p => `<option value="l:${esc(p.id)}">${esc(p.name)}</option>`).join('')}</optgroup>`;
  if (x) { $('actW').value = x.t && !x.b ? 't:' + x.t : x.src || ''; if (!$('actW').value) { const o = new Option(Planes.nameOf(x) + ' (actual)', 'x:'); $('actW').prepend(o); $('actW').value = 'x:'; } $('actDate').value = x.date; $('actM').value = x.m || 45; }
  else { let d = t; while (P.s.some(q => q.date === d)) d = Planes.addDays(d, 1); $('actDate').value = d; $('actW').value = 't:' + (P.goal === 'maraton' ? 'spS' : 'z2'); $('actM').value = 45; }
  $('dAct').returnValue = ''; $('dAct').showModal(); actShow();
}
$('actW').onchange = actShow; $('actM').oninput = actShow;
$('actDel').onclick = async () => { const { P, x } = actCtx || {}; if (!x || !await ask(`¿Quitar «${Planes.nameOf(x)}» del plan?`)) return; P.s = P.s.filter(q => q !== x); saveProgs(); $('dAct').close(); home(); };
$('fAct').onsubmit = e => {
  e.preventDefault(); const { x } = actCtx || {}, P = progs().find(p => p.id === $('actPlan').value) || actCtx.P, date = $('actDate').value, v = $('actW').value, q = actPick(), m = Math.max(15, Math.min(240, +$('actM').value || 45));
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) { $('actErr').textContent = 'Elige un día.'; $('actErr').hidden = false; return; }
  const n = x || { id: uid() }; n.date = date;
  if (v !== 'x:') { for (const k of ['t', 'b', 'name', 'text', 'src', 'm', 'l']) delete n[k]; if (q.t) Object.assign(n, { t: q.t, l: 2, m: q.t === 'test' ? 31 : m }); else Object.assign(n, { name: q.w.name, text: q.w.text || '', b: q.w.blocks.map(b => ({ ...b })), m: Math.round(planTime(q.w.blocks) / 60), src: v }); }
  delete n.x; if (!x) P.s.push(n); P.s.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0); planSpan(P); mp.sel = P.id; saveProgs();
  $('dAct').close(); toast(x ? 'Actividad cambiada.' : `Añadida al plan el ${fechaL(date)}.`); home();
};
function newPlan() { $('npName').value = 'Mi plan'; $('npAct').checked = !prog(); for (const r of document.querySelectorAll('[name=npK]')) r.checked = r.value === 'vacio'; $('dNewP').returnValue = ''; $('dNewP').showModal(); }
$('dNewP').onclose = () => {
  if ($('dNewP').returnValue !== 'ok') return; const name = $('npName').value.trim() || 'Mi plan', active = $('npAct').checked, kind = document.querySelector('[name=npK]:checked')?.value;
  if (kind === 'cota') { newPlanCtx = { name, active }; return progNew(); }
  const p = { id: uid(), title: name, goal: 'propio', weeks: 1, days: [], min: 45, start: today(), end: today(), s: [] }; progs().push(p); if (active || !prog()) cfg.progActive = p.id; mp.sel = p.id; saveProgs();
  toast('Plan creado. Añade sus actividades.'); home().then(() => { $('mp').scrollIntoView({ block: 'center' }); actDialog(p); });
};
/* Ruta para una sesión de ruta larga: la que más se parezca en distancia y desnivel */
const pickRoute = (routes, x) => routes.map(r => { const rt = build(r); return { r, k: Math.abs(rt.total / 1000 - x.km) / x.km + Math.abs(rt.gain - x.up) / Math.max(300, x.up) }; }).sort((a, b) => a.k - b.k)[0]?.r || null;
function progAll(routes, P = prog()) {
  const t = today(), by = {}; for (const x of P.s) { const w = Math.floor((Date.parse(x.date) - Date.parse(Planes.addDays(P.start, -Planes.dow(P.start)))) / 6048e5); (by[w] ||= []).push(x); }
  sheet(`<div style="padding-top:34px"><h2>${esc(P.title || Planes.GOALS[P.goal])}</h2><p class="soft">${P.weeks} semanas, del ${esc(Planes.fecha(P.s[0]?.date || P.start))} al ${esc(Planes.fecha(P.end))}. ${esc(GOALTX[P.goal])}</p>${Object.entries(by).map(([w, l]) => `<h3 style="margin-top:18px">Semana ${+w + 1}${l.every(x => ['z2', 'rec', 'tempo', 'z2hr'].includes(x.t)) && P.goal !== 'volver' && +w < P.weeks - 1 && +w % 4 === 3 ? ', descarga' : ''}</h3><ul class="pgL">${l.map(x => `<li class="${x.done ? 'ok' : x.x ? 'skip' : x.date === t ? 'today' : ''}"><span>${esc(Planes.fecha(x.date))}</span><b>${esc(Planes.nameOf(x))}</b><small>${x.done ? 'Hecha' : x.x ? 'Saltada' : x.t === 'ruta' ? '' : x.m + ' min'}</small></li>`).join('')}</ul>`).join('')}</div>`);
}
function progNew() {
  $('pgDays').innerHTML = Planes.DIAS.map((d, i) => `<label class="chip"><input type="checkbox" value="${i}" ${[1, 3, 5].includes(i) ? 'checked' : ''}><span>${d[0].toUpperCase() + d.slice(1, 3)}</span></label>`).join('');
  $('pgStart').value = today(); $('pgErr').hidden = true; const sync = () => { $('pgMarcha').hidden = $('pgGoal').value !== 'marcha'; $('pgTxt').textContent = GOALTX[$('pgGoal').value]; }; $('pgGoal').onchange = sync; sync(); $('dProg').returnValue = ''; $('dProg').showModal();
}
$('dProg').onclose = () => {
  if ($('dProg').returnValue !== 'ok') return;
  let p; try { p = Planes.gen({ goal: $('pgGoal').value, weeks: +$('pgW').value, days: [...$('pgDays').querySelectorAll('input:checked')].map(i => +i.value), min: +$('pgMin').value, start: $('pgStart').value || today(), km: +$('pgKm').value, up: +$('pgUp').value }); }
  catch (e) { toast(e.message); return progNew(); }
  const ctx = newPlanCtx || { active: true }; newPlanCtx = null; p = { id: uid(), ...(ctx.name ? { title: ctx.name } : {}), ...p }; for (const x of p.s) x.id = uid();
  progs().push(p); if (ctx.active || !prog()) cfg.progActive = p.id; mp.sel = p.id; saveProgs();
  toast(cfg.progActive === p.id ? 'Plan creado. Lo tienes en «Tu plan» y en «Entrenar por potencia».' : 'Plan creado. Lo tienes en «Entrenar por potencia».'); home().then(() => $(cfg.progActive === p.id ? 'plan' : 'mp').scrollIntoView());
};
/* Evolución del FTP: cada vez que lo cambias queda apuntado */
function ftpChart() {
  const L = (cfg.ftpLog || []).slice(-24), on = L.length >= 2; $('ftpH').hidden = $('ftpHT').hidden = !on; if (!on) return;
  const [x, w, h] = ctx2($('ftpH')), lo = Math.min(...L.map(q => q[1])) - 10, hi = Math.max(...L.map(q => q[1])) + 10, X = i => 24 + (w - 60) * i / (L.length - 1), Y = v => h - 26 - (v - lo) / (hi - lo) * (h - 50);
  x.strokeStyle = '#ffd60a'; x.lineWidth = 3; x.lineJoin = 'round'; x.beginPath(); L.forEach((q, i) => x[i ? 'lineTo' : 'moveTo'](X(i), Y(q[1]))); x.stroke();
  x.font = '600 15px Barlow,sans-serif'; x.textAlign = 'center'; L.forEach((q, i) => { x.fillStyle = '#ffd60a'; x.beginPath(); x.arc(X(i), Y(q[1]), 5, 0, 7); x.fill(); if (i === 0 || i === L.length - 1 || L.length < 7) { x.fillStyle = '#fff'; x.fillText(q[1] + ' W', X(i), Y(q[1]) - 10); x.fillStyle = '#adadad'; x.fillText(+q[0].slice(8) + '/' + +q[0].slice(5, 7), X(i), h - 6); } });
}

/* ---------- Tu perfil ---------- */
function avatar() { const c = cfg.color || user?.color || '#ffd60a', n = (cfg.alias || user?.name || user?.email || 'C').trim(); for (const e of [$('ini'), $('pfAv')]) { e.textContent = (n[0] || 'C').toUpperCase(); e.style.background = c; e.style.color = (parseInt(c.slice(1, 3), 16) * .3 + parseInt(c.slice(3, 5), 16) * .59 + parseInt(c.slice(5, 7), 16) * .11) > 150 ? '#000' : '#fff'; } }
const hzText = () => { const m = +$('pfMax').value || 0; $('pfHz').textContent = m ? 'Tus zonas: ' + C.HRZ.map(z => `${z[0].split(' ')[0]} ${Math.round(z[1] * m / 100)}-${Math.round(z[2] * m / 100)}`).join(', ') + ' ppm.' : 'Sin pulso máximo se usa 185 ppm. Si no lo sabes, pon el más alto que hayas visto en un esfuerzo a tope.'; };
$('bPerfil').onclick = async () => {
  $('acc').open = false; $('pfMail').textContent = user.email; $('pfName').value = cfg.alias || ''; $('pfName').placeholder = user.name || ''; $('pfCol').value = cfg.color || user.color || '#ffd60a'; $('pfRank').checked = cfg.rankOn !== false; $('pfMax').value = cfg.fcMax || ''; $('pfRep').value = cfg.fcRep || ''; $('pfMail2').checked = cfg.mailWeek !== false; $('pfTest').hidden = !SRV.mail || PREVIEW; $('pfTestM').textContent = ''; hzText(); avatar(); $('dPerfil').returnValue = ''; $('dPerfil').showModal();
  const box = $('pfRanks'); box.textContent = 'Cargando…'; try { const r = await fetch('/api/perfil/rankings'); if (!r.ok) throw 0; const l = await r.json(); box.innerHTML = l.length ? '<ul class="pgL">' + l.map(x => `<li><b>${esc(x.name || 'Ruta')}</b><span>${x.total ? `${medal(x.total.pos) || x.total.pos + '.º'} de ${x.total.of} en la ruta (${hms(x.total.t)})` : ''}${x.climbs.length ? `${x.total ? '. ' : ''}${x.climbs.length === 1 ? 'Un puerto' : x.climbs.length + ' puertos'}: mejor puesto ${Math.min(...x.climbs.map(c => c.pos))}.º` : ''}</span></li>`).join('') + '</ul>' : 'Todavía no sales en ningún ranking. Haz una ruta completa o un puerto con la bici conectada.'; } catch { box.textContent = 'No se han podido cargar.'; }
};
$('pfMax').oninput = hzText; $('pfCol').oninput = () => { $('pfAv').style.background = $('pfCol').value; };
$('pfTest').onclick = async () => { $('pfTestM').textContent = 'Enviando…'; try { await post('/api/resumen/prueba', {}); $('pfTestM').textContent = 'Enviado a ' + user.email + '. Mira también en el correo no deseado.'; } catch (e) { $('pfTestM').textContent = e instanceof TypeError ? noSrv() : e.message; } };
$('dPerfil').onclose = () => { if ($('dPerfil').returnValue !== 'ok') return avatar(); Object.assign(cfg, { alias: $('pfName').value.trim().slice(0, 30), color: $('pfCol').value, rankOn: $('pfRank').checked, fcMax: C.clamp(+$('pfMax').value || 0, 0, 230), fcRep: C.clamp(+$('pfRep').value || 0, 0, 110), mailWeek: $('pfMail2').checked }); if (cfg.fcMax && cfg.fcMax < 100) cfg.fcMax = 0; for (const k of ['alias', 'color', 'rankOn', 'fcMax', 'fcRep', 'mailWeek']) saveCfg(k); avatar(); toast('Perfil guardado.'); };

/* ---------- Importar de Strava ---------- */
const poly5 = s => { const o = []; let i = 0, a = 0, b = 0; const n = () => { let r = 0, k = 1, c; do { c = s.charCodeAt(i++) - 63; r += (c & 31) * k; k *= 32; } while (c >= 32); return r % 2 ? -(r + 1) / 2 : r / 2; }; while (i < s.length) { a += n(); b += n(); o.push([a / 1e5, b / 1e5]); } return o; };
function thumb(cv, line) { const [x, w, h] = ctx2(cv); if (line.length < 2) return; let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (const p of line) { a = Math.min(a, p[1]); b = Math.max(b, p[1]); c = Math.min(c, p[0]); e = Math.max(e, p[0]); } const k = Math.cos(c * Math.PI / 180), s = Math.min((w - 8) / ((b - a) * k || 1e-9), (h - 8) / ((e - c) || 1e-9)); x.strokeStyle = '#ffd60a'; x.lineWidth = 2; x.lineJoin = 'round'; x.beginPath(); for (const p of line) x.lineTo(w / 2 + (p[1] - (a + b) / 2) * k * s, h / 2 - (p[0] - (c + e) / 2) * s); x.stroke(); }
let impT = 'rutas', impP = 1;
$('bImp').onclick = () => { if (PREVIEW) return toast('Strava está disponible en la versión para el ordenador.'); impTab('rutas'); $('dImp').showModal(); };
$('impTabs').onclick = e => { const b = e.target.closest('[data-t]'); if (b) impTab(b.dataset.t); };
function impSay(t, bad) { $('impMsg').className = bad ? 'err' : 'soft'; $('impMsg').innerHTML = t; }
async function impTab(t) {
  impT = t; impP = 1; for (const b of $('impTabs').children) { b.classList.toggle('sel', b.dataset.t === t); b.setAttribute('aria-selected', b.dataset.t === t); } $('impUrl').hidden = t !== 'url'; $('impList').textContent = ''; $('impMore').hidden = true; impSay('');
  if (!strava?.connected) return impSay('Primero conecta tu cuenta de Strava con el botón de arriba, en la barra.', true);
  if (!strava.read) return impSay('Para importar, Cota necesita permiso de lectura en Strava. <button class="main" id="impRe">Volver a conectar Strava</button>', true), $('impRe').onclick = () => { location.href = '/strava/login'; };
  if (t !== 'url') impLoad();
}
async function impLoad() {
  impSay('Cargando…'); $('impMore').hidden = true;
  try { const q = await fetch(impT === 'rutas' ? '/api/strava/rutas' : '/api/strava/actividades?p=' + impP), j = await q.json(); if (!q.ok) throw new Error(j.error);
    if (!j.length && impP === 1) return impSay(impT === 'rutas' ? 'No tienes rutas guardadas en Strava.' : 'No hay actividades con recorrido.'); impSay('');
    for (const it of j) { const li = document.createElement('div'); li.className = 'impI'; li.innerHTML = `<canvas aria-hidden="true"></canvas><span><b>${esc(it.name)}</b><small>${nf(it.km, 1)} km, ${nf(it.up)} m${it.date ? ', ' + new Date(it.date).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</small></span><button>Importar</button>`; $('impList').append(li); thumb(li.querySelector('canvas'), poly5(it.poly || ''));
      const b = li.querySelector('button'); b.onclick = async () => { b.disabled = true; b.textContent = 'Importando'; try { await impOne(impT === 'rutas' ? { ruta: it.id } : { act: it.id }, it.name); b.textContent = 'Importada'; } catch (e) { b.disabled = false; b.textContent = 'Importar'; impSay(e.message, true); } }; }
    $('impMore').hidden = impT !== 'act' || j.length < 20;
  } catch (e) { impSay(e instanceof TypeError ? noSrv() : e.message, true); }
}
$('impMore').onclick = () => { impP++; impLoad(); };
async function impOne(o, name) {
  let pts; if (o.ruta) { const q = await fetch('/api/strava/gpx?ruta=' + encodeURIComponent(o.ruta)); if (!q.ok) throw new Error((await q.json()).error); const g = C.parseGpx(await q.text()); pts = g.pts; name = name || g.name; }
  else { const q = await fetch('/api/strava/actividad?id=' + encodeURIComponent(o.act)), j = await q.json(); if (!q.ok) throw new Error(j.error); pts = j.pts; }
  C.buildRoute(pts, cfg); await put('routes', { id: uid(), name: name || 'Ruta de Strava', created: Date.now(), pts, strava: o.ruta || o.act }); clearFilters(); home(); toast(`«${name}» añadida a tus rutas.`);
}
$('impGo').onclick = async () => { const m = /strava\.com\/routes\/(\d{1,25})/.exec($('impU').value) || /^(\d{6,25})$/.exec($('impU').value.trim()); if (!m) return impSay('Pega el enlace completo de la ruta, por ejemplo https://www.strava.com/routes/123456.', true); $('impGo').disabled = true; impSay('Importando…'); try { await impOne({ ruta: m[1] }, ''); impSay('Ruta añadida a tus rutas.'); $('impU').value = ''; } catch (e) { impSay(e instanceof TypeError ? noSrv() : e.message, true); } $('impGo').disabled = false; };

/* ---------- Entrenamientos por potencia ---------- */
const planTime = b => b.reduce((t, q) => t + q.s, 0), B = (m, p) => ({ s: m * 60, p }), rep = (n, ...b) => Array.from({ length: n }, () => b.map(q => ({ ...q }))).flat();
const LIB = [
  { id: 'l-rampa', name: 'Test de FTP en rampa', test: true, text: 'El objetivo sube cada minuto. Aguanta hasta que no puedas más, deja de pedalear y pulsa Terminar. Cota calculará tu FTP.', blocks: [B(5, 45), ...Array.from({ length: 26 }, (_, i) => B(1, 50 + 6 * i))] },
  { id: 'l-rec', name: 'Recuperación', text: 'Piernas sueltas para el día después de un esfuerzo.', blocks: [B(5, 45), B(20, 55), B(5, 45)] },
  { id: 'l-fondo', name: 'Fondo de una hora', text: 'Ritmo cómodo y constante para ganar base.', blocks: [B(10, 55), B(40, 70), B(10, 50)] },
  { id: 'l-sweet', name: 'Sweet spot 3 x 12', text: 'Justo por debajo del umbral: mucho estímulo con una fatiga asumible.', blocks: [B(10, 55), ...rep(3, B(12, 90), B(4, 55)), B(6, 50)] },
  { id: 'l-umbral', name: 'Umbral 2 x 20', text: 'Dos bloques largos cerca de tu FTP.', blocks: [B(12, 58), B(20, 97), B(6, 55), B(20, 97), B(8, 50)] },
  { id: 'l-vo2', name: 'VO2 máx. 5 x 3', text: 'Series cortas y duras para subir tu techo.', blocks: [B(12, 60), ...rep(5, B(3, 115), B(3, 50)), B(8, 50)] },
  { id: 'l-z2hr', name: 'Fondo por pulso, 1 hora', hr: true, text: 'La bici ajusta los vatios para que tu pulso se quede en zona 2. Necesita el pulsómetro.', blocks: Planes.T.z2hr.blocks(2, 60) },
  { id: 'l-tempohr', name: 'Tempo por pulso 3 x 14', hr: true, text: 'Tres bloques en zona 3 de pulso, con recuperación en zona 1.', blocks: Planes.T.tempohr.blocks(2, 75) },
  { id: 'l-rechr', name: 'Recuperación por pulso', hr: true, text: 'Media hora en zona 1. Si el pulso sube, la bici afloja sola.', blocks: [B(5, 45), { s: 1800, p: 50, hz: 1 }, B(5, 45)] }];
function drawPlans(plans) {
  $('ftpLine').textContent = cfg.ftp ? `Tu FTP es de ${nf(cfg.ftp)} W. La bici ajusta el freno para que mantengas el objetivo.` : 'Pon tu FTP en Ajustes para empezar. Si no lo sabes, pon 150 y haz el test en rampa.';
  const box = $('plans'); box.textContent = '';
  const card = (name, sub, bl, fn) => { const el = document.createElement('button'); el.className = 'card'; el.innerHTML = `<canvas></canvas><div><h3>${esc(name)}</h3><small>${sub}</small></div>`; el.onclick = fn; box.append(el); blocks(el.querySelector('canvas'), bl, cfg.ftp || 1); };
  card('Entreno libre', 'Cambia el % sobre la marcha', [60, 65, 72, 80, 70, 88, 95, 84, 102, 90, 75, 62].map(p => ({ s: 60, p, run: true })), () => freeCard());
  for (const p of plans.sort((a, b) => b.created - a.created).concat(LIB)) card(p.name, `${hm(planTime(p.blocks))}, ${p.test ? 'hasta el límite' : p.blocks.some(b => b.hz) ? 'guiado por pulso' : nf(p.blocks.reduce((a, q) => a + q.s * q.p, 0) / planTime(p.blocks)) + ' % de media'}`, p.blocks, () => planCard(p));
}
const startBtns = `${PREVIEW ? '' : `<button class="main" data-a="go">${ico('i-play')}Empezar</button>`}<button class="${PREVIEW ? 'main' : ''}" data-a="sim">Simular</button>`;
function freeCard() {
  const d = sheet(`<div style="padding-top:34px"><h2>Entreno libre</h2><p>Empieza con un porcentaje de tu FTP y cámbialo mientras pedaleas con los botones, las flechas del teclado o los botones del manillar.</p><label>Empezar al, %<input id="freePct" type="number" min="20" max="250" value="60" style="max-width:9em"></label><div class="row">${startBtns}</div></div>`);
  for (const b of d.querySelectorAll('[data-a]')) b.onclick = () => { const p = C.clamp(+$('freePct').value || 60, 20, 250); d.close(); openPower(null, b.dataset.a === 'sim', null, p); };
}
const rpmOf = b => { const c = b.map(q => q.c).filter(Boolean); if (!c.length) return ''; const a = Math.min(...c), z = Math.max(...c); return `<span><b>${a === z ? a : a + '-' + z}</b>rpm</span>`; };
function planCard(p) {
  const lib = p.id.startsWith('l-'), t = planTime(p.blocks), d = sheet(`<canvas></canvas><div><h2>${esc(p.name)}</h2><div class="facts"><span><b>${hm(t)}</b>${p.test ? 'como mucho' : ''}</span><span><b>${p.blocks.length}</b>bloques</span>${cfg.ftp ? `<span><b>${nf(Math.max(...p.blocks.map(b => b.p)) * cfg.ftp / 100)}</b>W en el más duro</span>` : ''}${rpmOf(p.blocks)}${p.blocks.some(b => b.pos === 'pie' || b.sw) ? `<span><b>${hm(p.blocks.reduce((t, b) => t + C.pieTime(b), 0))}</b>de pie</span>` : ''}</div>${p.text ? `<p>${esc(p.text)}</p>` : ''}${p.sp ? `<p><a href="https://open.spotify.com/playlist/${encodeURIComponent(p.sp)}" target="_blank" rel="noopener">Abrir su lista en Spotify</a></p>` : ''}<div class="row">${startBtns}<button data-a="ed">${lib ? 'Copiar y editar' : 'Editar'}</button><button data-a="img">Imagen</button>${PREVIEW ? '' : '<button data-a="send">Enviar</button>'}${lib ? '' : '<button class="quiet" data-a="del">Borrar</button>'}</div></div>`);
  blocks(d.querySelector('canvas'), p.blocks, cfg.ftp || 1);
  for (const b of d.querySelectorAll('[data-a]')) b.onclick = async () => { const a = b.dataset.a; if (a === 'send') return shareOpen('plan', p, p.name); if (a === 'img') return imgShow({ title: 'Imagen del entreno', text: 'El entreno con sus bloques, vatios, cadencia y postura, para guardarlo o compartirlo.', one: true, name: () => `cota-entreno-${plain(p.name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'potencia'}.jpg`, make: async () => [{ blob: await CotaImg.plan(p, cfg.ftp, `Entreno por potencia, ${hm(planTime(p.blocks))}${cfg.ftp ? `, FTP ${nf(cfg.ftp)} W` : ''}`), label: '', k: '' }] }); if (a === 'del') { if (await ask(`¿Borrar el entrenamiento «${p.name}»? Estará 30 días en la papelera.`)) { d.close(); await trash('plans', p.id); home(); } return; } d.close(); if (a === 'ed') return editPlan(p, lib); openPower(p, a === 'sim'); };
}
let ed = null;
function editPlan(p, copy) {
  ed = p && copy ? { id: uid(), created: Date.now(), ...(p.sp ? { sp: p.sp } : {}), blocks: p.blocks.map(b => ({ ...b })) } : p ? { ...p, blocks: p.blocks.map(b => ({ ...b })) } : { id: uid(), created: Date.now(), blocks: [{ s: 600, p: 55 }, ...Array.from({ length: 4 }, () => [{ s: 240, p: 105 }, { s: 180, p: 55 }]).flat(), { s: 600, p: 50 }] };
  $('plTitle').textContent = p && !copy ? 'Editar entrenamiento' : 'Crear entrenamiento'; $('plName').value = p ? p.name : 'Series de 4 x 4 minutos'; $('plErr').hidden = true; $('dPlan').showModal(); rows();
}
function rows() {
  const box = $('plRows'); box.textContent = '';
  ed.blocks.forEach((b, i) => {
    const el = document.createElement('div'); el.className = 'blk';
    el.innerHTML = `<label>Min<input type="number" min="0" max="300" value="${Math.floor(b.s / 60)}"></label><label>Seg<input type="number" min="0" max="59" value="${b.s % 60}"></label><label>% FTP<input type="number" min="20" max="250" value="${b.p}"></label><label>Rpm<input type="number" min="40" max="130" placeholder="Libre" value="${b.c || ''}"></label><label>Postura<select><option value="">Sentado</option><option value="pie"${b.pos === 'pie' ? ' selected' : ''}>De pie</option></select></label><label>Saltos<select><option value="">No</option>${[30, 45, 60].map(v => `<option value="${v}"${b.sw === v ? ' selected' : ''}>Cada ${v} s</option>`).join('')}</select></label><b></b><span class="row"><button title="Subir" aria-label="Subir el bloque ${i + 1}">▲</button><button title="Bajar" aria-label="Bajar el bloque ${i + 1}">▼</button><button title="Duplicar" aria-label="Duplicar el bloque ${i + 1}">⧉</button><button title="Quitar" aria-label="Quitar el bloque ${i + 1}">✕</button></span>`;
    const f = el.querySelectorAll('input'), w = el.querySelector('b'), watts = () => w.textContent = cfg.ftp ? nf(cfg.ftp * b.p / 100) + ' W' : ''; watts();
    f.forEach(q => q.oninput = () => { b.s = Math.round(C.clamp(+f[0].value || 0, 0, 300) * 60 + C.clamp(+f[1].value || 0, 0, 59)); b.p = C.clamp(+f[2].value || 0, 0, 250); const c = Math.round(+f[3].value || 0); if (c >= 40 && c <= 130) b.c = c; else delete b.c; watts(); prev(); });
    const sl = el.querySelectorAll('select'); sl[0].onchange = e => { if (e.target.value === 'pie') b.pos = 'pie'; else delete b.pos; prev(); }; sl[1].onchange = e => { const v = +e.target.value; if (v) b.sw = v; else { delete b.sw; delete b.so; } prev(); };
    const k = el.querySelectorAll('button'), B = ed.blocks, act = fn => () => { fn(); rows(); };
    k[0].onclick = act(() => i && B.splice(i - 1, 0, B.splice(i, 1)[0])); k[1].onclick = act(() => i < B.length - 1 && B.splice(i + 1, 0, B.splice(i, 1)[0])); k[2].onclick = act(() => B.splice(i, 0, { ...b })); k[3].onclick = act(() => B.splice(i, 1)); box.append(el);
  }); prev();
}
function prev() { const t = planTime(ed.blocks); blocks($('plCv'), ed.blocks, cfg.ftp || 1); $('plSum').textContent = ed.blocks.length ? `${ed.blocks.length} ${ed.blocks.length === 1 ? 'bloque' : 'bloques'}, ${hms(t)} en total` : 'Añade un bloque para empezar.'; }
$('plAdd').onclick = () => { ed.blocks.push({ s: 300, p: 75 }); rows(); };
$('sAdd').onclick = () => { const v = (id, a, b) => C.clamp(+$(id).value || a, a, b); for (let i = 0, n = Math.round(v('sN', 1, 30)); i < n; i++) ed.blocks.push({ s: Math.round(v('sA', .25, 180) * 60), p: v('sAp', 20, 250) }, { s: Math.round(v('sB', .25, 180) * 60), p: v('sBp', 20, 250) }); rows(); };
$('plSave').onclick = async () => { const e = $('plErr'), bad = ed.blocks.findIndex(b => b.s < 5 || b.p < 20); e.hidden = true; if (!ed.blocks.length || bad >= 0) { e.textContent = bad >= 0 ? `El bloque ${bad + 1} debe durar 5 segundos o más y tener al menos un 20 %.` : 'Añade al menos un bloque.'; e.hidden = false; return; } ed.name = $('plName').value.trim() || 'Entrenamiento'; await put('plans', ed); $('dPlan').close(); home(); };

/* ---------- TV ----------
   El mirror lo hace el sistema (Miracast, AirPlay o Smart View). Cota explica cómo, detecta TV
   si está como segunda pantalla y se abre en ella a pantalla completa. */
let tvOn = false, tvScreens = null, idleT = 0;
const TV = {
  win: ['Pulsa el botón de abajo o las teclas <b>Windows + K</b>.', 'Elige tu TV Samsung y acepta el aviso que salga en ella.', 'Para ver lo mismo en los dos sitios, elige <b>Duplicar</b>. Para dejar libre la pantalla del ordenador, elige <b>Extender</b>.', 'Vuelve aquí y pulsa «Pasar a pantalla completa».'],
  mac: ['Abre el <b>Centro de control</b> y pulsa <b>Duplicar pantalla</b>.', 'Elige tu TV Samsung y escribe el código que salga en ella.', 'Vuelve aquí y pulsa «Pasar a pantalla completa».'],
  ios: ['Abre el <b>Centro de control</b> y pulsa <b>Duplicar pantalla</b>.', 'Elige tu TV Samsung y escribe el código que salga en ella.', 'Vuelve aquí y gira el dispositivo en horizontal.'],
  and: ['En un Galaxy, baja el panel rápido y pulsa <b>Smart View</b>. En otros móviles suele llamarse Enviar o Transmitir pantalla, y no todos funcionan con Samsung.', 'Elige tu TV Samsung y acepta el aviso que salga en ella.', 'Vuelve aquí, gira el dispositivo en horizontal y pulsa «Pasar a pantalla completa».'] };
const myOs = () => { const u = navigator.userAgent; return /Android/.test(u) ? 'and' : /iPhone|iPad/.test(u) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : /Mac/.test(u) ? 'mac' : 'win'; };
function tvSteps(os) { $('tvSteps').innerHTML = TV[os].map(t => `<li>${t}</li>`).join(''); $('tvWin').hidden = os !== 'win' || myOs() !== 'win' || PREVIEW; for (const b of $('tvOs').children) b.classList.toggle('sel', b.dataset.os === os); }
function tvState() { $('tvMsg').textContent = screen.isExtended ? 'Hay una segunda pantalla conectada. Cota se abrirá en ella.' : 'No se ve una segunda pantalla. Si estás duplicando, es lo normal: Cota se pondrá a pantalla completa en los dos sitios.'; }
function tvOpen() { if (tvOn) return document.exitFullscreen(); tvNet(); tvSteps(myOs()); tvState(); $('dTv').showModal(); }
$('bTv').onclick = $('bTv2').onclick = tvOpen; $('tvOs').onclick = e => { if (e.target.dataset.os) tvSteps(e.target.dataset.os); };
screen.addEventListener?.('change', () => { if ($('dTv').open) tvState(); });
$('tvGo').onclick = async () => {
  const el = document.documentElement; if (!el.requestFullscreen) { $('dTv').close(); return toast('Este navegador no tiene pantalla completa. Gira el dispositivo en horizontal.'); }
  const opt = { navigationUI: 'hide' }; let asked = false;
  if (screen.isExtended && window.getScreenDetails) try {
    asked = !tvScreens; tvScreens ||= await getScreenDetails(); const o = tvScreens.screens.filter(q => q !== tvScreens.currentScreen), t = o.find(q => /samsung/i.test(q.label)) || o.find(q => !q.isInternal) || o[0] || tvScreens.screens.find(q => /samsung/i.test(q.label)); if (t) opt.screen = t;
  } catch (e) { log('TV: ' + e.message); toast('Sin permiso para usar la otra pantalla. Arrastra la ventana de Cota a TV y vuelve a pulsar.'); if (asked) return; }
  try { await el.requestFullscreen(opt); tvOn = true; el.classList.add('tv'); $('bTv').classList.add('lit'); $('bTv2').classList.add('lit'); $('dTv').close(); nudge(); wake(); setTimeout(() => dispatchEvent(new Event('resize')), 300); }
  catch (e) { log('TV: ' + e.message); $('tvMsg').textContent = asked ? 'Permiso concedido. Pulsa otra vez «Pasar a pantalla completa».' : 'El navegador no ha permitido la pantalla completa. Pulsa F11.'; }
};
/* TV por wifi: manda a TV los mismos textos que se ven aquí, cuatro veces por segundo. */
const DEV = uid(); // distingue esta ventana de otras con la misma cuenta
const net = { on: false, clients: 0, busy: false, sent: null, tb: 0, t: 0 };
const IDS = ['rName', 'vT', 'vP', 'vPa', 'vC', 'vH', 'vHa', 'vV', 'vVa', 'hG', 'hE', 'kDone', 'kLeft', 'uDone', 'uLeft', 'pW', 'pPct', 'pL1', 'pLeft', 'pNext', 'pNextC', 'pTot', 'pD', 'pCad', 'pCadH', 'pBkN', 'pPos', 'posW', 'kPl', 'kPv', 'kPs', 'kCv', 'kCs', 'kTl', 'kTv', 'kTs'];
const push = async (t, d) => { const r = await fetch('/api/tv/push?t=' + t, { method: 'POST', headers: { 'x-cota-dev': DEV }, body: JSON.stringify(d) }); if (r.ok) net.clients = (await r.json()).clients; };
function tvShow(i) {
  net.on = i.on; net.clients = i.clients; $('tvOn').hidden = i.on; $('tvAddr').hidden = !i.on; if (!tvOn) for (const b of ['bTv', 'bTv2']) $(b).classList.toggle('lit', i.on && i.clients > 0); if (!i.on) return;
  if (i.web) { $('tvHost').textContent = i.urls[0]; $('twSt').textContent = i.clients ? 'Pantalla conectada. Ya puedes empezar.' : i.tvs ? 'Tu TV está vinculada. Abre en ella la dirección de arriba.' : ''; $('twOff').hidden = !i.tvs; return; }
  $('tvUrl').textContent = i.urls[0] || 'Sin conexión de red'; $('tvAlt').textContent = i.urls.length > 1 ? 'Si no funciona, prueba con ' + i.urls.slice(1).join(' o ') : ''; $('tvHelp').hidden = i.clients > 0; $('tvSt').textContent = i.clients ? 'TV conectada. Ya puedes empezar.' : i.hit ? 'El ordenador ya ve tu TV, pero falta el código. Escribe la dirección completa.' : 'Esperando a TV.'; $('tvSt').style.color = i.clients ? 'var(--ok)' : 'var(--cap)';
}
const tvAsk = async (p, post) => { const r = await fetch('/api/tv' + p, post ? { method: 'POST' } : {}), j = await r.json(); if (!r.ok) throw new Error(j.error); tvShow(j); };
async function tvNet() { $('tvNet').hidden = PREVIEW || SRV.web; $('tvWeb').hidden = !SRV.web; $('dTv').querySelector('details').open = PREVIEW; if (PREVIEW) return; $('tvErr').hidden = true; try { await tvAsk(''); while (true) { await wait(1500); if (!$('dTv').open) break; await tvAsk(''); } } catch {} }
$('fTw').onsubmit = async e => { e.preventDefault(); const m = $('twErr'); m.hidden = true; try { const r = await fetch('/api/tv/link', { method: 'POST', body: JSON.stringify({ code: $('twCode').value }) }), j = await r.json(); if (!r.ok) throw new Error(j.error); $('twCode').value = ''; toast('TV vinculada.'); net.sent = null; } catch (x) { m.textContent = x instanceof TypeError ? noSrv() : x.message; m.hidden = false; } };
$('twOff').onclick = async () => { if (await ask('¿Desvincular todas tus TV? Para volver a usarlas tendrás que escribir un código nuevo.')) tvAsk('/off', true).catch(() => {}); };
for (const [b, p] of [['tvOn', '/on'], ['tvOff', '/off']]) $(b).onclick = async () => { $('tvErr').hidden = true; try { await tvAsk(p, true); net.sent = null; } catch (e) { $('tvErr').textContent = e instanceof TypeError || e.message === 'No encontrado.' ? 'Cota está cerrada o sigue abierta la versión anterior. Cierra esta ventana y todas las ventanas negras de Cota, y vuelve a abrir «iniciar».' : e.message; $('tvErr').hidden = false; } };
const tvState1 = () => { const c = celebrate.last; return { ...tvState0(), cel: c && Date.now() - c.at < 6000 ? c : null, lay: cfg.tvLay || 'clasico', panel: cfg.panel || null }; };
function tvState0() {
  if (!ride && $('sum').hidden === false) return { mode: 'sum', title: $('sTitle').textContent, tot: [...$('tot').children].slice(0, 12).map(e => [e.children[0].textContent, e.children[1].textContent]) };
  if (!ride) return { mode: 'home', espera: cfg.tvWait, news: cfg.tvNews, vol: cfg.vol / 100 };
  const t = {}, gear = gearNow(); for (const i of IDS) t[i] = $(i).textContent; const o = { mode: ride.flat ? 'power' : 'ride', t, gear, pv: panelVals.out || null, msg: $('msg').hidden ? '' : $('msg').textContent, bp: net.bp || 0, sp: self.CotaSpot?.tvFlag?.() ? 1 : 0 }; if (ride.flat) return { ...o, cls: cfg.pwClase ? 1 : 0, pcol: drawPower.pcol || '', ccol: drawPower.ccol || '', bar: drawPower.frac ?? -1, mus: musState(), cd: drawPower.cd > 0 ? { n: drawPower.cd, t: $('cdnT').textContent } : null, pos: !$('posB').hidden };
  const k = $('climb').children, n = ride.samples.length; const hp = hrPts(ride.samples, ride.d - 480), hs = Math.max(1, Math.ceil(hp.length / 140)); return { ...o, hr: hp.filter((p, i) => i % hs === 0 || i === hp.length - 1).map(p => [Math.round(p[0]), p[1]]), fcMax: cfg.fcMax || 185, lugar: place.name, route: rec.id, d: ride.d, v: ride.v * (ride.cfg.warp || 1), moving: ride.state === 'riding' && !ride.auto, climb: [...k].filter(e => e.tagName !== 'DIV').map(e => e.textContent).concat(['', '']).slice(0, 3).concat($('climb').querySelector('i') ? parseInt($('climb').querySelector('i').style.width) : null), ghost: ghost && n ? ghost[Math.min(n, ghost.length) - 1].d : null, oth: others(n).filter(o => o.id !== 'g').map(o => [Math.round(o.d), o.color, o.name]), gName: rival ? rival.name : '', gTxt: $('ghost').hidden ? '' : $('gD').textContent, gOk: $('gD').style.color.includes('ok') };
}
function tvRoute() {
  const rt = ride.route, n = Math.min(3000, rt.n), r = (a, k) => Array.from({ length: n + 1 }, (_, i) => +rt.at(rt.total * i / n)[a].toFixed(k));
  return { id: rec.id, n, total: rt.total, lat: r('lat', 5), lon: r('lon', 5), ele: r('ele', 1), grade: Array.from({ length: n }, (_, i) => +rt.gradeAt(rt.total * (i + .5) / n).toFixed(1)), spain: inSpain(rt), tiles: IGN };
}
async function tvTick() {
  if (!net.on || net.busy || !user) return; const now = Date.now(); if (!ride && now - net.t < 2000) return; if (SRV.web && !net.clients && now - net.t < 5000) return; // sin pantallas mirando, casi no gasta datos
  net.busy = true; net.t = now;
  try {
    if (ride && !ride.flat && net.sent !== rec.id) { const id = rec.id; await push('route', tvRoute()); net.sent = id; }
    await push('state', tvState1());
    if (ride?.flat && now - net.tb > 1000) { net.tb = now; const s = ride.samples, st = Math.max(1, Math.ceil(s.length / 400)), tr = []; for (let i = 0; i < s.length; i += st) { const q = s.slice(i, i + st); tr.push(Math.round(q.reduce((a, x) => a + x.p, 0) / q.length / ride.cfg.ftp * 100)); } await push('blocks', { segs: pvSegs().map(q => [q.s, q.p, q.run ? 1 : 0]), trace: tr, pos: s.length }); }
  } catch {} net.busy = false;
}
if (!PREVIEW) setInterval(tvTick, 250);
/* Si el servidor se ha actualizado, se carga la versión nueva, pero nunca en mitad de un entreno. */
if (!PREVIEW) setInterval(async () => { if (ride || $('home').hidden || document.hidden || document.querySelector('dialog[open]')) return; try { const v = (await (await fetch('/api/version')).json()).version; if (SRV.version && v !== SRV.version && !ride && !document.querySelector('dialog[open]')) location.reload(); } catch {} }, 20000);
document.addEventListener('fullscreenchange', () => { if (document.fullscreenElement || !tvOn) return; tvOn = false; document.documentElement.classList.remove('tv', 'idle'); $('bTv').classList.remove('lit'); $('bTv2').classList.remove('lit'); });
function nudge() { const k = document.documentElement.classList; k.remove('idle'); clearTimeout(idleT); if (tvOn) idleT = setTimeout(() => { if (tvOn && ride && ride.state === 'riding' && !document.querySelector('dialog[open]')) { k.add('idle'); draw(true); } else nudge(); }, 4000); }
for (const e of ['pointermove', 'pointerdown']) addEventListener(e, nudge, { passive: true });

/* ---------- Al terminar: ranking, plan y FTP ---------- */
async function afterRide(r) {
  planMark(r);
  if (r.demo || r.kind === 'power' || !r.rkey) return; const route = curRoute?.id === r.routeId ? curRoute : await routeByKey(r.rkey); if (!route) return;
  const oc = offi(route), s = r.samples, full = s[0]?.o?.d < 25 && s.at(-1).d >= oc.total - 10, m = C.summarize(s);
  const climbs = oc.climbs.map(c => { const q = C.segTime(s, c.from, c.to); return { ...c, t: q?.t, w: q?.w }; });
  if (!full && !climbs.some(c => c.t)) return;
  const body = { key: r.rkey, name: route.name, total: oc.total, climbs, t: full ? s.length : null, w: Math.round(m.avgP || 0), kg: cfg.rider, ghost: full ? C.ghostOf(s, oc.total) : null };
  try { const q = await fetch('/api/ranking', { method: 'POST', body: JSON.stringify(body) }); if (!q.ok) { if (q.status >= 500) throw 0; return log('ranking: ' + (await q.json()).error); } r.rank = await q.json(); await put('rides', r); if (cur === r) segSection(r); const pb = r.rank.total?.pb || r.rank.climbs.some(c => c.pb); if (pb) toast(r.rank.total?.pos === 1 ? '¡Primero en el ranking de la ruta!' : 'Nueva mejor marca en el ranking.'); }
  catch { r.rankQ = body; await put('rides', r); queue('POST', 'rank', r.id); }
}
/* Puertos de este entreno: tu tiempo, tu medalla (tus 3 mejores) y tu puesto en el ranking */
async function segSection(r) {
  const box = $('segBox'); box.hidden = true; if (r.kind === 'power' || !r.rkey) return; const route = await routeByKey(r.rkey); if (!route || cur !== r) return;
  const oc = offi(route), s = r.samples, mine = await myTimes(route), full = s[0]?.o?.d < 25 && s.at(-1).d >= oc.total - 10, rows = [];
  const place = (k, pb) => { if (r.demo) return '<small>Simulación</small>'; if (!r.rank) return `<small>${r.rankQ ? 'Se enviará al volver internet' : ''}</small>`; const g = k === 'total' ? r.rank.total : r.rank.climbs.find(c => c.key === k); return g?.pos ? `<span>${medal(g.pos) || g.pos + '.º'} de ${g.of}${g.pb ? ', <b class="ok">mejor marca</b>' : ''}</span>` : '<small>Fuera del ranking</small>'; };
  const my = (list, t) => { const i = list.findIndex(x => Math.abs(x - t) < .6); return i >= 0 ? medal(i + 1) : ''; };
  if (full) rows.push([`Ruta completa, ${nf(oc.total / 1000, 1)} km`, s.length, Math.round(C.summarize(s).avgP || 0), r.demo ? '' : my(mine.total, s.length), place('total')]);
  for (const c of oc.climbs) { const q = C.segTime(s, c.from, c.to); if (q) rows.push([`${catName(c)}, km ${nf(c.from / 1000, 1)} (${nf(c.len / 1000, 1)} km al ${nf(c.avg, 1)} %)`, q.t, q.w, r.demo ? '' : my(mine.climbs[c.key] || [], q.t), place(c.key)]); }
  for (const { g, q, pb, was } of segRecords(r)) rows.push([`${g.n}, tu segmento (${nf((g.b - g.a) / 1000, 2)} km)`, q.t, q.w, pb ? `<span class="rec">Récord${was ? `, ${hms(Math.round(was - q.t))} mejor` : ''}</span>` : `<small>Récord ${hms(Math.round(g.r.t))}</small>`, '<small>Solo tuyo</small>']);
  if (!rows.length) return; box.hidden = false;
  $('segs').innerHTML = `<div class="segT"><small>Tramo</small><small>Tiempo</small><small>Potencia</small><small>Tus marcas</small><small>Ranking</small>${rows.map(([a, t, w, m, p]) => `<span>${esc(a)}</span><b>${hms(t)}</b><span>${nf(w)} W</span><span>${m || '<small>--</small>'}</span>${p}`).join('')}</div>${r.demo ? '<p class="soft">Las simulaciones no cuentan para el ranking ni para tus marcas.</p>' : ''}`;
}
function planMark(r) {
  const P = r.pp ? progs().find(p => p.id === r.pp) : prog(); if (r.demo || !P || !self.Planes) return; const day = Planes.ymd(r.start || Date.now()), min = r.samples.length / 60;
  const x = (r.sid && P.s.find(q => q.id === r.sid && !q.done)) || P.s.find(q => !q.x && !q.done && (r.ps ? q.date === r.ps : q.date === day && min >= (q.m || 30) * .6)); if (!x) return;
  x.done = r.id; delete x.x; saveProgs(); toast('Actividad del plan hecha. ¡Bien!');
  const mon = Planes.addDays(x.date, -Planes.dow(x.date)), wk = P.s.filter(q => q.date >= mon && q.date <= Planes.addDays(mon, 6) && !q.x); // ¿semana del plan completa?
  if (wk.length > 1 && wk.every(q => q.done)) setTimeout(() => celebrate('¡Semana completada!', `${wk.length} de ${wk.length} actividades de «${P.title || 'tu plan'}»`), 1500);
}
/* FTP: si el entreno apunta a uno más alto, se propone */
function ftpBox(r) {
  const e = $('ftpNew'); e.hidden = true; if (r.demo || r.test || r.ftpT) return; const g = C.ftpGuess(r.samples, { fcMax: cfg.fcMax, fcRep: cfg.fcRep, ftp: r.ftp || cfg.ftp }); if (!g) return;
  if (cfg.ftp && g.w < cfg.ftp * (g.hr ? 1.03 : 1.02)) return;
  e.innerHTML = `<span>${cfg.ftp ? `Por ${g.how}, tu FTP está en unos <b>${g.w} W</b>, por encima de los ${cfg.ftp} W que tienes puestos.` : `Por ${g.how}, tu FTP está en unos <b>${g.w} W</b>.`}</span><button class="main">Usar ${g.w} W</button>`; e.hidden = false;
  e.querySelector('button').onclick = () => { useFtp(g.w); e.hidden = true; };
}

/* ---------- Resumen y Strava ---------- */
let cur = null, strava = null;
async function summary(r, keep) {
  cur = r; tip(r); $('home').hidden = $('ride').hidden = true; $('sum').hidden = false; if (!keep) { summary.touched = false; toTop(); requestAnimationFrame(toTop); setTimeout(() => { if (cur === r && scrollY > 0 && !summary.touched) toTop(); }, 400); }
  const s = r.samples, m = C.summarize(s); $('sTitle').textContent = r.name; const pw = r.kind === 'power'; $('actName').value = r.title || r.name;
  $('tot').innerHTML = [['Distancia', nf(m.dist / 1000, 2) + ' km'], ['Tiempo', hms(m.time)], pw ? ['FTP', nf(r.ftp) + ' W'] : ['Subida', nf(m.up) + ' m'], ['Velocidad media', nf(m.avgV * 3.6, 1) + ' km/h'], ['Potencia media', nf(m.avgP) + ' W'], ['Potencia normalizada', nf(m.np) + ' W'], ...(pw ? [['Intensidad', nf(m.np / r.ftp, 2)]] : []), ['Potencia máxima', nf(m.maxP) + ' W'], ['Cadencia media', nf(m.avgC || 0) + ' rpm'], ['Pulso medio', m.avgH ? nf(m.avgH) + ' ppm' : 'Sin datos'], ['Pulso máximo', m.maxH ? nf(m.maxH) + ' ppm' : 'Sin datos'], ['Trabajo', nf(m.work / 1000) + ' kJ'], ...(r.ftp ? [['Carga', nf(C.load(m, r.ftp))]] : [])].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
  if (pw) blocks($('sumProf'), doneSegs(s, r.ftp, true), r.ftp, s); else { const rt = { total: 1e9, at: d => { const i = idx(d), b = s[i], a = s[i - 1]; return { ele: a && b.d > a.d && d < b.d ? a.e + (b.e - a.e) * (d - a.d) / (b.d - a.d) : b.e }; }, gradeAt: d => s[idx(d)].g }; let j = 0; function idx(d) { if (s[j].d > d) j = 0; while (j < s.length - 1 && s[j].d < d) j++; return j; } const [x, w, h] = ctx2($('sumProf')); profile(x, w, 0, h, rt, s[0].d, s.at(-1).d, 60); }
  { const [x, w, h] = ctx2($('traces')), T = 34, B = 26, L = 44, N = s.length, step = Math.max(1, Math.round(N / 400)), hr = m.maxH > 0; x.font = '15px Barlow,sans-serif';
    const pane = (k, col, y0, ph, unit, name) => { const v = []; for (let i = 0; i < N; i += step) { const a = s.slice(i, i + step).map(q => q[k]).filter(q => q != null); v.push(a.length ? a.reduce((t, q) => t + q, 0) / a.length : null); } const ok = v.filter(q => q != null), mx = Math.ceil(Math.max(...ok) / 50) * 50 || 50, mn = k === 'h' ? Math.floor(Math.min(...ok) / 20) * 20 : 0, Y = q => y0 + ph - (q - mn) / (mx - mn || 1) * ph;
      x.strokeStyle = '#3c3c3c'; x.lineWidth = 1; x.fillStyle = '#adadad'; x.textAlign = 'right'; for (const q of [mn, mx]) { x.beginPath(); x.moveTo(L, Y(q)); x.lineTo(w - 12, Y(q)); x.stroke(); x.fillText(q, L - 8, Y(q) + 5); }
      x.textAlign = 'left'; x.fillStyle = '#fff'; x.fillText(`${name}, ${unit}`, L, y0 - 8); x.strokeStyle = col; x.lineWidth = 2; x.beginPath(); let pen = false; v.forEach((q, i) => { if (q == null) { pen = false; return; } x[pen ? 'lineTo' : 'moveTo'](L + (w - L - 12) * i / Math.max(1, v.length - 1), Y(q)); pen = true; }); x.stroke(); };
    const ph = hr ? (h - 2 * T - B) / 2 : h - T - B; pane('p', '#ffd60a', T, ph, 'W', 'Potencia'); if (hr) pane('h', '#ff5a4d', 2 * T + ph, ph, 'ppm', 'Pulso'); x.fillStyle = '#adadad'; x.textAlign = 'left'; x.fillText('0:00', L, h - 6); x.textAlign = 'right'; x.fillText(hms(N), w - 12, h - 6); }
  upState(); segSection(r); ftpBox(r);
  $('bVuelo').hidden = pw || !s.some(x => x.lat != null) || PREVIEW; $('bImg').textContent = pw && r.plan?.blocks?.length ? 'Imágenes del entreno' : 'Imagen para compartir'; $('bShots').hidden = pw || !s.some(x => x.lat != null);
  $('bVuelo').onclick = async () => { const route = r.rkey ? await routeByKey(r.rkey) : null; let rt; try { rt = route ? build(route) : C.buildRoute(s.filter(x => x.lat != null).map(x => [x.lat, x.lon, x.e]), cfg); } catch { return toast('No se puede dibujar este recorrido.'); } const o = route ? rt : rt; openVuelo({ rt: o, name: r.title || r.name, sub: `${new Date(r.start).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })} · ${nf(m.dist / 1000, 1)} km · ${hms(m.time)}`, samples: s[0]?.o?.d > 25 ? null : s, climbs: o._cl ||= C.climbs(o), file: 'sobrevuelo-' + new Date(r.start).toLocaleDateString('sv') }); };
}
function tip(r) { // zonas y, si ha sido un test, el FTP nuevo
  $('znBox').hidden = !r.ftp; if (r.ftp) { const z = C.zoneTimes(r.samples, r.ftp), mx = Math.max(...z); $('zn').innerHTML = z.map((t, i) => `<span>${C.ZONES[i][0]}</span><div style="width:${t / mx * 100}%;background:${zone([50, 70, 80, 100, 110, 130][i])}"></div><b class="num" style="font-size:22px">${hms(t)}</b>`).join(''); }
  const mx = cfg.fcMax || Math.max(0, ...r.samples.map(x => x.h || 0)); $('hzBox').hidden = !r.samples.some(x => x.h) || !mx; if (!$('hzBox').hidden) { const z = C.hrZoneTimes(r.samples, mx).slice(1), m2 = Math.max(1, ...z); $('hz').innerHTML = z.map((t, i) => `<span>${C.HRZ[i][0]}<small> ${Math.round(C.HRZ[i][1] * mx / 100)}-${Math.round(C.HRZ[i][2] * mx / 100)}</small></span><div style="width:${t / m2 * 100}%;background:${['#7d7d7d', '#3b82b8', '#4fa362', '#f0802b', '#e23b2e'][i]}"></div><b class="num" style="font-size:22px">${hms(t)}</b>`).join('') + (cfg.fcMax ? '' : '<small style="grid-column:1/-1">Con tu pulso más alto de este entreno. Pon tu pulso máximo en tu perfil para que las zonas sean exactas.</small>'); }
  const b = r.test && r.samples.length >= 480 && C.best(r.samples, 60), T5 = !r.demo && r.ftpT, f = T5 ? T5.ftp : b ? Math.round(b * .75) : 0; $('tip').hidden = !f; if (f) { $('tip').innerHTML = `<span>${T5 ? `En el test de 5 minutos has hecho ${nf(T5.avg)} W de media. Tu FTP es el 85 %: <b>${f} W</b>${T5.was ? ` (tenías ${nf(T5.was)} W)` : ''}.` : `Tu mejor minuto ha sido de ${nf(b)} W. Eso equivale a un FTP de unos <b>${f} W</b>.`}</span><button>Usar ${f} W</button>`; const q = $('tip').querySelector('button'); q.disabled = cfg.ftp === f; q.onclick = () => { useFtp(f); q.disabled = true; }; }
}
function upState() {
  const r = cur; if (!r) return; const m = $('upMsg'); m.className = ''; $('bUp').hidden = !!r.strava || r.demo || !strava; $('bUp').disabled = false;
  if (r.strava) { m.innerHTML = `Subida a Strava. <a href="https://www.strava.com/activities/${encodeURIComponent(r.strava)}" target="_blank" rel="noopener">Ver la actividad</a>` + (r.kind !== 'power' && r.samples.some(x => x.lat != null) ? `<br>Strava no deja que otras aplicaciones añadan fotos, así que Cota te prepara 3 capturas del recorrido para añadirlas desde la app de Strava. <button class="quiet" data-a="shots">Ver las capturas</button>` : ''); m.querySelector('[data-a=shots]')?.addEventListener('click', () => imgDialog('shots')); }
  else if (r.demo) m.textContent = 'Es una simulación con datos inventados, por eso no se puede subir.';
  else if (!strava) m.innerHTML = 'Descarga el archivo y súbelo en <a href="https://www.strava.com/upload/select" target="_blank" rel="noopener">strava.com/upload/select</a>. Incluye la potencia, la cadencia, la velocidad, el pulso y, en las rutas, el mapa.';
  else m.textContent = strava.connected ? '' : 'Al pulsar Subir te pediremos que conectes tu cuenta.';
}
const fit = r => C.encodeFit(r.samples, r.pauses, -new Date(r.start).getTimezoneOffset());
const keepName = async () => { cur.title = $('actName').value.trim() || cur.name; await put('rides', cur); };
$('actName').onchange = keepName; $('bHome').onclick = home;
const fitName = () => `${cur.demo ? 'simulacion-' : ''}${new Date(cur.start).toLocaleDateString('sv')}-${cur.name.normalize('NFD').replace(/[^\w ]/g, '').trim().replace(/ +/g, '-').slice(0, 60) || 'ruta'}.fit`;
$('bFit').onclick = async () => { const name = fitName();
  if (PREVIEW) { const dl = await window.claude?.use?.('downloads'); if (!dl) return toast('Aquí no se puede descargar el archivo.'); try { await dl.save({ filename: name, data: new Blob([fit(cur)], { type: 'application/octet-stream' }) }); } catch { toast('No se ha descargado el archivo.'); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([fit(cur)], { type: 'application/octet-stream' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
$('bUp').onclick = async () => {
  const r = cur, m = $('upMsg'); await keepName(); if (!strava.connected) return connectStrava();
  $('bUp').disabled = true; m.className = ''; m.textContent = 'Subiendo. Strava suele tardar unos segundos en procesarla.';
  try { const q = await fetch('/api/strava/upload', { method: 'POST', body: C.encodeTcx(r.samples), headers: { 'x-ride-indoor': r.kind === 'power' ? '1' : '0', 'x-ride-id': r.id, 'x-ride-name': encodeURIComponent(r.title) } }), j = await q.json(); if (!q.ok) { if (q.status === 401) { strava.connected = false; stravaUi(); } throw new Error(j.error); } r.strava = j.activityId; await put('rides', r); if (cur === r) { upState(); if (r.kind !== 'power' && r.samples.some(x => x.lat != null)) imgDialog('shots'); } }
  catch (e) { if (cur !== r) return toast(e.message); m.className = 'err'; m.textContent = e instanceof TypeError ? noSrv() : e.message; $('bUp').disabled = false; }
};
function stravaUi() { const on = !!strava?.connected; $('sStrava').textContent = on ? 'Strava' : PREVIEW ? 'Strava' : 'Conectar Strava'; $('bStrava').className = 'pill' + (on ? ' on' : ''); $('bStrava').title = PREVIEW ? 'Disponible en la versión para el ordenador' : on ? `Conectado como ${strava.athlete || 'tu cuenta'}. Pulsa para desconectar.` : 'Conectar Strava'; }
async function loadStrava() { strava = null; if (/^http/.test(location.protocol)) try { const r = await fetch('/api/me'); if (r.ok) strava = (await r.json()).strava; } catch {} stravaUi(); if (!$('sum').hidden) upState(); }
for (const e of document.querySelectorAll('.host')) if (!PREVIEW) e.textContent = location.hostname; for (const e of document.querySelectorAll('.origin')) if (!PREVIEW) e.textContent = location.origin + '/*';
function connectStrava() { if (strava.configured) location.href = '/strava/login'; else { $('cId').value = strava.clientId; $('eStrava').hidden = true; $('dStrava').showModal(); } }
$('bStrava').onclick = async () => { if (PREVIEW) return toast('Strava está disponible en la versión para el ordenador.'); if (!strava.connected) return connectStrava(); if (await ask('¿Desconectar la cuenta de Strava?')) { await fetch('/api/strava/disconnect', { method: 'POST' }); loadStrava(); } };
$('fStrava').onsubmit = async e => { e.preventDefault(); const r = await fetch('/api/strava/config', { method: 'POST', body: JSON.stringify({ clientId: $('cId').value, clientSecret: $('cSecret').value }) }).catch(() => null), j = r ? await r.json() : { error: noSrv() }; if (r?.ok) location.href = '/strava/login'; else { $('eStrava').textContent = j.error; $('eStrava').hidden = false; } };

/* ---------- Ajustes ---------- */
$('bSettings').onclick = () => { $('cFtp').value = cfg.ftp || ''; $('cGkey').value = cfg.gkey; $('gBox').hidden = $('autoL').hidden = PREVIEW; $('cAuto').checked = cfg.auto; $('acc').open = false; $('cRider').value = cfg.rider; $('cBike').value = cfg.bike; $('cSmooth').value = cfg.smooth; $('cMax').value = cfg.maxGrade; $('cCoast').checked = cfg.coast; $('cTvSnd').checked = cfg.tvSound; $('cSpTv').checked = cfg.spTv !== false; $('cTvWait').checked = cfg.tvWait; $('cTvNews').checked = cfg.tvNews; $('cWin').value = cfg.prof.win; $('cCol').value = cfg.prof.col; $('cEx').value = cfg.prof.ex; $('cKm').checked = cfg.prof.km !== false; $('cRiv').checked = cfg.prof.rivals !== false; pnlDlg(); $('cLay').value = cfg.tvLay || 'clasico'; $('cPwU').value = cfg.pwUnit === 'pct' ? 'pct' : 'w'; $('cPwM').value = ['spotify', 'ia'].includes(cfg.pwMusic) ? cfg.pwMusic : ''; $('cCdn').checked = cfg.cdown !== false; $('cCls').checked = !!cfg.pwClase; $('c3d').checked = !!cfg.live3d; $('cCel').checked = cfg.celeb !== false; gearDlg.k = ''; gearDlg(); $('dSet').returnValue = ''; $('dSet').showModal(); };
$('dSet').onclose = async () => { if ($('dSet').returnValue !== 'ok') return; const gk = $('cGkey').value.trim(), dv = gearRead(); if (!dv) toast('No he guardado el desarrollo: platos de 20 a 80 dientes y piñones de 8 a 60, separados por comas.'); else if (!sameT(dv.rings, cfg.drive.rings) || !sameT(dv.cogs, cfg.drive.cogs)) cfg.drive = { ...dv, f: {}, r: {} }; if (gk !== cfg.gkey && self.google) toast('Recarga la página para usar la clave nueva.'); Object.assign(cfg, { ftp: Math.round(C.clamp(+$('cFtp').value || 0, 0, 600)), gkey: gk, auto: $('cAuto').checked, coast: $('cCoast').checked, tvSound: $('cTvSnd').checked, spTv: $('cSpTv').checked, tvWait: $('cTvWait').checked, tvNews: $('cTvNews').checked, rider: C.clamp(+$('cRider').value || 75, 30, 200), bike: C.clamp(+$('cBike').value || 8, 4, 30), smooth: $('cSmooth').value, maxGrade: +$('cMax').value, prof: { win: +$('cWin').value, col: $('cCol').value, ex: +$('cEx').value, km: $('cKm').checked, rivals: $('cRiv').checked }, panel: pnlRead(), tvLay: $('cLay').value, pwUnit: $('cPwU').value, pwMusic: $('cPwM').value, cdown: $('cCdn').checked, pwClase: $('cCls').checked, live3d: $('c3d').checked, celeb: $('cCel').checked }); saveCfg(); if (ride?.flat) clsApply(); $('lft')._k = ''; cache.clear(); if (bike.ok && ctl.mode === 'stages' && !ctl.busy) { ctl.busy = true; try { await request(C.stages.weight(cfg.rider, cfg.bike), 3); } catch {} ctl.busy = false; } home(); };
function pnlDlg() { const f = panelF(), opt = v => `<option value="">Nada</option>` + Object.entries(PF).map(([k, [l]]) => `<option value="${k}"${k === v ? ' selected' : ''}>${l}</option>`).join('');
  $('pnlS').innerHTML = Array.from({ length: 6 }, (_, i) => `<label>${i ? i + 1 + '.º dato' : 'Dato grande'}<select data-i="${i}">${opt(f[i] || '')}</select></label>`).join(''); $('pnlZ').value = cfg.panel?.size || 'm'; }
function pnlRead() { const f = [...$('pnlS').querySelectorAll('select')].map(s => s.value).filter((v, i, a) => v && a.indexOf(v) === i); return { f: f.length ? f : PF_DEF.slice(), size: $('pnlZ').value }; }
$('b3d').onclick = () => { cfg.live3d = !cfg.live3d; saveCfg('live3d'); if (ride && !ride.flat) satOpen(ride.route); };
$('bLog').onclick = async () => { try { await navigator.clipboard.writeText(btLog.join('\n') || 'Sin actividad Bluetooth.'); toast('Registro copiado.'); } catch { toast('No se ha podido copiar.'); } };
/* Al cambiar el tamaño se redibuja. En el iPhone, al desplazarte, Safari esconde y enseña su barra y cambia el alto: eso no redibuja el resumen ni el inicio, que si no volverían arriba */
let rz, rzW = innerWidth; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (ride) return draw(true); if (innerWidth === rzW) return; rzW = innerWidth; const y = scrollY; if (!$('sum').hidden) summary(cur, true).then(() => scrollTo(0, y)); else if (user) home(); }, 200); });
document.fonts?.ready.then(() => { if (ride) draw(true); else if (user && !$('home').hidden) home(); });

const back = new URLSearchParams(location.search).get('strava');
if (back) { history.replaceState(null, '', location.pathname); toast({ ok: 'Strava conectado.', cancelado: 'No se ha autorizado el acceso a Strava.', permiso: 'Falta el permiso para subir actividades. Conecta de nuevo y déjalo marcado.', caducado: 'La autorización ha caducado. Conecta de nuevo.' }[back] || 'No se ha podido conectar con Strava. Revisa el Client ID y el Client Secret.'); }

/* ---------- Cuenta ---------- */
const STEPS = { // pantallas de acceso: título, botón y campos que se ven
  in: ['Inicia sesión', 'Entrar', ['Mail', 'Pass']], up: ['Crea tu cuenta', 'Crear cuenta', ['Mail', 'Pass', 'Inv']], code: ['Confirma tu correo', 'Confirmar', ['Code']],
  forgot: ['Cambia tu contraseña', 'Enviar código', ['Mail']], reset: ['Elige otra contraseña', 'Cambiar contraseña', ['Code', 'Pass']] };
let step = 'in', ticket = '', again = null;
function goto(to, note) {
  step = to; const [t, b, f] = STEPS[to]; $('lTitle').textContent = t; $('lGo').textContent = b; $('lErr').hidden = true; $('lMsg').hidden = !note; $('lMsg').textContent = note || '';
  for (const k of ['Mail', 'Pass', 'Inv', 'Code']) { const on = f.includes(k) && (k !== 'Inv' || SRV.invite); $('l' + k).closest('label').hidden = !on; $('l' + k).disabled = !on; }
  const fresh = to === 'up' || to === 'reset'; $('lHint').hidden = !fresh; $('lPass').autocomplete = fresh ? 'new-password' : 'current-password'; $('lPassT').textContent = to === 'reset' ? 'Contraseña nueva' : 'Contraseña';
  $('lSwap').textContent = to === 'in' ? 'Crear una cuenta' : 'Volver a iniciar sesión'; $('lForgot').hidden = to !== 'in'; $('lAgain').hidden = !(to === 'code' || to === 'reset'); $('lCode').value = '';
  if (to === 'reset') $('lPass').value = ''; if (!$('login').hidden) $('l' + f[0]).focus();
}
function showLogin(note) { heroNew(); for (const k of ['home', 'ride', 'sum']) $(k).hidden = true; $('login').hidden = false; if (note) { $('fLogin').hidden = true; $('lNote').textContent = note; } else { $('lNote').hidden = SRV.web; goto('in'); } heroP = shape(C.buildRoute(example().pts, cfg), 520); heroT = 0; }
$('lSwap').onclick = () => goto(step === 'in' ? 'up' : 'in'); $('lForgot').onclick = () => goto('forgot');
const post = async (u, b) => { const r = await fetch(u, { method: 'POST', body: JSON.stringify(b) }), j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
const sent = () => `Hemos enviado un código de 6 cifras a ${$('lMail').value.trim()}. Puede tardar un par de minutos. Si no lo ves, mira en el correo no deseado.`;
$('lAgain').onclick = async () => { $('lErr').hidden = true; try { ticket = (await again()).ticket; $('lCode').value = ''; toast('Código nuevo enviado. El anterior ya no sirve.'); } catch (x) { $('lErr').textContent = x instanceof TypeError ? noSrv() : x.message; $('lErr').hidden = false; } };
$('fLogin').onsubmit = async e => {
  e.preventDefault(); $('lGo').disabled = true; $('lErr').hidden = true; const email = $('lMail').value, password = $('lPass').value;
  try {
    if (step === 'up') { const b = { email, password, invite: $('lInv').value }; again = () => post('/api/register', b); const j = await again(); if (j.ticket) { ticket = j.ticket; goto('code', sent()); } else { $('lPass').value = ''; await enter(j); } }
    else if (step === 'forgot') { again = () => post('/api/forgot', { email }); ticket = (await again()).ticket; goto('reset', `Si hay una cuenta con ${email.trim()}, recibirás un código de 6 cifras. Mira también en el correo no deseado.`); }
    else { const j = step === 'in' ? await post('/api/login', { email, password }) : await post('/api/verify', { ticket, code: $('lCode').value, password: step === 'reset' ? password : undefined }); $('lPass').value = ''; again = null; await enter(j); }
  } catch (x) { $('lErr').textContent = x instanceof TypeError ? noSrv() : x.message; $('lErr').hidden = false; }
  $('lGo').disabled = false;
};
$('bOut').onclick = async () => { bike.stop(); hrm.stop(); if (OFF) return toast('Para cerrar la sesión hace falta conexión.'); try { localStorage.removeItem('cota-me'); } catch {} await fetch('/api/logout', { method: 'POST' }).catch(() => {}); location.reload(); };
async function enter(u) {
  noBt();
  user = u; try { Object.assign(cfg, JSON.parse(localStorage.getItem('cota-' + u.id) || (u.first && localStorage.getItem('cota')) || '{}')); } catch {}
  Object.assign(cfg, u.settings); progMigrate(); cfg.drive = driveFix(cfg.drive); cfg.prof = { win: 2000, col: 'pend', km: true, rivals: true, ex: 1, ...(cfg.prof || {}) }; if (!PREVIEW) try { localStorage.setItem('cota-me', JSON.stringify({ ...u, settings: undefined })); localStorage.setItem('cota-srv', JSON.stringify(SRV)); } catch {} strava = u.strava; dbP = openDb('cota-' + u.id); $('who').textContent = PREVIEW ? 'Versión de prueba' : u.email; $('ini').textContent = (u.email[0] || 'C').toUpperCase(); avatar(); $('bOut').hidden = PREVIEW; $('bPerfil').hidden = PREVIEW;
  if (u.first && !PREVIEW) await adopt().catch(e => log('migración: ' + e.message));
  stravaUi(); const news = OFF ? false : await sync().catch(e => log('copia: ' + e.message)); if (!OFF) flush(); await firstRun(); await home(); newsCheck(); bike.auto(); hrm.auto(); if (!PREVIEW) tvAsk('').catch(() => {}); if (news) log('datos recuperados del disco');
}
async function adopt() { // pasa a la primera cuenta las rutas y entrenos guardados antes de que hubiera cuentas
  if (localStorage.getItem('cota-mig') || !(await indexedDB.databases?.() || []).some(d => d.name === 'cota')) return;
  const old = await openDb('cota'); for (const st of ['routes', 'rides']) { const rowsOld = await new Promise((ok, ko) => { const q = old.transaction(st).objectStore(st).getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); }); for (const x of rowsOld) await put(st, x); if (st === 'routes' && rowsOld.length) localStorage.setItem('cota-ej-' + user.id, '1'); }
  old.close(); localStorage.setItem('cota-mig', '1');
}
requestAnimationFrame(spin);
self.COTA_APP = { simCad: v => { reading.cad = v; }, tvState: () => tvState1(), spOn: () => spOn(), pwMus: () => pwMus(), musState: () => musState(), pvSegs: () => pvSegs(), planCard, editPlan, drawPower: (...a) => drawPower(...a), celebrate, segsOf, inbox, trashOpen, calendar, panelF, C, $, cfg, live, PREVIEW, IGN, ask, toast, home, put, del, uid, facts, profile, ctx2, clearFilters, net: () => net, ride: () => ride, rec: () => rec, grp: () => grp, others, all, summary, afterRide, rkey, offi, routeByKey, saveCfg, flush, pendL, CAT, build, openRide, openPower, routeCard }; // lo que usa mapa.js, y las pruebas // lo que usa mapa.js
(async () => {
  await Promise.race([Promise.all(['600 17px "Barlow Condensed"', '700 22px "Barlow Condensed"', '500 15px Barlow'].map(f => document.fonts.load(f))), wait(1500)]).catch(() => {});
  if (PREVIEW) return enter({ id: 'prueba', first: false, email: '', settings: { }, strava: null }).then(() => { if (!cfg.ftp) { cfg.ftp = 200; home(); } });
  if ('serviceWorker' in navigator && /^http/.test(location.protocol) && isSecureContext) navigator.serviceWorker.register('/sw.js').catch(e => log('sin conexión: ' + e.message));
  let r; try { if (!/^http/.test(location.protocol)) throw 0; SRV = await (await fetch('/api/version')).json(); r = await fetch('/api/me'); } catch { let me = null; try { me = JSON.parse(localStorage.getItem('cota-me')); SRV = JSON.parse(localStorage.getItem('cota-srv')) || SRV; } catch {} if (me?.id) { OFF = true; offUi(true); return enter({ ...me, settings: {} }); } return showLogin(/^(localhost|127\.|$)/.test(location.hostname) ? 'Cota no está en marcha. Ábrela con «iniciar.bat» en Windows o «iniciar.command» en Mac.' : 'No hay conexión con Cota. Comprueba que está en marcha y recarga la página.'); }
  r.ok ? await enter(await r.json()) : (r.status === 401 ? (localStorage.removeItem('cota-me'), showLogin()) : showLogin());
})().catch(() => toast('El navegador no deja guardar datos. Sal del modo incógnito y recarga.'));

/* ---------- Atrás: deslizar desde el borde izquierdo (iPhone), el botón atrás de Android o el del navegador ----------
   Mientras hay algo encima del inicio (una ventana, una actividad o un entreno) se guarda un paso en el historial: «atrás» cierra la
   ventana o vuelve al inicio en vez de salir de Cota. En un entreno no se sale: hay que pulsar «Terminar». */
const NAV = { going: 0 }; // going: hora en que Cota pidió volver ella sola (al cerrar con sus botones); hasta que llegue, no se toca nada
const navDeep = () => !!document.querySelector('dialog[open]') || !$('sum').hidden || !!ride;
const navArmed = () => !!history.state?.cota;
function navSync() {
  if (NAV.going && Date.now() - NAV.going < 1500) return; NAV.going = 0;
  if (navDeep() && !navArmed()) history.pushState({ cota: 1 }, '');
  else if (!navDeep() && navArmed()) { NAV.going = Date.now(); history.back(); }
}
function goBack() {
  const d = [...document.querySelectorAll('dialog[open]')].pop();
  if (d) { if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close(); return; }
  if (ride) return toast('Para salir del entreno, pulsa «Terminar».');
  if (!$('sum').hidden) return home();
}
addEventListener('popstate', () => {
  if (NAV.going) { NAV.going = 0; return navSync(); } // era nuestra vuelta
  if (!navArmed() && navDeep()) goBack(); // la persona ha ido atrás
  setTimeout(navSync, 0);
});
new MutationObserver(() => queueMicrotask(navSync)).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open', 'hidden'] });
/* En la app de iPhone y en Cota instalada en la pantalla de inicio no hay gesto del navegador: lo hace Cota */
if ((navigator.standalone || matchMedia('(display-mode: standalone)').matches || /CotaiOS/.test(navigator.userAgent)) && 'ontouchstart' in window) {
  const ind = document.createElement('div'); ind.id = 'swipeB'; ind.setAttribute('aria-hidden', 'true'); ind.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'; document.body.append(ind);
  let sw = null; const hide = () => { ind.style.transform = ''; ind.style.opacity = ''; ind.classList.remove('go'); };
  addEventListener('touchstart', e => { const t = e.touches[0]; sw = e.touches.length === 1 && t.clientX < 24 && navArmed() ? { x: t.clientX, y: t.clientY, dx: 0 } : null; }, { passive: true });
  addEventListener('touchmove', e => { if (!sw) return; const t = e.touches[0], dy = Math.abs(t.clientY - sw.y); sw.dx = t.clientX - sw.x; if (dy > 50 && dy > sw.dx) { sw = null; return hide(); } const k = Math.min(1, Math.max(0, sw.dx) / 90); ind.style.transform = `translate(${-56 + k * 76}px,-50%)`; ind.style.opacity = k; ind.classList.toggle('go', k >= 1); }, { passive: true });
  const end = () => { if (sw && sw.dx >= 90) history.back(); sw = null; hide(); };
  addEventListener('touchend', end, { passive: true }); addEventListener('touchcancel', () => { sw = null; hide(); }, { passive: true });
}
}
