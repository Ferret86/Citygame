import * as THREE from 'three';

export const uniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },      // 0 = day, 1 = full night
  uLit: { value: 0 },        // fraction of windows lit
  uSky: { value: new THREE.Color(0.6, 0.7, 0.8) },
  uHorizon: { value: new THREE.Color(0.84, 0.89, 0.93) }, // sky colour at the horizon (the fog colour)
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uAmb: { value: new THREE.Color(1, 1, 1) },
  uSnow: { value: 0 },       // snow cover 0..1
  uRain: { value: 0 },       // wet surfaces 0..1
  uMist: { value: 0 },       // haze in the air (rain, low cloud, snow) 0..1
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

/**
 * Sky seen in a mirror direction R (world space): horizon to zenith, with a ragged
 * band of far rooftops cutting off the low sky and darker ground below it. Needs
 * uSky and uNight declared by the material; declares uHorizon itself.
 */
export const REFL_GLSL = /* glsl */ `
uniform vec3 uHorizon;
float reflHash(float x) { return fract(sin(x * 127.1 + 311.7) * 43758.5453); }
vec3 skyRefl(vec3 R) {
  float y = R.y;
  vec3 up = mix(uHorizon, uSky * 0.9, smoothstep(0.0, 0.6, y));
  float a = floor(atan(R.z, R.x) * 9.0);
  float roof = 0.025 + 0.1 * reflHash(a) * step(0.35, reflHash(a + 17.0));
  vec3 city = uHorizon * 0.4 + uNight * vec3(0.05, 0.04, 0.02) * reflHash(a + 5.0);
  vec3 c = y > roof ? up : city;
  if (y < 0.0) c = mix(city, uHorizon * 0.22, smoothstep(0.0, -0.4, y));
  return c;
}
`;

/**
 * Sky reflections on a MeshStandardMaterial (call at the end of onBeforeCompile).
 * k: strength, fmin: reflectance looking straight on (Fresnel rises towards grazing).
 * `weight` is a GLSL expression scaling it per pixel (e.g. stronger on dark glass).
 */
export function addReflection(sh, k = 1, fmin = 0.05, weight = '1.0') {
  for (const u of ['uSky', 'uNight', 'uHorizon']) sh.uniforms[u] = uniforms[u];
  const decl = (sh.fragmentShader.includes('uniform vec3 uSky;') ? '' : 'uniform vec3 uSky;\n') + (sh.fragmentShader.includes('uniform float uNight;') ? '' : 'uniform float uNight;\n');
  sh.fragmentShader = sh.fragmentShader
    .replace('void main() {', `${decl}${REFL_GLSL}\nvoid main() {`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec3 Vv = normalize(vViewPosition);
        vec3 Rw = inverseTransformDirection(reflect(-Vv, normal), viewMatrix);
        float F = ${fmin.toFixed(3)} + ${(1 - fmin).toFixed(3)} * pow(1.0 - clamp(dot(Vv, normal), 0.0, 1.0), 4.0);
        float kk = ${k.toFixed(3)} * (${weight}) * F;
        diffuseColor.rgb *= 1.0 - kk * 0.6;
        totalEmissiveRadiance += skyRefl(Rw) * kk; }`);
}
