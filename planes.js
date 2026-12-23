/* Planes de entrenamiento: plantillas de sesiones, el calendario de un plan según el objetivo y su reajuste
   cuando se salta un día. Lo usan la app y el servidor (para el resumen semanal por correo). */
(function (root) {
'use strict';
const B = (m, p, hz) => hz ? { s: Math.round(m * 60), p, hz } : { s: Math.round(m * 60), p };
const rep = (n, ...b) => Array.from({ length: n }, () => b.map(q => ({ ...q }))).flat();
/* Cada tipo: nombre, si es clave (no se pierde al reajustar), texto y bloques según el nivel (1 a 4) y los minutos que tienes */
const T = {
  test: { name: 'Test de FTP en rampa', key: true, text: 'Para saber de dónde partes. Aguanta hasta que no puedas más y pulsa Terminar.', blocks: () => [B(5, 45), ...Array.from({ length: 26 }, (_, i) => B(1, 50 + 6 * i))] },
  rec: { name: 'Recuperación', text: 'Piernas sueltas. Si un día vas justo de tiempo o de fuerzas, haz esta.', blocks: (l, m) => [B(5, 45), B(Math.max(15, Math.min(40, m - 10)), 55), B(5, 45)] },
  z2: { name: 'Fondo', text: 'Ritmo cómodo y constante: es la base de todo lo demás.', blocks: (l, m) => [B(10, 55), B(Math.max(20, m - 18), 66 + l), B(8, 50)] },
  z2hr: { name: 'Fondo por pulso', text: 'La bici ajusta los vatios para que tu pulso quede en zona 2.', blocks: (l, m) => [B(10, 55), B(Math.max(20, m - 18), 65, 2), B(8, 50)] },
  largo: { name: 'Fondo largo', text: 'La sesión larga de la semana, siempre cómoda.', blocks: (l, m) => [B(10, 55), ...rep(Math.max(1, Math.round((m - 20) / 30)), B(25, 68 + l), B(5, 75)), B(10, 50)] },
  tempo: { name: 'Tempo', key: true, text: 'Ritmo sostenido, exigente pero sin ahogarte.', blocks: (l, m) => [B(10, 58), ...rep(Math.min(4, 2 + (l > 2)), B(Math.min(20, 8 + 3 * l), 82), B(4, 55)), B(6, 50)] },
  tempohr: { name: 'Tempo por pulso', key: true, text: 'Bloques largos en zona 3 de pulso. Los vatios se ajustan solos.', blocks: l => [B(10, 58), ...rep(3, B(10 + 2 * l, 80, 3), B(4, 55, 1)), B(6, 50)] },
  ss: { name: 'Sweet spot', key: true, text: 'Justo por debajo del umbral: mucho estímulo con una fatiga asumible.', blocks: l => [B(10, 55), ...rep(l > 2 ? 2 : 3, B([10, 12, 20, 20][l - 1], 88 + Math.min(l, 3)), B(4, 55)), B(6, 50)] },
  umbral: { name: 'Umbral', key: true, text: 'Bloques cerca de tu FTP para subirlo.', blocks: l => [B(12, 58), ...rep([3, 3, 2, 2][l - 1], B([8, 10, 15, 20][l - 1], 96 + Math.min(l, 3)), B(5, 55)), B(8, 50)] },
  vo2: { name: 'VO2 máx.', key: true, text: 'Series cortas y duras para subir el techo.', blocks: l => [B(12, 60), ...rep(4 + Math.min(l, 2), B(l > 2 ? 4 : 3, 112 + Math.min(l, 3) * 2), B(3, 50)), B(8, 50)] },
  ruta: { name: 'Ruta larga', key: true, text: 'Una ruta con el desnivel de tu objetivo, a ritmo de marcha.' },
  /* Spinning de un plan de maratón: complementa los días de carrera sin impacto */
  spS: { name: 'Spinning suave', text: 'Zona 1 a 2, por debajo de 140 ppm. Sirve para recuperar la tirada larga del domingo.', blocks: (l, m) => [B(5, 50), B(Math.max(10, m - 10), 64), B(5, 50)] },
  spM: { name: 'Spinning moderado', text: 'Zona 2 a 3, sin sprints: el jueves toca ritmo de maratón. Después, 25 minutos de fuerza: sentadilla, zancadas, gemelo y core.', blocks: (l, m) => { const mid = Math.max(12, m - 13), n = Math.max(1, Math.floor(mid / 12)); return [B(8, 55), ...rep(n, B(8, 80), B(4, 66)), ...(mid - 12 * n >= 1 ? [B(mid - 12 * n, 66)] : []), B(5, 50)]; } },
  spMS: { name: 'Spinning muy suave', text: 'Zona 1, piernas sueltas. Si vas cargado, mejor descansa.', blocks: (l, m) => [B(5, 45), B(Math.max(10, m - 8), 55), B(3, 45)] }
};
const GOALS = { ftp: 'Subir el FTP', marcha: 'Preparar una marcha', volver: 'Volver tras un parón', fondo: 'Ganar fondo', maraton: 'Maratón con spinning', propio: 'Plan propio' };
/* Sesiones de cada semana según el objetivo y los días, ordenadas: la última suele ser la larga */
function week(goal, n, wi, deload, last) {
  const pick = (...a) => a[wi % a.length];
  let k;
  if (goal === 'ftp') k = [pick('ss', 'umbral'), 'z2', pick('vo2', 'ss'), 'rec', pick('tempo', 'z2hr'), 'largo'];
  else if (goal === 'marcha') k = [pick('tempo', 'ss'), 'z2', pick('vo2', 'umbral'), 'rec', 'z2hr', 'ruta'];
  else if (goal === 'volver') k = wi < 1 ? ['z2', 'z2hr', 'rec', 'z2', 'z2', 'largo'] : wi < 2 ? ['tempohr', 'z2', 'rec', 'z2hr', 'z2', 'largo'] : [pick('tempo', 'ss'), 'z2', 'z2hr', 'rec', 'tempohr', 'largo'];
  else k = ['z2', pick('tempo', 'tempohr'), 'z2hr', 'rec', 'z2', 'largo'];
  // con pocos días, se quedan las clave y la larga
  const order = n >= 6 ? [0, 1, 2, 3, 4, 5] : n === 5 ? [0, 1, 2, 4, 5] : n === 4 ? [0, 1, 2, 5] : n === 3 ? [0, 2, 5] : n === 2 ? [0, 5] : [0];
  let s = order.map(i => k[i]); if (n >= 7) s.splice(4, 0, 'z2');
  if (deload) s = s.map(t => T[t].key && t !== 'ruta' ? (goal === 'volver' ? 'z2' : 'tempo') : t === 'largo' ? 'z2' : t);
  if (last && goal === 'marcha') s = s.map((t, i) => i === s.length - 1 ? 'ruta' : t === 'vo2' || t === 'umbral' ? 'tempo' : t === 'largo' ? 'z2' : t);
  return s;
}
const ymd = d => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const parse = s => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const dow = s => (parse(s).getDay() + 6) % 7; // 0 lunes … 6 domingo
/* Plan nuevo. o: { goal, weeks, days: [0..6], min (minutos por sesión), start 'YYYY-MM-DD', km, up (para la marcha) } */
function gen(o) {
  const goal = GOALS[o.goal] ? o.goal : 'ftp', weeks = Math.max(2, Math.min(16, o.weeks | 0 || 8)), days = [...new Set(o.days || [1, 3, 5])].filter(d => d >= 0 && d < 7).sort(), min = Math.max(30, Math.min(240, o.min | 0 || 60));
  if (!days.length) throw new Error('Elige al menos un día para entrenar.');
  const st = o.start || ymd(Date.now()), mon = addDays(st, -dow(st)), s = [];
  for (let w = 0; w < weeks; w++) {
    const deload = goal !== 'volver' && w % 4 === 3 && w < weeks - 1, last = w === weeks - 1, lvl = Math.min(4, 1 + (w % 4) + Math.floor(w / 4) * (goal === 'volver' ? 0 : 1) - (deload ? 1 : 0)), list = week(goal, days.length, w, deload, last);
    // la sesión más larga cae en el último día de la semana elegido
    days.forEach((d, i) => {
      const date = addDays(mon, w * 7 + d); if (date < st) return; let t = list[i];
      if (goal === 'ftp' && (w === 0 && i === 0 || (w % 4 === 0 && w > 0 && i === 0))) t = 'test';
      const long = t === 'largo' || t === 'ruta', m = Math.round(Math.min(240, long ? min * (1.4 + .1 * lvl) : deload ? min * .75 : min));
      s.push({ date, t, l: Math.max(1, lvl), m, ...(t === 'ruta' ? { km: Math.round((o.km || 60) * (last ? 1 : Math.min(1, .5 + .12 * (w + 1)))), up: Math.round((o.up || 1000) * (last ? 1 : Math.min(1, .5 + .12 * (w + 1)))) } : {}) });
    });
  }
  return { goal, weeks, days, min, start: st, end: addDays(mon, weeks * 7 - 1), km: o.km || 0, up: o.up || 0, s };
}
/* Una sesión es una plantilla (t) con sus minutos, o un entrenamiento con sus propios bloques (b) que se añade a mano */
const blocksFor = x => Array.isArray(x.b) && x.b.length ? x.b : T[x.t]?.blocks ? T[x.t].blocks(x.l || 1, x.m || 60) : null;
const nameOf = x => x.name || (x.t === 'ruta' ? `Ruta de unos ${x.km} km y ${x.up} m` : T[x.t]?.name || 'Sesión');
const textOf = x => x.text ?? T[x.t]?.text ?? '';
/* Reajuste: lo que quedó sin hacer antes de hoy. Si era una sesión clave y queda un día libre esta semana, se mueve allí; si no, se da por saltada. */
function replan(p, today) {
  const key = x => x.key || T[x.t]?.key; // las clases de un plan en orden (key) se mueven en vez de saltarse
  const msg = [], busy = new Set(p.s.filter(x => !x.x).map(x => x.date));
  for (const x of p.s) {
    if (x.done || x.x || x.date >= today) continue;
    busy.delete(x.date);
    const endW = addDays(today, 6 - dow(today)); let to = null;
    if (key(x)) for (let d = today; d <= endW; d = addDays(d, 1)) if (!busy.has(d) && p.days.includes(dow(d)) && !p.s.some(y => y.date === d && !y.x)) { to = d; break; }
    if (!to && key(x) && !x.b) { // si no hay hueco, cambia la sesión suave más cercana de esta semana por la clave
      const soft = p.s.find(y => !y.done && !y.x && y.date >= today && y.date <= endW && !T[y.t]?.key);
      if (soft) { msg.push(`${nameOf(x)} del ${fecha(x.date)} pasa al ${fecha(soft.date)}, en lugar de ${nameOf(soft).toLowerCase()}.`); Object.assign(soft, { t: x.t, l: x.l, m: Math.max(soft.m, Math.min(x.m, soft.m + 15)), km: x.km, up: x.up, moved: x.date }); x.x = 1; continue; }
    }
    if (to) { msg.push(`${nameOf(x)} del ${fecha(x.date)} pasa al ${fecha(to)}.`); p.s.push({ ...x, date: to, moved: x.date }); busy.add(to); x.x = 1; }
    else { x.x = 1; if (key(x)) msg.push(`Te saltaste ${nameOf(x).toLowerCase()} del ${fecha(x.date)}. Sigue el plan como está: no hace falta recuperarla.`); }
  }
  p.s.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return msg;
}
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const fecha = s => { const d = parse(s); return DIAS[dow(s)] + ' ' + d.getDate(); };
/* Carga de una sesión, en las mismas unidades que la de los entrenos (100 = una hora al FTP) */
const loadOf = x => { const b = blocksFor(x); if (!b) return Math.round((x.m || 120) / 60 * 60); return Math.round(b.reduce((t, q) => t + q.s / 3600 * (q.p / 100) ** 2 * 100, 0)); };
const api = { T, GOALS, gen, replan, blocksFor, nameOf, textOf, ymd, addDays, dow, fecha, loadOf, DIAS };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Planes = api;
})(typeof self !== 'undefined' ? self : globalThis);
