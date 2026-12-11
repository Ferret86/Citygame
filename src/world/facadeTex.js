import * as THREE from 'three';
import { uniforms } from '../shared.js';
import { mulberry32 } from '../util/rng.js';

/**
 * One tileable facade detail texture, painted once at start-up (nothing to
 * download). It covers 1.8 m of wall and packs three materials into the channels,
 * so the facade shader needs a single fetch:
 *  R  render / plaster: blotches, trowel marks, grain           (0.5 = average)
 *  G  concrete: grain, pores, faint formwork lines               (0.5 = average)
 *  B  brick relief: 0 in the mortar joints, ~1 on the brick face
 *  A  brick tone: each brick a little lighter or darker, with grain
 */
export const FACADE_TILE = 1.8; // metres of wall per texture repeat

export function makeFacadeTexture(N = 512) {
  const R = mulberry32(9157);
  // tileable value noise on a lattice of `per` cells
  const lattice = (per) => { const a = new Float32Array(per * per); for (let i = 0; i < a.length; i++) a[i] = R(); return a; };
  const octaves = [4, 8, 16, 32, 64, 128].map((per) => ({ per, v: lattice(per) }));
  const noise = (o, u, v) => {
    const { per, v: L } = o;
    const x = u * per, y = v * per, i = Math.floor(x), j = Math.floor(y);
    let fx = x - i, fy = y - j; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const i0 = ((i % per) + per) % per, j0 = ((j % per) + per) % per, i1 = (i0 + 1) % per, j1 = (j0 + 1) % per;
    const a = L[i0 + j0 * per], b = L[i1 + j0 * per], c = L[i0 + j1 * per], d = L[i1 + j1 * per];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const fbm = (u, v, o0, n, w = 0.5) => { let s = 0, a = 1, t = 0; for (let k = 0; k < n; k++) { s += a * noise(octaves[o0 + k], u, v); t += a; a *= w; } return s / t; };

  const COURSES = 12, BRICKS = 6; // 15 cm courses, 30 cm bricks: a little larger than life so they read from above
  const tone = new Float32Array(COURSES * BRICKS * 2);
  for (let i = 0; i < tone.length; i++) tone[i] = R();
  // pores in the concrete
  const pores = new Uint8Array(N * N);
  for (let k = 0; k < N * N * 0.004; k++) {
    const x = Math.floor(R() * N), y = Math.floor(R() * N), r = R() < 0.2 ? 2 : 1;
    for (let dy = -r + 1; dy < r; dy++) for (let dx = -r + 1; dx < r; dx++) pores[((x + dx + N) % N) + ((y + dy + N) % N) * N] = 1;
  }

  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, o = (x + y * N) * 4;
    // render: large soft blotches, medium trowel texture, fine grain
    const pl = 0.5 + 0.55 * (fbm(u, v, 0, 2) - 0.5) + 0.35 * (fbm(u, v, 2, 2) - 0.5) + 0.25 * (noise(octaves[5], u, v) - 0.5);
    // concrete: flatter, finer, with pores and a faint formwork line every 60 cm
    let cc = 0.5 + 0.3 * (fbm(u, v, 1, 2) - 0.5) + 0.4 * (fbm(u, v, 4, 2) - 0.5);
    const form = Math.abs(((v * 3) % 1) - 0.5) > 0.49 ? 1 : 0;
    cc -= form * 0.12 + pores[x + y * N] * 0.35;
    // brick: running bond, rounded edges, worn faces
    const row = Math.floor(v * COURSES), fy = v * COURSES - row;
    const off = row % 2 ? 0.5 : 0, bx = u * BRICKS + off, col = Math.floor(bx) % BRICKS, fx = bx - Math.floor(bx);
    const ex = Math.min(fx, 1 - fx) / 0.05, ey = Math.min(fy, 1 - fy) / 0.1;
    const face = Math.min(1, Math.min(ex, ey));
    const br = face <= 0.35 ? 0 : Math.min(1, (face - 0.35) / 0.65) * (0.82 + 0.18 * noise(octaves[5], u, v));
    const bt = tone[col + row * BRICKS] * 0.75 + 0.25 * noise(octaves[4], u, v);
    data[o] = clamp8(pl); data[o + 1] = clamp8(cc); data[o + 2] = clamp8(br); data[o + 3] = clamp8(bt);
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
  uniforms.uFacTex = { value: tex };
  return tex;
}
const clamp8 = (f) => Math.max(0, Math.min(255, Math.round(f * 255)));
