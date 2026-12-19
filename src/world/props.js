import * as THREE from 'three';
import { PartBuilder, tintMaterial, instancedTint, DirtyRanges, BOX, LEAF } from '../util/geometry.js';
import { uniforms, FX_LAYER } from '../shared.js';
import { Body } from '../sim/physics.js';
import { CITY_HALF } from '../config.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rand } from '../util/rng.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

/** a lumpy blob: an icosphere pushed in and out along its normals by smooth noise */
function lump(seed, amp = 0.16, detail = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const d = amp * (Math.sin(x * 3.1 + y * 1.7 + seed) * Math.sin(z * 2.6 + x * 0.9 + seed * 1.3) + 0.5 * Math.sin(x * 6.3 - z * 5.1 + y * 4.2 + seed * 2.1));
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
  }
  return g;
}
/** darken leaf vertices that face into the crown or sit low in it (baked crown shadow) */
function crownShade(geo, cx, cy, cz, y0, y1) {
  const p = geo.attributes.position, n = geo.attributes.normal, c = geo.attributes.color, e = geo.attributes.aEmit;
  for (let i = 0; i < p.count; i++) {
    if (e.getX(i) !== LEAF) continue;
    let dx = p.getX(i) - cx, dy = (p.getY(i) - cy) * 0.8, dz = p.getZ(i) - cz;
    const l = Math.hypot(dx, dy, dz) || 1;
    const out = (n.getX(i) * dx + n.getY(i) * dy + n.getZ(i) * dz) / l; // 1 = facing out of the crown
    const up = Math.min(1, Math.max(0, (p.getY(i) - y0) / (y1 - y0)));
    const k = (0.5 + 0.5 * Math.max(0, out * 0.5 + 0.5)) * (0.62 + 0.38 * Math.sqrt(up));
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  // shared corners only once: thousands of trees, so the vertex work counts
  return mergeVertices(geo, 1e-3);
}
function treeGeometry(lo = false) {
  const b = new PartBuilder();
  b.add(new THREE.CylinderGeometry(0.15, 0.27, 3.0, 7), { color: 0x5e4634, pos: [0, 1.5, 0] });
  if (lo) { // woods outside the city: three blobs, as many triangles as the old tree
    [[0, 3.7, 0, 1.9, 1.6, 1.9], [0.7, 4.6, 0.3, 1.35, 1.2, 1.35], [-0.6, 4.45, -0.4, 1.35, 1.3, 1.35]].forEach(([x, y, z, sx, sy, sz], k) =>
      b.add(lump(k * 2.3, 0.18), { color: k % 2 ? 0xf2f2f2 : 0xffffff, paint: 1, emit: LEAF, pos: [x, y, z], scale: [sx, sy, sz] }));
    return crownShade(b.build(), 0, 4.2, 0, 2.2, 6.0);
  }
  b.add(new THREE.CylinderGeometry(0.06, 0.11, 1.6, 5), { color: 0x5e4634, pos: [0.45, 3.2, 0.1], rot: [0.2, 0, -0.65] });
  b.add(new THREE.CylinderGeometry(0.05, 0.1, 1.5, 5), { color: 0x5e4634, pos: [-0.35, 3.3, -0.3], rot: [-0.45, 0, 0.5] });
  const L = [[0, 3.9, 0, 1.75, 1.45, 1.75], [0.85, 4.7, 0.35, 1.2, 1.05, 1.2], [-0.75, 4.55, -0.45, 1.25, 1.1, 1.25],
    [0.2, 5.35, -0.2, 1.05, 0.95, 1.05], [-0.4, 3.5, 0.9, 1.0, 0.85, 1.0], [1.0, 3.6, -0.7, 0.95, 0.8, 0.95]];
  L.forEach(([x, y, z, sx, sy, sz], k) => b.add(lump(k * 1.7), { color: k % 2 ? 0xf2f2f2 : 0xffffff, paint: 1, emit: LEAF, pos: [x, y, z], scale: [sx, sy, sz] }));
  return crownShade(b.build(), 0, 4.4, 0, 2.4, 6.3);
}
function pineGeometry(lo = false) {
  const b = new PartBuilder();
  b.add(new THREE.CylinderGeometry(0.12, 0.22, 2.4, 6), { color: 0x54402f, pos: [0, 1.2, 0] });
  const tiers = lo ? [[1.95, 3.0, 2.9], [1.5, 2.7, 4.5], [1.0, 2.2, 6.0]] : [[2.0, 2.2, 2.3], [1.75, 2.1, 3.4], [1.45, 2.0, 4.5], [1.1, 1.8, 5.5], [0.7, 1.6, 6.5]];
  tiers.forEach(([r, h, y], k) => {
    const g = new THREE.ConeGeometry(r, h, lo ? 8 : 9, 1);
    const p = g.attributes.position; // ragged hem
    for (let i = 0; i < p.count; i++) if (p.getY(i) < -h / 2 + 0.01) { const a = Math.atan2(p.getZ(i), p.getX(i)); const f = 1 + 0.12 * Math.sin(a * 5 + k * 2.3); p.setXYZ(i, p.getX(i) * f, p.getY(i) - 0.15 * (0.5 + 0.5 * Math.sin(a * 7 + k)), p.getZ(i) * f); }
    g.computeVertexNormals();
    b.add(g, { color: k % 2 ? 0xf0f0f0 : 0xffffff, paint: 1, emit: LEAF, pos: [0, y, 0], rot: [0, k * 0.7, 0] });
  });
  return crownShade(b.build(), 0, 4.2, 0, 1.3, 7.4);
}
function lampGeometry() {
  const b = new PartBuilder();
  b.add(new THREE.CylinderGeometry(0.08, 0.12, 6.2, 6), { color: 0x3a3f45, pos: [0, 3.1, 0] });
  b.box(0.12, 0.12, 1.6, 0, 6.1, 0.75, { color: 0x3a3f45 });
  b.box(0.36, 0.18, 0.7, 0, 6.0, 1.5, { color: 0x2e3338 });
  b.box(0.26, 0.06, 0.55, 0, 5.89, 1.5, { color: 0xfff6dc, emit: 3 });
  return b.build();
}
function bushGeometry() {
  const b = new PartBuilder();
  b.add(lump(0.4, 0.14), { color: 0xffffff, paint: 1, emit: LEAF, pos: [0, 0.5, 0], scale: [1, 0.75, 1] });
  b.add(lump(2.1, 0.14), { color: 0xeeeeee, paint: 1, emit: LEAF, pos: [0.6, 0.42, 0.25], scale: [0.72, 0.58, 0.72] });
  b.add(lump(3.3, 0.14), { color: 0xf6f6f6, paint: 1, emit: LEAF, pos: [-0.5, 0.38, -0.3], scale: [0.62, 0.5, 0.62] });
  return crownShade(b.build(), 0, 0.4, 0, -0.1, 1.1);
}

function bollardGeometry() {
  const b = new PartBuilder();
  b.add(new THREE.CylinderGeometry(0.09, 0.1, 0.9, 7), { color: 0x3b3f44, pos: [0, 0.45, 0] });
  b.add(new THREE.CylinderGeometry(0.102, 0.102, 0.1, 7), { color: 0xc9c6bd, pos: [0, 0.74, 0] });
  b.add(new THREE.SphereGeometry(0.09, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), { color: 0x3b3f44, pos: [0, 0.9, 0] });
  return b.build();
}
function binGeometry() {
  const b = new PartBuilder();
  b.add(new THREE.CylinderGeometry(0.035, 0.035, 1.05, 5), { color: 0x34383c, pos: [0, 0.52, -0.25] });
  b.add(new THREE.CylinderGeometry(0.22, 0.19, 0.62, 9, 1, true), { color: 0x3e5a46, pos: [0, 0.7, 0] });
  b.add(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 9), { color: 0x1d1f22, pos: [0, 0.98, 0] });
  b.add(new THREE.CylinderGeometry(0.19, 0.19, 0.02, 9), { color: 0x2a2d30, pos: [0, 0.4, 0] });
  return b.build();
}
function hydrantGeometry() {
  const b = new PartBuilder();
  b.add(new THREE.CylinderGeometry(0.13, 0.15, 0.62, 8), { color: 0xa3332a, pos: [0, 0.31, 0] });
  b.add(new THREE.SphereGeometry(0.135, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), { color: 0xa3332a, pos: [0, 0.62, 0] });
  b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.38, 6), { color: 0xb8b4aa, pos: [0, 0.42, 0], rot: [0, 0, Math.PI / 2] });
  b.add(new THREE.CylinderGeometry(0.18, 0.18, 0.05, 8), { color: 0x7f2822, pos: [0, 0.03, 0] });
  return b.build();
}
function signGeometry() {
  const b = new PartBuilder();
  b.add(new THREE.CylinderGeometry(0.035, 0.035, 2.5, 5), { color: 0x8c9096, pos: [0, 1.25, 0] });
  b.box(0.5, 0.5, 0.03, 0, 2.25, 0.04, { color: 0xffffff, paint: 1 });
  b.box(0.36, 0.36, 0.031, 0, 2.25, 0.04, { color: 0xeeeeee });
  b.box(0.36, 0.06, 0.032, 0, 2.25, 0.04, { color: 0x3a4a6a, paint: 1 });
  return b.build();
}
function postboxGeometry() {
  const b = new PartBuilder();
  b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.75, 6), { color: 0x34383c, pos: [0, 0.37, 0] });
  b.box(0.48, 0.55, 0.34, 0, 1.0, 0, { color: 0xd8a82a });
  b.add(new THREE.CylinderGeometry(0.24, 0.24, 0.34, 10, 1, false, 0, Math.PI), { color: 0xd8a82a, pos: [0, 1.27, 0], rot: [Math.PI / 2, Math.PI / 2, 0], scale: [1, 1, 0.5] });
  b.box(0.3, 0.03, 0.01, 0, 1.12, 0.175, { color: 0x1d1f22 });
  b.box(0.2, 0.12, 0.01, 0, 0.88, 0.175, { color: 0x2c2c2c });
  return b.build();
}

