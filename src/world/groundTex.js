import * as THREE from 'three';
import { uniforms } from '../shared.js';
import { mulberry32 } from '../util/rng.js';

/**
 * Tileable street detail texture (8 m per repeat), painted once at start-up.
 * The ground shader reads it twice, at two scales and rotated, which also hides
 * the repeat:
 *  R  asphalt grain and tone (0.5 = average)
 *  G  crack network (1 = in a crack)
 *  B  blotches: oil, damp and dirt (0.5 = average)
 *  A  speckle: chewing gum, chips, small stains on paving (1 = a spot)
 */
export const GROUND_TILE = 8;

export function makeGroundTexture(N = 512) {
  const R = mulberry32(4421);
  const lattice = (per) => { const a = new Float32Array(per * per); for (let i = 0; i < a.length; i++) a[i] = R(); return a; };
  const oct = [2, 4, 8, 16, 32, 64, 128, 256].map((per) => ({ per, v: lattice(per) }));
  const noise = (o, u, v) => {
    const { per, v: L } = o;
    const x = u * per, y = v * per, i = Math.floor(x), j = Math.floor(y);
    let fx = x - i, fy = y - j; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const i0 = ((i % per) + per) % per, j0 = ((j % per) + per) % per, i1 = (i0 + 1) % per, j1 = (j0 + 1) % per;
    const a = L[i0 + j0 * per], b = L[i1 + j0 * per], c = L[i0 + j1 * per], d = L[i1 + j1 * per];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const fbm = (u, v, o0, n) => { let s = 0, a = 1, t = 0; for (let k = 0; k < n; k++) { s += a * noise(oct[o0 + k], u, v); t += a; a *= 0.5; } return s / t; };

  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, o = (x + y * N) * 4;
    // aggregate: stones in the binder at several sizes
    const grain = 0.5 + 0.45 * (noise(oct[7], u, v) - 0.5) + 0.35 * (noise(oct[6], u, v) - 0.5) + 0.3 * (fbm(u, v, 1, 3) - 0.5);
    // cracks: thin ridges of a warped noise, only where the surface is old
    const wu = u + 0.04 * (noise(oct[3], u, v) - 0.5), wv = v + 0.04 * (noise(oct[3], v, u) - 0.5);
    const r1 = Math.abs(fbm(wu, wv, 2, 3) - 0.5), r2 = Math.abs(fbm(wv + 0.37, wu + 0.11, 3, 2) - 0.5);
    const old = Math.max(0, Math.min(1, (fbm(u, v, 0, 2) - 0.42) * 5));
    const crack = Math.max(Math.max(0, 1 - r1 / 0.012), 0.7 * Math.max(0, 1 - r2 / 0.008)) * old;
    // blotches
    const blot = fbm(u + 0.5, v + 0.25, 1, 4);
    // speckle
    const sp = noise(oct[7], u + 0.3, v + 0.6) > 0.93 ? 1 : 0;
    data[o] = c8(grain); data[o + 1] = c8(crack); data[o + 2] = c8(blot); data[o + 3] = sp * 255;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;
  uniforms.uGroundTex = { value: tex };
  return tex;
}
const c8 = (f) => Math.max(0, Math.min(255, Math.round(f * 255)));
