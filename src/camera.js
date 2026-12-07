import * as THREE from 'three';
import { WORLD_HALF } from './config.js';

/** Isometric-style orbit rig: pan, rotate and a narrow zoom range. */
export class CameraRig {
  constructor(camera, dom) {
    this.camera = camera; this.dom = dom;
    this.target = new THREE.Vector3(0, 0, 0);
    this.goal = { x: 0, z: 0, yaw: Math.PI * 0.25, dist: 330 };
    this.yaw = this.goal.yaw; this.dist = this.goal.dist;
    this.pitch = 0.9;
    this.minDist = 170; this.maxDist = 640;
    this.keys = new Set();
    this.shake = 0;
    this._s = new THREE.Vector3();
    addEventListener('keydown', (e) => { if (e.target.tagName !== 'INPUT') this.keys.add(e.code); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }
  pan(dx, dz) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    this.goal.x += dx * c + dz * s;
    this.goal.z += -dx * s + dz * c;
    const lim = WORLD_HALF - 150;
    this.goal.x = THREE.MathUtils.clamp(this.goal.x, -lim, lim);
    this.goal.z = THREE.MathUtils.clamp(this.goal.z, -lim, lim);
  }
  /** pan so the ground point under the cursor follows it */
  dragPan(dxPx, dyPx) {
    const h = this.dom.clientHeight;
    const worldPerPx = (2 * this.dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / h;
    this.pan(-dxPx * worldPerPx, -dyPx * worldPerPx / Math.sin(this.pitch));
  }
  zoom(f) { this.goal.dist = THREE.MathUtils.clamp(this.goal.dist * f, this.minDist, this.maxDist); }
  rotate(a) { this.goal.yaw += a; }
  addShake(s) { this.shake = Math.min(3.5, this.shake + s); }

  update(dt) {
    const k = this.keys, sp = this.dist * 0.9 * dt;
    if (k.has('KeyW') || k.has('ArrowUp')) this.pan(0, -sp);
    if (k.has('KeyS') || k.has('ArrowDown')) this.pan(0, sp);
    if (k.has('KeyA') || k.has('ArrowLeft')) this.pan(-sp, 0);
    if (k.has('KeyD') || k.has('ArrowRight')) this.pan(sp, 0);
    if (k.has('KeyQ')) this.rotate(-1.4 * dt);
    if (k.has('KeyE')) this.rotate(1.4 * dt);
    const a = 1 - Math.exp(-dt * 9);
    this.target.x += (this.goal.x - this.target.x) * a;
    this.target.z += (this.goal.z - this.target.z) * a;
    this.yaw += (this.goal.yaw - this.yaw) * a;
    this.dist += (this.goal.dist - this.dist) * a;
    const cp = Math.cos(this.pitch), sp2 = Math.sin(this.pitch);
    const cam = this.camera;
    cam.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.dist,
      this.target.y + sp2 * this.dist,
      this.target.z + Math.cos(this.yaw) * cp * this.dist,
    );
    this.shake = Math.max(0, this.shake - dt * 2.2);
    if (this.shake > 0) {
      const s = this.shake * this.shake * 0.6;
      this._s.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
      cam.position.add(this._s);
    }
    cam.lookAt(this.target.x + this._s.x * (this.shake > 0 ? 1 : 0), 0, this.target.z);
  }
}
