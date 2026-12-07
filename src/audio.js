/** Small synthesized sound engine (no assets). */
export class Audio {
  constructor() { this.ctx = null; this.muted = false; this.lastThud = 0; this.rumbleLevel = 0; }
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
    this.rumGain.gain.value = Math.min(0.9, this.rumbleLevel) * (this.muted ? 0 : 1);
    this.rumbleLevel = Math.max(0, this.rumbleLevel - dt * 0.6);
  }
}
