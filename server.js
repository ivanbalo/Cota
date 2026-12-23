/* Servidor de Cota: cuentas de usuario, ajustes y conexión con Strava. Necesita Node 18 o posterior; no instala nada.
   Sin configurar, solo acepta conexiones de este mismo ordenador. Con COTA_URL funciona en internet (ver DESPLEGAR.md).
   Contraseña olvidada:  node server.js --nueva-clave correo@ejemplo.com */
'use strict';
const os = require('os'), { spawn } = require('child_process');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
/* cota.env: líneas NOMBRE=valor. Mandan las variables del sistema, si existen. */
try { for (const l of fs.readFileSync(path.join(__dirname, 'cota.env'), 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(l); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); } } catch {}
const mail = require('./correo.js');
const PORT = Number(process.env.PORT) || 8020;
/* Modo web: COTA_URL es la dirección pública. El Bluetooth del navegador solo funciona con https. */
/* Modo casa (--casa o COTA_CASA=1): cualquier aparato de la red local entra en la aplicación. Rechaza lo que venga de internet, aunque el router tenga el puerto abierto. */
const CASA = process.argv.includes('--casa') || process.env.COTA_CASA === '1';
let BASE = null; if (process.env.COTA_URL && !CASA) { try { BASE = new URL(process.env.COTA_URL); } catch {} if (!BASE || (BASE.protocol !== 'https:' && BASE.hostname !== 'localhost')) { console.error('COTA_URL debe ser una dirección completa con https, por ejemplo https://cota.midominio.com'); process.exit(1); } }
const WEB = !!BASE, MULTI = WEB || CASA, HOST = process.env.COTA_HOST || (MULTI ? '0.0.0.0' : '127.0.0.1'), SEC = WEB && BASE.protocol === 'https:' ? '; Secure' : '';
const INVITE = process.env.COTA_INVITACION || '', QUOTA = (Number(process.env.COTA_LIMITE_MB) || 500) * 1e6;
const STRAVA = process.env.STRAVA_BASE || 'https://www.strava.com';
const SPOT_ACC = process.env.SPOTIFY_ACCOUNTS || 'https://accounts.spotify.com', SPOT_API = process.env.SPOTIFY_API || 'https://api.spotify.com';
const DIR = process.env.COTA_DATA || path.join(__dirname, 'datos'), DATA = path.join(DIR, 'usuarios.json');
const OLD = path.join(process.env.COTA_DATA || __dirname, 'strava.json'); // versión anterior, sin cuentas
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/core.js': ['core.js', 'text/javascript; charset=utf-8'], '/ruta-ejemplo.js': ['ruta-ejemplo.js', 'text/javascript; charset=utf-8'],
  '/leaflet.js': ['leaflet/leaflet.js', 'text/javascript; charset=utf-8'], '/leaflet.css': ['leaflet/leaflet.css', 'text/css; charset=utf-8'] };
FILES['/manual'] = ['manual.html', 'text/html; charset=utf-8']; FILES['/technogym'] = ['technogym.html', 'text/html; charset=utf-8']; FILES['/vuelo'] = ['vuelo.html', 'text/html; charset=utf-8'];
for (const f of ['maplibre-gl.js', 'maplibre-gl.css']) FILES['/maplibre/' + f] = ['maplibre/' + f, f.endsWith('js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8'];
for (const f of ['app.js', 'music.js', 'app.css', 'rutas-asturias.js', 'zonas.js', 'mapa.js', 'planes.js', 'vuelo.js', 'spotify.js', 'imagen.js', 'sw.js']) FILES['/' + f] = [f, (f.endsWith('js') ? 'text/javascript' : 'text/css') + '; charset=utf-8'];
for (const f of ['barlow-latin-400-normal', 'barlow-latin-500-normal', 'barlow-latin-600-normal', 'barlow-condensed-latin-600-normal', 'barlow-condensed-latin-700-normal']) FILES[`/fuentes/${f}.woff2`] = [`fuentes/${f}.woff2`, 'font/woff2'];
for (const f of ['icono-180.png', 'icono-192.png', 'icono-512.png']) FILES['/' + f] = ['iconos/' + f, 'image/png'];
FILES['/manifest.webmanifest'] = ['manifest.webmanifest', 'application/manifest+json; charset=utf-8'];
const STORES = ['routes', 'rides', 'plans'];
let CATALOGO = null; // se crea al arrancar, más abajo
const TRAZA = process.env.COTA_TRAZADO || 'https://valhalla1.openstreetmap.de/route?json=', LUGAR = process.env.COTA_LUGARES || 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=es&q=';
const VERSION = '39';
const states = new Map(), DAY = 864e5;
class Fail extends Error { constructor(code, msg) { super(msg); this.code = code; } }
/* Límite de intentos por ventana de tiempo. Detrás de un proxy, la dirección real es la última de X-Forwarded-For. */
const hits = new Map(), hit = (key, max, ms, msg = 'Demasiados intentos. Espera unos minutos.') => { const now = Date.now(), h = hits.get(key); if (!h || now > h.end) { hits.set(key, { n: 1, end: now + ms }); return; } if (++h.n > max) throw new Fail(429, msg); };
setInterval(() => { const now = Date.now(); for (const m of [hits, pend]) for (const [k, v] of m) if (now > v.end) m.delete(k); for (const [k, v] of states) if (now - v.t > 6e5) states.delete(k); }, 6e4).unref();
const ipOf = req => (WEB && process.env.COTA_PROXY !== 'no' && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress || '';

/* ---------- Datos: se guardan cifradas las contraseñas (scrypt), nunca en claro ---------- */
let D = { users: [], sessions: {} };
if (fs.existsSync(DATA)) try { D = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch { console.error(`No se puede leer ${DATA}. Cópialo a otro sitio antes de continuar para no perder las cuentas.`); process.exit(1); }
function save() { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); const t = DATA + '.tmp'; fs.writeFileSync(t, JSON.stringify(D, null, 2), { mode: 0o600 }); fs.renameSync(t, DATA); }
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const scrypt = (pw, salt) => new Promise((ok, ko) => crypto.scrypt(pw.normalize('NFKC'), salt, 64, (e, k) => e ? ko(e) : ok(k)));
async function setPassword(u, pw) { u.salt = crypto.randomBytes(16).toString('hex'); u.hash = (await scrypt(pw, u.salt)).toString('hex'); }
const checkPw = pw => { if (typeof pw !== 'string' || pw.length < 8 || pw.length > 200) throw new Fail(400, 'La contraseña debe tener al menos 8 caracteres.'); return pw; };
const normMail = m => { m = String(m || '').trim().toLowerCase(); if (!/^[^\s@<>()\[\]\\,;:"]+@[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(m) || m.length > 200) throw new Fail(400, 'Escribe un correo válido.'); return m; };

const send = (res, code, obj, h = {}) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h }); res.end(JSON.stringify(obj)); };
const redirect = (res, to) => { res.writeHead(302, { location: to, 'cache-control': 'no-store' }); res.end(); };
function body(req, max) {
  return new Promise((ok, ko) => {
    const parts = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > max) { ko(new Fail(413, 'Archivo demasiado grande.')); req.destroy(); } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts))); req.on('error', ko);
  });
}
const json = async (req, max = 2e4) => { try { return JSON.parse((await body(req, max)).toString() || '{}') || {}; } catch (e) { if (e instanceof Fail) throw e; throw new Fail(400, 'Datos no válidos.'); } };

/* ---------- Sesiones ---------- */
const cookieOf = req => (/(?:^|;\s*)cota=([0-9a-f]{64})/.exec(req.headers.cookie || '') || [])[1];
function userOf(req) { const c = cookieOf(req), s = c && D.sessions[sha(c)]; return s && s.exp > Date.now() ? D.users.find(u => u.id === s.user) : null; }
function open(user) {
  const t = crypto.randomBytes(32).toString('hex'); for (const k in D.sessions) if (D.sessions[k].exp < Date.now()) delete D.sessions[k];
  D.sessions[sha(t)] = { user: user.id, exp: Date.now() + 90 * DAY }; save();
  return { 'set-cookie': `cota=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${90 * 86400}${SEC}` };
}
/* Planes preparados para una cuenta concreta (carpeta semillas, con el nombre de la huella SHA-256 de su correo).
   Se ponen una sola vez en esa cuenta y nadie más los ve. */
const SEEDS = new Map(); try { for (const f of fs.readdirSync(path.join(__dirname, 'semillas'))) if (/^[0-9a-f]{64}\.json$/.test(f)) SEEDS.set(f.slice(0, 64), JSON.parse(fs.readFileSync(path.join(__dirname, 'semillas', f), 'utf8'))); } catch {}
const activeProgram = u => { const s = u.settings || {}; return (s.programs || []).find(p => p.id === s.progActive) || s.program || null; };
function plantPacks(u, sd) { // paquetes de entrenamientos: van a «Entrenar por potencia» de esa cuenta, cada paquete una sola vez
  for (const k of sd?.packs || []) {
    if ((u.seeds || []).includes(k.id)) continue;
    try { fs.mkdirSync(dirOf(u, 'plans'), { recursive: true, mode: 0o700 }); for (const p of k.plans) { const f = path.join(dirOf(u, 'plans'), p.id + '.json'); if (!fs.existsSync(f)) { fs.writeFileSync(f + '.tmp', JSON.stringify(p), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); } } } catch (e) { console.error('Entrenamientos preparados:', e.message); continue; }
    u.seeds = [...(u.seeds || []), k.id]; save(); console.log('Entrenamientos preparados añadidos a una cuenta:', k.id);
  }
}
function plantPrograms(u, sd) { // planes de más (programs): se añaden a «Mis planes» una sola vez, sin cambiar «Tu plan»
  for (const k of sd?.programs || []) {
    if (!k?.id || (u.seeds || []).includes(k.id)) continue; u.settings ||= {};
    const p = { id: 'semilla-' + k.id, ...JSON.parse(JSON.stringify(k.program)) }, L = u.settings.programs || [];
    const old = k.replaces && L.find(x => x.id === 'semilla-' + k.replaces); // una versión anterior del mismo plan: se actualiza conservando lo hecho y las fechas
    if (old) for (const x of p.s) { const o = (old.s || []).find(y => y.w === x.w && !y.x) ; if (o) for (const f of ['date', 'done', 'moved']) if (o[f] !== undefined) x[f] = o[f]; }
    u.settings.programs = [...L.filter(x => x.id !== p.id && x !== old), p];
    if (!u.settings.progActive || (old && u.settings.progActive === old.id)) u.settings.progActive = p.id;
    u.seeds = [...(u.seeds || []), k.id]; save(); console.log('Plan preparado añadido a una cuenta:', k.id);
  }
}
function plantSeeds(u) {
  const sd = SEEDS.size && u?.email && SEEDS.get(crypto.createHash('sha256').update(String(u.email).trim().toLowerCase()).digest('hex'));
  plantPacks(u, sd); if (sd && !(u.seeds || []).includes(sd.id)) plantMain(u, sd); plantPrograms(u, sd); // el plan principal primero: es «Tu plan»
}
function plantMain(u, sd) {
  u.settings ||= {}; if (sd.program) { const p = { id: 'semilla-' + sd.id, ...JSON.parse(JSON.stringify(sd.program)) }; u.settings.programs = [...(u.settings.programs || []).filter(x => x.id !== p.id), p]; u.settings.progActive = p.id; }
  u.seeds = [...(u.seeds || []), sd.id]; save(); console.log('Plan preparado añadido a una cuenta:', sd.id);
}
const pub = u => (plantSeeds(u), { id: u.id, email: u.email, name: alias(u), color: colorOf(u), first: D.users[0] === u, settings: u.settings || {}, strava: { configured: !!(u.strava?.clientId && u.strava?.clientSecret), connected: !!u.strava?.refresh, athlete: u.strava?.athlete || '', clientId: u.strava?.clientId || '', read: /read_all|activity:read/.test(u.strava?.scope || '') }, spotify: spotPub(u) });

