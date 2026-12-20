import * as THREE from 'three';
import { NB, L, HALF_ROAD, CITY_HALF, SPACING, WORLD_HALF } from '../config.js';
import { PartBuilder, tintMaterial, instancedTint } from '../util/geometry.js';
import { SpatialHash } from '../util/spatial.js';
import { rand } from '../util/rng.js';
import { SPECIALS } from './virus.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
// everyday clothes: lots of navy, grey, black and white, some colour
const SHIRTS = [0x2c3a55, 0x3b4a66, 0x6f747a, 0x9a9ea3, 0x1e2024, 0xe9e8e2, 0xd8d4c8, 0x58643f, 0x7a2e33, 0xa8382f, 0x3f6f9e, 0xb89a62, 0xc7a23a, 0x8e6f9c, 0x5e8a8c, 0xd77b5a, 0x4d3a2e];

const WALK = 0, WAIT = 1, DOWN = 2, ENTER = 3, HIDE = 4, RIDE = 5; // RIDE: sitting in a group's vehicle
// infection status
const HUMAN = 0, BITTEN = 1, ZOMBIE = 2, DEAD = 3, LURK = 4; // LURK: a zombie playing dead
const SEE_Z = 14;        // how far people notice a zombie in front of them (m)
const HUNT_R = 20;       // zombies hear running, screaming people this far (m)
const HUNT_QUIET = 9;    // ...but only notice calm, quiet people up close
const WAKE_R = 4.5;      // a lurker rises when someone walks this close
const HORDE_R = 16;      // a hunting zombie draws in idle zombies this close
// survivor tasks
const T_NONE = 0, T_SHELTER = 1, T_LOOT = 2, T_LOOTING = 3, T_RETURN = 4, T_CHOP = 5, T_SALV = 6, T_BUILD = 7; // salvage material, build the wall
const BAND = HALF_ROAD + 3.3; // streets + sidewalks; the lots behind are off limits
const PERSONAL = 0.75;   // personal space radius (m)

/**
 * A person: shoes, trousers, a shirt with sleeves, hands, neck, head and hair.
 * aPart says what each vertex is (the shader varies skin, hair and trousers per person):
 * 0 shirt, 1 skin, 2 hair, 3 trousers, 4 shoes, 5 long hair (folded away on short-haired people).
 * aLimb swings legs (±1) and arms (±2) about the hip and the shoulder.
 */
function personGeometry() {
  const b = new PartBuilder(), part = [], limb = [];
  const add = (fn, pt, lb = 0) => { const n0 = b.count; fn(); for (let i = n0; i < b.count; i++) { part.push(pt); limb.push(lb); } };
  for (const sd of [-1, 1]) {
    add(() => b.box(0.14, 0.08, 0.26, sd * 0.1, 0.04, 0.04, { color: 0x2a2624 }), 4, sd);
    add(() => b.box(0.15, 0.8, 0.17, sd * 0.1, 0.48, 0, { color: 0xffffff }), 3, sd);
    add(() => b.box(0.11, 0.34, 0.13, sd * 0.29, 1.27, 0, { color: 0xffffff, paint: 1 }), 0, sd * 2);   // sleeve
    add(() => b.box(0.09, 0.3, 0.1, sd * 0.29, 0.95, 0, { color: 0xe8b894 }), 1, sd * 2);              // forearm
  }
  add(() => b.box(0.36, 0.14, 0.2, 0, 0.88, 0, { color: 0xffffff }), 3);                                  // hips
  add(() => b.add(taper3(0.46, 0.58, 0.26, 0.05), { color: 0xffffff, paint: 1, pos: [0, 1.17, 0] }), 0); // torso
  add(() => b.add(new THREE.CylinderGeometry(0.06, 0.07, 0.12, 5, 1, true), { color: 0xe8b894, pos: [0, 1.48, 0] }), 1);
  add(() => b.add(new THREE.SphereGeometry(0.135, 7, 5), { color: 0xe8b894, pos: [0, 1.62, 0], scale: [1, 1.08, 1.05] }), 1);
  add(() => b.add(new THREE.SphereGeometry(0.143, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), { color: 0xffffff, pos: [0, 1.64, -0.012] }), 2);
  add(() => b.box(0.27, 0.26, 0.07, 0, 1.5, -0.1, { color: 0xffffff }), 5);
  const g = b.build();
  // one attribute for both (WebGL allows only 16 vertex attributes, the instance matrix takes four)
  g.setAttribute('aBody', new THREE.Float32BufferAttribute(part.flatMap((x, i) => [x, limb[i]]), 2));
  return g;
}
/** a box narrower at the bottom (shoulders wider than the waist) */
function taper3(w, h, d, dx) {
  const g = new THREE.BoxGeometry(w, h, d), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * dx);
  g.computeVertexNormals();
  return g;
}

/**
 * What the strain has become shows on its dead, all of them at once: x how rotten the
 * skin is, y how much of the clothes is blood (lower is more), z how strongly the
 * eyes and skin glow, w how charred; VEIN tints the skin (dark veins, frost).
 */
export const STRAIN = { value: new THREE.Vector4(1, 0.6, 1, 0) }, VEIN = { value: new THREE.Vector3() };

