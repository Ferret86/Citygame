import * as THREE from 'three';
import { uniforms, FX_LAYER, GLSL_NOISE } from '../shared.js';
import { rand } from '../util/rng.js';
import { DirtyRanges } from '../util/geometry.js';
import { GRAVITY } from '../config.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const _c = new THREE.Color();

/** GPU billboards simulated on the CPU (smoke, dust, fire, sparks). */
class ParticleSystem {
  constructor(scene, max, additive) {
    this.max = max; this.cap = max; this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1);
    g.index = base.index; g.attributes.position = base.attributes.position; g.attributes.uv = base.attributes.uv;
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aRot = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPos', this.aPos); g.setAttribute('aCol', this.aCol); g.setAttribute('aRot', this.aRot);
    g.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uLight: { value: new THREE.Color(1, 1, 1) }, uSun: { value: new THREE.Color(0, 0, 0) } },
      vertexShader: `attribute vec4 aPos; attribute vec4 aCol; attribute vec2 aRot;
        varying vec4 vCol; varying vec2 vUv; varying float vSeed;
        void main(){ vec4 mv = modelViewMatrix * vec4(aPos.xyz, 1.0);
          float c = cos(aRot.x), s = sin(aRot.x);
          vec2 p = mat2(c, -s, s, c) * position.xy * aPos.w;
          mv.xy += p; gl_Position = projectionMatrix * mv; vUv = uv; vCol = aCol; vSeed = aRot.y; }`,
      fragmentShader: `uniform vec3 uLight; uniform vec3 uSun; varying vec4 vCol; varying vec2 vUv; varying float vSeed;
        ${GLSL_NOISE}
        void main(){
          vec2 q = vUv - 0.5; float d = length(q) * 2.0;
          float n = vnoise(vUv * 3.5 + vSeed * 7.0) * 0.6 + vnoise(vUv * 7.0 - vSeed * 3.0) * 0.4;
          ${additive
    // flame: ragged tongues, a hot yellow core cooling to deep red at the edge
    ? `float a = smoothstep(1.0, 0.25, d + (n - 0.5) * 0.9) * (0.35 + 0.9 * n * n);
       vec3 c = vCol.rgb * mix(vec3(1.05, 0.95, 0.8), vec3(0.95, 0.55, 0.35), smoothstep(0.1, 0.8, d + (0.5 - n) * 0.3));
       gl_FragColor = vec4(c * a * vCol.a, 1.0);`
    // a soft billow: thin at the rim, denser inside, the sunlit top brighter than the shaded underside
    : `float a = 1.0 - smoothstep(0.05, 1.0, d + (n - 0.5) * 0.55); a *= a * (0.65 + 0.35 * n);
       float top = clamp(0.5 - q.y * 1.4 + (n - 0.5) * 0.4, 0.0, 1.0);
       vec3 L = uLight * (0.62 + 0.18 * n) + uSun * (0.15 + 0.5 * top);
       gl_FragColor = vec4(vCol.rgb * L, min(1.0, a * 1.25) * vCol.a);`}
        }`,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mat = mat;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(FX_LAYER);
    this.mesh.renderOrder = additive ? 4 : 3;
    this.geo = g;
    // CPU state
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max * 2); this.col0 = new Float32Array(max * 4); this.col1 = new Float32Array(max * 4);
    this.rot = new Float32Array(max * 2); this.phys = new Float32Array(max * 2); // drag, buoyancy
    this.seed = new Float32Array(max);
    scene.add(this.mesh);
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, c0, c1, drag = 1, buoy = 0) {
    if (this.n >= this.cap) return;
    // on reduced quality only part of the puffs are spawned, each a little bigger
    if (this.density < 1) { if (rand() > this.density) return; const k = 1 / Math.sqrt(this.density); s0 *= k; s1 *= k; }
    const i = this.n++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.life[i] = 0; this.maxLife[i] = life;
    this.size[i * 2] = s0; this.size[i * 2 + 1] = s1;
    this.col0.set(c0, i * 4); this.col1.set(c1, i * 4);
    this.rot[i * 2] = rand() * 6.28; this.rot[i * 2 + 1] = (rand() - 0.5) * 1.2;
    this.phys[i * 2] = drag; this.phys[i * 2 + 1] = buoy;
    this.seed[i] = rand() * 10;
  }
  update(dt, ground) {
    let i = 0;
    while (i < this.n) {
      this.life[i] += dt;
      if (this.life[i] >= this.maxLife[i]) { this.kill(i); continue; }
      const d = Math.exp(-this.phys[i * 2] * dt);
      this.v[i * 3] *= d; this.v[i * 3 + 2] *= d;
      this.v[i * 3 + 1] = this.v[i * 3 + 1] * d + this.phys[i * 2 + 1] * dt;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      if (this.p[i * 3 + 1] < 0.2) { this.p[i * 3 + 1] = 0.2; this.v[i * 3 + 1] *= -0.3; }
      this.rot[i * 2] += this.rot[i * 2 + 1] * dt;
      const t = this.life[i] / this.maxLife[i];
      const sz = this.size[i * 2] + (this.size[i * 2 + 1] - this.size[i * 2]) * (1 - (1 - t) * (1 - t));
      this.aPos.setXYZW(i, this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2], sz);
      const fade = Math.min(1, t * 8) * (1 - t);
      const o = i * 4;
      this.aCol.setXYZW(i,
        this.col0[o] + (this.col1[o] - this.col0[o]) * t,
        this.col0[o + 1] + (this.col1[o + 1] - this.col0[o + 1]) * t,
        this.col0[o + 2] + (this.col1[o + 2] - this.col0[o + 2]) * t,
        (this.col0[o + 3] + (this.col1[o + 3] - this.col0[o + 3]) * t) * fade);
      this.aRot.setXY(i, this.rot[i * 2], this.seed[i]);
      i++;
    }
    this.geo.instanceCount = this.n;
    this.aPos.needsUpdate = true; this.aCol.needsUpdate = true; this.aRot.needsUpdate = true;
  }
  kill(i) {
    const j = --this.n;
    if (i === j) return;
    const cp = (arr, s) => { for (let k = 0; k < s; k++) arr[i * s + k] = arr[j * s + k]; };
    cp(this.p, 3); cp(this.v, 3); cp(this.life, 1); cp(this.maxLife, 1); cp(this.size, 2); cp(this.col0, 4); cp(this.col1, 4); cp(this.rot, 2); cp(this.phys, 2); cp(this.seed, 1);
  }
  clear() { this.n = 0; this.geo.instanceCount = 0; }
}

