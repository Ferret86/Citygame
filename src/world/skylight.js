import * as THREE from 'three';
import { WORLD_HALF } from '../config.js';
import { uniforms } from '../shared.js';

/**
 * Baked sky light: how much open sky each spot of the map sees, worked out once
 * from the buildings (and again around a building whenever part of it comes down).
 * Narrow streets between tall blocks get darker and the foot of every wall gets a
 * soft contact shadow, at the cost of one texture read in the ground and facade
 * shaders. One texture over the whole map at 2 m:
 *  R  sky visibility at street level (1 = open sky)
 *  G  height of the tallest building close by, in half metres (facades brighten towards it)
 */
const RES = 2;
const DIRS = 8;
const STEPS = [2, 3.5, 5, 7, 9.5, 12.5, 16, 21, 27, 35, 45, 58];
const REACH = 60; // metres: nothing further away shades a spot

export class SkyLight {
  constructor(game) {
    this.game = game;
    this.n = Math.ceil((WORLD_HALF * 2) / RES);
    this.half = (this.n * RES) / 2;
    const n = this.n;
    this.h = new Float32Array(n * n); // building height above its base, per texel
    this.data = new Uint8Array(n * n * 4).fill(255);
    for (let i = 1; i < this.data.length; i += 4) this.data[i] = 0;
    this.tex = new THREE.DataTexture(this.data, n, n, THREE.RGBAFormat);
    this.tex.magFilter = THREE.LinearFilter; this.tex.minFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false; this.tex.needsUpdate = true;
    uniforms.uSkyVis = { value: this.tex };
    uniforms.uSkyHalf = { value: this.half };
    this.touched = new Set(); this.t = 0; this.all = false;
    // sample offsets in texels, per direction and step
    this.offs = [];
    for (let d = 0; d < DIRS; d++) {
      const a = (d / DIRS) * Math.PI * 2 + 0.2, cx = Math.cos(a), cz = Math.sin(a);
      this.offs.push(STEPS.map((s) => [Math.round((cx * s) / RES), Math.round((cz * s) / RES), s]));
    }
  }

  /** footprint of a building in texels, clamped */
  box(b, pad = 0) {
    const n = this.n, h = this.half;
    return [
      Math.max(0, Math.floor((b.min.x - pad + h) / RES)), Math.min(n - 1, Math.floor((b.max.x + pad + h) / RES)),
      Math.max(0, Math.floor((b.min.z - pad + h) / RES)), Math.min(n - 1, Math.floor((b.max.z + pad + h) / RES)),
    ];
  }

  /** write the standing parts of a building into the height grid */
  stamp(b) {
    const n = this.n, h = this.half, H = this.h, base = b.min.y;
    for (const p of b.pieces) {
      if (p.state !== 0) continue;
      const top = p.center.y + (p.kind === 1 ? p.size.y * 0.55 : p.size.y / 2) - base;
      const sx = p.rotY ? p.size.z : p.size.x, sz = p.rotY ? p.size.x : p.size.z;
      const i0 = Math.max(0, Math.round((p.center.x - sx / 2 + h) / RES)), i1 = Math.min(n - 1, Math.round((p.center.x + sx / 2 + h) / RES) - 1);
      const j0 = Math.max(0, Math.round((p.center.z - sz / 2 + h) / RES)), j1 = Math.min(n - 1, Math.round((p.center.z + sz / 2 + h) / RES) - 1);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = i + j * n; if (top > H[k]) H[k] = top; }
    }
  }

  /** sky visibility for the texels in [i0..i1]x[j0..j1] */
  shade(i0, i1, j0, j1) {
    const n = this.n, H = this.h, D = this.data, offs = this.offs;
    // skip open country quickly: is there any building within reach?
    const near = this.near;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const o = (i + j * n) * 4;
      if (!near[(i >> 4) + (j >> 4) * this.cn]) { D[o] = 255; D[o + 1] = 0; continue; }
      if (H[i + j * n] > 0) { D[o] = 140; D[o + 1] = 0; continue; } // under a building: never seen, and facades sample just outside
      let occ = 0, tall = 0;
      for (let d = 0; d < DIRS; d++) {
        let m = 0;
        for (const [di, dj, s] of offs[d]) {
          const x = i + di, z = j + dj;
          if (x < 0 || z < 0 || x >= n || z >= n) break;
          const hh = H[x + z * n];
          if (hh <= 0) continue;
          const t = (hh - 0.4) / s; if (t > m) m = t;
          if (s <= 25 && hh > tall) tall = hh;
        }
        occ += m / Math.sqrt(1 + m * m); // sine of the horizon angle
      }
      const vis = 1 - occ / DIRS;
      D[o] = Math.round(255 * Math.max(0, Math.min(1, vis)));
      D[o + 1] = Math.min(255, Math.round(tall * 2));
    }
  }

  /** which 32 m patches have a building within reach (cheap test for open country) */
  coarse() {
    const n = this.n, cn = this.cn = Math.ceil(n / 16), H = this.h;
    const has = new Uint8Array(cn * cn);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (H[i + j * n] > 0) has[(i >> 4) + (j >> 4) * cn] = 1;
    const near = this.near = new Uint8Array(cn * cn), R = Math.ceil(REACH / (16 * RES));
    for (let j = 0; j < cn; j++) for (let i = 0; i < cn; i++) {
      if (!has[i + j * cn]) continue;
      for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) {
        const x = i + a, z = j + b;
        if (x >= 0 && z >= 0 && x < cn && z < cn) near[x + z * cn] = 1;
      }
    }
  }

  /** the whole map, from scratch */
  full() {
    this.h.fill(0);
    for (const b of this.game.buildings.list) this.stamp(b);
    this.coarse();
    this.shade(0, this.n - 1, 0, this.n - 1);
    this.tex.needsUpdate = true;
    this.touched.clear(); this.all = false;
  }

  touch(b) { if (b) this.touched.add(b); }
  reset() { this.all = true; }

  update(dt) {
    this.t -= dt;
    if (this.t > 0 || (!this.all && !this.touched.size)) return;
    this.t = 0.5;
    if (this.all) { this.full(); return; }
    // a few buildings at a time, so a big collapse never stalls a frame
    const batch = [];
    for (const b of this.touched) { batch.push(b); this.touched.delete(b); if (batch.length >= 6) break; }
    const n = this.n, H = this.h;
    // clear and re-stamp these buildings (and any neighbour sharing their texels)
    const boxes = batch.map((b) => this.box(b));
    for (const [i0, i1, j0, j1] of boxes) for (let j = j0; j <= j1; j++) H.fill(0, i0 + j * n, i1 + 1 + j * n);
    for (const b of this.game.buildings.list) {
      const [a0, a1, c0, c1] = this.box(b);
      if (boxes.some(([i0, i1, j0, j1]) => a0 <= i1 && a1 >= i0 && c0 <= j1 && c1 >= j0)) this.stamp(b);
    }
    for (const b of batch) { const [i0, i1, j0, j1] = this.box(b, REACH); this.shade(i0, i1, j0, j1); }
    this.tex.needsUpdate = true;
  }
}

/** GLSL: sky visibility and nearby height at a world position */
export const SKY_GLSL = `
  uniform sampler2D uSkyVis; uniform float uSkyHalf;
  vec2 skyAt(vec2 p) { vec4 s = texture2D(uSkyVis, (p + uSkyHalf) / (2.0 * uSkyHalf)); return vec2(s.r, s.g * 127.5); }
`;
