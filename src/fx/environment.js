import * as THREE from 'three';
import { uniforms } from '../shared.js';

// keyframes by hour
const KEYS = [
  { h: 0, sun: 0x8095cc, si: 0.75, sky: 0x3d5590, gnd: 0x262b3e, hi: 1.05, bg: 0x0d1424, night: 1, exp: 1.0, lit: 0.22 },
  { h: 4.5, sun: 0x8095cc, si: 0.68, sky: 0x3b5088, gnd: 0x262b3e, hi: 1.0, bg: 0x101a2e, night: 1, exp: 1.0, lit: 0.12 },
  { h: 6, sun: 0xff9a5c, si: 1.2, sky: 0x8a9cc8, gnd: 0x5a4a50, hi: 1.1, bg: 0xe0a587, night: 0.45, exp: 1.0, lit: 0.3 },
  { h: 7.5, sun: 0xffd2a0, si: 2.2, sky: 0xb5cbe8, gnd: 0x8a7a6a, hi: 1.6, bg: 0xcfdbe6, night: 0.0, exp: 1.0, lit: 0.0 },
  { h: 12, sun: 0xfff4e2, si: 2.7, sky: 0xc6daf0, gnd: 0x9a8f7a, hi: 1.9, bg: 0xd6e3ec, night: 0.0, exp: 1.0, lit: 0.0 },
  { h: 16.5, sun: 0xffe2b8, si: 2.5, sky: 0xc0d2e8, gnd: 0x9a8a72, hi: 1.8, bg: 0xdfe0dc, night: 0.0, exp: 1.0, lit: 0.0 },
  { h: 18.6, sun: 0xff9550, si: 1.7, sky: 0x9fa9cf, gnd: 0x7a5a50, hi: 1.3, bg: 0xf0b48c, night: 0.25, exp: 1.0, lit: 0.35 },
  { h: 19.8, sun: 0xc8786a, si: 0.85, sky: 0x5a64a0, gnd: 0x30323f, hi: 0.95, bg: 0x6a5880, night: 0.75, exp: 1.0, lit: 0.4 },
  { h: 21, sun: 0x8095cc, si: 0.75, sky: 0x3f5794, gnd: 0x262b3e, hi: 1.05, bg: 0x111a30, night: 1, exp: 1.0, lit: 0.42 },
  { h: 24, sun: 0x8095cc, si: 0.75, sky: 0x3d5590, gnd: 0x262b3e, hi: 1.05, bg: 0x0d1424, night: 1, exp: 1.0, lit: 0.22 },
];
const ca = new THREE.Color(), cb = new THREE.Color();
function lerpC(a, b, t, out) { ca.set(a); cb.set(b); return out.copy(ca).lerp(cb, t); }

const _g = new THREE.Color();

export class Environment {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    this.hour = 15.2;
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const S = this.sun.shadow;
    S.mapSize.set(4096, 4096);
    S.camera.left = -300; S.camera.right = 300; S.camera.top = 300; S.camera.bottom = -300;
    S.camera.near = 10; S.camera.far = 900;
    S.bias = -0.0004; S.normalBias = 0.6; S.radius = 2.5;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xc6daf0, 0x8a7f6a, 1);
    scene.add(this.hemi);
    this.fog = new THREE.Fog(0xd6e3ec, 500, 1500);
    scene.fog = this.fog;
    scene.background = new THREE.Color();
    this.state = { night: 0 };
    this._sunCol = new THREE.Color(); this._sky = new THREE.Color(); this._gnd = new THREE.Color(); this._bg = new THREE.Color();
  }

  sample(h) {
    let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const t = THREE.MathUtils.smoothstep(h, a.h, b.h);
    return { a, b, t };
  }

  update(dt, focus) {
    // the light follows the sun, not the clock: long summer evenings, short winter days.
    // the keyframes describe a 12.5-hour day; stretch or squeeze it about noon
    const D = this.dayLen || 12.5;
    const h = Math.max(0, Math.min(23.99, 12 + (this.hour - 12) * (12.5 / D)));
    const { a, b, t } = this.sample(h);
    const lerp = (k) => a[k] + (b[k] - a[k]) * t;
    lerpC(a.sun, b.sun, t, this._sunCol); lerpC(a.sky, b.sky, t, this._sky); lerpC(a.gnd, b.gnd, t, this._gnd); lerpC(a.bg, b.bg, t, this._bg);
    const night = lerp('night');
    // sun / moon direction
    const dayAng = ((h - 6) / 12) * Math.PI; // 0 at sunrise, PI at sunset
    let dir;
    if (h > 5.6 && h < 19.6) {
      const el = Math.max(0.12, Math.sin(dayAng)) * 1.05;
      const az = dayAng * 0.9 + 0.6;
      dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el) * 0.8 + 0.35);
    } else {
      const ma = (((h + 12) % 24) - 6) / 12 * Math.PI;
      const el = Math.max(0.25, Math.sin(ma)) * 0.9;
      dir = new THREE.Vector3(Math.cos(ma * 0.9 + 0.6) * Math.cos(el), Math.sin(el), 0.5);
    }
    dir.normalize();
    this.sunDir = dir;
    // keep the shadow frustum centred on what the camera looks at (snap to texels)
    const S = this.sun.shadow, texel = 600 / S.mapSize.x;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx + dir.x * 400, dir.y * 400, fz + dir.z * 400);
    this.sun.color.copy(this._sunCol);
    // weather: clouds swallow the sun, the sky turns grey and the haze closes in
    const oc = this.overcast || 0;
    if (oc > 0) {
      const grey = (c, k) => { const l = c.r * 0.3 + c.g * 0.55 + c.b * 0.15; c.lerp(_g.setRGB(l, l * 1.02, l * 1.06), k); };
      grey(this._bg, oc * 0.75); grey(this._sky, oc * 0.6); grey(this._sunCol, oc * 0.5);
    }
    this.sun.intensity = lerp('si') * (1 - 0.62 * oc);
    this.hemi.color.copy(this._sky); this.hemi.groundColor.copy(this._gnd); this.hemi.intensity = lerp('hi') * (1 - 0.15 * oc);
    this.scene.background.copy(this._bg);
    this.fog.color.copy(this._bg);
    this.fog.near = 500 - 300 * oc; this.fog.far = 1500 - 700 * oc;
    uniforms.uNight.value = night;
    uniforms.uLit.value = lerp('lit');
    uniforms.uSky.value.copy(this._sky);
    uniforms.uHorizon.value.copy(this._bg);
    uniforms.uSunCol.value.copy(this._sunCol);
    // ambient light colour for unlit particles
    uniforms.uAmb.value.copy(this._sky).multiplyScalar(0.55).add(this._sunCol.clone().multiplyScalar(0.45 * Math.min(1, lerp('si') / 3)));
    this.state.night = night;
  }

  get label() {
    const h = this.hour;
    if (h < 5) return 'night'; if (h < 8) return 'dawn'; if (h < 12) return 'morning';
    if (h < 17) return 'afternoon'; if (h < 20) return 'evening'; return 'night';
  }
}