/* ---------- Strava, con las claves de cada usuario ---------- */
async function token(u, params) {
  const r = await fetch(STRAVA + '/oauth/token', { method: 'POST', body: new URLSearchParams({ client_id: u.strava.clientId, client_secret: u.strava.clientSecret, ...params }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 400 || r.status === 401) throw new Fail(401, 'Strava ha rechazado las credenciales. Revisa el Client ID y el Client Secret y vuelve a conectar.'); throw new Fail(502, `Strava ha respondido con el error ${r.status}.`); }
  Object.assign(u.strava, { access: j.access_token, refresh: j.refresh_token, expires: j.expires_at }); if (j.athlete) { u.strava.athlete = [j.athlete.firstname, j.athlete.lastname].filter(Boolean).join(' '); if (j.athlete.id) u.strava.athleteId = String(j.athlete.id); }
  save(); return j.access_token;
}
async function strava(u, url, opt = {}) {
  if (!u.strava?.refresh) throw new Fail(401, 'Primero conecta tu cuenta de Strava.');
  const access = u.strava.expires - 300 > Date.now() / 1000 ? u.strava.access : await token(u, { grant_type: 'refresh_token', refresh_token: u.strava.refresh });
  const r = await fetch(STRAVA + '/api/v3' + url, { ...opt, headers: { authorization: 'Bearer ' + access } }), j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  if (r.status === 401) throw new Fail(401, 'Strava no acepta la sesión. Vuelve a conectar la cuenta y marca el permiso para subir actividades.');
  if (r.status === 402 || r.status === 403) throw new Fail(403, 'Strava no permite usar su API con esta cuenta. Desde junio de 2026 exige una suscripción activa. Puedes descargar el archivo FIT y subirlo a mano.');
  if (r.status === 429) throw new Fail(429, 'Strava ha recibido demasiadas peticiones. Espera 15 minutos y vuelve a intentarlo.');
  throw new Fail(502, j.error || j.message || `Strava ha respondido con el error ${r.status}.`);
}
async function upload(u, req) {
  const file = await body(req, 25e6);
  const kind = file.toString('latin1', 8, 12) === '.FIT' ? 'fit' : file.toString('utf8', 0, 400).includes('<TrainingCenterDatabase') ? 'tcx' : '';
  if (!kind) throw new Fail(400, 'El archivo de la actividad no es válido.');
  const h = k => { try { return decodeURIComponent(req.headers[k] || ''); } catch { return ''; } };
  const id = h('x-ride-id').replace(/[^\w-]/g, '') || String(Date.now()), indoor = h('x-ride-indoor') === '1';
  const f = new FormData();
  f.set('file', new Blob([file]), `cota-${id}.${kind}`); f.set('data_type', kind); f.set('external_id', `cota-${id}`);
  f.set('sport_type', indoor ? 'Ride' : 'VirtualRide'); if (indoor) f.set('trainer', '1');
  f.set('name', h('x-ride-name').slice(0, 200) || 'Entreno en rodillo');
  let q = await strava(u, '/uploads', { method: 'POST', body: f });
  for (let i = 0; i < 40 && !q.activity_id && !q.error; i++) { await new Promise(r => setTimeout(r, 1500)); q = await strava(u, '/uploads/' + q.id); }
  if (q.error) {
    const dup = /duplicate of.*?(\d{6,})/i.exec(q.error);
    if (dup) return { activityId: dup[1], duplicate: true };
    throw new Fail(422, 'Strava no ha podido procesar la actividad: ' + String(q.error).replace(/<[^>]*>/g, ''));
  }
  if (!q.activity_id) throw new Fail(504, 'Strava sigue procesando la actividad. Aparecerá en tu perfil en unos minutos.');
  return { activityId: String(q.activity_id) };
}

/* ---------- Rutas sin sesión ---------- */
const PUBLIC = {
  'GET /api/catalogo': (req, res) => send(res, 200, CATALOGO ? CATALOGO.status() : []),
  'GET /api/version': (req, res) => send(res, 200, { version: VERSION, web: MULTI, casa: CASA, mail: mail.ready(), invite: !!INVITE }),
  async 'POST /api/register'(req, res) {
    const j = await json(req), email = normMail(j.email), pw = checkPw(j.password), ip = ipOf(req); hit('reg ' + ip, 10, 36e5);
    if (INVITE && sha(String(j.invite || '').trim()) !== sha(INVITE)) throw new Fail(403, 'El código de invitación no es correcto.');
    const taken = D.users.some(u => u.email === email), p = { email }; await setPassword(p, pw);
    if (!mail.ready()) {
      if (WEB) throw new Fail(503, 'El registro está cerrado: falta configurar el correo en el servidor.');
      if (taken || D.users.some(u => u.email === email)) throw new Fail(409, 'Ya hay una cuenta con ese correo. Inicia sesión.'); const u = create(p); return send(res, 200, pub(u), open(u));
    }
    // si ya hay cuenta, se avisa solo a su dueño por correo y la respuesta es la misma
    await challenge(req, res, taken ? { kind: 'taken', email } : { kind: 'new', ...p }, taken ? () => mail.exists(email) : c => mail.verify(email, c), true);
  },
  async 'POST /api/forgot'(req, res) {
    const j = await json(req), email = normMail(j.email); hit('reg ' + ipOf(req), 10, 36e5); if (!mail.ready()) throw new Fail(503, WEB ? 'Falta configurar el correo en el servidor.' : 'Sin correo configurado, la contraseña se cambia desde la carpeta de Cota. Está explicado en LEEME.md.');
    const u = D.users.find(x => x.email === email); await challenge(req, res, { kind: 'reset', email, user: u?.id }, u ? c => mail.reset(email, c) : null, false);
  },
  async 'POST /api/verify'(req, res) {
    const j = await json(req); hit('ver ' + ipOf(req), 40, 6e5); const id = String(j.ticket || ''), p = pend.get(id), code = String(j.code || '').replace(/\D/g, '');
    if (!p || p.end < Date.now()) throw new Fail(410, 'El código ha caducado. Pide uno nuevo.');
    if (p.kind === 'reset') checkPw(j.password);
    if (++p.tries > 5) { pend.delete(id); throw new Fail(410, 'Demasiados intentos. Pide un código nuevo.'); }
    if (code.length !== 6 || sha(id + code) !== p.code || p.kind === 'taken' || (p.kind === 'reset' && !p.user)) throw new Fail(400, 'El código no es correcto. Revísalo y vuelve a escribirlo.');
    pend.delete(id);
    if (p.kind === 'new') { if (D.users.some(u => u.email === p.email)) throw new Fail(409, 'Ya hay una cuenta con ese correo. Inicia sesión.'); const u = create(p); return send(res, 200, pub(u), open(u)); }
    const u = D.users.find(x => x.id === p.user); if (!u) throw new Fail(410, 'Esa cuenta ya no existe.'); await setPassword(u, j.password); kick(u); send(res, 200, pub(u), open(u));
  },
  async 'POST /api/login'(req, res) {
    const j = await json(req), email = normMail(j.email), ip = ipOf(req), k1 = 'log ' + ip + ' ' + email; hit('log ' + ip, 40, 6e5); hit(k1, 5, 6e4, 'Demasiados intentos. Espera un minuto.');
    const u = D.users.find(x => x.email === email), k = await scrypt(String(j.password || '').slice(0, 200), u ? u.salt : 'nadie');
    if (!u || !crypto.timingSafeEqual(k, Buffer.from(u.hash, 'hex'))) throw new Fail(401, 'El correo o la contraseña no son correctos.');
    hits.delete(k1); send(res, 200, pub(u), open(u));
  }
};
/* Registros y cambios de contraseña pendientes de código. Cada petición tiene su propia clave (ticket), que solo conoce el navegador que la hizo. */
const pend = new Map();
async function challenge(req, res, p, post, wait) {
  hit('mail ' + p.email, 5, 36e5, 'Ya hemos enviado varios códigos a ese correo. Espera una hora.'); if (pend.size > 5000) throw new Fail(503, 'Hay demasiadas peticiones. Prueba más tarde.');
  const ticket = crypto.randomBytes(24).toString('hex'), code = String(crypto.randomInt(0, 1e6)).padStart(6, '0'), go = () => Promise.resolve(post?.(code));
  if (wait) try { await go(); } catch (e) { console.error('Correo: ' + e.message); throw new Fail(502, 'No se ha podido enviar el correo. Comprueba la dirección y prueba de nuevo.'); } else go().catch(e => console.error('Correo: ' + e.message));
  pend.set(ticket, { ...p, code: sha(ticket + code), tries: 0, end: Date.now() + 9e5 }); send(res, 200, { ticket });
}
function create(p) {
  const u = { id: crypto.randomBytes(8).toString('hex'), email: p.email, created: new Date().toISOString(), settings: { seenVer: +VERSION }, strava: {}, salt: p.salt, hash: p.hash };
  const adopt = !D.users.length && fs.existsSync(OLD); if (adopt) try { u.strava = JSON.parse(fs.readFileSync(OLD, 'utf8')); } catch {}
  D.users.push(u); save(); if (adopt && u.strava.clientId) fs.unlinkSync(OLD); return u; // ya está dentro de la cuenta
}
function kick(u) { for (const t of [D.sessions, D.tvs || {}]) for (const k in t) if (t[k].user === u.id) delete t[k]; save(); }
/* ---------- Copia en disco de rutas, entrenos y entrenamientos: datos/<cuenta>/<tipo>/<id>.json ---------- */
const dirOf = (u, st) => path.join(DIR, u.id, st), gone = u => path.join(DIR, u.id, 'borrados.json');
const writeFileGone = (u, l) => fs.writeFileSync(gone(u), JSON.stringify(l), { mode: 0o600 });
const readGone = u => { try { return JSON.parse(fs.readFileSync(gone(u), 'utf8')); } catch { return []; } };
const used = u => { let n = 0; for (const st of STORES) try { for (const f of fs.readdirSync(dirOf(u, st))) n += fs.statSync(path.join(dirOf(u, st), f)).size; } catch {} return n; };
/* Papelera: lo borrado se guarda 30 días en datos/<cuenta>/papelera/<tipo>/<id>.json y se puede recuperar */
const TRASH_DAYS = 30, trDir = (u, st) => path.join(DIR, u.id, 'papelera', st), trIdx = u => path.join(DIR, u.id, 'papelera', 'indice.json');
const readTr = u => { try { return JSON.parse(fs.readFileSync(trIdx(u), 'utf8')); } catch { return []; } };
const writeTr = (u, l) => { fs.mkdirSync(path.dirname(trIdx(u)), { recursive: true, mode: 0o700 }); fs.writeFileSync(trIdx(u), JSON.stringify(l), { mode: 0o600 }); };
function trPurge(u) { const now = Date.now(), l = readTr(u), keep = []; for (const x of l) { if (now - x.at > TRASH_DAYS * 864e5) fs.rmSync(path.join(trDir(u, x.st), x.id + '.json'), { force: true }); else keep.push(x); } if (keep.length !== l.length) writeTr(u, keep); return keep; }
function trLabel(st, j) { const s = j.samples; return { name: String(j.title || j.name || (st === 'rides' ? 'Entreno' : st === 'routes' ? 'Ruta' : 'Entrenamiento')).slice(0, 80), date: st === 'rides' && j.start ? j.start : null, km: st === 'rides' && s?.length ? Math.round((s[s.length - 1].d - (s[0].o?.d ?? 0)) / 100) / 10 : st === 'routes' && Array.isArray(j.pts) ? null : null, min: st === 'rides' && s?.length ? Math.round(s.length / 60) : st === 'plans' && Array.isArray(j.blocks) ? Math.round(j.blocks.reduce((a, b) => a + (b.s || 0), 0) / 60) : null }; }
function toTrash(u, st, id, buf) { // buf: lo que manda el navegador; si no, lo que hay en disco
  const f = path.join(dirOf(u, st), id + '.json'); let b = buf; if (!b && fs.existsSync(f)) b = fs.readFileSync(f); fs.rmSync(f, { force: true });
  fs.mkdirSync(path.join(DIR, u.id), { recursive: true, mode: 0o700 }); fs.writeFileSync(gone(u), JSON.stringify([...new Set([...readGone(u), id])].slice(-5000)), { mode: 0o600 });
  if (!b) return; let j; try { j = JSON.parse(b.toString()); } catch { return; } if (!j || j.id !== id) return;
  fs.mkdirSync(trDir(u, st), { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(trDir(u, st), id + '.json'), b, { mode: 0o600 });
  writeTr(u, [...trPurge(u).filter(x => !(x.st === st && x.id === id)), { st, id, at: Date.now(), ...trLabel(st, j) }].slice(-2000));
}
async function data(u, req, res, st, id) {
  const f = path.join(dirOf(u, st), id + '.json');
  if (req.method === 'GET') { if (!fs.existsSync(f)) throw new Fail(404, 'No encontrado.'); res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); return fs.createReadStream(f).pipe(res); }
  if (req.method === 'POST') {
    if (WEB && used(u) > QUOTA) throw new Fail(507, 'Tu cuenta ha llenado su espacio en el servidor.');
    const b = await body(req, 60e6); let j; try { j = JSON.parse(b.toString()); } catch { throw new Fail(400, 'Datos no válidos.'); } if (!j || j.id !== id) throw new Fail(400, 'Datos no válidos.');
    fs.mkdirSync(dirOf(u, st), { recursive: true, mode: 0o700 }); fs.writeFileSync(f + '.tmp', b, { mode: 0o600 }); fs.renameSync(f + '.tmp', f); return send(res, 200, { ok: true, t: Math.round(fs.statSync(f).mtimeMs) });
  }
  if (req.method === 'DELETE') { const b = req.headers['content-length'] > 0 ? await body(req, 60e6) : null; toTrash(u, st, id, b && b.length ? b : null); return send(res, 200, { ok: true }); }
  throw new Fail(405, 'No permitido.');
}
/* ---------- TV por wifi ----------
   Segundo servidor, apagado hasta que se activa en la aplicación. Se ve desde la red local, pero solo entrega la
   pantalla de TV y los datos del entreno en curso, y solo con el código de 4 cifras de la dirección. */
const TVP = Number(process.env.TV_PORT) || 8021, tv = { srv: null, bad: new Map(), hit: false, main: '' };
/* Cada canal es lo que ve una TV: uno para la red local y, en modo web, uno por cuenta. */
const chans = new Map(), chan = k => { if (!chans.has(k)) chans.set(k, { clients: new Set(), last: {}, owner: null }); return chans.get(k); }, mine = u => chan(MULTI ? u.id : 'lan');
/* Dirección de la red que sale a internet: suele ser la misma en la que está TV. No envía nada. */
const findMain = () => new Promise(ok => { const k = require('dgram').createSocket('udp4'), end = a => { try { k.close(); } catch {} tv.main = a || ''; ok(); }; k.on('error', () => end()); try { k.connect(53, '8.8.8.8', () => end(k.address().address)); } catch { end(); } });
const addresses = () => { const o = []; for (const [n, l] of Object.entries(os.networkInterfaces())) for (const a of l || []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal && !a.address.startsWith('169.254.')) o.push({ ip: a.address, w: (/vEthernet|WSL|Virtual|VMware|Hyper|Tailscale|utun|docker|br-/i.test(n) ? 10 : 0) + (a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2) }); for (const a of o) if (a.ip === tv.main && a.w < 10) a.w = -1; return o.sort((a, b) => a.w - b.w).map(a => a.ip); };
const casaHost = () => `${addresses()[0] || 'localhost'}:${PORT}`, pubHost = () => WEB ? BASE.host : casaHost();
const LAN = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/, isLan = ip => { ip = String(ip || '').replace(/^::ffff:/i, ''); return ip === '::1' || LAN.test(ip) || /^f[cde]/i.test(ip); };
/* En casa valen las direcciones IP privadas y el nombre del ordenador; nunca un dominio de fuera, que podría apuntar aquí con engaño. */
const casaOk = host => { try { const u = new URL('http://' + host), h = u.hostname.toLowerCase(), me = os.hostname().toLowerCase().replace(/\.local$/, ''); return (u.port || '80') === String(PORT) && (h === 'localhost' || (/^[\d.]+$/.test(h) && isLan(h)) || h === me || h === me + '.local'); } catch { return false; } };
const tvInfo = u => MULTI ? { web: true, on: true, urls: [pubHost() + '/tv'], clients: mine(u).clients.size, tvs: Object.values(D.tvs || {}).filter(t => t.user === u.id).length } : ({ on: !!tv.srv, urls: tv.srv ? addresses().slice(0, 3).map(i => `http://${i}:${TVP}/${D.tv.code}`) : [], hit: tv.hit, clients: chan('lan').clients.size });
const emit = (c, type, data) => c.write(`event: ${type}\ndata: ${data}\n\n`);
function tvHandler(req, res) {
  const deny = (n, t) => { res.writeHead(n, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<meta charset="utf-8"><body style="background:#000;color:#fff;font:5vw sans-serif;padding:10vw">${t}`); };
  if (req.method !== 'GET' || !/^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(req.headers.host || '')) return deny(403, 'No permitido.');
  const u = new URL(req.url, 'http://tv'), p = u.pathname, ip = req.socket.remoteAddress; if (!addresses().some(a => ip.endsWith(a)) && !ip.endsWith('127.0.0.1')) tv.hit = true;
  if (/^\/(leaflet\.(js|css)|fuentes\/[\w-]+\.woff2)$/.test(p) && Object.hasOwn(FILES, p)) { res.writeHead(200, { 'content-type': FILES[p][1], 'cache-control': 'max-age=86400' }); return res.end(fs.readFileSync(path.join(__dirname, FILES[p][0]))); }
  if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
  const b = tv.bad.get(ip) || { n: 0, t: 0 }; if (b.n >= 10 && Date.now() - b.t < 6e5) return deny(429, 'Demasiados intentos. Espera 10 minutos.');
  if ((p === '/events' ? u.searchParams.get('c') : p.slice(1)) !== D.tv.code) { if (p !== '/') tv.bad.set(ip, { n: Date.now() - b.t < 6e5 ? b.n + 1 : 1, t: Date.now() }); return deny(403, 'Falta el código o no es correcto. Copia la dirección completa que sale en Cota.'); }
  if (p !== '/events') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(fs.readFileSync(path.join(__dirname, 'tv.html'))); }
  listen(req, res, chan('lan'));
}
function stream(req, res) { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no', 'access-control-allow-origin': '*' }); res.write('retry: 1500\n\n'); req.socket.setNoDelay(true); emit(res, 'version', JSON.stringify(VERSION)); } // si cambia, TV se recarga sola
function listen(req, res, ch) { stream(req, res); ch.clients.add(res); res.on('close', () => ch.clients.delete(res)); for (const k of ['route', 'state', 'blocks']) if (ch.last[k]) emit(res, k, ch.last[k]); }
/* ---------- TV en modo web ----------
   TV abre /tv y enseña un código. Se escribe en Cota, ya con la sesión iniciada, y TV queda vinculada a esa cuenta un año. */
const pairs = new Map(), tickets = new Map(), TVUA = /SMART-TV|SmartTV|Smart-TV|Web0S|NetCast|BRAVIA|HbbTV|GoogleTV|Android TV|AFT[A-Z]/i;
const tvUser = (req, q) => { const k = q?.get('k'), c = (/^[0-9a-f]{64}$/.test(k || '') && k) || (/(?:^|;\s*)cotatv=([0-9a-f]{64})/.exec(req.headers.cookie || '') || [])[1], t = c && D.tvs?.[sha(c)]; return t && t.exp > Date.now() ? D.users.find(u => u.id === t.user) : null; };
function newCode(p) { pairs.delete(p.code); do p.code = String(crypto.randomInt(0, 1e6)).padStart(6, '0'); while (pairs.has(p.code)); p.end = Date.now() + 6e5; pairs.set(p.code, p); emit(p.res, 'code', JSON.stringify({ code: p.code, host: pubHost() })); }
/* Titulares para TV en espera. Las fuentes se cambian con COTA_NOTICIAS (direcciones RSS separadas por comas). */
const FEEDS = (process.env.COTA_NOTICIAS || 'https://news.google.com/rss?hl=es&gl=ES&ceid=ES:es,https://api2.rtve.es/rss/temas_noticias.xml,https://www.europapress.es/rss/rss.aspx').split(',').map(s => s.trim()).filter(Boolean), newsC = { t: 0, items: [], p: null };
const unx = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[e.toLowerCase()]).replace(/\s+/g, ' ').trim();
async function headlines() {
  if (Date.now() - newsC.t < 9e5) return newsC.items; if (newsC.p) return newsC.p;
  return newsC.p = (async () => {
    const all = []; await Promise.all(FEEDS.map(async u => { try {
      const r = await fetch(u, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Cota (TV en espera)' } }); if (!r.ok) return; const x = (await r.text()).slice(0, 2e6), chan = unx((/<title>([\s\S]*?)<\/title>/.exec(x) || [])[1] || '');
      for (const it of x.match(/<item[\s>][\s\S]*?<\/item>/g) || []) { let t = unx((/<title>([\s\S]*?)<\/title>/.exec(it) || [])[1] || ''), f = unx((/<source[^>]*>([\s\S]*?)<\/source>/.exec(it) || [])[1] || ''); const d = Date.parse(unx((/<pubDate>([\s\S]*?)<\/pubDate>/.exec(it) || [])[1] || '')) || 0;
        if (f && t.endsWith(' - ' + f)) t = t.slice(0, -f.length - 3); if (t.length > 12 && t.length < 220) all.push({ t, f: f || chan.replace(/ - .*$/, '').slice(0, 40), d }); }
    } catch {} }));
    const seen = new Set(), items = all.filter(n => Date.now() - n.d < 2 * DAY || !n.d).sort((a, b) => b.d - a.d).filter(n => { const k = n.t.toLowerCase().slice(0, 50); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 24)
      .map(n => ({ t: n.t, f: n.f, h: n.d ? new Date(n.d).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }) : '' }));
    if (items.length) { newsC.items = items; newsC.t = Date.now(); } else newsC.t = Date.now() - 6e5; newsC.p = null; return newsC.items;
  })();
}
const TVWEB = {
  async '/tv/noticias'(req, res, q) { if (!tvUser(req, q) && !userOf(req)) return send(res, 401, { error: 'Vincula TV.' }, { 'access-control-allow-origin': '*' }); send(res, 200, { items: await headlines() }, { 'access-control-allow-origin': '*' }); },
  '/tv': (req, res) => file(req, res, 'tv.html', 'text/html; charset=utf-8'),
  async '/tv/spotify'(req, res, q) { // token corto para el altavoz de Spotify de TV vinculada
    const cors = { 'access-control-allow-origin': '*' }, u = tvUser(req, q) || userOf(req); if (!u) return send(res, 401, { error: 'Vincula TV.' }, cors);
    if (u.settings?.spTv === false) return send(res, 403, { error: 'Spotify en TV está desactivado.' }, cors);
    try { hit('spottv ' + u.id, 60, 6e4); const s = await spotFresh(u); send(res, 200, { access: s.access, expires: s.expires }, cors); } catch (e) { send(res, e instanceof Fail ? e.code : 502, { error: e.message }, cors); }
  },
  '/tv/events'(req, res, q) {
    const u = tvUser(req, q) || userOf(req); if (u) { const ch = chan(u.id); if (ch.clients.size >= 10) throw new Fail(429, 'Hay demasiadas pantallas abiertas.'); return listen(req, res, ch); }
    const ip = ipOf(req); if (pairs.size > 500 || [...pairs.values()].filter(p => p.ip === ip).length >= 10) throw new Fail(429, 'Demasiadas pantallas sin vincular.');
    stream(req, res); const p = { res, ip }; newCode(p); res.on('close', () => pairs.delete(p.code));
  },
  '/tv/listo'(req, res, q) {
    const k = q.get('t'), t = tickets.get(k); tickets.delete(k); if (!t || t.end < Date.now()) return q.get('k') ? send(res, 410, { error: 'Código caducado.' }, { 'access-control-allow-origin': '*' }) : redirect(res, '/tv');
    const c = crypto.randomBytes(32).toString('hex'); D.tvs ||= {}; for (const x in D.tvs) if (D.tvs[x].exp < Date.now()) delete D.tvs[x]; D.tvs[sha(c)] = { user: t.user, exp: Date.now() + 365 * DAY }; save();
    if (q.get('k')) return send(res, 200, { k: c }, { 'access-control-allow-origin': '*' }); // app de TV: guarda la clave ella misma
    res.writeHead(302, { location: '/tv', 'cache-control': 'no-store', 'set-cookie': `cotatv=${c}; Path=/tv; HttpOnly; SameSite=Lax; Max-Age=${365 * 86400}${SEC}` }); res.end();
  }
};
setInterval(() => { for (const ch of chans.values()) for (const c of ch.clients) emit(c, 'ping', '1'); for (const p of [...pairs.values()]) { emit(p.res, 'ping', '1'); if (p.end < Date.now()) newCode(p); } for (const [k, t] of tickets) if (t.end < Date.now()) tickets.delete(k); }, 3000).unref();
async function tvStart() {
  await findMain(); if (tv.srv) return; D.tv ||= {}; D.tv.code ||= String(crypto.randomInt(1000, 10000));
  return new Promise((ok, ko) => { const s = http.createServer(tvHandler); s.on('error', e => ko(new Fail(500, e.code === 'EADDRINUSE' ? `El puerto ${TVP} está ocupado por otro programa.` : 'No se ha podido activar TV.'))); s.listen(TVP, '0.0.0.0', () => { tv.srv = s; D.tv.on = true; save(); ok(); }); });
}
function tvStop() { if (tv.srv) { const ch = chan('lan'); for (const c of ch.clients) c.end(); ch.clients.clear(); tv.srv.close(); tv.srv = null; } if (D.tv) { D.tv.on = false; save(); } }

/* ---------- Rutas con sesión ---------- */
const PRIVATE = {
  'GET /api/tv': (u, req, res) => send(res, 200, tvInfo(u)),
  async 'POST /api/tv/on'(u, req, res) { if (!MULTI) await tvStart(); send(res, 200, tvInfo(u)); },
  'POST /api/tv/off'(u, req, res) { if (MULTI) { for (const k in D.tvs || {}) if (D.tvs[k].user === u.id) delete D.tvs[k]; save(); for (const c of mine(u).clients) c.end(); } else tvStop(); send(res, 200, tvInfo(u)); },
  async 'POST /api/tv/link'(u, req, res) {
    if (!MULTI) throw new Fail(404, 'No encontrado.'); hit('tv ' + u.id, 10, 6e5); const p = pairs.get(String((await json(req)).code || '').replace(/\D/g, '')); if (!p) throw new Fail(400, 'Ese código no coincide con ninguna TV. Mira el que sale ahora en la pantalla.');
    const t = crypto.randomBytes(24).toString('hex'); tickets.set(t, { user: u.id, end: Date.now() + 6e4 }); pairs.delete(p.code); emit(p.res, 'paired', JSON.stringify({ t })); send(res, 200, { ok: true });
  },
  async 'POST /api/tv/push'(u, req, res, q) {
    const type = q.get('t'); if (!['route', 'state', 'blocks'].includes(type)) throw new Fail(400, 'Datos no válidos.');
    let j; try { j = JSON.parse((await body(req, 3e6)).toString()); } catch { throw new Fail(400, 'Datos no válidos.'); }
    // con Cota abierta en varios sitios, manda el que está entrenando
    const ch = mine(u), dev = String(req.headers['x-cota-dev'] || '').slice(0, 40), busy = ch.owner && ch.owner.dev !== dev && Date.now() - ch.owner.t < 10000, riding = type !== 'state' || j?.mode === 'ride' || j?.mode === 'power';
    if (!busy) { if (riding) ch.owner = { dev, t: Date.now() }; const s = ch.last[type] = JSON.stringify(j); for (const c of ch.clients) if (c.writableLength < 2e6) emit(c, type, s); }
    send(res, 200, { clients: ch.clients.size });
  },
  /* Editor de rutas: si el navegador no puede preguntar directamente, lo hace el servidor. Solo a estos dos servicios. */
  async 'GET /api/mapa'(u, req, res, q) {
    hit('mapa ' + u.id, 300, 6e5); const s = String(q.get('q') || '').slice(0, 1500), url = q.get('t') === 'lugar' ? LUGAR + encodeURIComponent(s) : TRAZA + encodeURIComponent(s);
    let r; try { r = await fetch(url, { headers: { 'user-agent': `Cota/${VERSION}`, 'accept-language': 'es' }, signal: AbortSignal.timeout(20000) }); } catch { throw new Fail(502, 'El servicio de mapas no responde. Prueba dentro de un momento.'); }
    const t = await r.text(); if (t.length > 8e6 || !/^\s*[[{]/.test(t)) throw new Fail(502, 'El servicio de mapas no responde. Prueba dentro de un momento.'); send(res, r.status < 500 ? 200 : 502, JSON.parse(t));
  },
  'GET /api/me': (u, req, res) => send(res, 200, pub(u)),
  /* Compartir con otra cuenta: una ruta, un entrenamiento por potencia o un plan entero. Le llega a su buzón y lo acepta con un toque.
     La respuesta es la misma tanto si el correo tiene cuenta como si no, para no desvelar quién usa Cota. */
  async 'POST /api/compartir'(u, req, res) {
    hit('share ' + u.id, 30, 36e5, 'Has enviado muchas cosas en poco tiempo. Prueba dentro de un rato.'); const j = await json(req, 3e6), to = normMail(j.email), kind = j.kind;
    if (!['route', 'plan', 'program'].includes(kind) || !j.data || typeof j.data !== 'object') throw new Fail(400, 'Datos no válidos.'); if (to === u.email) throw new Fail(400, 'Ese es tu propio correo.');
    const data = JSON.stringify(j.data); if (data.length > 25e5) throw new Fail(413, 'Es demasiado grande para enviarlo.');
    const name = String(j.data.title || j.data.name || '').replace(/[\u0000-\u001f<>]/g, '').slice(0, 80) || 'Sin nombre', r = D.users.find(x => x.email === to);
    if (r) { const f = path.join(DIR, r.id, 'buzon.json'); let l = []; try { l = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {} const from = (u.settings?.alias || u.email.split('@')[0]).slice(0, 40);
      l = [...l.filter(x => Date.now() - x.at < 60 * 864e5), { id: crypto.randomBytes(6).toString('hex'), from, fromMail: u.email, kind, name, at: Date.now(), data: j.data }].slice(-30); fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); fs.writeFileSync(f, JSON.stringify(l), { mode: 0o600 });
      if (mail.ready() && r.settings?.mailShare !== false) mail.shared(r.email, from, { route: 'una ruta', plan: 'un entrenamiento', program: 'un plan' }[kind], name, WEB ? BASE.origin : '').catch(e => console.error('correo compartir:', e.message)); }
    send(res, 200, { ok: true });
  },
  'GET /api/buzon'(u, req, res) { let l = []; try { l = JSON.parse(fs.readFileSync(path.join(DIR, u.id, 'buzon.json'), 'utf8')); } catch {} send(res, 200, { items: l.map(({ data, ...x }) => ({ ...x, km: data?.km ?? null, weeks: Array.isArray(data?.s) ? data.s.length : null })) }); },
  async 'POST /api/buzon'(u, req, res) { // { id, a: 'aceptar' | 'rechazar' }
    const j = await json(req), f = path.join(DIR, u.id, 'buzon.json'); let l = []; try { l = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {} const x = l.find(q => q.id === j.id); if (!x) throw new Fail(404, 'Ya no está en tu buzón.');
    fs.writeFileSync(f, JSON.stringify(l.filter(q => q !== x)), { mode: 0o600 }); send(res, 200, j.a === 'aceptar' ? { ok: true, kind: x.kind, data: x.data, from: x.from } : { ok: true });
  },
  'GET /api/papelera'(u, req, res) { send(res, 200, { days: TRASH_DAYS, items: trPurge(u).slice().reverse().map(x => ({ ...x, left: Math.max(0, Math.ceil((x.at + TRASH_DAYS * 864e5 - Date.now()) / 864e5)) })) }); },
  async 'POST /api/papelera'(u, req, res) { // { st, id, a: 'recuperar' | 'borrar' }
    const j = await json(req), l = readTr(u), x = l.find(q => q.st === j.st && q.id === j.id); if (!x || !STORES.includes(x.st) || !/^[\w-]{1,40}$/.test(x.id)) throw new Fail(404, 'Ya no está en la papelera.');
    const f = path.join(trDir(u, x.st), x.id + '.json');
    if (j.a === 'recuperar') { if (!fs.existsSync(f)) throw new Fail(404, 'Ya no está en la papelera.'); fs.mkdirSync(dirOf(u, x.st), { recursive: true, mode: 0o700 }); fs.renameSync(f, path.join(dirOf(u, x.st), x.id + '.json')); writeFileGone(u, readGone(u).filter(i => i !== x.id)); }
    else if (j.a === 'borrar') fs.rmSync(f, { force: true }); else throw new Fail(400, 'Datos no válidos.');
    writeTr(u, l.filter(q => q !== x)); send(res, 200, { ok: true, st: x.st, id: x.id });
  },
  'GET /api/data'(u, req, res) { const o = { deleted: readGone(u), t: {} }; for (const st of STORES) { try { o[st] = fs.readdirSync(dirOf(u, st)).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)); } catch { o[st] = []; } for (const id of o[st]) try { o.t[st + '/' + id] = Math.round(fs.statSync(path.join(dirOf(u, st), id + '.json')).mtimeMs); } catch {} } send(res, 200, o); },
  'POST /api/logout'(u, req, res) { delete D.sessions[sha(cookieOf(req))]; save(); send(res, 200, { ok: true }, { 'set-cookie': 'cota=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + SEC }); },
  async 'POST /api/settings'(u, req, res) {
    const j = await json(req, 4e5), s = u.settings = u.settings || {};
    for (const [k, a, b] of [['rider', 30, 200], ['bike', 4, 30], ['maxGrade', 5, 20], ['difficulty', 0, 100], ['ftp', 0, 600], ['vol', 0, 100]]) if (Number.isFinite(j[k])) s[k] = Math.min(b, Math.max(a, j[k]));
    if (j.drive && typeof j.drive === 'object') { // desarrollo: lo que se escribe a mano (rings, cogs) y lo aprendido de la bici (f, r)
      const ok = t => Number.isInteger(t) && t >= 8 && t <= 80, list = a => (Array.isArray(a) ? a : []).filter(ok).slice(0, 14), map = m => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {}).filter(([k, t]) => /^t?\d{1,2}$/.test(k) && ok(t)).slice(0, 14));
      s.drive = { rings: list(j.drive.rings), cogs: list(j.drive.cogs), f: map(j.drive.f), r: map(j.drive.r), loose: !!j.drive.loose };
    }
    if (['techno', 'bacalao', 'edm', 'euro', 'sorpresa'].includes(j.genre)) s.genre = j.genre;
    for (const k of ['auto', 'music', 'coast', 'tvSound', 'tvWait', 'tvNews', 'rankOn', 'mailWeek', 'spTv']) if (typeof j[k] === 'boolean') s[k] = j[k];
    for (const [k, a, b] of [['fcMax', 100, 230], ['fcRep', 30, 110], ['seenVer', 0, 99999]]) if (Number.isFinite(j[k])) s[k] = Math.round(Math.min(b, Math.max(a, j[k]))); else if (j[k] === 0 || j[k] === null) delete s[k];
    if (typeof j.alias === 'string') { const a = j.alias.replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30); if (a) s.alias = a; else delete s.alias; }
    if (typeof j.color === 'string' && /^#[0-9a-f]{6}$/i.test(j.color)) s.color = j.color;
    if (j.prof && typeof j.prof === 'object') s.prof = { win: [1000, 2000, 5000, 10000].includes(j.prof.win) ? j.prof.win : 2000, col: j.prof.col === 'alt' ? 'alt' : 'pend', km: j.prof.km !== false, rivals: j.prof.rivals !== false, ex: [1, 1.5, 2].includes(j.prof.ex) ? j.prof.ex : 1 };
    if (Array.isArray(j.ftpLog)) s.ftpLog = j.ftpLog.filter(x => Array.isArray(x) && typeof x[0] === 'string' && /^\d{4}-\d\d-\d\d$/.test(x[0]) && Number.isFinite(x[1]) && x[1] > 0 && x[1] <= 600).slice(-100).map(x => [x[0], Math.round(x[1])]);
    if (j.programs === null) delete s.programs; else if (Array.isArray(j.programs)) { // varios planes por cuenta, cada uno con sus actividades
      const okP = p => p && typeof p === 'object' && typeof p.id === 'string' && p.id.length <= 40 && Array.isArray(p.s) && p.s.length <= 400;
      const list = j.programs.filter(okP).slice(0, 20); if (JSON.stringify(list).length < 380000) s.programs = list;
    }
    if (j.progActive === null) delete s.progActive; else if (typeof j.progActive === 'string' && j.progActive.length <= 40) s.progActive = j.progActive;
    if (j.program === null) delete s.program; else if (j.program && typeof j.program === 'object' && Array.isArray(j.program.s) && JSON.stringify(j.program).length < 24000) s.program = j.program;
    if (Array.isArray(j.segs)) { // segmentos propios: un tramo de una ruta y tu mejor tiempo en él
      const okS = g => g && typeof g === 'object' && typeof g.id === 'string' && g.id.length <= 40 && typeof g.k === 'string' && g.k.length <= 80 && Number.isFinite(g.a) && Number.isFinite(g.b) && g.b > g.a;
      const list = j.segs.filter(okS).slice(0, 300).map(g => ({ id: g.id, k: g.k, n: String(g.n || '').replace(/[\u0000-\u001f<>]/g, '').slice(0, 60) || 'Segmento', a: Math.round(g.a), b: Math.round(g.b), r: g.r && Number.isFinite(g.r.t) ? { t: +g.r.t, w: Math.round(+g.r.w || 0), at: String(g.r.at || '').slice(0, 30), id: String(g.r.id || '').slice(0, 60) } : undefined }));
      if (JSON.stringify(list).length < 90000) s.segs = list;
    }
    if (j.panel && typeof j.panel === 'object') { // datos que se ven durante la ruta y su tamaño
      const F = ['p', 'p3', 'p10', 'wkg', 'c', 'h', 'v', 'g', 'ele', 'np', 'kj', 'pct'];
      s.panel = { f: (Array.isArray(j.panel.f) ? j.panel.f : []).filter(k => F.includes(k)).filter((k, i, a) => a.indexOf(k) === i).slice(0, 6), size: ['s', 'm', 'l'].includes(j.panel.size) ? j.panel.size : 'm' };
    }
    if (['clasico', 'cabina', 'paisaje', 'mini'].includes(j.tvLay)) s.tvLay = j.tvLay;
    if (['w', 'pct'].includes(j.pwUnit)) s.pwUnit = j.pwUnit;
    if (['', 'spotify', 'ia'].includes(j.pwMusic)) s.pwMusic = j.pwMusic;
    if (typeof j.cdown === 'boolean') s.cdown = j.cdown;
    if (typeof j.pwClase === 'boolean') s.pwClase = j.pwClase;
    for (const k of ['celeb', 'live3d']) if (typeof j[k] === 'boolean') s[k] = j[k];
    if (['suave', 'media', 'fuerte'].includes(j.smooth)) s.smooth = j.smooth;
    if (typeof j.gkey === 'string' && /^[\w-]{0,100}$/.test(j.gkey)) s.gkey = j.gkey;
    save(); send(res, 200, { ok: true });
  },
  async 'POST /api/strava/config'(u, req, res) {
    const j = await json(req), clientId = String(j.clientId || '').trim(), clientSecret = String(j.clientSecret || '').trim();
    if (!/^\d+$/.test(clientId) || !/^[0-9a-f]{20,}$/i.test(clientSecret)) throw new Fail(400, 'El Client ID son solo números y el Client Secret, letras y números. Cópialos de strava.com/settings/api.');
    u.strava = { clientId, clientSecret }; save(); send(res, 200, { ok: true });
  },
  async 'POST /api/strava/disconnect'(u, req, res) {
    const s = u.strava || {};
    if (s.refresh) await fetch(STRAVA + '/oauth/revoke', { method: 'POST', headers: { authorization: 'Basic ' + Buffer.from(s.clientId + ':' + s.clientSecret).toString('base64') }, body: new URLSearchParams({ token: s.refresh }) }).catch(() => {});
    u.strava = {}; save(); send(res, 200, { ok: true });
  },
  'GET /strava/login'(u, req, res) {
    if (!u.strava?.clientId) return redirect(res, '/');
    const state = crypto.randomBytes(16).toString('hex'); states.set(state, { t: Date.now(), user: u.id });
    redirect(res, STRAVA + '/oauth/authorize?' + new URLSearchParams({ client_id: u.strava.clientId, redirect_uri: (WEB ? BASE.origin : 'http://' + req.headers.host) + '/strava/callback', response_type: 'code', approval_prompt: 'auto', scope: 'read,read_all,activity:read_all,activity:write', state }));
  },
  async 'GET /strava/callback'(u, req, res, q) {
    const s = states.get(q.get('state')); states.delete(q.get('state'));
    if (!s || s.user !== u.id || Date.now() - s.t > 6e5) return redirect(res, '/?strava=caducado');
    if (!q.get('code')) return redirect(res, '/?strava=cancelado');
    if (!(q.get('scope') || '').includes('activity:write')) return redirect(res, '/?strava=permiso');
    try { await token(u, { grant_type: 'authorization_code', code: q.get('code') }); u.strava.scope = q.get('scope') || ''; save(); } catch (e) { console.error(e.message); return redirect(res, '/?strava=error'); }
    redirect(res, '/?strava=ok');
  },
  async 'POST /api/strava/upload'(u, req, res) { send(res, 200, await upload(u, req)); }
};

/* ---------- Ranking de cada ruta y de sus puertos ----------
   datos/ranking.json: por ruta, la mejor marca de cada cuenta en la ruta completa y en cada puerto.
   Los nombres salen del perfil de cada uno, así un cambio de nombre se ve en todas partes. */
const RANK = path.join(DIR, 'ranking.json'); let RK = { r: {} }; try { RK = JSON.parse(fs.readFileSync(RANK, 'utf8')); } catch {}
let rkT = null; const rkSave = () => { clearTimeout(rkT); rkT = setTimeout(() => { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); fs.writeFileSync(RANK + '.tmp', JSON.stringify(RK)); fs.renameSync(RANK + '.tmp', RANK); }, 300); };
const alias = u => u.settings?.alias || (u.email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).slice(0, 30)) || 'Ciclista';
const colorOf = u => u.settings?.color || '#' + crypto.createHash('md5').update(u.id).digest('hex').slice(0, 6);
const shown = (e, me) => { const u = D.users.find(x => x.id === e.u); return u && (u.settings?.rankOn !== false || u === me) ? u : null; };
function board(list, me, n) { // ordenada, con posición, nombre y si soy yo; solo cuentas que quieren salir
  const o = []; for (const e of [...list].sort((a, b) => a.t - b.t)) { const u = shown(e, me); if (u) o.push({ pos: o.length + 1, id: e.u, name: alias(u), color: colorOf(u), t: e.t, w: e.w || 0, wkg: e.kg ? Math.round(e.w / e.kg * 100) / 100 : null, date: e.date, me: u === me, rival: !!e.g }); }
  return { top: o.slice(0, n), me: o.find(x => x.me) || null, of: o.length };
}
const keyOk = k => typeof k === 'string' && /^[\w-]{1,48}$/.test(k);
function better(list, e) { const i = list.findIndex(x => x.u === e.u); if (i < 0) { list.push(e); return true; } if (e.t < list[i].t) { list[i] = e; return true; } return false; }
Object.assign(PRIVATE, {
  async 'POST /api/ranking'(u, req, res) {
    hit('rank ' + u.id, 60, 36e5); const j = await json(req, 4e5);
    if (!keyOk(j.key) || !Number.isFinite(j.total) || j.total < 100 || j.total > 6e5) throw new Fail(400, 'Datos no válidos.');
    const R = RK.r[j.key] ||= { name: '', total: j.total, climbs: [], e: [], c: {} }; if (typeof j.name === 'string') R.name = j.name.slice(0, 120);
    if (Array.isArray(j.climbs) && j.climbs.length && !R.climbs.length) R.climbs = j.climbs.slice(0, 40).filter(c => keyOk(c.key)).map(c => ({ key: c.key, from: +c.from || 0, to: +c.to || 0, len: +c.len || 0, gain: +c.gain || 0, avg: +c.avg || 0, cat: String(c.cat || '').slice(0, 3) }));
    const kg = Number.isFinite(j.kg) && j.kg > 30 && j.kg < 250 ? j.kg : null, date = new Date().toISOString().slice(0, 10), out = { total: null, climbs: [] };
    if (Number.isFinite(j.t) && j.t > 0) {
      if (R.total / j.t > 20) throw new Fail(400, 'Esa marca no es posible: más de 72 km/h de media.');
      const g = Array.isArray(j.ghost) && j.ghost.length < 15000 && j.ghost.every(Number.isFinite) ? j.ghost : null;
      const pb = better(R.e, { u: u.id, t: Math.round(j.t * 10) / 10, w: Math.round(+j.w || 0), kg, date, g }), bo = board(R.e, u, 0); out.total = { ...bo.me, of: bo.of, pb };
    }
    for (const c of Array.isArray(j.climbs) ? j.climbs : []) {
      const def = R.climbs.find(x => x.key === c.key); if (!def || !Number.isFinite(c.t) || c.t <= 0) continue;
      if (def.len / c.t > 25 || def.gain / c.t * 3600 > 2400) continue; // velocidad o metros por hora imposibles
      const L = R.c[c.key] ||= []; const pb = better(L, { u: u.id, t: Math.round(c.t * 10) / 10, w: Math.round(+c.w || 0), kg, date }); out.climbs.push({ key: c.key, pb, ...board(L, u, 0).me, of: board(L, u, 0).of });
    }
    rkSave(); send(res, 200, out);
  },
  'GET /api/ranking'(u, req, res, q) {
    const k = q.get('k'); if (!keyOk(k)) throw new Fail(400, 'Datos no válidos.'); const R = RK.r[k];
    if (!R) return send(res, 200, { total: { top: [], me: null, of: 0 }, climbs: [] });
    send(res, 200, { name: R.name, total: board(R.e, u, 50), climbs: R.climbs.map(c => ({ ...c, ...board(R.c[c.key] || [], u, 10) })) });
  },
  'GET /api/ranking/rival'(u, req, res, q) {
    const R = RK.r[q.get('k')], e = R?.e.find(x => x.u === q.get('u')), o = e && shown(e, u); if (!o || !e.g) throw new Fail(404, 'Esa marca ya no está.');
    send(res, 200, { name: alias(o), color: colorOf(o), t: e.t, g: e.g });
  },
  'GET /api/perfil/rankings'(u, req, res) { // dónde sales tú: posiciones en cada ruta
    const o = []; for (const [k, R] of Object.entries(RK.r)) { const b = board(R.e, u, 0); const cl = R.climbs.map(c => ({ name: c.cat ? 'Puerto de ' + c.cat : 'Subida', key: c.key, ...board(R.c[c.key] || [], u, 0) })).filter(c => c.me); if (b.me || cl.length) o.push({ key: k, name: R.name, total: b.me ? { pos: b.me.pos, of: b.of, t: b.me.t } : null, climbs: cl.map(c => ({ key: c.key, pos: c.me.pos, of: c.of, t: c.me.t })) }); }
    send(res, 200, o);
  }
});

/* ---------- Rodar en grupo ----------
   Un grupo es una ruta y un código de 4 letras. Cada uno manda dónde va una vez por segundo y recibe a los demás. */
const groups = new Map(), GL = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
setInterval(() => { const now = Date.now(); for (const [k, g] of groups) if (now - g.t > 6 * 36e5) groups.delete(k); }, 6e4).unref();
const gOf = c => { const g = groups.get(String(c || '').toUpperCase().replace(/[^A-Z]/g, '')); if (!g) throw new Fail(404, 'Ese grupo ya no existe. Pide un código nuevo.'); return g; };
Object.assign(PRIVATE, {
  async 'POST /api/grupo/crear'(u, req, res) {
    hit('grupo ' + u.id, 30, 36e5); const j = await json(req, 4e6); if (!keyOk(j.key)) throw new Fail(400, 'Datos no válidos.'); if (groups.size > 2000) throw new Fail(503, 'Hay demasiados grupos. Prueba más tarde.');
    let code; do code = Array.from({ length: 4 }, () => GL[crypto.randomInt(0, GL.length)]).join(''); while (groups.has(code));
    const pts = Array.isArray(j.pts) && j.pts.length < 2e5 ? j.pts : null;
    groups.set(code, { key: j.key, name: String(j.name || 'Ruta').slice(0, 120), pts, owner: u.id, t: Date.now(), m: new Map([[u.id, { t: Date.now() }]]) }); send(res, 200, { code });
  },
  async 'POST /api/grupo/unir'(u, req, res) { hit('grupo ' + u.id, 60, 36e5); const g = gOf((await json(req)).code); if (g.m.size >= 20 && !g.m.has(u.id)) throw new Fail(429, 'El grupo está lleno.'); g.m.set(u.id, { t: Date.now() }); g.t = Date.now(); send(res, 200, { key: g.key, name: g.name, pts: g.pts }); },
  async 'POST /api/grupo/estado'(u, req, res) {
    const j = await json(req), g = gOf(j.code), me = g.m.get(u.id); if (!me) throw new Fail(403, 'Ya no estás en este grupo.'); const n = (x, a, b) => Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : null;
    Object.assign(me, { t: Date.now(), d: n(j.d, 0, 6e5), v: n(j.v, 0, 40), p: n(j.p, 0, 3000), h: n(j.h, 0, 250), st: ['ready', 'riding', 'paused', 'done'].includes(j.st) ? j.st : 'ready', el: n(j.el, 0, 1e6) }); g.t = Date.now();
    const others = []; for (const [id, m] of g.m) { if (id === u.id || Date.now() - m.t > 30000 || m.d == null) continue; const o = D.users.find(x => x.id === id); if (o) others.push({ id, name: alias(o), color: colorOf(o), d: m.d, v: m.v, p: m.p, h: m.h, st: m.st, el: m.el, ago: Date.now() - m.t }); }
    send(res, 200, { others, n: g.m.size });
  },
  async 'POST /api/grupo/salir'(u, req, res) { try { const g = gOf((await json(req)).code); g.m.delete(u.id); if (!g.m.size) for (const [k, x] of groups) if (x === g) groups.delete(k); } catch {} send(res, 200, { ok: true }); }
});

/* ---------- Importar de Strava: tus rutas, tus actividades y rutas públicas por su enlace ---------- */
async function stravaRaw(u, url) { // como strava(), pero devuelve el texto (los GPX no son JSON)
  if (!u.strava?.refresh) throw new Fail(401, 'Primero conecta tu cuenta de Strava.');
  const access = u.strava.expires - 300 > Date.now() / 1000 ? u.strava.access : await token(u, { grant_type: 'refresh_token', refresh_token: u.strava.refresh });
  const r = await fetch(STRAVA + '/api/v3' + url, { headers: { authorization: 'Bearer ' + access } }); if (r.ok) return r.text();
  if (r.status === 401) throw new Fail(401, 'Strava no deja leer tus rutas con el permiso que tiene Cota. Desconecta Strava y vuelve a conectarlo para dar el permiso de lectura.');
  if (r.status === 404) throw new Fail(404, 'Esa ruta no existe o no es pública.');
  if (r.status === 429) throw new Fail(429, 'Strava ha recibido demasiadas peticiones. Espera 15 minutos y vuelve a intentarlo.');
  throw new Fail(502, `Strava ha respondido con el error ${r.status}.`);
}
const canRead = u => /read_all|activity:read/.test(u.strava?.scope || '');
Object.assign(PRIVATE, {
  async 'GET /api/strava/rutas'(u, req, res) {
    if (!canRead(u)) throw new Fail(403, 'Para importar, vuelve a conectar Strava y deja marcado el permiso de lectura.');
    if (!u.strava.athleteId) { const a = await strava(u, '/athlete'); u.strava.athleteId = String(a.id); save(); }
    const l = await strava(u, `/athletes/${u.strava.athleteId}/routes?per_page=100`); send(res, 200, (Array.isArray(l) ? l : []).map(r => ({ id: r.id_str || String(r.id), name: r.name, km: Math.round((r.distance || 0) / 100) / 10, up: Math.round(r.elevation_gain || 0), poly: r.map?.summary_polyline || '' })));
  },
  async 'GET /api/strava/actividades'(u, req, res, q) {
    if (!canRead(u)) throw new Fail(403, 'Para importar, vuelve a conectar Strava y deja marcado el permiso de lectura.');
    const p = Math.max(1, Math.min(20, +q.get('p') || 1)), l = await strava(u, `/athlete/activities?per_page=30&page=${p}`);
    send(res, 200, (Array.isArray(l) ? l : []).filter(a => a.map?.summary_polyline).map(a => ({ id: String(a.id), name: a.name, km: Math.round((a.distance || 0) / 100) / 10, up: Math.round(a.total_elevation_gain || 0), date: a.start_date_local, type: a.sport_type || a.type, poly: a.map.summary_polyline })));
  },
  async 'GET /api/strava/gpx'(u, req, res, q) { const id = String(q.get('ruta') || ''); if (!/^\d{1,25}$/.test(id)) throw new Fail(400, 'Ese enlace no es de una ruta de Strava.'); const t = await stravaRaw(u, `/routes/${id}/export_gpx`); if (!/<gpx/i.test(t)) throw new Fail(502, 'Strava no ha devuelto un GPX.'); res.writeHead(200, { 'content-type': 'application/gpx+xml; charset=utf-8', 'cache-control': 'no-store' }); res.end(t); },
  async 'GET /api/strava/actividad'(u, req, res, q) {
    const id = String(q.get('id') || ''); if (!/^\d{1,25}$/.test(id)) throw new Fail(400, 'Datos no válidos.');
    const s = await strava(u, `/activities/${id}/streams?keys=latlng,altitude&key_by_type=true`), ll = s.latlng?.data || [], al = s.altitude?.data || [];
    if (ll.length < 2) throw new Fail(422, 'Esa actividad no tiene recorrido con GPS.'); send(res, 200, { pts: ll.map((p, i) => [p[0], p[1], al[i] ?? null]) });
  }
});

/* ---------- Resumen semanal por correo, los lunes a las 8 (hora de Madrid) ---------- */
const Core = require('./core.js'), Planes = require('./planes.js');
const madrid = (t = Date.now()) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(new Date(t)).map(x => [x.type, x.value])); return { ymd: `${p.year}-${p.month}-${p.day}`, h: +p.hour, wd: p.weekday }; };
function ridesOf(u) { const o = []; try { for (const f of fs.readdirSync(dirOf(u, 'rides'))) try { const r = JSON.parse(fs.readFileSync(path.join(dirOf(u, 'rides'), f), 'utf8')); if (r.state === 'done' && !r.demo && r.samples?.length > 30) o.push(r); } catch {} } catch {} return o; }
function weekly(u, nowYmd) {
  const mon = Planes.addDays(nowYmd, -Planes.dow(nowYmd)), from = Planes.addDays(mon, -7), day = r => madrid(r.start).ymd, rides = ridesOf(u), wk = rides.filter(r => day(r) >= from && day(r) < mon), before = rides.filter(r => day(r) < from);
  const ftp = u.settings?.ftp || 0; let t = 0, km = 0, up = 0, tss = 0; for (const r of wk) { const m = Core.summarize(r.samples); t += m.time; km += m.dist / 1000; up += m.up; tss += Core.load(m, r.ftp || ftp); }
  const recs = []; for (const [sec, name] of [[5, '5 segundos'], [60, '1 minuto'], [300, '5 minutos'], [1200, '20 minutos']]) { const b = Math.max(0, ...wk.map(r => Core.best(r.samples, sec) || 0)), a = Math.max(0, ...before.map(r => Core.best(r.samples, sec) || 0)); if (b && b > a && before.length) recs.push(`${name}: ${Math.round(b)} W (antes ${Math.round(a)} W)`); }
  const p = activeProgram(u), next = p ? p.s.filter(x => !x.x && !x.done && x.date >= nowYmd && x.date < Planes.addDays(mon, 7)) : [];
  const sug = next.length ? next.map(x => `${Planes.fecha(x.date)}: ${Planes.nameOf(x)} (${x.m} min)`) : [tss < 150 ? 'Esta semana suma dos o tres sesiones de fondo de una hora para coger ritmo.' : tss > 450 ? 'Has cargado mucho: empieza la semana con una recuperación y deja las series para el miércoles.' : 'Buena semana. Repite la estructura y añade una sesión de sweet spot.'];
  return { n: wk.length, t, km, up, tss: Math.round(tss), recs, sug, plan: !!next.length, from, to: Planes.addDays(mon, -1) };
}
async function sendWeekly(u, nowYmd) { const w = weekly(u, nowYmd); await mail.weekly(u.email, w, WEB ? BASE.origin : ''); return w; }
setInterval(async () => {
  if (!mail.ready() || process.env.COTA_RESUMEN === '0') return; const m = madrid(); if (process.env.COTA_RESUMEN_FORZAR !== '1' && (m.wd !== 'Mon' || m.h < 8)) return; // la variable solo sirve para probarlo
  for (const u of D.users) {
    if (u.settings?.mailWeek === false || u.weekly === m.ymd) continue; u.weekly = m.ymd; save();
    if (!ridesOf(u).some(r => Date.now() - r.start < 28 * DAY) && !activeProgram(u)) continue; // sin entrenos en un mes, no se molesta
    try { await sendWeekly(u, m.ymd); } catch (e) { console.error('Resumen semanal: ' + e.message); }
  }
}, Number(process.env.COTA_RESUMEN_CADA) || 9e5).unref();
Object.assign(PRIVATE, {
  async 'POST /api/resumen/prueba'(u, req, res) { if (!mail.ready()) throw new Fail(503, 'El servidor no tiene el correo configurado.'); hit('resumen ' + u.id, 5, 36e5); try { const w = await sendWeekly(u, madrid().ymd); send(res, 200, { ok: true, n: w.n }); } catch (e) { console.error('Resumen: ' + e.message); throw new Fail(502, 'No se ha podido enviar el correo.'); } }
});

/* ---------- Spotify ----------
   Spotify pide una «aplicación» registrada (Client ID). Quien gestiona el servidor la pone una vez para todas las cuentas
   y los demás solo inician sesión. Sin aplicación del servidor, cada cuenta puede poner la suya. Sin secreto: PKCE.
   El servidor guarda el refresh token y le da al navegador un token de acceso corto para el reproductor web. */
const SPOT_SCOPE = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private playlist-read-collaborative';
const SPOT_ID = /^[0-9a-f]{32}$/i;
const b64u = b => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const spotBack = req => (WEB ? BASE.origin : 'http://' + req.headers.host) + '/spotify/callback';
const isAdmin = u => D.users[0] === u;
const spotApp = () => D.spotifyApp?.clientId || (SPOT_ID.test(process.env.SPOTIFY_CLIENT_ID || '') ? process.env.SPOTIFY_CLIENT_ID : '');
const spotCid = u => spotApp() || u.spotify?.clientId || '';
const spotPub = u => { const app = spotApp(), cid = spotCid(u), s = u.spotify || {}; return { app: !!app, appEnd: app ? app.slice(-4) : '', admin: isAdmin(u), own: s.clientId || '', clientId: cid, connected: !!s.refresh && (!s.cid || s.cid === cid), name: s.name || '' }; };
const spotDrop = u => { u.spotify = { clientId: u.spotify?.clientId || '' }; };
async function spotCheck(id, back) { // ¿existe esa aplicación en Spotify? Un código falso da «invalid_grant» si existe e «invalid_client» si no
  try {
    const r = await fetch(SPOT_ACC + '/api/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: 'cota-comprobacion', redirect_uri: back, client_id: id, code_verifier: b64u(crypto.randomBytes(48)) }) });
    const j = await r.json().catch(() => ({})); return j.error === 'invalid_client' ? 'no' : 'ok';
  } catch { return '?'; }
}
async function spotToken(u, params) {
  const cid = spotCid(u);
  const r = await fetch(SPOT_ACC + '/api/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: cid, ...params }) }).catch(() => { throw new Fail(502, 'No hay conexión con Spotify. Comprueba internet y vuelve a intentarlo.'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) { const e = new Fail(r.status === 400 || r.status === 401 ? 401 : 502, j.error === 'invalid_grant' || j.error === 'invalid_client' ? 'Spotify ha retirado el permiso. Vuelve a iniciar sesión con Spotify.' : `Spotify ha respondido con el error ${j.error_description || j.error || r.status}.`); e.grant = j.error === 'invalid_grant' || j.error === 'invalid_client'; throw e; }
  Object.assign(u.spotify, { access: j.access_token, expires: Date.now() + (j.expires_in || 3600) * 1000, cid }); if (j.refresh_token) u.spotify.refresh = j.refresh_token; save(); return u.spotify;
}
const spotLock = new Map();
async function spotFresh(u, force) {
  if (u.spotify?.refresh && u.spotify.cid && u.spotify.cid !== spotCid(u)) { spotDrop(u); save(); } // ha cambiado la aplicación: hay que volver a dar permiso
  if (!u.spotify?.refresh) throw new Fail(401, 'Primero inicia sesión con Spotify.');
  if (!force && u.spotify.access && u.spotify.expires - 120e3 > Date.now()) return u.spotify;
  if (!spotLock.has(u.id)) spotLock.set(u.id, spotToken(u, { grant_type: 'refresh_token', refresh_token: u.spotify.refresh }).catch(e => { if (e.grant) { spotDrop(u); save(); } throw e; }).finally(() => spotLock.delete(u.id)));
  return spotLock.get(u.id);
}
const spotPage = (res, ok, t) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(`<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Spotify y Cota</title><body style="background:#000;color:#fff;font:18px/1.4 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center;padding:20px"><div><p>${t}</p><p><a href="/" style="color:#ffd60a">Volver a Cota</a></p></div><script>try{if(window.opener&&window.opener!==window){window.opener.postMessage({cotaSpotify:${ok ? 1 : 0}},location.origin);setTimeout(function(){window.close()},${ok ? 300 : 1500})}}catch(e){}</script>`); };
Object.assign(PRIVATE, {
  async 'POST /api/spotify/config'(u, req, res) {
    const j = await json(req), id = String(j.clientId || '').trim(), all = !!j.all;
    if (all && !isAdmin(u)) throw new Fail(403, 'Solo quien gestiona este servidor puede cambiar la aplicación de Spotify de todos.');
    if (!id) { if (all) { delete D.spotifyApp; } else spotDrop(u), u.spotify.clientId = ''; save(); return send(res, 200, { ok: true, spotify: spotPub(u) }); }
    if (!SPOT_ID.test(id)) throw new Fail(400, 'El Client ID de Spotify son 32 letras y números. Cópialo de developer.spotify.com/dashboard, en la página de tu aplicación.');
    hit('spotcfg ' + u.id, 20, 6e5);
    if (!j.force && await spotCheck(id, spotBack(req)) === 'no') return send(res, 200, { ok: false, check: 'no', error: 'Spotify dice que no existe ninguna aplicación con ese Client ID. Si la borraste, crea otra y copia su Client ID nuevo.' });
    if (all) D.spotifyApp = { clientId: id, by: u.id, t: Date.now() }; else if (u.spotify?.clientId !== id) u.spotify = { clientId: id };
    save(); send(res, 200, { ok: true, spotify: spotPub(u) });
  },
  async 'POST /api/spotify/disconnect'(u, req, res) { spotDrop(u); save(); send(res, 200, { ok: true, spotify: spotPub(u) }); },
  async 'GET /api/spotify/token'(u, req, res, q) { hit('spot ' + u.id, 120, 6e4); const f = q.get('force') === '1'; if (f) hit('spotf ' + u.id, 6, 6e4); const s = await spotFresh(u, f); send(res, 200, { access: s.access, expires: s.expires, name: s.name || '' }); },
  'GET /spotify/login'(u, req, res, q) {
    const cid = spotCid(u), pop = q.get('pop') === '1'; if (!cid) return pop ? spotPage(res, false, 'Falta la aplicación de Spotify. Vuelve a Cota y pon su Client ID.') : redirect(res, '/');
    const v = b64u(crypto.randomBytes(48)), state = crypto.randomBytes(16).toString('hex'); states.set(state, { t: Date.now(), user: u.id, v, back: spotBack(req), pop, cid });
    redirect(res, SPOT_ACC + '/authorize?' + new URLSearchParams({ client_id: cid, response_type: 'code', redirect_uri: spotBack(req), code_challenge_method: 'S256', code_challenge: b64u(crypto.createHash('sha256').update(v).digest()), scope: SPOT_SCOPE, state, show_dialog: 'true' }));
  },
  async 'GET /spotify/callback'(u, req, res, q) {
    const s = states.get(q.get('state')); states.delete(q.get('state'));
    const out = (ok, code, t) => s?.pop ? spotPage(res, ok, t) : redirect(res, '/?spotify=' + code);
    if (!s || s.user !== u.id || !s.v || Date.now() - s.t > 6e5) return out(false, 'caducado', 'El permiso ha caducado. Vuelve a pulsar «Iniciar sesión con Spotify» en Cota.');
    if (!q.get('code')) return out(false, 'cancelado', 'No se ha conectado Spotify.');
    if (s.cid !== spotCid(u)) return out(false, 'error', 'La aplicación de Spotify ha cambiado mientras dabas permiso. Vuelve a probar.');
    try {
      spotDrop(u); await spotToken(u, { grant_type: 'authorization_code', code: q.get('code'), redirect_uri: s.back, code_verifier: s.v });
      const me = await fetch(SPOT_API + '/v1/me', { headers: { authorization: 'Bearer ' + u.spotify.access } }).then(r => r.ok ? r.json() : {}).catch(() => ({}));
      u.spotify.name = String(me.display_name || me.id || '').slice(0, 60); save();
    } catch (e) { console.error('Spotify:', e.message); return out(false, 'error', 'Spotify no ha dado permiso. Vuelve a Cota para revisar la aplicación de Spotify.'); }
    out(true, 'ok', 'Spotify conectado. Ya puedes cerrar esta ventana.');
  },
});

/* ---------- Mapas para las imágenes y el lugar por el que pasas ----------
   Las fotos de satélite y los nombres se piden aquí para que el navegador pueda dibujarlos en una imagen (mismo origen).
   El lugar sale del servicio de direcciones del IGN (CartoCiudad) y se guarda por zonas de unos 500 m. */
const TILE_SRC = {
  orto: (z, x, y) => `https://www.ign.es/wmts/pnoa-ma?layer=OI.OrthoimageCoverage&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix=${z}&TileCol=${x}&TileRow=${y}`,
  nombres: (z, x, y) => `https://www.ign.es/wmts/ign-base?layer=IGNBaseOrto&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/png&TileMatrix=${z}&TileCol=${x}&TileRow=${y}`,
  esri: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`
};
if (process.env.COTA_TILES_MOCK) for (const k of Object.keys(TILE_SRC)) TILE_SRC[k] = (z, x, y) => `${process.env.COTA_TILES_MOCK}/${k}/${z}/${x}/${y}`; // pruebas
const CARTO = process.env.COTA_CARTOCIUDAD || 'https://www.cartociudad.es';
const tileCache = new Map(), placeCache = new Map();
const lru = (m, k, v, max) => { m.delete(k); m.set(k, v); if (m.size > max) m.delete(m.keys().next().value); };
Object.assign(PRIVATE, {
  async 'GET /api/tile'(u, req, res, q) {
    const l = q.get('l'), z = +q.get('z'), x = +q.get('x'), y = +q.get('y');
    if (!TILE_SRC[l] || !Number.isInteger(z) || z < 3 || z > 19 || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) throw new Fail(400, 'Tesela no válida.');
    hit('tile ' + u.id, 900, 6e4); const k = `${l}/${z}/${x}/${y}`;
    let t = tileCache.get(k);
    if (!t) {
      const r = await fetch(TILE_SRC[l](z, x, y), { headers: { 'user-agent': 'Cota/' + VERSION }, signal: AbortSignal.timeout(8000) }).catch(() => null);
      if (!r || !r.ok) throw new Fail(502, 'No llega la imagen del mapa.');
      t = { type: r.headers.get('content-type') || 'image/jpeg', b: Buffer.from(await r.arrayBuffer()) }; lru(tileCache, k, t, 1500);
    }
    res.writeHead(200, { 'content-type': t.type, 'cache-control': 'private, max-age=604800' }); res.end(t.b);
  },
  async 'GET /api/lugar'(u, req, res, q) {
    const lat = +q.get('lat'), lon = +q.get('lon'); if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Fail(400, 'Posición no válida.');
    const k = Math.round(lat * 200) + ',' + Math.round(lon * 200); let p = placeCache.get(k);
    if (p === undefined) {
      hit('lugar ' + u.id, 120, 6e4);
      const inSp = lat > 27 && lat < 44.5 && lon > -18.5 && lon < 4.6;
      const j = inSp ? await fetch(`${CARTO}/geocoder/api/geocoder/reverseGeocode?lon=${lon.toFixed(5)}&lat=${lat.toFixed(5)}`, { signal: AbortSignal.timeout(5000) }).then(r => r.ok ? r.json() : { fail: 1 }).catch(() => ({ fail: 1 })) : null;
      const name = j && (j.poblacion || j.muni) ? String(j.poblacion || j.muni).split('/')[0].trim() : '';
      p = name ? { name, muni: j.muni || '', prov: j.province || '' } : null; if (!j?.fail) lru(placeCache, k, p, 20000);
    }
    send(res, 200, p || {});
  },
});

/* Novedades: las de NOVEDADES.md desde la versión que vio la cuenta, para la ventana que sale al entrar tras una actualización */
let NEWS = null;
function newsList() {
  if (NEWS) return NEWS; NEWS = [];
  try {
    let cur = null;
    for (const l of fs.readFileSync(path.join(__dirname, 'NOVEDADES.md'), 'utf8').split('\n')) {
      const h = /^#\s.*versi[oó]n\s+(\d+)/i.exec(l); if (h) { cur = { v: +h[1], items: [] }; NEWS.push(cur); continue; }
      const it = /^-\s+(.*)$/.exec(l); if (!cur || !it) continue;
      const m = /^\*\*(.+?)\*\*\s*(.*)$/.exec(it[1]), clean = t => t.replace(/\*\*|`/g, '').trim();
      cur.items.push(m ? { t: clean(m[1]).replace(/\.$/, ''), d: clean(m[2]) } : { t: '', d: clean(it[1]) });
    }
  } catch {}
  return NEWS;
}
Object.assign(PRIVATE, {
  'GET /api/novedades'(u, req, res, q) { const from = +q.get('desde') || 0; send(res, 200, { version: +VERSION, list: newsList().filter(x => x.v > from && x.v <= +VERSION).slice(0, 3) }); },
});