/** Small tumbling chips of concrete and glass. */
class Chips {
  constructor(scene, max, rubble) {
    this.max = max; this.rubble = rubble;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, _c.set(0xffffff));
    this.items = []; this.cursor = 0;
    for (let i = 0; i < max; i++) { this.items.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: 1, life: 0 }); this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0)); }
    this.dirty = new DirtyRanges(this.mesh.instanceMatrix, 16, 256);
    scene.add(this.mesh);
  }
  spawn(pos, color, n, strength) {
    for (let k = 0; k < n; k++) {
      const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
      const c = this.items[i];
      c.alive = true; c.life = 6 + rand() * 4;
      c.p.set(pos.x + (rand() - 0.5) * 2.5, pos.y + (rand() - 0.5) * 2.5, pos.z + (rand() - 0.5) * 2.5);
      const sp = strength * (0.3 + rand() * 0.8);
      c.v.set((rand() - 0.5) * 2, rand() * 1.2, (rand() - 0.5) * 2).normalize().multiplyScalar(sp);
      c.v.y += rand() * strength * 0.3;
      c.w.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(18);
      c.s = 0.2 + rand() * 0.45;
      _c.set(rand() < 0.15 ? 0x9aa6b0 : color).multiplyScalar(0.6 + rand() * 0.5);
      this.mesh.setColorAt(i, _c);
    }
    this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      const c = this.items[i]; if (!c.alive) continue;
      c.life -= dt;
      if (c.life <= 0) { c.alive = false; this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0)); this.dirty.mark(i); continue; }
      const g = this.rubble.get(c.p.x, c.p.z);
      if (c.p.y > g + c.s * 0.5 || c.v.y > 0) {
        c.v.y -= GRAVITY * dt;
        c.p.addScaledVector(c.v, dt);
        c.r.x += c.w.x * dt; c.r.y += c.w.y * dt; c.r.z += c.w.z * dt;
        if (c.p.y < g + c.s * 0.5) { c.p.y = g + c.s * 0.5; c.v.y *= -0.3; c.v.x *= 0.5; c.v.z *= 0.5; c.w.multiplyScalar(0.5); }
      }
      const sc = c.s * Math.min(1, c.life);
      _m.compose(c.p, _q.setFromEuler(c.r), _s.set(sc, sc * 0.7, sc));
      this.mesh.setMatrixAt(i, _m); this.dirty.mark(i);
    }
    this.dirty.flush();
  }
  clear() { for (let i = 0; i < this.max; i++) { this.items[i].alive = false; this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0)); } this.mesh.instanceMatrix.needsUpdate = true; }
}

