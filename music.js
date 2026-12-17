/* Techno generado al momento, sin archivos ni canciones. La intensidad sale del % del FTP de cada bloque.
   Antes de un escalón de subida hay redoble y barrido; el golpe cae justo en el cambio. */
(function (root) {
'use strict';
const BPM = [120, 125, 129, 133, 137, 141], MINOR = [0, 2, 3, 5, 7, 8, 10], hz = n => 440 * 2 ** ((n - 69) / 12);
const levelOf = p => p < 56 ? 0 : p < 76 ? 1 : p < 91 ? 2 : p < 106 ? 3 : p < 121 ? 4 : 5;
class Techno {
  constructor(ctx, seed = Math.random() * 1e9) {
    this.ctx = ctx; this.r = (seed >>> 0) || 1; this.step = 0; this.bar = 0; this.next = 0; this.L = 0; this.bpm = BPM[0]; this.key = null; this.ahead = null; this.drop = 0; this.rise = null; this.root = 41 + Math.floor(this.rnd() * 5);
    const G = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }, F = (type, f, q, to) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; if (to) n.connect(to); return n; };
    this.vol = G(.6, ctx.destination); const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -9; lim.ratio.value = 14; lim.attack.value = .003; lim.release.value = .14; lim.connect(G(.74, this.vol));
    this.tone = F('lowpass', 18000, .5, lim); this.out = G(.62, this.tone); this.duck = G(1, this.out);
    const sh = ctx.createWaveShaper(), c = new Float32Array(1025); for (let i = 0; i < 1025; i++) c[i] = Math.tanh((i / 512 - 1) * 2.2); sh.curve = c; sh.connect(G(.62, this.out)); this.drive = sh;
    this.delay = ctx.createDelay(1); this.delay.delayTime.value = .34; const fb = G(.42), dl = F('highpass', 500, .5); this.delay.connect(dl); dl.connect(fb); fb.connect(this.delay); dl.connect(this.duck);
    const n = ctx.sampleRate, ir = ctx.createBuffer(2, Math.floor(n * 2.2), n); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (this.rnd() * 2 - 1) * (1 - i / d.length) ** 3; }
    this.verb = ctx.createConvolver(); this.verb.buffer = ir; this.verb.connect(G(.32, this.duck));
    this.noise = ctx.createBuffer(1, n * 2, n); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = this.rnd() * 2 - 1;
    this.compose();
  }
  rnd() { this.r = (this.r * 1664525 + 1013904223) >>> 0; return this.r / 4294967296; }
  note(deg, oct = 0) { return this.root + 12 * (oct + Math.floor(deg / 7)) + MINOR[((deg % 7) + 7) % 7]; }
  compose() { // melodía y acentos nuevos cada 16 compases
    const pick = a => a[Math.floor(this.rnd() * a.length)];
    this.acid = Array.from({ length: 16 }, (_, i) => this.rnd() < (i % 4 === 0 ? .55 : .68) ? { d: pick([0, 0, 0, 2, 4, 6, 7]), a: this.rnd() < .3 } : null);
    this.stab = pick([[3, 6, 11], [2, 7, 10], [3, 10, 14], [6, 9, 14]]); this.lead = Array.from({ length: 8 }, () => pick([0, 2, 4, 6, 7, 9])); this.chord = pick([[0, 2, 4], [0, 3, 5], [0, 2, 6]]);
  }
  env(to, t, v, a, d) { const g = this.ctx.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); g.connect(to); return g; }
  osc(type, f, t, d, to) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.connect(to); o.start(t); o.stop(t + d + .05); return o; }
  hiss(type, f, q, t, d, v, to = this.out, a = .001) { const s = this.ctx.createBufferSource(), b = this.ctx.createBiquadFilter(); s.buffer = this.noise; s.loop = true; b.type = type; b.frequency.setValueAtTime(f, t); b.Q.value = q; s.connect(b); b.connect(this.env(to, t, v, a, d)); s.start(t, this.rnd()); s.stop(t + a + d + .05); return b; }
  kick(t, v) { const o = this.osc('sine', 165, t, .42, this.env(this.drive, t, v, .002, .36)); o.frequency.exponentialRampToValueAtTime(49, t + .09); this.hiss('highpass', 3000, .5, t, .012, v * .25); const g = this.duck.gain; g.cancelScheduledValues(t); g.setValueAtTime(.22, t); g.linearRampToValueAtTime(1, t + .23); }
  synth(type, n, t, d, v, cut, q, sends = []) { const f = this.ctx.createBiquadFilter(), e = this.env(this.duck, t, v, .004, d); f.type = 'lowpass'; f.Q.value = q; f.frequency.setValueAtTime(cut, t); f.frequency.exponentialRampToValueAtTime(Math.max(90, cut * .18), t + d); f.connect(e); for (const s of sends) e.connect(s); for (const det of [-6, 6]) this.osc(type, hz(n), t, d, f).detune.value = det; }
  impact(t, up) { this.hiss('highpass', up ? 4500 : 2500, .4, t, up ? 1.6 : 1.1, up ? .3 : .14, this.out); if (up) { const o = this.osc('sine', 95, t, 1.1, this.env(this.out, t, .7, .004, 1)); o.frequency.exponentialRampToValueAtTime(34, t + .9); } }
  riser(t, d) { const b = this.hiss('bandpass', 350, 1.4, t, .08, .34, this.out, Math.max(.2, d - .08)); b.frequency.exponentialRampToValueAtTime(9000, t + d); const o = this.osc('sawtooth', hz(this.root + 12), t, d, this.env(this.verb, t, .12, Math.max(.2, d - .06), .06)); o.frequency.exponentialRampToValueAtTime(hz(this.root + 36), t + d); }
  play(i, t) {
    const L = this.L, s16 = 60 / this.bpm / 4, rise = this.rise, left = rise ? rise.at - t : 99, b = i % 4;
    if (!(left < s16 * 8) && (b === 0 && (L > 0 || i % 8 === 0))) this.kick(t, L ? .95 : .7); // el bombo calla justo antes del golpe
    if (left < 9 && left > 0) { const every = left > 5 ? 4 : left > 2.4 ? 2 : 1; if (i % every === 0) this.hiss('bandpass', 1900, .8, t, .09, .12 + .3 * (1 - left / 9)); }
    if (L >= 1 && b === 2) this.hiss('highpass', 7500, .7, t, .11, .34 + L * .04);
    if (L >= 2 && b !== 2) this.hiss('highpass', 9500, .7, t, .03, b === 0 ? .12 : .2);
    if (L >= 2 && i % 8 === 4) for (const o of [0, .011, .024]) this.hiss('bandpass', 1500, 1.2, t + o, .12, .42, this.out);
    if (L >= 4 && b % 2 === 0) this.hiss('highpass', 6000, 2, t, .2, .15);
    if (b) this.synth('sawtooth', this.root - 12 + (L >= 3 && i === 14 ? 3 : 0), t, s16 * 1.1, [.16, .26, .28, .3, .3, .32][L], 170 + L * 70, 3);
    if (L <= 1 && i === 0) for (const d of this.chord) this.synth('sawtooth', this.note(d, 1), t, s16 * 15, .085, 1100, 1, [this.verb]);
    if (L >= 1 && L <= 3 && this.stab.includes(i)) for (const d of this.chord) this.synth('sawtooth', this.note(d, 1), t, .16, .11 + L * .02, 900 + L * 700, 2, [this.delay, this.verb]);
    const a = this.acid[i]; if (L >= 3 && a) this.synth('sawtooth', this.note(a.d), t, a.a ? .2 : .13, a.a ? .3 : .22, (a.a ? 3200 : 1500) * (1 + (L - 3) * .35) * (1 + .4 * Math.sin(this.bar / 3)), 12, [this.delay]);
    if (L >= 4 && i % 2 === 1 && this.bar % 4 !== 3) this.synth('square', this.note(this.lead[i >> 1], 2), t, .1, .085, 4600, 3, [this.delay, this.verb]);
  }
  /* st: { pct, key, next: { p, in } }. `until` en segundos del reloj de audio. */
  advance(until, st) {
    const now = this.ctx.currentTime; if (this.next < now) { this.next = now + .06; }
    if (this.ahead && this.ahead.key !== st.key) this.ahead = null;
    const nx = !this.ahead && st.next && st.next.in < 14 ? { at: now + st.next.in, L: levelOf(st.next.p) } : null;
    if (nx && !this.rise && nx.L > this.L && nx.at - now > 1) { this.rise = nx; this.riser(Math.max(now, nx.at - 9), Math.min(9, nx.at - now)); } else if (this.rise) { if (nx) this.rise.at = nx.at; else this.rise = null; }
    const want = this.ahead ? this.ahead.L : levelOf(st.pct), jump = this.key !== null && this.key !== st.key && !this.ahead && !this.came; if (this.key !== st.key) this.came = false; this.key = st.key;
    while (this.next < until) {
      if (nx && !this.ahead && this.next >= nx.at - .03) { this.next = Math.max(now + .02, nx.at); this.step = 0; this.bar = 0; const up = nx.L > this.L; this.L = nx.L; this.bpm = BPM[this.L]; this.ahead = { key: st.key, L: nx.L }; this.came = true; this.rise = null; this.impact(this.next, up); if (up) this.compose(); this.sync(); }
      else if (this.L !== want && !this.ahead && (this.step === 0 || (jump && this.step % 4 === 0))) { const up = want > this.L; this.L = want; this.bpm = BPM[want]; this.impact(this.next, up); this.sync(); }
      this.play(this.step, this.next); this.next += 60 / this.bpm / 4; if (++this.step === 16) { this.step = 0; if (++this.bar % 16 === 0) this.compose(); }
    }
  }
  sync() { this.delay.delayTime.setTargetAtTime(60 / this.bpm * .75, this.next, .05); }
  muffle(on) { this.tone.frequency.setTargetAtTime(on ? 260 : 18000, this.ctx.currentTime, .25); }
  volume(v) { this.vol.gain.setTargetAtTime(v * v, this.ctx.currentTime, .05); }
}
root.Techno = Techno; root.technoLevel = levelOf;
})(typeof self !== 'undefined' ? self : globalThis);
