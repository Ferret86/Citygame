import * as THREE from 'three';
import { uniforms, FX_LAYER } from '../shared.js';

const BOX = 340, H = 160;

/**
 * Rain streaks and snowflakes in a box that follows the camera target.
 * Everything is animated in the vertex shader; the CPU only sets intensities.
 */
export class Weather {
  constructor(scene) {
    this.center = { value: new THREE.Vector3() };
    this.rainK = { value: 0 }; this.snowK = { value: 0 };
    // rain: short line segments
    const n = 9000, pos = new Float32Array(n * 6), seed = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = Math.random() * BOX, y = Math.random() * H, z = Math.random() * BOX, s = Math.random();
      pos.set([x, y, z, x, y, z], i * 6); seed[i * 2] = s; seed[i * 2 + 1] = s;
    }
    const tip = new Float32Array(n * 2); for (let i = 0; i < n; i++) tip[i * 2 + 1] = 1;
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    rg.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
    const common = { uTime: uniforms.uTime, uCenter: this.center, uNight: uniforms.uNight };
    this.rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({
      uniforms: { ...common, uK: this.rainK },
      vertexShader: `uniform float uTime; uniform vec3 uCenter; uniform float uK; attribute float aSeed; attribute float aTip; varying float vA;
        void main() {
          vec3 p = position;
          p.y = mod(p.y - uTime * (38.0 + aSeed * 14.0), ${H.toFixed(1)});
          p.xz = mod(p.xz - uCenter.xz + ${(BOX / 2).toFixed(1)} + vec2(uTime * 3.0, 0.0) * aTip * 0.0, ${BOX.toFixed(1)}) + uCenter.xz - ${(BOX / 2).toFixed(1)};
          p += vec3(0.25, 1.6, 0.0) * aTip;           // streak
          vA = step(aSeed, uK) * (0.35 + 0.4 * aTip);  // density follows intensity
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `uniform float uNight; varying float vA;
        void main() { if (vA < 0.01) discard; gl_FragColor = vec4(mix(vec3(0.78, 0.84, 0.92), vec3(0.4, 0.46, 0.6), uNight), vA * 0.55); }`,
      transparent: true, depthWrite: false,
    }));
    // snow: drifting points
    const m = 7000, sp = new Float32Array(m * 3), ss = new Float32Array(m);
    for (let i = 0; i < m; i++) { sp.set([Math.random() * BOX, Math.random() * H, Math.random() * BOX], i * 3); ss[i] = Math.random(); }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    sg.setAttribute('aSeed', new THREE.BufferAttribute(ss, 1));
    this.snow = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: { ...common, uK: this.snowK },
      vertexShader: `uniform float uTime; uniform vec3 uCenter; uniform float uK; attribute float aSeed; varying float vA;
        void main() {
          vec3 p = position;
          p.y = mod(p.y - uTime * (2.2 + aSeed * 1.6), ${H.toFixed(1)});
          p.x += sin(uTime * 0.7 + aSeed * 30.0) * 2.0; p.z += cos(uTime * 0.5 + aSeed * 21.0) * 2.0;
          p.xz = mod(p.xz - uCenter.xz + ${(BOX / 2).toFixed(1)}, ${BOX.toFixed(1)}) + uCenter.xz - ${(BOX / 2).toFixed(1)};
          vA = step(aSeed, uK);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_PointSize = (1.5 + aSeed * 1.5) * 300.0 / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform float uNight; varying float vA;
        void main() { if (vA < 0.01) discard; float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard;
          gl_FragColor = vec4(mix(vec3(1.0), vec3(0.7, 0.75, 0.9), uNight), (1.0 - d * 2.0) * 0.9); }`,
      transparent: true, depthWrite: false,
    }));
    for (const o of [this.rain, this.snow]) { o.frustumCulled = false; o.layers.set(FX_LAYER); o.renderOrder = 5; o.visible = false; scene.add(o); }
  }

  /** fraction of rain streaks / snow flakes drawn (quality setting) */
  setDensity(k) {
    this.rain.geometry.setDrawRange(0, Math.floor(this.rain.geometry.attributes.position.count * k / 2) * 2);
    this.snow.geometry.setDrawRange(0, Math.floor(this.snow.geometry.attributes.position.count * k));
  }

  update(target, rain, snow) {
    this.center.value.set(target.x, 0, target.z);
    this.rainK.value = rain; this.snowK.value = snow;
    this.rain.visible = rain > 0.01; this.snow.visible = snow > 0.01;
  }
}