const LEAFY_TYPES = new Set(['tree', 'pine', 'bush', 'treeFar', 'pineFar']);
const HEDGE_GREENS = new Set([0x4f7f3c, 0x58853f, 0x4a7537]);
const SIGN_COLS = [0x2f5d9a, 0x2f5d9a, 0xb33a32, 0xd8b23a, 0x3d7a4a];
const TREE_GREENS = [0x55794a, 0x627f4c, 0x4a6b40, 0x6d8452, 0x50703e, 0x758956, 0x46623a, 0x5f6f45];
const PINE_GREENS = [0x3a5a40, 0x44624a, 0x33513a];

/** Destructible street furniture: trees, pines, lamps, bushes. */
export class Props {
  constructor(game) {
    this.game = game;
    this.types = {
      tree: { geo: treeGeometry(), list: [], half: [1.6, 2.8, 1.6], off: 2.8 },
      pine: { geo: pineGeometry(), list: [], half: [1.4, 3.4, 1.4], off: 3.4 },
      // the same trees in the woods outside the city, with fewer triangles (kind stays 'tree' / 'pine')
      treeFar: { geo: treeGeometry(true), list: [], half: [1.6, 2.8, 1.6], off: 2.8 },
      pineFar: { geo: pineGeometry(true), list: [], half: [1.4, 3.4, 1.4], off: 3.4 },
      lamp: { geo: lampGeometry(), list: [], half: [0.3, 3.1, 0.3], off: 3.1 },
      bush: { geo: bushGeometry(), list: [], half: [1, 0.5, 1], off: 0.5 },
      bollard: { geo: bollardGeometry(), list: [], half: [0.1, 0.45, 0.1], off: 0.45 },
      bin: { geo: binGeometry(), list: [], half: [0.22, 0.5, 0.22], off: 0.5 },
      hydrant: { geo: hydrantGeometry(), list: [], half: [0.18, 0.35, 0.18], off: 0.35 },
      sign: { geo: signGeometry(), list: [], half: [0.25, 1.25, 0.05], off: 1.25 },
      postbox: { geo: postboxGeometry(), list: [], half: [0.25, 0.7, 0.2], off: 0.7 },
    };
    this.grid = new Map(); this.cs = 16;
    this.statics = new PartBuilder();
    // hedges (green boxes) get the leafy surface
    const add = this.statics.add.bind(this.statics);
    this.statics.add = (geo, o = {}) => add(geo, HEDGE_GREENS.has(o.color) && !o.emit ? { ...o, emit: LEAF, color: new THREE.Color(o.color).offsetHSL(0.02, -0.2, -0.05) } : o);
  }
  add(kind, x, y, z, rotY = 0, scale = 1, tint = null) {
    const far = (kind === 'tree' || kind === 'pine') && Math.max(Math.abs(x), Math.abs(z)) > CITY_HALF + 24;
    const t = this.types[far ? kind + 'Far' : kind];
    const p = { kind, t, idx: t.list.length, x, y, z, rotY, scale, alive: true, tint };
    t.list.push(p);
    const key = this.key(x, z);
    if (!this.grid.has(key)) this.grid.set(key, []);
    this.grid.get(key).push(p);
    return p;
  }
  key(x, z) { return Math.floor(x / this.cs) + ',' + Math.floor(z / this.cs); }

