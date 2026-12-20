import * as THREE from 'three';
import { PartBuilder, tintMaterial } from '../util/geometry.js';
import { GlowPool } from '../world/props.js';
import { K } from '../world/ground.js';
import { rand } from '../util/rng.js';

const GY = -0.06;
const N_CREW = 90;
const ENGINES = 3, ENGINE_CREW = 6, ENGINE_WATER = 2400, HOSE = 6.5;   // litres; litres per second and hose
const FF_POOL = 27, CISTERN = 30000;
const PATROLS = 5, COP_AMMO = 45, CAR_AMMO = 60, COP_POOL = 18;
const DROPS = 1200;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const Y = new THREE.Vector3(0, 1, 0);

function firefighterGeometry() {
  const b = new PartBuilder();
  b.box(0.19, 0.84, 0.24, -0.12, 0.42, 0, { color: 0x1d2536 });
  b.box(0.19, 0.84, 0.24, 0.12, 0.42, 0, { color: 0x1d2536 });
  for (const sd of [-1, 1]) b.box(0.2, 0.06, 0.25, sd * 0.12, 0.3, 0, { color: 0xd9e24a });   // reflective bands
  b.box(0.52, 0.66, 0.32, 0, 1.15, 0, { color: 0x23304a });                                // turnout coat
  b.box(0.54, 0.07, 0.34, 0, 0.98, 0, { color: 0xd9e24a });
  b.box(0.54, 0.07, 0.34, 0, 1.3, 0, { color: 0xd9e24a });
  b.box(0.42, 0.5, 0.14, 0, 1.2, -0.22, { color: 0x6e7378 });                              // breathing set
  b.box(0.22, 0.24, 0.22, 0, 1.58, 0, { color: 0xc89f7e });
  b.box(0.32, 0.2, 0.34, 0, 1.75, 0, { color: 0xe7e9e4 });                                 // helmet
  b.box(0.08, 0.08, 0.6, 0.16, 1.15, 0.36, { color: 0x30333a, rot: [0.3, 0, 0] });         // branch pipe
  return b.build();
}
function copGeometry() {
  const b = new PartBuilder();
  b.box(0.17, 0.84, 0.22, -0.11, 0.42, 0, { color: 0x1f2c48 });
  b.box(0.17, 0.84, 0.22, 0.11, 0.42, 0, { color: 0x1f2c48 });
  b.box(0.46, 0.62, 0.27, 0, 1.13, 0, { color: 0x2f4f86 });
  b.box(0.5, 0.36, 0.31, 0, 1.18, 0, { color: 0x1b2333 });                                 // vest
  b.box(0.21, 0.24, 0.21, 0, 1.58, 0, { color: 0xc89f7e });
  b.box(0.28, 0.08, 0.3, 0, 1.73, 0.02, { color: 0x1f2c48 });                              // cap
  b.box(0.26, 0.04, 0.1, 0, 1.69, 0.17, { color: 0x111318 });
  b.box(0.06, 0.12, 0.32, 0.18, 1.2, 0.22, { color: 0x111214 });                           // pistol
  return b.build();
}

/**
 * Emergency services. The fire brigade answers fire calls from its station
 * with three engines: each carries a crew of six and 2,400 litres of water,
 * runs two hoses at about 400 litres a minute each, and draws from a hydrant
 * where the town's water mains still run (or pumps from the river or lake
 * when one is close). Out of water it goes back to the station to refill from
 * the station's cistern. Crews pull out when the dead come too close; crews
 * that are bitten are lost for good, and the brigade stops when it has no
 * engines, crews or water left, or its station is overrun.
 *
 * The police respond to explosions and crashes, and from the first sightings
 * they throw a cordon of patrol cars round the infected area. Officers carry a
 * few magazines each (more in the car and the station armoury) and shoot what
 * comes at them; a cordon holds until its officers are out of ammunition or
 * the dead get among them. When too many are lost the police fall back to the
 * station.
 */
export class Services {
  constructor(game) {
    this.game = game;
  }

