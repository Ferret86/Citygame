import * as THREE from 'three';
import { WORLD_HALF } from '../config.js';
import { uniforms, GLSL_NOISE, addReflection } from '../shared.js';
import { SITES, WATER, inPoly } from '../world/outskirts.js';
import { rand } from '../util/rng.js';

const FR = 4;                                     // flood cell (m), the same grid as the ground fires
const FN = Math.ceil((WORLD_HALF * 2) / FR);
const G = 9.81, DT = 0.1;
const RES_AREA = 36000;                           // reservoir surface (m²), most of it beyond the map edge
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);

/**
 * The dam and what happens when it goes.
 *
 * The reservoir behind the dam is a single level. Where blocks are missing
 * below the water line the dam overflows like a broad-crested weir
 * (Q = 1.6 · w · H^1.5 per gap), the level drops by Q / area, and the water
 * flowing through pushes out the neighbouring blocks, so a breach widens and
 * deepens. Downstream the flood runs on a shallow-water grid ("virtual pipes":
 * flux between cells driven by the difference in water level, with bed
 * friction). The valley falls gently along the river and rises away from it,
 * so the wave follows the river, spills over the banks where it can't keep
 * to the channel, flows round houses and drains into the lake.
 *
 * Deep, fast water carries people and cars away, stalls engines, puts fires
 * out, rips bridge decks off and flattens trees; it leaves silt behind.
 */
