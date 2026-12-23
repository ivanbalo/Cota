/* Imágenes de una actividad: la tarjeta para compartir (mapa y resumen, como en Strava) y tres capturas de distintos
   momentos del recorrido. Las fotos del mapa llegan a través de Cota (/api/tile) para poder dibujarlas en la imagen. */
'use strict';
(() => {
  const YEL = '#ffd60a', BG = '#0b0b0b', COND = '"Barlow Condensed",sans-serif', BAR = 'Barlow,sans-serif';
  const nf = (v, d = 0) => (+v || 0).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
  const hms = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
  const blob = (c, q = .9) => new Promise(ok => c.toBlob(b => ok(b), 'image/jpeg', q));
  const fonts = () => Promise.all([`700 60px ${COND}`, `600 40px ${COND}`, `500 26px ${BAR}`, `600 26px ${BAR}`].map(f => document.fonts?.load(f).catch(() => {}))).catch(() => {});
  const online = () => /^http/.test(location.protocol) && !self.COTA_APP?.PREVIEW;
  const inSpain = (a, o) => (a > 35 && a < 44 && o > -9.6 && o < 4.6) || (a > 27.4 && a < 29.6 && o > -18.4 && o < -13.2);

  /* ---------- Mapa ---------- */
  const W2 = z => 256 * 2 ** z, px = (lat, lon, z) => { const s = Math.sin(lat * Math.PI / 180); return [(lon + 180) / 360 * W2(z), (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * W2(z)]; };
  const img = src => new Promise(ok => { const i = new Image(); const t = setTimeout(() => ok(null), 9000); i.onload = () => { clearTimeout(t); ok(i); }; i.onerror = () => { clearTimeout(t); ok(null); }; i.src = src; });
  /* dibuja el mapa en (X,Y,W,H). o: { pts: [[lat,lon]...], fit, center:[lat,lon], z, upto (índice hecho), dot:[lat,lon], dim } */
  async function map(x, X, Y, W, H, o) {
    const pts = o.pts; let z = o.z, cx, cy;
    if (o.fit || !o.center) {
      let a = 90, b = -90, c = 180, d = -180; for (const [la, lo] of pts) { a = Math.min(a, la); b = Math.max(b, la); c = Math.min(c, lo); d = Math.max(d, lo); }
      const pad = o.pad ?? 90; z = 17; while (z > 4) { const [x1, y1] = px(b, c, z), [x2, y2] = px(a, d, z); if (x2 - x1 <= W - 2 * pad && y2 - y1 <= H - 2 * pad - (o.padBottom || 0)) break; z--; }
      const [x1, y1] = px(b, c, z), [x2, y2] = px(a, d, z); cx = (x1 + x2) / 2; cy = (y1 + y2) / 2 + (o.padBottom || 0) / 2;
    } else [cx, cy] = px(o.center[0], o.center[1], z);
    const ox = cx - W / 2, oy = cy - H / 2, sp = pts.length && inSpain(pts[0][0], pts[0][1]);
    x.save(); x.beginPath(); x.rect(X, Y, W, H); x.clip(); x.fillStyle = '#1a1d21'; x.fillRect(X, Y, W, H);
    let got = 0;
    if (online()) {
      const t0 = Math.floor(ox / 256), t1 = Math.floor((ox + W) / 256), u0 = Math.floor(oy / 256), u1 = Math.floor((oy + H) / 256), jobs = [];
      for (let tx = t0; tx <= t1; tx++) for (let ty = u0; ty <= u1; ty++) { if (ty < 0 || ty >= 2 ** z) continue; const xx = ((tx % 2 ** z) + 2 ** z) % 2 ** z; jobs.push([tx, ty, xx]); }
      if (jobs.length <= 80) {
        const base = await Promise.all(jobs.map(([, ty, xx]) => img(`/api/tile?l=${sp ? 'orto' : 'esri'}&z=${z}&x=${xx}&y=${ty}`)));
        jobs.forEach(([tx, ty], i) => { if (base[i]) { got++; x.drawImage(base[i], X + tx * 256 - ox, Y + ty * 256 - oy, 256, 256); } });
        if (got) { x.fillStyle = `rgba(0,0,0,${o.dim ?? .22})`; x.fillRect(X, Y, W, H); }
        if (got && sp && o.names !== false) { const lab = await Promise.all(jobs.map(([, ty, xx]) => img(`/api/tile?l=nombres&z=${z}&x=${xx}&y=${ty}`))); jobs.forEach(([tx, ty], i) => { if (lab[i]) x.drawImage(lab[i], X + tx * 256 - ox, Y + ty * 256 - oy, 256, 256); }); }
      }
    }
    if (!got) { x.strokeStyle = '#262a30'; x.lineWidth = 1; for (let g = -((ox % 64) + 64) % 64; g < W; g += 64) { x.beginPath(); x.moveTo(X + g, Y); x.lineTo(X + g, Y + H); x.stroke(); } for (let g = -((oy % 64) + 64) % 64; g < H; g += 64) { x.beginPath(); x.moveTo(X, Y + g); x.lineTo(X + W, Y + g); x.stroke(); } }
    const P = pts.map(([la, lo]) => { const [a, b] = px(la, lo, z); return [X + a - ox, Y + b - oy]; });
    const line = (from, to, col, w) => { x.strokeStyle = col; x.lineWidth = w; x.lineJoin = x.lineCap = 'round'; x.beginPath(); for (let i = from; i <= to && i < P.length; i++) x[i === from ? 'moveTo' : 'lineTo'](P[i][0], P[i][1]); x.stroke(); };
    const up = o.upto ?? P.length - 1;
    line(0, P.length - 1, 'rgba(0,0,0,.65)', 13); line(0, P.length - 1, o.upto != null ? 'rgba(255,255,255,.55)' : YEL, 7); if (o.upto != null) line(0, up, YEL, 7);
    const dot = (p, f, r) => { x.fillStyle = f; x.strokeStyle = '#000'; x.lineWidth = 5; x.beginPath(); x.arc(p[0], p[1], r, 0, 7); x.fill(); x.stroke(); };
    if (P.length && o.ends !== false) { dot(P[0], '#4cc268', 11); dot(P[P.length - 1], '#ff5a4f', 11); }
    if (o.dot) { const [a, b] = px(o.dot[0], o.dot[1], z); x.fillStyle = 'rgba(255,214,10,.28)'; x.beginPath(); x.arc(X + a - ox, Y + b - oy, 34, 0, 7); x.fill(); dot([X + a - ox, Y + b - oy], YEL, 15); }
    x.restore();
    if (got) { x.font = `400 15px ${BAR}`; x.fillStyle = 'rgba(255,255,255,.55)'; x.textAlign = 'right'; x.textBaseline = 'bottom'; x.fillText(sp ? '© IGN' : '© Esri', X + W - 12, Y + H - 8); }
    return got;
  }

  /* ---------- Piezas ---------- */
  function logo(x, X, Y, s = 56, word = true) {
    x.save(); x.translate(X, Y); x.fillStyle = '#000'; x.beginPath(); x.roundRect ? x.roundRect(0, 0, s, s, s * .19) : x.rect(0, 0, s, s); x.fill();
    x.fillStyle = YEL; const k = s / 32; x.beginPath(); x.moveTo(4 * k, 25 * k); x.lineTo(13 * k, 9 * k); x.lineTo(19 * k, 18 * k); x.lineTo(22 * k, 14 * k); x.lineTo(28 * k, 25 * k); x.closePath(); x.fill();
    if (word) { x.fillStyle = '#fff'; x.font = `700 ${Math.round(s * .74)}px ${COND}`; x.textBaseline = 'middle'; x.textAlign = 'left'; x.fillText('Cota', s + s * .28, s / 2 + 2); }
    x.restore();
  }
  function fitText(x, t, max, size, weight = 700, fam = COND) { let f = size; do { x.font = `${weight} ${f}px ${fam}`; f -= 2; } while (x.measureText(t).width > max && f > 24); if (x.measureText(t).width > max) { while (t.length > 3 && x.measureText(t + '…').width > max) t = t.slice(0, -1); t += '…'; } return t; }
  function profile(x, X, Y, W, H, s, upto) {
    const g = s.filter(q => q.e != null && q.d != null); if (g.length < 2) return; const D = g[g.length - 1].d || 1; let lo = Infinity, hi = -Infinity; for (const q of g) { lo = Math.min(lo, q.e); hi = Math.max(hi, q.e); } if (hi - lo < 20) hi = lo + 20;
    const Px = d => X + d / D * W, Py = e => Y + H - (e - lo) / (hi - lo) * H * .92, step = Math.max(1, Math.floor(g.length / 500));
    x.beginPath(); x.moveTo(X, Y + H); for (let i = 0; i < g.length; i += step) x.lineTo(Px(g[i].d), Py(g[i].e)); x.lineTo(X + W, Py(g[g.length - 1].e)); x.lineTo(X + W, Y + H); x.closePath();
    const gr = x.createLinearGradient(0, Y, 0, Y + H); gr.addColorStop(0, 'rgba(255,214,10,.55)'); gr.addColorStop(1, 'rgba(255,214,10,.06)'); x.fillStyle = gr; x.fill();
    x.strokeStyle = YEL; x.lineWidth = 3; x.beginPath(); for (let i = 0; i < g.length; i += step) x[i ? 'lineTo' : 'moveTo'](Px(g[i].d), Py(g[i].e)); x.stroke();
    if (upto != null) { const q = g[Math.min(g.length - 1, upto)]; x.fillStyle = '#fff'; x.beginPath(); x.arc(Px(q.d), Py(q.e), 8, 0, 7); x.fill(); }
  }
  function stats(x, X, Y, W, items, cols = 3, vs = 62) {
    const cw = W / cols; items.forEach(([k, v], i) => { const cx = X + (i % cols) * cw, cy = Y + Math.floor(i / cols) * (vs + 58); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillStyle = '#9aa0a6'; x.font = `500 25px ${BAR}`; x.fillText(k, cx, cy); x.fillStyle = '#fff'; x.font = `700 ${vs}px ${COND}`; x.fillText(v, cx, cy + vs + 4); });
  }
  const sum = r => { const s = r.samples, C = self.CotaCore || self.COTA_APP?.C; return C?.summarize ? C.summarize(s) : null; };
  const route = r => { const s = r.samples.filter(q => q.lat != null && q.lon != null), st = Math.max(1, Math.floor(s.length / 1500)); return s.filter((q, i) => i % st === 0 || i === s.length - 1); };
  const when = r => new Date(r.start).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  function powerChart(x, X, Y, W, H, s, ftp) {
    x.fillStyle = '#15171a'; x.fillRect(X, Y, W, H); const N = s.length; if (!N) return; const st = Math.max(1, Math.floor(N / W)), mx = Math.max(ftp * 1.5, ...s.map(q => q.p || 0));
    const col = p => { const k = p / (ftp || 200) * 100; return k < 55 ? '#7f8a96' : k < 75 ? '#5aa6ff' : k < 90 ? '#4cc268' : k < 105 ? YEL : k < 120 ? '#ff9f1c' : '#ff5a4f'; };
    for (let i = 0; i < N; i += st) { const a = s.slice(i, i + st), p = a.reduce((t, q) => t + (q.p || 0), 0) / a.length, h = p / mx * (H - 40); x.fillStyle = col(p); x.fillRect(X + i / N * W, Y + H - h, Math.max(1, W / N * st) + .5, h); }
    if (s.some(q => q.tg > 0)) { // el objetivo, en blanco por encima, para ver si cumpliste
      const line = (c, w) => { x.strokeStyle = c; x.lineWidth = w; x.lineJoin = 'round'; x.beginPath(); let on = false; for (let i = 0; i < N; i += st) { const t = s[i].tg; if (!(t > 0)) { on = false; continue; } const px = X + i / N * W, py = Y + H - t / mx * (H - 40); if (on) x.lineTo(px, py); else x.moveTo(px, py); on = true; } x.stroke(); };
      line('rgba(0,0,0,.7)', 9); line('#fff', 4); x.fillStyle = '#fff'; x.font = `600 24px ${BAR}`; x.textAlign = 'right'; x.fillText('Línea blanca: objetivo', X + W - 24, Y + 40); x.textAlign = 'left'; }
  }
  const zcol = k => k < 55 ? '#7f8a96' : k < 75 ? '#5aa6ff' : k < 90 ? '#4cc268' : k < 105 ? YEL : k < 120 ? '#ff9f1c' : '#ff5a4f';
  const inTarget = s => { const a = s.filter(q => q.tg > 0 && q.p != null); return a.length ? a.filter(q => Math.abs(q.p - q.tg) <= q.tg * .05).length / a.length * 100 : null; };

  /* ---------- Tarjeta para compartir: 1080 × 1350 ---------- */
  async function card(r) {
    await fonts(); const [c, x] = canvas(1080, 1350), m = sum(r), s = r.samples, pw = r.kind === 'power', pts = pw ? [] : route(r);
    x.fillStyle = BG; x.fillRect(0, 0, 1080, 1350);
    if (pts.length > 1) await map(x, 0, 0, 1080, 820, { pts: pts.map(p => [p.lat, p.lon]), fit: true, pad: 110, padBottom: 60 }); else powerChart(x, 0, 140, 1080, 680, s, r.ftp || 200);
    const gr = x.createLinearGradient(0, 560, 0, 830); gr.addColorStop(0, 'rgba(11,11,11,0)'); gr.addColorStop(1, BG); x.fillStyle = gr; x.fillRect(0, 560, 1080, 270);
    const top = x.createLinearGradient(0, 0, 0, 170); top.addColorStop(0, 'rgba(0,0,0,.6)'); top.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = top; x.fillRect(0, 0, 1080, 170); logo(x, 56, 52, 58);
    x.fillStyle = '#fff'; x.textAlign = 'left'; x.textBaseline = 'alphabetic'; const t = fitText(x, r.title || r.name || 'Entreno', 968, 74); x.fillText(t, 56, pw ? 862 : 880);
    x.fillStyle = '#b3b3b3'; x.font = `500 28px ${BAR}`; x.fillText(when(r).replace(/^./, l => l.toUpperCase()) + (pw ? ', entreno por potencia' : ''), 56, pw ? 906 : 926);
    if (pw) { // entreno por potencia: doce datos en cuatro columnas
      const it = inTarget(s), ftp = r.ftp || 0, hr = m?.avgH > 0;
      stats(x, 56, 968, 968, [['Tiempo', hms(m.time)], ['Distancia', nf(m.dist / 1000, 1) + ' km'], ['Velocidad media', nf(m.avgV * 3.6, 1) + ' km/h'], ['Potencia media', nf(m.avgP) + ' W'],
        ['Normalizada', nf(m.np) + ' W'], ['Potencia máxima', nf(m.maxP) + ' W'], ['Pulso medio', hr ? nf(m.avgH) + ' ppm' : '--'], ['Pulso máximo', hr ? nf(m.maxH) + ' ppm' : '--'],
        ['Cadencia media', m.avgC ? nf(m.avgC) + ' rpm' : '--'], ['Trabajo', nf(m.work / 1000) + ' kJ'], ['Intensidad', ftp ? nf(m.np / ftp, 2) : '--'], ['En el objetivo', it == null ? '--' : nf(it) + ' %']], 4, 50);
      x.fillStyle = '#9aa0a6'; x.font = `500 25px ${BAR}`; x.textAlign = 'left'; x.fillText(`FTP ${nf(ftp)} W. «En el objetivo»: tiempo a menos del 5 % de la potencia que tocaba.`, 56, 1290);
      x.fillStyle = '#6f757c'; x.font = `500 22px ${BAR}`; x.textAlign = 'right'; x.fillText('Hecho con Cota en una Stages SB20', 1024, 1328);
      return blob(c, .92);
    }
    const hr = m?.avgH > 0, items = [['Distancia', nf(m.dist / 1000, m.dist < 1e5 ? 1 : 0) + ' km'], ['Tiempo', hms(m.time)], ['Subida', nf(m.up) + ' m'], ['Potencia media', nf(m.avgP) + ' W'], hr ? ['Pulso medio', nf(m.avgH) + ' ppm'] : ['Normalizada', nf(m.np) + ' W'], ['Velocidad media', nf(m.avgV * 3.6, 1) + ' km/h']];
    stats(x, 56, 1000, 968, items);
    if (!pw) profile(x, 56, 1236, 968, 70, s); else { x.fillStyle = '#9aa0a6'; x.font = `500 25px ${BAR}`; x.fillText(`FTP ${nf(r.ftp)} W`, 56, 1290); }
    x.fillStyle = '#6f757c'; x.font = `500 22px ${BAR}`; x.textAlign = 'right'; x.fillText('Hecho con Cota en una Stages SB20', 1024, 1328);
    return blob(c, .92);
  }

  /* ---------- Tres capturas de distintos momentos del recorrido: 1080 × 1080 ---------- */
  function moments(r) {
    const s = r.samples.filter(q => q.lat != null && q.d != null); if (s.length < 30) return [];
    const D = s[s.length - 1].d, at = f => { const d = D * f; let i = 0; while (i < s.length - 1 && s[i].d < d) i++; return i; };
    let top = 0; s.forEach((q, i) => { if ((q.e ?? -1e9) > (s[top].e ?? -1e9)) top = i; });
    const marks = [{ i: at(.18), why: 'Primeros kilómetros' }, { i: at(.55), why: 'Mitad del recorrido' }, { i: at(.93), why: 'Recta final' }];
    const tf = s[top].d / D; if (tf > .25 && tf < .85) { const k = marks.reduce((b, m, j) => Math.abs(s[m.i].d - s[top].d) < Math.abs(s[marks[b].i].d - s[top].d) ? j : b, 0); marks[k] = { i: top, why: 'Punto más alto' }; }
    return marks.sort((a, b) => a.i - b.i).map(m => ({ ...m, s }));
  }
  async function shots(r) {
    await fonts(); const pts = route(r), out = [], ms = moments(r); if (!ms.length) return out;
    for (const [n, mo] of ms.entries()) {
      const q = mo.s[mo.i], all = r.samples, k = all.indexOf(q), win = all.slice(Math.max(0, k - 30), k + 1), av = f => { const v = win.map(f).filter(v => v != null && v > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
      const [c, x] = canvas(1080, 1080); x.fillStyle = BG; x.fillRect(0, 0, 1080, 1080);
      let upto = 0; for (let i = 0; i < pts.length; i++) if (pts[i].d <= q.d) upto = i;
      await map(x, 0, 0, 1080, 1080, { pts: pts.map(p => [p.lat, p.lon]), center: [q.lat, q.lon], z: 15, upto, dot: [q.lat, q.lon], ends: false, dim: .12 });
      const top = x.createLinearGradient(0, 0, 0, 180); top.addColorStop(0, 'rgba(0,0,0,.7)'); top.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = top; x.fillRect(0, 0, 1080, 180); logo(x, 48, 44, 50);
      x.fillStyle = '#fff'; x.textAlign = 'right'; x.textBaseline = 'middle'; x.font = `600 30px ${COND}`; x.fillText(`${n + 1} de ${ms.length}`, 1032, 70);
      const bot = x.createLinearGradient(0, 700, 0, 1080); bot.addColorStop(0, 'rgba(0,0,0,0)'); bot.addColorStop(.45, 'rgba(0,0,0,.72)'); bot.addColorStop(1, 'rgba(0,0,0,.9)'); x.fillStyle = bot; x.fillRect(0, 700, 1080, 380);
      x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillStyle = YEL; x.font = `600 30px ${COND}`; x.fillText(mo.why, 56, 858);
      x.fillStyle = '#fff'; x.font = `700 86px ${COND}`; x.fillText(`Km ${nf(q.d / 1000, 1)}`, 56, 940);
      const t = hms(k), w = x.measureText(`Km ${nf(q.d / 1000, 1)}`).width; x.fillStyle = '#c9c9c9'; x.font = `600 52px ${COND}`; x.fillText(t, 56 + w + 28, 940);
      const it = [['Altitud', nf(q.e ?? 0) + ' m'], ['Potencia', nf(av(v => v.p)) + ' W'], ...(av(v => v.h) ? [['Pulso', nf(av(v => v.h)) + ' ppm']] : [['Cadencia', nf(av(v => v.c)) + ' rpm']]), ['Pendiente', nf(q.g ?? 0, 1) + ' %']];
      x.font = `500 24px ${BAR}`; let cx = 56; for (const [a, b] of it) { x.fillStyle = '#9aa0a6'; x.font = `500 24px ${BAR}`; x.fillText(a, cx, 998); x.fillStyle = '#fff'; x.font = `700 44px ${COND}`; x.fillText(b, cx, 1044); cx += 245; }
      out.push({ blob: await blob(c, .9), label: `${mo.why}, km ${nf(q.d / 1000, 1)}` });
    }
    return out;
  }
  /* ---------- Entreno objetivo (lo que tocaba hacer): 1080 × 1350 ---------- */
  async function plan(p, ftp, sub) {
    await fonts(); const [c, x] = canvas(1080, 1350), B = p.blocks || [], T = B.reduce((t, b) => t + b.s, 0) || 1, W = 968, X0 = 56;
    x.fillStyle = BG; x.fillRect(0, 0, 1080, 1350); logo(x, 56, 52, 58);
    x.fillStyle = '#fff'; x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillText(fitText(x, p.name || 'Entreno', 968, 70), 56, 205);
    x.fillStyle = '#b3b3b3'; x.font = `500 28px ${BAR}`; x.fillText(sub || 'Entreno objetivo por potencia', 56, 250);
    const Y0 = 290, H = 440, top = Math.max(125, ...B.map(b => (b.p || 0) + 12)), Y = q => Y0 + H - Math.min(q, top) / top * (H - 10); let a = 0;
    x.fillStyle = '#15171a'; x.fillRect(X0, Y0, W, H); x.font = `700 26px ${COND}`; x.textAlign = 'center';
    for (const b of B) {
      const X = X0 + a / T * W, bw = b.s / T * W, y = Y(b.p || 0); x.fillStyle = b.hz ? '#c58af9' : zcol(b.p || 0); x.fillRect(X, y, Math.max(1, bw - (bw > 4 ? 2 : 0)), Y0 + H - y);
      if ((b.pos || b.sw) && bw > 2) for (const [s0, s1] of self.Core.pieSpans(b)) { const sx = X + s0 / T * W, sw = (s1 - s0) / T * W; x.save(); x.beginPath(); x.rect(sx, y, Math.max(1, Math.min(sw, X + bw - 2 - sx)), Y0 + H - y); x.clip(); x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 6; x.beginPath(); for (let k = -H; k < sw + H; k += 20) { x.moveTo(sx + k, Y0 + H); x.lineTo(sx + k + H, Y0); } x.stroke(); x.restore(); }
      if (bw > 60) { x.fillStyle = '#fff'; x.fillText(b.man ? 'A tope' : b.hz ? 'Z' + b.hz : ftp ? nf(ftp * b.p / 100) + ' W' : nf(b.p) + ' %', X + bw / 2, Math.max(Y0 + 30, y - 10)); }
      a += b.s; }
    x.setLineDash([10, 8]); x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = 2; x.beginPath(); x.moveTo(X0, Y(100)); x.lineTo(X0 + W, Y(100)); x.stroke(); x.setLineDash([]);
    x.fillStyle = '#fff'; x.font = `600 22px ${BAR}`; x.textAlign = 'right'; x.fillText('FTP', X0 + W - 10, Y(100) - 8);
    const pw = B.filter(b => !b.hz), avg = pw.reduce((t, b) => t + b.s * b.p, 0) / (pw.reduce((t, b) => t + b.s, 0) || 1), up = B.reduce((t, b) => t + self.Core.pieTime(b), 0);
    stats(x, 56, 795, 968, [['Duración', hms(T)], ['Bloques', nf(B.length)], ['Intensidad media', nf(avg) + ' %'], ftp ? ['Trabajo previsto', nf(pw.reduce((t, b) => t + b.s * b.p / 100 * ftp, 0) / 1000) + ' kJ'] : ['De pie', hms(up)]], 4, 52);
    const L = B.length > 20 ? B.slice(0, 19) : B, two = L.length > 10, rows = two ? Math.ceil(L.length / 2) : L.length, lh = Math.min(46, 330 / Math.max(1, rows)), cw = two ? 484 : 968; let t0 = 0;
    x.textAlign = 'left'; x.font = `600 ${Math.round(lh * .66)}px ${COND}`;
    L.forEach((b, i) => { const cx = 56 + (two && i >= rows ? cw : 0), cy = 945 + (i % rows) * lh + lh * .7;
      x.fillStyle = b.hz ? '#c58af9' : zcol(b.p || 0); x.fillRect(cx, cy - lh * .5, 8, lh * .6);
      x.fillStyle = '#9aa0a6'; x.fillText(hms(t0), cx + 20, cy); x.fillStyle = '#fff';
      x.fillText([hms(b.s), b.man ? 'test a tope, carga a mano' : b.hz ? 'pulso en zona ' + b.hz : (ftp ? nf(ftp * b.p / 100) + ' W (' + nf(b.p) + ' %)' : nf(b.p) + ' %'), b.c ? b.c + ' rpm' : '', b.sw ? 'saltos cada ' + b.sw + ' s' : b.pos === 'pie' ? 'de pie' : ''].filter(Boolean).join(', '), cx + 20 + lh * 2.1, cy); t0 += b.s; });
    if (B.length > L.length) { x.fillStyle = '#9aa0a6'; x.fillText(`Y ${B.length - L.length} bloques más`, 56 + (two ? cw : 0), 945 + rows * lh + lh * .7); }
    x.fillStyle = '#6f757c'; x.font = `500 22px ${BAR}`; x.textAlign = 'right'; x.fillText('Hecho con Cota en una Stages SB20', 1024, 1328);
    return blob(c, .92);
  }

  self.CotaImg = { card, shots, moments, map, plan };
})();
