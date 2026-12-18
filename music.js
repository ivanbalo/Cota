/* Música electrónica generada al momento, sin archivos ni canciones. Cuatro estilos y uno sorpresa.
   Suena como un tema: estribillo que se repite, partes que cambian cada 8 compases, batería en estéreo y tempo fijo.
   La intensidad sale del % del FTP de cada bloque: en la recuperación suena suave y en las series entra todo.
   Antes de una serie más dura hay subidón y el golpe cae justo en el cambio. Cada entreno suena distinto.
   Modo espera (lobby): un tema continuo, con sus subidones, para la TV cuando nadie entrena. */
(function (root) {
'use strict';
const hz = n => 440 * 2 ** ((n - 69) / 12), MINOR = [0, 2, 3, 5, 7, 8, 10];
const levelOf = p => p < 56 ? 0 : p < 76 ? 1 : p < 91 ? 2 : p < 106 ? 3 : p < 121 ? 4 : 5;
/* bpm: tempo fijo del estilo. kick: [frecuencia inicial, final, caída del tono, duración, saturación]. prog: acordes en grados de la escala menor. */
const STYLES = {
  techno: { name: 'Techno', bpm: 132, kick: [155, 45, .07, .45, 3], bass: 'rolling', prog: [[0, 0, 0, 0], [0, 0, 5, 3], [0, 5, 0, 6]], pad: 'dark', lead: 'acid', piano: false, arp: false },
  bacalao: { name: 'Bacalao 90', bpm: 140, kick: [200, 52, .045, .32, 5], bass: 'offbeat', prog: [[0, 6, 5, 6], [0, 5, 6, 0], [0, 3, 6, 5], [5, 3, 0, 6]], pad: 'string', lead: 'hoover', piano: true, arp: true },
  edm: { name: 'EDM, estilo Guetta', bpm: 128, kick: [175, 47, .05, .42, 2.4], bass: 'pump', prog: [[5, 3, 0, 4], [0, 5, 2, 6], [5, 6, 0, 0], [3, 5, 0, 6]], pad: 'supersaw', lead: 'pluck', piano: true, arp: false },
  euro: { name: 'Eurodance 90', bpm: 136, kick: [165, 48, .055, .38, 2.4], bass: 'octave', prog: [[0, 5, 6, 0], [0, 5, 2, 6], [0, 3, 6, 2], [5, 6, 0, 4]], pad: 'string', lead: 'square', piano: true, arp: true }
};
const GENRES = [...Object.entries(STYLES).map(([k, s]) => [k, s.name]), ['sorpresa', 'Sorpresa']];
const HATS = [205.3, 304.4, 369.6, 522.7, 540, 800]; // frecuencias metálicas de un charles de caja de ritmos

class Techno {
  constructor(ctx, opts = {}) {
    if (typeof opts === 'number') opts = { seed: opts };
    this.ctx = ctx; this.r = ((opts.seed ?? Math.random() * 1e9) >>> 0) || 1; this.lite = !!opts.lite; this.lobby = !!opts.lobby; this.fixed = !!opts.fixed;
    const g = opts.genre in STYLES ? opts.genre : Object.keys(STYLES)[Math.floor(this.rnd() * 4)]; this.genre = g; this.S = STYLES[g];
    this.bpm = this.S.bpm + Math.floor(this.rnd() * 3) - 1; this.step = 0; this.bar = 0; this.next = 0; this.L = this.lobby ? 2 : 0; this.key = null; this.ahead = null; this.rise = null;
    this.root = 33 + Math.floor(this.rnd() * 9); // tonalidad distinta cada vez
    const c = ctx, G = (v, to) => { const n = c.createGain(); n.gain.value = v; if (to) n.connect(to); return n; }, F = (type, f, q, to) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; if (to) n.connect(to); return n; };
    // Mezcla: todo pasa por un compresor suave y un limitador; el bombo empuja al resto (sidechain)
    this.vol = G(.6, opts.out || c.destination);
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -8; lim.knee.value = 3; lim.ratio.value = 20; lim.attack.value = .001; lim.release.value = .1; lim.connect(G(1.45, this.vol));
    const glue = c.createDynamicsCompressor(); glue.threshold.value = -20; glue.ratio.value = 2.5; glue.attack.value = .015; glue.release.value = .25; glue.connect(lim);
    this.tone = F('lowpass', 19000, .5, glue); this.out = G(.75, this.tone);
    this.hp = F('highpass', 20, .7, this.out); this.duck = G(1, this.hp);
    const sat = amt => { const w = c.createWaveShaper(), k = new Float32Array(2049); for (let i = 0; i < 2049; i++) k[i] = Math.tanh((i / 1024 - 1) * amt) / Math.tanh(amt); w.curve = k; return w; };
    this.kbus = sat(this.S.kick[4]); this.kbus.connect(G(.95, this.out));
    this.drive = sat(2); this.drive.connect(G(.55, this.duck));
    // Eco en estéreo, a izquierda y derecha
    const mkDelay = pan => { const d = c.createDelay(2), fb = G(.33), f = F('bandpass', 1800, .6); d.connect(f); f.connect(fb); fb.connect(d); f.connect(this.pan(pan, G(.6, this.duck))); return d; };
    this.dl = mkDelay(-.6); this.dr = mkDelay(.6); this.delay = G(1); this.delay.connect(this.dl); this.delay.connect(this.dr);
    // Reverberación generada, en estéreo
    const n = c.sampleRate, ir = c.createBuffer(2, Math.floor(n * (this.lite ? 1.6 : 2.6)), n);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (this.rnd() * 2 - 1) * (1 - i / d.length) ** 3.4; }
    this.verb = c.createConvolver(); this.verb.buffer = ir; this.verb.connect(F('highpass', 300, .5, G(.4, this.duck)));
    this.noise = c.createBuffer(1, n * 2, n); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = this.rnd() * 2 - 1;
    this.prog = this.pick(this.S.prog); this.compose(true); this.sync();
  }
  rnd() { this.r = (this.r * 1664525 + 1013904223) >>> 0; return this.r / 4294967296; }
  pick(a) { return a[Math.floor(this.rnd() * a.length)]; }
  pan(p, to) { const c = this.ctx; const s = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); if (s.pan) s.pan.value = p; if (to) s.connect(to); return s; }
  note(deg, oct = 0) { return this.root + 12 * (oct + Math.floor(deg / 7)) + MINOR[((deg % 7) + 7) % 7]; }
  chord(bar = this.bar) { const d = this.prog[Math.floor(bar / (this.S.bass === 'rolling' ? 2 : 1)) % 4]; return [d, d + 2, d + 4, d + 6]; } // con séptima
  /* El estribillo: un motivo de un compás que se repite, con la segunda vuelta variada. Se renueva cada 32 compases. */
  compose(first) {
    const R = [[0, 3, 6, 10, 12], [0, 2, 4, 7, 10, 12], [0, 3, 6, 8, 11, 14], [0, 4, 6, 10, 14], [2, 4, 6, 10, 12, 14]], rh = this.pick(R), contour = this.pick([[0, 2, 4, 2, 0, 4], [4, 2, 0, 2, 4, 6], [0, 0, 4, 2, 6, 4], [7, 4, 2, 4, 0, 2]]);
    this.hook = new Array(16).fill(null); rh.forEach((s, i) => { this.hook[s] = { d: contour[i % contour.length], len: (rh[i + 1] ?? 16) - s }; });
    this.hook2 = this.hook.map((h, i) => h && i >= 10 ? { ...h, d: h.d + this.pick([1, 2, -1]) } : h);
    this.acid = Array.from({ length: 16 }, (_, i) => this.rnd() < (i % 4 === 0 ? .55 : .62) ? { d: this.pick([0, 0, 0, 2, 4, 6, 7, -1]), up: this.rnd() < .22, a: this.rnd() < .3, sl: this.rnd() < .2 } : null);
    this.pianoPat = this.pick([[0, 3, 6, 10, 12], [2, 6, 10, 14], [0, 3, 6, 9, 12, 14], [3, 6, 11, 14], [0, 6, 8, 14]]);
    this.arpPat = this.pick([[0, 1, 2, 3, 2, 1, 0, 1], [0, 2, 1, 3, 0, 2, 1, 3], [0, 1, 2, 1, 3, 2, 1, 2]]);
    this.hatPat = Array.from({ length: 16 }, (_, i) => i % 2 ? this.rnd() < .9 : this.rnd() < .35);
    this.perc = Array.from({ length: 16 }, (_, i) => i % 4 !== 0 && this.rnd() < .22);
    this.fill = this.pick(['roll', 'flam', 'toms', 'cut']);
    if (!first && this.rnd() < .35) this.prog = this.pick(this.S.prog);
  }
  /* Parte del tema según el compás: A (base), B (estribillo), C (todo), D (respiro). Cada una dura 8 compases. */
  part() { return ['A', 'B', 'C', 'B', 'A', 'C', 'D', 'C'][Math.floor(this.bar / 8) % 8]; }
  env(to, t, v, a, d) { const g = this.ctx.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(.0002, v), t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); g.connect(to); return g; }
  osc(type, f, t, d, to) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.connect(to); o.start(t); o.stop(t + d + .05); return o; }
  hiss(type, f, q, t, d, v, to = this.duck, a = .001) { const s = this.ctx.createBufferSource(), b = this.ctx.createBiquadFilter(); s.buffer = this.noise; s.loop = true; b.type = type; b.frequency.setValueAtTime(f, t); b.Q.value = q; s.connect(b); b.connect(this.env(to, t, v, a, d)); s.start(t, this.rnd() * 1.5); s.stop(t + a + d + .05); return b; }
  /* --- Batería --- */
  kick(t, v) {
    const [f0, f1, pt, dec] = this.S.kick, o = this.osc('sine', f0, t, dec + .05, this.env(this.kbus, t, v, .001, dec)); o.frequency.exponentialRampToValueAtTime(f1, t + pt);
    this.osc('triangle', f0 * 2.4, t, .015, this.env(this.kbus, t, v * .55, .0008, .014)); this.hiss('highpass', 3000, .6, t, .008, v * .3, this.kbus);
    const g = this.duck.gain; g.cancelScheduledValues(t); g.setValueAtTime(this.S.bass === 'pump' ? .1 : .3, t + .003); g.setTargetAtTime(1, t + .02, 60 / this.bpm * (this.S.bass === 'pump' ? .28 : .16));
  }
  clap(t, v) { const p = this.pan(.05, this.out); for (const o of [0, .008, .017, .027]) this.hiss('bandpass', 1250, 1.2, t + o, o < .027 ? .009 : .18, v, p); this.hiss('bandpass', 1500, .7, t + .027, .3, v * .35, this.verb); this.hiss('highpass', 4500, .5, t, .05, v * .25, p); }
  snare(t, v) { this.hiss('bandpass', 2600, .6, t, .12, v, this.out); this.osc('triangle', 190, t, .08, this.env(this.out, t, v * .6, .001, .07)); }
  hat(t, v, open, pan = 0) {
    const p = this.pan(pan, this.duck), f = this.ctx.createBiquadFilter(), h = this.ctx.createBiquadFilter(), e = this.env(p, t, v, .001, open ? .22 : .04); f.type = 'bandpass'; f.frequency.value = 10000; f.Q.value = .8; h.type = 'highpass'; h.frequency.value = 7000; f.connect(h); h.connect(e);
    if (this.lite) { const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.connect(f); s.start(t, this.rnd()); s.stop(t + .3); return; }
    for (const k of HATS) this.osc('square', k * 1.3, t, open ? .25 : .06, f);
  }
  ride(t, v) { const p = this.pan(.35, this.duck); this.hiss('bandpass', 9000, 2, t, .45, v, p); this.osc('square', 4300, t, .3, this.env(p, t, v * .12, .001, .3)); }
  shaker(t, v, pan) { this.hiss('bandpass', 8000, 1.5, t, .05, v, this.pan(pan, this.duck), .012); }
  rim(t, v) { this.osc('triangle', 1700, t, .03, this.env(this.pan(-.3, this.duck), t, v, .0005, .03)); this.hiss('bandpass', 3000, 3, t, .02, v * .5); }
  crash(t, v) { this.hiss('highpass', 3500, .5, t, 2.4, v, this.pan(-.2, this.out)); this.hiss('highpass', 5000, .5, t, 2.6, v * .6, this.verb); }
  tom(t, n, v) { const o = this.osc('sine', hz(n), t, .22, this.env(this.out, t, v, .001, .2)); o.frequency.exponentialRampToValueAtTime(hz(n - 7), t + .2); }
  /* --- Sintes --- */
  saw(n, t, d, v, cut, q, voices = 2, spread = 12, to = this.duck, sends = [], type = 'sawtooth', glide = 0, wide = 0) {
    if (this.lite) voices = Math.min(voices, 2);
    const f = this.ctx.createBiquadFilter(), e = this.env(to, t, v, .006, d); f.type = 'lowpass'; f.Q.value = q; f.frequency.setValueAtTime(cut, t); f.frequency.exponentialRampToValueAtTime(Math.max(140, cut * .3), t + d); f.connect(e); for (const s of sends) e.connect(s);
    for (let i = 0; i < voices; i++) { const x = voices < 2 ? 0 : i / (voices - 1) * 2 - 1, dest = wide ? this.pan(x * wide, f) : f, o = this.osc(type, hz(n + glide), t, d, dest); o.detune.value = spread * x; if (glide) o.frequency.exponentialRampToValueAtTime(hz(n), t + .08); }
  }
  piano(n, t, v, pan = 0) { const p = this.pan(pan, this.duck); for (const [k, a, d] of [[1, 1, .8], [2, .5, .5], [3, .22, .32], [4, .12, .2], [5, .06, .14]]) this.osc('sine', hz(n) * k * (1 + (k > 1 ? .0012 * k : 0)), t, d, this.env(p, t, v * a, .002, d)).connect(this.verb); }
  hoover(n, t, d, v) { // el «hoover» de la makina: sierras desafinadas que caen de tono
    const f = this.ctx.createBiquadFilter(), e = this.env(this.duck, t, v, .02, d); f.type = 'lowpass'; f.frequency.value = 2800; f.Q.value = 2; f.connect(e); e.connect(this.verb); e.connect(this.delay);
    for (const [k, det, p] of [[1, -24, -.5], [1, 21, .5], [.5, 7, 0], [2, -9, .2]]) { const o = this.osc(k === 1 ? 'sawtooth' : 'square', hz(n + 4) * k, t, d, this.pan(p, f)); o.detune.value = det; o.frequency.exponentialRampToValueAtTime(hz(n) * k, t + .13); o.detune.linearRampToValueAtTime(det - 70, t + d); }
  }
  pad(t, d, v, notes) {
    const S = this.S.pad, big = S === 'supersaw';
    for (const n of notes) this.saw(n, t, d, v, big ? 4200 : S === 'dark' ? 1000 : 2400, .7, big ? 5 : 3, big ? 34 : 14, this.duck, [this.verb], 'sawtooth', 0, .8);
  }
  impact(t, up) {
    this.crash(t, up ? .5 : .25);
    if (up) { const o = this.osc('sine', 120, t, 1.4, this.env(this.out, t, .85, .002, 1.3)); o.frequency.exponentialRampToValueAtTime(30, t + 1.2); }
    else { const b = this.hiss('lowpass', 7000, .7, t, 1.8, .18, this.verb, .15); b.frequency.exponentialRampToValueAtTime(280, t + 1.8); }
    this.hp.frequency.cancelScheduledValues(t); this.hp.frequency.setValueAtTime(20, t);
  }
  riser(t, d) {
    const b = this.hiss('bandpass', 300, 1.2, t, .06, .3, this.out, Math.max(.2, d - .06)); b.frequency.exponentialRampToValueAtTime(11000, t + d);
    const o = this.osc('sawtooth', hz(this.root + 12), t, d, this.env(this.verb, t, .15, Math.max(.2, d - .05), .05)); o.frequency.exponentialRampToValueAtTime(hz(this.root + 48), t + d);
    this.hp.frequency.cancelScheduledValues(t); this.hp.frequency.setValueAtTime(20, t); this.hp.frequency.exponentialRampToValueAtTime(this.S.bass === 'pump' ? 1000 : 500, t + d * .98);
  }
  /* Un paso de semicorchea */
  play(i, t) {
    const S = this.S, s16 = 60 / this.bpm / 4, b = i % 4, bar = this.bar, rise = this.rise, left = rise ? rise.at - t : 99, building = left < 12;
    let L = this.L; const part = this.part();
    if (part === 'D' && L >= 2 && !building && !this.lobby) L = Math.max(1, L - 2); // respiro de 8 compases, sin quitar el bombo
    const phraseEnd = bar % 8 === 7, ch = this.chord(), nx = this.chord(bar + 1), hook = bar % 2 ? this.hook2 : this.hook;
    if (left < s16 * 2 && left > -s16) return; // silencio justo antes del golpe
    // Bombo a negras: no calla nunca, salvo el último compás del subidón
    if (!(left > 0 && left <= s16 * 16) && b === 0 && !(phraseEnd && i >= 12 && this.fill === 'cut' && L >= 2)) this.kick(t, L ? .95 : .7);
    // Subidón: redoble que acelera
    if (building && left > 0) { const every = left > 6 ? 4 : left > 3 ? 2 : 1, k = 1 - Math.min(1, left / 12); if (i % every === 0) { this.snare(t, .14 + .42 * k); if (every === 1 && left < 1.6) this.snare(t + s16 / 2, .16 + .42 * k); } }
    // Percusión
    if (L >= 2 && (i === 4 || i === 12) && !building) this.clap(t, .55);
    if (b === 2) this.hat(t, L ? .26 + L * .03 : .14, true, .25);
    if (L >= 1 && b !== 2 && this.hatPat[i]) this.hat(t, b === 0 ? .08 : .14, false, i % 4 === 1 ? -.35 : .35);
    if (L >= 3 && !this.lite) this.shaker(t + s16 * .5, .06 + (i % 2) * .04, i % 2 ? .5 : -.5);
    if (L >= 4 && b % 2 === 0 && part !== 'D') this.ride(t, .1);
    if (L >= 2 && this.perc[i] && !building) this.rim(t, .25);
    if (L >= 2 && i === 0 && bar % 8 === 0) this.crash(t, .2 + L * .04);
    if (phraseEnd && L >= 2 && i >= 12 && !building) { if (this.fill === 'roll') this.snare(t, .2 + (i - 12) * .08); else if (this.fill === 'toms') this.tom(t, this.root + 31 - (i - 12) * 4, .5); else if (this.fill === 'flam' && b % 2 === 0) this.clap(t, .45); }
    // Bajo, con una capa sub debajo
    const r = this.note(ch[0], 0);
    if (S.bass === 'rolling' && b && L >= 1) this.saw(r + (L >= 3 && i === 14 ? 7 : 0), t, s16 * 1.05, [0, .26, .28, .3, .3, .32][L], 200 + L * 90, 4, 2, 8, this.drive);
    if (S.bass === 'offbeat' && b === 2 && L >= 1) { this.saw(r, t, s16 * 1.7, .34, 800 + L * 160, 3, 2, 10, this.drive, [], 'square'); this.saw(r + 12, t, s16 * 1.2, .12, 1600, 2); }
    if (S.bass === 'octave' && b % 2 === 0 && L >= 1) this.saw(r + (b === 2 ? 12 : 0), t, s16 * 1.6, b === 2 ? .3 : .24, 1000 + L * 130, 3, 2, 8, this.drive);
    if (S.bass === 'pump' && L >= 1 && (b === 2 || (L >= 3 && b === 3))) this.saw(r, t, s16 * (b === 2 ? 1.9 : .9), .3, 700 + L * 170, 2, 3, 14, this.drive);
    if (L >= 1 && i === 0 && S.bass !== 'rolling') this.osc('sine', hz(r - 12), t, s16 * 15, this.env(this.duck, t, .22, .01, s16 * 14));
    // Acordes: colchón en la recuperación y en el respiro; golpes rítmicos cuando aprieta
    if (i === 0 && (L <= 2 || building || part === 'D' || (S.pad === 'supersaw' && L >= 4))) this.pad(t, s16 * 15.5, L <= 1 ? .1 : .055, ch.slice(0, 3).map(d => this.note(d, 2)).concat([this.note(ch[0], S.pad === 'supersaw' ? 3 : 1)]));
    if (S.pad === 'supersaw' && L >= 3 && !building && part !== 'D' && b === 2) for (const d of ch.slice(0, 3)) this.saw(this.note(d, 2), t, s16 * 1.4, .06, 5200, 1, 5, 30, this.duck, [this.verb], 'sawtooth', 0, .9);
    if (S.piano && L <= 4 && part !== 'A' && this.pianoPat.includes(i)) (i >= 12 && this.rnd() < .4 ? nx : ch).slice(0, 3).forEach((d, k) => this.piano(this.note(d, 2), t, .09 + (L <= 1 ? .03 : 0), (k - 1) * .3));
    if (S.pad === 'dark' && L >= 1 && L <= 3 && [3, 6, 11].includes(i) && bar % 2) for (const d of ch.slice(0, 3)) this.saw(this.note(d, 2), t, .18, .09 + L * .02, 900 + L * 600, 2, 2, 8, this.duck, [this.delay, this.verb]);
    if (S.arp && L >= 2 && part !== 'D' && i % 2 === 0) { const k = this.arpPat[(i >> 1) % 8]; this.saw(this.note(ch[k % 4], 3), t, .09, .05 + (L - 2) * .01, 4000, 3, 1, 0, this.duck, [this.delay], 'square'); }
    // Estribillo: entra en las partes B y C, y siempre en las series duras
    const playHook = L >= 3 || (L === 2 && part === 'C');
    const h = hook[i], a = this.acid[i];
    if (S.lead === 'acid' && L >= 3 && a) this.saw(this.note(a.d + ch[0], a.up ? 1 : 0), t, a.sl ? s16 * 1.9 : a.a ? .2 : .12, a.a ? .3 : .22, (a.a ? 3400 : 1500) * (1 + (L - 3) * .4) * (1 + .45 * Math.sin(bar / 2.3)), 14, 1, 0, this.drive, [this.delay], 'sawtooth', a.sl ? -2 : 0);
    if (S.lead === 'acid' && L >= 4 && part === 'C' && h) this.saw(this.note(ch[0] + h.d, 3), t, s16 * Math.min(4, h.len), .07, 3000, 2, 2, 10, this.duck, [this.delay, this.verb], 'square');
    if (S.lead === 'hoover' && playHook && part !== 'A' && h) this.hoover(this.note(ch[0] + h.d, 2), t, s16 * Math.min(6, h.len + 1), .13 + (L - 3) * .03);
    if (S.lead === 'pluck' && playHook && h) this.saw(this.note(ch[0] + h.d, 3), t, s16 * Math.min(3, h.len) + .05, .13, 6500, 2, 4, 22, this.duck, [this.delay, this.verb], 'sawtooth', 0, .6);
    if (S.lead === 'square' && playHook && h) this.saw(this.note(ch[0] + h.d, 3), t, s16 * Math.min(4, h.len), .1 + (L - 3) * .02, 4200, 2, 2, 12, this.duck, [this.delay, this.verb], 'square', i % 4 ? 0 : 1.5, .3);
    if (L >= 5 && i === 0 && bar % 4 === 0 && S.lead !== 'acid') this.hiss('bandpass', 950, 7, t, .5, .16, this.verb); // grito de pista
  }
  /* st: { pct, key, next: { p, in } }. `until` en segundos del reloj de audio. En modo espera, st se ignora. */
  advance(until, st = {}) {
    const now = this.ctx.currentTime; if (this.next < now) this.next = now + .06;
    if (this.lobby) return this.lobbyRun(until);
    if (this.ahead && this.ahead.key !== st.key) this.ahead = null;
    const nx = !this.ahead && st.next && st.next.in < 16 ? { at: now + st.next.in, L: levelOf(st.next.p) } : null;
    if (nx && !this.rise && nx.L > this.L && nx.at - now > 1.2) { this.rise = nx; const d = Math.min(12, nx.at - now); this.riser(Math.max(now, nx.at - d), d); } else if (this.rise) { if (nx && nx.L > this.L) this.rise.at = nx.at; else { this.rise = null; this.hp.frequency.cancelScheduledValues(now); this.hp.frequency.setTargetAtTime(20, now, .2); } }
    const want = this.ahead ? this.ahead.L : levelOf(st.pct), jump = this.key !== null && this.key !== st.key && !this.ahead && !this.came; if (this.key !== st.key) this.came = false; this.key = st.key;
    while (this.next < until) {
      if (nx && !this.ahead && this.next >= nx.at - .03) { this.next = Math.max(now + .02, nx.at); this.step = 0; this.bar = 0; const up = nx.L > this.L; this.L = nx.L; this.ahead = { key: st.key, L: nx.L }; this.came = true; this.rise = null; this.impact(this.next, up); if (up) this.compose(); }
      else if (this.L !== want && !this.ahead && (this.step === 0 || (jump && this.step % 4 === 0))) { const up = want > this.L; this.L = want; this.impact(this.next, up); }
      this.tick();
    }
  }
  /* Espera: tema continuo de 32 compases que sube y baja solo: groove, estribillo, subidón de 4 compases y golpe a tope */
  lobbyRun(until) {
    while (this.next < until) {
      if (this.step === 0) {
        const p = this.bar % 32, bar = 60 / this.bpm * 4;
        this.L = p < 8 ? 2 : p < 16 ? 3 : p < 28 ? 4 : 3;
        if (p === 28) { this.rise = { at: this.next + bar * 4 }; this.riser(this.next, bar * 4); }
        if (p === 0 && this.bar) { this.rise = null; this.impact(this.next, true); }
      }
      this.tick();
    }
  }
  tick() { this.play(this.step, this.next); this.next += 60 / this.bpm / 4; if (++this.step === 16) { this.step = 0; if (++this.bar % 32 === 0 && !this.fixed) this.compose(); } }
  sync() { const b = 60 / this.bpm; this.dl.delayTime.value = b * .75; this.dr.delayTime.value = b * .5; }
  muffle(on) { this.tone.frequency.setTargetAtTime(on ? 260 : 19000, this.ctx.currentTime, .25); }
  volume(v) { this.vol.gain.setTargetAtTime(v * v, this.ctx.currentTime, .05); }
}
root.Techno = Techno; root.technoLevel = levelOf; root.MUSIC_GENRES = GENRES;
})(typeof self !== 'undefined' ? self : globalThis);
