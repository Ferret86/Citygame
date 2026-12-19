import * as THREE from 'three';
import { WORLD_HALF } from '../config.js';
import { uniforms } from '../shared.js';

/**
 * Lasting marks on the ground, kept in one texture over the whole map that the
 * ground shader reads: R = ash / scorch, G = crater (1 at the bottom), B = embers
 * (ground that is burning right now), A = silt left by a flood.
 */
export class Scars {
  constructor(n = 1024) {
    this.n = n; this.half = WORLD_HALF; this.cs = (WORLD_HALF * 2) / n;
    this.data = new Uint8Array(n * n * 4);
    this.tex = new THREE.DataTexture(this.data, n, n, THREE.RGBAFormat);
    this.tex.magFilter = THREE.LinearFilter; this.tex.minFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false; this.tex.needsUpdate = true;
    uniforms.uScar = { value: this.tex };
    uniforms.uScarHalf = { value: WORLD_HALF };
    // concrete dust settled around collapses and blasts, at half the resolution
    this.dn = n >> 1; this.dcs = (WORLD_HALF * 2) / this.dn;
    this.dust = new Uint8Array(this.dn * this.dn);
    this.dustTex = new THREE.DataTexture(this.dust, this.dn, this.dn, THREE.RedFormat);
    this.dustTex.magFilter = THREE.LinearFilter; this.dustTex.minFilter = THREE.LinearFilter;
    this.dustTex.generateMipmaps = false; this.dustTex.needsUpdate = true;
    uniforms.uDust = { value: this.dustTex };
    this.dirty = false; this.dDirty = false; this.t = 0;
  }
  idx(x, z) {
    const i = Math.floor((x + this.half) / this.cs), j = Math.floor((z + this.half) / this.cs);
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : i + j * this.n;
  }
  /** apply fn(k, f) to the texels within r of (x, z); f = 1 at the centre, 0 at the edge */
  each(x, z, r, fn) {
    const cs = this.cs, n = this.n;
    const i0 = Math.max(0, Math.floor((x - r + this.half) / cs)), i1 = Math.min(n - 1, Math.floor((x + r + this.half) / cs));
    const j0 = Math.max(0, Math.floor((z - r + this.half) / cs)), j1 = Math.min(n - 1, Math.floor((z + r + this.half) / cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cx = (i + 0.5) * cs - this.half, cz = (j + 0.5) * cs - this.half;
      const d = Math.hypot(cx - x, cz - z);
      if (d <= r) fn((i + j * n) * 4, 1 - d / r);
    }
    this.dirty = true;
  }
  /** blackened ground */
  ash(x, z, r, k = 1) {
    const D = this.data;
    this.each(x, z, r, (o, f) => { D[o] = Math.max(D[o], Math.min(255, 255 * k * Math.min(1, f * 1.6))); });
  }
  /** a blast crater; the rim of thrown-up earth is drawn by the shader */
  crater(x, z, r) {
    const D = this.data;
    this.each(x, z, r * 1.25, (o, f) => {
      const v = Math.min(255, Math.round(255 * Math.min(1, f * 1.25)));
      D[o + 1] = Math.max(D[o + 1], v);
      D[o] = Math.max(D[o], Math.round(150 * f));
    });
  }
  glow(x, z, r, v) {
    const D = this.data, b = Math.round(255 * v);
    this.each(x, z, r, (o, f) => { D[o + 2] = v > 0 ? Math.max(D[o + 2], Math.round(b * Math.min(1, f * 2))) : 0; });
  }
  /** pale concrete dust, adding up where more comes down (k per call, soft edge) */
  dustAt(x, z, r, k = 0.3) {
    const D = this.dust, cs = this.dcs, n = this.dn, h = this.half;
    const i0 = Math.max(0, Math.floor((x - r + h) / cs)), i1 = Math.min(n - 1, Math.floor((x + r + h) / cs));
    const j0 = Math.max(0, Math.floor((z - r + h) / cs)), j1 = Math.min(n - 1, Math.floor((z + r + h) / cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot((i + 0.5) * cs - h - x, (j + 0.5) * cs - h - z);
      if (d > r) continue;
      const f = 1 - d / r, o = i + j * n;
      D[o] = Math.min(255, D[o] + Math.round(255 * k * f * (2 - f)));
    }
    this.dDirty = true;
  }
  craterAt(x, z) { const k = this.idx(x, z); return k < 0 ? 0 : this.data[k * 4 + 1] / 255; }
  ashAt(x, z) { const k = this.idx(x, z); return k < 0 ? 0 : this.data[k * 4] / 255; }
  reset() { this.data.fill(0); this.tex.needsUpdate = true; this.dust.fill(0); this.dustTex.needsUpdate = true; this.dirty = this.dDirty = false; }
  update(dt) {
    this.t -= dt;
    if ((this.dirty || this.dDirty) && this.t <= 0) {
      if (this.dirty) this.tex.needsUpdate = true;
      if (this.dDirty) this.dustTex.needsUpdate = true;
      this.dirty = this.dDirty = false; this.t = this.every || 0.5;
    }
  }
}

/** ground shader fragment: craters, ash and embers (needs uScar, uTime, p = world xz, em) */
export const SCAR_GLSL = /* glsl */ `
  {
    vec4 sc = texture2D(uScar, (vW.xz + uScarHalf) / (2.0 * uScarHalf));
    float n1 = vnoise(p * 1.3), n2 = fbm(p * 0.35);
    // ash and scorch
    float ash = smoothstep(0.06, 0.7, sc.r + (n2 - 0.5) * 0.35);
    vec3 soot = mix(vec3(0.06, 0.055, 0.05), vec3(0.32, 0.31, 0.29), smoothstep(0.55, 0.85, vnoise(p * 0.8 + 7.0)) * 0.6);
    diffuseColor.rgb = mix(diffuseColor.rgb, soot * (0.8 + 0.4 * n1), ash * 0.9);
    // crater: a lip of thrown-up earth, a raw bowl, darker towards the bottom, lit on one side
    float cr = sc.g + (n1 - 0.5) * 0.12;
    if (cr > 0.03) {
      vec3 earth = vec3(0.36, 0.29, 0.21) * (0.8 + 0.35 * n1);
      float lip = smoothstep(0.03, 0.16, cr) * (1.0 - smoothstep(0.2, 0.34, cr));
      float bowl = smoothstep(0.24, 0.36, cr);
      diffuseColor.rgb = mix(diffuseColor.rgb, earth * 1.12, lip * 0.85);
      vec2 gr = vec2(dFdx(sc.g), dFdy(sc.g));
      float side = clamp(0.5 + dot(normalize(gr + 1e-5), vec2(0.7, -0.7)) * 0.5, 0.0, 1.0);
      vec3 pit = earth * mix(0.95, 0.45, smoothstep(0.4, 1.0, cr)) * mix(0.7, 1.15, side);
      pit = mix(pit, vec3(0.12, 0.11, 0.1), step(0.82, vnoise(p * 3.0)) * 0.5); // clods and stones
      diffuseColor.rgb = mix(diffuseColor.rgb, pit, bowl);
      rough = 1.0;
    }
    // silt left by a flood: brown mud, wet and glossy while fresh
    float silt = smoothstep(0.2, 0.6, sc.a + (n2 - 0.5) * 0.3);
    if (silt > 0.0) {
      vec3 mudc = vec3(0.39, 0.33, 0.24) * (0.82 + 0.3 * n1);
      diffuseColor.rgb = mix(diffuseColor.rgb, mudc, silt * 0.8);
      rough = mix(rough, 0.55, silt * 0.6);
    }
    // concrete dust blown out of collapses: a pale powdery film, thicker in drifts,
    // strewn with chips of concrete, brick and glass where it lies deep
    float du = texture2D(uDust, (vW.xz + uScarHalf) / (2.0 * uScarHalf)).r;
    if (du > 0.02) {
      float dd = smoothstep(0.02, 0.55, du + (fbm(p * 0.22 + 11.0) - 0.5) * 0.45 * du);
      vec3 dcol = vec3(0.55, 0.53, 0.49) * (0.86 + 0.2 * n1);
      diffuseColor.rgb = mix(diffuseColor.rgb, dcol, dd * 0.82);
      float ch = smoothstep(0.35, 0.8, du) * step(0.74, vnoise(p * 2.6 + 3.0));
      float ck = vnoise(p * 1.1 + 9.0);
      vec3 chip = ck < 0.33 ? vec3(0.5, 0.48, 0.45) : ck < 0.66 ? vec3(0.42, 0.25, 0.18) : vec3(0.28, 0.3, 0.3);
      diffuseColor.rgb = mix(diffuseColor.rgb, chip * (0.7 + 0.5 * vnoise(p * 7.0)), ch * 0.85);
      rough = mix(rough, 1.0, dd);
    }
    // embers of a grass fire
    if (sc.b > 0.01) {
      float fl = 0.55 + 0.3 * sin(uTime * 9.0 + p.x * 0.9 + n1 * 6.0) + 0.15 * sin(uTime * 23.0 + p.y);
      em += vec3(1.0, 0.33, 0.05) * sc.b * fl * (0.6 + 0.8 * n1) * 2.2;
      diffuseColor.rgb *= 1.0 - sc.b * 0.6;
    }
  }
`;
