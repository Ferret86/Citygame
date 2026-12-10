/** Small synthesized sound engine (no assets). */
export class Audio {
  constructor() {
    this.ctx = null; this.muted = false; this.lastThud = 0; this.rumbleLevel = 0;
    // the score: a mood the game sets, which the drone, the heartbeat and the city's sounds follow
    this.mood = { on: false, tension: 0, empty: 0, night: 0, army: 0, paused: false };
    this.cur = { tension: 0, empty: 0, on: 0 };
    let s = null; try { s = localStorage.getItem('crumbleton.score'); } catch { /* private mode */ }
    this.scoreOn = s !== 'off';
  }
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.7;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 3;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = b * 3.5 * 0.5 + w * 0.5; }
    // city ambience
    const amb = this.ctx.createBufferSource(); amb.buffer = this.noise; amb.loop = true;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    this.ambGain = this.ctx.createGain(); this.ambGain.gain.value = 0.05;
    amb.connect(lp); lp.connect(this.ambGain); this.ambGain.connect(this.master); amb.start();
    // collapse rumble bed
    const rum = this.ctx.createBufferSource(); rum.buffer = this.noise; rum.loop = true; rum.playbackRate.value = 0.5;
    const rlp = this.ctx.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 160;
    this.rumGain = this.ctx.createGain(); this.rumGain.gain.value = 0;
    rum.connect(rlp); rlp.connect(this.rumGain); this.rumGain.connect(this.master); rum.start();
    this.buildScore();
  }

  // ------------------------------------------------------------ the score (virus runs)
  /**
   * A drone in A: root and fifth from the start, the minor third as the dead
   * spread, a flat second rubbing against the root when it gets desperate.
   * The filter opens with the tension; wind rises as the streets empty.
   */
  buildScore() {
    const C = this.ctx, t = C.currentTime;
    this.score = C.createGain(); this.score.gain.value = 0; this.score.connect(this.master);
    const filt = C.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 260; filt.Q.value = 2.5;
    filt.connect(this.score); this.scoreFilt = filt;
    // a slow sweep on the filter, so the drone breathes
    const lfo = C.createOscillator(); lfo.frequency.value = 0.07; const lg = C.createGain(); lg.gain.value = 70;
    lfo.connect(lg); lg.connect(filt.frequency); lfo.start(t);
    const voice = (f, type, g0) => {
      const o = C.createOscillator(); o.type = type; o.frequency.value = f;
      const o2 = C.createOscillator(); o2.type = type; o2.frequency.value = f * 1.004; // a slow beat between the two
      const g = C.createGain(); g.gain.value = g0;
      o.connect(g); o2.connect(g); g.connect(filt); o.start(t); o2.start(t);
      return g;
    };
    this.vRoot = voice(55, 'sawtooth', 0.22);       // A1
    this.vFifth = voice(82.41, 'triangle', 0.16);   // E2
    this.vThird = voice(130.81, 'triangle', 0);     // C3: the minor third
    this.vRub = voice(58.27, 'sawtooth', 0);        // B flat 1: the flat second
    this.vHigh = voice(659.26, 'sine', 0);          // E5: a thin high line at night
    // wind: noise through a moving band
    const w = C.createBufferSource(); w.buffer = this.noise; w.loop = true; w.playbackRate.value = 0.35;
    const wb = C.createBiquadFilter(); wb.type = 'bandpass'; wb.frequency.value = 420; wb.Q.value = 1.4;
    this.windGain = C.createGain(); this.windGain.gain.value = 0;
    w.connect(wb); wb.connect(this.windGain); this.windGain.connect(this.master); w.start(t);
    this.windBand = wb;
    this.beatT = 0; this.sirenT = 8 + Math.random() * 20;
  }
  setScore(on) { this.scoreOn = on; try { localStorage.setItem('crumbleton.score', on ? 'on' : 'off'); } catch { /* private mode */ } }
  /** what the game wants the score to say: tension 0..1, how empty the city is 0..1, night 0..1, the army about 0..1 */
  setMood(m) { Object.assign(this.mood, m); }
  scoreUpdate(dt) {
    if (!this.score) return;
    const M = this.mood, c = this.cur, C = this.ctx, t = C.currentTime;
    const want = M.on && this.scoreOn && !this.muted ? 1 : 0;
    // everything glides: the score should never jump
    const k = Math.min(1, dt * 0.35);
    c.on += (want - c.on) * Math.min(1, dt * 0.6);
    c.tension += (M.tension - c.tension) * k;
    c.empty += (M.empty - c.empty) * k;
    const T = c.tension, P = M.paused ? 0.6 : 1;
    this.score.gain.setTargetAtTime(c.on * (0.11 + T * 0.13) * P, t, 0.4);
    this.scoreFilt.frequency.setTargetAtTime(220 + T * 900 + M.night * -60, t, 0.6);
    this.vThird.gain.setTargetAtTime(Math.max(0, T - 0.25) * 0.28, t, 1);
    this.vRub.gain.setTargetAtTime(Math.max(0, T - 0.6) * 0.45, t, 1);
    this.vHigh.gain.setTargetAtTime(M.night * 0.025 * (1 - T * 0.5), t, 2);
    // the city's own noise thins as it empties; the wind takes its place
    if (this.ambGain) this.ambGain.gain.setTargetAtTime(M.on ? 0.05 * (1 - c.empty * 0.85) : 0.05, t, 1);
    this.windGain.gain.setTargetAtTime(c.on * c.empty * 0.07, t, 1.5);
    this.windBand.frequency.setTargetAtTime(300 + 260 * Math.sin(t * 0.13) + 120 * Math.sin(t * 0.31), t, 0.5);
    if (c.on < 0.05 || M.paused) return;
    // a heartbeat once it gets tight: faster the worse it is
    if (T > 0.45 && (this.beatT -= dt) <= 0) {
      this.beatT = 1.15 - (T - 0.45) * 0.9;
      const g = 0.16 * c.on * Math.min(1, (T - 0.45) * 3);
      if (g > 0.002) this.burst({ dur: 0.18, freq: 130, endFreq: 45, gain: g, q: 1, rate: 0.5 });
      if (g > 0.002) this.burst({ dur: 0.16, freq: 110, endFreq: 40, gain: g * 0.7, q: 1, rate: 0.5, delay: 0.24 });
    }
    // sirens far off while the army and the police still drive about
    if (M.army > 0.1 && (this.sirenT -= dt) <= 0) { this.sirenT = 25 + Math.random() * 40; this.siren(0.035 * c.on * Math.min(1, M.army)); }
  }
  siren(g) {
    if (!this.ctx || this.muted) return;
    const C = this.ctx, t = C.currentTime, o = C.createOscillator(), f = C.createBiquadFilter(), v = C.createGain();
    o.type = 'triangle'; f.type = 'lowpass'; f.frequency.value = 1400;
    const dur = 4 + Math.random() * 2, base = 560 + Math.random() * 60;
    for (let k = 0; k <= dur * 1.3; k++) { o.frequency.setValueAtTime(base, t + k / 1.3); o.frequency.linearRampToValueAtTime(base * 1.45, t + (k + 0.5) / 1.3); }
    v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + 1.2); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(v); v.connect(this.master); o.start(t); o.stop(t + dur + 0.1);
  }
  /** short phrases for the turns of a run */
  sting(kind) {
    if (!this.ctx || this.muted || !this.scoreOn) return;
    const C = this.ctx, t0 = C.currentTime;
    const note = (f, at, dur, g = 0.06, type = 'triangle') => {
      const o = C.createOscillator(), v = C.createGain(), lp = C.createBiquadFilter();
      o.type = type; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = 1800;
      v.gain.setValueAtTime(0.0001, t0 + at); v.gain.exponentialRampToValueAtTime(g, t0 + at + 0.04); v.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      o.connect(lp); lp.connect(v); v.connect(this.master); o.start(t0 + at); o.stop(t0 + at + dur + 0.05);
    };
    const A = 220, n = (semi) => A * 2 ** (semi / 12);
    if (kind === 'event') { note(n(-12), 0, 1.6, 0.07, 'sawtooth'); note(n(-9), 0.05, 1.5, 0.05); note(n(-5), 0.1, 1.4, 0.04); }
    else if (kind === 'consequence') { note(n(-12), 0, 1.4, 0.07, 'sawtooth'); note(n(-11), 0.35, 1.4, 0.05, 'sawtooth'); }
    else if (kind === 'rare') { for (const [s, at] of [[-12, 0], [-5, 0.18], [-1, 0.36], [3, 0.54]]) note(n(s), at, 1.6, 0.05); note(n(-24), 0, 2.2, 0.08, 'sawtooth'); }
    else if (kind === 'turned') { note(n(-24), 0, 2.4, 0.09, 'sawtooth'); note(n(-23), 0.02, 2.4, 0.06, 'sawtooth'); }
    else if (kind === 'fell') { for (const [s, at] of [[0, 0], [-1, 0.25], [-5, 0.5], [-12, 0.8]]) note(n(s), at, 1.2, 0.05, 'sawtooth'); }
    else if (kind === 'record') { for (const [s, at] of [[0, 0], [3, 0.14], [7, 0.28], [12, 0.42]]) note(n(s), at, 1.1, 0.05); }
    else if (kind === 'lose') { for (const [s, at] of [[3, 0], [0, 0.3], [-4, 0.6], [-12, 0.95]]) note(n(s), at, 1.6, 0.05); }
    else if (kind === 'win') { for (const [s, at] of [[-12, 0], [-5, 0], [0, 0.3], [3, 0.3], [7, 0.6], [12, 0.9]]) note(n(s), at, 2.6, 0.045, 'sawtooth'); }
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.7; }
  burst({ dur = 1, freq = 800, endFreq = 80, gain = 1, q = 0.7, delay = 0, rate = 1 }) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = rate;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  }
  tone(freq, dur, type = 'sine', gain = 0.15, slide = 1) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur);
  }
  explosion(size, distance = 200) {
    const att = Math.max(0.25, Math.min(1, 220 / (distance + 60)));
    const delay = Math.min(0.35, distance / 1500);
    this.burst({ dur: 0.35 + size * 0.04, freq: 5000, endFreq: 300, gain: 0.5 * att, delay });
    this.burst({ dur: 1.2 + size * 0.15, freq: 900, endFreq: 40, gain: Math.min(1.4, 0.4 + size * 0.06) * att, q: 1.2, rate: 0.6, delay });
  }
  thud(speed) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastThud < 0.06) return;
    this.lastThud = now;
    this.burst({ dur: 0.35, freq: 380, endFreq: 60, gain: Math.min(0.35, speed * 0.015), rate: 0.7 });
  }
  crash(speed, distance = 200) {
    const att = Math.max(0.2, Math.min(1, 200 / (distance + 60)));
    this.burst({ dur: 0.25, freq: 3500, endFreq: 500, gain: Math.min(0.6, 0.15 + speed * 0.03) * att, q: 2 });
    this.burst({ dur: 0.5, freq: 700, endFreq: 90, gain: Math.min(0.5, 0.1 + speed * 0.025) * att, rate: 0.8, delay: 0.02 });
    // tinkling glass
    for (let k = 0; k < 3; k++) this.burst({ dur: 0.12, freq: 7000, endFreq: 4000, gain: 0.05 * att, q: 6, rate: 2, delay: 0.06 + k * 0.05 });
  }
  groan(distance = 200) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - (this.lastGroan || 0) < 0.4) return;
    this.lastGroan = now;
    const att = Math.max(0.15, Math.min(1, 160 / (distance + 40)));
    const f = 70 + Math.random() * 40;
    this.tone(f, 1.1, 'sawtooth', 0.07 * att, 0.62);
    this.tone(f * 1.51, 0.9, 'triangle', 0.04 * att, 0.7);
    this.burst({ dur: 0.8, freq: 500, endFreq: 180, gain: 0.08 * att, q: 4, rate: 0.5 });
  }
  bite(distance = 200) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - (this.lastBite || 0) < 0.15) return;
    this.lastBite = now;
    const att = Math.max(0.15, Math.min(1, 160 / (distance + 40)));
    this.burst({ dur: 0.12, freq: 1800, endFreq: 300, gain: 0.25 * att, q: 1.5, rate: 1.5 });
    this.burst({ dur: 0.3, freq: 400, endFreq: 90, gain: 0.18 * att, rate: 0.9, delay: 0.04 });
  }
  gunshot(distance = 200) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - (this.lastShot || 0) < 0.09) return;
    this.lastShot = now;
    const att = Math.max(0.12, Math.min(1, 180 / (distance + 40)));
    this.burst({ dur: 0.07, freq: 6000, endFreq: 1500, gain: 0.35 * att, q: 0.8, rate: 2 });
    this.burst({ dur: 0.45, freq: 900, endFreq: 120, gain: 0.25 * att, q: 0.9, rate: 0.9, delay: 0.01 });
  }
  scream(distance = 200) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - (this.lastScream || 0) < 0.7) return;
    this.lastScream = now;
    const att = Math.max(0.1, Math.min(1, 140 / (distance + 40)));
    const f = 700 + Math.random() * 500;
    this.tone(f, 0.55, 'triangle', 0.05 * att, 1.35);
    this.tone(f * 1.02, 0.5, 'sine', 0.03 * att, 1.3);
  }
  rumble(level) { this.rumbleLevel = Math.max(this.rumbleLevel, level); }
  ui() { this.tone(880, 0.08, 'sine', 0.05, 1.4); }
  launch() { this.burst({ dur: 0.9, freq: 2500, endFreq: 600, gain: 0.25, q: 3, rate: 1.4 }); }
  laser(on) {
    if (!this.ctx) return;
    if (on && !this.laserOsc && !this.muted) {
      const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 95;
      const o2 = this.ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 190.5;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1300;
      const g = this.ctx.createGain(); g.gain.value = 0.08;
      o.connect(f); o2.connect(f); f.connect(g); g.connect(this.master); o.start(); o2.start();
      this.laserOsc = [o, o2, g];
    } else if (!on && this.laserOsc) {
      const [o, o2, g] = this.laserOsc; g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      o.stop(this.ctx.currentTime + 0.3); o2.stop(this.ctx.currentTime + 0.3); this.laserOsc = null;
    }
  }
  update(dt, panic) {
    if (!this.ctx) return;
    this.scoreUpdate(dt);
    this.rumGain.gain.value = Math.min(0.9, this.rumbleLevel) * (this.muted ? 0 : 1);
    this.rumbleLevel = Math.max(0, this.rumbleLevel - dt * 0.6);
  }
}