  build(scene) {
    const mk = (geo, n) => {
      const m = new THREE.InstancedMesh(geo, tintMaterial({ roughness: 0.8, snow: 0.2 }), n);
      m.castShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0;
      scene.add(m); return m;
    };
    this.ffMesh = mk(firefighterGeometry(), N_CREW);
    this.copMesh = mk(copGeometry(), N_CREW);
    // flashing blue lights: two lamps per vehicle
    this.bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), 32);
    this.bars.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(32 * 3), 3);
    this.bars.frustumCulled = false; this.bars.count = 0; scene.add(this.bars);
    this.beacon = new GlowPool(scene, 32, 0x2f62ff);
    // water from the hoses
    this.drops = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 0.09, 0.09), new THREE.MeshBasicMaterial({ color: 0xdcecff, transparent: true, opacity: 0.6 }), DROPS);
    this.drops.frustumCulled = false; this.drops.count = 0; scene.add(this.drops);
    this.dp = [];
    this.reset();
  }

  reset() {
    const B = this.game.buildings.list;
    this.fs = B.find((b) => b.type === 'Fire Station') || null;
    this.ps = B.find((b) => b.type === 'Police Station') || null;
    this.engines = []; this.patrols = []; this.units = [];
    this.engineFree = ENGINES; this.carFree = PATROLS;
    this.ffPool = FF_POOL; this.copPool = COP_POOL;
    this.cistern = CISTERN;
    this.fireOut = !this.fs; this.policeOut = !this.ps; this.fallback = false;
    this.cordon = null; this.time = 0; this.scanT = 2; this.talk = {}; this.seq = 0;
    this.dp.length = 0; this.drops.count = 0;
    if (this.ffMesh) { this.ffMesh.count = 0; this.copMesh.count = 0; this.bars.count = 0; for (let i = 0; i < 32; i++) this.beacon.hide(i); }
    for (const b of B) { b.engines = 0; }
  }

  say(key, ch, text, every = 30, toast = false, kind) {
    const t = this.talk[key];
    if (t !== undefined && this.time - t < every) return;
    this.talk[key] = this.time;
    this.game.ui.radio(ch, text, toast, kind);
  }
  place(x, z) {
    let best = null, bd = 90;
    for (const b of this.game.buildings.list) {
      const d = Math.hypot((b.min.x + b.max.x) / 2 - x, (b.min.z + b.max.z) / 2 - z);
      if (d < bd) { bd = d; best = b; }
    }
    return best ? `by ${best.name}` : 'out of town';
  }
  door(b) { return b.sv && b.sv.door ? b.sv.door : { x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 }; }
  zombies() { const P = this.game.peds; let n = 0; for (let i = 0; i < P.count; i++) if (P.zom[i] === 2) n++; return n; }

  // ------------------------------------------------------------ vehicles
  spawn(type, x, z, svc) {
    const T = this.game.traffic, L = T.laneNear(x, z, 90);
    if (!L || L.e.cars.some((o) => Math.abs(o.s - L.s) < 12)) return null;
    const c = T.alloc(type); if (!c) return null;
    Object.assign(c, { edge: L.e, s: L.s, v: 0, vmax: T.types[type].vmax, fuel: c.tank, prio: true, svc });
    T.constructor.onEdge(L.e, L.s, c); c.heading = c.h;
    c.next = T.pickNext(L.e, c);
    L.e.cars.push(c); T.cars.push(c);
    return c;
  }
  /** drive to the road nearest (x, z); fn on arrival, then stay parked until moved on */
  driveTo(c, x, z, fn) {
    const T = this.game.traffic, L = T.laneNear(x, z, 120);
    if (!L) return false;
    c.hold = 0; c.holdFn = null;
    T.sendTo(c, L.e, L.s, 0.1, (cc) => { cc.hold = 1e6; cc.dest = null; fn(cc); });
    return true;
  }
  release(c) { c.hold = 0; c.holdFn = null; c.dest = null; }
  home(c, b, fn) {
    const d = this.door(b);
    this.release(c);
    if (!this.driveTo(c, d.x, d.z, (cc) => { this.game.traffic.despawn(cc); fn(); })) { this.game.traffic.despawn(c); fn(); }
  }

  /** traffic tells us when one of ours is abandoned (crew shot, out of fuel...) */
  onVehicleLost(c) {
    c.svc.lost = true;
  }

  // ------------------------------------------------------------ people on foot
  unit(kind, x, z, extra) {
    if (this.units.length >= N_CREW * 2) return null;
    const u = { kind, x, z, h: 0, tx: x, tz: z, st: 'walk', alive: true, bob: rand() * 6, scan: rand() * 0.5, cd: rand(), ...extra };
    this.units.push(u);
    return u;
  }
  bite(u) {
    u.alive = false;
    const G = this.game;
    G.military.riseLater(u.x, u.z);
    if (u.kind === 'ff') { G.stats.ffLost = (G.stats.ffLost || 0) + 1; this.say('ffbit', 'fire', 'A firefighter has been bitten', 20); }
    else { G.stats.copsLost = (G.stats.copsLost || 0) + 1; this.say('copbit', 'police', 'Officer down! Bitten at the cordon', 15, false, 'warn'); }
  }
  move(u, dt) {
    const dx = u.tx - u.x, dz = u.tz - u.z, d = Math.hypot(dx, dz);
    const sp = (u.run ? 3.4 : 1.6) * dt;
    if (d < sp + 0.05) { u.x = u.tx; u.z = u.tz; if (u.st === 'walk') u.st = 'here'; return true; }
    u.x += (dx / d) * sp; u.z += (dz / d) * sp; u.h = Math.atan2(dx, dz); u.bob += dt * (u.run ? 14 : 9);
    u.st = 'walk';
    return false;
  }

  // ------------------------------------------------------------ fire brigade
  fireCalls() {
    const F = this.game.fire, seen = new Map();
    for (const p of F.pieces) { const b = p.b; seen.set(b, (seen.get(b) || 0) + 1); }
    const out = [];
    for (const [b, n] of seen) out.push({ b, n, x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
    // a grass or field fire big enough to need an engine
    if (F.ground.length > 25) {
      let sx = 0, sz = 0; const n = Math.min(F.ground.length, 60);
      for (let k = 0; k < n; k++) { const [x, z] = F.cellXZ(F.ground[k]); sx += x; sz += z; }
      out.push({ b: null, n: F.ground.length / 4, x: sx / n, z: sz / n });
    }
    return out;
  }

  dispatchFire() {
    if (this.fireOut || !this.engineFree || this.ffPool < 3) return;
    const calls = this.fireCalls();
    if (!calls.length) return;
    const fs = this.door(this.fs);
    // the biggest fire nearest the station first
    calls.sort((a, b) => (b.n - Math.hypot(b.x - fs.x, b.z - fs.z) * 0.02) - (a.n - Math.hypot(a.x - fs.x, a.z - fs.z) * 0.02));
    for (const call of calls) {
      const need = call.n > 14 ? 2 : 1;
      const have = this.engines.filter((e) => e.job && Math.hypot(e.job.x - call.x, e.job.z - call.z) < 40).length;
      if (have >= need) continue;
      if (this.zombieCount > 60 && this.game.peds.countZombies(call.x, call.z, 50) > 2) continue; // nobody drives into that
      const c = this.spawn(3, fs.x, fs.z, { kind: 'fire' });
      if (!c) return;
      const crew = Math.min(ENGINE_CREW, this.ffPool);
      this.ffPool -= crew; this.engineFree--;
      const e = { c, id: ++this.seq, crew, water: ENGINE_WATER, job: call, st: 'drive', clear: 0, t: 0, units: [] };
      c.svc.e = e;
      this.engines.push(e);
      this.driveTo(c, call.x, call.z, () => this.arrive(e));
      this.say('disp' + (call.b ? call.b.id : 'g'), 'fire', `Engine ${e.id} responding to ${call.b ? `the fire at ${call.b.name}` : `a grass fire ${this.place(call.x, call.z)}`}`, 60);
      return;
    }
  }

  /** water from a hydrant (mains still on) or open water close by */
  supply(x, z) {
    const G = this.game, S = G.survival;
    const district = (x > 0 ? 1 : 0) + (z > 0 ? 2 : 0);
    const town = Math.max(Math.abs(x), Math.abs(z)) < 420;
    if (town && S && S.districts && S.districts[district] && S.districts[district].water) return 'hydrant';
    const T = G.terrain;
    for (let a = 0; a < 16; a++) for (const r of [15, 30, 45, 60]) {
      const px = x + Math.cos(a * 0.39) * r, pz = z + Math.sin(a * 0.39) * r;
      const k = Math.floor((px + T.half) / T.res) + Math.floor((pz + T.half) / T.res) * T.n;
      if (T.kind[k] === K.WATER) return 'open water';
    }
    return null;
  }

  arrive(e) {
    const c = e.c, j = e.job;
    e.st = 'work'; e.src = this.supply(c.x, c.z);
    // hose positions: between the engine and the building, spread along its face
    let bx = j.x, bz = j.z;
    if (j.b) { bx = Math.max(j.b.min.x, Math.min(j.b.max.x, c.x)); bz = Math.max(j.b.min.z, Math.min(j.b.max.z, c.z)); }
    let dx = c.x - bx, dz = c.z - bz; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    const back = Math.min(dl - 2, 9);
    for (let k = 0; k < e.crew; k++) {
      const nozzle = k < 2, side = k % 2 ? 1 : -1;
      const off = nozzle ? side * 4 : side * 1.5;
      const tx = nozzle || k < 4 ? bx + dx * (nozzle ? back : back + 2) - dz * off : c.x + (rand() - 0.5) * 3, tz = nozzle || k < 4 ? bz + dz * (nozzle ? back : back + 2) + dx * off : c.z + (rand() - 0.5) * 3;
      const u = this.unit('ff', c.x + (rand() - 0.5) * 2, c.z + (rand() - 0.5) * 2, { e, nozzle, tx, tz });
      if (u) e.units.push(u);
    }
    e.crew = 0;
    if (e.src === 'open water') this.say('pump' + e.id, 'fire', `Engine ${e.id} is pumping from the river`, 120);
  }

  stepEngine(e, dt) {
    const G = this.game, F = G.fire, P = G.peds, c = e.c;
    e.t += dt;
    if (!c.alive || c.svc.lost) {
      // wrecked or stranded: whoever is still aboard gets out (if they can)
      if (c.alive) for (let k = 0; k < e.crew; k++) G.peds.placeHuman(c.x + (rand() - 0.5) * 3, c.z + (rand() - 0.5) * 3);
      for (const u of e.units) if (u.alive) { u.e = null; u.st = 'flee'; }
      this.say('lost' + e.id, 'fire', `Contact lost with engine ${e.id}`, 999, false, 'warn');
      return false;
    }
    if (e.st !== 'work' && e.st !== 'pack') return true;
    // the dead at the scene: pull out
    if (e.st === 'work' && P.nearestZombie(c.x, c.z, 16) >= 0) { this.say('pull' + e.id, 'fire', `Engine ${e.id}: the dead are at the scene, pulling out`, 60, false, 'warn'); this.packUp(e, true); }
    const live = e.units.filter((u) => u.alive);
    if (e.st === 'work') {
      const burning = e.job.b ? e.job.b.fireN > 0 : F.ground.some((k) => { const [x, z] = F.cellXZ(k); return Math.hypot(x - e.job.x, z - e.job.z) < 60; });
      e.clear = burning ? 0 : e.clear + dt;
      if (e.clear > 6) { this.say('out' + e.id, 'fire', e.job.b ? `Fire at ${e.job.b.name} is out` : 'Grass fire is out', 30); this.packUp(e); }
      else if (!live.some((u) => u.nozzle)) this.packUp(e);
      else if (e.water <= 0 && !e.src) { this.say('dry' + e.id, 'fire', `Engine ${e.id} is out of water, going back to refill`, 60); this.packUp(e); }
      return true;
    }
    // packing up: everyone back on board, then home (or straight on to the next fire)
    if (!live.length || live.every((u) => u.st === 'board') || e.t - e.packT > 14) {
      for (const u of live) {
        if (u.st === 'board') { u.alive = false; e.crew++; }
        else { u.alive = false; P.placeHuman(u.x, u.z); } // left behind: makes his own way
      }
      e.units = [];
      if (!e.crew) { this.say('lost' + e.id, 'fire', `Engine ${e.id} has lost its whole crew`, 999, false, 'bad'); G.traffic.abandon(c); return false; }
      e.st = 'home'; e.job = null;
      this.home(c, this.fs, () => {
        this.engineFree++; this.ffPool += e.crew; e.done = true;
        const l = Math.min(ENGINE_WATER, this.stationWater());
        this.cistern -= this.mainsOn(this.fs) ? 0 : l;
      });
    }
    return true;
  }
  mainsOn(b) { const S = this.game.survival; return S && S.districts && b.sv && S.districts[b.sv.district] && S.districts[b.sv.district].water; }
  stationWater() { return this.mainsOn(this.fs) ? Infinity : this.cistern; }
  packUp(e, run = false) {
    e.st = 'pack'; e.packT = e.t;
    for (const u of e.units) if (u.alive) { u.tx = e.c.x + (rand() - 0.5) * 2; u.tz = e.c.z + (rand() - 0.5) * 2; u.st = 'walk'; u.run = run; u.going = true; }
  }

  firefighter(u, dt) {
    const G = this.game, P = G.peds, F = G.fire, e = u.e;
    if (!e) { // stranded: runs off and becomes one of the survivors
      u.alive = false; P.placeHuman(u.x, u.z); return;
    }
    const at = this.move(u, dt);
    if (u.going) { if (at) u.st = 'board'; }
    if ((u.scan -= dt) > 0) return;
    u.scan = 0.5;
    const z = P.nearestZombie(u.x, u.z, 1.4);
    if (z >= 0 && rand() < 0.5) { this.bite(u); return; }
    if (!at || u.going || !u.nozzle || e.st !== 'work') return;
    // put water on the nearest burning floor in reach of the jet
    let tgt = null, bd = 26;
    if (e.job.b) {
      for (const p of F.pieces) {
        if (p.b !== e.job.b || p.center.y > 18) continue;
        const d = Math.hypot(p.center.x - u.x, p.center.z - u.z);
        if (d < bd) { bd = d; tgt = p.center; }
      }
    }
    if (!tgt) for (const k of F.ground) { const [x, zz] = F.cellXZ(k); const d = Math.hypot(x - u.x, zz - u.z); if (d < bd) { bd = d; tgt = _v.set(x, 0.3, zz).clone(); } }
    if (!tgt) {
      // nothing in reach from here: move in a little
      u.tx = u.x + (e.job.x - u.x) * 0.25; u.tz = u.z + (e.job.z - u.z) * 0.25;
      return;
    }
    if (e.water <= 0 && !e.src) return;
    u.h = Math.atan2(tgt.x - u.x, tgt.z - u.z);
    u.aim = tgt; u.spray = 0.6;
    if (!e.src) e.water -= HOSE * 0.5;
    const hit = F.douse(tgt.x, tgt.y, tgt.z, 3, 0.045);
    if (hit && rand() < 0.6) G.fx.steam(tgt.x, tgt.y + 0.5, tgt.z, 2.2, 1, 0.88);
  }

  // ------------------------------------------------------------ police
  dispatchPolice() {
    if (this.policeOut || this.fallback) return;
    const G = this.game, P = G.peds, ps = this.door(this.ps);
    // too many: everyone back to the station
    const officers = this.units.filter((u) => u.alive && u.kind === 'cop').length + this.copPool;
    if (this.zombieCount > 140 || officers < 4) {
      this.fallback = true;
      this.say('fall', 'police', 'All units: fall back to the station. We can no longer hold the streets', 999, true, 'bad');
      for (const p of this.patrols) this.recall(p);
      return;
    }
    // a cordon round the worst cluster of the dead
    if (this.zombieCount >= 3) {
      let best = -1, bn = 0;
      for (let i = 0, seen = 0; i < P.count && seen < 220; i++) {
        if (P.zom[i] !== 2) continue; seen++;
        const n = P.countZombies(P.x[i], P.z[i], 45);
        if (n > bn) { bn = n; best = i; }
      }
      if (best >= 0 && bn >= 2) {
        const x = P.x[best], z = P.z[best];
        if (!this.cordon || Math.hypot(this.cordon.x - x, this.cordon.z - z) > 160) {
          if (this.cordon) this.liftCordon(false);
          this.cordon = { x, z, r: 60, quiet: 0, cars: [], t: this.time };
          this.say('cordon', 'police', `Cordon going up ${this.place(x, z)}. Keep out of the area`, 60, true, 'warn');
        }
      }
    }
    const C = this.cordon;
    if (C) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dz] of dirs) {
        if (C.cars.some((p) => p.dir === dx * 3 + dz && !p.done)) continue;
        const p = this.freePatrol(ps) || this.newPatrol(ps);
        if (!p) break;
        p.job = 'cordon'; p.dir = dx * 3 + dz; C.cars.push(p);
        this.driveTo(p.c, C.x + dx * C.r, C.z + dz * C.r, () => this.deploy(p, C.x, C.z));
      }
    }
    // explosions and crashes: a car to the scene
    for (const inc of G.incidents) {
      if (inc.sev < 0.5 || inc.police || (C && Math.hypot(inc.x - C.x, inc.z - C.z) < 120)) continue;
      const p = this.freePatrol(ps, inc.x, inc.z);
      if (!p) break;
      inc.police = true;
      p.job = 'scene'; p.until = this.time + 70 + rand() * 40;
      this.driveTo(p.c, inc.x, inc.z, () => this.deploy(p, inc.x, inc.z));
    }
  }
  newPatrol(ps) {
    if (!this.carFree || this.copPool < 2) return null;
    const c = this.spawn(4, ps.x, ps.z, { kind: 'police' });
    if (!c) return null;
    this.carFree--; this.copPool -= 2;
    const p = { c, id: ++this.seq, crew: 2, ammo: [COP_AMMO, COP_AMMO], stock: CAR_AMMO, job: null, units: [] };
    c.svc.p = p;
    this.patrols.push(p);
    return p;
  }
  freePatrol(ps, x, z) {
    let best = null, bd = Infinity;
    for (const p of this.patrols) {
      if (p.job || p.done || !p.c.alive || p.c.svc.lost || p.crew < 1) continue;
      const d = x === undefined ? 0 : Math.hypot(p.c.x - x, p.c.z - z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  deploy(p, cx, cz) {
    const c = p.c;
    p.at = true;
    let dx = cx - c.x, dz = cz - c.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    for (let k = 0; k < p.crew; k++) {
      const side = k % 2 ? 1 : -1;
      const u = this.unit('cop', c.x + side * 1.2, c.z, { p, ammo: p.ammo[k] ?? COP_AMMO, tx: c.x + dx * 3 - dz * side * 2.5, tz: c.z + dz * 3 + dx * side * 2.5, fx: cx, fz: cz });
      if (u) p.units.push(u);
    }
    p.crew = 0;
  }
  recall(p) {
    p.job = 'home';
    for (const u of p.units) if (u.alive) { u.tx = p.c.x; u.tz = p.c.z; u.going = true; u.run = true; }
    p.leaveT = this.time + 12;
  }
  liftCordon(clear) {
    const C = this.cordon; if (!C) return;
    if (clear) this.say('lift', 'police', `Cordon ${this.place(C.x, C.z)} lifted`, 30);
    for (const p of C.cars) if (!p.done && p.job === 'cordon') this.recall(p);
    this.cordon = null;
  }

  stepPatrol(p, dt) {
    const G = this.game, c = p.c;
    if (!c.alive || c.svc.lost) {
      if (c.alive && p.crew) for (let k = 0; k < p.crew; k++) G.peds.placeHuman(c.x + (rand() - 0.5) * 3, c.z + (rand() - 0.5) * 3);
      for (const u of p.units) if (u.alive) { u.alive = false; G.peds.placeHuman(u.x, u.z); }
      if (c.alive) c.svc.flash = this.time + 900; // left with its lights going
      return false;
    }
    const live = p.units.filter((u) => u.alive);
    if (p.at && p.units.length && !live.length) {
      // everyone at the car is gone: the car stays where it is, lights still turning
      this.say('over' + p.id, 'police', `No answer from patrol ${p.id} ${this.place(c.x, c.z)}`, 999, false, 'bad');
      c.svc.flash = this.time + 900;
      G.traffic.abandon(c);
      if (this.cordon && this.cordon.cars.includes(p) && this.cordon.cars.every((q) => q.done || q === p || !q.c.alive || q.c.svc.lost)) {
        this.say('overrun', 'police', `The police cordon ${this.place(this.cordon.x, this.cordon.z)} has been overrun`, 999, true, 'bad');
        this.cordon = null;
      }
      return false;
    }
    if (p.job === 'scene' && p.at && this.time > p.until) this.recall(p);
    if (p.job === 'home' && (live.every((u) => u.st === 'board') || this.time > p.leaveT)) {
      for (const u of live) { u.alive = false; if (u.st === 'board') { p.crew++; } else G.peds.placeHuman(u.x, u.z); }
      p.units = []; p.at = false;
      if (!p.crew) { G.traffic.abandon(c); return false; }
      if (this.fallback) { p.job = 'station'; this.home(c, this.ps, () => { this.toStation(p); }); }
      else if (p.ammo.some((a) => a < 15) && p.stock < 20) { p.job = 'station'; this.home(c, this.ps, () => { this.carFree++; this.copPool += p.crew; p.done = true; }); }
      else { p.job = null; this.release(c); c.next = G.traffic.pickNext(c.edge, c); }
    }
    return true;
  }
  /** the last officers dig in at the police station */
  toStation(p) {
    p.done = true;
    const d = this.door(this.ps);
    for (let k = 0; k < p.crew; k++) this.game.peds.placeHuman(d.x + (rand() - 0.5) * 3, d.z + (rand() - 0.5) * 3);
  }

  cop(u, dt) {
    const G = this.game, P = G.peds, p = u.p;
    const at = this.move(u, dt);
    if (u.going) { if (at) u.st = 'board'; }
    u.cd -= dt;
    if ((u.scan -= dt) > 0) return;
    u.scan = 0.4 + rand() * 0.15;
    const near = P.nearestZombie(u.x, u.z, 1.4);
    if (near >= 0) {
      if (rand() < 0.35 && u.ammo > 0) { P.shoot(near, u.x, u.z); u.ammo--; }
      else if (rand() < 0.6) { this.bite(u); return; }
    }
    if (u.going) return;
    if (u.fx !== undefined && !u.target) u.h = Math.atan2(u.fx - u.x, u.fz - u.z);
    if (u.cd > 0) return;
    if (u.ammo <= 0) {
      // reload from the car's box, else the patrol pulls back
      if (p.stock > 0) { const l = Math.min(p.stock, COP_AMMO); u.ammo += l; p.stock -= l; u.cd = 3; this.say('mag' + p.id, 'police', `Patrol ${p.id} running low on ammunition`, 90); }
      else if (p.job !== 'home') { this.say('dry' + p.id, 'police', `Patrol ${p.id} is out of ammunition and pulling back`, 999, false, 'warn'); this.recall(p); }
      return;
    }
    // playing the virus: until the alarm nobody knows what this is, and officers try to restrain the 'sick' rather than shoot them
    const unsure = G.virus && G.virus.on && G.survival && !G.survival.alert;
    const z = P.nearestZombie(u.x, u.z, unsure ? 5 : 28);
    if (z < 0) return;
    if (unsure && rand() < 0.6) { u.cd = 1.2; return; }
    const d = Math.hypot(P.x[z] - u.x, P.z[z] - u.z);
    u.h = Math.atan2(P.x[z] - u.x, P.z[z] - u.z);
    u.ammo--; G.stats.rounds++; u.cd = 0.55 + rand() * 0.5;
    const hit = rand() < 0.62 - d / 70;
    G.onPersonShot(u.x, u.z, P.x[z], P.z[z], hit);
    P.makeNoise(-1, u.x, u.z, 60, true);
    if (hit) P.shoot(z, u.x, u.z);
  }

  // ------------------------------------------------------------ main loop
  update(dt) {
    const G = this.game;
    this.time += dt;
    if (!G.started) return;
    if ((this.scanT -= dt) <= 0) {
      this.scanT = 2;
      this.zombieCount = this.zombies();
      // stations out of action
      if (!this.fireOut && this.fs && (this.fs.sv.overrun || this.fs.collapsed || this.fs.intact === 0)) { this.fireOut = true; this.say('fsout', 'fire', `${this.fs.name} has been lost. No more engines will come`, 999, true, 'bad'); }
      if (!this.policeOut && this.ps && (this.ps.sv.overrun || this.ps.collapsed || this.ps.intact === 0)) { this.policeOut = true; this.say('psout', 'police', `${this.ps.name} has fallen silent`, 999, true, 'bad'); }
      if (!this.fireOut && this.stationWater() <= 0 && this.engineFree === ENGINES) { this.fireOut = true; this.say('nowater', 'fire', 'The fire brigade has no water left', 999, true, 'bad'); }
      if (!this.fireOut && this.ffPool < 3 && this.engineFree === ENGINES) { this.fireOut = true; this.say('nocrew', 'fire', 'The fire brigade has no crews left', 999, true, 'bad'); }
      // without power the station's alerting system and base radio are dead:
      // calls come in by hand-held radio and runners, and crews roll out late
      const SV = G.survival, fsP = !this.fs || SV.powered(this.fs), psP = !this.ps || SV.powered(this.ps);
      this.scanN = (this.scanN || 0) + 1;
      if (!fsP && !this.fireOut) this.say('fsdark', 'fire', `${this.fs.name} has no power: alerting by hand-held radio, expect delays`, 999, false, 'warn');
      if (!psP && !this.policeOut) this.say('psdark', 'police', `${this.ps.name} has no power: dispatch is down to hand-held radios`, 999, false, 'warn');
      if (fsP || this.scanN % 3 === 0) this.dispatchFire();
      // a couple of patrol cars are out on the roads from the start
      if (!this.policeOut && !this.fallback && this.patrols.filter((p) => !p.done).length < 2 && this.time > 5) { const p = this.newPatrol(this.door(this.ps)); if (p) this.release(p.c); }
      if (psP || this.scanN % 3 === 0) this.dispatchPolice();
      const C = this.cordon;
      if (C) { C.quiet = G.peds.countZombies(C.x, C.z, C.r + 40) ? 0 : C.quiet + 2; if (C.quiet > 30) this.liftCordon(true); }
    }
    this.engines = this.engines.filter((e) => !e.done && this.stepEngine(e, dt));
    this.patrols = this.patrols.filter((p) => !p.done && this.stepPatrol(p, dt));
    for (const u of this.units) {
      if (!u.alive) continue;
      if (u.kind === 'ff') this.firefighter(u, dt); else this.cop(u, dt);
    }
    if (this.units.length > 40 && this.units.some((u) => !u.alive)) this.units = this.units.filter((u) => u.alive);
    this.water(dt);
    this.draw();
  }

  /** hose jets: droplets on a ballistic arc from the branch pipe to the fire */
  water(dt) {
    const D = this.dp;
    for (const u of this.units) {
      if (!u.alive || !u.aim || !(u.spray > 0)) continue;
      u.spray -= dt;
      const n = Math.min(8, Math.floor(dt * 110 + rand()));
      const x0 = u.x + Math.sin(u.h) * 0.7, z0 = u.z + Math.cos(u.h) * 0.7, y0 = (this.game.rubble.get(u.x, u.z) || 0) + 1.2;
      for (let k = 0; k < n && D.length < DROPS; k++) {
        const tx = u.aim.x + (rand() - 0.5) * 1.1, ty = u.aim.y + (rand() - 0.5) * 0.9, tz = u.aim.z + (rand() - 0.5) * 1.1;
        const dist = Math.hypot(tx - x0, tz - z0), T = 0.35 + dist / 22;
        D.push({ x: x0, y: y0, z: z0, vx: (tx - x0) / T, vy: (ty - y0) / T + 4.9 * T, vz: (tz - z0) / T, t: T });
      }
    }
    let w = 0;
    for (let i = 0; i < D.length; i++) {
      const d = D[i];
      d.vy -= 9.8 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.t -= dt;
      if (d.t <= -0.15 || d.y < -0.1) continue;
      D[w++] = d;
      _m.compose(_v.set(d.x, d.y, d.z), _q.identity(), _s.set(1, 1, 1));
      this.drops.setMatrixAt(w - 1, _m);
    }
    D.length = w;
    this.drops.count = w;
    this.drops.instanceMatrix.needsUpdate = true;
  }

  draw() {
    const G = this.game;
    let nf = 0, nc = 0;
    for (const u of this.units) {
      if (!u.alive) continue;
      const M = u.kind === 'ff' ? this.ffMesh : this.copMesh;
      const i = u.kind === 'ff' ? nf++ : nc++;
      if (i >= N_CREW) continue;
      const y = Math.max(GY, G.rubble.get(u.x, u.z) || 0) + (u.st === 'walk' ? Math.abs(Math.sin(u.bob)) * 0.06 : 0);
      _m.compose(_v.set(u.x, y, u.z), _q.setFromAxisAngle(Y, u.h), _s.set(1, 1, 1));
      M.setMatrixAt(i, _m);
    }
    this.ffMesh.count = Math.min(nf, N_CREW); this.copMesh.count = Math.min(nc, N_CREW);
    this.ffMesh.instanceMatrix.needsUpdate = true; this.copMesh.instanceMatrix.needsUpdate = true;
    // blue lights on everything that's on a call (and on cars left behind)
    const T = G.traffic, night = G.env.state.night;
    let nb = 0, ng = 0;
    const on = (c) => c.alive && c.svc && (c.svc.flash > this.time || (c.svc.e && c.svc.e.st !== 'home') || (c.svc.p && c.svc.p.job && c.svc.p.job !== 'station' && c.svc.p.job !== 'home'));
    for (const c of T.cars.concat(T.parked)) {
      if (!c.svc || !on(c) || nb >= 32) continue;
      // a siren on the move carries a long way: the dead turn towards it
      if (G.peds.zombies && Math.abs(c.v) > 1 && this.time - (c.sirenN || -9) > 2) { c.sirenN = this.time; G.peds.makeNoise(-1, c.x, c.z, 45, true); }
      const ty = T.types[c.type], ph = (this.time * 2.6 + c.uid * 0.37) % 1;
      const sh = Math.sin(c.heading), ch = Math.cos(c.heading);
      for (const sd of [-1, 1]) {
        const lit = sd < 0 ? ph < 0.5 : ph >= 0.5;
        const lx = sd * 0.38, lz = ty.bar;
        _m.compose(_v.set(c.x + lx * ch + lz * sh, (c.y || 0) + ty.top + 0.09, c.z - lx * sh + lz * ch), _q.setFromAxisAngle(Y, c.heading), _s.set(0.5, 0.17, 0.26));
        this.bars.setMatrixAt(nb, _m);
        this.bars.setColorAt(nb, lit ? _c.setRGB(0.35, 0.6, 4) : _c.setRGB(0.05, 0.07, 0.16));
        nb++;
        if (lit && night > 0.2 && ng < 32) this.beacon.set(ng++, c.x + lx * ch * 3, 0.1, c.z - lx * sh * 3, 16, 2.2 * night);
      }
    }
    for (let i = ng; i < (this.lastG || 0); i++) this.beacon.set(i, 0, -50, 0, 0.01, 0);
    this.lastG = ng;
    this.beacon.flush();
    this.bars.count = nb;
    this.bars.instanceMatrix.needsUpdate = true;
    if (this.bars.instanceColor) this.bars.instanceColor.needsUpdate = true;
  }
}
