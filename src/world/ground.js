import * as THREE from 'three';
import { uniforms, GLSL_NOISE, withSnow } from '../shared.js';

export const K = { GRASS: 0, ASPHALT: 1, SIDEWALK: 2, PLAZA: 3, MARK: 4, WATER: 5, SOIL: 6, PARKING: 7, CURB: 8, FIELD: 9, HEDGE: 10, PATH: 11, YMARK: 12, COURT: 13, SAND: 14 };

/** Builds the static ground: roads, sidewalks, lots, markings, countryside. */
export class GroundBuilder {
  constructor() { this.P = []; this.N = []; this.C = []; this.K = []; }
  _tri(a, b, c, n, col, k) {
    this.P.push(...a, ...b, ...c); this.N.push(...n, ...n, ...n);
    for (let i = 0; i < 3; i++) { this.C.push(col.r, col.g, col.b); this.K.push(k); }
  }
  quad(x0, z0, x1, z1, y, kind, color) {
    const c = new THREE.Color(color);
    this._tri([x0, y, z0], [x0, y, z1], [x1, y, z1], [0, 1, 0], c, kind);
    this._tri([x0, y, z0], [x1, y, z1], [x1, y, z0], [0, 1, 0], c, kind);
  }
  /** rotated quad centred at cx,cz */
  rquad(cx, cz, w, d, ang, y, kind, color) {
    const c = new THREE.Color(color), cs = Math.cos(ang), sn = Math.sin(ang);
    const pt = (u, v) => [cx + u * cs + v * sn, y, cz - u * sn + v * cs];
    const a = pt(-w / 2, -d / 2), b = pt(-w / 2, d / 2), e = pt(w / 2, d / 2), f = pt(w / 2, -d / 2);
    this._tri(a, b, e, [0, 1, 0], c, kind); this._tri(a, e, f, [0, 1, 0], c, kind);
  }
  box(x0, z0, x1, z1, y0, y1, kind, color, sideKind = K.CURB, sideColor = 0xb8b4aa) {
    this.quad(x0, z0, x1, z1, y1, kind, color);
    const c = new THREE.Color(sideColor);
    // sides
    this._tri([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [0, 0, 1], c, sideKind); this._tri([x0, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], c, sideKind);
    this._tri([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [0, 0, -1], c, sideKind); this._tri([x1, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], c, sideKind);
    this._tri([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [1, 0, 0], c, sideKind); this._tri([x1, y0, z1], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], c, sideKind);
    this._tri([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [-1, 0, 0], c, sideKind); this._tri([x0, y0, z0], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], c, sideKind);
  }
  disc(cx, cz, r, y, kind, color, seg = 28) {
    const c = new THREE.Color(color);
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      this._tri([cx, y, cz], [cx + Math.cos(a1) * r, y, cz + Math.sin(a1) * r], [cx + Math.cos(a0) * r, y, cz + Math.sin(a0) * r], [0, 1, 0], c, kind);
    }
  }
  ring(cx, cz, r0, r1, y0, y1, kind, color, seg = 32) {
    const c = new THREE.Color(color);
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const p = (r, a, y) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
      this._tri(p(r0, a0, y1), p(r1, a1, y1), p(r1, a0, y1), [0, 1, 0], c, kind);
      this._tri(p(r0, a0, y1), p(r0, a1, y1), p(r1, a1, y1), [0, 1, 0], c, kind);
      const n = [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)];
      this._tri(p(r1, a0, y0), p(r1, a0, y1), p(r1, a1, y1), n, c, kind);
      this._tri(p(r1, a0, y0), p(r1, a1, y1), p(r1, a1, y0), n, c, kind);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.K, 1));
    const mesh = new THREE.Mesh(g, makeGroundMaterial());
    mesh.receiveShadow = true;
    return mesh;
  }
}

function makeGroundMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  m.onBeforeCompile = (sh) => {
    withSnow(sh, '(k == 1 || k == 7) ? 0.2 + 0.55 * fbm(p * 0.12) : k == 5 ? 0.55 : 1.0');
    Object.assign(sh.uniforms, { uTime: uniforms.uTime, uSky: uniforms.uSky, uNight: uniforms.uNight, uRain: uniforms.uRain });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aKind; varying float vKind; varying vec3 vW;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vKind = aKind; vW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform vec3 uSky; uniform float uNight; uniform float uRain; varying float vKind; varying vec3 vW;
        ${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        int k = int(vKind + 0.5);
        vec2 p = vW.xz;
        float rough = 0.95; vec3 em = vec3(0.0);
        if (k == 0) { // grass
          float n = fbm(p * 0.05) * 0.6 + vnoise(p * 0.7) * 0.25 + vnoise(p * 3.0) * 0.15;
          diffuseColor.rgb *= 0.78 + 0.42 * n;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.04, 0.8), smoothstep(0.55, 0.75, fbm(p * 0.013 + 4.0)));
        } else if (k == 1 || k == 7) { // asphalt
          float n = vnoise(p * 2.5) * 0.5 + vnoise(p * 11.0) * 0.5;
          diffuseColor.rgb *= 0.9 + 0.14 * n;
          diffuseColor.rgb *= 1.0 - 0.07 * smoothstep(0.6, 0.8, fbm(p * 0.08));
          rough = 0.85;
        } else if (k == 2) { // sidewalk slabs
          vec2 g = fract(p / 1.5);
          float l = 1.0 - rectAA(g, vec2(0.03), vec2(0.97));
          diffuseColor.rgb *= (0.94 + 0.08 * hash12(floor(p / 1.5))) * (1.0 - l * 0.18);
        } else if (k == 3) { // plaza paving
          vec2 g = fract(p / 0.9);
          float l = 1.0 - rectAA(g, vec2(0.04), vec2(0.96));
          float r = length(fract(p / 18.0) - 0.5);
          diffuseColor.rgb *= (0.93 + 0.09 * hash12(floor(p / 0.9))) * (1.0 - l * 0.14);
        } else if (k == 5) { // water
          float w = vnoise(p * 1.3 + uTime * 0.6) * 0.5 + vnoise(p * 2.7 - uTime * 0.8) * 0.5;
          diffuseColor.rgb = mix(diffuseColor.rgb, uSky * 0.9 + 0.05, 0.25 + 0.2 * w);
          rough = 0.15;
        } else if (k == 6) { // soil beds
          diffuseColor.rgb *= 0.8 + 0.3 * vnoise(p * 4.0);
          float row = smoothstep(0.3, 0.5, abs(fract(p.x * 1.2) - 0.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.35, 0.55, 0.25), row * 0.6);
        } else if (k == 9) { // crop field rows
          float row = 0.85 + 0.15 * sin(p.x * 3.0 + vnoise(p * 0.1) * 2.0);
          diffuseColor.rgb *= row * (0.9 + 0.2 * fbm(p * 0.04));
        } else if (k == 10) {
          diffuseColor.rgb *= 0.8 + 0.4 * vnoise(p * 3.0);
        } else if (k == 11 || k == 14) {
          diffuseColor.rgb *= 0.9 + 0.15 * vnoise(p * 6.0);
        } else if (k == 4 || k == 12) {
          diffuseColor.rgb *= 0.9 + 0.1 * vnoise(p * 8.0);
          rough = 0.7;
        } else if (k == 13) {
          diffuseColor.rgb *= 0.95 + 0.05 * vnoise(p * 6.0);
        }
        // rain: everything darker and glossier, puddles on the road
        if (k != 5) {
          float wet = uRain * (0.6 + 0.4 * smoothstep(0.45, 0.7, fbm(p * 0.15)));
          diffuseColor.rgb *= 1.0 - 0.22 * wet;
          rough = mix(rough, (k == 1 || k == 7) ? 0.12 : 0.45, wet);
        }
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = rough;`);
  };
  m.customProgramCacheKey = () => 'groundmat';
  return m;
}