  build(scene) {
    const mat = tintMaterial({ roughness: 0.9, flat: true });
    const leafMat = tintMaterial({ roughness: 0.85, leaf: true });
    const lampMat = tintMaterial({ roughness: 0.5 });
    for (const [name, t] of Object.entries(this.types)) {
      const n = Math.max(1, t.list.length);
      t.mesh = new THREE.InstancedMesh(t.geo, name === 'lamp' ? lampMat : LEAFY_TYPES.has(name) ? leafMat : mat, n);
      t.mesh.castShadow = true; t.mesh.receiveShadow = name !== 'lamp';
      t.mesh.frustumCulled = false;
      t.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      t.tint = instancedTint(t.mesh, n);
      t.dirty = new DirtyRanges(t.mesh.instanceMatrix, 16, 256);
      t.mesh.count = t.list.length;
      scene.add(t.mesh);
    }
    // lamp light pools
    const lamps = this.types.lamp.list;
    this.glow = new GlowPool(scene, lamps.length + 8, 0xffc78a);
    lamps.forEach((p, i) => { p.glow = i; });
    this.lampFx = new LampFX(scene, lamps);
    this.reset();
    const sg = this.statics.build();
    this.staticMesh = new THREE.Mesh(sg, tintMaterial({ roughness: 0.8, leaf: true }));
    this.staticMesh.castShadow = true; this.staticMesh.receiveShadow = true;
    scene.add(this.staticMesh);
  }