/* Archivos de la aplicación, comprimidos y con ETag para que el móvil no los descargue cada vez. */
const kept = new Map();
function file(req, res, f, type) {
  const p = path.isAbsolute(f) ? f : path.join(__dirname, f), mt = fs.statSync(p).mtimeMs; let k = kept.get(f); if (!k || k.mt !== mt) { const raw = fs.readFileSync(p); k = { mt, raw, tag: `"${sha(raw).slice(0, 20)}"`, gz: /text|json|javascript/.test(type) ? zlib.gzipSync(raw) : null }; kept.set(f, k); }
  const h = { 'content-type': type, 'cache-control': 'no-cache', etag: k.tag, vary: 'accept-encoding', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' }; if (SEC) h['strict-transport-security'] = 'max-age=31536000';
  if (String(req.headers['if-none-match'] || '').replace(/W\//g, '').includes(k.tag)) { res.writeHead(304, h); return res.end(); }
  const gz = k.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || ''); if (gz) h['content-encoding'] = 'gzip'; res.writeHead(200, h); res.end(gz ? k.gz : k.raw);
}
CATALOGO = require('./catalogo.js')({ dir: DIR, traza: TRAZA, version: VERSION, log: m => console.log(m) });
FILES['/rutas-espana.js'] = [CATALOGO.file, 'text/javascript; charset=utf-8'];
const server = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host || '', url = new URL(req.url, 'http://cota'), key = req.method + ' ' + url.pathname;
    if (CASA && !isLan(req.socket.remoteAddress)) throw new Fail(403, 'Cota solo se puede usar desde la red de casa.');
    if (key !== 'GET /api/version' && !(CASA ? casaOk(host) : (WEB ? [BASE.host] : [`localhost:${PORT}`, `127.0.0.1:${PORT}`]).includes(host))) throw new Fail(403, 'Dirección no permitida.'); // impide que otra página web use este servidor en tu nombre
    if (SEC && req.headers['x-forwarded-proto'] === 'http' && req.method === 'GET') return redirect(res, BASE.origin + req.url);
    if (req.method !== 'GET' && req.headers.origin !== (WEB ? BASE.origin : 'http://' + host)) throw new Fail(403, 'Origen no permitido.');
    if (MULTI && req.method === 'GET') { if (WEB && url.pathname === '/' && TVUA.test(req.headers['user-agent'] || '')) return redirect(res, '/tv'); if (Object.hasOwn(TVWEB, url.pathname)) return TVWEB[url.pathname](req, res, url.searchParams); }
    if (req.method === 'GET' && Object.hasOwn(FILES, url.pathname)) return file(req, res, ...FILES[url.pathname]);
    if (Object.hasOwn(PUBLIC, key)) return await PUBLIC[key](req, res);
    const m = /^\/api\/data\/(routes|rides|plans)\/([\w-]{1,40})$/.exec(url.pathname);
    if (m) { const u = userOf(req); if (!u) throw new Fail(401, 'Inicia sesión.'); return await data(u, req, res, m[1], m[2]); }
    if (!Object.hasOwn(PRIVATE, key)) throw new Fail(404, 'No encontrado.');
    const u = userOf(req); if (!u) { if (key.startsWith('GET /strava') || key.startsWith('GET /spotify')) return redirect(res, '/'); throw new Fail(401, 'Inicia sesión.'); }
    await PRIVATE[key](u, req, res, url.searchParams);
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    const net = e instanceof TypeError && /fetch/i.test(e.message);
    if (!res.headersSent) send(res, e instanceof Fail ? e.code : net ? 502 : 500, { error: e instanceof Fail ? e.message : net ? 'No hay conexión con Strava. Comprueba internet y vuelve a intentarlo.' : 'Error interno del servidor.' });
  }
});
async function resetPassword(mail) {
  const u = D.users.find(x => x.email === String(mail || '').trim().toLowerCase()); if (!u) { console.error('No hay ninguna cuenta con ese correo.'); process.exit(1); }
  const pw = crypto.randomBytes(6).toString('hex'); await setPassword(u, pw); kick(u);
  console.log(`Nueva contraseña de ${u.email}: ${pw}`);
}
/* Abre Cota en una ventana propia de Chrome o Edge, con su propio perfil. Hace falta para dos cosas que no se pueden pedir desde la página:
   - recordar la bici y el reloj (WebBluetoothNewPermissionsBackend), que Chrome trae apagado;
   - seguir dibujando aunque otra ventana la tape (CalculateNativeWinOcclusion y compañía). */
