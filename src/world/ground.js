import { SCAR_GLSL } from './scars.js';
import { SKY_GLSL } from './skylight.js';
import * as THREE from 'three';
import { uniforms, GLSL_NOISE, withSnow, REFL_GLSL } from '../shared.js';
import { CITY_HALF, SPACING } from '../config.js';
import { GROUND_TILE } from './groundTex.js';

export const K = { GRASS: 0, ASPHALT: 1, SIDEWALK: 2, PLAZA: 3, MARK: 4, WATER: 5, SOIL: 6, PARKING: 7, CURB: 8, FIELD: 9, HEDGE: 10, PATH: 11, YMARK: 12, COURT: 13, SAND: 14 };

// realistic toning of the authored ground colours: greens go olive and less saturated,
// pale paving and sand come down from near-white to weathered concrete and stone
const _hsl = {}, _t = new THREE.Color(), _tc = new Map();
function tone(col, k) {
  const key = col.getHex() * 16 + k;
  let r = _tc.get(key);
  if (r) return r;
  col.getHSL(_hsl, THREE.SRGBColorSpace);
  let { h, s, l } = _hsl;
  if (k === K.GRASS || k === K.FIELD || k === K.HEDGE) { if (h > 0.15 && h < 0.4) h = h - (h - 0.2) * 0.35; s *= 0.68; l *= 0.9; }
  else if (k === K.SIDEWALK || k === K.PLAZA || k === K.PATH || k === K.CURB || k === K.SAND || k === K.COURT || k === K.PARKING) { s *= 0.6; if (l > 0.46) l = 0.46 + (l - 0.46) * 0.5; }
  else if (k === K.SOIL) s *= 0.75;
  _t.setHSL(h, s, l, THREE.SRGBColorSpace);
  r = { r: _t.r, g: _t.g, b: _t.b }; _tc.set(key, r);
  return r;
}

