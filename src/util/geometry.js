import * as THREE from 'three';
import { uniforms, withSnow, addReflection } from '../shared.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();

/** Collects coloured parts and merges them into one BufferGeometry. */
export class PartBuilder {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.paint = []; this.emit = []; }
  add(geo, { color = 0xffffff, paint = 0, emit = 0, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], matrix = null } = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const m = matrix || _m.compose(new THREE.Vector3(...pos), _q.setFromEuler(_e.set(...rot)), new THREE.Vector3(...scale));
    g.applyMatrix4(m);
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    const c = color instanceof THREE.Color ? color : new THREE.Color(color);
    for (let i = 0; i < p.length; i += 3) {
      this.pos.push(p[i], p[i + 1], p[i + 2]);
      this.nor.push(n[i], n[i + 1], n[i + 2]);
      this.col.push(c.r, c.g, c.b);
      this.paint.push(paint);
      this.emit.push(emit);
    }
    g.dispose();
    return this;
  }
  box(w, h, d, x, y, z, opts = {}) {
    return this.add(BOX, { ...opts, pos: [x, y, z], scale: [w, h, d], rot: opts.rot || [0, 0, 0] });
  }
  get count() { return this.pos.length / 3; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aPaint', new THREE.Float32BufferAttribute(this.paint, 1));
    g.setAttribute('aEmit', new THREE.Float32BufferAttribute(this.emit, 1));
    g.computeBoundingSphere();
    return g;
  }
}
export const BOX = new THREE.BoxGeometry(1, 1, 1);

/**
 * Standard material with per-vertex colours, an optional per-instance tint
 * (applied where aPaint = 1) and night-time emissive parts (aEmit codes):
 * 1 headlight, 2 tail light, 3 street lamp bulb, 4 always-on soft glow.
 */
export function tintMaterial({ roughness = 0.8, metalness = 0, flat = false, snow = 1, refl = 0 } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness, flatShading: flat });
  m.onBeforeCompile = (sh) => {
    withSnow(sh, snow.toFixed(2));
    sh.uniforms.uNight = uniforms.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aPaint; attribute float aEmit; attribute vec3 aTint; varying float vEmit;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        vColor.rgb *= mix(vec3(1.0), aTint, aPaint); vEmit = aEmit;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight; varying float vEmit;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vEmit > 0.5) {
          if (vEmit < 1.5) totalEmissiveRadiance += vec3(1.0, 0.92, 0.7) * (0.2 + uNight * 2.5);
          else if (vEmit < 2.5) totalEmissiveRadiance += vec3(1.0, 0.08, 0.05) * (0.6 + uNight * 3.0);
          else if (vEmit < 3.5) totalEmissiveRadiance += vec3(1.0, 0.8, 0.5) * (uNight * 2.2);
          else totalEmissiveRadiance += diffuseColor.rgb * 1.5;
        }`);
    // sky in the paint and, stronger, in the dark glass
    if (refl) addReflection(sh, refl, 0.06, 'mix(1.0, 0.45, smoothstep(0.05, 0.35, dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)))) * step(vEmit, 0.5)');
  };
  m.customProgramCacheKey = () => 'tint' + flat + snow + refl;
  return m;
}

export function instancedTint(mesh, count, def = [1, 1, 1]) {
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) arr.set(def, i * 3);
  const attr = new THREE.InstancedBufferAttribute(arr, 3);
  mesh.geometry.setAttribute('aTint', attr);
  return attr;
}

/** Tracks which chunks of an instanced attribute changed this frame. */
export class DirtyRanges {
  constructor(attr, itemSize, chunk = 256) {
    this.attr = attr; this.itemSize = itemSize; this.chunk = chunk;
    this.flags = new Uint8Array(Math.ceil(attr.count / chunk) + 1);
    this.any = false;
  }
  mark(i) { this.flags[(i / this.chunk) | 0] = 1; this.any = true; }
  flush() {
    if (!this.any) return;
    const a = this.attr; a.clearUpdateRanges();
    const f = this.flags, n = f.length, cs = this.chunk * this.itemSize;
    let i = 0;
    while (i < n) {
      if (!f[i]) { i++; continue; }
      let j = i; while (j < n && f[j]) { f[j] = 0; j++; }
      const start = i * cs, count = Math.min((j - i) * cs, a.array.length - start);
      if (count > 0) a.addUpdateRange(start, count);
      i = j;
    }
    a.needsUpdate = true; this.any = false;
  }
}