function openBrowser(url) {
  const win = process.platform === 'win32', mac = process.platform === 'darwin', H = os.homedir();
  const prof = path.join(win ? process.env.LOCALAPPDATA || H : mac ? path.join(H, 'Library', 'Application Support') : path.join(H, '.config'), 'Cota', 'navegador');
  const args = ['--user-data-dir=' + prof, '--enable-features=WebBluetoothNewPermissionsBackend', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--no-first-run', '--no-default-browser-check', '--start-maximized', '--app=' + url];
  const run = (c, a) => { const p = spawn(c, a, { detached: true, stdio: 'ignore' }); p.on('error', () => console.log(`  Abre ${url} en Chrome o Edge.`)); p.unref(); return true; };
  try { fs.mkdirSync(prof, { recursive: true }); } catch {}
  if (process.env.COTA_CHROME) return run(process.env.COTA_CHROME, args);
  if (win) for (const r of ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe']) for (const b of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]) { const f = b && path.join(b, r); if (f && fs.existsSync(f)) return run(f, args); }
  // en Mac se usa «open» para que el permiso de Bluetooth sea el de Chrome y no el de Terminal
  if (mac) for (const a of ['Google Chrome', 'Microsoft Edge']) if ([`/Applications/${a}.app`, path.join(H, 'Applications', a + '.app')].some(f => fs.existsSync(f))) return run('open', ['-na', a, '--args', ...args]);
  if (!win && !mac) for (const b of ['/usr/bin/google-chrome', '/usr/bin/chromium']) if (fs.existsSync(b)) return run(b, args);
  console.log(`\n  No encuentro Chrome ni Edge. Instala uno de los dos y abre ${url}\n`); return false;
}
const URL0 = `http://localhost:${PORT}`, abrir = process.argv.includes('--abrir');
if (process.argv[2] === '--nueva-clave') resetPassword(process.argv[3]);
else {
  for (const x of ['SIGTERM', 'SIGINT']) process.on(x, () => process.exit(0));
  server.on('error', e => {
    if (WEB || e.code !== 'EADDRINUSE') { console.error(e.message); process.exit(1); }
    fetch(URL0 + '/api/version').then(r => r.json()).then(j => j.version + !!j.casa, () => '').then(x => {
      if (x !== VERSION + CASA) { console.log('\n  Hay otra versión de Cota abierta, u otro programa usa el puerto ' + PORT + '.\n  Cierra todas las ventanas negras de Cota y vuelve a abrir esta.\n'); process.exit(1); }
      console.log(`Cota ya estaba en marcha: ${URL0}`); if (abrir) openBrowser(URL0); setTimeout(() => process.exit(abrir ? 0 : 1), 500);
    });
  });
  server.listen(PORT, HOST, () => {
    if (WEB) { console.log(`Cota ${VERSION} en marcha: ${BASE.origin} (puerto ${PORT})`); if (!mail.ready()) console.log('Aviso: falta configurar el correo (SMTP_HOST y SMTP_FROM). Nadie podrá registrarse.'); if (!INVITE) console.log('Aviso: cualquiera que conozca la dirección puede registrarse. Para evitarlo, pon COTA_INVITACION.'); return; }
    if (CASA) return void findMain().then(() => { console.log(`\n  Cota está en marcha para toda la casa.\n\n  En este ordenador:  ${URL0}\n  En los demás:       http://${casaHost()}${addresses().length > 1 ? '\n  Si no va, prueba:   ' + addresses().slice(1, 4).map(i => `http://${i}:${PORT}`).join('  ') : ''}\n\n  Deja esta ventana abierta. Si otro aparato no entra, abre permitir-casa.bat.\n`); if (abrir) openBrowser(URL0); });
    console.log(`\n  Cota está en marcha.\n\n  ${abrir ? 'Se abrirá en su propia ventana.' : 'Ábrela con: node server.js --abrir'}\n  Deja esta ventana abierta mientras entrenas.\n`);
    if (D.tv?.on) tvStart().catch(e => console.error('TV: ' + e.message)); if (abrir) openBrowser(URL0);
  });
}