  reset() {
    for (const [name, t] of Object.entries(this.types)) {
      const greens = name === 'pine' || name === 'pineFar' ? PINE_GREENS : TREE_GREENS;
      const c = new THREE.Color();
      for (const p of t.list) {
        p.alive = true;
        _q.setFromAxisAngle(Y, p.rotY);
        _m.compose(_v.set(p.x, p.y, p.z), _q, _s.set(p.scale, p.scale, p.scale));
        t.mesh.setMatrixAt(p.idx, _m);
        if (LEAFY_TYPES.has(name)) {
          c.set(p.tint ?? greens[(Math.random() * greens.length) | 0]);
          c.multiplyScalar(0.9 + Math.random() * 0.2);
          t.tint.setXYZ(p.idx, c.r, c.g, c.b);
        } else if (name === 'sign') {
          c.set(p.tint ?? SIGN_COLS[p.idx % SIGN_COLS.length]);
          t.tint.setXYZ(p.idx, c.r, c.g, c.b);
        }
      }
      t.mesh.instanceMatrix.needsUpdate = true; t.tint.needsUpdate = true;
    }
    for (const p of this.types.lamp.list) {
      const dx = Math.sin(p.rotY) * 1.5 * p.scale, dz = Math.cos(p.rotY) * 1.5 * p.scale;
      this.glow.set(p.glow, p.x + dx, p.y + 0.06, p.z + dz, 9, 1);
    }
    this.glow.flush();
    this.lampFx.reset();
  }

  query(x, z, r, fn) {
    const c0x = Math.floor((x - r) / this.cs), c1x = Math.floor((x + r) / this.cs);
    const c0z = Math.floor((z - r) / this.cs), c1z = Math.floor((z + r) / this.cs);
    for (let i = c0x; i <= c1x; i++) for (let j = c0z; j <= c1z; j++) {
      const l = this.grid.get(i + ',' + j); if (!l) continue;
      for (const p of l) if (p.alive) { const d = Math.hypot(p.x - x, p.z - z); if (d < r) fn(p, d); }
    }
  }

