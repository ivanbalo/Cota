/* Música electrónica generada al momento, sin archivos ni canciones. Cuatro estilos y uno sorpresa.
   La intensidad sale del % del FTP de cada bloque: en la recuperación suena suave y en las series, a tope.
   Antes de un escalón de subida hay subidón (redoble, barrido y un silencio), y el golpe cae justo en el cambio.
   Cada entreno tiene su semilla: tonalidad, acordes, ritmos y melodías cambian cada vez. */
(function (root) {
'use strict';
const hz = n => 440 * 2 ** ((n - 69) / 12), MINOR = [0, 2, 3, 5, 7, 8, 10];
const levelOf = p => p < 56 ? 0 : p < 76 ? 1 : p < 91 ? 2 : p < 106 ? 3 : p < 121 ? 4 : 5;
/* Por estilo: tempo en cada nivel de esfuerzo, bombo, bajo, acordes posibles (grados de la escala menor) y qué instrumentos lleva. */
const STYLES = {
  techno: { name: 'Techno', bpm: [128, 130, 132, 134, 137, 140], kick: [150, 46, .07, .42, 2.6], bass: 'rolling', prog: [[0, 0, 0, 0], [0, 0, 5, 0], [0, 0, 3, 0]], pad: 'dark', lead: 'acid', piano: false },
  bacalao: { name: 'Bacalao 90', bpm: [134, 136, 138, 140, 143, 146], kick: [190, 50, .05, .34, 4.5], bass: 'offbeat', prog: [[0, 6, 5, 6], [0, 5, 6, 0], [0, 3, 6, 5], [0, 5, 3, 4]], pad: 'string', lead: 'hoover', piano: true },
  edm: { name: 'EDM, estilo Guetta', bpm: [126, 126, 128, 128, 128, 128], kick: [170, 48, .055, .4, 2], bass: 'pump', prog: [[5, 3, 0, 4], [0, 5, 2, 6], [5, 6, 0, 0], [3, 5, 0, 6], [0, 6, 5, 6]], pad: 'supersaw', lead: 'pluck', piano: true },
  euro: { name: 'Eurodance 90', bpm: [128, 130, 132, 134, 136, 138], kick: [160, 47, .06, .38, 2.2], bass: 'octave', prog: [[0, 5, 6, 0], [0, 5, 2, 6], [0, 3, 6, 2], [5, 6, 0, 0]], pad: 'string', lead: 'square', piano: true }
};
const GENRES = [...Object.entries(STYLES).map(([k, s]) => [k, s.name]), ['sorpresa', 'Sorpresa']];

class Techno {
  constructor(ctx, opts = {}) {
    if (typeof opts === 'number') opts = { seed: opts };
    this.ctx = ctx; this.r = ((opts.seed ?? Math.random() * 1e9) >>> 0) || 1;
    let g = opts.genre in STYLES ? opts.genre : Object.keys(STYLES)[Math.floor(this.rnd() * 4)]; this.genre = g; this.S = STYLES[g];
    this.step = 0; this.bar = 0; this.next = 0; this.L = 0; this.bpm = this.S.bpm[0]; this.key = null; this.ahead = null; this.rise = null; this.cut = 0;
    this.root = 33 + Math.floor(this.rnd() * 9); // tonalidad distinta cada vez
    const G = (v, to) => { const n = ctx.createGain(); n.gain.value = v; if (to) n.connect(to); return n; }, F = (type, f, q, to) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; if (to) n.connect(to); return n; };
    this.vol = G(.6, opts.out || ctx.destination);
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -10; lim.knee.value = 4; lim.ratio.value = 16; lim.attack.value = .002; lim.release.value = .12; lim.connect(G(1.5, this.vol));
    const glue = ctx.createDynamicsCompressor(); glue.threshold.value = -18; glue.ratio.value = 3; glue.attack.value = .01; glue.release.value = .2; glue.connect(lim);
    this.tone = F('lowpass', 18000, .5, glue); this.out = G(.7, this.tone);
    this.hp = F('highpass', 20, .7, this.out); this.duck = G(1, this.hp); // todo lo que no es bombo pasa por aquí: el bombo lo empuja (sidechain)
    const sh = (amt) => { const w = ctx.createWaveShaper(), c = new Float32Array(2049); for (let i = 0; i < 2049; i++) c[i] = Math.tanh((i / 1024 - 1) * amt) / Math.tanh(amt); w.curve = c; return w; };
    this.kbus = sh(this.S.kick[4]); this.kbus.connect(G(.9, this.out));
    this.drive = sh(2.2); this.drive.connect(G(.5, this.duck));
    this.delay = ctx.createDelay(1.5); const fb = G(.38), dl = F('highpass', 600, .5); this.delay.connect(dl); dl.connect(fb); fb.connect(this.delay); dl.connect(G(.7, this.duck));
    const n = ctx.sampleRate, ir = ctx.createBuffer(2, Math.floor(n * 2.4), n);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (this.rnd() * 2 - 1) * (1 - i / d.length) ** 3.2; }
    this.verb = ctx.createConvolver(); this.verb.buffer = ir; this.verb.connect(G(.35, this.duck));
    this.noise = ctx.createBuffer(1, n * 2, n); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = this.rnd() * 2 - 1;
    this.prog = this.pick(this.S.prog); this.compose();
  }
  rnd() { this.r = (this.r * 1664525 + 1013904223) >>> 0; return this.r / 4294967296; }
  pick(a) { return a[Math.floor(this.rnd() * a.length)]; }
  note(deg, oct = 0) { return this.root + 12 * (oct + Math.floor(deg / 7)) + MINOR[((deg % 7) + 7) % 7]; }
  chord(bar = this.bar) { const d = this.prog[Math.floor(bar / (this.S.bass === 'rolling' ? 4 : 1)) % 4]; return [d, d + 2, d + 4]; }
  /* Ritmos y melodías nuevos cada 16 compases, siempre sacados de la semilla */
  compose() {
    const P = (on, k) => Array.from({ length: 16 }, (_, i) => this.rnd() < (on[i] ?? k));
    this.hatPat = P({ 0: .1, 4: .1, 8: .1, 12: .1 }, .85); this.ghost = P({}, .18);
    this.acid = Array.from({ length: 16 }, (_, i) => this.rnd() < (i % 4 === 0 ? .5 : .65) ? { d: this.pick([0, 0, 0, 2, 4, 6, 7]), up: this.rnd() < .25, a: this.rnd() < .3 } : null);
    this.pianoPat = this.pick([[0, 3, 6, 10, 12], [2, 6, 10, 14], [0, 3, 6, 9, 12, 14], [3, 6, 11, 14], [0, 6, 8, 14]]);
    this.arp = Array.from({ length: 16 }, () => this.pick([0, 1, 2, 3, 1, 2]));
    this.riff = Array.from({ length: 8 }, () => this.pick([0, 2, 4, 4, 7, 6, 9]));
    this.hook = Array.from({ length: 16 }, (_, i) => i % 2 && this.rnd() < .5 ? null : this.pick([0, 2, 4, 7, 4, 2, 9]));
    this.fill = this.pick(['roll', 'flam', 'toms', 'cut']);
    this.prog = this.rnd() < .25 ? this.pick(this.S.prog) : this.prog;
  }
  env(to, t, v, a, d) { const g = this.ctx.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(.0002, v), t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); g.connect(to); return g; }
  osc(type, f, t, d, to) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.connect(to); o.start(t); o.stop(t + d + .05); return o; }
  hiss(type, f, q, t, d, v, to = this.duck, a = .001) { const s = this.ctx.createBufferSource(), b = this.ctx.createBiquadFilter(); s.buffer = this.noise; s.loop = true; b.type = type; b.frequency.setValueAtTime(f, t); b.Q.value = q; s.connect(b); b.connect(this.env(to, t, v, a, d)); s.start(t, this.rnd() * 1.5); s.stop(t + a + d + .05); return b; }
  /* --- Batería --- */
  kick(t, v) {
    const [f0, f1, pt, dec] = this.S.kick, o = this.osc('sine', f0, t, dec + .05, this.env(this.kbus, t, v, .0015, dec)); o.frequency.exponentialRampToValueAtTime(f1, t + pt);
    this.osc('triangle', f0 * 2.2, t, .02, this.env(this.kbus, t, v * .5, .001, .018)); this.hiss('highpass', 2800, .6, t, .01, v * .35, this.kbus);
    const g = this.duck.gain; g.cancelScheduledValues(t); g.setValueAtTime(this.S.bass === 'pump' ? .08 : .25, t + .004); g.linearRampToValueAtTime(1, t + 60 / this.bpm * (this.S.bass === 'pump' ? .9 : .6));
  }
  clap(t, v) { for (const o of [0, .009, .019, .03]) this.hiss('bandpass', 1300, 1.3, t + o, o < .03 ? .01 : .16, v, this.out); this.hiss('bandpass', 1600, .8, t + .03, .25, v * .3, this.verb); }
  snare(t, v) { this.hiss('bandpass', 2400, .7, t, .13, v, this.out); this.osc('triangle', 185, t, .09, this.env(this.out, t, v * .7, .001, .08)); }
  hat(t, v, open) { this.hiss('highpass', open ? 7200 : 9000, .9, t, open ? .2 : .035, v); }
  crash(t, v) { this.hiss('highpass', 3800, .5, t, 2.2, v, this.out); this.hiss('highpass', 5000, .5, t, 2.4, v * .5, this.verb); }
  tom(t, n, v) { const o = this.osc('sine', hz(n), t, .2, this.env(this.out, t, v, .001, .18)); o.frequency.exponentialRampToValueAtTime(hz(n - 7), t + .18); }
  /* --- Sintes --- */
  saw(n, t, d, v, cut, q, voices = 2, spread = 12, to = this.duck, sends = [], type = 'sawtooth', glide = 0) {
    const f = this.ctx.createBiquadFilter(), e = this.env(to, t, v, .005, d); f.type = 'lowpass'; f.Q.value = q; f.frequency.setValueAtTime(cut, t); f.frequency.exponentialRampToValueAtTime(Math.max(120, cut * .25), t + d); f.connect(e); for (const s of sends) e.connect(s);
    for (let i = 0; i < voices; i++) { const o = this.osc(type, hz(n + glide), t, d, f); o.detune.value = voices < 2 ? 0 : spread * (i / (voices - 1) * 2 - 1); if (glide) o.frequency.exponentialRampToValueAtTime(hz(n), t + .09); }
  }
  piano(n, t, v) { // timbre de piano de los 90: armónicos que se apagan deprisa
    for (const [k, a, d] of [[1, 1, .7], [2, .5, .45], [3, .25, .3], [4, .14, .2], [6, .06, .12]]) this.osc('sine', hz(n) * k * (1 + (k > 1 ? .0015 : 0)), t, d, this.env(this.duck, t, v * a, .002, d)).connect(this.verb);
  }
  hoover(n, t, d, v) { // el «hoover» de la makina: sierras desafinadas que caen de tono
    const f = this.ctx.createBiquadFilter(), e = this.env(this.duck, t, v, .02, d); f.type = 'lowpass'; f.frequency.value = 2600; f.Q.value = 2; f.connect(e); e.connect(this.verb);
    for (const [k, det] of [[1, -22], [1, 19], [.5, 7], [2, -9]]) { const o = this.osc(k === 1 ? 'sawtooth' : 'square', hz(n + 3) * k, t, d, f); o.detune.value = det; o.frequency.exponentialRampToValueAtTime(hz(n) * k, t + .14); o.detune.linearRampToValueAtTime(det - 60, t + d); }
  }
  pad(t, d, v, notes) {
    const big = this.S.pad === 'supersaw';
    for (const n of notes) this.saw(n, t, d, v, big ? 3500 : this.S.pad === 'dark' ? 900 : 2200, .8, big ? 5 : 3, big ? 38 : 16, this.duck, [this.verb]);
  }
  impact(t, up) {
    this.crash(t, up ? .5 : .25);
    if (up) { const o = this.osc('sine', 110, t, 1.3, this.env(this.out, t, .8, .003, 1.2)); o.frequency.exponentialRampToValueAtTime(32, t + 1.1); }
    else { const b = this.hiss('lowpass', 6000, .7, t, 1.6, .18, this.verb, .2); b.frequency.exponentialRampToValueAtTime(300, t + 1.6); }
    this.hp.frequency.cancelScheduledValues(t); this.hp.frequency.setValueAtTime(20, t);
  }
  riser(t, d) {
    const b = this.hiss('bandpass', 300, 1.2, t, .06, .3, this.out, Math.max(.2, d - .06)); b.frequency.exponentialRampToValueAtTime(10000, t + d);
    const o = this.osc('sawtooth', hz(this.root + 12), t, d, this.env(this.verb, t, .14, Math.max(.2, d - .05), .05)); o.frequency.exponentialRampToValueAtTime(hz(this.root + 48), t + d);
    this.hp.frequency.cancelScheduledValues(t); this.hp.frequency.setValueAtTime(20, t); this.hp.frequency.exponentialRampToValueAtTime(this.S.bass === 'pump' ? 900 : 450, t + d * .98);
  }
  /* Un paso de semicorchea */
  play(i, t) {
    const L = this.L, S = this.S, s16 = 60 / this.bpm / 4, b = i % 4, bar = this.bar, rise = this.rise, left = rise ? rise.at - t : 99, building = left < 12;
    const phraseEnd = bar % 8 === 7, chord = this.chord(), next = this.chord(bar + 1);
    if (left < s16 * 2) return; // silencio justo antes del golpe
    // Bombo a negras: lo que marca el ritmo. Calla el último compás del subidón.
    const kickOn = left > s16 * 16 && b === 0;
    if (kickOn && !(phraseEnd && i >= 12 && this.fill === 'cut' && L >= 2)) this.kick(t, L ? .95 : .62);
    // Subidón: redoble que acelera
    if (building && left > 0) { const every = left > 6 ? 4 : left > 3 ? 2 : 1, k = 1 - Math.min(1, left / 12); if (i % every === 0) { this.snare(t, .14 + .4 * k); if (every === 1 && left < 1.6) this.snare(t + s16 / 2, .16 + .4 * k); } }
    // Palmas en 2 y 4, charles abierto a contratiempo
    if (L >= 2 && (i === 4 || i === 12) && !building) S.bass === 'offbeat' || S.bass === 'octave' ? this.clap(t, .55) : this.clap(t, .5);
    if (b === 2) this.hat(t, L ? .3 + L * .03 : .16, true);
    if (L >= 2 && b !== 2 && this.hatPat[i]) this.hat(t, b === 0 ? .1 : .17);
    if (L >= 4 && b % 2 === 0 && S.lead !== 'pluck') this.hiss('highpass', 5500, 1.5, t, .3, .1); // ride
    if (L >= 3 && this.ghost[i] && !building) this.hat(t + s16 / 2, .08);
    if (L >= 2 && i === 0 && bar % 8 === 0) this.crash(t, .22 + L * .04);
    if (phraseEnd && L >= 2 && i >= 12 && !building) { if (this.fill === 'roll') this.snare(t, .2 + (i - 12) * .08); else if (this.fill === 'toms') this.tom(t, this.root + 31 - (i - 12) * 4, .5); else if (this.fill === 'flam' && b % 2 === 0) this.clap(t, .45); }
    // Bajo
    const r = this.note(chord[0], 0);
    if (S.bass === 'rolling' && b && L >= 1) this.saw(r + (L >= 3 && i === 14 ? 7 : 0), t, s16 * 1.05, [0, .26, .28, .3, .3, .32][L], 180 + L * 80, 4, 2, 8, this.drive);
    if (S.bass === 'offbeat' && b === 2 && L >= 1) { this.saw(r, t, s16 * 1.7, .34, 700 + L * 150, 3, 2, 10, this.drive, [], 'square'); this.saw(r + 12, t, s16 * 1.2, .12, 1500, 2); }
    if (S.bass === 'octave' && b % 2 === 0 && L >= 1) this.saw(r + (b === 2 ? 12 : 0), t, s16 * 1.6, b === 2 ? .3 : .24, 900 + L * 120, 3, 2, 8, this.drive);
    if (S.bass === 'pump' && L >= 1 && (b === 2 || (L >= 3 && b === 3))) this.saw(r, t, s16 * (b === 2 ? 1.9 : .9), .3, 600 + L * 160, 2, 3, 14, this.drive);
    if (S.bass === 'pump' && i === 0 && L >= 1) this.osc('sine', hz(r - 12 + 12), t, s16 * 15, this.env(this.duck, t, .28, .01, s16 * 14));
    // Acordes y colchón: en la recuperación mandan ellos
    if (i === 0 && (L <= 2 || building || S.pad === 'supersaw' && L >= 4)) this.pad(t, s16 * 15.5, L <= 1 ? .12 : .06, chord.map(d => this.note(d, 2)).concat(S.pad === 'supersaw' ? [this.note(chord[0], 3)] : [this.note(chord[0], 1)]));
    if (S.pad === 'supersaw' && L >= 3 && !building && b === 2) for (const d of chord) this.saw(this.note(d, 2), t, s16 * 1.4, .07, 5000, 1, 4, 30, this.duck, [this.verb]);
    if (S.piano && L <= 4 && this.pianoPat.includes(i)) for (const d of (i >= 12 && this.rnd() < .4 ? next : chord)) this.piano(this.note(d, 2), t, .1 + (L === 1 ? .02 : 0));
    if (S.pad === 'dark' && L >= 1 && L <= 3 && [3, 6, 11].includes(i) && bar % 2) for (const d of chord) this.saw(this.note(d, 2), t, .18, .09 + L * .02, 900 + L * 600, 2, 2, 8, this.duck, [this.delay, this.verb]);
    // Melodías: solo cuando aprieta
    const a = this.acid[i];
    if (S.lead === 'acid' && L >= 3 && a) this.saw(this.note(a.d + chord[0], a.up ? 1 : 0), t, a.a ? .2 : .12, a.a ? .3 : .22, (a.a ? 3400 : 1500) * (1 + (L - 3) * .4) * (1 + .45 * Math.sin(bar / 2.3)), 13, 1, 0, this.drive, [this.delay]);
    if (S.lead === 'hoover' && L >= 3 && (i === 0 || (i === 6 && bar % 2) || (i === 10 && L >= 4))) this.hoover(this.note(chord[0] + this.riff[(bar * 2 + (i > 6)) % 8], 2), t, s16 * (i ? 3.5 : 5.5), .14 + (L - 3) * .03);
    if (S.lead === 'hoover' && L >= 5 && b === 2) this.saw(this.note(chord[this.arp[i] % 3], 3), t, .1, .08, 5000, 3, 1, 0, this.duck, [this.delay], 'square');
    if (S.lead === 'pluck' && L >= 3 && !building && (L >= 4 || bar % 2)) this.saw(this.note(chord[this.arp[i] % 3] + (this.arp[i] === 3 ? 7 : 0), 3), t, .16, .11, 6000, 2, 3, 20, this.duck, [this.delay, this.verb]);
    if (S.lead === 'square' && L >= 3 && this.hook[i] != null && !building) this.saw(this.note(chord[0] + this.hook[i], 3), t, s16 * 1.8, .09 + (L - 3) * .02, 3800, 2, 2, 10, this.duck, [this.delay, this.verb], 'square', i % 4 ? 0 : 2);
    if (L >= 5 && i === 0 && bar % 4 === 0 && S.lead !== 'acid') this.hiss('bandpass', 900, 6, t, .5, .18, this.verb); // grito de pista
  }
  /* st: { pct, key, next: { p, in } }. `until` en segundos del reloj de audio. */
  advance(until, st) {
    const now = this.ctx.currentTime; if (this.next < now) this.next = now + .06;
    if (this.ahead && this.ahead.key !== st.key) this.ahead = null;
    const nx = !this.ahead && st.next && st.next.in < 16 ? { at: now + st.next.in, L: levelOf(st.next.p) } : null;
    if (nx && !this.rise && nx.L > this.L && nx.at - now > 1.2) { this.rise = nx; const d = Math.min(12, nx.at - now); this.riser(Math.max(now, nx.at - d), d); } else if (this.rise) { if (nx && nx.L > this.L) this.rise.at = nx.at; else { this.rise = null; this.hp.frequency.cancelScheduledValues(now); this.hp.frequency.setTargetAtTime(20, now, .2); } }
    const want = this.ahead ? this.ahead.L : levelOf(st.pct), jump = this.key !== null && this.key !== st.key && !this.ahead && !this.came; if (this.key !== st.key) this.came = false; this.key = st.key;
    while (this.next < until) {
      if (nx && !this.ahead && this.next >= nx.at - .03) { this.next = Math.max(now + .02, nx.at); this.step = 0; this.bar = 0; const up = nx.L > this.L; this.L = nx.L; this.bpm = this.S.bpm[this.L]; this.ahead = { key: st.key, L: nx.L }; this.came = true; this.rise = null; this.impact(this.next, up); if (up) this.compose(); this.sync(); }
      else if (this.L !== want && !this.ahead && (this.step === 0 || (jump && this.step % 4 === 0))) { const up = want > this.L; this.L = want; this.bpm = this.S.bpm[want]; this.impact(this.next, up); this.sync(); }
      this.play(this.step, this.next); this.next += 60 / this.bpm / 4; if (++this.step === 16) { this.step = 0; if (++this.bar % 16 === 0) this.compose(); }
    }
  }
  sync() { this.delay.delayTime.setTargetAtTime(60 / this.bpm * .75, this.next, .05); }
  muffle(on) { this.tone.frequency.setTargetAtTime(on ? 260 : 18000, this.ctx.currentTime, .25); }
  volume(v) { this.vol.gain.setTargetAtTime(v * v, this.ctx.currentTime, .05); }
}
root.Techno = Techno; root.technoLevel = levelOf; root.MUSIC_GENRES = GENRES;
})(typeof self !== 'undefined' ? self : globalThis);
