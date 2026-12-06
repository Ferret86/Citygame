import * as THREE from 'three';
import { GRAVITY } from '../config.js';

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _w = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

/**
 * Lightweight rigid body: box against a height field (rubble + intact buildings).
 * Each body drives one instance of an InstancedMesh.
 */
export class Body {
  constructor(o) {
    this.mesh = o.mesh; this.idx = o.idx; this.dirty = o.dirty; // DirtyRanges for the instance matrix
    this.pos = o.pos.clone(); this.quat = o.quat ? o.quat.clone() : new THREE.Quaternion();
    this.scale = o.scale.clone();
    this.half = o.half ? o.half.clone() : o.scale.clone().multiplyScalar(0.5);
    this.offset = o.offset ? o.offset.clone() : null; // pivot -> centre (local, scaled)
    this.vel = o.vel ? o.vel.clone() : new THREE.Vector3();
    this.ang = o.ang ? o.ang.clone() : new THREE.Vector3();
    this.sleeping = false; this.removed = false; this.contact = false;
    this.rest = 0; this.age = 0; this.impacted = false;
    this.kind = o.kind || 'debris'; this.ref = o.ref || null;
    this.onImpact = o.onImpact || null; this.onSleep = o.onSleep || null;
    this.maxAge = o.maxAge || 14;
  }
  writeMatrix() {
    if (this.offset) {
      _v.copy(this.offset).applyQuaternion(this.quat);
      _a.copy(this.pos).sub(_v);
      _m.compose(_a, this.quat, this.scale);
    } else _m.compose(this.pos, this.quat, this.scale);
    this.mesh.setMatrixAt(this.idx, _m);
    this.dirty.mark(this.idx);
  }
  hide() {
    _m.makeScale(0, 0, 0); this.mesh.setMatrixAt(this.idx, _m); this.dirty.mark(this.idx); this.removed = true;
  }
}

export class Physics {
  constructor(supportFn) {
    this.bodies = [];
    this.support = supportFn; // (x, y, z) -> {y, building, piece}
    this.maxActive = 3500;
  }
  add(b) { this.bodies.push(b); b.writeMatrix(); return b; }
  get active() { return this.bodies.length; }

  step(dt) {
    const list = this.bodies;
    // keep the number of simulated bodies bounded
    if (list.length > this.maxActive) {
      const extra = list.length - this.maxActive;
      for (let i = 0; i < extra; i++) this.sleep(list[i]);
    }
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.sleeping || b.removed) continue;
      this.integrate(b, dt);
    }
    // compact
    let w = 0;
    for (let i = 0; i < list.length; i++) { const b = list[i]; if (!b.sleeping && !b.removed) list[w++] = b; }
    list.length = w;
  }

  integrate(b, dt) {
    b.age += dt;
    b.vel.y -= GRAVITY * dt;
    b.pos.addScaledVector(b.vel, dt);
    // integrate rotation
    const wl = b.ang.length();
    if (wl > 1e-4) {
      _w.setFromAxisAngle(_v.copy(b.ang).divideScalar(wl), wl * dt);
      b.quat.premultiply(_w).normalize();
    }
    // half extent along world up
    _m.makeRotationFromQuaternion(b.quat);
    const e = _m.elements;
    const h = Math.abs(e[1]) * b.half.x + Math.abs(e[5]) * b.half.y + Math.abs(e[9]) * b.half.z;
    const sup = this.support(b.pos.x, b.pos.y - h + 0.6, b.pos.z);
    b.contact = false;
    if (b.pos.y - h < sup.y) {
      b.pos.y = sup.y + h;
      const impact = -b.vel.y;
      if (impact > 4 && b.onImpact && !b.impacted) { b.impacted = true; b.onImpact(b, impact, sup); if (b.removed) return; }
      b.vel.y = impact > 3 ? impact * 0.22 : 0;
      const fr = Math.max(0, 1 - 7 * dt);
      b.vel.x *= fr; b.vel.z *= fr;
      b.ang.multiplyScalar(Math.max(0, 1 - 6 * dt));
      // topple towards the nearest flat face
      let best = 0, bv = 0;
      for (let k = 0; k < 3; k++) { const v = Math.abs(e[k * 4 + 1]); if (v > bv) { bv = v; best = k; } }
      _a.set(e[best * 4], e[best * 4 + 1], e[best * 4 + 2]);
      if (_a.y < 0) _a.negate();
      _c.crossVectors(_a, UP);
      b.ang.addScaledVector(_c, 14 * dt);
      b.contact = true;
    }
    const sp = b.vel.lengthSq() + b.ang.lengthSq() * 0.5;
    if (b.contact && sp < 1.2) b.rest += dt; else b.rest = 0;
    if (b.rest > 0.35 || b.age > b.maxAge || b.pos.y < -30) { this.sleep(b); return; }
    b.writeMatrix();
  }

  sleep(b) {
    if (b.sleeping || b.removed) return;
    b.sleeping = true;
    b.writeMatrix();
    if (b.onSleep) b.onSleep(b);
  }
  clear() { this.bodies.length = 0; }
}