  /** knock props over / fling them */
  blast(center, radius, power) {
    let n = 0;
    this.query(center.x, center.z, radius, (p, d) => {
      const k = 1 - d / radius;
      if (k < 0.15 && rand() > 0.5) return;
      this.knock(p, center, power * k);
      n++;
    });
    return n;
  }

  knock(p, from, strength) {
    if (!p.alive) return;
    p.alive = false;
    const t = p.t;
    if (p.glow !== undefined) { this.glow.hide(p.glow); this.lampFx.off(p.glow); }
    _v.set(p.x - from.x, 0, p.z - from.z);
    const d = _v.length() || 1; _v.divideScalar(d);
    const axis = new THREE.Vector3(_v.z, 0, -_v.x); // tip away from the blast
    const s = p.scale;
    const half = new THREE.Vector3(t.half[0] * s, t.half[1] * s, t.half[2] * s);
    const off = new THREE.Vector3(0, t.off * s, 0);
    const pos = new THREE.Vector3(p.x, p.y + t.off * s, p.z);
    const fling = Math.max(0, strength - 6) * 0.6;
    const body = new Body({
      mesh: t.mesh, idx: p.idx, dirty: t.dirty, pos, quat: _q.setFromAxisAngle(Y, p.rotY), scale: _s.set(s, s, s),
      half, offset: off,
      vel: new THREE.Vector3(_v.x * (2 + fling), fling * 0.5, _v.z * (2 + fling)),
      ang: axis.multiplyScalar(Math.min(6, 1.5 + strength * 0.25)),
      kind: 'prop', maxAge: 10,
    });
    body.impacted = strength < 10;
    this.game.physics.add(body);
    this.game.onPropDestroyed(p);
  }

  update() {
    for (const t of Object.values(this.types)) t.dirty.flush();
  }
}

/**
 * What the street lamps do to the air and a wet street after dark: a soft halo
 * around each lamp head (wider in rain and mist), and a long shimmering streak
 * of reflected light on the wet ground running towards the viewer. Both are
 * placed once; the shaders face them to the camera, so the CPU does nothing per frame.
 */