function personMaterial() {
  const m = tintMaterial({ roughness: 0.85, snow: 0 });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    base(sh, r);
    sh.uniforms.uStrain = STRAIN; sh.uniforms.uVein = VEIN;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aZom; attribute vec3 aSpec; varying float vZom; varying vec3 vSpec; uniform vec4 uStrain; uniform vec3 uVein;
        attribute vec2 aBody; attribute vec2 aGait;
        #define aPart aBody.x
        #define aLimb aBody.y
        #define aSkin (abs(aBody.x - 1.0) < 0.5 ? 1.0 : 0.0)
        float pHash(float n) { return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { // legs and arms swing with the stride; the dead reach forward
          float sw = sin(aGait.x) * max(aGait.y, 0.0), reach = aZom * step(-0.5, aGait.y); // y < 0: lying down
          float al = abs(aLimb);
          if (al > 0.5) {
            float leg = step(al, 1.5);
            float piv = leg > 0.5 ? 0.86 : 1.42;
            float ang = leg > 0.5 ? sw * 0.55 * sign(aLimb) : -sw * 0.45 * sign(aLimb) * (1.0 - aZom) - reach * (1.25 + 0.12 * sin(aGait.x * 0.5 + aLimb));
            float c = cos(ang), s = sin(ang);
            vec2 q = vec2(transformed.y - piv, transformed.z);
            transformed.y = piv + q.x * c - q.y * s;
            transformed.z = q.x * s + q.y * c;
          }
          if (aPart > 4.5 && pHash(float(gl_InstanceID) + 0.7) < 0.55) transformed = vec3(0.0, 1.62, 0.0); // short hair: no tail
        }`)
      .replace('vEmit = aEmit;', `vEmit = aEmit;
        { // every person looks a bit different: skin tone, hair colour, trousers, shoes
          float id = float(gl_InstanceID);
          float hs = pHash(id), hh = pHash(id + 1.3), ht = pHash(id + 2.9), hb = pHash(id + 5.1);
          vec3 skin = mix(vec3(0.95, 0.76, 0.62), vec3(0.42, 0.27, 0.18), hs * hs);
          vec3 hair = hh < 0.3 ? vec3(0.09, 0.07, 0.06) : hh < 0.6 ? vec3(0.28, 0.18, 0.11) : hh < 0.75 ? vec3(0.55, 0.42, 0.26) : hh < 0.85 ? vec3(0.6, 0.6, 0.58) : vec3(0.45, 0.2, 0.1);
          if (hs > 0.6) hair = vec3(0.07, 0.06, 0.05);
          vec3 trou = ht < 0.35 ? vec3(0.17, 0.22, 0.34) : ht < 0.55 ? vec3(0.13, 0.13, 0.14) : ht < 0.7 ? vec3(0.42, 0.4, 0.36) : ht < 0.82 ? vec3(0.55, 0.47, 0.34) : ht < 0.92 ? vec3(0.28, 0.32, 0.25) : vec3(0.3, 0.42, 0.58);
          vec3 shoe = hb < 0.5 ? vec3(0.08) : hb < 0.75 ? vec3(0.85) : vec3(0.35, 0.22, 0.14);
          float pt = aPart;
          if (pt > 0.5 && pt < 1.5) vColor.rgb = skin;
          else if (pt > 1.5 && pt < 2.5 || pt > 4.5) vColor.rgb = hair;
          else if (pt > 2.5 && pt < 3.5) vColor.rgb = trou;
          else if (pt > 3.5) vColor.rgb = shoe;
        }
        vZom = aZom * (0.5 + aSkin); vSpec = aSpec * (0.4 + aSkin);
        vColor.rgb = mix(vColor.rgb, vec3(0.30, 0.42, 0.20), aSkin * aZom * uStrain.x); // rotten skin
        vColor.rgb *= mix(1.0, 0.45, aPaint * aZom);                              // filthy clothes
        vColor.rgb = mix(vColor.rgb, vec3(0.35, 0.03, 0.02), aZom * aPaint * step(uStrain.y, fract(sin(position.y * 41.0 + position.x * 17.0) * 43758.5))); // blood
        vColor.rgb += uVein * aSkin * aZom * (0.55 + 0.45 * sin(position.y * 70.0 + position.x * 31.0)); // veins, frost
        vColor.rgb *= 1.0 - 0.6 * uStrain.w * aZom;                                // charred`);
    sh.fragmentShader = sh.fragmentShader
      .replace('varying float vEmit;', 'varying float vEmit; varying float vZom; varying vec3 vSpec; uniform vec4 uStrain;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.20, 0.55, 0.05) * vZom * (0.25 + uNight * 1.6) * uStrain.z; // sickly glow keeps them readable
        totalEmissiveRadiance += vSpec * (0.45 + uNight * 1.4);                        // the special infected stand out`);
  };
  m.customProgramCacheKey = () => 'person-zombie';
  return m;
}

/**
 * Steering-based pedestrians. Every agent has a real position and velocity;
 * it seeks the next waypoint of the sidewalk graph (keeping to the right),
 * keeps personal space from neighbours, waits for the walk signal and flees
 * from danger. Data is stored in typed arrays so thousands of agents scale.
 */
export class Pedestrians {
  constructor(game, count = 650) {
    this.game = game;
    this.count = count;
    this.buildGraph();
  }

  buildGraph() {
    this.nodes = [];
    const id = (i, j, k) => (i + j * NB) * 4 + k;
    for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
      const x0 = L(i) + HALF_ROAD + 1.6, x1 = L(i + 1) - HALF_ROAD - 1.6;
      const z0 = L(j) + HALF_ROAD + 1.6, z1 = L(j + 1) - HALF_ROAD - 1.6;
      for (const p of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) this.nodes.push({ x: p[0], z: p[1], links: [] });
    }
    const link = (a, b, cross, inter, axis) => {
      this.nodes[a].links.push({ from: a, to: b, cross, inter, axis });
      this.nodes[b].links.push({ from: b, to: a, cross, inter, axis });
    };
    const tnode = (i, j) => this.game.traffic.nodes[i + j * (NB + 1)];
    for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
      for (let k = 0; k < 4; k++) link(id(i, j, k), id(i, j, (k + 1) % 4), false);
      if (i < NB - 1) { // cross the north-south road to the east
        link(id(i, j, 1), id(i + 1, j, 0), true, tnode(i + 1, j), 1);
        link(id(i, j, 2), id(i + 1, j, 3), true, tnode(i + 1, j + 1), 1);
      }
      if (j < NB - 1) { // cross the east-west road to the south
        link(id(i, j, 3), id(i, j + 1, 0), true, tnode(i, j + 1), 0);
        link(id(i, j, 2), id(i, j + 1, 1), true, tnode(i + 1, j + 1), 0);
      }
    }
    // suburbs, villages and farms: road-side paths along the country roads
    this.cityNodes = this.nodes.length;
    const o = this.game.outskirts;
    if (o) {
      const base = this.nodes.length;
      for (const p of o.nodes) this.nodes.push({ x: p.x, z: p.z, links: [], rural: true });
      for (const [a, b] of o.links) link(base + a, base + b, false);
      for (const a of o.attach) {
        const n = this.nodes[base + a];
        let best = 0, bd = 1e9;
        for (let k = 0; k < this.cityNodes; k++) { const m = this.nodes[k], d = Math.hypot(m.x - n.x, m.z - n.z); if (d < bd) { bd = d; best = k; } }
        link(base + a, best, false);
      }
    }
  }

  build(scene) {
    const n = this.count;
    const geo = personGeometry();
    this.zomAttr = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    this.zomAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aZom', this.zomAttr);
    this.specAttr = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.specAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSpec', this.specAttr);
    this.gaitAttr = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2); // stride phase, how far the limbs swing
    this.gaitAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aGait', this.gaitAttr);
    this.mesh = new THREE.InstancedMesh(geo, personMaterial(), n);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tint = instancedTint(this.mesh, n);
    scene.add(this.mesh);
    const F = () => new Float32Array(n);
    Object.assign(this, {
      x: F(), z: F(), y: F(), vx: F(), vz: F(), hd: F(), spd: F(), lat: F(), ph: F(), panic: F(), alarm: F(),
      knock: F(), kvx: F(), kvy: F(), kvz: F(), fx: F(), fz: F(), sc: F(),
      fall: F(), expo: F(), zt: F(), stam: F(), doorX: F(), doorZ: F(), hideT: F(), hb: new Int32Array(n),
      task: new Uint8Array(n), home: new Int32Array(n), dest: new Int32Array(n), taskT: F(), skill: F(), gun: F(), gcd: F(), carryF: F(), carryW: F(), carryA: F(), carryU: F(), carryM: F(), carryWd: F(), carryR: F(), carryMt: F(), carryK: new Uint8Array(n), chopT: F(), chop: new Array(n), ride: new Array(n),
      state: new Uint8Array(n), zom: new Uint8Array(n), tgt: new Int32Array(n), link: new Array(n), ill: new Uint8Array(n), inc: F(),
      vac: new Uint8Array(n), // vaccinated (virus mode)
      siege: new Uint8Array(n), // one of a crowd drawn in from the county: it goes for a shelter whether or not it hears anyone
      spec: new Uint8Array(n), hp: new Uint8Array(n), buff: new Uint8Array(n), // special infected (virus mode), hits left, led by an Alpha
    });
    this.hash = new SpatialHash(WORLD_HALF, 2, n);
    this.reset();
  }

  reset() {
    this.lookN = -1; // the dead's look is worked out again for the new strain
    const c = new THREE.Color();
    for (const n of this.nodes) for (const l of n.links) l.cut = false;
    for (let i = 0; i < this.count; i++) {
      // most people live in town; the suburbs and the countryside are thinly peopled
      const a = this.nodes[rand() < 0.8 || this.nodes.length === this.cityNodes ? (rand() * this.cityNodes) | 0 : this.cityNodes + ((rand() * (this.nodes.length - this.cityNodes)) | 0)];
      const ws = a.links.filter((x) => !x.cross), l = ws[(rand() * ws.length) | 0];
      const b = this.nodes[l.to];
      const t = rand();
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      this.lat[i] = 0.35 + rand() * 0.75;
      this.x[i] = a.x + dx * t - (dz / len) * this.lat[i];
      this.z[i] = a.z + dz * t + (dx / len) * this.lat[i];
      this.vx[i] = 0; this.vz[i] = 0;
      this.hd[i] = Math.atan2(dx, dz);
      this.spd[i] = 1.15 + rand() * 0.5;
      this.zom[i] = HUMAN; this.ill[i] = 0; this.inc[i] = 0; this.tgt[i] = -1; this.zt[i] = 0; this.zomAttr.array[i] = 0; this.fall[i] = 0; this.stam[i] = 1; this.hb[i] = -1; this.hideT[i] = 0; this.task[i] = T_NONE; this.home[i] = -1; this.dest[i] = -1; this.carryF[i] = this.carryW[i] = this.carryA[i] = this.carryU[i] = this.carryM[i] = this.carryWd[i] = this.carryR[i] = this.carryMt[i] = 0; this.chop[i] = null;
      // most people have never fired a gun; a few have (hunters, veterans, police)
      this.skill[i] = rand() < 0.08 ? 0.6 + rand() * 0.35 : rand() * 0.3; this.gun[i] = 0; this.gcd[i] = 0;
      this.ph[i] = rand() * 10; this.panic[i] = 0; this.alarm[i] = 0; this.knock[i] = 0; this.state[i] = WALK;
      this.sc[i] = 0.9 + rand() * 0.2;
      this.link[i] = l;
      c.set(SHIRTS[(rand() * SHIRTS.length) | 0]);
      this.tint.setXYZ(i, c.r, c.g, c.b);
    }
    this.tint.needsUpdate = true;
    this.zomAttr.needsUpdate = true;
    this.zSee = this.zSight = this.zHorde = this.zFire = this.zLurk = 1;
    this.vac.fill(0); this.siege.fill(0); this.spec.fill(0); this.hp.fill(0); this.buff.fill(0); this.specAttr.array.fill(0); this.specAttr.needsUpdate = true;
    this.panicking = 0;
    this.zombies = 0; this.humans = this.count; this.dead = 0; this.infected = 0; this.hiding = 0; this.lurking = 0;
    const nb = this.game.buildings.list.length;
    this.occH = new Int16Array(nb); this.occZ = new Int16Array(nb); this.headH = new Int32Array(nb).fill(-1);
    this.nextH = new Int32Array(this.count); this.noiseT = new Float32Array(nb).fill(-30);
    this.resH = new Int16Array(nb); this.outH = new Int16Array(nb); this.bestSkill = new Float32Array(nb);
    this.doorT = new Float32Array(nb); this.poundN = new Int16Array(nb); this.poundP = new Int16Array(nb);
    this.carT = new Array(this.count).fill(null); this.carAlarms = [];
    this.frame = 0;
  }

  /** is any pedestrian within r of (x, z)? (used by cars to yield) */
  anyNear(x, z, r, skipInfected = false) {
    const r2 = r * r;
    let kind = 0;
    this.hash.query(x, z, r, (j) => {
      if (skipInfected && this.zom[j]) return false;
      const dx = this.x[j] - x, dz = this.z[j] - z;
      if (dx * dx + dz * dz >= r2) return false;
      // a body lying in the road (bitten / playing dead) blocks it like debris
      kind = this.state[j] === DOWN && this.zom[j] ? 1 : 2;
      return kind === 2;
    });
    return kind;
  }

  pickNext(i, node) {
    const n = this.nodes[node];
    const came = this.link[i].from;
    let opts = n.links.filter((l) => l.to !== came && !l.cut);
    if (!opts.length) opts = n.links.filter((l) => !l.cut);
    if (!opts.length) opts = n.links;
    if (this.task[i] && this.panic[i] <= 0 && this.travelTarget(i) >= 0) {
      // on an errand: head for the target door, corner by corner
      const d = this.travelDoor(i);
      let best = opts[0], bd = 1e9;
      for (const l of n.links) {
        if (l.cut) continue;
        const m = this.nodes[l.to], dd = Math.hypot(m.x - d.x, m.z - d.z) + (l.to === came ? 6 : 0);
        if (dd < bd) { bd = dd; best = l; }
      }
      return best;
    }
    if (this.panic[i] > 0 || this.alarm[i] > 0) {
      let best = opts[0], bd = -1;
      for (const l of opts) {
        const m = this.nodes[l.to];
        const d = Math.hypot(m.x - this.fx[i], m.z - this.fz[i]);
        if (d > bd) { bd = d; best = l; }
      }
      return best;
    }
    if (this.game.incidents.length) {
      const safe = opts.filter((l) => this.dangerAt(this.nodes[l.to]) < 0.1);
      if (safe.length) opts = safe;
    }
    const walk = opts.filter((l) => !l.cross);
    if (walk.length && rand() < 0.55) return walk[(rand() * walk.length) | 0];
    return opts[(rand() * opts.length) | 0];
  }

  dangerAt(n) {
    let s = 0;
    for (const inc of this.game.incidents) {
      const d = Math.hypot(n.x - inc.x, n.z - inc.z);
      if (d < inc.r) s += (1 - d / inc.r) * inc.sev;
    }
    return s;
  }

  /** reverse direction if the current waypoint lies towards (fx, fz) */
  turnAway(i, fx, fz) {
    const l = this.link[i], to = this.nodes[l.to], fr = this.nodes[l.from];
    if (Math.hypot(to.x - fx, to.z - fz) < Math.hypot(fr.x - fx, fr.z - fz)) {
      this.link[i] = to.links.find((q) => q.to === l.from) || l;
    }
  }

  /** notice nearby incidents: close ones cause panic, distant ones unease */
  perceive(i) {
    if (this.zombies && this.seeZombie(i)) return;
    let worst = 0, inc = null;
    for (const q of this.game.incidents) {
      const d = Math.hypot(q.x - this.x[i], q.z - this.z[i]);
      if (d > q.r) continue;
      const k = (1 - d / q.r) * q.sev;
      if (k > worst) { worst = k; inc = q; }
    }
    if (!inc) return;
    const wasCalm = this.panic[i] <= 0 && this.alarm[i] <= 0;
    this.fx[i] = inc.x; this.fz[i] = inc.z;
    if (worst > 0.35) this.panic[i] = Math.max(this.panic[i], 5 + worst * 8);
    else this.alarm[i] = Math.max(this.alarm[i], 6 + worst * 10);
    if (this.state[i] === WAIT && this.panic[i] > 0) this.state[i] = WALK;
    if (wasCalm) this.turnAway(i, inc.x, inc.z);
  }

  /** look around for zombies; run if one is close or coming at us */
  seeZombie(i) {
    const xi = this.x[i], zi = this.z[i], hx = Math.sin(this.hd[i]), hz = Math.cos(this.hd[i]);
    let best = -1, bd = 1e9;
    const R = SEE_Z * this.zSee;
    this.hash.query(xi, zi, R, (j) => {
      if (this.zom[j] !== ZOMBIE || this.state[j] === DOWN || this.spec[j] === 7) return false;
      const dx = this.x[j] - xi, dz = this.z[j] - zi, d = Math.hypot(dx, dz);
      if (d > R) return false;
      // you only see what's in front of you, unless it's right behind you
      if (d > 4.5 && dx * hx + dz * hz < 0 && this.panic[i] <= 0) return false;
      if (d < bd) { bd = d; best = j; }
      return false;
    });
    if (best < 0) return false;
    const calm = this.panic[i] <= 0;
    this.fx[i] = this.x[best]; this.fz[i] = this.z[best];
    this.panic[i] = Math.max(this.panic[i], 7 + rand() * 5);
    if (this.state[i] === WAIT) this.state[i] = WALK;
    if (calm) {
      this.turnAway(i, this.fx[i], this.fz[i]); this.game.onScream(xi, zi);
      if (rand() < 0.3) this.zt[i] = 0.6 + rand() * 1.2; // frozen in shock
    }
    if (this.state[i] !== ENTER) this.seekShelter(i);
    return true;
  }

  /** run into a nearby intact building to hide */
  seekShelter(i) {
    const xi = this.x[i], zi = this.z[i], B = this.game.buildings.list;
    let best = null, bd = 13, bx = 0, bz = 0;
    // run home if it's close
    if (this.home[i] >= 0) {
      const hb = B[this.home[i]], dd = Math.hypot(hb.sv.door.x - xi, hb.sv.door.z - zi);
      if (dd < 40 && !hb.collapsed) { best = hb; bd = dd; bx = hb.sv.door.x; bz = hb.sv.door.z; }
    }
    if (!best) for (const b of B) {
      if (b.min.x - xi > bd || xi - b.max.x > bd || b.min.z - zi > bd || zi - b.max.z > bd) continue;
      if (b.collapsed || b.intact < b.total * 0.6) continue;
      if (this.occH[b.id] >= b.sv.cap || this.occZ[b.id] > 0) continue; // full, or the dead got there first
      const px = Math.max(b.min.x - 0.3, Math.min(b.max.x + 0.3, xi)), pz = Math.max(b.min.z - 0.3, Math.min(b.max.z + 0.3, zi));
      const d = Math.hypot(px - xi, pz - zi);
      if (d < bd) { bd = d; best = b; bx = px; bz = pz; }
    }
    if (!best) return false;
    this.state[i] = ENTER; this.hb[i] = best.id; this.doorX[i] = bx; this.doorZ[i] = bz;
    this.occH[best.id]++; // reserve a spot
    return true;
  }

  /** leave the building we're in, through the door we used */
  leave(i, panic, window = false) {
    const bl = window ? this.game.buildings.list[this.hb[i]] : null;
    this.state[i] = WALK; this.hb[i] = -1; this.hideT[i] = 0;
    this.x[i] = this.doorX[i]; this.z[i] = this.doorZ[i]; this.vx[i] = 0; this.vz[i] = 0;
    if (bl) {
      // the door is where they came in: out through a window on another side
      const w = bl.max.x - bl.min.x, d = bl.max.z - bl.min.z, u = rand() * 2 * (w + d);
      let wx, wz;
      if (u < w) { wx = bl.min.x + u; wz = bl.min.z - 0.5; }
      else if (u < 2 * w) { wx = bl.min.x + u - w; wz = bl.max.z + 0.5; }
      else if (u < 2 * w + d) { wx = bl.min.x - 0.5; wz = bl.min.z + u - 2 * w; }
      else { wx = bl.max.x + 0.5; wz = bl.min.z + u - 2 * w - d; }
      this.x[i] = wx; this.z[i] = wz;
    }
    this.confine(i);
    this.y[i] = this.game.rubble.get(this.x[i], this.z[i]);
    let near = 0, nd = 1e9;
    this.nodes.forEach((nn, k) => { const d = Math.hypot(nn.x - this.x[i], nn.z - this.z[i]); if (d < nd) { nd = d; near = k; } });
    this.link[i] = this.nodes[near].links[(rand() * this.nodes[near].links.length) | 0];
    if (panic && this.zom[i] === HUMAN) { this.panic[i] = 8 + rand() * 4; this.fx[i] = this.doorX[i]; this.fz[i] = this.doorZ[i]; this.stam[i] = Math.max(this.stam[i], 0.6); }
    if (bl && rand() < 0.45) {
      // a jump from the first floor: lands hard, takes a moment to get up
      this.state[i] = DOWN; this.fall[i] = 0; this.knock[i] = 1 + rand() * 2; this.y[i] += 3;
      this.kvx[i] = (this.x[i] - (bl.min.x + bl.max.x) / 2) * 0.05; this.kvz[i] = (this.z[i] - (bl.min.z + bl.max.z) / 2) * 0.05; this.kvy[i] = 0.5;
    }
    this.game.stats.windows = (this.game.stats.windows || 0) + (bl ? 1 : 0);
  }

  /** a car alarm goes off at (x, z): it whoops for half a minute and the dead come from far away */
  carAlarm(x, z) {
    if (this.carAlarms.length > 12) return;
    for (const a of this.carAlarms) if (Math.abs(a.x - x) < 6 && Math.abs(a.z - z) < 6) return;
    this.carAlarms.push({ x, z, t: 20 + rand() * 20, n: 0 });
  }

  /** zombie i beats on the windows of car c; in the end the glass gives and they drag the driver out */
  bangCar(i, c, dt) {
    const G = this.game, tr = G.traffic;
    if (!(tr.time - (c.zHit === undefined ? -99 : c.zHit) < 3)) c.zBang = 0;
    c.zHit = tr.time;
    c.zBang += dt * (this.spec[i] === 1 ? 3 : 1) * this.zPound;
    // the driver sees them now: floors it, through them if need be
    if (c.panic < 4 && !c.crashed) { c.panic = 10 + rand() * 6; c.fx = this.x[i]; c.fz = this.z[i]; c.reckless = rand() < 0.6; }
    if (rand() < dt * 0.25) this.makeNoise(-1, this.x[i], this.z[i], 26, true);
    if (c.zBang < 9) return;
    tr.abandon(c);
    if (G.isVisible(c.x, c.z)) G.fx.chips(new THREE.Vector3(c.x, 1.1, c.z), 0xd8e4ea, 5, 3);
    if (rand() < 0.6) this.carAlarm(c.x, c.z);
    G.stats.dragged = (G.stats.dragged || 0) + 1;
    const h = this.placeHuman(this.x[i] * 0.4 + c.x * 0.6, this.z[i] * 0.4 + c.z * 0.6);
    if (h >= 0) this.bite(i, h);
    if (G.isVisible(c.x, c.z) && this.frame - (this.dragMsg || -1e9) > 1800) { this.dragMsg = this.frame; G.ui.toast('The dead smashed a car window and dragged the driver out', 'warn'); }
  }

  /** someone hiding in building b made a sound: zombies around come to check */
  makeNoise(b, x, z, r = 30, force = false) {
    r *= this.game.virus ? this.game.virus.m.hear : 1;
    if (b >= 0) {
      if (this.noiseT[b] > 0 && !force) return;
      if (this.noiseT[b] > 5 && force) return; // a burst of noise is enough, don't re-alert every shot
      this.noiseT[b] = 7;
    }
    this.hash.query(x, z, r, (j) => {
      if (this.zom[j] === ZOMBIE && this.state[j] !== DOWN && this.tgt[j] < 0) {
        this.fx[j] = x; this.fz[j] = z; this.alarm[j] = 15; this.hb[j] = b;
      } else if (this.zom[j] === LURK && Math.hypot(this.x[j] - x, this.z[j] - z) < 15) { this.rise(j); this.fx[j] = x; this.fz[j] = z; this.alarm[j] = 15; this.hb[j] = b; }
      return false;
    });
    if (!force) this.game.onShelterNoise(x, z);
  }

  travelDoor(i) {
    if ((this.task[i] === T_CHOP || this.task[i] === T_SALV || this.task[i] === T_BUILD) && this.chop[i]) return this.chop[i];
    const B = this.game.buildings.list, b = this.task[i] === T_RETURN ? this.home[i] : this.dest[i];
    return B[b].sv.door;
  }

  /** open ground or a street: somewhere an agent may stand without being pushed out of a lot */
  walkable(x, z) {
    const lim = CITY_HALF + BAND;
    if (Math.abs(x) > lim || Math.abs(z) > lim) return !this.game.tileMap(x, z);
    const ux = Math.abs(x - (Math.round((x + CITY_HALF) / SPACING) * SPACING - CITY_HALF));
    const uz = Math.abs(z - (Math.round((z + CITY_HALF) / SPACING) * SPACING - CITY_HALF));
    return ux < BAND - 0.5 || uz < BAND - 0.5;
  }

  /** send n residents of b to cut down tree p for firewood */
  sendChop(b, p, n) {
    let h = this.headH[b.id], sent = 0;
    while (h >= 0 && sent < n) {
      const nx = this.nextH[h];
      if (this.zom[h] === HUMAN && this.task[h] === T_NONE && this.home[h] === b.id && this.state[h] === HIDE) {
        this.task[h] = T_CHOP; this.dest[h] = b.id; this.chop[h] = p; this.chopT[h] = 0;
        if (b.sv.ammo >= 4) { const r = Math.min(4, Math.floor(b.sv.ammo / 2)); this.gun[h] = r; b.sv.ammo -= r; }
        this.leave(h, false); this.panic[h] = 0; this.alarm[h] = 0;
        sent++;
      }
      h = nx;
    }
    if (sent) this.game.onChopParty(b, p, sent);
  }

  /**
   * send up to n residents of b out on group work (task T_SALV or T_BUILD);
   * target() gives each their own job ({x, z, ...}). One of them takes a gun as lookout.
   */
  sendWork(b, task, target, n, out = null) {
    let h = this.headH[b.id], sent = 0;
    while (h >= 0 && sent < n) {
      const nx = this.nextH[h];
      if (this.zom[h] === HUMAN && this.task[h] === T_NONE && this.home[h] === b.id && this.state[h] === HIDE) {
        this.task[h] = task; this.dest[h] = b.id; this.chop[h] = target(); this.chopT[h] = 0;
        if (out) out.push(h);
        if (sent === 0 && b.sv.ammo >= 6) { const r = Math.min(6, Math.floor(b.sv.ammo / 3)); this.gun[h] = r; b.sv.ammo -= r; }
        this.leave(h, false); this.panic[h] = 0; this.alarm[h] = 0;
        sent++;
      }
      h = nx;
    }
    return sent;
  }

  /** saved by the knife: human again, laid up for a while */
  amputate(i, bl) {
    const G = this.game;
    this.zom[i] = HUMAN; this.knock[i] = 0;
    const a = this.zomAttr.array; a[i] = 0; this.zomAttr.needsUpdate = true;
    bl.sv.sick = Math.min(Math.max(1, bl.sv.res), bl.sv.sick + 1);
    G.stats.amputations = (G.stats.amputations || 0) + 1;
    const g = bl.sv.grp, SO = G.society, who = SO && SO.byPed.get(i), doc = g && g.roles && g.roles.medic;
    if (g && doc) {
      SO.ev(g, `${doc.name} amputated ${who ? who.name + "'s" : 'a bitten'} ${rand() < 0.5 ? 'arm' : 'leg'} in time`);
      G.groups.say(g, 'amp', `${doc.name}, the ${g.name} group's doctor, saved a bitten survivor by amputating the limb`, false, 'ok');
    }
  }

  /** send one particular resident of b out on a job */
  sendOne(i, b, task, t) {
    if (this.zom[i] !== HUMAN || this.task[i] !== T_NONE || this.home[i] !== b.id || this.state[i] !== HIDE) return false;
    this.task[i] = task; this.dest[i] = b.id; this.chop[i] = t; this.chopT[i] = 0;
    this.leave(i, false); this.panic[i] = 0; this.alarm[i] = 0;
    return true;
  }

  /** person i (inside, carrying their share) sets off to live in building t */
  moveTo(i, t) {
    this.home[i] = -1;
    this.leave(i, false); this.panic[i] = 0; this.alarm[i] = 0;
    this.task[i] = T_SHELTER; this.dest[i] = t.id;
  }

  /** a resident of b dies of illness - and, like every dead body now, gets up again */
  sicken(b) {
    let h = this.headH[b.id];
    while (h >= 0 && !(this.zom[h] === HUMAN && this.home[h] === b.id && this.state[h] === HIDE)) h = this.nextH[h];
    if (h < 0) return false;
    this.zom[h] = BITTEN; this.knock[h] = 20 + rand() * 30; this.infected++; this.ill[h] = 1;
    if (this.game.groups) this.game.groups.loss(b.id, false);
    return true;
  }
  /**
   * Frost and snow. The dead are bodies with nothing to keep them warm: as
   * the air drops below freezing they stiffen and slow, and after some hours
   * of hard frost (below about -8 °C) the ones out in the open freeze solid
   * where they stand. They are not dead for good: they move again in the
   * thaw. Those indoors are spared. Deep snow makes everyone wade.
   */
  weather(dt) {
    const Vm = this.game.virus ? this.game.virus.m : null;
    // after dark the dead keep coming at the same pace while the living stumble about half blind
    const night = this.game.env.state.night > 0.5, sb = !(this.game.virus && this.game.virus.on);
    this.zSpeed = Vm ? Vm.speed * (night ? (sb ? 1.2 : Vm.night) : 1) : 1; this.zPound = Vm ? Vm.pound : 1;
    if (this.game.virus && this.game.virus.owned && this.game.virus.owned.size !== this.lookN) this.strainLook();
    this.zSee = (Vm ? Vm.see : 1) * (night && sb ? 0.6 : 1); this.zSight = Vm ? Vm.sight : 1; this.zHorde = Vm ? Vm.horde : 1; this.zFire = Vm ? Vm.fire : 1; this.zLurk = Vm ? Vm.lurk : 1;
    const C = this.game.climate; if (!C) { this.zCold = 1; this.snowF = 1; return; }
    const t = C.temp;
    this.chill = Math.max(0, Math.min(2, (this.chill || 0) + (t < -8 ? dt / 160 : t > -3 ? -dt / 90 : 0)));
    const was = this.frozen;
    this.frozen = this.chill > 1 || (was && this.chill > 0.3);
    if (Vm && Vm.cold) this.frozen = false; // bred for the cold
    this.zCold = this.frozen ? 0 : t >= 4 ? 1 : Math.max(Vm && Vm.cold ? 0.8 : 0.3, 0.3 + 0.7 * (t + 10) / 14);
    this.snowF = 1 - 0.3 * Math.max(0, C.cover - 0.3);
    if ((this.exposeT = (this.exposeT || 0) - dt) <= 0) {
      this.exposeT = 2;
      const G = this.game, night = G.env.state.night > 0.5;
      // hypothermia takes hours: exposure builds up outdoors in the frost (faster at night) and wears off indoors.
      // before the outbreak nobody is out in it for long
      const rate = t < -2 && G.survival && G.survival.alert ? ((-t - 2) / 12) * (night ? 1.4 : 1) : -1;
      for (let i = 0; i < this.count; i++) {
        if (this.zom[i] !== HUMAN) continue;
        const st = this.state[i], out = st === WALK || st === WAIT || st === DOWN;
        if (!out || rate < 0) { if (this.expo[i] > 0) this.expo[i] = Math.max(0, this.expo[i] - 2 * 3); continue; }
        this.expo[i] += 2 * rate * (this.home[i] >= 0 ? 0.6 : 1); // those with a home are dressed for it and go in to warm up
        // getting cold: anyone without somewhere to be looks for a way in
        const tk = this.task[i];
        if (this.expo[i] > 40 && st !== DOWN && G.survival && rand() < 0.3 && (tk === 0 || (this.expo[i] > 90 && this.home[i] < 0 && tk !== 1))) {
          const tb = G.survival.pickShelter(this.x[i], this.z[i]);
          if (tb) { this.task[i] = 1; this.dest[i] = tb.id; } else this.seekShelter(i);
        }
        // some last much longer than others: no cohort dies on the same tick
        if (this.expo[i] < 150 + ((i * 0.6180339) % 1) * 200) continue;
        this.expo[i] = 0; this.ill[i] = 1;
        this.zom[i] = BITTEN; this.state[i] = DOWN; this.fall[i] = 0; this.knock[i] = 30 + rand() * 40; this.infected++;
        G.stats.froze = (G.stats.froze || 0) + 1;
        if (this.home[i] >= 0 && G.groups) G.groups.loss(this.home[i], false);
        if (G.isVisible(this.x[i], this.z[i]) && this.frame - (this.frozeMsg || -1e9) > 1800) { this.frozeMsg = this.frame; G.ui.toast('Someone has frozen to death out in the open', 'warn'); }
      }
    }
    if (was !== this.frozen && this.game.started && this.zombies > 0) {
      this.game.ui.radio('weather', this.frozen ? 'Hard frost: the dead out in the open have frozen stiff where they stood' : 'Thaw: the frozen dead are starting to move again', true, this.frozen ? 'ok' : 'warn');
    }
  }
  travelTarget(i) { return this.task[i] === T_RETURN ? this.home[i] : this.dest[i]; }

  /** send n residents of building b out to loot building t */
  sendParty(b, t, n) {
    let h = this.headH[b.id], sent = 0;
    while (h >= 0 && sent < n) {
      const nx = this.nextH[h];
      if (this.zom[h] === HUMAN && this.task[h] === T_NONE && this.home[h] === b.id && this.state[h] === HIDE) {
        this.task[h] = T_LOOT; this.dest[h] = t.id;
        // a sidearm for emergencies, if the place has any rounds to spare
        if (b.sv.ammo >= 4) { const r = Math.min(b.sv.camp ? 8 : 4, Math.floor(b.sv.ammo / 2)); this.gun[h] = r; b.sv.ammo -= r; }
        this.leave(h, false); this.panic[h] = 0; this.alarm[h] = 0;
        sent++;
      }
      h = nx;
    }
    if (sent) this.game.onParty(b, t, sent);
  }

  /** out of food or water: everybody leaves to find a better place */
  abandon(b) {
    const S = this.game.survival;
    let h = this.headH[b.id];
    while (h >= 0) {
      const nx = this.nextH[h];
      if (this.zom[h] === HUMAN && this.home[h] === b.id && this.state[h] === HIDE) {
        const t = S.pickShelter(b.sv.door.x, b.sv.door.z, b.id);
        this.home[h] = -1;
        this.leave(h, false);
        if (t) { this.task[h] = T_SHELTER; this.dest[h] = t.id; } else this.task[h] = T_NONE;
      }
      h = nx;
    }
    this.game.onAbandon(b);
  }

  /** a defender inside building b gets bitten */
  biteInside(b) {
    let h = this.headH[b.id];
    while (h >= 0 && !(this.zom[h] === HUMAN && this.home[h] === b.id)) h = this.nextH[h];
    if (h < 0) return;
    if (this.game.virus && this.game.virus.immune(h)) { this.dieInside(h); return; }
    this.zom[h] = BITTEN; this.knock[h] = (4 + rand() * 5) * (this.game.virus ? this.game.virus.m.incub : 1); this.infected++;
    this.game.onBite(b.sv.door.x, b.sv.door.z, true);
  }
  countZombies(x, z, r) {
    let n = 0;
    this.hash.query(x, z, r, (j) => { if (this.zom[j] === ZOMBIE && Math.hypot(this.x[j] - x, this.z[j] - z) < r) n++; return false; });
    return n;
  }
  nearestZombie(x, z, r) {
    let best = -1, bd = r * r;
    this.hash.query(x, z, r, (j) => {
      if (this.zom[j] !== ZOMBIE) return false;
      const dx = this.x[j] - x, dz = this.z[j] - z, d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; best = j; }
      return false;
    });
    return best;
  }
  /** shot from (fx, fz) */
  shoot(j, fx, fz) {
    const dx = this.x[j] - fx, dz = this.z[j] - fz, d = Math.hypot(dx, dz) || 1;
    const V = this.game.virus;
    if (this.zom[j] === ZOMBIE && this.spec[j] === 1 && this.hp[j] > 1) { this.hp[j]--; this.game.stats.shot++; if (this.state[j] !== HIDE && this.state[j] !== ENTER) { this.state[j] = DOWN; this.fall[j] = 0; this.knock[j] = 1 + rand(); this.kvx[j] = dx / d * 1.5; this.kvz[j] = dz / d * 1.5; this.kvy[j] = 0.6; } return; }
    if (V && V.m.tough && this.zom[j] === ZOMBIE && rand() < V.m.tough) {
      // hit, knocked down, and up again
      if (this.state[j] !== HIDE && this.state[j] !== ENTER) { this.state[j] = DOWN; this.fall[j] = 0; this.knock[j] = 1.5 + rand(); this.kvx[j] = dx / d * 2; this.kvz[j] = dz / d * 2; this.kvy[j] = 1; }
      this.game.stats.shot++;
      return;
    }
    if (this.state[j] === ENTER || this.state[j] === HIDE) this.hb[j] = -1;
    this.kill(j, (dx / d) * 2, (dz / d) * 2, 1.5);
    this.game.stats.shot++;
  }

  /** person h fires at zombie z; returns true on a kill. Steady hands need fewer rounds. */
  fireAt(h, z, point) {
    const sk = this.skill[h];
    const rounds = Math.min(this.gun[h], sk > 0.6 ? 1 : sk > 0.3 ? 2 : 3);
    this.gun[h] -= rounds; this.gcd[h] = 0.6 + (1 - sk) * 0.8;
    this.game.stats.rounds += rounds;
    const hit = rand() < (point ? 0.45 : 0.25) + 0.55 * sk - (this.panic[h] > 0 ? 0.1 : 0);
    this.skill[h] = Math.min(0.95, sk + 0.02); // you learn fast out here
    this.game.onPersonShot(this.x[h], this.z[h], this.x[z], this.z[z], hit);
    this.makeNoise(-1, this.x[h], this.z[h], 70, true);
    if (hit) this.shoot(z, this.x[h], this.z[h]);
    return hit;
  }

  /**
   * zombie z is on person h: someone from h's group close by steps in with a
   * crowbar, an axe or a gun. Lone people have nobody to save them.
   */
  rescue(h, z) {
    if (this.home[h] < 0) return false;
    let mate = -1;
    this.hash.query(this.x[h], this.z[h], 3.5, (j) => {
      if (j === h || this.zom[j] !== HUMAN || this.home[j] !== this.home[h] || this.state[j] === DOWN || this.state[j] === HIDE) return false;
      mate = j; return true;
    });
    if (mate < 0) return false;
    const k = this.spec[z];
    if (k === 7) return false; // a Mimic: nobody saw it coming
    if (this.gun[mate] > 0 && this.gcd[mate] <= 0) { const r = this.fireAt(mate, z, true); if (r && this.game.virus) this.game.virus.scratched(h); return r; }
    const V = this.game.virus;
    if (rand() < 0.45 + this.skill[mate] * 0.3 - (V ? V.m.jaw * 0.2 : 0) - (k === 1 ? 0.3 : 0)) {
      if (!this.hit(z, (this.x[z] - this.x[mate]) * 0.8, (this.z[z] - this.z[mate]) * 0.8, 0.5)) { if (V) V.scratched(h); this.panic[h] = Math.max(this.panic[h], 3); return true; }
      if (V) { V.splash(mate); V.scratched(h); }
      this.game.stats.melee++; this.game.stats.rescues = (this.game.stats.rescues || 0) + 1;
      if (this.game.groups) this.game.groups.saved(this.home[h]);
      this.panic[h] = Math.max(this.panic[h], 3); this.fx[h] = this.x[z]; this.fz[h] = this.z[z];
      return true;
    }
    return false;
  }

  /** a lurker gets up */
  rise(i) {
    this.turn(i); this.zt[i] = 0.5; this.hunt(i);
  }

  /** someone out of sight who can be moved somewhere else without anybody noticing */
  recruit(x, z) {
    let pick = -1;
    for (let k = 0; k < 400; k++) {
      const i = (rand() * this.count) | 0;
      if (this.zom[i] !== HUMAN || (this.state[i] !== WALK && this.state[i] !== WAIT) || this.hb[i] >= 0 || this.task[i] !== T_NONE) continue;
      pick = i;
      if (!this.game.isVisible(this.x[i], this.z[i])) break;
    }
    if (pick >= 0) { this.setSpec(pick, 0); this.vac[pick] = 0; this.siege[pick] = 0; }
    return pick;
  }
  /** person i gets into vehicle c */
  board(i, c) {
    if (this.state[i] === ENTER && this.hb[i] >= 0) this.occH[this.hb[i]]--;
    this.state[i] = RIDE; this.ride[i] = c; this.hb[i] = -1; this.panic[i] = 0; this.alarm[i] = 0; this.vx[i] = this.vz[i] = 0;
  }
  /** person i gets out at (x, z) */
  unboard(i, x, z) {
    this.ride[i] = null; this.state[i] = WALK; this.x[i] = x; this.z[i] = z; this.vx[i] = this.vz[i] = 0; this.hideT[i] = 0;
    let near = 0, nd = 1e9;
    for (let k = 0; k < this.nodes.length; k++) { const n = this.nodes[k], d = Math.hypot(n.x - x, n.z - z); if (d < nd) { nd = d; near = k; } }
    this.link[i] = this.nodes[near].links[(rand() * this.nodes[near].links.length) | 0];
  }
  isRiding(i) { return this.state[i] === RIDE; }
  /**
   * someone no longer on the map who can be used again: the buried and
   * burned first, then those who left the region, then bodies out of sight
   */
  spare() {
    let left = -1, body = -1;
    for (let k = 0; k < this.count; k++) {
      const i = (rand() * this.count) | 0;
      if (this.zom[i] === DEAD && this.x[i] > 1.5e5) return i;
      if (this.zom[i] === HUMAN && this.x[i] > 9e4 && this.x[i] < 1.5e5 && left < 0) left = i;
      if (this.zom[i] === DEAD && this.x[i] < 9e4 && body < 0 && !this.game.isVisible(this.x[i], this.z[i])) body = i;
    }
    return left >= 0 ? left : body;
  }
  /** a path node at the edge of the map, where people come in from the countryside */
  edgeNode() {
    if (!this.edges) {
      const far = Math.max(...this.nodes.map((n) => Math.max(Math.abs(n.x), Math.abs(n.z))));
      this.edges = this.nodes.filter((n) => Math.max(Math.abs(n.x), Math.abs(n.z)) > far * 0.85);
    }
    return this.edges[(rand() * this.edges.length) | 0];
  }
  /** one of the dead walks in from the countryside at node n */
  walkIn(n) {
    const i = this.spare(); if (i < 0) return -1;
    this.state[i] = WALK; this.hb[i] = -1; this.task[i] = T_NONE; this.home[i] = -1; this.ride[i] = null; this.chop[i] = null; this.vac[i] = 0; this.ill[i] = 0; this.inc[i] = 0;
    this.fall[i] = 0; this.knock[i] = 0; this.y[i] = this.game.rubble.get(n.x, n.z) || 0;
    this.makeZombie(i, n.x + (rand() - 0.5) * 4, n.z + (rand() - 0.5) * 4);
    return i;
  }
  /** a person appears at (x, z) - a driver getting out - and looks for a roof */
  placeHuman(x, z) {
    const i = this.recruit(x, z); if (i < 0) return -1;
    let near = 0, nd = 1e9;
    this.nodes.forEach((n, k) => { const d = Math.hypot(n.x - x, n.z - z); if (d < nd) { nd = d; near = k; } });
    this.x[i] = x; this.z[i] = z; this.vx[i] = 0; this.vz[i] = 0;
    this.link[i] = this.nodes[near].links[(rand() * this.nodes[near].links.length) | 0];
    this.confine(i);
    this.panic[i] = 0; this.alarm[i] = 0;
    this.seekShelter(i);
    return i;
  }
  /** a body at (x, z) gets up again */
  riseAt(x, z) {
    const i = this.recruit(x, z); if (i < 0) return -1;
    this.makeZombie(i, x, z);
    return i;
  }

  /** turn pedestrian i into a zombie right away (placed by the player) */
  makeZombie(i, x, z) {
    let near = 0, nd = 1e9;
    this.nodes.forEach((n, k) => { const d = Math.hypot(n.x - x, n.z - z); if (d < nd) { nd = d; near = k; } });
    this.x[i] = x; this.z[i] = z; this.vx[i] = 0; this.vz[i] = 0;
    this.confine(i);
    this.link[i] = this.nodes[near].links[(rand() * this.nodes[near].links.length) | 0];
    this.turn(i);
  }
  turn(i) {
    this.zom[i] = ZOMBIE; this.state[i] = WALK; this.tgt[i] = -1; this.zt[i] = 0;
    this.panic[i] = 0; this.alarm[i] = 0;
    this.spd[i] = 2.0 + rand() * 1.8; // chase speed; some are quick
    this.zomAttr.array[i] = 1; this.zomAttr.needsUpdate = true;
    const V = this.game.virus;
    this.setSpec(i, V && V.on ? V.special(i) : 0);
  }
  /** make zombie i a special infected (k > 0), or an ordinary one */
  setSpec(i, k) {
    const S = k ? SPECIALS[k] : null, a = this.specAttr.array;
    this.spec[i] = k; this.hp[i] = k === 1 ? 3 : 1; this.gcd[i] = k ? 2 + rand() * 4 : this.gcd[i];
    a[i * 3] = S ? S.glow[0] : 0; a[i * 3 + 1] = S ? S.glow[1] : 0; a[i * 3 + 2] = S ? S.glow[2] : 0;
    this.specAttr.needsUpdate = true;
    if (k === 3) this.spd[i] = 4.6 + rand() * 0.8;             // Runner: faster than anyone running
    else if (k === 1) this.spd[i] = 1.9 + rand() * 0.4;        // Brute: steady
    else if (k === 8) this.spd[i] = 3.4 + rand() * 0.5;        // Alpha
    if (k === 7) { this.zomAttr.array[i] = 0.08; this.zomAttr.needsUpdate = true; } // Mimic: looks like anyone
  }
  /** a close-quarter blow (club, knife, arrow): a Brute takes several */
  hit(z, kx = 0, kz = 0, ky = 0) {
    if (this.spec[z] === 1 && this.hp[z] > 1) {
      this.hp[z]--;
      if (this.state[z] !== HIDE && this.state[z] !== ENTER) { this.state[z] = DOWN; this.fall[z] = 0; this.knock[z] = 0.8 + rand() * 0.6; this.kvx[z] = kx; this.kvz[z] = kz; this.kvy[z] = 0.5; }
      return false;
    }
    this.kill(z, kx, kz, ky);
    return true;
  }

  /** nearest living human to zombie i */
  hunt(i) {
    const xi = this.x[i], zi = this.z[i];
    let best = -1, bd = 1e9;
    const prev = this.tgt[i], k = this.spec[i];
    const hr = HUNT_R * (k === 3 || k === 8 ? 1.4 : 1), hq = HUNT_QUIET * this.zSight * (k === 7 ? 1.4 : 1);
    this.hash.query(xi, zi, Math.max(hr, hq * 1.5), (j) => {
      if (this.zom[j] !== HUMAN) return false;
      const dx = this.x[j] - xi, dz = this.z[j] - zi, d2 = dx * dx + dz * dz;
      // running and screaming carries far; calm, quiet people are nearly invisible
      const loud = this.panic[j] > 0 || this.state[j] === DOWN, r = loud ? hr : j === prev ? hq * 1.5 : hq;
      if (d2 < r * r && d2 < bd) { bd = d2; best = j; }
      return false;
    });
    // lost sight of our prey as it slipped into a building: go to the door and listen
    if (best < 0 && prev >= 0 && this.state[prev] === ENTER || best < 0 && prev >= 0 && this.state[prev] === HIDE) {
      this.fx[i] = this.doorX[prev]; this.fz[i] = this.doorZ[prev]; this.alarm[i] = 10; this.hb[i] = this.hb[prev];
    }
    this.tgt[i] = best;
    if (best >= 0) this.carT[i] = null;
    else if (this.alarm[i] <= 0 && k !== 7 && !this.carT[i]) {
      // nobody on foot: someone sitting in a car that isn't going anywhere will do
      const T = this.game.traffic, cars = T.cars;
      let bc = null, cd = 14 * 14;
      T.hash.query(xi, zi, 14, (q) => {
        const c = cars[q];
        if (!c || !c.alive || c.abandoned || c.parked || c.prio || c.mil || c.svc || c.bus || c.motor || c.drive || Math.abs(c.v) > 3) return false;
        const d2 = (c.x - xi) ** 2 + (c.z - zi) ** 2;
        if (d2 < cd) { cd = d2; bc = c; }
        return false;
      });
      this.carT[i] = bc;
    }
    if (best >= 0 && best !== prev) {
      // the chase draws in the dead around it: hordes form
      const tx = this.x[best], tz = this.z[best];
      this.hash.query(xi, zi, HORDE_R * this.zHorde * (k === 8 ? 2.5 : 1), (j) => {
        if (j !== i && this.zom[j] === ZOMBIE && this.tgt[j] < 0 && this.state[j] === WALK && this.zt[j] <= 0) {
          this.fx[j] = tx; this.fz[j] = tz; this.alarm[j] = 8; this.hb[j] = -1;
        }
        return false;
      });
    } else if (best < 0 && this.alarm[i] <= 0) {
      // idle: drift along with the nearest neighbour, so the dead move as packs
      let lead = -1, ld = 100;
      this.hash.query(xi, zi, 10, (j) => {
        if (j >= i || this.zom[j] !== ZOMBIE || this.state[j] !== WALK) return false;
        const d2 = (this.x[j] - xi) ** 2 + (this.z[j] - zi) ** 2;
        if (d2 < ld) { ld = d2; lead = j; }
        return false;
      });
      if (lead >= 0 && ld > 9) { this.link[i] = this.link[lead]; }
    }
  }

  bite(z, h) {
    if (this.state[h] === ENTER) { this.occH[this.hb[h]]--; this.hb[h] = -1; }
    if (this.game.virus && this.game.virus.immune(h)) {
      // vaccinated: the bite does not take, but the dead do not let go
      this.kill(h, this.vx[h] * 0.3, this.vz[h] * 0.3, 0.3);
      this.zt[z] = 2.5 + rand() * 2; this.tgt[z] = -1;
      this.game.stats.vacKilled = (this.game.stats.vacKilled || 0) + 1;
      if (this.home[h] >= 0 && this.game.groups) this.game.groups.loss(this.home[h], false);
      return;
    }
    this.zom[h] = BITTEN;
    if (this.state[h] !== DOWN) { this.state[h] = DOWN; this.fall[h] = 0; this.kvy[h] = 0; }
    this.knock[h] = (4 + rand() * 5) * (this.game.virus && this.game.virus.on ? this.game.virus.m.rise : 1); // turns when it gets up again
    // a slow incubation: they get back up as themselves, and run for shelter
    const V = this.game.virus;
    if (V && V.m.walk && rand() < V.m.walk) { this.inc[h] = 40 * V.m.incub * (0.6 + rand() * 0.8); this.knock[h] = 1 + rand(); }
    else if (!(V && V.on) && rand() < 0.25) { this.inc[h] = 20 + rand() * 30; this.knock[h] = 1 + rand(); } // a graze: they get up, hide it and run for a roof
    else this.inc[h] = 0;
    this.kvx[h] = this.vx[h] * 0.3; this.kvz[h] = this.vz[h] * 0.3;
    this.zt[z] = 1.5 + rand(); this.tgt[z] = -1;
    this.infected++;
    if (this.home[h] >= 0 && this.game.groups) this.game.groups.loss(this.home[h], true);
    this.game.onBite(this.x[h], this.z[h]);
  }

  /** person h dies inside the shelter they are in: carried out to the door */
  dieInside(h) {
    const b = this.hb[h];
    this.zom[h] = DEAD; this.state[h] = DOWN; this.hb[h] = -1; this.fall[h] = 1; this.kvx[h] = this.kvz[h] = this.kvy[h] = 0;
    this.x[h] = this.doorX[h]; this.z[h] = this.doorZ[h]; this.confine(h);
    this.y[h] = this.game.rubble.get(this.x[h], this.z[h]);
    this.game.stats.vacKilled = (this.game.stats.vacKilled || 0) + 1;
    if (b >= 0 && this.game.groups) this.game.groups.loss(b, false);
    this.write(h, true);
  }
  kill(i, kx, kz, ky) {
    const burst = this.spec[i] === 5 && (this.zom[i] === ZOMBIE || this.zom[i] === LURK);
    this.zom[i] = DEAD; this.state[i] = DOWN; this.fall[i] = 0;
    if (burst) { this.spec[i] = 0; if (this.game.virus) this.game.virus.burst(this.x[i], this.z[i]); }
    this.kvx[i] = kx; this.kvz[i] = kz; this.kvy[i] = ky;
  }

  /** floodwater: people wade out of it, deep fast water carries them off and some drown */
  flood(F, step) {
    let drowned = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.zom[i] === DEAD || this.state[i] === HIDE || this.state[i] === RIDE) continue;
      const k = F.cell(this.x[i], this.z[i]); if (k < 0) continue;
      const d = F.depth[k]; if (d < 0.2) continue;
      const vx = F.vx[k], vz = F.vz[k], sp = Math.hypot(vx, vz);
      if (d > 0.55 && sp > 0.4) { const f = Math.min(1, (d - 0.45) * sp * 0.5); this.x[i] += vx * step * f; this.z[i] += vz * step * f; }
      if (this.zom[i] === HUMAN || this.zom[i] === BITTEN) {
        // wade away from the deeper water
        let bx = this.x[i], bz = this.z[i], bd = d;
        for (const o of [-2, 2]) for (const e of [-2, 2]) { const q = F.cell(this.x[i] + o * 4, this.z[i] + e * 4); if (q >= 0 && F.depth[q] > bd) { bd = F.depth[q]; bx = this.x[i] + o * 4; bz = this.z[i] + e * 4; } }
        this.panic[i] = Math.max(this.panic[i], 5); this.fx[i] = bx; this.fz[i] = bz;
        if (this.state[i] === WAIT) this.state[i] = WALK;
        this.turnAway(i, bx, bz);
        if (d > 1.0 && sp > 0.8 && rand() < step * 0.1 * d * Math.min(2, sp)) { this.kill(i, vx * 0.2, vz * 0.2, 0); drowned++; }
      } else if (d > 1.3 && sp > 1.5 && rand() < step * 0.08 * sp) this.kill(i, vx * 0.2, vz * 0.2, 0);
    }
    if (drowned) this.game.stats.drowned = (this.game.stats.drowned || 0) + drowned;
  }

  /** a bridge deck is gone: nobody walks that way any more, whoever stood on it is in the river */
  cutAt(rect) {
    const inR = (x, z) => x > rect[0] - 1 && x < rect[2] + 1 && z > rect[1] - 1 && z < rect[3] + 1;
    for (const n of this.nodes) for (const l of n.links) {
      if (l.cut) continue;
      const a = this.nodes[l.from], b = this.nodes[l.to], len = Math.hypot(b.x - a.x, b.z - a.z);
      for (let t = 0; t <= len; t += 1) if (inR(a.x + (b.x - a.x) * t / len, a.z + (b.z - a.z) * t / len)) { l.cut = true; break; }
    }
    for (let i = 0; i < this.count; i++) {
      if (this.zom[i] === DEAD || this.state[i] === HIDE || this.state[i] === RIDE) continue;
      const l = this.link[i];
      if (l && l.cut) this.link[i] = this.nodes[l.to].links.find((q) => q.to === l.from) || l;
    }
  }
  /** whoever stands on a falling slab goes with it */
  fallAt(r) {
    for (let i = 0; i < this.count; i++) {
      if (this.zom[i] === DEAD || this.state[i] === HIDE || this.state[i] === RIDE) continue;
      if (this.x[i] > r[0] && this.x[i] < r[2] && this.z[i] > r[1] && this.z[i] < r[3] && (this.zom[i] !== HUMAN || rand() < 0.7)) this.kill(i, 0, 0, 0);
    }
  }

  /** fire at (x, z): the dead burn, the living run from it (and some don't make it) */
  burn(x, z, r, dt) {
    let n = 0;
    this.hash.query(x, z, r + 6, (j) => {
      if (this.zom[j] === DEAD || this.state[j] === HIDE) return false;
      const dx = this.x[j] - x, dz = this.z[j] - z, d = Math.hypot(dx, dz);
      if (d > r + 6) return false;
      if (this.zom[j] === ZOMBIE || this.zom[j] === LURK) {
        if (d < r && rand() < dt * 0.35 * this.zFire) { this.kill(j, 0, 0, 1); n++; }
      } else if (this.zom[j] === HUMAN) {
        if (d < r * 0.7 && rand() < dt * 0.08) { this.kill(j, 0, 0, 1); n++; }
        else { this.panic[j] = Math.max(this.panic[j], 6); this.fx[j] = x; this.fz[j] = z; if (this.state[j] === WAIT) this.state[j] = WALK; this.turnAway(j, x, z); }
      }
      return false;
    });
    return n;
  }

  scare(center, radius, knockR) {
    for (let i = 0; i < this.count; i++) {
      const dx = this.x[i] - center.x, dz = this.z[i] - center.z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      if (this.zom[i] === DEAD || this.state[i] === HIDE || this.state[i] === RIDE) continue;
      if (this.zom[i] === LURK) {
        if (d < knockR * 1.1) this.kill(i, 0, 0, 2);
        else if (d < radius * 0.6) { this.rise(i); this.fx[i] = center.x; this.fz[i] = center.z; this.alarm[i] = 25; }
        continue;
      }
      if (this.zom[i] === ZOMBIE) {
        if (d < knockR * 1.1) { const k = (1 - d / (knockR * 1.1)) * 10; this.hb[i] = -1; this.kill(i, (dx / (d || 1)) * k, (dz / (d || 1)) * k, 3 + rand() * 4); continue; }
        // noise attracts the dead
        this.fx[i] = center.x; this.fz[i] = center.z; this.alarm[i] = 25 + rand() * 15;
        continue;
      }
      if (this.state[i] === ENTER) { this.occH[this.hb[i]]--; this.hb[i] = -1; this.state[i] = WALK; }
      this.panic[i] = 9 + rand() * 4; this.fx[i] = center.x; this.fz[i] = center.z;
      if (this.state[i] === WAIT) this.state[i] = WALK;
      if (d < knockR && this.state[i] !== DOWN) {
        const k = (1 - d / knockR) * 9;
        this.state[i] = DOWN; this.knock[i] = Math.max(this.knock[i], 2.2 + rand() * 1.5); this.fall[i] = 0;
        this.kvx[i] = (dx / (d || 1)) * k; this.kvz[i] = (dz / (d || 1)) * k; this.kvy[i] = 3 + rand() * 4;
      }
      this.turnAway(i, center.x, center.z);
    }
  }

  update(dt) {
    this.weather(dt);
    const tr = this.game.traffic, rub = this.game.rubble, H = this.hash;
    const { x, z, vx, vz } = this;
    const n = this.count;
    H.clear();
    const zom = this.zom;
    let zombies = 0, dead = 0, bitten = 0, lurking = 0, hiding = 0;
    const occH = this.occH, occZ = this.occZ, headH = this.headH, nextH = this.nextH, B = this.game.buildings.list;
    occH.fill(0); occZ.fill(0); headH.fill(-1);
    const resH = this.resH, outH = this.outH, bestSkill = this.bestSkill; resH.fill(0); outH.fill(0); bestSkill.fill(0);
    for (let b = 0; b < this.noiseT.length; b++) { if (this.noiseT[b] > -30) this.noiseT[b] -= dt; if (this.doorT[b] > 0) this.doorT[b] -= dt; }
    { const t = this.poundP; this.poundP = this.poundN; this.poundN = t; t.fill(0); }
    // car alarms whoop on until the battery gives up
    for (let k = this.carAlarms.length - 1; k >= 0; k--) {
      const A = this.carAlarms[k];
      if ((A.t -= dt) <= 0) { this.carAlarms.splice(k, 1); continue; }
      if ((A.n -= dt) <= 0) { A.n = 1.5; if (this.zombies) this.makeNoise(-1, A.x, A.z, 70, true); }
    }
    for (let i = 0; i < n; i++) {
      const zs = zom[i];
      if (zs === DEAD) { if (this.x[i] < 9e4 || this.x[i] > 1.5e5) dead++; continue; } // x 1e5: left the region alive; 2e5: buried or burned
      if (zs === ZOMBIE) zombies++; else if (zs === BITTEN) bitten++; else if (zs === LURK) lurking++;
      const st = this.state[i];
      if (zs === HUMAN && this.home[i] >= 0) {
        const tk = this.task[i];
        if (tk === T_LOOT || tk === T_LOOTING || tk === T_RETURN || tk === T_CHOP || tk === T_SALV || tk === T_BUILD) outH[this.home[i]]++;
        else if (st === HIDE && this.hb[i] === this.home[i]) { resH[this.home[i]]++; if (this.skill[i] > bestSkill[this.home[i]]) bestSkill[this.home[i]] = this.skill[i]; }
      }
      if (st === RIDE) continue; // in a car: out of reach, moves with it
      if (st === HIDE || st === ENTER) {
        const b = this.hb[i];
        if (zs === ZOMBIE) { if (st === HIDE) occZ[b]++; }
        else { occH[b]++; if (st === HIDE) { nextH[i] = headH[b]; headH[b] = i; if (zs === HUMAN) hiding++; } }
        if (st === HIDE) continue; // inside: out of sight and out of reach
      }
      H.insert(i, x[i], z[i]);
    }
    this.zombies = zombies + lurking; this.dead = dead; this.lurking = lurking; this.hiding = hiding; this.bitten = bitten;
    this.humans = n - zombies - dead - bitten - lurking;
    const S = this.game.survival, alert = S && S.alert, GW = this.game.groups;
    let panicking = 0;
    const cars = tr.cars, CH = tr.hash;
    const blend = Math.min(1, dt * 5);
    const incidents = this.game.incidents.length > 0 || zombies > 0 || lurking > 0;
    this.frame = (this.frame + 1) | 0;
    const fr = this.frame & 7;
    for (let i = 0; i < n; i++) {
      // ---- riding in a vehicle
      if (this.state[i] === RIDE) {
        const c = this.ride[i];
        if (c) { x[i] = c.x; z[i] = c.z; this.y[i] = c.y || 0; }
        this.write(i, false, 0, false, true);
        continue;
      }
      // ---- hiding inside a building
      if (this.state[i] === HIDE) {
        const b = this.hb[i], bl = B[b];
        if (!bl) { // lost track of the building it was in: back out on the street
          this.state[i] = WALK; this.hb[i] = -1; this.x[i] = this.doorX[i]; this.z[i] = this.doorZ[i]; this.confine(i); this.write(i, false); continue;
        }
        this.hideT[i] += dt;
        if (bl.collapsed || bl.intact < bl.total * 0.5) { if (this.home[i] === b) this.home[i] = -1; this.leave(i, true); this.write(i, false); continue; } // building is coming down
        if (zom[i] === ZOMBIE) {
          // feeding on whoever is in here
          let h = headH[b];
          while (h >= 0 && zom[h] !== HUMAN) h = nextH[h];
          const feed = h >= 0 && rand() < dt * 0.7;
          if (feed && this.game.virus && this.game.virus.immune(h)) this.dieInside(h); // vaccinated: torn apart, but it does not take
          else if (feed) {
            zom[h] = BITTEN; this.knock[h] = 4 + rand() * 5; this.infected++;
            this.game.onBite(this.doorX[h], this.doorZ[h], true);
          } else if (occH[b] === 0 && this.hideT[i] > 4 && rand() < dt * 0.3) { this.leave(i, false); this.alarm[i] = 0; this.hb[i] = -1; }
        } else if (zom[i] === BITTEN) {
          if (this.inc[i] > 0) { this.knock[i] = this.inc[i]; this.inc[i] = 0; } // hid the bite and came in with the others
          this.knock[i] -= dt;
          // the others notice the bite and deal with it before it turns (camps are drilled for this)
          const V = this.game.virus;
          if (V && V.m.tend && resH[b] > 1) V.tendIn(bl, dt); // a bleeding wound: whoever dresses it
          if (resH[b] > 1 && rand() < dt * (bl.sv.camp ? 0.3 : 0.1) * (V ? V.m.notice : 1)) {
            // a doctor can take the arm or leg off before it spreads: sometimes it works
            const SO = this.game.society;
            if (!this.ill[i] && SO && SO.doctorB(bl) && rand() < (V ? V.m.amp : 0.4)) { this.amputate(i, bl); continue; }
            if (V) V.splashIn(bl);
            this.state[i] = DOWN; this.zom[i] = DEAD; this.hb[i] = -1; this.fall[i] = 1; this.kvx[i] = this.kvz[i] = this.kvy[i] = 0;
            this.x[i] = this.doorX[i]; this.z[i] = this.doorZ[i]; this.confine(i);
            this.y[i] = this.game.rubble.get(this.x[i], this.z[i]);
            this.game.stats.mercy++;
            this.write(i, true); continue;
          }
          const a = this.zomAttr.array; a[i] = Math.min(1, a[i] + dt * 0.18);
          if (this.knock[i] <= 0) { this.turn(i); this.state[i] = HIDE; this.hideT[i] = 0; } // turns in there, with the others
        } else {
          if (this.panic[i] > 0) this.panic[i] -= dt;
          const tk = this.task[i];
          if (occZ[b] > 0) {
            // a zombie got in: screaming, some make a run for it
            this.makeNoise(b, this.doorX[i], this.doorZ[i]);
            if (rand() < dt * 0.6) { if (this.home[i] === b) this.home[i] = -1; this.leave(i, true, rand() < 0.5); this.write(i, this.state[i] === DOWN); continue; }
          } else if (tk === T_LOOTING) {
            // searching the place
            this.taskT[i] -= dt;
            if (rand() < dt * 0.004) this.makeNoise(b, this.doorX[i], this.doorZ[i], 22); // knocked something over
            if (this.taskT[i] <= 0) { S.take(i, bl); this.task[i] = T_RETURN; this.leave(i, false); this.write(i, false); continue; }
          } else if (tk === T_SALV && this.chop[i] && this.chop[i].b && b === this.chop[i].b.id) {
            // tearing out doors, shelving, floorboards
            this.taskT[i] -= dt;
            if (rand() < dt * 0.05) this.makeNoise(b, this.doorX[i], this.doorZ[i], 24, true);
            if (this.taskT[i] <= 0) { this.game.groups.salvaged(i, this.chop[i]); this.task[i] = T_RETURN; this.chop[i] = null; this.leave(i, false); this.write(i, false); continue; }
          } else if (tk !== T_NONE && b !== this.travelTarget(i)) {
            // took cover on the way; carry on once it's quiet
            if (this.hideT[i] > 12 && (i & 15) === (this.frame & 15) && !this.zombieNear(this.doorX[i], this.doorZ[i], 20)) {
              this.leave(i, false); this.panic[i] = 0; this.write(i, false); continue;
            }
          } else {
            if (this.home[i] < 0 && alert) this.home[i] = b; // this is home now
            // the more people packed in, the likelier someone makes a sound
            // survivors keep their voices down; organised camps even more so
            const p = (0.0015 + Math.min(0.02, (occH[b] - 1) * 0.0015)) * (this.panic[i] > 0 ? 2 : 1) * (bl.sv.camp ? 0.5 : 1);
            if (rand() < dt * p) this.makeNoise(b, this.doorX[i], this.doorZ[i]);
            // calmed down and nothing outside for a while: venture out
            if (!alert && this.hideT[i] > 25 && (i & 31) === (this.frame & 31) && rand() < 0.06 && !this.zombieNear(this.doorX[i], this.doorZ[i], 22)) {
              this.leave(i, false); this.panic[i] = 0; this.alarm[i] = 0;
            }
          }
        }
        this.write(i, false, 0, false, true);
        continue;
      }
      // ---- knocked down: ballistic, then get up where we landed
      if (this.state[i] === DOWN) {
        this.knock[i] -= dt; this.fall[i] += dt;
        this.kvy[i] -= 18 * dt;
        x[i] += this.kvx[i] * dt; z[i] += this.kvz[i] * dt;
        this.y[i] += this.kvy[i] * dt;
        const g = rub.get(x[i], z[i]);
        if (this.y[i] < g) { this.y[i] = g; this.kvy[i] = 0; this.kvx[i] *= 0.8; this.kvz[i] *= 0.8; }
        vx[i] = 0; vz[i] = 0;
        if (zom[i] === BITTEN) {
          const a = this.zomAttr.array; a[i] = Math.min(1, a[i] + dt * 0.18); this.zomAttr.needsUpdate = true;
          if (this.knock[i] <= 0) {
            if (this.inc[i] > 0) { this.state[i] = WALK; this.panic[i] = this.game.virus && this.game.virus.m.calm ? 0 : 5; a[i] = 0; } // the bite looks like nothing much: up again
            else { zom[i] = LURK; a[i] = 1; } // dead to the world... until someone comes close
          }
        } else if (zom[i] === HUMAN && this.panicking > 6 && (i & 7) === fr) {
          // fallen in a stampede: the crowd runs over them
          let n = 0;
          this.hash.query(x[i], z[i], 0.8, (j) => { if (j !== i && this.zom[j] === HUMAN && this.panic[j] > 0 && this.state[j] === WALK) n++; return false; });
          if (n >= 2) {
            this.knock[i] = Math.max(this.knock[i], 0.8);
            if (rand() < 0.05 * n) {
              this.kill(i, 0, 0, 0); this.game.stats.trampled = (this.game.stats.trampled || 0) + 1;
              if (this.home[i] >= 0 && this.game.groups) this.game.groups.loss(this.home[i], false);
              if (this.game.isVisible(x[i], z[i]) && this.frame - (this.trampleMsg || -1e9) > 1800) { this.trampleMsg = this.frame; this.game.ui.toast('Someone was trampled in the stampede', 'warn'); }
            }
          }
        } else if (zom[i] === LURK) {
          if ((i & 7) === fr && this.humanNear(x[i], z[i], WAKE_R * this.zLurk)) { this.rise(i); this.game.onTurned(x[i], z[i]); }
        } else if (zom[i] !== DEAD && this.knock[i] <= 0) this.state[i] = WALK;
        this.write(i, true);
        continue;
      }
      if (zom[i] === ZOMBIE) {
        // panicking drivers don't stop for the undead
        let hit = null;
        CH.query(x[i], z[i], 4, (k) => {
          const c = cars[k];
          if (!c || c.v < 3.5) return false;
          const ox = x[i] - c.x, oz = z[i] - c.z, s = Math.sin(c.heading), co = Math.cos(c.heading);
          if (Math.abs(ox * s + oz * co) < c.hl + 0.3 && Math.abs(ox * co - oz * s) < c.hw + 0.3) { hit = c; return true; }
          return false;
        });
        if (hit) {
          const s = Math.sin(hit.heading), co = Math.cos(hit.heading);
          this.kill(i, s * hit.v * 0.8 + (rand() - 0.5) * 2, co * hit.v * 0.8 + (rand() - 0.5) * 2, 2 + hit.v * 0.3);
          this.game.onRoadkill(x[i], z[i], hit);
          this.write(i, true);
          continue;
        }
      }
      if (zom[i] === BITTEN && this.inc[i] > 0) {
        // carrying it, and not yet showing it
        this.inc[i] -= dt;
        if (this.inc[i] <= 0) { this.inc[i] = 0; this.state[i] = DOWN; this.fall[i] = 0; this.knock[i] = 1.5; this.write(i, true); continue; }
        if (this.task[i] === T_NONE && alert && (i & 15) === (this.frame & 15)) { const t = S.pickShelter(x[i], z[i]); if (t) { this.task[i] = T_SHELTER; this.dest[i] = t.id; } }
      }
      const isZ = zom[i] === ZOMBIE;
      if (incidents && !isZ && (i & 7) === fr) this.perceive(i);
      if (isZ) {
        if (this.zt[i] > 0) this.zt[i] -= dt;            // feeding
        else if ((i & 7) === fr) this.hunt(i);
        if (this.alarm[i] > 0) this.alarm[i] -= dt;
        const k = this.spec[i];
        if (k && (this.gcd[i] -= dt) <= 0) {
          const t = this.tgt[i];
          if (k === 2 && (t >= 0 || this.alarm[i] > 0)) {
            // Screamer: a shriek that brings everything around
            this.gcd[i] = 9 + rand() * 5;
            this.makeNoise(-1, x[i], z[i], 60, true);
            this.game.onScream(x[i], z[i]);
            this.game.stats.shrieks = (this.game.stats.shrieks || 0) + 1;
          } else if (k === 4 && t >= 0 && zom[t] === HUMAN && this.state[t] !== HIDE) {
            const d = Math.hypot(x[t] - x[i], z[t] - z[i]);
            if (d > 1.4 && d < 8) { this.gcd[i] = 5 + rand() * 3; this.zt[i] = 0.6; this.game.virus.spit(i, t); }
          }
        }
      }
      if (this.panic[i] > 0) { this.panic[i] -= dt; panicking++; }
      else if (this.alarm[i] > 0) { this.alarm[i] -= dt; panicking++; }
      let l = this.link[i];
      let a = this.nodes[l.from], b = this.nodes[l.to];
      let dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const lat = l.cross ? this.lat[i] * 0.45 : this.lat[i];
      let tx = b.x - dz * lat, tz = b.z + dx * lat;
      let ex = tx - x[i], ez = tz - z[i];
      let dist = Math.hypot(ex, ez);
      // ---- reached the waypoint (or walked past it): choose the next link
      if (dist < 0.9 || (ex * dx + ez * dz < 0 && dist < 3)) {
        l = this.link[i] = this.pickNext(i, l.to);
        a = b; b = this.nodes[l.to];
        dx = b.x - a.x; dz = b.z - a.z; len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
        const lt = l.cross ? this.lat[i] * 0.45 : this.lat[i];
        tx = b.x - dz * lt; tz = b.z + dx * lt;
        ex = tx - x[i]; ez = tz - z[i]; dist = Math.hypot(ex, ez) || 1;
        if (l.cross && this.panic[i] <= 0 && !isZ) this.state[i] = WAIT;
      }
      let want;
      if (isZ) {
        const t = this.tgt[i];
        want = this.spd[i] * 0.42; // shamble
        if (this.zt[i] > 0) want = 0;
        else if (t >= 0 && zom[t] === HUMAN) {
          ex = x[t] - x[i]; ez = z[t] - z[i]; dist = Math.hypot(ex, ez) || 1;
          want = this.spd[i];
          if (dist < 0.95 && !this.frozen) {
            if (this.gun[t] > 0 && this.fireAt(t, i, true)) { /* shot it */ }
            else if (this.rescue(t, i)) { this.write(i, true); continue; }
            else this.bite(i, t);
            want = 0;
          }
        } else if (this.carT[i]) {
          const c = this.carT[i];
          ex = c.x - x[i]; ez = c.z - z[i]; dist = Math.hypot(ex, ez) || 1;
          if (!c.alive || c.abandoned || Math.abs(c.v) > 4.5 || dist > 22) this.carT[i] = null;
          else {
            want = this.spd[i] * 0.85;
            // distance to the car's body, not its middle: they press up against doors and bonnet
            const sh = Math.sin(c.heading), ch = Math.cos(c.heading), ox = x[i] - c.x, oz = z[i] - c.z;
            const gap = Math.hypot(Math.max(0, Math.abs(ox * sh + oz * ch) - c.hl), Math.max(0, Math.abs(ox * ch - oz * sh) - c.hw));
            if (gap < 0.55 && !this.frozen) { want = 0; this.hd[i] = Math.atan2(ex, ez); this.bangCar(i, c, dt); }
          }
        } else if (this.alarm[i] > 0) {     // heard something: go and look
          ex = this.fx[i] - x[i]; ez = this.fz[i] - z[i]; dist = Math.hypot(ex, ez) || 1;
          want = this.spd[i] * (this.hb[i] >= 0 ? 0.8 : 0.65);
          if (dist < (this.hb[i] >= 0 ? 2.6 : 1.2) && !this.frozen) {
            const b = this.hb[i];
            // someone is in there and they're making noise: break in
            const heard = this.noiseT[b] > -6 || (b >= 0 && this.siege[i]);
            if (b >= 0 && occH[b] > 0 && heard && !B[b].collapsed && B[b].sv.barricade > 0.01) {
              // boarded up: pound on it until it gives (the racket brings more of them)
              const sv = B[b].sv;
              const sk = this.spec[i];
              // a crowd leaning on the boards pushes harder than each of them alone
              this.poundN[b]++;
              sv.barricade = Math.max(0, sv.barricade - dt * 0.012 * this.zPound * (sk === 1 ? 4 : sk === 6 ? 3 : 1) * (this.buff[i] ? 1.5 : 1) * (1 + 0.07 * Math.min(25, this.poundP[b])) / sv.strength);
              this.alarm[i] = 3; want = 0;
              if (rand() < dt * 0.15) this.makeNoise(b, x[i], z[i], 25, true);
            } else if (b >= 0 && occH[b] > 0 && heard && !B[b].collapsed) {
              // inside: the people there fight back
              // knives and crowbars first: quiet
              if (rand() < Math.min(0.45, resH[b] * 0.05) && this.hit(i)) {
                this.game.stats.melee++;
                if (this.game.virus) this.game.virus.splashIn(B[b]);
                this.write(i, true); continue;
              }
              // it's inside and on top of them: now they shoot, noise or not
              const sv = B[b].sv;
              if (sv.ammo > 0 && resH[b] > 0) {
                const sk = Math.min(0.95, bestSkill[b] + sv.xp);
                const r = this.game.survival.fire(B[b], sk, true);
                if (rand() < 0.3 + 0.55 * sk) { this.kill(i, 0, 0, 0); this.game.stats.shot++; this.makeNoise(b, x[i], z[i], 70, true); this.write(i, true); continue; }
                this.makeNoise(b, x[i], z[i], 70, true);
              }
              this.state[i] = HIDE; this.hideT[i] = 0; this.doorX[i] = x[i]; this.doorZ[i] = z[i]; this.alarm[i] = 0;
              this.game.onBreakIn(x[i], z[i]);
              this.write(i, false, 0, false, true);
              continue;
            } else { this.alarm[i] = 0; this.hb[i] = -1; if (this.siege[i] === 1) this.siege[i] = 0; }
          }
        }
      } else {
      // fleeing from a zombie that is close: run straight away from it, off the paths if needed
      if (this.zombies && this.panic[i] > 0) {
        const ax = x[i] - this.fx[i], az = z[i] - this.fz[i], ad = Math.hypot(ax, az);
        if (ad < 9 && this.nearZombie(i)) { ex = ex / dist + (ax / (ad || 1)) * 2.5; ez = ez / dist + (az / (ad || 1)) * 2.5; dist = Math.hypot(ex, ez) || 1; }
      }
      // armed and cornered: shoot, even though it'll bring more of them
      if (this.gun[i] > 0 && this.panic[i] > 0) {
        if (this.gcd[i] > 0) this.gcd[i] -= dt;
        else if ((i & 3) === (this.frame & 3)) {
          const zz = this.nearestZombie(x[i], z[i], 3.5);
          if (zz >= 0 && (this.stam[i] < 0.35 || Math.hypot(x[zz] - x[i], z[zz] - z[i]) < 2)) this.fireAt(i, zz, false);
        }
      }
      // ---- wait at the kerb for the walk signal
      if (this.panic[i] > 0) {
        // sprinting drains stamina: after ~15 s people slow to a jog
        want = 1.6 + this.spd[i] * 0.7 + 2.2 * this.stam[i];
        this.stam[i] = Math.max(0, this.stam[i] - dt * 0.065);
      } else {
        want = this.alarm[i] > 0 ? this.spd[i] * 1.7 : this.spd[i];
        if (this.stam[i] < 1) this.stam[i] = Math.min(1, this.stam[i] + dt * 0.03);
      }
      if (this.zt[i] > 0) { this.zt[i] -= dt; want = 0; }
      if (alert && this.task[i] === T_NONE && this.panic[i] <= 0 && this.state[i] !== ENTER && (i & 15) === (this.frame & 15) && rand() < 0.07) {
        const t = S.pickShelter(x[i], z[i]);
        if (t) { this.task[i] = T_SHELTER; this.dest[i] = t.id; }
      }
      const tk = this.task[i];
      if (tk === T_CHOP && this.state[i] !== ENTER && this.panic[i] <= 0) {
        // firewood: walk out to the tree, chop it down (loud), carry the logs home
        const p = this.chop[i];
        if (!p || !p.alive) { this.task[i] = T_RETURN; this.chop[i] = null; }
        else {
          const cx = p.x - x[i], cz = p.z - z[i], dd = Math.hypot(cx, cz);
          want = this.spd[i] * 1.25;
          if (dd < 30) { ex = cx; ez = cz; dist = dd || 1; }
          if (dd < 1.5) {
            want = 0; this.chopT[i] += dt;
            if (rand() < dt * 0.5) {
              this.makeNoise(-1, x[i], z[i], 34, true); // every swing carries
              if (this.game.isVisible(p.x, p.z)) this.game.fx.chips(new THREE.Vector3(p.x, p.y + 0.8, p.z), 0x9a7650, 2, 3);
            }
            if (this.chopT[i] > 10) {
              p.chopped = true;
              this.game.props.knock(p, { x: x[i], z: z[i] }, 2);
              this.carryWd[i] = 6 + rand() * 4; this.task[i] = T_RETURN; this.chop[i] = null;
            }
          }
        }
      } else if ((tk === T_SALV || tk === T_BUILD) && this.state[i] !== ENTER && this.panic[i] <= 0) {
        // group work: fetch material, or work on the wall
        const t = this.chop[i], GR = this.game.groups;
        if (!t) { this.task[i] = T_RETURN; }
        else {
          const cx = t.x - x[i], cz = t.z - z[i], dd = Math.hypot(cx, cz);
          want = this.spd[i] * (t.kind === 'raid' || t.kind === 'aid' ? 1.6 : 1.2);
          if (dd < 30) { ex = cx; ez = cz; dist = dd || 1; }
          if (tk === T_SALV && t.b && dd < 30) {
            // stripping a building: go in through the door like a looter
            if (t.b.collapsed && !t.b.sv.stoneInit) { this.task[i] = T_RETURN; this.chop[i] = null; }
            else if (!t.b.collapsed) { this.state[i] = ENTER; this.hb[i] = t.b.id; this.doorX[i] = t.x; this.doorZ[i] = t.z; occH[t.b.id]++; }
          }
          if (this.state[i] !== ENTER && dd < (tk === T_BUILD ? 1.3 : 1.6)) {
            want = 0;
            if (tk === T_BUILD) {
              { const s = t.comp.city && !t.comp.yard ? 1 : -1; this.hd[i] = Math.atan2(-t.seg.nx * s, -t.seg.nz * s); }
              if (!GR.workAt(i, t, dt)) { this.task[i] = T_RETURN; this.chop[i] = null; }
            } else {
              this.chopT[i] += dt;
              GR.salvaging(i, t, dt);
              if (this.chopT[i] > t.work) { GR.salvaged(i, t); this.task[i] = T_RETURN; this.chop[i] = null; }
            }
          }
        }
      } else if (tk && tk !== T_LOOTING && this.state[i] !== ENTER && this.panic[i] <= 0) {
        // errand: brisk and quiet; last stretch straight to the door
        want = this.spd[i] * 1.25;
        const tb = B[this.travelTarget(i)];
        if (!tb || tb.collapsed || (tk === T_SHELTER && occH[tb.id] >= tb.sv.cap)) { this.task[i] = T_NONE; if (tk === T_RETURN) this.home[i] = -1; }
        else {
          const d = tb.sv.door, dd = Math.hypot(d.x - x[i], d.z - z[i]);
          if (dd < 30) { this.state[i] = ENTER; this.hb[i] = tb.id; this.doorX[i] = d.x; this.doorZ[i] = d.z; occH[tb.id]++; }
        }
      }
      if (this.state[i] === ENTER) {
        ex = this.doorX[i] - x[i]; ez = this.doorZ[i] - z[i]; dist = Math.hypot(ex, ez) || 1;
        if (dist < 0.7) {
          if (B[this.hb[i]].collapsed) { this.state[i] = WALK; this.hb[i] = -1; }
          else if (this.doorT[this.hb[i]] > 0) want = 0.3; // one at a time through the door: the rest jam up behind
          else {
            this.doorT[this.hb[i]] = this.panic[i] > 0 ? 0.45 : 0.25; this.state[i] = HIDE; this.hideT[i] = 0; this.arrived(i); this.write(i, false, 0, false, true); continue; }
        }
      }
      if (this.state[i] === WAIT) {
        if (this.panic[i] > 0 || tr.pedOk(l.inter, l.axis)) this.state[i] = WALK;
        else want = 0;
      }
      }
      const pan = this.panic[i] > 0;
      want *= isZ ? this.zCold * this.zSpeed * (this.buff[i] ? 1.25 : 1) : this.snowF; // the cold stiffens the dead; snow slows the living
      let dsx = (ex / dist) * want, dsz = (ez / dist) * want;
      // ---- personal space (separation) and slowing behind slower walkers
      let sx = 0, sz = 0, crowd = 0;
      const xi = x[i], zi = z[i];
      const calm = this.panic[i] <= 0;
      for (let cj = -1; cj <= 1; cj++) for (let ci = -1; ci <= 1; ci++) {
        const c = H.cellOf(xi + ci * 2, zi + cj * 2); if (c < 0) continue;
        for (let j = H.head[c]; j !== -1; j = H.next[j]) {
          if (j === i) continue;
          const ox = xi - x[j], oz = zi - z[j];
          const d2 = ox * ox + oz * oz;
          if (d2 > PERSONAL * PERSONAL || d2 < 1e-6) continue;
          const d = Math.sqrt(d2), f = (PERSONAL - d) / d * (pan ? 1.2 : 2.4); // panicking people push
          if (d < 0.6) crowd++;
          // panic is contagious: seeing someone run makes you run (weaker each hop)
          if (calm && !isZ && this.panic[j] > 2.5 && !zom[j] && rand() < dt * 2) {
            this.panic[i] = this.panic[j] * 0.6; this.fx[i] = this.fx[j]; this.fz[i] = this.fz[j];
            this.turnAway(i, this.fx[i], this.fz[i]);
          }
          sx += ox * f; sz += oz * f;
          // someone right in front: don't push through them
          if (-(ox * dsx + oz * dsz) > 0 && d < 0.55) { dsx *= 0.6; dsz *= 0.6; }
        }
      }
      // stampede: running in a dense crowd, people trip and fall
      if (pan && crowd >= 3 && rand() < dt * 0.8 && this.state[i] !== ENTER) {
        this.state[i] = DOWN; this.knock[i] = 1.4 + rand(); this.fall[i] = 0;
        this.kvx[i] = vx[i] * 0.5; this.kvz[i] = vz[i] * 0.5; this.kvy[i] = 1;
        continue;
      }
      vx[i] += (dsx + sx - vx[i]) * blend;
      vz[i] += (dsz + sz - vz[i]) * blend;
      const sp = Math.hypot(vx[i], vz[i]);
      const maxs = want + 1.2;
      if (sp > maxs) { vx[i] *= maxs / sp; vz[i] *= maxs / sp; }
      const px = x[i], pz = z[i];
      x[i] += vx[i] * dt; z[i] += vz[i] * dt;
      // the dead can't walk through a compound wall: they pound on it
      if (isZ && GW && GW.comps.length && this.spec[i] !== 6) { // a Climber goes over
        const seg = GW.blockZ(i, px, pz, x[i], z[i], dt);
        if (seg) { x[i] = px; z[i] = pz; vx[i] *= -0.2; vz[i] *= -0.2; GW.pound(seg, i, dt); }
      }
      if (this.zombies && this.state[i] !== ENTER && !(isZ && this.hb[i] >= 0 && this.alarm[i] > 0) && !(this.task[i] === T_BUILD && this.chop[i] && this.chop[i].yard)) this.confine(i, false);
      // ---- facing: walk direction, or towards the road while waiting
      const th = sp > 0.2 ? Math.atan2(vx[i], vz[i]) : (this.state[i] === WAIT ? Math.atan2(dx, dz) : this.hd[i]);
      let dh = th - this.hd[i];
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      this.hd[i] += dh * Math.min(1, dt * 8);
      this.ph[i] += dt * sp * 4.5;
      this.y[i] = rub.get(x[i], z[i]);
      this.write(i, false, sp, isZ);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.gaitAttr.needsUpdate = true;
    this.panicking = panicking;
  }

  /** keep agents on streets and sidewalks (off-path running must not cut through buildings) */
  confine(i, snap = true) {
    const lim = CITY_HALF + BAND;
    if (Math.abs(this.x[i]) > lim || Math.abs(this.z[i]) > lim) return; // open country: no city lots to cut through
    const x = Math.max(-lim, Math.min(lim, this.x[i])), z = Math.max(-lim, Math.min(lim, this.z[i]));
    const ux = x - (Math.round((x + CITY_HALF) / SPACING) * SPACING - CITY_HALF);
    const uz = z - (Math.round((z + CITY_HALF) / SPACING) * SPACING - CITY_HALF);
    let nx = x, nz = z;
    if (Math.abs(ux) > BAND && Math.abs(uz) > BAND) {
      // inside a lot: push out to the nearer street
      if (Math.abs(ux) - BAND < Math.abs(uz) - BAND) { nx = x - ux + Math.sign(ux) * BAND; this.vx[i] *= 0.3; }
      else { nz = z - uz + Math.sign(uz) * BAND; this.vz[i] *= 0.3; }
    }
    if (!snap) {
      // walk back out of a lot instead of popping out (max 0.15 m per frame)
      const dx = nx - this.x[i], dz = nz - this.z[i], d = Math.hypot(dx, dz);
      if (d > 0.15) { nx = this.x[i] + dx / d * 0.15; nz = this.z[i] + dz / d * 0.15; }
    }
    this.x[i] = nx; this.z[i] = nz;
  }

  /** reached the door of building hb[i] */
  arrived(i) {
    const b = this.hb[i], tk = this.task[i], S = this.game.survival, bl = this.game.buildings.list[b];
    if (tk === T_LOOT && b === this.dest[i]) { this.task[i] = T_LOOTING; this.taskT[i] = bl.type === 'Boathouse' ? 30 + rand() * 25 : 8 + rand() * 10; } // fishing takes patience
    else if (tk === T_CHOP && b === this.home[i]) { S.deposit(i, bl); this.task[i] = T_NONE; this.chop[i] = null; }
    else if (tk === T_RETURN && b === this.home[i]) { S.deposit(i, bl); this.task[i] = T_NONE; }
    else if (tk === T_SHELTER && b === this.dest[i]) { this.task[i] = T_NONE; this.home[i] = b; S.deposit(i, bl); }
    else if ((tk === T_SALV || tk === T_BUILD) && b === this.home[i]) { S.deposit(i, bl); this.task[i] = T_NONE; this.chop[i] = null; }
    else if (tk === T_SALV && this.chop[i] && this.chop[i].b && b === this.chop[i].b.id) { this.taskT[i] = this.chop[i].work; if (this.chop[i].deal) this.game.society.reach(i, this.chop[i]); }
    else if (tk === T_NONE && S && S.alert && this.home[i] < 0) this.home[i] = b;
  }

  humanNear(x, z, r) {
    return this.hash.query(x, z, r, (j) => this.zom[j] === HUMAN && this.state[j] !== DOWN && Math.hypot(this.x[j] - x, this.z[j] - z) < r);
  }
  zombieNear(x, z, r) {
    return this.hash.query(x, z, r, (j) => this.zom[j] === ZOMBIE && Math.hypot(this.x[j] - x, this.z[j] - z) < r);
  }
  nearZombie(i) {
    return this.hash.query(this.x[i], this.z[i], 9, (j) => this.zom[j] === ZOMBIE && Math.hypot(this.x[j] - this.x[i], this.z[j] - this.z[i]) < 9);
  }

  /** the look and the gait of the dead follow the strain's mutations */
  strainLook() {
    const V = this.game.virus, o = V.on ? V.owned : new Set(), n = (...ids) => ids.reduce((a, id) => a + (o.has(id) ? 1 : 0), 0);
    this.lookN = o.size;
    const rot = Math.max(0.35, 1 - 0.22 * n('hidden', 'hidden2', 'calm', 'incub3'));          // stealth: they still look like people
    const blood = Math.max(0.12, 0.6 - 0.07 * n('jaw', 'jaw2', 'scratch', 'scratch2', 'blood', 'blood2', 'blood3', 'tend', 'corpse', 'corpse2'));
    const glow = 1 + 0.7 * n('night') + 0.35 * n('sight', 'ears', 'ears2') + 0.3 * n('quiet2') * 0;
    STRAIN.value.set(rot, blood, glow, n('fire') ? 0.45 : 0);
    // resistance: dark blue veins under the skin; cold resistance: frost
    const r = n('resist', 'resist2', 'resist3', 'antigen', 'antigen2', 'antigen3');
    VEIN.value.set(-0.04 * r + 0.1 * n('cold'), -0.03 * r + 0.12 * n('cold'), 0.05 * r + 0.16 * n('cold'));
    // the dead tree: sprinters lean into a run, hardened bodies are bigger, the battering ones stoop lower
    this.zLean = 0.28 + 0.1 * n('fast') + 0.08 * n('fast2') + 0.1 * n('fast3') + 0.06 * n('pound', 'pound2');
    this.zBulk = 1 + 0.06 * n('tough') + 0.06 * n('tough2') + 0.03 * n('pound2');
    this.zGait = 1 + 0.4 * n('fast') + 0.3 * n('fast2') + 0.4 * n('fast3');
  }

  write(i, down, sp = 0, zombie = false, hidden = false) {
    if (hidden) { this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0)); return; }
    const ph = this.ph[i];
    const moving = Math.min(1, sp);
    const bob = down ? 0 : Math.abs(Math.sin(ph)) * 0.07 * moving;
    if (down) _e.set(-Math.PI / 2 * Math.min(1, this.fall[i] * 3), this.hd[i], 0, 'YXZ');
    else if (zombie) { const gp = ph * 0.5 * (this.zGait || 1); _e.set(this.zLean || 0.28, this.hd[i] + Math.sin(gp) * 0.18, Math.sin(gp) * 0.12, 'YXZ'); } // hunched, lurching
    else _e.set(0, this.hd[i] + Math.sin(ph) * 0.08 * moving, Math.sin(ph) * 0.05 * moving, 'YXZ');
    _q.setFromEuler(_e);
    const k = this.spec[i];
    _m.compose(_v.set(this.x[i], this.y[i] + bob + (down ? 0.15 : 0), this.z[i]), _q, _s.setScalar(this.sc[i] * (k ? SPECIALS[k].scale : zombie ? this.zBulk || 1 : 1)));
    this.mesh.setMatrixAt(i, _m);
    this.gaitAttr.setXY(i, zombie ? ph * 0.5 * (this.zGait || 1) : ph, down ? -1 : moving * (zombie ? 0.6 : 1));
  }
}