/** Scorch marks on the ground. */
class Decals {
  constructor(scene, max) {
    this.max = max; this.cursor = 0;
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv; varying float vS; attribute float aSeed;
        void main(){ vUv = uv; vS = aSeed; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv; varying float vS; ${GLSL_NOISE}
        void main(){ vec2 q = vUv - 0.5; float d = length(q) * 2.0;
          float n = fbm(vUv * 5.0 + vS);
          float a = smoothstep(1.0, 0.3, d + (n - 0.5) * 0.6) * 0.85;
          float rays = 0.6 + 0.4 * sin(atan(q.y, q.x) * 9.0 + vS * 4.0);
          gl_FragColor = vec4(vec3(0.05, 0.045, 0.04), a * mix(1.0, rays, smoothstep(0.3, 0.9, d))); }`,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.seed = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    g.setAttribute('aSeed', this.seed);
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.layers.set(FX_LAYER); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
    scene.add(this.mesh);
  }
  add(x, y, z, r) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    _m.compose(_v.set(x, y + 0.2, z), _q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28), _s.set(r, 1, r));
    this.mesh.setMatrixAt(i, _m); this.seed.setX(i, rand() * 50);
    this.mesh.instanceMatrix.needsUpdate = true; this.seed.needsUpdate = true;
  }
  clear() { for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0)); this.mesh.instanceMatrix.needsUpdate = true; }
}

export class FX {
  constructor(game, scene) {
    this.game = game; this.scene = scene;
    this.smoke = new ParticleSystem(scene, 9000, false);
    this.fire = new ParticleSystem(scene, 5000, true);
    this.chipsSys = new Chips(scene, 2500, game.rubble);
    this.decals = new Decals(scene, 160);
    this.emitters = [];
    this.lights = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffa050, 0, 120, 1.6);
      l.userData.t = 0; scene.add(l); this.lights.push(l);
    }
    this.rings = [];
    // the shock front: a soft band of dust skimming the ground, not a drawn line
    const ringMat = new THREE.ShaderMaterial({
      uniforms: { opacity: { value: 0 }, uLight: uniforms.uAmb },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float opacity; uniform vec3 uLight; varying vec2 vUv; ${GLSL_NOISE}
        void main(){ vec2 q = vUv - 0.5; float r = length(q) * 2.0;
          float band = smoothstep(0.55, 0.92, r) * (1.0 - smoothstep(0.93, 1.0, r));
          float n = vnoise(vec2(atan(q.y, q.x) * 6.0, r * 4.0)) * 0.6 + 0.4;
          gl_FragColor = vec4(vec3(0.78, 0.74, 0.66) * (uLight + 0.25), band * n * opacity); }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.5, 1, 64, 2).rotateX(-Math.PI / 2), ringMat.clone());
      m.visible = false; m.layers.set(FX_LAYER); m.renderOrder = 5; scene.add(m); this.rings.push(m);
    }
    this.dustBudget = 0;
    this.density = 1;
  }

  /** particle budget for the quality setting: 1 = everything, 0.35 = weak devices */
  setDensity(k) {
    this.density = k;
    for (const P of [this.smoke, this.fire]) { P.density = k; P.cap = Math.max(600, Math.floor(P.max * k)); }
  }

  get light() { return uniforms.uAmb.value; }

  flash(pos, intensity, range) {
    const l = this.lights.reduce((a, b) => (a.userData.t < b.userData.t ? a : b));
    l.position.copy(pos); l.position.y += 6;
    l.userData.t = 1; l.userData.i = intensity; l.distance = range;
  }
  ring(pos, radius) {
    const r = this.rings.find((m) => !m.visible) || this.rings[0];
    r.visible = true; r.position.set(pos.x, pos.y + 0.5, pos.z); r.userData = { t: 0, R: radius * 2.4 };
  }

  explosion(pos, radius) {
    const ground = this.game.rubble.get(pos.x, pos.z);
    const big = radius / 8;
    this.flash(pos, 900 * big * big, radius * 9);
    this.ring({ x: pos.x, y: ground, z: pos.z }, radius);
    // fireball
    const nf = Math.min(110, 20 + radius * 4);
    for (let i = 0; i < nf; i++) {
      const d = _v.set(rand() - 0.5, rand() * 0.9 - 0.2, rand() - 0.5).normalize();
      const sp = radius * (0.8 + rand() * 1.6);
      this.fire.emit(pos.x, pos.y + 0.5, pos.z, d.x * sp, d.y * sp + 2, d.z * sp, 0.5 + rand() * 0.7,
        radius * 0.4, radius * (0.8 + rand() * 0.5), [2.2, 1.0, 0.3, 0.6], [0.45, 0.07, 0.01, 0.0], 3.5, 6);
    }
    // sparks
    for (let i = 0; i < 40 + radius * 3; i++) {
      const d = _v.set(rand() - 0.5, rand() * 1.2, rand() - 0.5).normalize();
      const sp = radius * (2 + rand() * 3);
      this.fire.emit(pos.x, pos.y, pos.z, d.x * sp, d.y * sp, d.z * sp, 0.6 + rand() * 0.8, 0.5, 0.15, [4, 2.6, 1.2, 1], [2, 0.6, 0.1, 0], 1.2, -GRAVITY);
    }
    // smoke column
    const ns = Math.min(260, 40 + radius * 10);
    for (let i = 0; i < ns; i++) {
      const d = _v.set(rand() - 0.5, rand() * 0.6, rand() - 0.5).normalize();
      const sp = radius * (0.3 + rand() * 1.1);
      // the fireball rolls over into a dark, sooty cloud that pales as it thins
      const g = 0.1 + rand() * 0.1;
      this.smoke.emit(pos.x + d.x * radius * 0.3, pos.y + rand() * radius * 0.4, pos.z + d.z * radius * 0.3, d.x * sp, d.y * sp + 2 + rand() * 4, d.z * sp,
        5 + rand() * 7, radius * 0.6, radius * (1.6 + rand() * 1.4), [g, g * 0.93, g * 0.86, 0.9], [g * 2.6, g * 2.5, g * 2.4, 0.0], 0.9, 1.8);
    }
    // ground dust ring
    const nd = Math.min(140, 20 + radius * 6);
    for (let i = 0; i < nd; i++) {
      const a = rand() * 6.28, sp = radius * (1.5 + rand() * 2);
      this.smoke.emit(pos.x, ground + 0.8, pos.z, Math.cos(a) * sp, rand() * 1.5, Math.sin(a) * sp, 3 + rand() * 4,
        radius * 0.3, radius * (0.9 + rand()), [0.72, 0.66, 0.56, 0.7], [0.8, 0.76, 0.7, 0.0], 1.6, 0.4);
    }
    this.decals.add(pos.x, ground, pos.z, radius * 2.6);
    // lingering fires
    const nfire = Math.ceil(radius / 5);
    for (let i = 0; i < nfire; i++) this.fireAt(new THREE.Vector3(pos.x + (rand() - 0.5) * radius, ground, pos.z + (rand() - 0.5) * radius), 8 + rand() * 14, 0.6 + rand() * 0.6);
  }

  fireAt(pos, life, size) {
    this.emitters.push({ pos: pos.clone(), life, size, acc: 0, kind: 'fire' });
  }
  smokeAt(pos, life, size) { this.emitters.push({ pos: pos.clone(), life, size, acc: 0, kind: 'smoke' }); }
  trail(obj, kind) { this.emitters.push({ obj, kind, acc: 0, life: 999 }); }

  dust(pos, size, n = 2) {
    if (this.dustBudget <= 0) return;
    this.dustBudget -= n;
    for (let i = 0; i < n * 3; i++) {
      const a = rand() * 6.28, sp = size * (1 + rand() * 2);
      const g = this.game.rubble.get(pos.x, pos.z);
      this.smoke.emit(pos.x, Math.max(pos.y - 1, g + 0.5), pos.z, Math.cos(a) * sp, 0.5 + rand() * 1.5, Math.sin(a) * sp,
        3 + rand() * 4, size * 1.2, size * (3 + rand() * 2), [0.74, 0.69, 0.6, 0.6], [0.8, 0.77, 0.72, 0], 1.4, 0.5);
    }
  }
  bigDust(pos, size) {
    for (let i = 0; i < 70; i++) {
      const a = rand() * 6.28, sp = size * (0.5 + rand() * 1.5);
      this.smoke.emit(pos.x + Math.cos(a) * size * 0.5, pos.y + rand() * size, pos.z + Math.sin(a) * size * 0.5, Math.cos(a) * sp, 0.5 + rand() * 2, Math.sin(a) * sp,
        6 + rand() * 6, size * 0.8, size * (2 + rand() * 1.5), [0.74, 0.69, 0.6, 0.7], [0.82, 0.79, 0.74, 0], 0.9, 0.6);
    }
  }
  /** a puff of white steam (cooling towers) */
  steam(x, y, z, size, n = 2, grey = 0.93) {
    for (let i = 0; i < n; i++)
      this.smoke.emit(x + (rand() - 0.5) * size * 0.7, y, z + (rand() - 0.5) * size * 0.7, 0.7 + rand() * 0.5, 2.2 + rand() * 1.4, 0.2 + rand() * 0.3,
        9 + rand() * 5, size * 0.8, size * 2.6, [grey, grey, grey + 0.02, 0.5], [grey + 0.04, grey + 0.04, grey + 0.05, 0], 0.3, 0.9);
  }
  chips(pos, color, n, strength) { this.chipsSys.spawn(pos, color, Math.max(1, Math.round(n * (this.density < 1 ? 0.3 + 0.7 * this.density : 1))), Math.min(30, strength)); }

  update(dt) {
    this.dustBudget = Math.min(60, this.dustBudget + dt * 120);
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      e.life -= dt;
      if (e.kind === 'fire') {
        if (e.life <= 0) { this.emitters.splice(i, 1); continue; }
        e.acc += dt * 30 * e.size;
        const k = Math.min(1, e.life / 4);
        while (e.acc > 1) {
          e.acc -= 1;
          const p = e.pos;
          this.fire.emit(p.x + (rand() - 0.5) * 2 * e.size, p.y + 0.3, p.z + (rand() - 0.5) * 2 * e.size, (rand() - 0.5), 2 + rand() * 3, (rand() - 0.5),
            0.5 + rand() * 0.6, 1.6 * e.size * k, 0.4, [2.6, 1.3, 0.35, 1], [1.2, 0.2, 0.02, 0], 1, 3);
          if (rand() < 0.35) {
            const g = 0.12 + rand() * 0.08;
            this.smoke.emit(p.x + (rand() - 0.5) * e.size, p.y + 2, p.z + (rand() - 0.5) * e.size, (rand() - 0.5) + 1.2, 3 + rand() * 2, (rand() - 0.5) + 0.5,
              5 + rand() * 4, 1.5 * e.size, 7 * e.size, [g, g, g, 0.7 * k], [g * 2, g * 2, g * 2, 0], 0.4, 1.2);
          }
        }
      } else if (e.kind === 'smoke') {
        if (e.life <= 0) { this.emitters.splice(i, 1); continue; }
        e.acc += dt * 5;
        while (e.acc > 1) {
          e.acc -= 1;
          const p = e.pos, g = 0.55 + rand() * 0.2;
          this.smoke.emit(p.x + (rand() - 0.5), p.y + 0.8, p.z + (rand() - 0.5), 0.4 + rand() * 0.4, 1.2 + rand(), rand() * 0.4,
            4 + rand() * 2, e.size, e.size * 5, [g, g, g, 0.45 * Math.min(1, e.life / 5)], [g * 1.3, g * 1.3, g * 1.3, 0], 0.4, 0.6);
        }
      } else if (e.obj) {
        if (e.obj.done) { this.emitters.splice(i, 1); continue; }
        const p = e.obj.pos;
        e.acc += dt * (e.kind === 'meteor' ? 140 : 70);
        while (e.acc > 1) {
          e.acc -= 1;
          if (e.kind === 'meteor') {
            this.fire.emit(p.x + (rand() - 0.5) * 3, p.y + (rand() - 0.5) * 3, p.z + (rand() - 0.5) * 3, (rand() - 0.5) * 4, (rand() - 0.5) * 4, (rand() - 0.5) * 4, 0.6 + rand() * 0.5, 6, 2, [3.5, 2.2, 1.0, 1], [1.5, 0.3, 0.05, 0], 2, 0);
            const g = 0.2 + rand() * 0.1;
            this.smoke.emit(p.x, p.y, p.z, (rand() - 0.5) * 2, (rand() - 0.5) * 2, (rand() - 0.5) * 2, 4 + rand() * 3, 4, 14, [g, g, g, 0.8], [g * 2, g * 2, g * 2, 0], 0.6, 0.5);
          } else {
            this.fire.emit(p.x, p.y, p.z, 0, 0, 0, 0.18, 1.6, 0.4, [3, 2, 1, 1], [1, 0.3, 0.1, 0], 1, 0);
            this.smoke.emit(p.x, p.y, p.z, (rand() - 0.5), (rand() - 0.5), (rand() - 0.5), 2.5 + rand() * 1.5, 0.8, 3.5, [0.8, 0.8, 0.8, 0.6], [0.9, 0.9, 0.9, 0], 0.5, 0.3);
          }
        }
      }
    }
    for (const l of this.lights) {
      if (l.userData.t > 0) { l.userData.t = Math.max(0, l.userData.t - dt * 2.2); l.intensity = l.userData.i * l.userData.t * l.userData.t; }
      else l.intensity = 0;
    }
    for (const r of this.rings) {
      if (!r.visible) continue;
      r.userData.t += dt;
      const t = r.userData.t / 0.7;
      if (t >= 1) { r.visible = false; continue; }
      const s = r.userData.R * (1 - (1 - t) * (1 - t)) + 0.1;
      r.scale.set(s, 1, s);
      r.material.uniforms.opacity.value = (1 - t) * (1 - t) * 0.55;
      r.material.uniforms.uLight.value.copy(uniforms.uAmb.value);
    }
    const L = uniforms.uAmb.value;
    this.smoke.mat.uniforms.uLight.value.copy(L);
    this.smoke.mat.uniforms.uSun.value.copy(uniforms.uSunCol.value).multiplyScalar(0.55 * (1 - uniforms.uNight.value));
    this.smoke.update(dt); this.fire.update(dt);
    this.chipsSys.update(dt);
  }

  clear() {
    this.smoke.clear(); this.fire.clear(); this.chipsSys.clear(); this.decals.clear(); this.emitters.length = 0;
  }
}
