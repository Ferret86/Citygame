import * as THREE from 'three';
import { WORLD_HALF } from '../config.js';
import { PartBuilder, tintMaterial, DirtyRanges } from '../util/geometry.js';
import { Body } from './physics.js';
import { SITES } from '../world/outskirts.js';
import { rand } from '../util/rng.js';

const GY = -0.06;
const N_TANKS = 4, N_HELI = 7; // two army helicopters, the rest come in from outside
const TANK_FUEL = 1200, TANK_HE = 40, TANK_MG = 3000;
const HELI_FUEL = 1800, HELI_AMMO = 1500, HELI_CRUISE = 95;
const OLIVE = 0x5b6440;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _e = new THREE.Euler();
const Y = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function hullGeometry() {
  const b = new PartBuilder();
  for (const sd of [-1, 1]) {
    b.box(0.72, 1.05, 7.7, sd * 1.62, 0.55, 0, { color: 0x24261f });                      // track
    b.box(0.08, 0.5, 6.6, sd * 2.0, 0.95, 0.1, { color: 0xffffff, paint: 1 });             // side skirt
    for (let k = 0; k < 7; k++) b.add(new THREE.CylinderGeometry(0.36, 0.36, 0.2, 10), { color: 0x2f3128, pos: [sd * 1.62, 0.42, -2.9 + k * 0.97], rot: [0, 0, Math.PI / 2] });
  }
  b.box(2.6, 0.9, 7.0, 0, 1.05, -0.1, { color: 0xffffff, paint: 1 });                     // hull
  b.box(2.6, 0.5, 1.3, 0, 1.28, 3.55, { color: 0xffffff, paint: 1, rot: [-0.55, 0, 0] });   // glacis
  b.box(3.3, 0.1, 6.4, 0, 1.52, -0.2, { color: 0xffffff, paint: 1 });                     // track guards
  b.box(1.8, 0.35, 1.6, 0, 1.68, -2.8, { color: 0x3a3f2c });                              // engine deck
  b.box(0.8, 0.5, 0.5, -0.9, 1.3, -3.65, { color: 0x1d1f1a });                            // exhausts
  return b.build();
}
function turretGeometry() {
  const b = new PartBuilder();
  b.box(2.5, 0.85, 3.3, 0, 0.42, -0.2, { color: 0xffffff, paint: 1 });
  b.box(1.9, 0.6, 0.9, 0, 0.4, 1.75, { color: 0xffffff, paint: 1, rot: [0.2, 0, 0] });      // mantlet
  b.box(0.95, 0.5, 1.2, 0, 0.45, -2.25, { color: 0x4b5236 });                             // bustle
  b.add(new THREE.CylinderGeometry(0.11, 0.13, 5.2, 10), { color: 0x353a29, pos: [0, 0.45, 4.6], rot: [Math.PI / 2, 0, 0] }); // gun
  b.add(new THREE.CylinderGeometry(0.2, 0.2, 0.7, 10), { color: 0x2f3324, pos: [0, 0.45, 4.3], rot: [Math.PI / 2, 0, 0] });  // fume extractor
  b.add(new THREE.CylinderGeometry(0.32, 0.32, 0.3, 10), { color: 0x3c4230, pos: [0.6, 1.0, -0.4] });                       // commander's cupola
  b.box(0.08, 0.1, 0.9, 0.6, 1.25, 0.1, { color: 0x1c1d1a });                             // MG
  b.box(0.04, 1.2, 0.04, -0.9, 1.4, -1.3, { color: 0x1c1d1a });                           // antenna
  return b.build();
}
function heliGeometry() {
  const b = new PartBuilder();
  b.box(2.1, 2.0, 5.4, 0, 1.9, 0.3, { color: 0xffffff, paint: 1 });                       // cabin
  b.box(1.9, 1.5, 1.6, 0, 1.75, 3.5, { color: 0xffffff, paint: 1 });                      // nose
  b.box(1.95, 0.9, 1.4, 0, 2.15, 3.55, { color: 0x24303c });                              // cockpit glass
  for (const sd of [-1, 1]) b.box(0.05, 0.8, 1.8, sd * 1.06, 2.2, 0.6, { color: 0x24303c }); // door windows
  b.box(1.4, 0.8, 2.4, 0, 3.15, -0.2, { color: 0x4b5236 });                               // engines
  b.box(0.55, 0.65, 6.6, 0, 2.55, -5.4, { color: 0xffffff, paint: 1 });                   // tail boom
  b.box(0.18, 1.8, 1.2, 0, 3.4, -8.4, { color: 0xffffff, paint: 1 });                     // fin
  b.box(2.4, 0.12, 0.7, 0, 2.6, -7.9, { color: 0xffffff, paint: 1 });                     // stabiliser
  for (const sd of [-1, 1]) {
    b.box(0.12, 0.12, 4.2, sd * 1.25, 0.12, 0.4, { color: 0x2a2c27 });                    // skids
    b.box(0.1, 0.8, 0.1, sd * 1.15, 0.5, 1.6, { color: 0x2a2c27 });
    b.box(0.1, 0.8, 0.1, sd * 1.15, 0.5, -0.8, { color: 0x2a2c27 });
  }
  b.add(new THREE.CylinderGeometry(0.22, 0.22, 0.5, 8), { color: 0x2a2c27, pos: [0, 3.75, -0.2] }); // mast
  return b.build();
}
function rotorGeometry() {
  const b = new PartBuilder();
  for (let k = 0; k < 4; k++) b.box(0.42, 0.05, 7.6, 0, 0, 3.8, { color: 0x1f201d, rot: [0, (k * Math.PI) / 2, 0] });
  // blades as a faint blurred disc when spinning
  return b.build();
}
function tailRotorGeometry() {
  const b = new PartBuilder();
  b.box(0.06, 2.4, 0.24, 0, 0, 0, { color: 0x1f201d });
  b.box(0.06, 0.24, 2.4, 0, 0, 0, { color: 0x1f201d });
  return b.build();
}