/** Builds the static ground: roads, sidewalks, lots, markings, countryside. */
export class GroundBuilder {
  constructor() { this.P = []; this.N = []; this.C = []; this.K = []; }
  _tri(a, b, c, n, col, k) {
    this.P.push(...a, ...b, ...c); this.N.push(...n, ...n, ...n);
    const t = tone(col, k);
    for (let i = 0; i < 3; i++) { this.C.push(t.r, t.g, t.b); this.K.push(k); }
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
  /** top-down raster of the ground: kind and height of the uppermost surface per cell (used by off-road driving) */
  raster(half, res = 2) {
    const n = Math.ceil((half * 2) / res), kind = new Uint8Array(n * n), top = new Float32Array(n * n).fill(-9);
    const P = this.P, N = this.N, Kd = this.K;
    for (let t = 0; t < P.length; t += 9) {
      if (N[t + 1] < 0.5) continue; // walls and kerbs
      const ax = P[t], ay = P[t + 1], az = P[t + 2], bx = P[t + 3], bz = P[t + 5], cx = P[t + 6], cz = P[t + 8];
      const k = Kd[t / 3];
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-9) continue;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) + half) / res)), i1 = Math.min(n - 1, Math.floor((Math.max(ax, bx, cx) + half) / res));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) + half) / res)), j1 = Math.min(n - 1, Math.floor((Math.max(az, bz, cz) + half) / res));
      for (let j = j0; j <= j1; j++) {
        const z = (j + 0.5) * res - half;
        for (let i = i0; i <= i1; i++) {
          const x = (i + 0.5) * res - half;
          const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
          if (l1 < -1e-6 || l2 < -1e-6 || l1 + l2 > 1 + 1e-6) continue;
          const c = i + j * n;
          if (ay >= top[c] - 1e-4) { top[c] = ay; kind[c] = k; }
        }
      }
    }
    return { n, res, half, kind, top };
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
    Object.assign(sh.uniforms, { uTime: uniforms.uTime, uSky: uniforms.uSky, uNight: uniforms.uNight, uRain: uniforms.uRain, uScar: uniforms.uScar, uDust: uniforms.uDust, uScarHalf: uniforms.uScarHalf, uSkyVis: uniforms.uSkyVis, uSkyHalf: uniforms.uSkyHalf, uHorizon: uniforms.uHorizon, uGroundTex: uniforms.uGroundTex });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aKind; varying float vKind; varying vec3 vW;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vKind = aKind; vW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform vec3 uSky; uniform float uNight; uniform float uRain; uniform sampler2D uScar; uniform sampler2D uDust; uniform float uScarHalf; varying float vKind; varying vec3 vW;
        uniform sampler2D uGroundTex;
        ${SKY_GLSL}
        ${GLSL_NOISE}
        ${REFL_GLSL}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        { // baked sky light: dim street canyons, contact shadow along the walls
          float sv = skyAt(vW.xz).x;
          reflectedLight.indirectDiffuse *= 0.3 + 0.7 * sv * sv;
          reflectedLight.indirectSpecular *= 0.4 + 0.6 * sv;
          reflectedLight.directDiffuse *= 0.8 + 0.2 * smoothstep(0.35, 0.8, sv);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        int k = int(vKind + 0.5);
        vec2 p = vW.xz;
        float rough = 0.95; vec3 em = vec3(0.0);
        // street detail texture at two scales (one turned), fetched outside the branches
        vec4 gt = texture2D(uGroundTex, p / ${GROUND_TILE.toFixed(1)});
        vec4 gm = texture2D(uGroundTex, p.yx / 47.0 + 0.31);
        float fine = 1.0 - smoothstep(0.05, 0.25, length(fwidth(p))); // small details fade before they would shimmer
        // where on the city's road grid: across (l) and along (a) the road, which block
        float CH = ${CITY_HALF.toFixed(1)}, SP = ${SPACING.toFixed(1)};
        vec2 gid = floor(p / SP + 0.5), go = p - gid * SP;
        bool inCity = max(abs(p.x), abs(p.y)) < CH + 8.0;
        bool onX = abs(go.x) < 6.2, onZ = abs(go.y) < 6.2; // on a road running along z / along x
        bool road = inCity && (onX != onZ);
        float l = onX ? go.x : go.y, al = abs(l), a = onX ? p.y : p.x;
        float wheel = road ? exp(-pow(abs(al - 3.0) - 0.85, 2.0) / 0.05) : 0.0; // two wheel paths per lane
        if (k == 0) { // grass
          float n = fbm(p * 0.05) * 0.6 + vnoise(p * 0.7) * 0.25 + vnoise(p * 3.0) * 0.15;
          diffuseColor.rgb *= 0.78 + 0.42 * n;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.04, 0.8), smoothstep(0.55, 0.75, fbm(p * 0.013 + 4.0)));
          // blades and tufts up close, darker lush clumps, dry straw patches, small bare spots
          diffuseColor.rgb *= 0.86 + 0.28 * mix(0.5, gt.a * 0.6 + gt.r * 0.4, fine);
          diffuseColor.rgb *= (1.0 - 0.22 * smoothstep(0.5, 0.85, vnoise(p * 0.42 + 3.0))) * (0.9 + 0.2 * vnoise(p * 1.3 + 11.0));
          float dry = smoothstep(0.56, 0.8, fbm(p * 0.04 + 9.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 1.15, 0.58), dry * 0.65);
          float bare = smoothstep(0.7, 0.86, fbm(p * 0.11 + 17.0) * 0.8 + gm.b * 0.3);
          // trodden paths: a worn line across some blocks, from corner to corner, broken up
          vec2 q = fract(p / SP) - 0.5; float bh = hash12(floor(p / SP) + 0.37);
          if (inCity && bh < 0.45) {
            float dl = abs((bh < 0.22 ? q.x - q.y : q.x + q.y) * SP * 0.7071 + (vnoise(p * 0.08) - 0.5) * 6.0);
            bare = max(bare, (1.0 - smoothstep(0.25, 0.8, dl)) * smoothstep(0.3, 0.55, vnoise(p * 0.25 + 5.0)) * 0.85);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.33, 0.29, 0.22) * (0.85 + 0.3 * gt.r), bare * 0.75);
        } else if (k == 1 || k == 7) { // asphalt
          vec3 c = diffuseColor.rgb;
          c *= 0.86 + 0.28 * mix(0.5, gt.r, 0.4 + 0.6 * fine) + 0.16 * (gm.r - 0.5);
          c *= 1.0 - 0.08 * smoothstep(0.6, 0.8, gm.b);
          rough = 0.85;
          if (road) {
            // wheel paths: darker, polished; an oil line down the middle of each lane
            c *= 1.0 - 0.1 * wheel; rough -= 0.2 * wheel;
            c *= 1.0 - 0.28 * exp(-pow(al - 3.0, 2.0) / 0.1) * smoothstep(0.45, 0.75, gt.b);
            // the gutter along the kerb: grit, damp, leaves
            float gut = smoothstep(5.0, 5.9, al);
            c = mix(c, c * vec3(0.78, 0.74, 0.68), gut * (0.55 + 0.45 * gt.b));
            // patched trenches: rectangles of newer or older asphalt with a dark tar seam
            vec2 pc = vec2(floor(a / 9.0), floor(l / 3.0) + gid.x * 7.0 + gid.y * 13.0);
            float ph = hash12(pc + 0.5);
            if (ph > 0.9) {
              vec2 f = vec2(fract(a / 9.0), fract(l / 3.0));
              float x1 = 0.15 + 0.75 * hash12(pc + 9.1);
              float pr = rectAA(f, vec2(0.1, 0.12), vec2(x1, 0.88));
              float seam = rectAA(f, vec2(0.085, 0.1), vec2(x1 + 0.015, 0.9)) - pr;
              c = mix(c, c * (ph > 0.95 ? 0.84 : 1.1), pr);
              c *= 1.0 - 0.45 * seam * fine;
            }
            // gullies by the kerb every 24 m
            float ga = a - 24.0 * floor(a / 24.0 + 0.5) - 3.0;
            float grate = rectAA(vec2(ga, al), vec2(-0.32, 5.38), vec2(0.32, 5.82));
            c = mix(c, vec3(0.025) * (0.6 + 0.8 * step(0.5, fract(ga * 7.0))), grate);
            // manhole covers on some stretches of lane
            float seg = floor(a / 32.0), mh = hash12(vec2(seg + gid.x * 3.1, sign(l) + gid.y * 5.7));
            vec2 mq = vec2(a - seg * 32.0 - 6.0 - 20.0 * fract(mh * 7.0), al - 3.0);
            float r = length(mq);
            float cover = (1.0 - smoothstep(0.32, 0.36, r)) * step(0.5, mh);
            vec3 iron = vec3(0.045, 0.043, 0.04) * (0.8 + 0.4 * step(0.5, fract((mq.x + mq.y) * 5.0)) * fine);
            c = mix(c, mix(iron, vec3(0.03), smoothstep(0.26, 0.3, r)), cover);
            rough = mix(rough, 0.45, cover + grate * 0.5);
          }
          if (k == 7) c *= 1.0 - 0.3 * smoothstep(0.55, 0.85, gt.b) * fine; // oil under parked cars
          // cracks, where the surface is old
          c *= 1.0 - 0.5 * gt.g * fine;
          diffuseColor.rgb = c;
        } else if (k == 2) { // sidewalk slabs
          vec2 g = fract(p / 1.5);
          float jl = 1.0 - rectAA(g, vec2(0.03), vec2(0.97));
          float sh = hash12(floor(p / 1.5));
          diffuseColor.rgb *= (0.92 + 0.1 * sh) * (1.0 - jl * 0.22) * (sh > 0.94 ? 0.85 : 1.0); // a replaced slab here and there
          diffuseColor.rgb *= (0.9 + 0.2 * mix(0.5, gt.r, fine)) * (1.0 - 0.14 * smoothstep(0.55, 0.85, gm.b));
          diffuseColor.rgb *= 1.0 - 0.35 * gt.a * fine; // gum and stains
          diffuseColor.rgb *= 1.0 - 0.3 * gt.g * fine * step(0.85, hash12(floor(p / 1.5) + 3.3)); // a cracked slab
        } else if (k == 3) { // plaza paving
          vec2 g = fract(p / 0.9);
          float l = 1.0 - rectAA(g, vec2(0.04), vec2(0.96));
          float r = length(fract(p / 18.0) - 0.5);
          diffuseColor.rgb *= (0.93 + 0.09 * hash12(floor(p / 0.9))) * (1.0 - l * 0.14);
        } else if (k == 5) { // water
          float w = vnoise(p * 1.3 + uTime * 0.6) * 0.5 + vnoise(p * 2.7 - uTime * 0.8) * 0.5;
          // ripples tilt the mirror: sky, far rooftops and the city's own lights in the water
          vec2 wg = vec2(vnoise(p * 0.9 + vec2(uTime * 0.5, 0.0)) - vnoise(p * 0.9 + vec2(0.37 - uTime * 0.4, 0.0)),
                         vnoise(p * 0.9 + vec2(0.0, uTime * 0.45)) - vnoise(p * 0.9 + vec2(0.0, 0.37 - uTime * 0.35)));
          vec3 wn = normalize(vec3(wg.x * 0.22, 1.0, wg.y * 0.22));
          vec3 wv = normalize(cameraPosition - vW);
          float wf = 0.2 + 0.8 * pow(1.0 - clamp(dot(wv, wn), 0.0, 1.0), 4.0);
          diffuseColor.rgb *= 0.55 + 0.15 * w;
          em += skyRefl(reflect(-wv, wn)) * wf * 0.9;
          rough = 0.15;
        } else if (k == 6) { // soil beds
          diffuseColor.rgb *= 0.8 + 0.3 * vnoise(p * 4.0);
          float row = smoothstep(0.3, 0.5, abs(fract(p.x * 1.2) - 0.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.35, 0.55, 0.25), row * 0.6);
        } else if (k == 9) { // crop field rows
          float row = 0.85 + 0.15 * sin(p.x * 3.0 + vnoise(p * 0.1) * 2.0);
          diffuseColor.rgb *= row * (0.9 + 0.2 * fbm(p * 0.04));
        } else if (k == 10) {
          diffuseColor.rgb *= (0.8 + 0.4 * vnoise(p * 3.0)) * (0.88 + 0.24 * mix(0.5, gt.a, fine));
        } else if (k == 11 || k == 14) {
          diffuseColor.rgb *= 0.9 + 0.15 * vnoise(p * 6.0);
        } else if (k == 4 || k == 12) {
          // paint worn by traffic: patchy, rubbed away in the wheel paths, asphalt grain showing through
          float wear = smoothstep(0.42, 0.8, 0.55 * gm.r + 0.45 * gt.r + 0.35 * wheel - 0.1);
          diffuseColor.rgb *= 0.9 + 0.12 * gt.r;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.088, 0.095), clamp(wear * 0.75 + gt.g * 0.6, 0.0, 0.85));
          rough = 0.7;
        } else if (k == 13) {
          diffuseColor.rgb *= 0.95 + 0.05 * vnoise(p * 6.0);
        }
        if (k != 5) ${SCAR_GLSL}
        // rain: everything darker and glossier, puddles on the road
        if (k != 5 && uRain > 0.01) {
          float wet = uRain * (0.6 + 0.4 * smoothstep(0.45, 0.7, fbm(p * 0.15)));
          diffuseColor.rgb *= 1.0 - 0.22 * wet;
          bool hard = k == 1 || k == 7 || k == 2 || k == 3 || k == 4 || k == 12 || k == 13;
          rough = mix(rough, (k == 1 || k == 7) ? 0.12 : 0.45, wet);
          if (hard) {
            // standing water: in the wheel ruts, along the gutter, in dips; grows the longer it rains
            float gutter = road ? smoothstep(4.9, 5.8, al) : 0.0;
            float dip = fbm(p * 0.09 + 3.0) + 0.12 * fbm(p * 0.6) + 0.16 * wheel + 0.22 * gutter + 0.1 * gm.b;
            float pud = smoothstep(0.66 - 0.12 * uRain, 0.7 - 0.12 * uRain, dip) * smoothstep(0.2, 0.6, uRain);
            // raindrop rings on the puddles
            vec2 rc = floor(p * 1.6), rf = fract(p * 1.6) - 0.5;
            float rh = hash12(rc), rt = fract(uTime * 1.3 + rh * 7.0);
            float rr = length(rf - (vec2(hash12(rc + 3.1), hash12(rc + 7.7)) - 0.5) * 0.5);
            float ring = (1.0 - smoothstep(0.0, 0.05, abs(rr - rt * 0.45))) * (1.0 - rt) * step(rh, uRain) * fine;
            vec3 wn = normalize(vec3((rf.x) * ring * 0.6, 1.0, (rf.y) * ring * 0.6));
            vec3 wv = normalize(cameraPosition - vW);
            float F = 0.03 + 0.97 * pow(1.0 - clamp(dot(wv, wn), 0.0, 1.0), 5.0);
            float film = wet * 0.35 + pud * 0.65;  // a thin film everywhere, a mirror in the puddles
            diffuseColor.rgb *= 1.0 - 0.45 * pud;
            em += skyRefl(reflect(-wv, wn)) * F * film * (1.0 - 0.6 * uSnow);
            rough = mix(rough, 0.04, pud);
          }
        }
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = rough;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += em;`);
  };
  m.customProgramCacheKey = () => 'groundmat';
  return m;
}
