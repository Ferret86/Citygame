import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FX_LAYER } from '../shared.js';

/** Ink outlines + screen-space ambient occlusion from a normal/depth pre-pass. */
const InkAOShader = {
  uniforms: {
    tDiffuse: { value: null }, tNormal: { value: null }, tDepth: { value: null },
    resolution: { value: new THREE.Vector2() }, cameraNear: { value: 1 }, cameraFar: { value: 1000 },
    uLine: { value: 1 }, uAO: { value: 1 }, uNight: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    #include <packing>
    uniform sampler2D tDiffuse, tNormal, tDepth; uniform vec2 resolution; uniform float cameraNear, cameraFar, uLine, uAO, uNight;
    varying vec2 vUv;
    float lin(vec2 uv){ float z = texture2D(tDepth, uv).x; return -perspectiveDepthToViewZ(z, cameraNear, cameraFar); }
    vec3 nrm(vec2 uv){ return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }
    void main(){
      vec4 col = texture2D(tDiffuse, vUv);
      vec2 px = 1.0 / resolution;
      float d = lin(vUv);
      if (texture2D(tDepth, vUv).x >= 1.0) { gl_FragColor = col; return; }
      vec3 n = nrm(vUv);
      // outlines
      float e = 0.0;
      if (uLine > 0.0) {
      vec2 lw = px * 1.3; vec2 offs[4]; offs[0] = vec2(lw.x, 0.0); offs[1] = vec2(-lw.x, 0.0); offs[2] = vec2(0.0, lw.y); offs[3] = vec2(0.0, -lw.y);
      for (int i = 0; i < 4; i++) {
        float dd = lin(vUv + offs[i]);
        vec3 nn = nrm(vUv + offs[i]);
        float de = smoothstep(0.012, 0.03, (dd - d) / d);
        float ne = smoothstep(0.25, 0.55, 1.0 - dot(n, nn));
        e = max(e, max(de, ne));
      }
      }
      float fade = 1.0 - smoothstep(350.0, 900.0, d);
      e *= fade * uLine;
      // SSAO (depth-only, spiral kernel)
      float occ = 0.0;
      if (uAO > 0.0) {
        float rad = clamp(1400.0 / d, 3.0, 26.0);
        for (int i = 0; i < 12; i++) {
          float fi = float(i);
          float a = fi * 2.399963 + fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453) * 6.28;
          float r = (fi + 1.0) / 12.0 * rad;
          vec2 o = vec2(cos(a), sin(a)) * r * px;
          float sd = lin(vUv + o);
          float diff = d - sd;
          float range = 4.0 + d * 0.01;
          occ += smoothstep(0.05, 0.6, diff) * (1.0 - smoothstep(range * 0.5, range, diff));
        }
        occ = occ / 12.0;
      }
      float ao = 1.0 - occ * 0.55 * uAO;
      vec3 c = col.rgb * ao;
      vec3 ink = mix(vec3(0.13, 0.11, 0.1), vec3(0.04, 0.05, 0.09), uNight);
      c = mix(c, c * 0.25 + ink * 0.35, e * 0.85);
      gl_FragColor = vec4(c, col.a);
    }`,
};

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uNight: { value: 0 }, uSat: { value: 1.0 }, uVig: { value: 0.28 }, uFlash: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uNight, uSat, uVig, uFlash; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, uSat + uNight * 0.1);
      c.rgb *= mix(vec3(1.03, 1.0, 0.95), vec3(0.85, 0.92, 1.12), uNight);
      vec2 q = vUv - 0.5; float v = 1.0 - dot(q, q) * uVig * 2.2;
      c.rgb *= v;
      c.rgb += vec3(1.0, 0.85, 0.6) * uFlash;
      gl_FragColor = c; }`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.normalRT = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType });
    this.normalRT.depthTexture = new THREE.DepthTexture(size.x, size.y);
    this.normalRT.depthTexture.type = THREE.UnsignedIntType;
    this.normalMat = new THREE.MeshNormalMaterial();
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.ink = new ShaderPass(InkAOShader);
    this.ink.uniforms.tNormal.value = this.normalRT.texture;
    this.ink.uniforms.tDepth.value = this.normalRT.depthTexture;
    this.composer.addPass(this.ink);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.3, 0.5, 0.9);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    this.enabled = { ink: false, ao: true, bloom: true };
  }
  setSize(w, h) {
    this.composer.setSize(w, h);
    // the outline / AO pre-pass may run below screen resolution on weaker devices
    const pr = this.renderer.getPixelRatio() * (this.normScale || 1);
    this.normalRT.setSize(Math.floor(w * pr), Math.floor(h * pr));
    this.ink.uniforms.resolution.value.set(Math.floor(w * pr), Math.floor(h * pr));
  }
  render(night, flash) {
    const r = this.renderer, cam = this.camera, sc = this.scene;
    if (this.enabled.ink || this.enabled.ao) {
      const bg = sc.background, fog = sc.fog;
      sc.background = null; sc.fog = null; sc.overrideMaterial = this.normalMat;
      cam.layers.set(0);
      r.shadowMap.needsUpdate = false;
      r.setRenderTarget(this.normalRT); r.setClearColor(0x8080ff, 1); r.clear(); r.render(sc, cam);
      r.setRenderTarget(null);
      sc.overrideMaterial = null; sc.background = bg; sc.fog = fog;
      cam.layers.enableAll();
    }
    this.ink.enabled = this.enabled.ink || this.enabled.ao;
    this.ink.uniforms.uLine.value = this.enabled.ink ? 1 : 0;
    this.ink.uniforms.uAO.value = this.enabled.ao ? 1 : 0;
    this.ink.uniforms.uNight.value = night;
    this.ink.uniforms.cameraNear.value = cam.near; this.ink.uniforms.cameraFar.value = cam.far;
    this.bloom.enabled = this.enabled.bloom;
    this.bloom.strength = 0.18 + night * 0.32;
    this.bloom.threshold = 0.95 - night * 0.2;
    this.bloom.radius = 0.35;
    this.grade.uniforms.uNight.value = night;
    this.grade.uniforms.uFlash.value = flash;
    // shadows rendered once, in the main pass (every other frame on low quality)
    this.frameN = (this.frameN || 0) + 1;
    r.shadowMap.needsUpdate = this.frameN % (this.shadowEvery || 1) === 0;
    this.composer.render();
  }
}
