import * as THREE from 'three';
import { GlowPool } from '../world/props.js';
import { uniforms, FX_LAYER } from '../shared.js';
import { rand } from '../util/rng.js';

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);

/**
 * Light at night: the biggest fires near the camera get real point lights
 * (flickering, lighting facades and streets), every fire throws an orange pool
 * on the ground, survivors and soldiers out in the dark carry torches, and the
 * army sweeps the approaches with searchlights from its watchtowers.
 */
export class NightLights {
  constructor(game, scene) {
    this.game = game;
    this.fireLights = [];
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xff8a3a, 0, 90, 1.7);
      l.userData = { x: 0, y: 0, z: 0, w: 0, ph: rand() * 10 };
      scene.add(l); this.fireLights.push(l);
    }
    this.nFire = 6;
    this.fireGlow = new GlowPool(scene, 240, 0xff7a2a);
    this.torch = new GlowPool(scene, 220, 0xfff0cf);
    this.spot = new GlowPool(scene, 24, 0xdfe8ff);
    // searchlight beams: open cones, brightest at the lamp
    const cone = new THREE.CylinderGeometry(0.35, 1, 1, 18, 1, true).translate(0, -0.5, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uNight: uniforms.uNight },
      vertexShader: `varying float vT; void main(){ vT = -position.y; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uNight; varying float vT; void main(){ float a = (0.12 + 0.88 * (1.0 - vT) * (1.0 - vT)) * 0.16 * uNight; gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * a, 1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.beams = new THREE.InstancedMesh(cone, mat, 24);
    this.beams.layers.set(FX_LAYER); this.beams.frustumCulled = false; this.beams.count = 0;
    scene.add(this.beams);
    this.t = 0; this.acc = 0;
  }

  setQuality(q) {
    this.nFire = q === 'low' ? 1 : q === 'medium' ? 3 : 6;
    this.fireLights.forEach((l, i) => { l.visible = i < this.nFire; });
  }

  update(dt) {
    const G = this.game, night = uniforms.uNight.value, cam = G.rig.target;
    this.t += dt;
    this.acc += dt;
    if (this.acc >= 0.12) { this.acc = 0; this.pickFires(cam); }
    // flicker
    for (let i = 0; i < this.fireLights.length; i++) {
      const l = this.fireLights[i], u = l.userData;
      if (i >= this.nFire || u.w <= 0) { l.intensity = 0; continue; }
      const f = 0.75 + 0.15 * Math.sin(this.t * 13 + u.ph) + 0.1 * Math.sin(this.t * 29 + u.ph * 3);
      l.position.set(u.x + Math.sin(this.t * 7 + u.ph) * 0.4, u.y, u.z + Math.cos(this.t * 9 + u.ph) * 0.4);
      l.intensity = Math.min(1, u.w) * (60 + 260 * night) * f;
      l.distance = 40 + Math.min(1, u.w) * 70;
    }
    this.torches(night, cam);
    this.searchlights(dt, night);
  }

  /** gather fires into hot spots and give the biggest ones near the camera a light */
  pickFires(cam) {
    const F = this.game.fire, spots = [];
    if (F) {
      const byB = new Map();
      for (const p of F.pieces) {
        let s = byB.get(p.b);
        if (!s) { s = { x: 0, y: 0, z: 0, n: 0, w: 0 }; byB.set(p.b, s); }
        s.x += p.center.x; s.y += p.center.y; s.z += p.center.z; s.n++; s.w += p.fire.heat;
      }
      for (const s of byB.values()) spots.push({ x: s.x / s.n, y: s.y / s.n + 2, z: s.z / s.n, w: Math.min(2, s.w / 3) });
      // grass fires: one spot per 24 m square
      const cells = new Map();
      for (const k of F.ground) {
        const [x, z] = F.cellXZ(k), key = Math.floor(x / 24) + ',' + Math.floor(z / 24);
        let s = cells.get(key); if (!s) { s = { x: 0, y: 2, z: 0, n: 0 }; cells.set(key, s); }
        s.x += x; s.z += z; s.n++;
      }
      for (const s of cells.values()) spots.push({ x: s.x / s.n, y: 2.5, z: s.z / s.n, w: Math.min(1.2, s.n / 8) });
      for (const e of F.cars) { const p = e.body ? e.body.pos : e.c; spots.push({ x: p.x, y: 2.5, z: p.z, w: 0.6 }); }
      for (const p of F.trees) spots.push({ x: p.x, y: 6, z: p.z, w: 0.45 });
      if (this.game.hygiene) for (const p of this.game.hygiene.pyres) spots.push({ x: p.x, y: p.y + 2, z: p.z, w: 0.8 });
    }
    // ground glow for every spot near the camera
    let g = 0;
    for (const s of spots) {
      if (g >= 240) break;
      if (Math.abs(s.x - cam.x) > 600 || Math.abs(s.z - cam.z) > 600) continue;
      this.fireGlow.set(g++, s.x, 0.08, s.z, 12 + s.w * 16, 0.75 * Math.min(1.2, s.w + 0.3));
    }
    for (let i = g; i < (this.lastGlow || 0); i++) this.fireGlow.set(i, 0, -50, 0, 0.01, 0);
    this.lastGlow = g;
    this.fireGlow.flush();
    // real lights for the biggest, closest ones
    for (const s of spots) s.score = s.w / (1 + Math.hypot(s.x - cam.x, s.z - cam.z) / 150);
    spots.sort((a, b) => b.score - a.score);
    for (let i = 0; i < this.fireLights.length; i++) {
      const u = this.fireLights[i].userData, s = spots[i];
      if (!s || i >= this.nFire) { u.w = 0; continue; }
      u.x = s.x; u.y = s.y; u.z = s.z; u.w = s.w;
    }
  }

  /** survivors out on a run and soldiers at night carry a torch */
  torches(night, cam) {
    const T = this.torch;
    let n = 0;
    if (night > 0.3) {
      const P = this.game.peds;
      for (let i = 0; i < P.count && n < 170; i++) {
        if (P.zom[i] !== 0 || P.state[i] === 4 || P.state[i] === 2) continue;
        const busy = P.task[i] >= 2 || P.panic[i] > 0 || i % 5 === 0;
        if (!busy) continue;
        const x = P.x[i], z = P.z[i];
        if (Math.abs(x - cam.x) > 260 || Math.abs(z - cam.z) > 260) continue;
        const h = P.hd[i], sx = Math.sin(h), sz = Math.cos(h);
        T.set(n++, x + sx * 4.2, 0.07, z + sz * 4.2, 3.4, 1.6 * night, h, 2.0);
      }
      const M = this.game.military;
      if (M && M.soldiers) for (const q of M.soldiers) {
        if (n >= 220) break;
        if (!q.alive || Math.abs(q.x - cam.x) > 260 || Math.abs(q.z - cam.z) > 260) continue;
        const h = q.h || 0, sx = Math.sin(h), sz = Math.cos(h);
        T.set(n++, q.x + sx * 5, 0.07, q.z + sz * 5, 3.6, 1.9 * night, h, 2.2);
      }
    }
    for (let i = n; i < (this.lastTorch || 0); i++) T.set(i, 0, -50, 0, 0.01, 0);
    this.lastTorch = n;
    T.flush();
  }

  /** watchtower searchlights sweep the ground in front of the wire, and lock on to anything that moves */
  searchlights(dt, night) {
    const M = this.game.military, list = M && M.searchlights;
    let n = 0;
    if (list && night > 0.15) {
      const P = this.game.peds;
      for (const s of list) {
        if (n >= 24) break;
        if (s.camp && !M.campPower) continue; // the camp generator is down
        if (s.fixed) {
          // carried by a helicopter: straight down ahead of it
          if (s.off) continue;
          _v.set(s.aimX - s.x, -s.y, s.aimZ - s.z);
          const len = _v.length();
          _q.setFromUnitVectors(_up, _v.clone().negate().normalize());
          this.beams.setMatrixAt(n, new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), _q, new THREE.Vector3(5, len, 5)));
          this.spot.set(n, s.aimX, 0.09, s.aimZ, 12, 3 * night, 0, 1);
          n++;
          continue;
        }
        s.ph += dt * s.speed;
        let tx = s.x + Math.sin(s.dir + Math.sin(s.ph) * s.arc) * s.reach, tz = s.z + Math.cos(s.dir + Math.sin(s.ph) * s.arc) * s.reach;
        s.lock = (s.lock || 0) - dt;
        if (s.lock <= 0) {
          s.lock = 0.5; s.target = -1;
          const j = P.nearestZombie ? P.nearestZombie(s.x + Math.sin(s.dir) * s.reach * 0.8, s.z + Math.cos(s.dir) * s.reach * 0.8, s.reach) : -1;
          if (j >= 0) s.target = j;
        }
        if (s.target >= 0 && P.zom[s.target] !== 3) { tx = P.x[s.target]; tz = P.z[s.target]; }
        s.tx = s.tx === undefined ? tx : s.tx + (tx - s.tx) * Math.min(1, dt * 2.5);
        s.tz = s.tz === undefined ? tz : s.tz + (tz - s.tz) * Math.min(1, dt * 2.5);
        // beam from the lamp to the ground
        _v.set(s.tx - s.x, -s.y, s.tz - s.z);
        const len = _v.length();
        _q.setFromUnitVectors(_up, _v.clone().negate().normalize());
        const m = new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), _q, new THREE.Vector3(4, len, 4));
        this.beams.setMatrixAt(n, m);
        this.spot.set(n, s.tx, 0.09, s.tz, 9, 3.2 * night, Math.atan2(_v.x, _v.z), 1.6);
        n++;
      }
    }
    this.beams.count = n;
    const fl = M && M.floods;
    if (fl && night > 0.15 && M.campPower) for (const f of fl) { if (n >= 24) break; this.spot.set(n++, f.x, 0.08, f.z, f.r, 1.6 * night); }
    this.beams.count = Math.min(this.beams.count, n);
    for (let i = n; i < (this.lastSpot || 0); i++) this.spot.set(i, 0, -50, 0, 0.01, 0);
    this.lastSpot = n;
    this.beams.instanceMatrix.needsUpdate = true;
    this.spot.flush();
  }
}
