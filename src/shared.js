import * as THREE from 'three';

export const uniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },      // 0 = day, 1 = full night
  uLit: { value: 0 },        // fraction of windows lit
  uSky: { value: new THREE.Color(0.6, 0.7, 0.8) },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uAmb: { value: new THREE.Color(1, 1, 1) },
  uSnow: { value: 0 },       // snow cover 0..1
  uRain: { value: 0 },       // wet surfaces 0..1
};

/** adds snow cover on upward facing surfaces to a MeshStandardMaterial shader */
export function withSnow(sh, mask = '1.0') {
  sh.uniforms.uSnow = uniforms.uSnow;
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uSnow;')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { float upF = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.97), uSnow * (${mask}) * smoothstep(0.45, 0.8, upF)); }`);
}

// Layer used for effects (excluded from the outline/normal pass)
export const FX_LAYER = 1;

export const GLSL_NOISE = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3){ p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i=0;i<4;i++){ s += a*vnoise(p); p *= 2.03; a *= 0.5; } return s; }
float rectAA(vec2 p, vec2 lo, vec2 hi){ vec2 w = max(fwidth(p), vec2(1e-4)) * 0.8;
  vec2 a = smoothstep(lo - w, lo + w, p) * (1.0 - smoothstep(hi - w, hi + w, p)); return a.x * a.y; }
`;
