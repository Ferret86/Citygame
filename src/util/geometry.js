import * as THREE from 'three';
import { uniforms, withSnow, addReflection } from '../shared.js';

/** aEmit code for leafy surfaces (tree crowns, bushes, hedges) in a tintMaterial made with leaf: true */
export const LEAF = 5;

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
export function tintMaterial({ roughness = 0.8, metalness = 0, flat = false, snow = 1, refl = 0, leaf = false } = {}) {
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
          else if (vEmit < 4.5) totalEmissiveRadiance += diffuseColor.rgb * 1.5;
        }`);
    if (leaf) leafShader(sh);
    // sky in the paint and, stronger, in the dark glass
    if (refl) addReflection(sh, refl, 0.06, 'mix(1.0, 0.45, smoothstep(0.05, 0.35, dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)))) * step(vEmit, 0.5)');
  };
  m.customProgramCacheKey = () => 'tint' + flat + snow + refl + leaf;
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

/**
 * Foliage on the parts marked aEmit = LEAF: the crown sways in the wind (instanced
 * trees only), leaf clumps from the ground detail texture give it colour and a bent normal, the
 * crown is darker inside and below, and thin edges let the sun shine through.
 */
function leafShader(sh) {
  sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uRain = uniforms.uRain; sh.uniforms.uGroundTex = uniforms.uGroundTex || { value: null };
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
      uniform float uTime; uniform float uRain; varying vec3 vLW;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      if (aEmit > 4.5 && aEmit < 5.5) {
        float ph = dot(instanceMatrix[3].xz, vec2(0.13, 0.071));
        float sway = max(0.0, position.y - 1.0) * (0.016 + 0.04 * uRain);
        transformed.x += sin(uTime * 1.13 + ph) * sway + sin(uTime * 3.7 + ph * 3.0 + dot(position, vec3(2.1, 1.3, 1.7))) * 0.018;
        transformed.z += sin(uTime * 0.87 + ph * 1.7) * sway * 0.7 + cos(uTime * 4.1 + dot(position, vec3(1.4, 2.3, 0.9))) * 0.015;
      }
      #endif`)
    .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      #if defined( USE_SHADOWMAP ) || defined( USE_ENVMAP ) || defined( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
      vLW = worldPosition.xyz;
      #elif defined( USE_INSTANCING )
      vLW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
      vLW = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec3 vLW;
      uniform sampler2D uGroundTex;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      float isLeaf = step(4.5, vEmit) * step(vEmit, 5.5), leafH = 0.0;
      if (isLeaf > 0.5) {
        float fade = 1.0 - smoothstep(60.0, 220.0, length(vViewPosition));
        // leaf clumps from the ground detail texture, projected slanted so it wraps round the crown
        vec2 lp = vec2(vLW.x + vLW.y * 0.62, vLW.z - vLW.y * 0.48);
        float c1 = texture2D(uGroundTex, lp * 0.105).b, c2 = texture2D(uGroundTex, lp.yx * 0.29 + 0.4).a;
        c1 = smoothstep(0.2, 0.8, c1);
        leafH = (c1 * 0.7 + c2 * 0.3) * fade;
        float h = mix(0.55, c1 * 0.7 + c2 * 0.3, fade);
        diffuseColor.rgb *= 0.62 + 0.62 * h;                                       // gaps between clumps darker
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.1, 0.72), smoothstep(0.62, 0.9, h) * 0.6); // sunlit leaf tips
      }`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (isLeaf > 0.5) { // clumpy leaves as a screen-space bump
        vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
        float hx = dFdx(leafH) * 0.32, hy = dFdy(leafH) * 0.32;
        vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1);
        normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2));
      }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, 0.72, isLeaf);`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      if (isLeaf > 0.5) { // light through the leaves at the edge of the crown
        float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.9, 1.0, 0.45) * rim * 0.35 * (1.0 - uNight);
      }`);
}