export class LampFX {
  constructor(scene, lamps) {
    const n = Math.max(1, lamps.length);
    this.n = lamps.length;
    this.head = new Float32Array(n * 3); this.on = new THREE.BufferAttribute(new Float32Array(n).fill(1), 1);
    lamps.forEach((p, i) => {
      const dx = Math.sin(p.rotY) * 1.5 * p.scale, dz = Math.cos(p.rotY) * 1.5 * p.scale;
      this.head.set([p.x + dx, p.y + 5.85 * p.scale, p.z + dz], i * 3);
    });
    const common = { uNight: uniforms.uNight, uRain: uniforms.uRain, uMist: uniforms.uMist, uTime: uniforms.uTime };
    // halos
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(this.head, 3));
    hg.setAttribute('aOn', this.on);
    this.vh = { value: 800 };
    const hm = new THREE.ShaderMaterial({
      uniforms: { ...common, uViewH: this.vh },
      vertexShader: `uniform float uNight, uMist, uViewH; attribute float aOn; varying float vA;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float d = max(1.0, -mv.z);
          vA = aOn * uNight * (1.0 - smoothstep(700.0, 1100.0, d));
          gl_PointSize = vA < 0.01 ? 0.0 : (1.6 + 2.6 * uMist) * projectionMatrix[1][1] * uViewH / d;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform float uMist; varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
          float a = exp(-d * d * 5.0) * (0.12 + 0.3 * uMist) + exp(-d * d * 70.0) * 0.35;
          gl_FragColor = vec4(vec3(1.0, 0.8, 0.55) * a * vA, 1.0);
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.halo = new THREE.Points(hg, hm);
    this.halo.onBeforeRender = (r) => { this.vh.value = r.getDrawingBufferSize(_v2).y * 0.5; };
    // wet reflections: one quad per lamp, turned to the camera in the vertex shader
    const sg = new THREE.InstancedBufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 0, 1, -0.5, 0, 1]), 3));
    sg.setIndex([0, 2, 1, 0, 3, 2]);
    sg.setAttribute('aP', new THREE.InstancedBufferAttribute(this.head, 3));
    this.son = new THREE.InstancedBufferAttribute(this.on.array, 1);
    sg.setAttribute('aOn', this.son);
    sg.instanceCount = this.n;
    const sm = new THREE.ShaderMaterial({
      uniforms: common,
      vertexShader: `uniform float uNight, uRain; attribute vec3 aP; attribute float aOn; varying vec2 vQ; varying float vA; varying float vS;
        void main() {
          vec2 toC = cameraPosition.xz - aP.xz; float dist = max(1.0, length(toC)); toC /= dist;
          vec2 side = vec2(-toC.y, toC.x);
          // the lamp's mirror image sits where the view ray bounces off the ground; ripples smear it along the view
          float m = dist * aP.y / (max(cameraPosition.y, 1.0) + aP.y);
          float L = clamp(m * 1.7 + 4.0, 5.0, 40.0);
          float W = 0.9 + 0.4 * (1.0 - uRain);
          vA = aOn * uNight * smoothstep(0.15, 0.6, uRain) * (1.0 - smoothstep(450.0, 700.0, dist));
          vQ = position.xz; vS = aP.x * 0.37 + aP.z * 0.71;
          vec2 xz = aP.xz + side * position.x * W + toC * (m * 0.3 + position.z * L - 0.6);
          gl_Position = vA < 0.005 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(xz.x, 0.08, xz.y, 1.0);
        }`,
      fragmentShader: `uniform float uTime; varying vec2 vQ; varying float vA; varying float vS;
        void main() {
          float across = exp(-vQ.x * vQ.x * 14.0);
          float along = smoothstep(0.0, 0.08, vQ.y) * pow(1.0 - vQ.y, 1.3) * (0.6 + 0.8 * exp(-pow(vQ.y - 0.35, 2.0) * 20.0));
          float shim = 0.55 + 0.45 * sin(vQ.y * 46.0 - uTime * 5.0 + vS) * sin(vQ.y * 17.0 + uTime * 2.3 + vS * 2.0);
          gl_FragColor = vec4(vec3(1.0, 0.78, 0.5) * across * along * shim * vA * 0.55, 1.0);
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.streak = new THREE.Mesh(sg, sm);
    for (const o of [this.halo, this.streak]) { o.frustumCulled = false; o.layers.set(FX_LAYER); o.renderOrder = 3; scene.add(o); }
    this.halo.visible = this.streak.visible = this.n > 0;
  }
  off(i) { this.on.array[i] = 0; this.on.needsUpdate = true; this.son.needsUpdate = true; }
  reset() { this.on.array.fill(1); this.on.needsUpdate = true; this.son.needsUpdate = true; }
}
const _v2 = new THREE.Vector2();

/** Additive light pools projected on the ground (lamps, headlights). */
export class GlowPool {
  constructor(scene, n, color) {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uNight: uniforms.uNight, uColor: { value: new THREE.Color(color) } },
      vertexShader: `varying vec2 vUv; attribute float aI; varying float vI;
        void main(){ vUv = uv; vI = aI; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uNight; uniform vec3 uColor; varying vec2 vUv; varying float vI;
        void main(){ float d = length(vUv - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.2);
          gl_FragColor = vec4(uColor * a * uNight * vI * 0.35, 1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, n);
    this.aI = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1);
    g.setAttribute('aI', this.aI);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(FX_LAYER);
    this.mesh.renderOrder = 2;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) this.hide(i);
    scene.add(this.mesh);
  }
  set(i, x, y, z, size, intensity = 1, rot = 0, stretch = 1) {
    _q.setFromAxisAngle(Y, rot);
    _m.compose(_v.set(x, y, z), _q, _s.set(size, 1, size * stretch));
    this.mesh.setMatrixAt(i, _m);
    this.aI.setX(i, intensity);
  }
  hide(i) { _m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, _m); this.flush(); }
  flush() { this.mesh.instanceMatrix.needsUpdate = true; this.aI.needsUpdate = true; }
}
