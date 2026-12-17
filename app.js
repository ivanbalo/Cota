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

const ask = t => new Promise(ok => { const d = $('dAsk'); $('askT').textContent = t; d.returnValue = ''; d.onclose = () => ok(d.returnValue === 'ok'); d.showModal(); });

/* ---------- Ajustes y almacenamiento ---------- */
const cfg = { rider: 75, bike: 8, smooth: 'media', maxGrade: 20, difficulty: 100, ftp: 0, gkey: '', auto: false, music: false, vol: 70, genre: 'sorpresa', tvSound: false, tvWait: true, tvNews: true, coast: false, drive: null };
let user = null;
let saveT, saveK = new Set(); const saveCfg = only => { // los ajustes van con la cuenta. Con «only» se envía solo ese, para no pisar lo cambiado en otro aparato
  for (const k of only ? [only] : Object.keys(cfg)) saveK.add(k);
  try { localStorage.setItem('cota-' + user.id, JSON.stringify(cfg)); } catch {}
  if (!PREVIEW) { clearTimeout(saveT); saveT = setTimeout(() => { const o = Object.fromEntries([...saveK].map(k => [k, cfg[k]])); saveK.clear(); fetch('/api/settings', { method: 'POST', body: JSON.stringify(o) }).catch(() => {}); }, 400); }
};
const openDb = name => new Promise((ok, ko) => { const r = indexedDB.open(name, 2); r.onupgradeneeded = () => { for (const n of ['routes', 'rides', 'plans']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
let dbP = null;
const db = async (store, fn, mode = 'readonly') => { const d = await dbP; return new Promise((ok, ko) => { const t = d.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => ok(q && q.result); t.onerror = () => ko(t.error); t.onabort = () => ko(t.error); }); };
const all = s => db(s, o => o.getAll());
/* Todo se guarda en el navegador y, además, se copia al disco a través del servidor. */
const seenKey = () => 'cota-t-' + user.id, seen = () => { try { return JSON.parse(localStorage.getItem(seenKey())) || {}; } catch { return {}; } }, saw = o => { try { localStorage.setItem(seenKey(), JSON.stringify({ ...seen(), ...o })); } catch {} }; // versión de cada dato que ya está aquí
const disk = (method, st, id, v) => PREVIEW ? null : fetch(`/api/data/${st}/${id}`, { method, body: v && JSON.stringify(v) }).then(async r => { const j = await r.json(); if (!r.ok) { if (r.status === 507) toast(j.error); return log('copia en disco: ' + j.error); } if (j.t) saw({ [st + '/' + id]: j.t }); }).catch(() => log('copia en disco: sin servidor'));
const put = async (s, v) => { await db(s, o => o.put(v), 'readwrite'); if (s !== 'rides' || v.state === 'done') disk('POST', s, v.id, v); };
const del = async (s, k) => { await db(s, o => o.delete(k), 'readwrite'); disk('DELETE', s, k); };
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
function profile(x, w, y0, h, rt, a, b, minSpan = 40, doneTo = 0) {
  const N = Math.max(2, Math.min(Math.round(w / 2), 900)); let lo = 1e9, hi = -1e9; const E = [];
  for (let i = 0; i <= N; i++) { const e = rt.at(a + (b - a) * i / N).ele; E.push(e); lo = Math.min(lo, e); hi = Math.max(hi, e); }
  const span = Math.max(minSpan, hi - lo), mid = (lo + hi) / 2, Y = e => y0 + h - (e - (mid - span / 2)) / span * h * .78 - h * .14;
  for (let i = 0; i < N; i++) { const d = a + (b - a) * (i + .5) / N; x.fillStyle = d < 0 || d > rt.total ? '#2a2a2a' : slope(rt.gradeAt(d)); x.globalAlpha = d < doneTo ? .35 : .9; x.beginPath(); x.moveTo(w * i / N, y0 + h); x.lineTo(w * i / N, Y(E[i])); x.lineTo(w * (i + 1) / N + .6, Y(E[i + 1])); x.lineTo(w * (i + 1) / N + .6, y0 + h); x.fill(); }
  x.globalAlpha = 1; x.strokeStyle = '#fff'; x.lineWidth = 2.5; x.lineJoin = 'round'; x.beginPath(); E.forEach((e, i) => x[i ? 'lineTo' : 'moveTo'](w * i / N, Y(e))); x.stroke();
  return Y;
}
function drawMap(cv, rt, d) {
  const [x, w, h] = ctx2(cv), la = rt.lat, lo = rt.lon, k = Math.cos(la[0] * Math.PI / 180);
  let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (let i = 0; i <= rt.n; i++) { a = Math.min(a, lo[i]); b = Math.max(b, lo[i]); c = Math.min(c, la[i]); e = Math.max(e, la[i]); }
  const s = Math.min((w - 20) / ((b - a) * k || 1e-9), (h - 20) / ((e - c) || 1e-9)), X = v => w / 2 + (v - (a + b) / 2) * k * s, Y = v => h / 2 - (v - (c + e) / 2) * s;
  const st = Math.max(1, Math.floor(rt.n / 600)), line = (to, col, lw) => { x.strokeStyle = col; x.lineWidth = lw; x.beginPath(); for (let i = 0; i <= to; i += st) x[i ? 'lineTo' : 'moveTo'](X(lo[i]), Y(la[i])); if (to === rt.n) x.lineTo(X(lo[rt.n]), Y(la[rt.n])); x.stroke(); };
  x.lineJoin = x.lineCap = 'round'; line(rt.n, '#fff', 2.5); line(d / rt.step, '#ffd60a', 4);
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
function spin(t) { // la portada gira despacio, solo mientras se ve
  requestAnimationFrame(spin); const on = !$('home').hidden && scrollY < innerHeight * .8, lg = !$('login').hidden; if (!heroP || !(on || lg) || document.hidden || document.querySelector('dialog[open]') || (still.matches && heroT) || t - heroT < 32) return; heroT = t;
  const yaw = still.matches ? .3 : .45 * Math.sin(t / 9000) + .15, phone = innerWidth < 760 || innerHeight > innerWidth; if (lg) ribbon($('loginArt'), heroP, { yaw, size: .44, cy: .6 }); else ribbon($('heroCv'), heroP, phone ? { yaw, cy: .42, size: .47 } : { yaw, cx: .66, cy: .64, size: .34 });
}
/* ---------- Inicio ---------- */
const cache = new Map();
const build = r => { const k = r.id + cfg.smooth + cfg.maxGrade; if (!cache.has(k)) cache.set(k, C.buildRoute(r.pts, cfg)); return cache.get(k); };
let homeN = 0;
const ico = n => `<svg class="i" aria-hidden="true"><use href="#${n}"/></svg>`;
const hm = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + ' min' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
/* Rutas incluidas: no ocupan la cuenta ni se copian al disco */
const CAT = self.COTA_RUTAS ? COTA_RUTAS.rutas.map(q => ({ id: q.id, name: q.name, credit: COTA_RUTAS.credit, cat: true, calle: !!q.calle, created: 0, pts: q.v ? q.p.concat(q.p.slice(0, -1).reverse()) : q.p })) : [];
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
  drawPlans(plans); progress(done.filter(r => !r.demo));
  $('logBox').hidden = !done.length; $('log').textContent = '';
  for (const r of done) { const s = C.summarize(r.samples), li = document.createElement('li'); li.innerHTML = `<span><b>${esc(r.title || r.name)}</b><br><small>${new Date(r.start).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}${r.demo ? ', simulado' : ''}${r.strava ? ', en Strava' : ''}</small></span><span class="num">${nf(s.dist / 1000, 1)} km &nbsp;${hms(s.time)} &nbsp;${nf(s.avgP)} W</span><span class="row"><button>Ver</button><button class="quiet" aria-label="Borrar el entreno">${ico('i-x')}</button></span>`; const b = li.querySelectorAll('button'); b[0].onclick = () => summary(r); b[1].onclick = async () => { if (await ask('¿Borrar este entreno? No se puede deshacer.')) { await del('rides', r.id); home(); } }; $('log').append(li); }
}
function hero(routes, done, open) {
  const t = $('heroTx');
  if (open) {
    const at = open.kind ? 'en el minuto ' + Math.floor(open.samples.length / 60) : 'en el km ' + nf(last(open.samples).d / 1000, 1), r = routes.find(q => q.id === open.routeId); heroP = shape(r ? build(r) : C.buildRoute(example().pts, cfg), 520); heroT = 0;
    t.innerHTML = `<h1>${esc(open.name)}</h1><p>Lo dejaste a medias ${at}.</p><div class="row" id="recover"><button class="main">${ico('i-play')}Continuar</button><button class="go">Dar por terminada</button></div>`; const b = t.querySelectorAll('button');
    b[0].onclick = () => { if (open.kind) return openPower(open.plan, open.demo, open); r ? openRide(r, open.demo, open) : toast('La ruta original ya no está. Puedes dar el entreno por terminado.'); };
    b[1].onclick = async () => { open.state = 'done'; await put('rides', open); summary(open); }; return;
  }
  const lastR = done.find(d => d.routeId && routes.some(r => r.id === d.routeId)), r = lastR && done[0] === lastR ? routes.find(q => q.id === lastR.routeId) : routes[0];
  if (!r) { heroP = shape(C.buildRoute(example().pts, cfg), 520); heroT = 0; t.innerHTML = `<h1>Sube tu primera ruta</h1><p>Elige un GPX y recórrelo desde casa, con su desnivel real.</p><div class="row"><button class="main">${ico('i-up')}Subir GPX</button></div>`; t.querySelector('button').onclick = () => $('file').click(); return; }
  const rt = build(r); heroP = shape(rt, 520); heroT = 0;
  t.innerHTML = `<h1>${esc(r.name)}</h1><div class="facts">${facts(rt)}</div><div class="row">${PREVIEW ? '' : `<button class="main">${ico('i-play')}Hacer la ruta</button>`}<button class="${PREVIEW ? 'main' : 'go'}">${PREVIEW ? ico('i-play') : ''}Simular</button><button class="go">Ver ficha</button></div>`;
  const b = [...t.querySelectorAll('button')]; if (!PREVIEW) b.shift().onclick = () => openRide(r); b[0].onclick = () => openRide(r, true); b[1].onclick = () => routeCard(r);
}
function sheet(html) { const d = $('dCard'); d.innerHTML = `<button class="x" aria-label="Cerrar">${ico('i-x')}</button>` + html; d.querySelector('.x').onclick = () => d.close(); d.onclick = e => { if (e.target === d) d.close(); }; d.showModal(); d.scrollTop = 0; return d; }
function routeCard(r) {
  const rt = build(r), k = rt._cl ||= C.climbs(rt), d = sheet(`<canvas></canvas><div><h2>${esc(r.name)}</h2>${zonaTx(zona(r)) ? `<p class="soft">${esc(zonaTx(zona(r)))}</p>` : ''}<div class="facts">${facts(rt)}</div>
    <div class="row">${PREVIEW ? '' : `<button class="main" data-a="go">${ico('i-play')}Hacer la ruta</button>`}<button class="${PREVIEW ? 'main' : ''}" data-a="sim">Simular</button><label class="row" style="margin-left:auto">Desde el km <input type="number" min="0" max="${Math.floor(rt.total / 1000)}" step="0.5" value="0" style="width:6em;margin:0"></label></div>
    ${k.length ? `<div class="cl"><small>Subida</small><small>Empieza</small><small>Longitud</small><small>Desnivel</small><small class="h5">Media</small>${k.map((c, i) => `<b>${c.cat || i + 1}</b><b>km ${nf(c.from / 1000, 1)}</b><b>${nf(c.len / 1000, 1)} km</b><b>${nf(c.gain)} m</b><b class="h5">${nf(c.avg, 1)} %</b>`).join('')}</div>` : '<p class="soft">Sin subidas destacadas.</p>'}
    <p class="soft">${rt.noEle ? 'El GPX no trae altitud, así que la ruta será llana.' : `Rampa máxima del ${nf(rt.grade.reduce((m, g) => Math.max(m, g), 0), 1)} %. Sin suavizar, el GPX marcaba ${nf(rt.rawUp)} m de subida.`} ${r.credit ? esc(r.credit) : ''}</p>
    ${r.cat ? '' : `<div class="row">${r.mk ? '<button data-a="mk">Editar trazado</button>' : ''}<button class="quiet" data-a="del">Borrar ruta</button></div>`}</div>`);
  { const [x, w, h] = ctx2(d.querySelector('canvas')), Y = profile(x, w, 0, h, rt, 0, rt.total, 80); x.font = '700 22px "Barlow Condensed",sans-serif'; x.textAlign = 'center'; x.fillStyle = '#fff'; for (const c of k) if (c.cat) x.fillText(c.cat, C.clamp(c.to / rt.total * w, 20, w - 84), Math.max(22, Y(rt.at(c.to).ele) - 12)); }
  const km = () => (parseFloat(d.querySelector('input').value) || 0) * 1000, on = (a, fn) => { const b = d.querySelector(`[data-a=${a}]`); if (b) b.onclick = fn; };
  on('go', () => { d.close(); openRide(r, false, null, km()); }); on('sim', () => { d.close(); openRide(r, true, null, km()); });
  on('mk', () => { d.close(); self.mkOpen(r); });
  on('del', async () => { if (await ask(`¿Borrar la ruta «${r.name}»? Los entrenos guardados no se borran.`)) { d.close(); await del('routes', r.id); home(); } });
}
/* ---------- Progreso ---------- */
const DUR = [[5, '5 segundos'], [60, '1 minuto'], [300, '5 minutos'], [1200, '20 minutos']];
const monday = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; };
function progress(done) {
  const w0 = monday(Date.now()), W = Array.from({ length: 8 }, (_, i) => { const d = new Date(w0); d.setDate(d.getDate() - 7 * (7 - i)); return { d, t: 0, km: 0, up: 0, tss: 0 }; });
  for (const r of done) { const s = r._sum ||= C.summarize(r.samples), m = +monday(r.start), w = W.find(q => +q.d === m); if (w) { w.t += s.time; w.km += s.dist / 1000; w.up += s.up; w.tss += C.load(s, r.ftp || cfg.ftp); } }
  const n = W[7]; $('wk').innerHTML = [['Tiempo', n.t ? hm(n.t) : '0 min'], ['Distancia', nf(n.km) + ' km'], ['Subida', nf(n.up) + ' m'], ['Carga', cfg.ftp ? nf(n.tss) : 'Pon tu FTP']].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
  { const [x, w, h] = ctx2($('weeks')), mx = Math.max(3600, ...W.map(q => q.t)), bw = w / 8; x.font = '500 15px Barlow,sans-serif'; x.textAlign = 'center'; W.forEach((q, i) => { const H = q.t / mx * (h - 56), X = i * bw + bw * .14; x.fillStyle = i === 7 ? '#ffd60a' : '#5a5a5a'; x.fillRect(X, h - 28 - Math.max(3, H), bw * .72, Math.max(3, H)); x.fillStyle = '#fff'; if (q.t) x.fillText(q.t < 3600 ? Math.round(q.t / 60) + ' min' : nf(q.t / 3600, 1) + ' h', X + bw * .36, h - 36 - H); x.fillStyle = '#adadad'; if (bw > 46 || i % 2) x.fillText(i === 7 ? 'Ahora' : q.d.getDate() + '/' + (q.d.getMonth() + 1), X + bw * .36, h - 7); }); }
  const B = DUR.map(([sec, name]) => { let m = null; for (const r of done) { const v = (r._best ||= DUR.map(q => C.best(r.samples, q[0])))[DUR.findIndex(q => q[0] === sec)]; if (v && (!m || v > m.v)) m = { v, r }; } return [name, m]; });
  $('recs').innerHTML = B.map(([a, m]) => `<span>${a}</span><b>${m ? nf(m.v) + ' W' : '--'}</b><small>${m ? new Date(m.r.start).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : ''}</small>`).join('');
  let f = 0; for (const r of done) if (Date.now() - r.start < 90 * 864e5 && r._best[3]) f = Math.max(f, Math.round(r._best[3] * .95));
  $('ftpTip').innerHTML = f > cfg.ftp ? `<p style="margin-bottom:12px">Tu mejor marca de 20 minutos apunta a un FTP de ${f} W.</p><button class="main">Usar ${f} W</button>` : ''; const b = $('ftpTip').querySelector('button'); if (b) b.onclick = () => useFtp(f);
}
function useFtp(w) { cfg.ftp = w; saveCfg(); toast(`FTP actualizado a ${w} W.`); if (!$('home').hidden) home(); }
for (const b of document.querySelectorAll('.arrow')) b.onclick = () => { const q = b.closest('.shelf').querySelector('.rail'); q.scrollBy({ left: b.dataset.d * q.clientWidth * .8, behavior: still.matches ? 'auto' : 'smooth' }); };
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
const unzip = () => { clearInterval(timer); timer = setInterval(pump, 200); scrollTo(0, 0); draw(true); };
function openPower(plan, sim = false, prev = null, pct = 60) {
  if (!cfg.ftp) { toast('Primero pon tu FTP.'); return $('bSettings').click(); }
  if (!sim && !bike.ok) return toast('Conecta primero la bicicleta.');
  demo = !!sim; finishing = false; const ftp = prev ? prev.ftp : cfg.ftp;
  ride = new C.PowerRide(plan ? plan.blocks : null, { rider: cfg.rider, bike: cfg.bike, ftp, pct, sim: demo, warp: demo ? +$('warp').value : 1 });
  if (prev) { rec = prev; ride.samples = prev.samples; ride.pauses = prev.pauses || []; ride.d = last(prev.samples).d; ride.el = prev.el ?? prev.samples.length; ride.adj = prev.adj ?? ride.adj; const p = last(ride.pauses); if (!p || p[1] != null) ride.pauses.push([last(prev.samples).t + 1000, null]); }
  else rec = { id: uid(), kind: 'power', name: plan ? plan.name : 'Entreno libre por potencia', plan: plan ? { name: plan.name, blocks: plan.blocks } : null, ftp, demo, state: 'live', start: 0, samples: ride.samples, pauses: ride.pauses };
  $('home').hidden = true; $('ride').hidden = false; if (demo) live.gear = null; gearPlace(); gearPaint(); $('ride').className = 'pw'; $('warpL').hidden = !demo; $('bSkip').hidden = !plan; $('adjL').textContent = plan ? 'Intensidad' : 'Objetivo'; $('pL1').textContent = plan ? 'Queda del bloque' : 'Trabajo'; lastBlock = ride.block()?.i; $('rName').textContent = rec.name; if (!prev && plan?.test) rec.test = true;
  $('bGo').textContent = prev ? 'Continuar' : 'Empezar'; lastSent = null; musUi(); unzip();
}
let lastBlock = 0, audio = null;
/* Música: se genera según el bloque actual y el siguiente. Solo en los entrenos por potencia. */
let dj = null;
/* Cada entreno suena distinto: el estilo (si es sorpresa) y la semilla se eligen al empezar. Con «Sonido en la TV», la música la toca la TV con esa misma semilla. */
let mix = null;
const mixNow = () => { if (!mix || mix.ride !== ride) { const k = MUSIC_GENRES.map(g => g[0]).filter(g => g !== 'sorpresa'); mix = { ride, g: k.includes(cfg.genre) ? cfg.genre : k[Math.floor(Math.random() * k.length)], seed: Math.floor(Math.random() * 1e9) }; } return mix; };
const onTv = () => cfg.tvSound && net.on && net.clients > 0;
function musState() { // lo que necesita la TV para tocar
  if (!cfg.music || !onTv() || !ride?.flat || ride.state === 'ready') return null; const m = mixNow(), b = ride.block(), w = ride.cfg.warp || 1, nx = b && ride.plan[b.i + 1], run = ride.state === 'riding' && !ride.auto;
  return { g: m.g, seed: m.seed, vol: cfg.vol / 100, run, pct: ride.pct(), key: b ? b.i : 0, nx: run && nx ? { p: nx.p * ride.adj / 100, in: Math.max(0, b.left / w - (Date.now() - ride.last) / 1000) } : null };
}
function djOn() { if (dj || !cfg.music || !ride?.flat || ride.state === 'ready' || onTv()) return; try { audio ||= new AudioContext(); audio.resume(); const m = mixNow(); dj = new Techno(audio, { genre: m.g, seed: m.seed }); dj.volume(cfg.vol / 100); } catch (e) { log('música: ' + e.message); toast('No se ha podido iniciar la música.'); } }
function djOff() { if (!dj) return; const d = dj; dj = null; d.volume(0); setTimeout(() => d.vol.disconnect(), 400); }
function djTick() {
  if (dj && onTv()) djOff(); else if (!dj && cfg.music) djOn();
  if (!dj || !ride?.flat) return; const on = ride.state === 'riding' && !ride.auto, b = ride.block(), w = ride.cfg.warp || 1, nx = b && ride.plan[b.i + 1]; if (dj._q !== on) { dj._q = on; dj.muffle(!on); dj.quietAt = Date.now(); }
  if (!on && Date.now() - dj.quietAt > 20000) return; // en pausa suena apagada y a los 20 segundos calla
  dj.advance(audio.currentTime + .45, { pct: ride.pct(), key: b ? b.i : 0, next: on && nx ? { p: nx.p * ride.adj / 100, in: Math.max(0, b.left / w - (Date.now() - ride.last) / 1000) } : null });
}
function musUi() { $('bMus').classList.toggle('lit', cfg.music); $('bMus').setAttribute('aria-pressed', cfg.music); $('musV').value = cfg.vol; $('musG').value = cfg.genre; }
$('musG').innerHTML = MUSIC_GENRES.map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
$('musG').onchange = e => { cfg.genre = e.target.value; saveCfg(); mix = null; djOff(); djOn(); };
function beep() { if (dj) return; if (onTv()) { net.bp = (net.bp || 0) + 1; return; } try { audio ||= new AudioContext(); for (let i = 0; i < 3; i++) { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .18; o.frequency.value = i === 2 ? 990 : 660; g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + .15); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .16); } } catch {} }
function adjust(n) { if (!ride?.flat || ride.state === 'done') return; ride.adjust(n); draw(true); }
function openRide(r, sim = false, prev = null, from = 0) {
  if (!sim && !bike.ok) return toast('Conecta primero la bicicleta.');
  demo = !!sim; finishing = false;
  ride = new C.Ride(build(r), { rider: cfg.rider, bike: cfg.bike, difficulty: cfg.difficulty, coast: cfg.coast, sim: demo, warp: demo ? +$('warp').value : 1 });
  if (prev) { rec = prev; rec.calle = !!r.calle; ride.samples = prev.samples; ride.pauses = prev.pauses || []; ride.d = last(prev.samples).d; const p = last(ride.pauses); if (!p || p[1] != null) ride.pauses.push([last(prev.samples).t + 1000, null]); }
  else rec = { id: uid(), routeId: r.id, name: r.name, calle: !!r.calle, demo, ftp: cfg.ftp, state: 'live', start: 0, samples: ride.samples, pauses: ride.pauses, smooth: cfg.smooth, maxGrade: cfg.maxGrade };
  $('home').hidden = true; $('ride').hidden = false; if (demo) live.gear = null; gearPlace(); gearPaint(); $('ride').className = ''; $('diff').value = cfg.difficulty; $('diffO').textContent = cfg.difficulty + ' %';
  $('warpL').hidden = !demo; $('fromL').hidden = !!prev; $('from').value = 0; $('from').max = Math.floor(ride.route.total / 1000); if (prev && prev.samples[0].o) ride.o = prev.samples[0].o; $('bGo').textContent = prev ? 'Continuar' : 'Empezar'; lastSent = null; $('rName').textContent = r.name; ghost = null; if (!prev && from) { ride.from(from); $('from').value = nf(ride.d / 1000, 1).replace(',', '.'); } pastRides = null; const me = ride; all('rides').then(q => { if (ride === me) pastRides = q.filter(x => x.state === 'done' && x.routeId === r.id && !!x.demo === demo && x.samples.length > 30); if (prev && ride === me) pickGhost(); }); unzip(); satOpen(ride.route);
}
let ghost = null, pastRides = null;
/* Marca a batir: el entreno que antes llegó más lejos saliendo del mismo punto. */
function pickGhost() {
  const c = (pastRides || []).filter(x => Math.abs((x.samples[0].o?.d || 0) - ride.o.d) < 50); if (!c.length) return; const far = Math.max(...c.map(x => last(x.samples).d));
  ghost = c.filter(x => last(x.samples).d > far - 100).sort((a, b) => a.samples.length - b.samples.length)[0].samples;
}
const wake = async () => { try { if ((ride || tvOn) && document.visibilityState === 'visible' && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen'); } catch {} };
document.addEventListener('visibilitychange', wake);
let lastSync = Date.now(); document.addEventListener('visibilitychange', async () => { // al volver a la pestaña, trae lo hecho en otro aparato
  if (document.visibilityState !== 'visible' || !user || PREVIEW || ride || $('home').hidden || document.querySelector('dialog[open]') || Date.now() - lastSync < 60000) return; lastSync = Date.now(); if (await sync().catch(() => false) && !ride && !$('home').hidden) home(); });
function reading(now) {
  if (demo && ride.flat) { const w = ride.auto ? ride.watts() / 2 : ride.watts(), p = Math.max(20, w + 9 * Math.sin(now / 700) + 6 * Math.sin(now / 260)); onPower(p, now); live.c = 88 + 3 * Math.sin(now / 1300); gearSet(C.gearFor(ride.v, live.c, 0, cfg.drive)); return { p, c: live.c, h: Math.round(95 + p / cfg.ftp * 65 + 3 * Math.sin(now / 5000)) }; }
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
  if (!demo && !bike.ok) msg = 'Bici desconectada, reconectando'; else if (!demo && ctl.fails > 2) msg = 'La bici no responde a los cambios de pendiente';
  $('msg').hidden = !msg; set('msg', msg);
}
/* Barras de los bloques, con la potencia real encima. `segs`: {s, p} y `trace`: muestras. */
const zone = p => p < 56 ? '#7d7d7d' : p < 76 ? '#3b82b8' : p < 91 ? '#4fa362' : p < 106 ? '#f5c518' : p < 121 ? '#f0802b' : '#e23b2e';
function blocks(cv, segs, ftp, trace = null, pos = null, minSpan = 0, left = 0) {
  const [x, W, h] = ctx2(cv), w = W - left, total = Math.max(minSpan, segs.reduce((t, b) => t + b.s, 0)) || 1, top = Math.max(125, ...segs.map(b => b.p + 12)), Y = p => h - Math.min(p, top) / top * (h - 8); let a = 0;
  x.font = '600 17px "Barlow Condensed",sans-serif'; x.textAlign = 'center';
  for (const b of segs) { const X = left + a / total * w, bw = b.s / total * w; x.fillStyle = zone(b.p); x.globalAlpha = pos != null && a + b.s <= pos ? .55 : 1; x.fillRect(X, Y(b.p), Math.max(1, bw - (bw > 4 && !b.run ? 1.5 : 0)), h); x.globalAlpha = 1; if (bw > 46 && !b.run) { const up = Y(b.p) - 7 < 16; x.fillStyle = up ? '#000' : '#fff'; x.fillText(Math.round(b.p) + ' %', X + bw / 2, up ? Y(b.p) + 20 : Y(b.p) - 7); } a += b.s; }
  x.setLineDash([6, 5]); x.strokeStyle = '#ffffffb0'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(left, Y(100)); x.lineTo(W, Y(100)); x.stroke(); x.setLineDash([]); x.textAlign = 'right'; x.fillStyle = '#fff'; if (h > 150) x.fillText('FTP', W - 8, Y(100) - 6);
  if (trace && trace.length > 1) { const st = Math.max(1, Math.round(trace.length / w * 2)), line = (c, lw) => { x.strokeStyle = c; x.lineWidth = lw; x.lineJoin = 'round'; x.beginPath(); for (let i = 0; i < trace.length; i += st) { let q = 0, k = 0; for (let j = i; j < Math.min(trace.length, i + st); j++) { q += trace[j].p; k++; } x.lineTo(left + i / total * w, Y(q / k / ftp * 100)); } x.stroke(); }; line('#000', 6); line('#fff', 2.5); }
  if (pos != null) { x.fillStyle = '#ffd60a'; x.fillRect(left + pos / total * w - 2, 0, 4, h); }
}
const doneSegs = (s, ftp, run) => { const o = []; for (const q of s) { const l = last(o); if (l && l.tg === q.tg && l.b === q.b) l.s++; else o.push({ s: 1, tg: q.tg, b: q.b, p: q.tg / ftp * 100, run }); } return o; };
function drawPower(set, kv, r, n) {
  const b = ride.block(), ftp = ride.cfg.ftp, w = ride.watts(), km = ride.d / 1000;
  set('pW', nf(w) + ' W'); set('pPct', nf(ride.pct()) + ' % de ' + nf(ftp) + ' W');
  if (b) { const nx = ride.plan[b.i + 1]; set('pLeft', hms(Math.ceil(b.left))); set('pNext', nx ? `${nf(nx.p * ride.adj / 100)} %, ${hms(nx.s)}` : 'Fin'); set('pTot', hms(Math.ceil(ride.length - ride.el))); }
  else { kv('pLeft', nf(ride.samples.reduce((t, q) => t + q.p, 0) / 1000), 'kJ'); set('pNext', 'Libre'); set('pTot', 'Libre'); }
  set('vT', hms(n)); kv('pD', nf(km, 2), 'km'); $('adjO').textContent = nf(ride.adj) + ' %';
  blocks($('pv'), pvSegs(), ftp, ride.samples, n); say(set, 'Pulsa Empezar');
}
function pvSegs() {
  const b = ride.block(), ftp = ride.cfg.ftp, n = ride.samples.length, past = doneSegs(ride.samples, ftp, true), fut = !b ? [{ s: Math.max(60, 600 - n, n * .12), p: ride.pct() }] : ride.plan.slice(b.i).map((q, i) => ({ s: i ? q.s : b.left, p: q.p * ride.adj / 100 })).filter(q => q.s > 0);
  return past.concat(fut);
}
function draw(force) {
  const rt = ride.route, d = ride.d, q = rt.at(d), r = ride.r || { p: 0, c: 0, h: null }, s = ride.samples, n = s.length;
  const set = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
  const p3 = live.hist.length && ride.state !== 'ready' || !demo ? live.hist.reduce((a, b) => a + b[1], 0) / (live.hist.length || 1) : 0;
  set('vP', nf(p3)); set('vC', nf(r.c || 0)); set('vH', r.h ? String(r.h) : '--'); set('vV', nf(ride.v * 3.6, 1));
  if (n && (force || n !== draw.n)) { draw.n = n; const m = C.summarize(s); set('vPa', (ride.flat ? `Objetivo ${nf(ride.watts())}. ` : '') + `Media ${nf(m.avgP)}`); set('vHa', m.avgH ? `Media ${nf(m.avgH)}` : ''); set('vVa', `Media ${nf(m.avgV * 3.6, 1)}`); } else if (!n) for (const k of ['vPa', 'vHa', 'vVa']) set(k, '');
  const kv = (id, v, u) => { const h = `${v} <i>${u}</i>`; if ($(id)._h !== h) { $(id)._h = h; $(id).innerHTML = h; } };
  if (ride.flat) return drawPower(set, kv, r, n);
  kv('kDone', nf((d - ride.o.d) / 1000, 2), 'km'); kv('kLeft', nf((rt.total - d) / 1000, 2), 'km'); kv('uDone', nf(q.up - ride.o.up), 'm'); kv('uLeft', nf(Math.max(0, Math.round(rt.gain) - Math.round(q.up))), 'm'); set('vT', hms(n));
  set('hG', nf(q.grade, 1).replace(/^-0,0$/, '0,0') + ' %'); set('hE', nf(q.ele) + ' m de altitud');
  say(set, 'Pulsa Empezar, o toca el perfil pequeño para salir desde otro punto');
  climbBox(rt, d, kv);
  const gt = ghost && ride.state !== 'ready' && n ? C.timeAt(ghost, d) : null; $('ghost').hidden = gt == null; if (gt != null) { const k = Math.round(n - gt); set('gD', k === 0 ? 'Igualado' : hms(Math.abs(k)) + (k < 0 ? ' mejor' : ' peor')); $('gD').style.color = k <= 0 ? 'var(--ok)' : 'var(--bad)'; }
  { const [x, w, h] = ctx2($('ahead')), L = 2000, a = d - L * .22, Y = profile(x, w, 0, h, rt, a, a + L, 110); // 2 km a la vista
    x.font = '600 17px "Barlow Condensed",sans-serif'; x.textAlign = 'center'; x.fillStyle = '#000';
    for (let k = Math.ceil(a / 500) * 500; k < a + L; k += 500) { const X = (k - a) / L * w; if (k < 0 || k > rt.total || X < 26 || X > w - 26) continue; x.fillText(nf(Math.abs(k) / 1000, 1) + ' km', X, h - 9); }
    const puck = (m, col, R) => { if (m < a || m > a + L) return; x.fillStyle = col; x.strokeStyle = '#000'; x.lineWidth = 4; x.beginPath(); x.arc((m - a) / L * w, Y(rt.at(m).ele) - 3, R, 0, 7); x.fill(); x.stroke(); };
    if (ghost && n) puck(ghost[Math.min(n, ghost.length) - 1].d, '#b9b9b9', 8); puck(d, '#ffd60a', 12); }
  { const [x, w, h] = ctx2($('full')); profile(x, w, 0, h, rt, 0, rt.total, 60, d); x.fillStyle = '#ffd60a'; x.fillRect(d / rt.total * w - 2, 0, 4, h); }
  if (sat.mode === 'rib') ribbon($('rib'), rt._shape ||= shape(rt, 420), { yaw: .25, cy: .64, size: .44, at: d / rt.total });
  drawMap($('map'), rt, d); satMove(q);
}
$('bGo').onclick = () => { const now = Date.now(); if (ride.state === 'riding') { ride.pause(now); $('bGo').textContent = 'Continuar'; persist(); } else { $('fromL').hidden = true; if (ride.state === 'ready' && !ride.flat) pickGhost(); ride.state === 'ready' ? ride.start(now) : ride.resume(now); $('bGo').textContent = 'Pausar'; wake(); djOn(); } draw(true); };
$('bEnd').onclick = async () => { if (!ride.samples.length) { leave(); return home(); } if (await ask('¿Terminar el entreno aquí? Se guardará lo que llevas.')) finish(); };
$('diff').oninput = e => { cfg.difficulty = +e.target.value; if (ride) ride.cfg.difficulty = cfg.difficulty; $('diffO').textContent = cfg.difficulty + ' %'; saveCfg(); };
const startAt = m => { if (!ride || ride.state !== 'ready' || ride.samples.length) return; ride.from(m); draw(true); };
$('from').oninput = e => startAt((parseFloat(e.target.value) || 0) * 1000);
$('full').onclick = e => { if (!ride || ride.state !== 'ready' || ride.samples.length) return; const b = $('full').getBoundingClientRect(); startAt((e.clientX - b.left) / b.width * ride.route.total); $('from').value = (ride.d / 1000).toFixed(1); };
$('adj').onclick = e => { const n = +e.target.dataset.n; if (n) adjust(n); };
$('bMus').onclick = () => { cfg.music = !cfg.music; musUi(); saveCfg(); cfg.music ? djOn() : djOff(); if (cfg.music && ride?.state === 'ready') toast('Sonará al empezar.'); };
$('musV').oninput = e => { cfg.vol = +e.target.value; dj?.volume(cfg.vol / 100); saveCfg(); };
$('bSkip').onclick = () => { if (ride.state === 'ready') return toast('Empieza el entreno para saltar bloques.'); ride.skip(); if (ride.state === 'done') finish(); else draw(true); };
addEventListener('keydown', e => { if (!ride || /INPUT|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return; if (e.key.toLowerCase() === 'm' && ride.flat && !e.ctrlKey && !e.metaKey) return $('bMus').click(); if (e.key === ' ' && (e.target.tagName !== 'BUTTON' || document.documentElement.classList.contains('idle'))) { e.preventDefault(); return $('bGo').click(); } const n = { ArrowUp: 1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key]; if (n && ride.flat) { e.preventDefault(); adjust(n); } });
$('warp').onchange = e => { if (ride && demo) ride.cfg.warp = +e.target.value; };
$('bFs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {});
function leave() { clearInterval(timer); djOff(); sat.calle?.remove(); sat.calle = null; if (!demo && bike.ok) pushCmd({ k: 'g', v: 0 }); lock?.release?.().catch(() => {}); lock = null; ride = null; if (document.fullscreenElement && !tvOn) document.exitFullscreen(); }
async function finish() { if (finishing) return; finishing = true; const now = Date.now(); if (ride.state === 'riding') ride.pause(now); const p = last(ride.pauses); if (p && p[1] == null) ride.pauses.pop(); rec.state = 'done'; const r = rec; await persist(); leave(); await summary(r); if (cfg.auto && !r.demo && strava?.connected && r.samples.length >= 60) $('bUp').click(); }
addEventListener('beforeunload', e => { if (ride && ride.samples.length) { persist(); e.preventDefault(); } });

/* ---------- Satélite: Google Maps con tu clave, o la foto aérea del IGN ---------- */
const sat = { leaf: null, goog: null, gline: null, mode: '', loading: null, bad: '' };
const IGN = 'https://www.ign.es/wmts/pnoa-ma?layer=OI.OrthoimageCoverage&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix={z}&TileCol={x}&TileRow={y}';
const inSpain = rt => [0, rt.n >> 1, rt.n].every(i => { const a = rt.lat[i], o = rt.lon[i]; return (a > 35.1 && a < 43.9 && o > -9.5 && o < 4.6) || (a > 27.5 && a < 29.6 && o > -18.3 && o < -13.3); });
function loadGoogle(key) {
  if (self.google?.maps?.Map) return Promise.resolve();
  return sat.loading ||= new Promise((ok, ko) => { self._gmaps = ok; const e = document.createElement('script'); e.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&v=weekly&language=es&loading=async&callback=_gmaps'; e.onerror = () => { sat.loading = null; e.remove(); ko(new Error('Google Maps no carga. Comprueba la conexión a internet.')); }; document.head.append(e); setTimeout(() => ko(new Error('Google Maps tarda demasiado.')), 15000); });
}
self.gm_authFailure = () => { sat.bad = cfg.gkey; toast('Google ha rechazado la clave. Revisa en Ajustes que tenga activada Maps JavaScript API y la facturación.'); if (ride && !ride.flat) satOpen(ride.route); };
async function satOpen(rt) {
  const me = ride; sat.mode = ''; $('leaf').hidden = $('goog').hidden = $('dot').hidden = $('rib').hidden = $('calle').hidden = true; sat.calle?.remove(); sat.calle = null; const relief = t => { $('rib').hidden = false; sat.mode = 'rib'; m(t); draw(true); }; const m = t => { $('satMsg').hidden = !t; $('satMsg').textContent = t || ''; };
  if (PREVIEW) return relief('Vista en relieve. El satélite se ve en la versión para el ordenador.');
  if (rec?.calle && !PREVIEW) try { // vista a pie de calle, solo en las rutas preparadas para ella
    m('Cargando la vista de calle'); await Calle.load('/'); if (ride !== me) return; if (!Calle.ok()) throw new Error('Este aparato no puede mostrar la vista de calle. Se ve el satélite.');
    $('calle').hidden = false; sat.calle = new Calle($('calle'), rt, Array.from(rt.lat, (a, i) => [a, rt.lon[i]])); sat.mode = 'calle'; return m('');
  } catch (e) { if (ride !== me) return; $('calle').hidden = true; toast(e.message); }
  if (cfg.gkey && cfg.gkey !== sat.bad) try {
    m('Cargando Google Maps'); await loadGoogle(cfg.gkey); if (ride !== me || cfg.gkey === sat.bad) return;
    const q = rt.at(ride.d), c = { lat: q.lat, lng: q.lon }, path = Array.from(rt.lat, (a, i) => ({ lat: a, lng: rt.lon[i] })); $('goog').hidden = false;
    sat.goog ||= new google.maps.Map($('goog'), { center: c, zoom: 18, mapTypeId: 'satellite', tilt: 0, gestureHandling: 'none', keyboardShortcuts: false, disableDefaultUI: true, zoomControl: true });
    sat.gline?.setMap(null); sat.gline = new google.maps.Polyline({ path, map: sat.goog, strokeColor: '#ffd60a', strokeWeight: 5, strokeOpacity: .85, clickable: false });
    sat.goog.setCenter(c); sat.mode = 'goog'; $('dot').hidden = false; return m('');
  } catch (e) { if (ride !== me) return; $('goog').hidden = true; toast(e.message); }
  if (!inSpain(rt)) return relief('Vista en relieve. Para ver el satélite fuera de España, añade una clave de Google Maps en Ajustes.');
  if (!self.L) return relief('No se ha podido cargar el mapa.');
  m(''); $('leaf').hidden = false; $('dot').hidden = false; sat.leaf?.remove(); const q = rt.at(ride.d);
  sat.leaf = L.map('leaf', { dragging: false, keyboard: false, boxZoom: false, scrollWheelZoom: 'center', doubleClickZoom: 'center', touchZoom: 'center', zoomControl: false, fadeAnimation: false }).setView([q.lat, q.lon], 17);
  L.control.zoom({ position: 'bottomright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(sat.leaf);
  L.tileLayer(IGN, { maxNativeZoom: 19, maxZoom: 19, minZoom: 8, keepBuffer: 4, attribution: 'PNOA, © Instituto Geográfico Nacional de España' }).addTo(sat.leaf);
  const path = Array.from(rt.lat, (a, i) => [a, rt.lon[i]]); L.polyline(path, { color: '#000', weight: 9, opacity: .6, interactive: false }).addTo(sat.leaf); L.polyline(path, { color: '#ffd60a', weight: 5, interactive: false }).addTo(sat.leaf);
  sat.mode = 'leaf';
}
function satMove(q) {
  if (sat.mode === 'calle') return sat.calle.set(ride.d, ride.v * (ride.cfg.warp || 1), ride.state === 'riding' && !ride.auto);
  if (sat.mode === 'goog') sat.goog.setCenter({ lat: q.lat, lng: q.lon });
  else if (sat.mode === 'leaf' && !sat.leaf._animatingZoom) { const s = sat.leaf.getSize(), e = $('leaf'); if (s.x !== e.clientWidth || s.y !== e.clientHeight) sat.leaf.invalidateSize({ animate: false }); sat.leaf.setView([q.lat, q.lon], sat.leaf.getZoom(), { animate: false }); }
}

/* ---------- Entrenamientos por potencia ---------- */
const planTime = b => b.reduce((t, q) => t + q.s, 0), B = (m, p) => ({ s: m * 60, p }), rep = (n, ...b) => Array.from({ length: n }, () => b.map(q => ({ ...q }))).flat();
const LIB = [
  { id: 'l-rampa', name: 'Test de FTP en rampa', test: true, text: 'El objetivo sube cada minuto. Aguanta hasta que no puedas más, deja de pedalear y pulsa Terminar. Cota calculará tu FTP.', blocks: [B(5, 45), ...Array.from({ length: 26 }, (_, i) => B(1, 50 + 6 * i))] },
  { id: 'l-rec', name: 'Recuperación', text: 'Piernas sueltas para el día después de un esfuerzo.', blocks: [B(5, 45), B(20, 55), B(5, 45)] },
  { id: 'l-fondo', name: 'Fondo de una hora', text: 'Ritmo cómodo y constante para ganar base.', blocks: [B(10, 55), B(40, 70), B(10, 50)] },
  { id: 'l-sweet', name: 'Sweet spot 3 x 12', text: 'Justo por debajo del umbral: mucho estímulo con una fatiga asumible.', blocks: [B(10, 55), ...rep(3, B(12, 90), B(4, 55)), B(6, 50)] },
  { id: 'l-umbral', name: 'Umbral 2 x 20', text: 'Dos bloques largos cerca de tu FTP.', blocks: [B(12, 58), B(20, 97), B(6, 55), B(20, 97), B(8, 50)] },
  { id: 'l-vo2', name: 'VO2 máx. 5 x 3', text: 'Series cortas y duras para subir tu techo.', blocks: [B(12, 60), ...rep(5, B(3, 115), B(3, 50)), B(8, 50)] }];
function drawPlans(plans) {
  $('ftpLine').textContent = cfg.ftp ? `Tu FTP es de ${nf(cfg.ftp)} W. La bici ajusta el freno para que mantengas el objetivo.` : 'Pon tu FTP en Ajustes para empezar. Si no lo sabes, pon 150 y haz el test en rampa.';
  const box = $('plans'); box.textContent = '';
  const card = (name, sub, bl, fn) => { const el = document.createElement('button'); el.className = 'card'; el.innerHTML = `<canvas></canvas><div><h3>${esc(name)}</h3><small>${sub}</small></div>`; el.onclick = fn; box.append(el); blocks(el.querySelector('canvas'), bl, cfg.ftp || 1); };
  card('Entreno libre', 'Cambia el % sobre la marcha', [60, 65, 72, 80, 70, 88, 95, 84, 102, 90, 75, 62].map(p => ({ s: 60, p, run: true })), () => freeCard());
  for (const p of plans.sort((a, b) => b.created - a.created).concat(LIB)) card(p.name, `${hm(planTime(p.blocks))}, ${p.test ? 'hasta el límite' : nf(p.blocks.reduce((a, q) => a + q.s * q.p, 0) / planTime(p.blocks)) + ' % de media'}`, p.blocks, () => planCard(p));
}
const startBtns = `${PREVIEW ? '' : `<button class="main" data-a="go">${ico('i-play')}Empezar</button>`}<button class="${PREVIEW ? 'main' : ''}" data-a="sim">Simular</button>`;
function freeCard() {
  const d = sheet(`<div style="padding-top:34px"><h2>Entreno libre</h2><p>Empieza con un porcentaje de tu FTP y cámbialo mientras pedaleas con los botones, las flechas del teclado o los botones del manillar.</p><label>Empezar al, %<input id="freePct" type="number" min="20" max="250" value="60" style="max-width:9em"></label><div class="row">${startBtns}</div></div>`);
  for (const b of d.querySelectorAll('[data-a]')) b.onclick = () => { const p = C.clamp(+$('freePct').value || 60, 20, 250); d.close(); openPower(null, b.dataset.a === 'sim', null, p); };
}
function planCard(p) {
  const lib = p.id.startsWith('l-'), t = planTime(p.blocks), d = sheet(`<canvas></canvas><div><h2>${esc(p.name)}</h2><div class="facts"><span><b>${hm(t)}</b>${p.test ? 'como mucho' : ''}</span><span><b>${p.blocks.length}</b>bloques</span>${cfg.ftp ? `<span><b>${nf(Math.max(...p.blocks.map(b => b.p)) * cfg.ftp / 100)}</b>W en el más duro</span>` : ''}</div>${p.text ? `<p>${esc(p.text)}</p>` : ''}<div class="row">${startBtns}<button data-a="ed">${lib ? 'Copiar y editar' : 'Editar'}</button>${lib ? '' : '<button class="quiet" data-a="del">Borrar</button>'}</div></div>`);
  blocks(d.querySelector('canvas'), p.blocks, cfg.ftp || 1);
  for (const b of d.querySelectorAll('[data-a]')) b.onclick = async () => { const a = b.dataset.a; if (a === 'del') { if (await ask(`¿Borrar el entrenamiento «${p.name}»?`)) { d.close(); await del('plans', p.id); home(); } return; } d.close(); if (a === 'ed') return editPlan(p, lib); openPower(p, a === 'sim'); };
}
let ed = null;
function editPlan(p, copy) {
  ed = p && copy ? { id: uid(), created: Date.now(), blocks: p.blocks.map(b => ({ ...b })) } : p ? { ...p, blocks: p.blocks.map(b => ({ ...b })) } : { id: uid(), created: Date.now(), blocks: [{ s: 600, p: 55 }, ...Array.from({ length: 4 }, () => [{ s: 240, p: 105 }, { s: 180, p: 55 }]).flat(), { s: 600, p: 50 }] };
  $('plTitle').textContent = p && !copy ? 'Editar entrenamiento' : 'Crear entrenamiento'; $('plName').value = p ? p.name : 'Series de 4 x 4 minutos'; $('plErr').hidden = true; $('dPlan').showModal(); rows();
}
function rows() {
  const box = $('plRows'); box.textContent = '';
  ed.blocks.forEach((b, i) => {
    const el = document.createElement('div'); el.className = 'blk';
    el.innerHTML = `<label>Min<input type="number" min="0" max="300" value="${Math.floor(b.s / 60)}"></label><label>Seg<input type="number" min="0" max="59" value="${b.s % 60}"></label><label>% FTP<input type="number" min="20" max="250" value="${b.p}"></label><b></b><span class="row"><button title="Subir" aria-label="Subir el bloque ${i + 1}">▲</button><button title="Bajar" aria-label="Bajar el bloque ${i + 1}">▼</button><button title="Duplicar" aria-label="Duplicar el bloque ${i + 1}">⧉</button><button title="Quitar" aria-label="Quitar el bloque ${i + 1}">✕</button></span>`;
    const f = el.querySelectorAll('input'), w = el.querySelector('b'), watts = () => w.textContent = cfg.ftp ? nf(cfg.ftp * b.p / 100) + ' W' : ''; watts();
    f.forEach(q => q.oninput = () => { b.s = Math.round(C.clamp(+f[0].value || 0, 0, 300) * 60 + C.clamp(+f[1].value || 0, 0, 59)); b.p = C.clamp(+f[2].value || 0, 0, 250); watts(); prev(); });
    const k = el.querySelectorAll('button'), B = ed.blocks, act = fn => () => { fn(); rows(); };
    k[0].onclick = act(() => i && B.splice(i - 1, 0, B.splice(i, 1)[0])); k[1].onclick = act(() => i < B.length - 1 && B.splice(i + 1, 0, B.splice(i, 1)[0])); k[2].onclick = act(() => B.splice(i, 0, { ...b })); k[3].onclick = act(() => B.splice(i, 1)); box.append(el);
  }); prev();
}
function prev() { const t = planTime(ed.blocks); blocks($('plCv'), ed.blocks, cfg.ftp || 1); $('plSum').textContent = ed.blocks.length ? `${ed.blocks.length} ${ed.blocks.length === 1 ? 'bloque' : 'bloques'}, ${hms(t)} en total` : 'Añade un bloque para empezar.'; }
$('plAdd').onclick = () => { ed.blocks.push({ s: 300, p: 75 }); rows(); };
$('sAdd').onclick = () => { const v = (id, a, b) => C.clamp(+$(id).value || a, a, b); for (let i = 0, n = Math.round(v('sN', 1, 30)); i < n; i++) ed.blocks.push({ s: Math.round(v('sA', .25, 180) * 60), p: v('sAp', 20, 250) }, { s: Math.round(v('sB', .25, 180) * 60), p: v('sBp', 20, 250) }); rows(); };
$('plSave').onclick = async () => { const e = $('plErr'), bad = ed.blocks.findIndex(b => b.s < 5 || b.p < 20); e.hidden = true; if (!ed.blocks.length || bad >= 0) { e.textContent = bad >= 0 ? `El bloque ${bad + 1} debe durar 5 segundos o más y tener al menos un 20 %.` : 'Añade al menos un bloque.'; e.hidden = false; return; } ed.name = $('plName').value.trim() || 'Entrenamiento'; await put('plans', ed); $('dPlan').close(); home(); };

/* ---------- TV ----------
   El mirror lo hace el sistema (Miracast, AirPlay o Smart View). Cota explica cómo, detecta la TV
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
  } catch (e) { log('TV: ' + e.message); toast('Sin permiso para usar la otra pantalla. Arrastra la ventana de Cota a la TV y vuelve a pulsar.'); if (asked) return; }
  try { await el.requestFullscreen(opt); tvOn = true; el.classList.add('tv'); $('bTv').classList.add('lit'); $('bTv2').classList.add('lit'); $('dTv').close(); nudge(); wake(); setTimeout(() => dispatchEvent(new Event('resize')), 300); }
  catch (e) { log('TV: ' + e.message); $('tvMsg').textContent = asked ? 'Permiso concedido. Pulsa otra vez «Pasar a pantalla completa».' : 'El navegador no ha permitido la pantalla completa. Pulsa F11.'; }
};
/* TV por wifi: manda a la TV los mismos textos que se ven aquí, cuatro veces por segundo. */
const DEV = uid(); // distingue esta ventana de otras con la misma cuenta
const net = { on: false, clients: 0, busy: false, sent: null, tb: 0, t: 0 };
const IDS = ['rName', 'vT', 'vP', 'vPa', 'vC', 'vH', 'vHa', 'vV', 'vVa', 'hG', 'hE', 'kDone', 'kLeft', 'uDone', 'uLeft', 'pW', 'pPct', 'pL1', 'pLeft', 'pNext', 'pTot', 'pD'];
const push = async (t, d) => { const r = await fetch('/api/tv/push?t=' + t, { method: 'POST', headers: { 'x-cota-dev': DEV }, body: JSON.stringify(d) }); if (r.ok) net.clients = (await r.json()).clients; };
function tvShow(i) {
  net.on = i.on; net.clients = i.clients; $('tvOn').hidden = i.on; $('tvAddr').hidden = !i.on; if (!tvOn) for (const b of ['bTv', 'bTv2']) $(b).classList.toggle('lit', i.on && i.clients > 0); if (!i.on) return;
  if (i.web) { $('tvHost').textContent = i.urls[0]; $('twSt').textContent = i.clients ? 'Pantalla conectada. Ya puedes empezar.' : i.tvs ? 'Tu TV está vinculada. Abre en ella la dirección de arriba.' : ''; $('twOff').hidden = !i.tvs; return; }
  $('tvUrl').textContent = i.urls[0] || 'Sin conexión de red'; $('tvAlt').textContent = i.urls.length > 1 ? 'Si no funciona, prueba con ' + i.urls.slice(1).join(' o ') : ''; $('tvHelp').hidden = i.clients > 0; $('tvSt').textContent = i.clients ? 'TV conectada. Ya puedes empezar.' : i.hit ? 'La TV llega al ordenador, pero falta el código. Escribe la dirección completa.' : 'Esperando a la TV.'; $('tvSt').style.color = i.clients ? 'var(--ok)' : 'var(--cap)';
}
const tvAsk = async (p, post) => { const r = await fetch('/api/tv' + p, post ? { method: 'POST' } : {}), j = await r.json(); if (!r.ok) throw new Error(j.error); tvShow(j); };
async function tvNet() { $('tvNet').hidden = PREVIEW || SRV.web; $('tvWeb').hidden = !SRV.web; $('dTv').querySelector('details').open = PREVIEW; if (PREVIEW) return; $('tvErr').hidden = true; try { await tvAsk(''); while (true) { await wait(1500); if (!$('dTv').open) break; await tvAsk(''); } } catch {} }
$('fTw').onsubmit = async e => { e.preventDefault(); const m = $('twErr'); m.hidden = true; try { const r = await fetch('/api/tv/link', { method: 'POST', body: JSON.stringify({ code: $('twCode').value }) }), j = await r.json(); if (!r.ok) throw new Error(j.error); $('twCode').value = ''; toast('TV vinculada.'); net.sent = null; } catch (x) { m.textContent = x instanceof TypeError ? noSrv() : x.message; m.hidden = false; } };
$('twOff').onclick = async () => { if (await ask('¿Desvincular todas tus TV? Para volver a usarlas tendrás que escribir un código nuevo.')) tvAsk('/off', true).catch(() => {}); };
for (const [b, p] of [['tvOn', '/on'], ['tvOff', '/off']]) $(b).onclick = async () => { $('tvErr').hidden = true; try { await tvAsk(p, true); net.sent = null; } catch (e) { $('tvErr').textContent = e instanceof TypeError || e.message === 'No encontrado.' ? 'Cota está cerrada o sigue abierta la versión anterior. Cierra esta ventana y todas las ventanas negras de Cota, y vuelve a abrir «iniciar».' : e.message; $('tvErr').hidden = false; } };
function tvState1() {
  if ($('sum').hidden === false) return { mode: 'sum', title: $('sTitle').textContent, tot: [...$('tot').children].slice(0, 12).map(e => [e.children[0].textContent, e.children[1].textContent]) };
  if (!ride) return { mode: 'home', espera: cfg.tvWait, news: cfg.tvNews, vol: cfg.vol / 100 };
  const t = {}, gear = gearNow(); for (const i of IDS) t[i] = $(i).textContent; const o = { mode: ride.flat ? 'power' : 'ride', t, gear, msg: $('msg').hidden ? '' : $('msg').textContent, bp: net.bp || 0 }; if (ride.flat) return { ...o, mus: musState() };
  const k = $('climb').children, n = ride.samples.length; return { ...o, route: rec.id, d: ride.d, v: ride.v * (ride.cfg.warp || 1), moving: ride.state === 'riding' && !ride.auto, climb: [...k].filter(e => e.tagName !== 'DIV').map(e => e.textContent).concat(['', '']).slice(0, 3).concat($('climb').querySelector('i') ? parseInt($('climb').querySelector('i').style.width) : null), ghost: ghost && n ? ghost[Math.min(n, ghost.length) - 1].d : null, gTxt: $('ghost').hidden ? '' : $('gD').textContent, gOk: $('gD').style.color.includes('ok') };
}
function tvRoute() {
  const rt = ride.route, n = Math.min(3000, rt.n), r = (a, k) => Array.from({ length: n + 1 }, (_, i) => +rt.at(rt.total * i / n)[a].toFixed(k));
  return { id: rec.id, n, total: rt.total, lat: r('lat', 5), lon: r('lon', 5), ele: r('ele', 1), grade: Array.from({ length: n }, (_, i) => +rt.gradeAt(rt.total * (i + .5) / n).toFixed(1)), spain: inSpain(rt), tiles: IGN, calle: !!rec.calle };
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

/* ---------- Resumen y Strava ---------- */
let cur = null, strava = null;
async function summary(r) {
  cur = r; tip(r); $('home').hidden = $('ride').hidden = true; $('sum').hidden = false; scrollTo(0, 0);
  const s = r.samples, m = C.summarize(s); $('sTitle').textContent = r.name; const pw = r.kind === 'power'; $('actName').value = r.title || r.name;
  $('tot').innerHTML = [['Distancia', nf(m.dist / 1000, 2) + ' km'], ['Tiempo', hms(m.time)], pw ? ['FTP', nf(r.ftp) + ' W'] : ['Subida', nf(m.up) + ' m'], ['Velocidad media', nf(m.avgV * 3.6, 1) + ' km/h'], ['Potencia media', nf(m.avgP) + ' W'], ['Potencia normalizada', nf(m.np) + ' W'], ...(pw ? [['Intensidad', nf(m.np / r.ftp, 2)]] : []), ['Potencia máxima', nf(m.maxP) + ' W'], ['Cadencia media', nf(m.avgC || 0) + ' rpm'], ['Pulso medio', m.avgH ? nf(m.avgH) + ' ppm' : 'Sin datos'], ['Pulso máximo', m.maxH ? nf(m.maxH) + ' ppm' : 'Sin datos'], ['Trabajo', nf(m.work / 1000) + ' kJ'], ...(r.ftp ? [['Carga', nf(C.load(m, r.ftp))]] : [])].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
  if (pw) blocks($('sumProf'), doneSegs(s, r.ftp, true), r.ftp, s); else { const rt = { total: 1e9, at: d => { const i = idx(d), b = s[i], a = s[i - 1]; return { ele: a && b.d > a.d && d < b.d ? a.e + (b.e - a.e) * (d - a.d) / (b.d - a.d) : b.e }; }, gradeAt: d => s[idx(d)].g }; let j = 0; function idx(d) { if (s[j].d > d) j = 0; while (j < s.length - 1 && s[j].d < d) j++; return j; } const [x, w, h] = ctx2($('sumProf')); profile(x, w, 0, h, rt, s[0].d, s.at(-1).d, 60); }
  { const [x, w, h] = ctx2($('traces')), T = 34, B = 26, L = 44, N = s.length, step = Math.max(1, Math.round(N / 400)), hr = m.maxH > 0; x.font = '15px Barlow,sans-serif';
    const pane = (k, col, y0, ph, unit, name) => { const v = []; for (let i = 0; i < N; i += step) { const a = s.slice(i, i + step).map(q => q[k]).filter(q => q != null); v.push(a.length ? a.reduce((t, q) => t + q, 0) / a.length : null); } const ok = v.filter(q => q != null), mx = Math.ceil(Math.max(...ok) / 50) * 50 || 50, mn = k === 'h' ? Math.floor(Math.min(...ok) / 20) * 20 : 0, Y = q => y0 + ph - (q - mn) / (mx - mn || 1) * ph;
      x.strokeStyle = '#3c3c3c'; x.lineWidth = 1; x.fillStyle = '#adadad'; x.textAlign = 'right'; for (const q of [mn, mx]) { x.beginPath(); x.moveTo(L, Y(q)); x.lineTo(w - 12, Y(q)); x.stroke(); x.fillText(q, L - 8, Y(q) + 5); }
      x.textAlign = 'left'; x.fillStyle = '#fff'; x.fillText(`${name}, ${unit}`, L, y0 - 8); x.strokeStyle = col; x.lineWidth = 2; x.beginPath(); let pen = false; v.forEach((q, i) => { if (q == null) { pen = false; return; } x[pen ? 'lineTo' : 'moveTo'](L + (w - L - 12) * i / Math.max(1, v.length - 1), Y(q)); pen = true; }); x.stroke(); };
    const ph = hr ? (h - 2 * T - B) / 2 : h - T - B; pane('p', '#ffd60a', T, ph, 'W', 'Potencia'); if (hr) pane('h', '#ff5a4d', 2 * T + ph, ph, 'ppm', 'Pulso'); x.fillStyle = '#adadad'; x.textAlign = 'left'; x.fillText('0:00', L, h - 6); x.textAlign = 'right'; x.fillText(hms(N), w - 12, h - 6); }
  upState();
}
function tip(r) { // zonas y, si ha sido un test, el FTP nuevo
  $('znBox').hidden = !r.ftp; if (r.ftp) { const z = C.zoneTimes(r.samples, r.ftp), mx = Math.max(...z); $('zn').innerHTML = z.map((t, i) => `<span>${C.ZONES[i][0]}</span><div style="width:${t / mx * 100}%;background:${zone([50, 70, 80, 100, 110, 130][i])}"></div><b class="num" style="font-size:22px">${hms(t)}</b>`).join(''); }
  const b = r.test && r.samples.length >= 480 && C.best(r.samples, 60), f = b ? Math.round(b * .75) : 0; $('tip').hidden = !f; if (f) { $('tip').innerHTML = `<span>Tu mejor minuto ha sido de ${nf(b)} W. Eso equivale a un FTP de unos <b>${f} W</b>.</span><button>Usar ${f} W</button>`; const q = $('tip').querySelector('button'); q.onclick = () => { useFtp(f); q.disabled = true; }; }
}
function upState() {
  const r = cur; if (!r) return; const m = $('upMsg'); m.className = ''; $('bUp').hidden = !!r.strava || r.demo || !strava; $('bUp').disabled = false;
  if (r.strava) m.innerHTML = `Subida a Strava. <a href="https://www.strava.com/activities/${encodeURIComponent(r.strava)}" target="_blank" rel="noopener">Ver la actividad</a>`;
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
  try { const q = await fetch('/api/strava/upload', { method: 'POST', body: C.encodeTcx(r.samples), headers: { 'x-ride-indoor': r.kind === 'power' ? '1' : '0', 'x-ride-id': r.id, 'x-ride-name': encodeURIComponent(r.title) } }), j = await q.json(); if (!q.ok) { if (q.status === 401) { strava.connected = false; stravaUi(); } throw new Error(j.error); } r.strava = j.activityId; await put('rides', r); if (cur === r) upState(); }
  catch (e) { if (cur !== r) return toast(e.message); m.className = 'err'; m.textContent = e instanceof TypeError ? noSrv() : e.message; $('bUp').disabled = false; }
};
function stravaUi() { const on = !!strava?.connected; $('sStrava').textContent = on ? 'Strava' : PREVIEW ? 'Strava' : 'Conectar Strava'; $('bStrava').className = 'pill' + (on ? ' on' : ''); $('bStrava').title = PREVIEW ? 'Disponible en la versión para el ordenador' : on ? `Conectado como ${strava.athlete || 'tu cuenta'}. Pulsa para desconectar.` : 'Conectar Strava'; }
async function loadStrava() { strava = null; if (/^http/.test(location.protocol)) try { const r = await fetch('/api/me'); if (r.ok) strava = (await r.json()).strava; } catch {} stravaUi(); if (!$('sum').hidden) upState(); }
for (const e of document.querySelectorAll('.host')) if (!PREVIEW) e.textContent = location.hostname; for (const e of document.querySelectorAll('.origin')) if (!PREVIEW) e.textContent = location.origin + '/*';
function connectStrava() { if (strava.configured) location.href = '/strava/login'; else { $('cId').value = strava.clientId; $('eStrava').hidden = true; $('dStrava').showModal(); } }
$('bStrava').onclick = async () => { if (PREVIEW) return toast('Strava está disponible en la versión para el ordenador.'); if (!strava.connected) return connectStrava(); if (await ask('¿Desconectar la cuenta de Strava?')) { await fetch('/api/strava/disconnect', { method: 'POST' }); loadStrava(); } };
$('fStrava').onsubmit = async e => { e.preventDefault(); const r = await fetch('/api/strava/config', { method: 'POST', body: JSON.stringify({ clientId: $('cId').value, clientSecret: $('cSecret').value }) }).catch(() => null), j = r ? await r.json() : { error: noSrv() }; if (r?.ok) location.href = '/strava/login'; else { $('eStrava').textContent = j.error; $('eStrava').hidden = false; } };

/* ---------- Ajustes ---------- */
$('bSettings').onclick = () => { $('cFtp').value = cfg.ftp || ''; $('cGkey').value = cfg.gkey; $('gBox').hidden = $('autoL').hidden = PREVIEW; $('cAuto').checked = cfg.auto; $('acc').open = false; $('cRider').value = cfg.rider; $('cBike').value = cfg.bike; $('cSmooth').value = cfg.smooth; $('cMax').value = cfg.maxGrade; $('cCoast').checked = cfg.coast; $('cTvSnd').checked = cfg.tvSound; $('cTvWait').checked = cfg.tvWait; $('cTvNews').checked = cfg.tvNews; gearDlg.k = ''; gearDlg(); $('dSet').returnValue = ''; $('dSet').showModal(); };
$('dSet').onclose = async () => { if ($('dSet').returnValue !== 'ok') return; const gk = $('cGkey').value.trim(), dv = gearRead(); if (!dv) toast('No he guardado el desarrollo: platos de 20 a 80 dientes y piñones de 8 a 60, separados por comas.'); else if (!sameT(dv.rings, cfg.drive.rings) || !sameT(dv.cogs, cfg.drive.cogs)) cfg.drive = { ...dv, f: {}, r: {} }; if (gk !== cfg.gkey && self.google) toast('Recarga la página para usar la clave nueva.'); Object.assign(cfg, { ftp: Math.round(C.clamp(+$('cFtp').value || 0, 0, 600)), gkey: gk, auto: $('cAuto').checked, coast: $('cCoast').checked, tvSound: $('cTvSnd').checked, tvWait: $('cTvWait').checked, tvNews: $('cTvNews').checked, rider: C.clamp(+$('cRider').value || 75, 30, 200), bike: C.clamp(+$('cBike').value || 8, 4, 30), smooth: $('cSmooth').value, maxGrade: +$('cMax').value }); saveCfg(); cache.clear(); if (bike.ok && ctl.mode === 'stages' && !ctl.busy) { ctl.busy = true; try { await request(C.stages.weight(cfg.rider, cfg.bike), 3); } catch {} ctl.busy = false; } home(); };
$('bLog').onclick = async () => { try { await navigator.clipboard.writeText(btLog.join('\n') || 'Sin actividad Bluetooth.'); toast('Registro copiado.'); } catch { toast('No se ha podido copiar.'); } };
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (ride) draw(true); else if (!$('sum').hidden) summary(cur); else if (user) home(); }, 200); });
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
function showLogin(note) { for (const k of ['home', 'ride', 'sum']) $(k).hidden = true; $('login').hidden = false; if (note) { $('fLogin').hidden = true; $('lNote').textContent = note; } else { $('lNote').hidden = SRV.web; goto('in'); } heroP = shape(C.buildRoute(example().pts, cfg), 520); heroT = 0; }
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
$('bOut').onclick = async () => { bike.stop(); hrm.stop(); await fetch('/api/logout', { method: 'POST' }).catch(() => {}); location.reload(); };
async function enter(u) {
  noBt();
  user = u; try { Object.assign(cfg, JSON.parse(localStorage.getItem('cota-' + u.id) || (u.first && localStorage.getItem('cota')) || '{}')); } catch {}
  Object.assign(cfg, u.settings); cfg.drive = driveFix(cfg.drive); strava = u.strava; dbP = openDb('cota-' + u.id); $('who').textContent = PREVIEW ? 'Versión de prueba' : u.email; $('ini').textContent = (u.email[0] || 'C').toUpperCase(); $('bOut').hidden = PREVIEW;
  if (u.first && !PREVIEW) await adopt().catch(e => log('migración: ' + e.message));
  stravaUi(); const news = await sync().catch(e => log('copia: ' + e.message)); await firstRun(); await home(); bike.auto(); hrm.auto(); if (!PREVIEW) tvAsk('').catch(() => {}); if (news) log('datos recuperados del disco');
}
async function adopt() { // pasa a la primera cuenta las rutas y entrenos guardados antes de que hubiera cuentas
  if (localStorage.getItem('cota-mig') || !(await indexedDB.databases?.() || []).some(d => d.name === 'cota')) return;
  const old = await openDb('cota'); for (const st of ['routes', 'rides']) { const rowsOld = await new Promise((ok, ko) => { const q = old.transaction(st).objectStore(st).getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); }); for (const x of rowsOld) await put(st, x); if (st === 'routes' && rowsOld.length) localStorage.setItem('cota-ej-' + user.id, '1'); }
  old.close(); localStorage.setItem('cota-mig', '1');
}
requestAnimationFrame(spin);
self.COTA_APP = { C, $, cfg, live, PREVIEW, IGN, ask, toast, home, put, del, uid, facts, profile, ctx2, clearFilters, net: () => net, ride: () => ride }; // lo que usa mapa.js
(async () => {
  await Promise.race([Promise.all(['600 17px "Barlow Condensed"', '700 22px "Barlow Condensed"', '500 15px Barlow'].map(f => document.fonts.load(f))), wait(1500)]).catch(() => {});
  if (PREVIEW) return enter({ id: 'prueba', first: false, email: '', settings: { }, strava: null }).then(() => { if (!cfg.ftp) { cfg.ftp = 200; home(); } });
  let r; try { if (!/^http/.test(location.protocol)) throw 0; SRV = await (await fetch('/api/version')).json(); r = await fetch('/api/me'); } catch { return showLogin(/^(localhost|127\.|$)/.test(location.hostname) ? 'Cota no está en marcha. Ábrela con «iniciar.bat» en Windows o «iniciar.command» en Mac.' : 'No hay conexión con Cota. Comprueba que está en marcha y recarga la página.'); }
  r.ok ? await enter(await r.json()) : showLogin();
})().catch(() => toast('El navegador no deja guardar datos. Sal del modo incógnito y recarga.'));
}
