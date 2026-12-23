/* Lógica pura: GPX, suavizado, física, protocolo Bluetooth y archivo FIT.
   Sin acceso a la pantalla, para poder probarla con `node --test`. */
(function (root) {
'use strict';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const R = 6371008.8, RAD = Math.PI / 180;
function haversine(a, b) {
  const dLat = (b[0] - a[0]) * RAD, dLon = (b[1] - a[1]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/* ---------- GPX ---------- */
function parseGpx(text, Parser) {
  const doc = new (Parser || root.DOMParser)().parseFromString(text, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('El archivo no es un GPX válido.');
  let nodes = [...doc.getElementsByTagNameNS('*', 'trkpt')];
  if (!nodes.length) nodes = [...doc.getElementsByTagNameNS('*', 'rtept')];
  const pts = [];
  for (const n of nodes) {
    const lat = parseFloat(n.getAttribute('lat')), lon = parseFloat(n.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const e = n.getElementsByTagNameNS('*', 'ele')[0];
    const ele = e ? parseFloat(e.textContent) : NaN;
    pts.push([lat, lon, Number.isFinite(ele) ? ele : null]);
  }
  if (pts.length < 2) throw new Error('El GPX no contiene ningún recorrido (track o ruta).');
  const box = doc.getElementsByTagNameNS('*', 'trk')[0] || doc.getElementsByTagNameNS('*', 'rte')[0]
    || doc.getElementsByTagNameNS('*', 'metadata')[0];
  const nameEl = box && [...box.childNodes].find(c => c.localName === 'name');
  return { name: nameEl ? nameEl.textContent.trim() : '', pts };
}

/* ---------- Recorrido suavizado ----------
   1. Remuestrea a pasos regulares de unos 10 m.
   2. Quita picos aislados (túneles, puentes, errores de GPS) con una mediana móvil.
   3. Suaviza con una gaussiana medida en metros, no en puntos.
   4. Limita la pendiente repartiendo el exceso a los lados: no se pierde desnivel. */
const SIGMA = { suave: 25, media: 50, fuerte: 100 };
function buildRoute(raw, opt = {}) {
  const sigma = SIGMA[opt.smooth] || SIGMA.media, maxG = opt.maxGrade || 20, STEP = 10;
  const p = [], D = [];
  for (const q of raw) {
    if (!p.length) { p.push(q); D.push(0); continue; }
    const d = haversine(p[p.length - 1], q);
    if (d < 0.5) continue;
    D.push(D[D.length - 1] + d); p.push(q);
  }
  const total = D[D.length - 1];
  if (!(total >= 100)) throw new Error('El recorrido mide menos de 100 metros.');
  const noEle = !p.some(q => q[2] != null);
  const E = fillGaps(p.map(q => q[2]), D);
  let rawUp = 0; for (let i = 1; i < E.length; i++) rawUp += Math.max(0, E[i] - E[i - 1]);

  const n = Math.max(10, Math.round(total / STEP)), step = total / n;
  const lat = new Float64Array(n + 1), lon = new Float64Array(n + 1), rs = new Float64Array(n + 1);
  for (let i = 0, j = 0; i <= n; i++) {
    const d = Math.min(total, i * step);
    while (j < D.length - 2 && D[j + 1] < d) j++;
    const f = clamp((d - D[j]) / (D[j + 1] - D[j]), 0, 1);
    lat[i] = p[j][0] + (p[j + 1][0] - p[j][0]) * f;
    lon[i] = p[j][1] + (p[j + 1][1] - p[j][1]) * f;
    rs[i] = E[j] + (E[j + 1] - E[j]) * f;
  }
  const sm = gauss(despike(rs, Math.round(100 / step)), sigma / step);
  const grade = new Float64Array(n);
  for (let i = 0; i < n; i++) grade[i] = (sm[i + 1] - sm[i]) / step * 100;
  limitGrade(grade, maxG);
  const ele = new Float64Array(n + 1), up = new Float64Array(n + 1), down = new Float64Array(n + 1);
  ele[0] = sm[0];
  for (let i = 0; i < n; i++) {
    const dz = grade[i] * step / 100;
    ele[i + 1] = ele[i] + dz;
    up[i + 1] = up[i] + Math.max(0, dz); down[i + 1] = down[i] + Math.max(0, -dz);
  }
  const lerp = (a, d) => { const x = clamp(d / step, 0, n), i = Math.min(n - 1, Math.floor(x)); return a[i] + (a[i + 1] - a[i]) * (x - i); };
  return {
    total, step, n, lat, lon, ele, grade, up, down, noEle, rawUp, rawEle: rs,
    gain: up[n], loss: down[n],
    at(d) { return { lat: lerp(lat, d), lon: lerp(lon, d), ele: lerp(ele, d), up: lerp(up, d), down: lerp(down, d), grade: this.gradeAt(d) }; },
    gradeAt(d) { // interpola entre centros de tramo
      const x = clamp(d / step - 0.5, 0, n - 1), i = Math.min(n - 2, Math.floor(x));
      return grade[i] + (grade[i + 1] - grade[i]) * (x - i);
    }
  };
}
function fillGaps(e, D) {
  const out = e.slice(); let prev = -1;
  for (let i = 0; i < out.length; i++) {
    if (out[i] == null) continue;
    if (prev < 0) for (let k = 0; k < i; k++) out[k] = out[i];
    else for (let k = prev + 1; k < i; k++) out[k] = out[prev] + (out[i] - out[prev]) * (D[k] - D[prev]) / (D[i] - D[prev]);
    prev = i;
  }
  for (let k = prev + 1; k < out.length; k++) out[k] = prev < 0 ? 0 : out[prev];
  return out;
}
function median(a) { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function despike(z, w) {
  const out = Float64Array.from(z);
  for (let i = 0; i < z.length; i++) {
    const k = Math.min(w, i, z.length - 1 - i); if (k < 2) continue; // ventana simétrica
    const win = Array.from(z.subarray(i - k, i + k + 1)), m = median(win);
    const mad = median(win.map(v => Math.abs(v - m)));
    if (Math.abs(z[i] - m) > Math.max(10, 6 * mad)) out[i] = m;
  }
  return out;
}
function gauss(z, s) {
  const n = z.length, r = Math.min(n - 1, Math.ceil(3 * s)), k = []; let sum = 0;
  for (let j = -r; j <= r; j++) { const v = Math.exp(-(j * j) / (2 * s * s)); k.push(v); sum += v; }
  // reflexión impar: mantiene la altitud y la pendiente en los extremos
  const g = i => i < 0 ? 2 * z[0] - z[-i] : i >= n ? 2 * z[n - 1] - z[2 * (n - 1) - i] : z[i];
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) { let a = 0; for (let j = -r; j <= r; j++) a += k[j + r] * g(i + j); out[i] = a / sum; }
  return out;
}
function limitGrade(g, max) {
  const n = g.length;
  for (let it = 0; it < 3000; it++) {
    let moved = false;
    const add = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const ex = g[i] > max ? g[i] - max : g[i] < -max ? g[i] + max : 0;
      if (Math.abs(ex) < 0.01) continue;
      moved = true; add[i] -= ex;
      add[i > 0 ? i - 1 : i + 1] += ex / 2; add[i < n - 1 ? i + 1 : i - 1] += ex / 2;
    }
    if (!moved) break;
    for (let i = 0; i < n; i++) g[i] += add[i];
  }
  for (let i = 0; i < n; i++) g[i] = clamp(g[i], -max, max);
}

/* ---------- Física: velocidad a partir de los vatios ---------- */
function stepSpeed(v, watts, gradePct, mass, dt, cda = 0.32, crr = 0.004) {
  const th = Math.atan(gradePct / 100), g = 9.81, rho = 1.2;
  for (let left = dt; left > 1e-6;) {
    const h = Math.min(0.1, left); left -= h;
    const F = watts * 0.976 / Math.max(v, 1.2) - mass * g * (Math.sin(th) + (v > 0.05 ? crr * Math.cos(th) : 0)) - 0.5 * rho * cda * v * v;
    v = clamp(v + F / (mass * 1.015) * h, 0, 22.2); // tope de 80 km/h bajando
  }
  return v;
}

/* ---------- Protocolo Bluetooth ---------- */
const view = b => b instanceof DataView ? b : new DataView(b.buffer || b, b.byteOffset || 0, b.byteLength);
// FTMS Indoor Bike Data (0x2AD2). La SB20 reparte los campos en varios avisos cortos.
function parseBikeData(buf) {
  const d = view(buf), o = {}; if (d.byteLength < 2) return o;
  const f = d.getUint16(0, true); let i = 2;
  const has = n => i + n <= d.byteLength;
  const take = (on, n, fn) => { if (!on) return; if (has(n)) fn(); i += n; };
  take(!(f & 1), 2, () => o.speed = d.getUint16(i, true) / 100);
  take(f & 2, 2, () => {});
  take(f & 4, 2, () => o.cadence = d.getUint16(i, true) / 2);
  take(f & 8, 2, () => {});
  take(f & 16, 3, () => o.distance = d.getUint16(i, true) + (d.getUint8(i + 2) << 16));
  take(f & 32, 2, () => {});
  take(f & 64, 2, () => o.power = d.getInt16(i, true));
  return o;
}
function parseHr(buf) {
  const d = view(buf); if (d.byteLength < 2) return null;
  const v = d.getUint8(0) & 1 ? (d.byteLength >= 3 ? d.getUint16(1, true) : 0) : d.getUint8(1);
  return v > 20 && v < 250 ? v : null;
}
const stages = {
  SERVICE: '0c46beaf-9c22-48ff-ae0e-c6eae1a2f4e5',
  REQUEST: '0c46beb1-9c22-48ff-ae0e-c6eae1a2f4e5',
  RESPONSE: '0c46beb0-9c22-48ff-ae0e-c6eae1a2f4e5',
  hello: () => Uint8Array.of(0, 0),
  gearNotify: () => Uint8Array.of(0x0c, 0, 1), // activa los avisos de plato y piñón; la bici solo devuelve un eco
  gearAsk: () => Uint8Array.of(0x0c, 0, 2), // pregunta la marcha puesta; no cambia nada en la bici
  getScaling: () => Uint8Array.of(5, 0),
  weight(rider, bike) {
    const d = new DataView(new ArrayBuffer(6)); d.setUint8(0, 3); d.setUint8(1, 1);
    d.setUint16(2, Math.round(rider * 100), true); d.setUint16(4, Math.round(bike * 100), true);
    return new Uint8Array(d.buffer);
  },
  power(w) { // modo ERG: la bici mantiene los vatios
    const d = new DataView(new ArrayBuffer(10)); d.setUint8(0, 2); d.setUint32(2, Math.round(clamp(w, 0, 1500) * 2), true);
    return new Uint8Array(d.buffer);
  },
  BUTTONS: '0c46be5f-9c22-48ff-ae0e-c6eae1a2f4e5', BUTTON: '0c46be60-9c22-48ff-ae0e-c6eae1a2f4e5',
  press(buf) { // +1 botón de subir, -1 de bajar, 0 ninguno
    const d = view(buf); if (d.byteLength < 4 || !(d.getUint8(0) & 1)) return 0;
    const m = d.getUint16(2, true); return m & 0b001001 ? 1 : m & 0b010010 ? -1 : 0;
  },
  grade(pct) {
    const d = new DataView(new ArrayBuffer(10)); d.setUint8(0, 0x0f);
    d.setInt32(2, Math.round(clamp(pct, -20, 20) * 1000), true);
    return new Uint8Array(d.buffer);
  },
  parse(buf) {
    const d = view(buf), n = d.byteLength; if (!n) return {};
    const op = d.getUint8(0), cmd = n > 1 ? d.getUint8(1) : 0;
    if (op === 0xfe) return { op: cmd, error: n > 2 ? d.getUint8(2) : 0 };
    if (op === 0x0f && n >= 6) return { op, grade: d.getInt32(2, true) / 1000 };
    if (op === 5 && n >= 4) return { op, scaling: d.getUint16(2, true) / 2 };
    if (op === 0x0c && cmd < 2 && n >= 9) return { // aviso de marcha. 0c 02 y 0c 03 son órdenes de otra app que escriben la configuración: no se tocan
      op, event: true, gear: { model: d.getUint8(2), front: d.getUint8(3), rear: d.getUint8(4), ft: d.getUint16(5, true), rt: d.getUint16(7, true) } };
    return { op };
  }
};
/* ---------- Marchas ----------
   Los demás modelos (platos y piñones): posición de plato y piñón, y sus dientes. Modelo 2 (Dream Drive): número de marcha y relación en milésimas. */
function gearOf(g) {
  if (!g) return null;
  if (g.model === 2) return g.rear ? { n: g.rear, ratio: g.ft >= 300 && g.ft <= 9000 ? g.ft / 1000 : 0 } : null;
  if (g.ft >= 20 && g.ft <= 80 && g.rt >= 8 && g.rt <= 60) return { fi: g.front, ri: g.rear, ft: g.ft, rt: g.rt };
  if (g.ft >= 1 && g.ft <= 3 && g.rt >= 1 && g.rt <= 14) return { fi: g.ft, ri: g.rt };
  return g.front || g.rear ? { fi: g.front, ri: g.rear } : null;
}
/* Aprende el desarrollo de la bici según pasan las marchas. Si una posición cambia de dientes, es que la configuración es otra y se empieza de nuevo. */
function learnGear(dr, g) {
  if (!g || !g.ft) return false; let ch = false;
  for (const [k, i, t] of [['f', g.fi, g.ft], ['r', g.ri, g.rt]]) {
    const m = dr[k] ||= {}, key = dr.loose || !i ? 't' + t : String(i); if (m[key] === t) continue;
    if (m[key] != null) { dr.resets = (dr.resets || 0) + 1; if (dr.resets > 3) { dr.loose = true; } dr.f = {}; dr.r = {}; learnGear(dr, g); return true; }
    dr[k][key] = t; ch = true;
  }
  return ch;
}
/* Desarrollos para elegir. El primero de cada lista es el que viene puesto. */
const RINGS = [[36, 52], [34, 50], [39, 53], [35, 48], [33, 46], [37, 50], [30, 46], [40], [42], [50]];
const CASS = [['12 v, 10-33', [10, 11, 12, 13, 14, 15, 17, 19, 21, 24, 28, 33]], ['12 v, 10-28', [10, 11, 12, 13, 14, 15, 16, 17, 19, 21, 24, 28]], ['12 v, 10-36', [10, 11, 12, 13, 15, 17, 19, 21, 24, 28, 32, 36]], ['12 v, 10-50', [10, 12, 14, 16, 18, 21, 24, 28, 32, 36, 42, 50]],
  ['11 v, 11-28', [11, 12, 13, 14, 15, 17, 19, 21, 23, 25, 28]], ['11 v, 11-30', [11, 12, 13, 14, 15, 17, 19, 21, 24, 27, 30]], ['11 v, 11-32', [11, 12, 13, 14, 16, 18, 20, 22, 25, 28, 32]], ['11 v, 11-34', [11, 13, 15, 17, 19, 21, 23, 25, 27, 30, 34]], ['11 v, 11-42', [11, 13, 15, 17, 19, 21, 24, 28, 32, 37, 42]]];
/* Si la bici pasa por un plato o un piñón que no está en el desarrollo elegido, busca el de la lista que encaja con todo lo visto. */
function fixDrive(dr, g) {
  if (!g || !g.ft) return false; const fit = (list, seen) => list.find(a => seen.every(t => a.includes(t))); let ch = false;
  for (const [k, t, m, all] of [['rings', g.ft, dr.f, RINGS], ['cogs', g.rt, dr.r, CASS.map(c => c[1])]]) if (!dr[k].includes(t)) { const seen = [...new Set([...Object.values(m || {}), t])]; dr[k] = [...(fit(all, seen) || seen)]; ch = true; }
  return ch;
}
const WHEEL = 2.1; // metros por vuelta de rueda
const teeth = (man, seen, down) => [...new Set(man && man.length ? man : Object.values(seen || {}))].sort((a, b) => down ? b - a : a - b);
/* Lo que se enseña en pantalla: platos de menor a mayor y piñones de mayor a menor, es decir, de blando a duro. */
function gearView(g, dr = {}) {
  if (!g) return null;
  if (g.n) return { txt: `Marcha ${g.n}`, of: Math.max(24, g.n), ratio: g.ratio, dev: g.ratio * WHEEL, rings: [], cogs: [], n: g.n };
  const rings = teeth(dr.rings, dr.f), cogs = teeth(dr.cogs, dr.r, true); let { ft, rt } = g;
  if (!ft && rings[g.fi - 1] && cogs[g.ri - 1]) { ft = rings[g.fi - 1]; rt = cogs[g.ri - 1]; }
  if (!ft) return { txt: `${g.fi || '-'} x ${g.ri || '-'}`, ratio: 0, dev: 0, rings: [], cogs: [], pos: true };
  if (!rings.includes(ft)) { rings.push(ft); rings.sort((a, b) => a - b); } if (!cogs.includes(rt)) { cogs.push(rt); cogs.sort((a, b) => b - a); }
  return { txt: `${ft} x ${rt}`, ft, rt, ratio: ft / rt, dev: ft / rt * WHEEL, rings, cogs };
}
/* Marcha que llevaría un ciclista a esa velocidad y cadencia. Solo para las simulaciones. */
function gearFor(v, cad, grade, dr = {}) {
  const rings = teeth(dr.rings, dr.f), cogs = teeth(dr.cogs, dr.r, true), R = rings.length ? rings : RINGS[0], K = cogs.length ? cogs : [...CASS[0][1]].reverse();
  const want = v / (Math.max(cad, 40) / 60 * WHEEL), ft = grade > 3.5 ? R[0] : R[R.length - 1], rt = K.reduce((a, b) => Math.abs(ft / b - want) < Math.abs(ft / a - want) ? b : a);
  return { ft, rt, fi: R.indexOf(ft) + 1, ri: K.indexOf(rt) + 1 };
}

/* ---------- Trazados calculados (Valhalla) ---------- */
function decodeLine(s) { // polilínea codificada con 6 decimales
  const o = []; let i = 0, a = 0, b = 0; const n = () => { let r = 0, k = 1, c; do { c = s.charCodeAt(i++) - 63; r += (c & 31) * k; k *= 32; } while (c >= 32); return r % 2 ? -(r + 1) / 2 : r / 2; };
  while (i < s.length) { a += n(); b += n(); o.push([a / 1e6, b / 1e6]); } return o;
}
function legPoints(leg) { // une el trazado con las altitudes, que vienen cada tantos metros
  const p = decodeLine(leg.shape), e = leg.elevation || [], step = leg.elevation_interval || 30, D = [0]; for (let i = 1; i < p.length; i++) D.push(D[i - 1] + haversine(p[i - 1], p[i]));
  const total = D[D.length - 1], N = e.length - 1, at = d => { if (N < 1) return e[0] ?? NaN; const q = Math.min(N - 1, Math.floor(d / step)), x0 = q * step, x1 = q === N - 1 ? Math.max(total, x0 + 1e-6) : x0 + step; return e[q] + (e[q + 1] - e[q]) * clamp((d - x0) / (x1 - x0), 0, 1); };
  return p.map((q, i) => [q[0], q[1], Math.round(at(D[i]) * 10) / 10]);
}
const ftmsPower = w => { const x = Math.round(clamp(w, 0, 1500)); return Uint8Array.of(5, x & 255, x >> 8); };
function ftmsSim(pct) {
  const d = new DataView(new ArrayBuffer(7)); d.setUint8(0, 0x11);
  d.setInt16(3, Math.round(clamp(pct, -20, 20) * 100), true); d.setUint8(5, 40); d.setUint8(6, 51);
  return new Uint8Array(d.buffer);
}

/* ---------- Resumen ---------- */
function summarize(s) {
  const n = s.length; if (!n) return null;
  const avg = (k, f = () => true) => { const a = s.filter(x => x[k] != null && f(x[k])); return a.length ? a.reduce((t, x) => t + x[k], 0) / a.length : null; };
  const max = k => s.reduce((m, x) => x[k] != null && x[k] > m ? x[k] : m, 0);
  let sum = 0, q = [], acc = 0, cnt = 0;
  for (const x of s) { q.push(x.p); sum += x.p; if (q.length > 30) sum -= q.shift(); if (q.length === 30) { acc += (sum / 30) ** 4; cnt++; } }
  const work = s.reduce((t, x) => t + x.p, 0);
  const a = s[0], b = s[n - 1], z = a.o || { d: 0, up: 0, down: 0 }; // z: punto de salida si no se empezó en el km 0
  return { time: n, dist: b.d - z.d, up: b.up - z.up, down: b.down - z.down, avgP: avg('p'), maxP: max('p'), np: cnt ? (acc / cnt) ** 0.25 : avg('p'),
    avgC: avg('c', c => c > 0), maxC: max('c'), avgH: avg('h'), maxH: max('h'), avgV: (b.d - z.d) / n, maxV: max('v'), work, kcal: Math.round(work / 1000), start: a.t, end: b.t };
}

/* ---------- Archivo FIT (formato de Garmin) ---------- */
const T = { enum: [0, 1], u8: [2, 1], s16: [0x83, 2], u16: [0x84, 2], s32: [0x85, 4], u32: [0x86, 4] };
const INV = { enum: 255, u8: 255, s16: 0x7fff, u16: 0xffff, s32: 0x7fffffff, u32: 0xffffffff };
function fitCrc(bytes) {
  const t = [0, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
  let c = 0;
  for (const b of bytes) { let x = t[c & 15]; c = (c >> 4) & 0xfff; c = c ^ x ^ t[b & 15]; x = t[c & 15]; c = (c >> 4) & 0xfff; c = c ^ x ^ t[(b >> 4) & 15]; }
  return c;
}
function encodeFit(samples, pauses, tzMin = 0) {
  const out = [], EPOCH = 631065600, ts = ms => Math.round(ms / 1000) - EPOCH, semi = x => Math.round(x * 2147483648 / 180);
  const le = (v, n) => { for (let i = 0; i < n; i++) out.push(Math.floor(v / 2 ** (8 * i)) & 255); };
  const defs = {};
  const msg = (local, global, fields) => { // fields: [número, tipo, valor]
    if (!defs[local]) { defs[local] = 1; out.push(0x40 | local, 0, 0); le(global, 2); out.push(fields.length); for (const [num, t] of fields) out.push(num, T[t][1], T[t][0]); }
    out.push(local);
    for (const [, t, v] of fields) { const n = T[t][1]; let x = v == null || !Number.isFinite(v) ? INV[t] : Math.round(v); if (x < 0) x += 2 ** (8 * n); le(x, n); }
  };
  const indoor = samples[0].lat == null, SUB = indoor ? 6 : 58;
  const S = summarize(samples), t0 = ts(S.start), t1 = ts(S.end) + 1, el = (t1 - t0) * 1000;
  msg(0, 0, [[0, 'enum', 4], [1, 'u16', 255], [2, 'u16', 1], [3, 'u32', 0xffffffff], [4, 'u32', t0]]);
  const ev = (ms, type) => msg(1, 21, [[253, 'u32', ts(ms)], [0, 'enum', 0], [1, 'enum', type]]);
  ev(S.start, 0);
  const P = (pauses || []).slice(); let last = -1; const d0 = samples[0].o ? samples[0].o.d : 0;
  for (const s of samples) {
    while (P.length && P[0][1] != null && P[0][1] <= s.t) { const [a, b] = P.shift(); if (a >= S.start) { ev(a, 4); ev(b, 0); } }
    const t = ts(s.t); if (t <= last) continue; last = t;
    msg(2, 20, [[253, 'u32', t], ...(indoor ? [] : [[0, 's32', semi(s.lat)], [1, 's32', semi(s.lon)], [2, 'u16', (s.e + 500) * 5]]), [5, 'u32', (s.d - d0) * 100],
      [6, 'u16', s.v * 1000], [7, 'u16', s.p], [3, 'u8', s.h], [4, 'u8', s.c], [9, 's16', s.g * 100]]);
  }
  ev(t1 * 1000 + EPOCH * 1000, 4);
  const tm = S.time * 1000;
  const laps = []; for (const s of samples) { const l = laps[laps.length - 1]; if (l && l[0].b === s.b) l.push(s); else laps.push([s]); }
  let prev = null;
  laps.forEach((l, i) => {
    const L = summarize(l), from = i ? ts(l[0].t) : t0, to = i < laps.length - 1 ? ts(laps[i + 1][0].t) : t1, dist = L.dist - (prev ? prev.d : 0), n = l.length; prev = l[n - 1];
    msg(3, 19, [[254, 'u16', i], [253, 'u32', to], [0, 'enum', 9], [1, 'enum', 1], [2, 'u32', from], [7, 'u32', (to - from) * 1000], [8, 'u32', n * 1000], [9, 'u32', dist * 100], [11, 'u16', L.kcal],
      [13, 'u16', dist / n * 1000], [14, 'u16', L.maxV * 1000], [15, 'u8', L.avgH], [16, 'u8', L.maxH || null], [17, 'u8', L.avgC], [18, 'u8', L.maxC || null],
      [19, 'u16', L.avgP], [20, 'u16', L.maxP], [21, 'u16', laps.length > 1 ? 0 : S.up], [22, 'u16', laps.length > 1 ? 0 : S.down], [24, 'enum', i < laps.length - 1 ? 1 : 7], [25, 'enum', 2], [39, 'enum', SUB]]);
  });
  msg(4, 18, [[253, 'u32', t1], [0, 'enum', 8], [1, 'enum', 1], [2, 'u32', t0], [5, 'enum', 2], [6, 'enum', SUB], [7, 'u32', el], [8, 'u32', tm], [9, 'u32', S.dist * 100],
    [11, 'u16', S.kcal], [14, 'u16', S.avgV * 1000], [15, 'u16', S.maxV * 1000], [16, 'u8', S.avgH], [17, 'u8', S.maxH || null], [18, 'u8', S.avgC], [19, 'u8', S.maxC || null],
    [20, 'u16', S.avgP], [21, 'u16', S.maxP], [22, 'u16', S.up], [23, 'u16', S.down], [25, 'u16', 0], [26, 'u16', laps.length], [28, 'enum', 0], [34, 'u16', S.np], [48, 'u32', S.work]]);
  msg(5, 34, [[253, 'u32', t1], [0, 'u32', tm], [1, 'u16', 1], [2, 'enum', 0], [3, 'enum', 26], [4, 'enum', 1], [5, 'u32', t1 + tzMin * 60]]);
  const h = new DataView(new ArrayBuffer(14)); h.setUint8(0, 14); h.setUint8(1, 0x10); h.setUint16(2, 2132, true); h.setUint32(4, out.length, true);
  [46, 70, 73, 84].forEach((c, i) => h.setUint8(8 + i, c));
  const head = new Uint8Array(h.buffer); h.setUint16(12, fitCrc(head.subarray(0, 12)), true);
  const file = new Uint8Array(14 + out.length + 2); file.set(head); file.set(out, 14);
  const c = fitCrc(file.subarray(0, 14 + out.length)); file[file.length - 2] = c & 255; file[file.length - 1] = c >> 8;
  return file;
}

/* ---------- Archivo TCX ----------
   Es el que se sube a Strava: a diferencia del FIT, lleva escrito el nombre de la aplicación (Creator). */
const CREATOR = 'Cota by ibarreral';
function encodeTcx(samples, name = CREATOR) {
  const x = t => String(t).replace(/[&<>]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[m])), iso = ms => new Date(Math.round(ms / 1000) * 1000).toISOString().replace('.000', ''), d0 = samples[0].o ? samples[0].o.d : 0;
  const laps = []; for (const q of samples) { const l = laps[laps.length - 1]; if (l && l[0].b === q.b) l.push(q); else laps.push([q]); }
  const bpm = (tag, h) => h ? `<${tag}><Value>${Math.round(h)}</Value></${tag}>` : ''; let end = d0, last = 0, out = '';
  laps.forEach((l, i) => {
    const L = summarize(l); let pts = '', prev = 0;
    for (const q of l) {
      const t = Math.round(q.t / 1000); if (t <= last) continue; last = t; if (prev && t - prev > 3) pts += '</Track><Track>'; prev = t; // una pausa abre otro tramo
      pts += `<Trackpoint><Time>${iso(q.t)}</Time>${q.lat == null ? '' : `<Position><LatitudeDegrees>${q.lat.toFixed(7)}</LatitudeDegrees><LongitudeDegrees>${q.lon.toFixed(7)}</LongitudeDegrees></Position><AltitudeMeters>${q.e.toFixed(1)}</AltitudeMeters>`}<DistanceMeters>${(q.d - d0).toFixed(2)}</DistanceMeters>${bpm('HeartRateBpm', q.h)}${q.c == null ? '' : `<Cadence>${Math.min(254, q.c)}</Cadence>`}<Extensions><TPX xmlns="http://www.garmin.com/xmlschemas/ActivityExtension/v2"><Speed>${q.v.toFixed(3)}</Speed><Watts>${q.p}</Watts></TPX></Extensions></Trackpoint>`;
    }
    const dist = l[l.length - 1].d - end; end = l[l.length - 1].d;
    out += `<Lap StartTime="${iso(l[0].t)}"><TotalTimeSeconds>${l.length}</TotalTimeSeconds><DistanceMeters>${dist.toFixed(2)}</DistanceMeters><MaximumSpeed>${L.maxV.toFixed(3)}</MaximumSpeed><Calories>${L.kcal}</Calories>${bpm('AverageHeartRateBpm', L.avgH)}${bpm('MaximumHeartRateBpm', L.maxH)}<Intensity>Active</Intensity>${L.avgC ? `<Cadence>${Math.round(L.avgC)}</Cadence>` : ''}<TriggerMethod>Manual</TriggerMethod><Track>${pts}</Track></Lap>\n`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Activities><Activity Sport="Biking"><Id>${iso(samples[0].t)}</Id>\n${out}<Creator xsi:type="Device_t"><Name>${x(name)}</Name><UnitId>0</UnitId><ProductID>0</ProductID><Version><VersionMajor>1</VersionMajor><VersionMinor>0</VersionMinor></Version></Creator></Activity></Activities></TrainingCenterDatabase>\n`;
}

/* ---------- Motor de la sesión ---------- */
class Ride {
  constructor(route, cfg) {
    Object.assign(this, { route, cfg, state: 'ready', d: 0, v: 0, samples: [], pauses: [], sentGrade: 0, o: { d: 0, up: 0, down: 0 }, idle: 0, acc: 0, last: 0, auto: false });
  }
  from(d) { this.d = clamp(d, 0, this.route.total - 100); const q = this.route.at(this.d); this.o = { d: this.d, up: q.up, down: q.down }; }
  start(now) { this.state = 'riding'; this.last = now; this.auto = true; this.idle = 99; }
  pause(now) { if (this.state !== 'riding') return; this.state = 'paused'; this.v = 0; this._open(now); }
  resume(now) { if (this.state !== 'paused') return; this.state = 'riding'; this.last = now; this.auto = true; this.idle = 99; }
  _open(now) { const p = this.pauses[this.pauses.length - 1]; if (this.samples.length && !(p && p[1] == null)) this.pauses.push([now, null]); }
  _close(now) { const p = this.pauses[this.pauses.length - 1]; if (p && p[1] == null) p[1] = now; }
  /* Avanza hasta `now` (ms) con la última lectura {p, c, h}. */
  tick(now, r) {
    if (this.state !== 'riding') return;
    let dt = (now - this.last) / 1000; this.last = now;
    if (dt <= 0) return;
    if (dt > 10) { this._open(now - dt * 1000); this.auto = true; this.idle = 99; this.v = 0; return; } // el equipo estuvo suspendido
    dt *= this.cfg.warp || 1;
    for (; dt > 0 && this.state === 'riding'; dt -= 1) this._step(now, r, Math.min(1, dt)); // pasos de 1 s como máximo
  }
  _step(now, r, dt) {
    const pedalling = r.p > 0 || r.c > 0;
    if (this.auto) { if (!pedalling) return; this.auto = false; this.idle = 0; this._close(now); }
    const mass = this.cfg.rider + this.cfg.bike;
    // sin pedalear, para en unos segundos, salvo que se haya elegido seguir rodando con la inercia
    this.v = pedalling || this.cfg.coast ? stepSpeed(this.v, r.p, this.route.gradeAt(this.d), mass, dt) : Math.max(0, this.v - 2 * dt);
    this.d = Math.min(this.route.total, this.d + this.v * dt);
    this.idle = pedalling || (!this.flat && this.v > 0.3) ? 0 : this.idle + dt;
    this.acc += dt;
    while (this.acc >= 1) { this.acc -= 1; this._record(now, r); }
    if (this.d >= this.route.total) { this._record(now, r); this.state = 'done'; return; }
    if (this.idle > (this.flat || this.cfg.coast ? 3 : 1)) { this.auto = true; this.v = 0; this._open(now); }
  }
  _record(now, r) {
    const q = this.route.at(this.d), s = this.samples;
    // con simulación acelerada los tiempos avanzan segundo a segundo
    const t = this.cfg.sim && s.length ? s[s.length - 1].t + 1000 : now;
    s.push({ t, d: this.d, lat: q.lat, lon: q.lon, e: q.ele, g: q.grade, up: q.up, down: q.down, v: this.v, p: Math.round(r.p || 0), c: r.c == null ? null : Math.round(r.c), h: r.h == null ? null : r.h, ...this._extra() });
    if (s.length === 1) s[0].o = this.o;
  }
  _extra() { return {}; }
  /* Pendiente que debe simular la bici: anticipa un poco y cambia de forma progresiva. */
  bikeGrade(dt) {
    const moving = this.state === 'riding';
    const target = moving ? clamp(this.route.gradeAt(this.d + Math.max(3, this.v)) * this.cfg.difficulty / 100, -20, 20) : 0;
    const max = 2.5 * dt * (moving ? 1 : 2);
    this.sentGrade += clamp(target - this.sentGrade, -max, max);
    return Math.round(this.sentGrade * 10) / 10;
  }
}

/* Saltos dentro de un bloque: {pos: postura al empezar, sw: cambia cada sw segundos, so: segundos que ya llevaba en esa postura}.
   pieAt dice si en el segundo t del bloque toca ir de pie; pieSpans da los tramos de pie entre from y from + len; swIn, cuánto falta para el próximo cambio. */
const pieAt = (q, t) => !q ? false : !q.sw ? q.pos === 'pie' : (Math.floor((t + (q.so || 0)) / q.sw) % 2 === 1) !== (q.pos === 'pie');
function pieSpans(q, from = 0, len = q.s) {
  if (!q.sw) return q.pos === 'pie' ? [[0, len]] : []; const o = [], so = q.so || 0, end = from + len;
  for (let k = Math.floor((from + so) / q.sw); k * q.sw - so < end; k++) { const a = Math.max(from, k * q.sw - so), b = Math.min(end, (k + 1) * q.sw - so); if (b > a && pieAt(q, a)) o.push([a - from, b - from]); }
  return o;
}
const swIn = (q, t) => !q?.sw ? Infinity : q.sw - ((t + (q.so || 0)) % q.sw);
const pieTime = q => pieSpans(q).reduce((t, r) => t + r[1] - r[0], 0);

/* Entreno por potencia. `plan` es una lista de bloques {s: segundos, p: % del FTP}; sin plan, el entreno es libre. */
const FLAT = { total: Infinity, gradeAt: () => 0, at: () => ({ lat: null, lon: null, ele: null, up: 0, down: 0, grade: 0 }) };
class PowerRide extends Ride {
  constructor(plan, cfg) {
    super(FLAT, cfg); this.plan = plan; this.flat = true; this.el = 0; this.adj = plan ? 100 : cfg.pct || 60; this.ramp = 0; this.held = false;
    this.length = plan ? plan.reduce((t, b) => t + b.s, 0) : Infinity;
  }
  block() { // bloque actual, o null en el entreno libre
    if (!this.plan) return null; let a = 0;
    for (let i = 0; i < this.plan.length; i++) { const b = a + this.plan[i].s; if (this.el < b || i === this.plan.length - 1) return { i, start: a, end: b, p: this.plan[i].p, left: Math.max(0, b - this.el) }; a = b; }
  }
  /* Bloques por pulso ({hz: zona 1-5}): la bici ajusta los vatios poco a poco para que el pulso quede en la zona. */
  hrTarget() { const b = this.block(); if (!b || !this.plan[b.i].hz) return null; const z = HRZ[this.plan[b.i].hz - 1], m = this.cfg.fcMax || 185; return { lo: Math.round(z[1] * m / 100), hi: Math.round(z[2] * m / 100), bpm: Math.round((z[1] + z[2]) / 2 * m / 100 * this.adj / 100), z: this.plan[b.i].hz }; }
  pct() { const t = this.hrTarget(); if (t) { const i = this.block().i; if (this.hb !== i) { const start = this.cfg.ftp * HRZ[t.z - 1][3] / 100; this.hw = this.hb == null || !this.hw ? start : (this.hw + start) / 2; this.hb = i; } return clamp(this.hw / this.cfg.ftp * 100, 0, 250); } return clamp(this.plan ? this.block().p * this.adj / 100 : this.adj, 0, 250); }
  cadence() { const b = this.block(); return b && this.plan[b.i].c || 0; } // cadencia que pide el bloque, o 0
  watts() { return Math.round(clamp(this.cfg.ftp * this.pct() / 100, 0, 1500)); }
  adjust(n) { this.adj = clamp(this.adj + n, this.plan ? 50 : 20, this.plan ? 150 : 250); }
  skip() { if (!this.plan || this.state === 'ready') return; this.el = this.block().end; this._ftpTest(); if (this.el >= this.length) this.state = this.samples.length ? 'done' : this.state; }
  _step(now, r, dt) { super._step(now, r, dt); if (this.auto) return; this.el += dt; this.hrCtl(r, dt); this._ftpTest(); if (this.el >= this.length) this.state = 'done'; }
  /* Control por pulso: cada 4 s corrige como mucho 8 W según lo lejos que esté el pulso del objetivo. Sin pulso, mantiene los vatios. */
  hrCtl(r, dt) {
    const t = this.hrTarget(); if (!t) return; this.pct(); this.hacc = (this.hacc || 0) + dt; if (this.hacc < 4) return; this.hacc = 0;
    if (r.h == null || r.h < 40) return; const e = t.bpm - r.h; if (Math.abs(e) < 2) return;
    this.hw = clamp(this.hw + clamp(e * .9, -8, 8), this.cfg.ftp * .3, this.cfg.ftp * 1.3);
  }
  _extra() { const b = this.block(), t = this.hrTarget(); return { tg: this.watts(), b: b ? b.i : 0, ...(t ? { th: t.bpm } : {}) }; }
  /* Orden para la bici. Si bajas mucho la cadencia, suelta el freno y lo recupera poco a poco:
     así no se clava el pedal al volver. */
  /* Carga a mano (bloque con man): la bici queda en llano y la carga la pones con sus botones. */
  manual() { const b = this.block(); return !!(b && this.plan[b.i].man); }
  /* Test de 5 minutos (bloque con ftp5): al acabarlo, el FTP es el 85 % de tu media, y los bloques que quedan se calculan con él. */
  _ftpTest() {
    if (!this.plan || this.ftpT) return; const k = this.plan.findIndex(q => q.ftp5); if (k < 0) return; const b = this.block();
    if (b.i <= k && this.el < this.length) return; const s = this.samples.filter(q => q.b === k && q.p > 0); if (s.length < 60) return;
    const avg = s.reduce((t, q) => t + q.p, 0) / s.length, ftp = Math.round(avg * .85);
    this.ftpT = { avg: Math.round(avg), ftp, was: this.cfg.ftp, s: s.length }; if (ftp >= 60) this.cfg.ftp = ftp;
  }
  command(dt, cad) {
    const on = this.state === 'riding' && !this.auto;
    if (this.manual() && !this.ease) { this.held = true; this.ramp = 1; return { k: 'g', v: 0 }; }
    /* «Soltar carga»: pendiente cuesta abajo hasta que vuelves a estar cerca de la cadencia que toca; luego el freno vuelve poco a poco */
    if (this.ease) { if (cad >= this.easeTo) { this.ease = false; this.held = true; this.ramp = 0.5; } else return { k: 'g', v: -4 }; }
    if (!on || cad < 40) this.held = false; else if (cad >= 50) this.held = true;
    if (!this.held) { this.ramp = 0.5; return { k: 'g', v: 0 }; }
    this.ramp = Math.min(1, this.ramp + dt / 10);
    return { k: 'w', v: Math.round(this.watts() * this.ramp) };
  }
}

/* ---------- Análisis ---------- */
/* Subidas de la ruta: tramos donde la pendiente gana al 2 %, de al menos 400 m, 30 m de desnivel y un 3 % de media. */
function climbs(rt) {
  const out = []; let i = 0;
  while (i < rt.n) {
    let s = 0, max = 0, a = i, b = i, j = i;
    for (; j < rt.n; j++) {
      s += (rt.grade[j] - 2) / 100 * rt.step;
      if (s <= 0 && max < 1) { s = 0; max = 0; a = b = j + 1; continue; }
      if (s > max) { max = s; b = j + 1; } else if (s < max - 12) break;
    }
    const len = (b - a) * rt.step, gain = rt.ele[b] - rt.ele[a], avg = len ? gain / len * 100 : 0;
    if (len >= 400 && gain >= 30 && avg >= 3) { const q = len * avg; out.push({ from: a * rt.step, to: b * rt.step, len, gain, avg, cat: q >= 80000 ? 'HC' : q >= 64000 ? '1.ª' : q >= 32000 ? '2.ª' : q >= 16000 ? '3.ª' : q >= 8000 ? '4.ª' : '' }); }
    i = Math.max(b, i + 1); if (j >= rt.n && b <= a) break;
  }
  return out;
}
function estimate(rt, watts, mass, from = 0) { let d = from, v = 0, t = 0; while (d < rt.total && t < 864e2) { v = stepSpeed(v, watts, rt.gradeAt(d), mass, 2); d += Math.max(v, .3) * 2; t += 2; } return t; }
function best(s, sec) { if (s.length < sec) return null; let q = 0, m = 0; for (let i = 0; i < s.length; i++) { q += s[i].p; if (i >= sec) q -= s[i - sec].p; if (i >= sec - 1) m = Math.max(m, q); } return m / sec; }
const ZONES = [['Recuperación', 56], ['Resistencia', 76], ['Tempo', 91], ['Umbral', 106], ['VO2 máx.', 121], ['Anaeróbica', Infinity]];
const zoneOf = pct => ZONES.findIndex(z => pct < z[1]);
function zoneTimes(s, ftp) { const z = ZONES.map(() => 0); for (const x of s) z[zoneOf(x.p / ftp * 100)]++; return z; }
/* Carga de entrenamiento: 100 equivale a una hora al FTP. */
const load = (sum, ftp) => ftp ? sum.time / 3600 * (sum.np / ftp) ** 2 * 100 : 0;
/* Segundos que tardó una marca anterior en llegar a la distancia d, o null si no llegó. */
function timeAt(s, d) { if (!s.length || d > s[s.length - 1].d || d < s[0].d) return null; let a = 0, b = s.length - 1; while (a < b) { const m = (a + b) >> 1; if (s[m].d < d) a = m + 1; else b = m; } const p = s[a - 1], q = s[a]; return a && q.d > p.d ? a + (d - p.d) / (q.d - p.d) : a + 1; }


/* ---------- Pulso ---------- */
/* Zonas de pulso en % del pulso máximo: nombre, desde, hasta, y el % del FTP con el que se empieza en un bloque de esa zona */
const HRZ = [['Z1 Recuperación', 50, 60, 50], ['Z2 Fondo', 60, 70, 65], ['Z3 Tempo', 70, 80, 80], ['Z4 Umbral', 80, 90, 93], ['Z5 Máximo', 90, 100, 108]];
const hrZoneOf = (h, max) => { const q = h / max * 100; for (let i = HRZ.length - 1; i >= 0; i--) if (q >= HRZ[i][1]) return i + 1; return 0; };
function hrZoneTimes(s, max) { const z = [0, 0, 0, 0, 0, 0]; for (const x of s) if (x.h) z[hrZoneOf(x.h, max)]++; return z; }

/* ---------- FTP estimado sin test ----------
   Con potencia: el 95 % de los mejores 20 minutos o el 88 % de los mejores 8.
   Con pulso: en los bloques constantes de 6 minutos o más, la potencia que darías a tu pulso de umbral (90 % del máximo).
   Devuelve { w, how } o null. */
function ftpGuess(s, o = {}) {
  if (!s || s.length < 600) return null; const out = [];
  const b20 = best(s, 1200), b8 = best(s, 480);
  if (b20) out.push({ w: b20 * .95, how: 'tus mejores 20 minutos' }); if (b8) out.push({ w: b8 * .88, how: 'tus mejores 8 minutos' });
  const max = o.fcMax, rest = o.fcRep || 55;
  if (max && o.ftp) {
    const lt = max * .9; let i = 0;
    while (i < s.length) { // tramos de potencia constante
      let j = i; while (j + 1 < s.length && Math.abs((s[j + 1].tg ?? s[j + 1].p) - (s[i].tg ?? s[i].p)) < 6) j++;
      const len = j - i + 1;
      if (len >= 360) { const w = s.slice(i + 60, j + 1), P = w.reduce((t, x) => t + x.p, 0) / w.length, H = s.slice(j - 120, j + 1).filter(x => x.h).map(x => x.h);
        if (H.length > 100 && P >= o.ftp * .72) { const h = H.reduce((t, x) => t + x, 0) / H.length; if (h > rest + 20 && h < lt + 8) out.push({ w: P * (lt - rest) / (h - rest), how: 'tu pulso en los bloques largos', hr: true }); } }
      i = j + 1;
    }
  }
  if (!out.length) return null; const pw = out.filter(x => !x.hr), hr = out.filter(x => x.hr);
  const a = pw.length ? pw.reduce((m, x) => x.w > m.w ? x : m) : null, b = hr.length ? { w: Math.min(hr.reduce((t, x) => t + x.w, 0) / hr.length, o.ftp * 1.08), how: hr[0].how, hr: true } : null; // por pulso, como mucho un 8 % más cada vez
  const r = !a ? b : !b ? a : b.w > a.w ? b : a; return { w: Math.round(r.w), how: r.how, hr: !!r.hr };
}

/* ---------- Puertos, ranking y rivales ---------- */
/* Huella de una ruta: el mismo GPX subido por dos personas da la misma clave, así comparten ranking. */
function routeKey(pts) {
  const D = [0]; for (let i = 1; i < pts.length; i++) D.push(D[i - 1] + haversine(pts[i - 1], pts[i])); const total = D[D.length - 1]; let j = 0, s = String(Math.round(total / 100));
  for (let k = 0; k <= 20; k++) { const d = total * k / 20; while (j < D.length - 2 && D[j + 1] < d) j++; s += '|' + pts[j][0].toFixed(3) + ',' + pts[j][1].toFixed(3); }
  let h1 = 0x811c9dc5, h2 = 0x01000193; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 ^ c, 2246822519) >>> 0; }
  return 'g' + h1.toString(36) + h2.toString(36);
}
/* Puertos oficiales de una ruta: siempre con el suavizado medio, para que todos compitan en los mismos tramos */
function officialClimbs(pts) { const rt = buildRoute(pts, { smooth: 'media', maxGrade: 20 }); return { total: rt.total, climbs: climbs(rt).map(c => ({ ...c, key: Math.round(c.from / 100) + '-' + Math.round(c.to / 100) })) }; }
/* Tiempo y potencia media en un tramo [a, b] de la ruta, si el entreno lo recorrió entero desde antes de a */
function segTime(s, a, b) {
  if (!s.length || (s[0].o?.d ?? s[0].d) > a + 25 || s[s.length - 1].d < b - 5) return null;
  const t1 = a <= s[0].d ? 0 : timeAt(s, a), t2 = timeAt(s, Math.min(b, s[s.length - 1].d)); if (t1 == null || t2 == null || t2 <= t1) return null;
  const w = s.slice(Math.floor(t1), Math.ceil(t2)); return { t: Math.round((t2 - t1) * 10) / 10, w: w.length ? Math.round(w.reduce((x, q) => x + q.p, 0) / w.length) : 0 };
}
/* Marca para rodar contra ella: segundos en cada tramo de 50 m desde la salida */
function ghostOf(s, total, step = 50) { if (!s.length || (s[0].o?.d ?? 0) > 25) return null; const o = []; for (let d = 0; d <= Math.min(total, s[s.length - 1].d); d += step) { const t = d <= s[0].d ? 0 : timeAt(s, d); if (t == null) break; o.push(Math.round(t * 10)); } return o.length > 1 ? o : null; }
/* Y al revés: de esa marca, una muestra por segundo con la distancia, como un entreno guardado */
function ghostSamples(g, step = 50) { const o = []; let k = 0; const T = g[g.length - 1] / 10; for (let t = 1; t <= T; t++) { while (k < g.length - 2 && g[k + 1] / 10 < t) k++; const a = g[k] / 10, b = g[k + 1] / 10; o.push({ d: (k + (b > a ? clamp((t - a) / (b - a), 0, 1) : 1)) * step }); } return o; }
const api = { pieAt, pieSpans, swIn, pieTime, HRZ, hrZoneOf, hrZoneTimes, ftpGuess, routeKey, officialClimbs, segTime, ghostOf, ghostSamples, RINGS, CASS, fixDrive, gearOf, learnGear, gearView, gearFor, decodeLine, legPoints, climbs, estimate, best, ZONES, zoneOf, zoneTimes, load, timeAt, PowerRide, ftmsPower, clamp, haversine, parseGpx, buildRoute, stepSpeed, parseBikeData, parseHr, stages, ftmsSim, summarize, encodeFit, encodeTcx, Ride };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof self !== 'undefined' ? self : globalThis);