/**
 * Armour and air support for the army, once its camp is up.
 *
 * Main battle tanks (stage 3 of the camp) drive in on the south road. Each
 * carries 1,200 litres of diesel (about 4 l per km plus idling), 40 HE rounds
 * for the main gun and 3,000 rounds for the co-axial machine gun. They go
 * where the dead press hardest on the cordon, drive over cars and through
 * hedges, and only fire the main gun at a crowd of the dead with nobody
 * living near it. Blasts damage them; a knocked-out tank cooks off.
 *
 * A utility helicopter (stage 4, the helipad) flies ammunition out to
 * roadblocks that are running short and patrols over the worst of the
 * outbreak with a door gunner, a searchlight at night. It burns about
 * 0.45 l/s; low on fuel it goes back to the pad to refuel from the camp's
 * stock, and with none left it stays grounded. A blast near it or an empty
 * tank in the air brings it down.
 */
export class Armor {
  constructor(game) { this.game = game; }

  build(scene) {
    const mat = tintMaterial({ roughness: 0.75, metalness: 0.1, snow: 0.3 });
    const mk = (geo, n) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const cnt = geo.attributes.position.count;
      if (!geo.attributes.aPaint) geo.setAttribute('aPaint', new THREE.Float32BufferAttribute(new Float32Array(cnt).fill(0), 1));
      m.tint = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      geo.setAttribute('aTint', m.tint);
      m.dirty = new DirtyRanges(m.instanceMatrix, 16, 4);
      for (let i = 0; i < n; i++) m.setMatrixAt(i, _m.makeScale(0, 0, 0));
      scene.add(m); return m;
    };
    this.hull = mk(hullGeometry(), N_TANKS);
    this.turret = mk(turretGeometry(), N_TANKS);
    this.heli = mk(heliGeometry(), N_HELI);
    this.rotor = mk(rotorGeometry(), N_HELI);
    this.tail = mk(tailRotorGeometry(), N_HELI);
    // the spinning rotor shows as a faint disc
    this.disc = new THREE.InstancedMesh(new THREE.CircleGeometry(7.6, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.18, depthWrite: false }), N_HELI);
    this.disc.frustumCulled = false; scene.add(this.disc);
    this.reset();
  }

  reset() {
    this.tanks = []; this.helis = []; this.time = 0; this.thinkT = 0; this.talk = {};
    this.tanksDue = false; this.heliDue = false;
    for (const M of [this.hull, this.turret, this.heli, this.rotor, this.tail]) {
      for (let i = 0; i < M.count; i++) { M.setMatrixAt(i, _m.makeScale(0, 0, 0)); M.tint.setXYZ(i, 1, 1, 1); }
      M.instanceMatrix.needsUpdate = true; M.tint.needsUpdate = true;
    }
    for (let i = 0; i < N_HELI; i++) this.disc.setMatrixAt(i, _m.makeScale(0, 0, 0));
    this.disc.instanceMatrix.needsUpdate = true;
  }

  say(key, text, every = 60, toast = false, kind) {
    const t = this.talk[key];
    if (t !== undefined && this.time - t < every) return;
    this.talk[key] = this.time;
    this.game.ui.radio('army', text, toast, kind);
  }
  ground(x, z) { return Math.max(GY, this.game.rubble.get(x, z) || 0); }

  // ------------------------------------------------------------ tanks
  spawnTank(k) {
    const C = SITES.camp, i = this.tanks.length;
    if (i >= N_TANKS) return;
    const c = new THREE.Color(OLIVE).multiplyScalar(0.95 + rand() * 0.1);
    for (const M of [this.hull, this.turret]) { M.tint.setXYZ(i, c.r, c.g, c.b); M.tint.needsUpdate = true; }
    const t = { i, x: C.road + 3, z: WORLD_HALF - 20 - k * 16, h: Math.PI, ty: Math.PI, tyGoal: Math.PI, fuel: TANK_FUEL * 0.8, he: TANK_HE, mg: TANK_MG, hp: 100,
      alive: true, st: 'walk', path: [], job: 'camp', cd: 5, mgcd: 0, v: 0, name: ['Anvil', 'Bastion', 'Citadel', 'Dagger'][i] };
    this.tanks.push(t);
    this.game.military.walkTo(t, (C.x0 + C.x1) / 2 - 10, C.gate + (k ? 9 : -9), 3);
  }

  /** where a tank is needed most: the roadblock with the most of the dead around it */
  tankJobs() {
    const M = this.game.military, P = this.game.peds;
    const free = this.tanks.filter((t) => t.alive && t.fuel > TANK_FUEL * 0.25 && t.job !== 'refuel');
    if (!free.length) return;
    const ranked = M.blocks.filter((b) => b.stage > 0).map((b) => ({ b, n: P.countZombies(b.x, b.z, 220) })).sort((a, b) => b.n - a.n);
    for (const t of free) {
      const want = ranked.find((r) => r.n > 0 && !this.tanks.some((o) => o !== t && o.alive && o.job === r.b));
      if (want && t.job !== want.b && (t.job === 'camp' || P.countZombies(t.x, t.z, 200) === 0)) {
        t.job = want.b;
        const p = M.local(want.b, -26, (t.i % 2 ? 1 : -1) * 9);
        M.walkTo(t, p.x, p.z, 3);
        this.say('tank' + t.i, `Tank ${t.name} moving up to the ${want.b.name} roadblock`, 120);
      }
    }
  }

  stepTank(t, dt) {
    const G = this.game, P = G.peds, M = G.military, C = SITES.camp;
    if (!t.alive) return;
    // driving: follow the path, run over whatever is in the way
    if (t.st === 'walk' && t.fuel > 0) {
      const q = t.path[0];
      const dx = q.x - t.x, dz = q.z - t.z, d = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz);
      let dh = ((want - t.h + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      t.h += Math.max(-dt * 0.9, Math.min(dt * 0.9, dh));
      const vmax = Math.abs(dh) > 0.6 ? 2 : G.traffic.gKind(t.x, t.z) === 1 ? 13 : 8;
      t.v += Math.max(-dt * 4, Math.min(dt * 2.2, vmax - t.v));
      const step = Math.min(d, t.v * dt);
      t.x += Math.sin(t.h) * step; t.z += Math.cos(t.h) * step;
      t.fuel -= step * 0.004;
      if (d < 2.5) { t.path.shift(); if (!t.path.length) { t.st = 'hold'; t.v = 0; if (t.job && t.job !== 'camp' && t.job !== 'refuel') t.tyGoal = M.outH(t.job) + Math.PI; } }
      if ((t.crushT = (t.crushT || 0) - dt) <= 0) {
        t.crushT = 0.15;
        const fx = t.x + Math.sin(t.h) * 3.5, fz = t.z + Math.cos(t.h) * 3.5;
        for (const c of G.traffic.cars.concat(G.traffic.parked)) if (c.alive && !c.prio && Math.abs(c.x - fx) < 3 && Math.abs(c.z - fz) < 3) { G.traffic.wreck(c, { x: t.x, z: t.z }, 2); G.stats.crushed = (G.stats.crushed || 0) + 1; }
        G.props.query(fx, fz, 2.5, (p) => { if (p.alive && p.kind !== 'lamp') G.props.knock(p, _v.set(t.x, 0, t.z), 3); });
        for (let i = 0; i < P.count; i++) if (P.zom[i] !== 3 && Math.abs(P.x[i] - fx) < 2.2 && Math.abs(P.z[i] - fz) < 2.2) P.kill(i, Math.sin(t.h) * 3, Math.cos(t.h) * 3, 1);
        if (t.v > 4 && rand() < 0.5) G.fx.dust(_v.set(t.x - Math.sin(t.h) * 3, 0.5, t.z - Math.cos(t.h) * 3), 0.8, 1);
      }
    } else t.v = 0;
    t.fuel -= dt * 0.015;
    if (t.fuel <= 0 && !t.dry) { t.dry = true; t.fuel = 0; this.say('dry' + t.i, `Tank ${t.name} is out of fuel and immobile`, 999, false, 'warn'); }
    // refuel at the camp when low
    if (!t.dry && t.fuel < TANK_FUEL * 0.25 && t.job !== 'refuel') { t.job = 'refuel'; M.walkTo(t, C.x1 - 16, C.z1 - 14, 3); this.say('fuel' + t.i, `Tank ${t.name} heading back to refuel`, 120); }
    if (t.job === 'refuel' && t.st === 'hold') {
      const l = Math.min(TANK_FUEL - t.fuel, M.camp.fuel);
      t.fuel += l; M.camp.fuel -= l;
      const a = Math.min(TANK_HE - t.he, 10); t.he += a;
      t.job = 'camp';
      if (t.fuel < TANK_FUEL * 0.3) this.say('campdry', 'The camp has no diesel left for the tanks', 300, false, 'warn');
    }
    // turret: track the target, else look where the hull points
    let dy = ((t.tyGoal - t.ty + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    t.ty += Math.max(-dt * 0.8, Math.min(dt * 0.8, dy));
    t.cd -= dt; t.mgcd -= dt;
    if ((t.scan = (t.scan || 0) - dt) > 0) return;
    t.scan = 0.3;
    // co-axial machine gun at the nearest of the dead
    const z = P.nearestZombie(t.x, t.z, 70);
    if (z >= 0) {
      t.tyGoal = Math.atan2(P.x[z] - t.x, P.z[z] - t.z);
      if (t.mgcd <= 0 && t.mg > 0 && Math.abs(dy) < 0.15) {
        t.mgcd = 0.25; t.mg -= 6; G.stats.rounds += 6;
        const d = Math.hypot(P.x[z] - t.x, P.z[z] - t.z), hit = rand() < 0.8 - d / 200;
        G.onPersonShot(t.x + Math.sin(t.ty) * 2, t.z + Math.cos(t.ty) * 2, P.x[z], P.z[z], hit);
        P.makeNoise(-1, t.x, t.z, 90, true);
        if (hit) P.shoot(z, t.x, t.z);
      }
    }
    // main gun: a crowd of the dead, nobody alive near it
    if (t.cd <= 0 && t.he > 0) {
      let best = -1, bn = 5;
      for (let k = 0; k < 40; k++) {
        const j = (rand() * P.count) | 0;
        if (P.zom[j] !== 2) continue;
        const d = Math.hypot(P.x[j] - t.x, P.z[j] - t.z);
        if (d < 30 || d > 170) continue;
        const n = P.countZombies(P.x[j], P.z[j], 9);
        if (n > bn && !P.humanNear(P.x[j], P.z[j], 14) && !M.soldiers.some((q) => q && q.alive && Math.hypot(q.x - P.x[j], q.z - P.z[j]) < 16)) { bn = n; best = j; }
      }
      if (best >= 0) this.fireGun(t, P.x[best], P.z[best]);
      else t.cd = 2;
    }
  }

  fireGun(t, x, z) {
    const G = this.game;
    t.ty = t.tyGoal = Math.atan2(x - t.x, z - t.z);
    t.he--; t.cd = 7 + rand() * 4;
    const mx = t.x + Math.sin(t.ty) * 7.2, mz = t.z + Math.cos(t.ty) * 7.2, y = this.ground(t.x, t.z) + 2.5;
    G.fx.explosion(V(mx, y, mz), 1.2);
    G.fx.dust(V(t.x, 0.5, t.z), 2.5, 3);
    G.audio.explosion(3, G.camDist({ x: t.x, z: t.z }));
    G.rig.addShake(0.25 * Math.max(0, 1 - G.camDist({ x: t.x, z: t.z }) / 250));
    // the shell arrives a moment later
    const d = Math.hypot(x - t.x, z - t.z);
    G.timers.push({ t: d / 1500 + 0.05, fn: () => G.explode(V(x, this.ground(x, z) + 0.8, z), 5, 14) });
    this.say('gun' + t.i, `Tank ${t.name} firing on a crowd of the dead`, 90);
  }

  damageTank(t, dmg) {
    if (!t.alive) return;
    t.hp -= dmg;
    if (t.hp > 0) return;
    const G = this.game;
    t.alive = false;
    this.say('kill' + t.i, `Tank ${t.name} has been knocked out`, 999, true, 'bad');
    for (const M of [this.hull, this.turret]) { M.tint.setXYZ(t.i, 0.08, 0.075, 0.07); M.tint.needsUpdate = true; }
    // the ammunition cooks off and throws the turret
    G.timers.push({ t: 0.6, fn: () => {
      G.explode(V(t.x, this.ground(t.x, t.z) + 2, t.z), 6, 16, { noCrater: false });
      _q.setFromAxisAngle(Y, t.ty);
      const b = new Body({ mesh: this.turret, idx: t.i, dirty: this.turret.dirty, pos: V(t.x, this.ground(t.x, t.z) + 2.4, t.z), quat: _q, scale: V(1, 1, 1), half: V(1.3, 0.5, 1.8),
        vel: V((rand() - 0.5) * 5, 14, (rand() - 0.5) * 5), ang: V(rand() * 2, rand(), rand() * 2), kind: 'debris', maxAge: 10 });
      t.turretBody = b; G.physics.add(b);
      G.fx.fireAt(V(t.x, this.ground(t.x, t.z) + 1.5, t.z), 60, 1.2);
    } });
  }

  // ------------------------------------------------------------ helicopter
  spawnHeli() {
    const i = this.helis.length;
    if (i >= N_HELI) return;
    const C = SITES.camp, c = new THREE.Color(0x5d6644);
    for (const M of [this.heli]) { M.tint.setXYZ(i, c.r, c.g, c.b); M.tint.needsUpdate = true; }
    const pad = { x: C.x1 - 11, z: C.z0 + 13 };
    const h = { i, x: C.road, y: 90, z: WORLD_HALF - 5, h: Math.PI, pitch: 0, roll: 0, vx: 0, vz: 0, fuel: HELI_FUEL * 0.6, ammo: HELI_AMMO, cargo: 0, alive: true, crash: false,
      st: 'fly', tgt: { x: pad.x, z: pad.z, land: true }, pad, rot: 0, rpm: 1, t: 0, call: 'Eagle ' + (i + 1), job: 'home' };
    this.helis.push(h);
    this.say('heli' + i, `${h.call} inbound to the camp`, 999, true);
  }

  heliJob(h) {
    const G = this.game, M = G.military, P = G.peds;
    if (h.fuel < HELI_FUEL * 0.45) { const l = Math.min(HELI_FUEL - h.fuel, M.camp.fuel); h.fuel += l; M.camp.fuel -= l; }
    if (h.fuel < HELI_FUEL * 0.35) { this.say('hdry' + h.i, `${h.call} is grounded: no fuel at the camp`, 300, false, 'warn'); return; }
    if (h.ammo < HELI_AMMO * 0.5 && M.camp.ammo > 300) { const l = Math.min(HELI_AMMO - h.ammo, M.camp.ammo - 200); h.ammo += l; M.camp.ammo -= l; }
    // ammunition out to a roadblock that's running short
    const short = M.blocks.filter((b) => b.stage >= 2 && b.ammo < 200 && !b.airlift).sort((a, b) => a.ammo - b.ammo)[0];
    if (short && M.camp.ammo > 800) {
      const n = 600; M.camp.ammo -= n; h.cargo = n; short.airlift = h;
      const p = M.local(short, -34, 22);
      h.job = short; h.st = 'up'; h.tgt = { x: p.x, z: p.z, land: true };
      this.say('lift' + short.id, `${h.call} flying ammunition out to the ${short.name} roadblock`, 120);
      return;
    }
    // patrol over the worst of the outbreak
    let best = -1, bn = 7;
    for (let k = 0; k < 60; k++) {
      const j = (rand() * P.count) | 0; if (P.zom[j] !== 2) continue;
      const n = P.countZombies(P.x[j], P.z[j], 40); if (n > bn) { bn = n; best = j; }
    }
    if (best >= 0) {
      h.job = 'patrol'; h.st = 'up'; h.until = h.t + 70;
      h.tgt = { x: P.x[best], z: P.z[best], land: false, orbit: true };
      this.say('pat' + h.i, `${h.call} on patrol over the outbreak`, 150);
    }
  }

  stepHeli(h, dt) {
    const G = this.game, P = G.peds;
    if (!h.alive) return;
    h.t += dt;
    const gy = this.ground(h.x, h.z);
    if (h.crash) {
      // autorotation gone wrong: spinning down, trailing smoke
      h.vy -= 9.8 * dt * 0.6; h.y += h.vy * dt; h.x += h.vx * dt; h.z += h.vz * dt; h.h += dt * 2.6; h.roll += dt * 0.4;
      if (rand() < dt * 30) { const g = 0.12; G.fx.smoke.emit(h.x, h.y + 2, h.z, 0, 1, 0, 5, 2, 7, [g, g, g, 0.8], [g * 2, g * 2, g * 2, 0], 0.4, 0.3); }
      h.rpm = Math.max(0.2, h.rpm - dt * 0.3);
      if (h.y <= gy + 0.5) {
        h.alive = false; h.y = gy + 0.3; h.rpm = 0;
        G.explode(V(h.x, gy + 1.5, h.z), 7, 16);
        G.fx.fireAt(V(h.x, gy + 1, h.z), 50, 1.4);
        this.heli.tint.setXYZ(h.i, 0.08, 0.075, 0.07); this.heli.tint.needsUpdate = true;
        this.say('down' + h.i, `${h.call} is down! ${h.why}`, 999, true, 'bad');
        G.stats.heliLost = (G.stats.heliLost || 0) + 1;
        if (h.outside && G.outside) G.outside.downed(h);
      }
      return;
    }
    if (h.outside) { G.outside.stepHeli(h, dt); return; }
    const flying = h.st !== 'parked';
    if (flying) {
      h.fuel -= dt * 0.45;
      if (h.fuel <= 0) { this.crash(h, 'Out of fuel'); return; }
      if (h.fuel < HELI_FUEL * 0.2 && h.job !== 'home') { h.job = 'home'; h.tgt = { x: h.pad.x, z: h.pad.z, land: true }; h.st = 'fly'; this.say('hfuel' + h.i, `${h.call} low on fuel, returning to base`, 120); }
    }
    h.rpm += ((flying || h.spool > 0 ? 1 : 0) - h.rpm) * Math.min(1, dt * 0.5);
    h.rot += dt * 28 * h.rpm;
    if (h.st === 'parked') {
      h.spool = (h.spool || 0) - dt;
      if ((h.think = (h.think || 0) - dt) <= 0) { h.think = 6; this.heliJob(h); if (h.st === 'up') h.spool = 3; }
      return;
    }
    if (h.st === 'up') { // lift off from the pad
      h.y += dt * 6;
      if (h.y > gy + 25) h.st = 'fly';
      this.wash(h, gy);
      return;
    }
    if (h.st === 'unload') {
      if ((h.wait -= dt) <= 0) {
        const b = h.job;
        if (b && b.ammo !== undefined) { b.ammo += h.cargo; b.airlift = null; this.say('drop' + b.id, `${h.call} has dropped ${h.cargo} rounds at the ${b.name} roadblock`, 60); }
        h.cargo = 0; h.job = 'home'; h.st = 'up'; h.tgt = { x: h.pad.x, z: h.pad.z, land: true };
      }
      return;
    }
    if (this.fly(h, dt)) {
      if (h.job === 'home') { h.st = 'parked'; h.think = 4; }
      else { h.st = 'unload'; h.wait = 8; }
      return;
    }
    this.gunner(h, dt);
  }

  /** fly toward h.tgt: climb to cruise, nose down, bank into turns. true once landed on it */
  fly(h, dt) {
    const P = this.game.peds, gy = this.ground(h.x, h.z);
    const T = h.tgt;
    if (T.orbit) {
      if (h.t > h.until || P.countZombies(T.x, T.z, 60) < 3) { h.job = 'home'; h.tgt = { x: h.pad.x, z: h.pad.z, land: true }; }
      else { const a = h.t * 0.12 + h.i; T.cx = T.x + Math.cos(a) * 45; T.cz = T.z + Math.sin(a) * 45; }
    }
    const tx = T.orbit ? T.cx : T.x, tz = T.orbit ? T.cz : T.z;
    const dx = tx - h.x, dz = tz - h.z, d = Math.hypot(dx, dz);
    const cruise = T.alt || HELI_CRUISE;
    const alt = T.orbit ? 55 : d > 150 ? cruise : Math.max(0, d / 150) * cruise;
    const sp = T.orbit ? 18 : Math.min(T.fast || 48, d * 0.35 + 2);
    const want = Math.atan2(dx, dz);
    // far out it flies nose first; on short final it holds its heading and
    // sideslips onto the spot like a real hover approach
    const close = d < 14 && !T.orbit;
    let dh = close ? 0 : ((want - h.h + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    h.h += Math.max(-dt * 0.8, Math.min(dt * 0.8, dh));
    const ux = close ? dx / Math.max(d, 0.01) : Math.sin(h.h), uz = close ? dz / Math.max(d, 0.01) : Math.cos(h.h);
    h.vx += (ux * sp - h.vx) * Math.min(1, dt * 0.8); h.vz += (uz * sp - h.vz) * Math.min(1, dt * 0.8);
    h.x += h.vx * dt; h.z += h.vz * dt;
    const ty = gy + (T.land && d < 6 ? 0 : Math.max(alt, T.hover || 18));
    h.y += Math.max(-dt * 6, Math.min(dt * 8, ty - h.y));
    const fwd = h.vx * Math.sin(h.h) + h.vz * Math.cos(h.h), side = h.vx * Math.cos(h.h) - h.vz * Math.sin(h.h);
    h.pitch += (Math.max(-0.12, Math.min(0.22, fwd / 200)) - h.pitch) * Math.min(1, dt * 2);
    h.roll += (Math.max(-0.35, Math.min(0.35, -dh * 0.4 + side / 60)) - h.roll) * Math.min(1, dt * 2);
    if (h.y < gy + 15) this.wash(h, gy);
    if (T.land && d < 6 && h.y < gy + 0.4) {
      h.y = gy; h.vx = h.vz = 0; h.pitch = h.roll = 0;
      return true;
    }
    return false;
  }

  /** the door gunner fires on the dead below, never near the living */
  gunner(h, dt) {
    const G = this.game, P = G.peds, gy = this.ground(h.x, h.z);
    if ((h.gun = (h.gun || 0) - dt) <= 0 && h.ammo > 0 && h.y > gy + 10) {
      h.gun = 0.35;
      const z = P.nearestZombie(h.x, h.z, 60);
      if (z >= 0 && !P.humanNear(P.x[z], P.z[z], 3)) {
        h.ammo -= 5; G.stats.rounds += 5;
        const hit = rand() < 0.5;
        G.onPersonShot(h.x, h.z, P.x[z], P.z[z], hit);
        if (hit) P.shoot(z, h.x, h.z);
      }
    }
  }

  // ------------------------------------------------------------ aircraft from outside
  /** a free airframe for a flight from outside the region (rescue, supply): null if all are in use */
  allocHeli(tint, call, x, z) {
    const used = new Set(this.helis.map((h) => h.i));
    let i = 2; while (i < N_HELI && used.has(i)) i++;
    if (i >= N_HELI) return null;
    this.heli.tint.setXYZ(i, tint[0], tint[1], tint[2]); this.heli.tint.needsUpdate = true;
    const h = { i, x, y: 80, z, h: Math.atan2(-x, -z), pitch: 0, roll: 0, vx: 0, vz: 0, fuel: 1e9, ammo: 300, cargo: 0, alive: true, crash: false,
      st: 'fly', tgt: { x: 0, z: 0, land: true }, pad: { x, z }, rot: 0, rpm: 1, t: 0, call, job: 'outside', outside: true };
    this.helis.push(h);
    return h;
  }
  /** it has left the map (or burnt out): the slot can be used again */
  freeHeli(h) {
    const k = this.helis.indexOf(h); if (k >= 0) this.helis.splice(k, 1);
    for (const M of [this.heli, this.rotor, this.tail, this.disc]) { M.setMatrixAt(h.i, _m.makeScale(0, 0, 0)); M.instanceMatrix.needsUpdate = true; }
    if (h.light) { const L = this.game.military.searchlights, j = L.indexOf(h.light); if (j >= 0) L.splice(j, 1); }
  }

  /** dust and spray blown off the ground under the rotor */
  wash(h, gy) {
    if ((h.washT = (h.washT || 0) - 0.016) > 0) return;
    h.washT = 0.12;
    const r = 4 + (h.y - gy) * 0.3, a = rand() * 6.28;
    this.game.fx.dust(_v.set(h.x + Math.cos(a) * r, gy + 0.6, h.z + Math.sin(a) * r), 1.2, 1);
  }

  crash(h, why) {
    if (h.crash || !h.alive) return;
    h.crash = true; h.why = why; h.vy = 0;
    if (h.y < this.ground(h.x, h.z) + 3) { h.y = this.ground(h.x, h.z) + 0.6; }
    this.say('mayday' + h.i, `Mayday, mayday: ${h.call} is going down`, 999, true, 'bad');
  }

  /** a blast: tanks take damage, a helicopter nearby comes down */
  blast(center, radius, power) {
    for (const t of this.tanks) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - center.x, t.z - center.z);
      if (d < radius + 3) this.damageTank(t, power * 6 * (1 - d / (radius + 3)));
    }
    for (const h of this.helis) {
      if (!h.alive || h.crash) continue;
      const d = Math.hypot(h.x - center.x, h.y - center.y, h.z - center.z);
      if (d < radius + 6) this.crash(h, 'Caught in a blast');
    }
  }

  // ------------------------------------------------------------ main loop
  update(dt) {
    const G = this.game, M = G.military;
    this.time += dt;
    if (!M.active) { for (const h of [...this.helis]) if (h.outside) this.stepHeli(h, dt); this.draw(); return; }
    // the camp reaches the stage that brings them in
    if (M.camp.stage >= 3 && !this.tanksDue) {
      this.tanksDue = true;
      this.spawnTank(0); this.spawnTank(1);
      this.say('tanks', 'Two tanks are coming up the south road to the camp', 999, true);
    }
    if (M.camp.stage >= 4 && !this.heliDue) { this.heliDue = true; this.spawnHeli(); }
    if ((this.thinkT -= dt) <= 0) { this.thinkT = 15; this.tankJobs(); }
    for (const t of this.tanks) this.stepTank(t, dt);
    for (const h of [...this.helis]) this.stepHeli(h, dt);
    // the helicopter's searchlight at night
    const L = M.searchlights;
    for (const h of this.helis) {
      if (!h.light) { h.light = { x: 0, y: 0, z: 0, dir: 0, arc: 0, reach: 0, speed: 0, ph: 0, target: -1, fixed: true }; L.push(h.light); }
      const on = h.alive && !h.crash && h.st !== 'parked' && h.y > this.ground(h.x, h.z) + 8;
      Object.assign(h.light, { x: h.x + Math.sin(h.h) * 3, y: on ? h.y : -100, z: h.z + Math.cos(h.h) * 3, aimX: h.x + Math.sin(h.h) * 25, aimZ: h.z + Math.cos(h.h) * 25, off: !on });
    }
    this.draw();
  }

  draw() {
    for (const t of this.tanks) {
      const y = this.ground(t.x, t.z);
      _q.setFromAxisAngle(Y, t.h);
      _m.compose(_v.set(t.x, y, t.z), _q, _s.set(1, 1, 1));
      this.hull.setMatrixAt(t.i, _m); this.hull.dirty.mark(t.i);
      if (!t.turretBody) {
        _q.setFromAxisAngle(Y, t.ty);
        _m.compose(_v.set(t.x, y + 1.57, t.z), _q, _s);
        this.turret.setMatrixAt(t.i, _m); this.turret.dirty.mark(t.i);
      }
    }
    for (const h of this.helis) {
      _e.set(h.pitch, h.h, h.roll, 'YXZ'); _q.setFromEuler(_e);
      _m.compose(_v.set(h.x, h.y, h.z), _q, _s.set(1, 1, 1));
      this.heli.setMatrixAt(h.i, _m); this.heli.dirty.mark(h.i);
      // main rotor on the mast, tail rotor on the fin
      _v.set(0, 3.95, -0.2).applyQuaternion(_q).add(_s.set(h.x, h.y, h.z));
      _q2.setFromAxisAngle(Y, h.rot); const qr = _q.clone().multiply(_q2);
      _m.compose(_v, qr, _s.set(1, 1, 1)); this.rotor.setMatrixAt(h.i, _m); this.rotor.dirty.mark(h.i);
      const spin = h.rpm > 0.6 && h.alive;
      _m.compose(_v, _q, _s.set(spin ? 1 : 0, 1, spin ? 1 : 0)); this.disc.setMatrixAt(h.i, _m);
      _v.set(-0.35, 3.4, -8.6).applyQuaternion(_q).add(_s.set(h.x, h.y, h.z));
      _q2.setFromAxisAngle(_s.set(1, 0, 0), h.rot * 4); const qt = _q.clone().multiply(_q2);
      _m.compose(_v, qt, _s.set(1, 1, 1)); this.tail.setMatrixAt(h.i, _m); this.tail.dirty.mark(h.i);
    }
    for (const M of [this.hull, this.turret, this.heli, this.rotor, this.tail]) M.dirty.flush();
    this.disc.instanceMatrix.needsUpdate = true;
  }
}