export class Flood {
  constructor(game, scene) {
    this.game = game;
    const n = FN * FN;
    this.h = new Float32Array(n);                 // water depth (m)
    this.zb = new Float32Array(n);                // bed level incl. the valley's fall (m)
    this.base = new Float32Array(n);              // the real bed level
    this.vis = new Float32Array(n);               // where the visible surface starts (ground or river surface)
    this.wall = new Uint8Array(n);
    this.sink = new Float32Array(n);
    this.fl = new Float32Array(n); this.fr = new Float32Array(n); this.ft = new Float32Array(n); this.fb = new Float32Array(n);
    this.vx = new Float32Array(n); this.vz = new Float32Array(n);
    this.depth = new Float32Array(n);             // depth above the visible ground / river surface
    this.bOf = null;
    this.ready = false;

    // the reservoir surface
    const D = SITES.dam, shape = new THREE.Shape(D.res.map(([x, z]) => new THREE.Vector2(x, -z)));
    const rg = new THREE.ShapeGeometry(shape); rg.rotateX(-Math.PI / 2);
    const resMat = new THREE.MeshStandardMaterial({ color: 0x3f6f8c, roughness: 0.18, metalness: 0.1 });
    resMat.onBeforeCompile = (sh) => addReflection(sh, 1.0, 0.14);
    this.resMesh = new THREE.Mesh(rg, resMat);
    this.resMesh.receiveShadow = true;
    scene.add(this.resMesh);

    // the flood surface: a grid over the whole map lifted by the depth texture
    this.data = new Uint8Array(n * 4);
    this.tex = new THREE.DataTexture(this.data, FN, FN, THREE.RGBAFormat);
    this.tex.magFilter = THREE.LinearFilter; this.tex.minFilter = THREE.LinearFilter; this.tex.generateMipmaps = false;
    const geo = new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2, 344, 344); geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x7a6b50, roughness: 0.35, metalness: 0.05, transparent: true });
    const fu = { uFlood: { value: this.tex }, uFHalf: { value: WORLD_HALF } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, fu); sh.uniforms.uTime = uniforms.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uFlood; uniform float uFHalf; varying vec2 vFUv; varying vec3 vFW;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vFUv = (transformed.xz + uFHalf) / (2.0 * uFHalf);
          float fd = texture2D(uFlood, vFUv).r * 3.0;
          transformed.y += fd + 0.02 - 0.06 * step(fd, 0.004);
          vFW = transformed;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform sampler2D uFlood; uniform float uTime; varying vec2 vFUv; varying vec3 vFW;\n${GLSL_NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec4 fs = texture2D(uFlood, vFUv);
          float fd = fs.r * 3.0;
          if (fd < 0.012) discard;
          vec2 fv = (fs.ba - 0.5) * 16.0;
          float fsp = length(fv);
          // flow map: two phases of a noise pattern dragged along with the current, cross-faded
          float ph1 = fract(uTime * 0.25), ph2 = fract(uTime * 0.25 + 0.5), wf = abs(ph1 - 0.5) * 2.0;
          vec2 pa = vFW.xz * 0.11, off = fv * 0.11 * 4.0;
          float n = mix(vnoise(pa - off * ph1) * 0.6 + vnoise(pa * 2.3 - off * 2.3 * ph1 + 3.1) * 0.4,
                        vnoise(pa - off * ph2 + 7.7) * 0.6 + vnoise(pa * 2.3 - off * 2.3 * ph2 + 9.3) * 0.4, wf);
          float rip = vnoise(vFW.xz * 0.9 + vec2(uTime * 0.6, uTime * 0.4));
          float n3 = vnoise(vFW.xz * 0.06 + 3.0);
          vec3 mud = mix(vec3(0.46, 0.39, 0.27), vec3(0.22, 0.18, 0.12), smoothstep(0.15, 1.8, fd));
          mud *= 0.85 + 0.3 * n3;
          float foam = smoothstep(0.58, 0.78, n) * smoothstep(1.0, 4.0, fsp);
          diffuseColor.rgb = mix(mud * (0.9 + 0.15 * rip), vec3(0.8, 0.77, 0.68), foam * 0.75);
          diffuseColor.a = smoothstep(0.012, 0.15, fd) * 0.97;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.3, 0.75, smoothstep(0.5, 0.85, n));');
      addReflection(sh, 0.55, 0.08, '(1.0 - foam)');
    };
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.reset();
  }

  reset() {
    this.h.fill(0); this.fl.fill(0); this.fr.fill(0); this.ft.fill(0); this.fb.fill(0); this.vx.fill(0); this.vz.fill(0); this.depth.fill(0);
    this.data.fill(0); for (let k = 0; k < FN * FN; k++) { this.data[k * 4 + 2] = 128; this.data[k * 4 + 3] = 128; }
    this.tex.needsUpdate = true;
    this.level = SITES.dam.level;
    this.resMesh.position.y = -0.06 + this.level;
    this.active = false; this.breached = false; this.damaged = false; this.mesh.visible = false;
    this.win = null; this.acc = 0; this.fxAcc = 0; this.texT = 0; this.flowQ = 0; this.released = 0; this.drift = [];
    this.warned = new Set(); this.peak = 0;
    for (const b of this.game.buildings.list) b.flooded = 0;
  }

  // ------------------------------------------------------------ grid set-up
  idx(x, z) {
    const i = Math.floor((x + WORLD_HALF) / FR), j = Math.floor((z + WORLD_HALF) / FR);
    return i < 0 || j < 0 || i >= FN || j >= FN ? -1 : i + j * FN;
  }
  cell(x, z) { return this.idx(x, z); }
  cx(k) { return (k % FN + 0.5) * FR - WORLD_HALF; }
  cz(k) { return (Math.floor(k / FN) + 0.5) * FR - WORLD_HALF; }

  /** the valley: bed levels, houses as walls, the lake and the map edge as sinks */
  prepare() {
    if (this.ready) return;
    this.ready = true;
    const Rb = this.game.rubble, D = SITES.dam, { RIVER, RW, LAKES, lakeR } = WATER;
    // distance along the river (from the dam) and from it, on a coarse grid first
    const CS = 16, CN = Math.ceil((WORLD_HALF * 2) / CS) + 1;
    const cS = new Float32Array(CN * CN), cD = new Float32Array(CN * CN);
    const segS = [0]; for (let k = 1; k < RIVER.length; k++) segS.push(segS[k - 1] + Math.hypot(RIVER[k][0] - RIVER[k - 1][0], RIVER[k][1] - RIVER[k - 1][1]));
    let s0 = 0, bd = 1e9;
    for (let k = 1; k < RIVER.length; k++) { const d = Math.abs(RIVER[k][0] - D.x); if (d < bd) { bd = d; s0 = segS[k]; } }
    for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) {
      const x = i * CS - WORLD_HALF, z = j * CS - WORLD_HALF;
      let best = 1e9, bs = 0;
      for (let k = 1; k < RIVER.length; k++) {
        const ax = RIVER[k - 1][0], az = RIVER[k - 1][1], dx = RIVER[k][0] - ax, dz = RIVER[k][1] - az, L2 = dx * dx + dz * dz;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), ex = x - ax - dx * t, ez = z - az - dz * t, d = ex * ex + ez * ez;
        if (d < best) { best = d; bs = segS[k - 1] + Math.sqrt(L2) * t; }
      }
      cS[i + j * CN] = bs - s0; cD[i + j * CN] = Math.sqrt(best);
    }
    const bil = (A, x, z) => {
      const fx = (x + WORLD_HALF) / CS, fz = (z + WORLD_HALF) / CS, i = Math.min(CN - 2, Math.floor(fx)), j = Math.min(CN - 2, Math.floor(fz)), u = fx - i, v = fz - j;
      return (A[i + j * CN] * (1 - u) + A[i + 1 + j * CN] * u) * (1 - v) + (A[i + (j + 1) * CN] * (1 - u) + A[i + 1 + (j + 1) * CN] * u) * v;
    };
    const nLine = (x) => -606 + (x - D.x) * 0.283, sLine = (x) => -486 - (x - D.x) * 0.286;
    for (let k = 0; k < FN * FN; k++) {
      const x = this.cx(k), z = this.cz(k);
      let base = Rb.base[Rb.idx(x, z)] ?? -0.06;
      // under a bridge deck the river runs on underneath
      for (const g of this.game.structs.bridges || []) { const r = g.rect; if (x > r[0] && x < r[2] && z > r[1] && z < r[3]) for (const p of g.slabs) { const q = p.rect; if (x >= q[0] && x <= q[2] && z >= q[1] && z <= q[3]) base = p.bed; } }
      this.base[k] = base;
      const s = bil(cS, x, z), d = bil(cD, x, z);
      // the land falls 2.5 m per km down the valley and rises 4 m per km away from the river
      this.zb[k] = base - 0.0025 * Math.max(0, s) + 0.006 * Math.max(0, d - RW / 2);
      this.vis[k] = base < -0.3 ? -0.03 : base;
      const lake = LAKES.some((l) => Math.hypot(x - l.x, z - l.z) < lakeR(l, Math.atan2(z - l.z, x - l.x)) - 4);
      if (lake) this.sink[k] = 0.6;
      const i = k % FN, j = (k / FN) | 0;
      if (i < 1 || j < 1 || i >= FN - 1 || j >= FN - 1) this.sink[k] = 1;
      // the dam, the reservoir and its embankments hold the water back
      if (x < D.x + 10 && z > nLine(x) - 14 && z < sLine(x) + 14) this.wall[k] = 1;
    }
    // houses: water goes round (and into) them; remember which house each wall cell belongs to
    this.bOf = new Map();
    for (const b of this.game.buildings.list) {
      for (let z = b.min.z + 1; z < b.max.z; z += FR) for (let x = b.min.x + 1; x < b.max.x; x += FR) {
        const k = this.idx(x, z); if (k < 0) continue;
        this.wall[k] = 1; this.bOf.set(k, b);
      }
    }
  }

  // ------------------------------------------------------------ the dam
  /** structures call this whenever the dam loses blocks */
  onDam(g) {
    this.dam = g;
    const ui = this.game.ui;
    if (!this.damaged) { this.damaged = true; ui.radio('civil', 'The dam has been damaged. Engineers are on their way', true, 'warn'); }
    if (!this.breached && this.gaps().length) {
      this.breached = true; this.active = true; this.prepare();
      this.mesh.visible = true;
      ui.radio('civil', 'DAM BREACH! A flood wave is coming down the river valley. Get to high ground!', true, 'bad');
      ui.radio('news', 'Water is pouring through the dam. Everyone downstream is told to leave at once');
      this.game.audio.explosion(6, this.game.camDist({ x: SITES.dam.x, z: (SITES.dam.z0 + SITES.dam.z1) / 2 }));
    }
  }

  /** columns of the dam open below the water: [k, sill height] */
  gaps() {
    const g = this.dam, out = [];
    if (!g) return out;
    for (let k = 0; k < g.N; k++) {
      let n = 0; while (n < g.rows && g.grid[n][k].alive) n++;
      const sill = n * g.hr;
      if (sill < this.level - 0.05) out.push([k, sill]);
    }
    return out;
  }

  release(dt) {
    const g = this.dam, D = SITES.dam;
    let Q = 0;
    for (const [k, sill] of this.gaps()) {
      const H = this.level - sill;
      if (H <= 0) continue;
      const q = 1.6 * g.w * Math.pow(H, 1.5);
      Q += q;
      const z = g.z0 + (k + 0.5) * g.w;
      // the jet lands just below the foot of the dam, spread over a few cells
      const V = q * dt * this.level / Math.max(this.level, 0.01);
      for (const [dx, f] of [[12, 0.5], [16, 0.3], [20, 0.2]]) { const c = this.idx(D.x + dx, z); if (c >= 0) this.h[c] += V * f / (FR * FR); }
      // the rush of water tears at the blocks either side, and at the sill
      if (H > 1 && rand() < dt * 0.012 * H) {
        const side = rand() < 0.5 ? -1 : 1, kk = k + side;
        if (kk >= 0 && kk < g.N) {
          const r0 = Math.floor(sill / g.hr);
          for (let j = r0; j < g.rows; j++) { const p = g.grid[j][kk]; if (p.alive && j * g.hr < this.level) { this.game.structs.drop(p, _v.set(2 + H * 0.8, 0.5, side * 0.5), true); break; } }
          this.game.structs.check(g);
        }
      }
      if (sill > 0.1 && H > 1.5 && rand() < dt * 0.006 * H) {
        const p = g.grid[Math.round(sill / g.hr) - 1][k];
        if (p && p.alive) { this.game.structs.drop(p, _v.set(2 + H, 0.3, 0), true); this.game.structs.check(g); }
      }
    }
    this.flowQ = Q;
    const dV = Q * dt;
    this.level = Math.max(0, this.level - dV / RES_AREA);
    this.released += dV;
    this.resMesh.position.y = -0.06 + this.level;
    this.resMesh.visible = this.level > 0.05;
  }

  // ------------------------------------------------------------ shallow water
  step(dt) {
    const h = this.h, zb = this.zb, W = this.wall, fl = this.fl, fr = this.fr, ft = this.ft, fb = this.fb;
    const [i0, j0, i1, j1] = this.win, A = FR * FR, c = dt * G * FR;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = i + j * FN;
      if (W[k]) { fl[k] = fr[k] = ft[k] = fb[k] = 0; continue; }
      const hk = h[k];
      if (hk < 1e-4) { fl[k] = fr[k] = ft[k] = fb[k] = 0; continue; }
      const H = zb[k] + hk, damp = 1 / (1 + dt * 0.35 / Math.max(hk, 0.06));
      const q = (n) => (W[n] ? 0 : Math.max(0, H - zb[n] - h[n]));
      let a = Math.max(0, (fl[k] + c * q(k - 1)) * damp), b = Math.max(0, (fr[k] + c * q(k + 1)) * damp);
      let t = Math.max(0, (ft[k] + c * q(k - FN)) * damp), d = Math.max(0, (fb[k] + c * q(k + FN)) * damp);
      if (W[k - 1]) a = 0; if (W[k + 1]) b = 0; if (W[k - FN]) t = 0; if (W[k + FN]) d = 0;
      const out = (a + b + t + d) * dt;
      if (out > hk * A) { const s = (hk * A) / out; a *= s; b *= s; t *= s; d *= s; }
      fl[k] = a; fr[k] = b; ft[k] = t; fb[k] = d;
    }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = i + j * FN;
      if (W[k]) continue;
      const inn = fr[k - 1] + fl[k + 1] + fb[k - FN] + ft[k + FN];
      const out = fl[k] + fr[k] + ft[k] + fb[k];
      const h0 = h[k];
      let h1 = Math.max(0, h0 + (inn - out) * dt / A);
      if (this.sink[k]) h1 *= Math.max(0, 1 - this.sink[k] * dt);
      if (h1 < 0.06 && zb[k] > -0.3) h1 = Math.max(0, h1 - dt * 0.0012);  // soaks in
      h[k] = h1;
      const hm = Math.max(0.05, (h0 + h1) / 2);
      this.vx[k] = ((fr[k - 1] - fl[k]) + (fr[k] - fl[k + 1])) / (2 * FR * hm);
      this.vz[k] = ((fb[k - FN] - ft[k]) + (fb[k] - ft[k + FN])) / (2 * FR * hm);
    }
  }

  /** the part of the grid with water in it (plus a margin) */
  window() {
    let i0 = FN, j0 = FN, i1 = -1, j1 = -1;
    const h = this.h, w = this.win;
    const [a0, b0, a1, b1] = w || [1, 1, FN - 2, FN - 2];
    for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) if (h[i + j * FN] > 0.002) { if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
    const D = SITES.dam, src = this.idx(D.x + 14, (D.z0 + D.z1) / 2), si = src % FN, sj = (src / FN) | 0;
    if (this.flowQ > 0) { i0 = Math.min(i0, si - 2); i1 = Math.max(i1, si + 6); j0 = Math.min(j0, sj - 18); j1 = Math.max(j1, sj + 18); }
    if (i1 < 0) return null;
    return [Math.max(1, i0 - 3), Math.max(1, j0 - 3), Math.min(FN - 2, i1 + 3), Math.min(FN - 2, j1 + 3)];
  }

  update(dt) {
    if (!this.active) return;
    this.acc += Math.min(dt, 1);
    let n = 0;
    while (this.acc >= DT && n < 8) {
      this.acc -= DT; n++;
      if (this.level > 0.05 && this.breached) this.release(DT);
      if ((this.wT = (this.wT || 0) - 1) <= 0 || !this.win) { this.wT = 6; this.win = this.window(); }
      if (!this.win) break;
      this.step(DT);
    }
    if (n === 8) this.acc = 0;
    if (n === 0) return;
    if (!this.win) { if (!this.flowQ) this.finish(); return; }
    this.spray(dt);
    this.drifting(dt);
    if ((this.texT -= dt) <= 0) { this.texT = this.texEvery || 0.12; this.upload(); }
    if ((this.fxAcc += dt) >= 0.25) { this.effects(this.fxAcc); this.fxAcc = 0; }
  }

  finish() {
    this.active = false; this.mesh.visible = false;
    this.game.ui.radio('civil', 'The flood water has drained away. Beware of mud and debris on the roads');
  }

  /** depth texture: R depth above the visible ground, G unused, B/A flow velocity */
  upload() {
    const [i0, j0, i1, j1] = this.win, D = this.data, h = this.h, zb = this.zb, V = this.vis;
    let peak = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = i + j * FN;
      // the surface relative to what's seen: the river's own water hides the first half metre
      const d = Math.max(0, this.base[k] + h[k] - V[k]);
      this.depth[k] = d; if (d > peak) peak = d;
      const o = k * 4;
      D[o] = Math.min(255, Math.round(d / 3 * 255));
      D[o + 2] = Math.max(0, Math.min(255, Math.round(128 + this.vx[k] * 8)));
      D[o + 3] = Math.max(0, Math.min(255, Math.round(128 + this.vz[k] * 8)));
    }
    this.peak = peak;
    // clear the margin the window just left
    if (this.lastWin) {
      const [a0, b0, a1, b1] = this.lastWin;
      for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) if (i < i0 || i > i1 || j < j0 || j > j1) { const o = (i + j * FN) * 4; D[o] = 0; this.depth[i + j * FN] = 0; }
    }
    this.lastWin = this.win.slice();
    this.tex.needsUpdate = true;
  }

  /** white water where the dam spills */
  spray(dt) {
    const g = this.dam; if (!g || !this.flowQ) return;
    this.spAcc = (this.spAcc || 0) + dt;
    if (this.spAcc < 0.1) return;
    this.spAcc = 0;
    for (const [k, sill] of this.gaps()) {
      const H = this.level - sill; if (H < 0.3) continue;
      const z = g.z0 + (k + 0.5) * g.w;
      this.game.fx.steam(g.x + 10 + rand() * 4, -0.06 + sill * 0.5 + 0.5, z + (rand() - 0.5) * 3, 2 + H * 0.5, 1, 0.95);
    }
  }

  /** wrecks carried along by the current */
  drifting(dt) {
    for (let n = this.drift.length - 1; n >= 0; n--) {
      const b = this.drift[n], k = this.idx(b.pos.x, b.pos.z);
      const d = k < 0 ? 0 : this.depth[k];
      if (d < 0.5 || Math.hypot(this.vx[k], this.vz[k]) < 0.5) {
        this.drift.splice(n, 1);
        this.game.rubble.raise(b.pos.x, b.pos.z, 1.6, b.pos.y + 0.3);
        continue;
      }
      const f = Math.min(1, (d - 0.4) * 0.8);
      const nx = b.pos.x + this.vx[k] * dt * 0.7 * f, nz = b.pos.z + this.vz[k] * dt * 0.7 * f, nk = this.idx(nx, nz);
      if (nk >= 0 && !this.wall[nk]) { b.pos.x = nx; b.pos.z = nz; }
      b.pos.y += (this.game.rubble.base[this.game.rubble.idx(b.pos.x, b.pos.z)] + Math.min(d, 1.2) * 0.6 - b.pos.y) * Math.min(1, dt * 2);
      _q.setFromAxisAngle(_up, dt * 0.3 * (b.idx % 2 ? 1 : -1)); b.quat.premultiply(_q);
      b.writeMatrix();
    }
  }

  // ------------------------------------------------------------ what the water does
  effects(step) {
    const Gm = this.game, depth = this.depth, vx = this.vx, vz = this.vz;
    // people
    Gm.peds.flood(this, step);
    // cars: engines drown, deeper water floats them off
    const T = Gm.traffic;
    for (const c of T.cars.concat(T.parked)) {
      if (!c.alive) continue;
      const k = this.idx(c.x, c.z); if (k < 0) continue;
      const d = depth[k]; if (d < 0.35) continue;
      const sp = Math.hypot(vx[k], vz[k]);
      if (d > 0.65 && sp > 1.2 && rand() < step * 0.8) {
        if (!c.parked && !c.abandoned && !c.prio && rand() < 0.5) Gm.peds.placeHuman(c.x + 2, c.z);
        T.wreck(c, { x: c.x - vx[k], z: c.z - vz[k] }, 1.5);
        if (c.body) { c.body.sleeping = true; this.drift.push(c.body); }
        Gm.stats.washed = (Gm.stats.washed || 0) + 1;
        continue;
      }
      if (!c.parked && !c.abandoned && (d > (c.prio ? 0.8 : 0.45))) T.abandon(c);
    }
    for (const c of T.wrecks) {
      const b = c.body; if (!b || this.drift.includes(b) || !b.sleeping) continue;
      const k = this.idx(b.pos.x, b.pos.z); if (k < 0) continue;
      if (depth[k] > 0.7 && Math.hypot(vx[k], vz[k]) > 1.5) this.drift.push(b);
    }
    // fire goes out under water
    const F = Gm.fire;
    if (F) {
      for (const p of F.pieces) { const k = this.idx(p.center.x, p.center.z); if (k >= 0 && depth[k] > 0.05 && p.center.y < depth[k] + 3) p.fire.heat = 0; }
      for (const kk of F.ground) if (this.h[kk] > 0.04) F.gT[kk] = 0;
      for (const e of F.cars) { const q = e.c || e.body.pos, k = this.idx(q.x, q.z); if (k >= 0 && depth[k] > 0.5) { e.t = Math.max(e.t, 0.01); e.fuel = 0; } }
      for (const p of F.trees) { const k = this.idx(p.x, p.z); if (k >= 0 && depth[k] > 0.4) p.burning = Math.min(p.burning, 0.5); }
    }
    // bridge decks: a deep fast current over the deck lifts the slabs off
    const S = Gm.structs;
    for (const g of S.bridges || []) {
      const k = this.idx(g.cx, g.cz); if (k < 0) continue;
      const d = this.base[k] + this.h[k], sp = Math.hypot(vx[k], vz[k]);
      if (d < 0.4) continue;
      if (!this.warned.has(g)) { this.warned.add(g); Gm.ui.radio('police', `The flood is over the ${g.name}`, false, 'warn'); }
      for (const p of g.slabs) if (p.alive && rand() < step * 0.06 * Math.max(0, d * sp - 0.8)) { S.drop(p, _v.set(vx[k] * 0.5, 0.6, vz[k] * 0.5), true); S.check(g); }
    }
    // trees in the torrent; houses take on water
    const [i0, j0, i1, j1] = this.win;
    for (let n = 0; n < 60; n++) {
      const i = i0 + ((rand() * (i1 - i0 + 1)) | 0), j = j0 + ((rand() * (j1 - j0 + 1)) | 0), k = i + j * FN;
      const d = depth[k], sp = Math.hypot(vx[k], vz[k]);
      if (d > 1.2 && sp > 2.5) Gm.props.query(this.cx(k), this.cz(k), 3, (p) => { if (p.kind !== 'lamp' && p.alive && rand() < 0.3) Gm.props.knock(p, _v.set(this.cx(k) - vx[k], 0, this.cz(k) - vz[k]), 1.5); });
    }
    for (const [k, b] of this.bOf) {
      if (b.flooded) continue;
      const i = k % FN, j = (k / FN) | 0;
      if (i < i0 || i > i1 || j < j0 || j > j1) continue;
      const d = Math.max(depth[k - 1], depth[k + 1], depth[k - FN], depth[k + FN]);
      if (d > 0.3) {
        b.flooded = d;
        Gm.stats.flooded = (Gm.stats.flooded || 0) + 1;
        if (b.sv) { b.sv.food = Math.round((b.sv.food || 0) * 0.4); }
      }
    }
    // silt left behind, people warned off
    this.silt();
    if ((this.incT = (this.incT || 0) - step) <= 0) {
      this.incT = 2;
      for (let n = 0; n < 40; n++) {
        const i = i0 + ((rand() * (i1 - i0 + 1)) | 0), j = j0 + ((rand() * (j1 - j0 + 1)) | 0), k = i + j * FN;
        if (depth[k] > 0.3) Gm.addIncident(this.cx(k), this.cz(k), 45, 0.7, 5);
      }
    }
  }

  silt() {
    const Sc = this.game.scars, D = Sc.data, [i0, j0, i1, j1] = this.win, cs = Sc.cs, n = Sc.n;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = i + j * FN, d = this.depth[k];
      if (d < 0.08 || this.base[k] < -0.3) continue;
      const v = Math.min(255, Math.round(70 + d * 160));
      const x0 = i * FR, z0 = j * FR;
      const a0 = Math.floor(x0 / cs), a1 = Math.min(n - 1, Math.floor((x0 + FR) / cs)), b0 = Math.floor(z0 / cs), b1 = Math.min(n - 1, Math.floor((z0 + FR) / cs));
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { const o = (a + b * n) * 4 + 3; if (D[o] < v) D[o] = v; }
    }
    Sc.dirty = true;
  }
}
