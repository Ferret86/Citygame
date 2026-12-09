import * as THREE from 'three';
import { SITES } from '../world/outskirts.js';
import { tintMaterial } from '../util/geometry.js';
import { rand } from '../util/rng.js';

const DAY = 480, HOUR = DAY / 24;
const HUMAN = 0, BITTEN = 1, DOWN = 2, DEAD = 3, RIDE = 5;
const T_SALV = 6, T_RETURN = 4;
const N_TENT = 96, PER_TENT = 8, N_FIG = 140, BUS_SEATS = 16;
const C = SITES.refuge;
const GATE = { x: C.x1 + 6, z: C.gate };

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const Y = new THREE.Vector3(0, 1, 0);
const inside = (x, z, pad = 0) => x > C.x0 - pad && x < C.x1 + pad && z > C.z0 - pad && z < C.z1 + pad;

/**
 * The refugee camp.
 *
 * Some hours after the army's own camp is up, it opens a camp for survivors
 * on open farmland across the south road, a fair way out of town: a wire
 * fence, a gate, two watchtowers and rows of tents that go up as people
 * arrive. Half a dozen soldiers guard it (the army camp has many times
 * that), on the gate, the towers and inside.
 *
 * Groups who have had enough go there: in their own cars if they have one,
 * on army trucks that come to collect them while the army still has the
 * fuel and the drivers, or on foot. At the gate everyone is checked for
 * bites; most are found and taken to the quarantine tent, but not all. A
 * bite that gets through turns inside the camp, among the tents, and takes
 * others with it before the guards get there.
 *
 * Everything the camp eats, drinks and burns comes in by convoy from
 * outside. When the outside world goes under, the convoys stop, the
 * rations run out, the cold gets into the tents in winter, and in the end
 * the soldiers are called away.
 */
export class Refuge {
  constructor(game) { this.game = game; }

  build(scene) {
    this.scene = scene;
    this.group = new THREE.Group(); this.group.visible = false; scene.add(this.group);
    const mk = (geo, n, mat) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      const cnt = geo.attributes.position.count;
      if (!geo.attributes.aPaint) geo.setAttribute('aPaint', new THREE.Float32BufferAttribute(new Float32Array(cnt).fill(1), 1));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(cnt * 3).fill(1), 3));
      geo.setAttribute('aEmit', new THREE.Float32BufferAttribute(new Float32Array(cnt).fill(0), 1));
      m.tint = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      geo.setAttribute('aTint', m.tint);
      for (let i = 0; i < n; i++) m.setMatrixAt(i, _m.makeScale(0, 0, 0));
      this.group.add(m); return m;
    };
    // a ridge tent: a triangular prism, ridge along x
    const tent = new THREE.CylinderGeometry(1.55, 1.55, 4.4, 3, 1).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).translate(0, 0.78, 0);
    this.tents = mk(tent, N_TENT, tintMaterial({ roughness: 0.95, snow: 0.8 }));
    const fig = new THREE.CylinderGeometry(0.2, 0.24, 1.62, 6).translate(0, 0.81, 0);
    this.figs = mk(fig, N_FIG, tintMaterial({ roughness: 0.9, snow: 0 }));
    // tent pitches, the ones nearest the gate first
    const slots = [];
    for (let x = C.x0 + 8; x < C.x1 - 26; x += 7) for (let z = C.z0 + 9; z < C.z1 - 8; z += 6.5) {
      if (Math.hypot(x - C.x0, z - C.z0) < 12 || Math.hypot(x - C.x1, z - C.z1) < 14) continue;
      slots.push({ x: x + (rand() - 0.5) * 0.8, z: z + (rand() - 0.5) * 0.6, r: (rand() - 0.5) * 0.12 });
    }
    slots.sort((a, b) => Math.hypot(a.x - GATE.x, a.z - GATE.z) - Math.hypot(b.x - GATE.x, b.z - GATE.z));
    this.slots = slots.slice(0, N_TENT);
    const tints = [[0.55, 0.57, 0.42], [0.45, 0.5, 0.38], [0.62, 0.6, 0.5], [0.3, 0.42, 0.55], [0.5, 0.52, 0.45]];
    for (let i = 0; i < N_TENT; i++) { const t = tints[(i * 7) % tints.length]; this.tents.tint.setXYZ(i, t[0], t[1], t[2]); }
    for (let i = 0; i < N_FIG; i++) { _c.setHSL(rand(), 0.25 + rand() * 0.3, 0.25 + rand() * 0.35); this.figs.tint.setXYZ(i, _c.r, _c.g, _c.b); }
    this.statics();
    this.reset();
  }

  /** fence, gate, towers and the big tents by the gate */
  statics() {
    const G = this.game, gy = (x, z) => (G.rubble ? G.rubble.get(x, z) || 0 : 0);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: false });
    const add = (geo, color, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat.clone()); m.material.color.setHex(color); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; this.group.add(m); return m; };
    const post = new THREE.BoxGeometry(0.12, 2.6, 0.12);
    const side = (x0, z0, x1, z1, gap) => {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / 4), ry = Math.atan2(x1 - x0, z1 - z0);
      let a = 0;
      for (let k = 0; k <= n; k++) {
        const t = k / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
        if (gap && Math.abs(z - gap) < 4.5 && k > 0 && k < n) continue;
        add(post, 0x4a4b46, x, gy(x, z) + 1.3, z);
      }
      // the wire, three strands either side of the gate gap
      const runs = gap ? [[z0, gap - 4.5], [gap + 4.5, z1]] : [[0, 1]];
      for (const [p, q] of runs) {
        const ax = gap ? x0 : x0 + (x1 - x0) * p, az = gap ? p : z0 + (z1 - z0) * p, bx = gap ? x1 : x0 + (x1 - x0) * q, bz = gap ? q : z0 + (z1 - z0) * q;
        const l = Math.hypot(bx - ax, bz - az);
        for (const h of [0.6, 1.4, 2.3]) add(new THREE.BoxGeometry(0.03, 0.03, l), 0x2f3030, (ax + bx) / 2, gy((ax + bx) / 2, (az + bz) / 2) + h, (az + bz) / 2, ry);
        a += l;
      }
    };
    side(C.x0, C.z0, C.x1, C.z0); side(C.x0, C.z1, C.x1, C.z1); side(C.x0, C.z0, C.x0, C.z1); side(C.x1, C.z0, C.x1, C.z1, C.gate);
    // gate: two posts and a pole
    for (const d of [-1, 1]) add(new THREE.BoxGeometry(0.35, 3, 0.35), 0x6b6a5a, C.x1, gy(C.x1, C.gate) + 1.5, C.gate + d * 4.6);
    add(new THREE.BoxGeometry(0.15, 0.15, 9), 0xc8342a, C.x1 + 0.3, gy(C.x1, C.gate) + 1.1, C.gate);
    // watchtowers on two corners
    for (const [x, z] of [[C.x0 + 4, C.z0 + 4], [C.x1 - 4, C.z1 - 4]]) {
      const y0 = gy(x, z);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(new THREE.BoxGeometry(0.2, 5, 0.2), 0x5a4a38, x + dx * 1.2, y0 + 2.5, z + dz * 1.2);
      add(new THREE.BoxGeometry(3.2, 0.2, 3.2), 0x5a4a38, x, y0 + 5, z);
      add(new THREE.BoxGeometry(3.4, 0.9, 3.4), 0x6f6a55, x, y0 + 5.55, z);
      add(new THREE.ConeGeometry(2.6, 1.2, 4).rotateY(Math.PI / 4), 0x4b5236, x, y0 + 7, z);
    }
    // big tents by the gate: reception and screening, medical, the kitchen
    const big = (x, z, w, d, color) => { add(new THREE.BoxGeometry(w, 2.4, d), color, x, gy(x, z) + 1.2, z); add(new THREE.CylinderGeometry(d / 2 * 1.15, d / 2 * 1.15, w, 3, 1).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), color, x, gy(x, z) + 2.4 + d * 0.29, z); };
    big(C.x1 - 12, C.gate - 10, 10, 6, 0xe8e6df); // screening
    big(C.x1 - 12, C.gate + 10, 10, 6, 0xf2f0ea); // medical
    add(new THREE.BoxGeometry(2.2, 2.2, 0.06), 0xd0302a, C.x1 - 12, gy(C.x1 - 12, C.gate + 13) + 2.9, C.gate + 13.05);
    big(C.x1 - 13, C.z0 + 14, 12, 7, 0x6f7254); // kitchen
    // the quarantine pen, behind its own wire
    const qx = C.x0 + 14, qz = C.z1 - 12;
    big(qx, qz, 6, 4, 0xd8c9a0);
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; add(post, 0x4a4b46, qx + Math.cos(a) * 7, gy(qx, qz) + 1.3, qz + Math.sin(a) * 6); }
    this.quarantine = { x: qx, z: qz };
  }

  reset() {
    this.time = 0; this.open = false; this.state = 'none'; this.openT = 0;
    this.pop = 0; this.peak = 0; this.arrived = 0; this.byBus = 0; this.byCar = 0; this.onFoot = 0;
    this.quarantined = 0; this.slipped = 0; this.deaths = 0; this.froze = 0; this.starved = 0; this.outbreaks = 0; this.left = 0; this.turned = 0;
    this.food = 0; this.water = 0; this.fuel = 0; this.hunger = 0; this.cold = 0;
    this.sick = 0; this.meds = 0; this.filth = 0; this.latrines = 0; this.latT = 0; this.diseased = 0; this.epi = false; this.what = '';
    this.built = 0; this.buildT = 0; this.hidden = []; this.rises = [];
    this.buses = []; this.busT = 30; this.thinkT = 0; this.guardT = 0; this.convoys = 0;
    this.unit = { id: 'refuge', name: 'refugee camp', soldiers: 0, ammo: 0, posts: [
      { x: GATE.x + 2, z: C.gate - 6, h: Math.PI / 2 }, { x: GATE.x + 2, z: C.gate + 6, h: Math.PI / 2 },
      { x: C.x0 + 4, z: C.z0 + 4, h: -Math.PI * 0.75 }, { x: C.x1 - 4, z: C.z1 - 4, h: Math.PI * 0.25 },
      { x: (C.x0 + C.x1) / 2, z: (C.z0 + C.z1) / 2, h: 0 }, { x: C.x0 + 30, z: C.z1 - 20, h: Math.PI },
    ] };
    this.figState = [];
    for (let i = 0; i < N_FIG; i++) this.figState.push({ x: (C.x0 + C.x1) / 2, z: (C.z0 + C.z1) / 2, tx: 0, tz: 0, w: 0, h: 0, bob: rand() * 6 });
    this.mood = { fear: 0.3, hope: 0.5 };
    if (this.group) {
      this.group.visible = false;
      for (let i = 0; i < N_TENT; i++) this.tents.setMatrixAt(i, _m.makeScale(0, 0, 0));
      for (let i = 0; i < N_FIG; i++) this.figs.setMatrixAt(i, _m.makeScale(0, 0, 0));
      this.tents.instanceMatrix.needsUpdate = true; this.figs.instanceMatrix.needsUpdate = true;
      this.tents.tint.needsUpdate = true; this.figs.tint.needsUpdate = true;
    }
  }

  get gate() { return GATE; }
  get cap() { return this.built * PER_TENT; }
  get guards() { return this.unit.soldiers; }
  foodDays() { return this.pop ? this.food / this.pop : 99; }
  radio(text, toast = false, kind = 'info') { this.game.ui.radio('army', text, toast, kind); }
  ground(x, z) { return this.game.rubble.get(x, z) || 0; }

  // ------------------------------------------------------------ opening
  tryOpen() {
    const G = this.game, M = G.military, S = G.survival, O = G.outside;
    if (!S.alert || !M.active || M.camp.stage < 2) return;
    if (O && (O.ended || O.time - (O.alertT ?? O.time) < DAY * 0.2)) return;
    if (M.idleCamp().length < 4) return;
    this.open = true; this.state = 'open'; this.openT = this.time;
    this.group.visible = true;
    this.food = 300; this.meds = 60; this.water = 400; this.fuel = 200; this.unit.ammo = 800;
    this.radio('The army has opened a refugee camp on the farmland south of town, across the road from its base. Survivors should make their way there or wait for a truck', true, 'ok');
    G.ui.radio('news', 'Refugee camp opened south of the quarantined city: food, shelter and medical checks for survivors');
    this.manGuards();
  }
  /** soldiers from the base: about six, never more than the base can spare */
  manGuards() {
    const M = this.game.military, want = 6 - this.unit.soldiers;
    if (want <= 0) return;
    const idle = M.idleCamp();
    const n = Math.min(want, Math.max(0, idle.length - 3));
    for (let k = 0; k < n; k++) {
      const q = idle[k];
      if (q.post) q.post.taken = null;
      q.unit = this.unit; this.unit.soldiers++;
      const p = this.unit.posts.find((pp) => !pp.taken || !pp.taken.alive);
      q.post = p || null; if (p) p.taken = q;
      M.walkTo(q, p ? p.x : GATE.x, p ? p.z : GATE.z);
    }
  }

  // ------------------------------------------------------------ getting there
  /** groups that have had enough: who goes, and how */
  decide() {
    const G = this.game, GR = G.groups, P = G.peds;
    if (!GR || this.state !== 'open') return;
    const C2 = G.climate, O = G.outside;
    for (const g of GR.list) {
      if (g.toCamp && this.time - g.toCamp < DAY * 0.5) continue;
      const n = GR.size(g), s = g.home.sv, m = g.mood;
      if (n < 1 || !m || s.overrun || !GR.soc.free(g, 1)) continue;
      // what the camp is said to be like
      const rep = (this.outbreaks ? -0.25 : 0) + (this.foodDays() < 1 ? -0.2 : 0) + (this.guards < 3 ? -0.15 : 0) + (O && O.ended ? -0.1 : 0);
      const want = m.fear * 0.55 + (1 - m.hope) * 0.5 + (g.foodD < 1.5 ? 0.25 : 0) + (g.waterD < 1 ? 0.2 : 0) + (s.cold ? 0.25 : 0) + (C2.temp < 0 && !s.burning ? 0.15 : 0)
        - (g.comp && g.comp.stage >= 2 ? 0.3 : 0) - (g.coh || 0.5) * 0.15 + rep;
      if (want < 0.72 || rand() > 0.1) continue;
      const k = Math.max(1, Math.min(s.res, Math.round(n * Math.min(1, want - 0.2))));
      if (this.go(g, k)) {
        g.toCamp = this.time;
        GR.say(g, 'refuge', `${k} of the ${g.name} group are leaving for the refugee camp`, false, 'info');
        if (g.soc) GR.soc.ev(g, `${k} left for the refugee camp`);
      }
    }
  }
  go(g, k) {
    const G = this.game, P = G.peds, GR = G.groups, M = GR.motor;
    let sent = 0;
    // their own car first
    for (const v of M.pool) {
      if (v.g !== g || v.mode !== 'home' || v.c.fuel < 8 || sent >= k) continue;
      const crew = M.homeFolk(g, Math.min(5, k - sent));
      if (!crew.length || !M.launch(v)) { for (const i of crew) { P.task[i] = 0; P.chop[i] = null; } continue; }
      for (const i of crew) M.board(v, i);
      v.leavers = true;
      M.drive(v, GATE, 'refuge');
      sent += crew.length;
    }
    if (sent >= k) return true;
    // the army collects, while it can
    const O = G.outside;
    if ((!O || O.aid > 0.2) && this.buses.length < 3 && this.sendBus(g, k - sent)) return true;
    // or they walk
    const out = [];
    P.sendWork(g.home, T_SALV, () => ({ kind: 'trek', refuge: true, x: GATE.x + (rand() - 0.5) * 4, z: GATE.z + (rand() - 0.5) * 6, work: 0.5 }), Math.min(12, k - sent), out);
    for (const i of out) P.home[i] = -1;
    return sent + out.length > 0;
  }

  sendBus(g, k) {
    const G = this.game, tr = G.traffic;
    const lane = tr.edgesAt(C.road, C.gate).find((l) => l.e.dz < 0) || tr.edgesAt(C.road, C.gate)[0];
    if (!lane || lane.e.cars.some((o) => Math.abs(o.s - lane.s) < 12)) return false;
    const d = g.home.sv.door, L = tr.laneNear(d.x, d.z, 90);
    if (!L) return false;
    const c = tr.alloc(2); if (!c) return false;
    Object.assign(c, { edge: lane.e, s: lane.s, v: 0, vmax: 12, fuel: c.tank * 0.8, prio: true, leaving: false, decided: false });
    tr.constructor.onEdge(lane.e, lane.s, c); c.heading = c.h;
    c.next = tr.pickNext(lane.e, c);
    lane.e.cars.push(c); tr.cars.push(c);
    const b = { c, g, k, st: 'out', since: this.time, riders: [], folk: [] };
    c.bus = b; this.buses.push(b);
    tr.sendTo(c, L.e, L.s, 0.1, (cc) => { cc.hold = 1e6; cc.dest = null; this.busAt(b); });
    GR_say(G, g, `An army truck is coming to take the ${g.name} group to the refugee camp`);
    return true;
  }
  busAt(b) {
    const P = this.game.peds, g = b.g, GR = this.game.groups;
    b.st = 'wait'; b.since = this.time;
    if (!GR.list.includes(g)) { this.busHome(b); return; }
    const out = [];
    P.sendWork(g.home, T_SALV, () => ({ kind: 'bus', bus: b, x: b.c.x + (rand() - 0.5) * 2, z: b.c.z + (rand() - 0.5) * 2, work: 0.6 }), Math.min(BUS_SEATS, b.k), out);
    for (const i of out) if (P.gun[i] > 0) { g.home.sv.ammo += P.gun[i]; P.gun[i] = 0; }
    b.folk = out;
    if (!out.length) this.busHome(b);
  }
  /** someone climbs in the back of the truck (groups.salvaged) */
  boarded(i, t) {
    const P = this.game.peds, b = t.bus;
    if (!b || b.st !== 'wait' || b.riders.length >= BUS_SEATS || !b.c.alive) return;
    P.board(i, b.c); b.riders.push(i);
    P.home[i] = -1;
    if (this.game.groups.soc) this.game.groups.soc.left(i, 'went to the refugee camp');
  }
  busHome(b) {
    const G = this.game, tr = G.traffic, c = b.c, P = G.peds;
    b.st = 'back'; b.since = this.time;
    for (const i of b.folk) if (P.state[i] !== RIDE && P.task[i] === T_SALV) { P.task[i] = T_RETURN; P.chop[i] = null; }
    const lane = tr.edgesAt(C.road, C.gate).find((l) => l.e.dz > 0) || tr.edgesAt(C.road, C.gate)[0];
    c.hold = 0; c.holdFn = null; c.dest = null;
    if (!lane) return;
    tr.sendTo(c, lane.e, lane.s, 0.1, (cc) => { cc.hold = 1e6; cc.dest = null; this.busIn(b); });
  }
  busIn(b) {
    const P = this.game.peds, c = b.c;
    for (const i of b.riders) if (P.state[i] === RIDE && P.ride[i] === c) { P.ride[i] = null; this.admit(i, 'bus'); }
    b.riders = [];
    this.game.traffic.despawn(c);
    this.buses.splice(this.buses.indexOf(b), 1);
  }
  /** the truck was stopped for good: they get out and run for it */
  busLost(c) {
    const b = c.bus; if (!b) return;
    const P = this.game.peds;
    for (const i of b.riders) if (P.state[i] === RIDE && P.ride[i] === c) { P.unboard(i, c.x + (rand() - 0.5) * 3, c.z + (rand() - 0.5) * 3); P.task[i] = 0; P.chop[i] = null; P.home[i] = -1; P.seekShelter(i); }
    b.riders = []; c.bus = null;
    const k = this.buses.indexOf(b); if (k >= 0) this.buses.splice(k, 1);
    this.radio('An army truck carrying refugees has broken down: the people on it are on foot', true, 'warn');
  }
  stepBuses() {
    const G = this.game, P = G.peds;
    for (const b of [...this.buses]) {
      const c = b.c;
      if (!c.alive) { this.buses.splice(this.buses.indexOf(b), 1); continue; }
      if (b.st === 'out' && this.time - b.since > 260) { this.busHome(b); continue; }
      if (b.st === 'back' && this.time - b.since > 320) { this.busIn(b); continue; }
      if (b.st !== 'wait') continue;
      b.folk = b.folk.filter((i) => P.zom[i] === HUMAN && P.state[i] !== RIDE && P.task[i] === T_SALV);
      const z = P.countZombies(c.x, c.z, 22), w = this.time - b.since;
      if (b.riders.length >= BUS_SEATS || z > 6 || (w > 10 && !b.folk.length) || w > 60) this.busHome(b);
    }
  }
  /** a car of leavers pulls up at the gate (motor calls this for each of them) */
  fromCar(i) { this.admit(i, 'car'); }
  /** walked all the way (groups.salvaged) */
  walkedIn(i) { this.admit(i, 'foot'); }

  /** at the gate: checked for bites, then in */
  admit(i, how) {
    const G = this.game, P = G.peds;
    if (P.zom[i] !== HUMAN && P.zom[i] !== BITTEN) return;
    const bitten = P.zom[i] === BITTEN;
    if (P.state[i] === RIDE) P.ride[i] = null;
    P.zom[i] = DEAD; P.state[i] = DOWN; P.x[i] = P.z[i] = 1e5; P.home[i] = -1; P.task[i] = 0; P.chop[i] = null;
    if (G.groups && G.groups.soc) G.groups.soc.left(i, 'went to the refugee camp');
    if (this.state !== 'open') { this.left++; return; } // nobody left to let them in: they move on
    this.arrived++;
    if (how === 'bus') this.byBus++; else if (how === 'car') this.byCar++; else this.onFoot++;
    if (bitten) {
      if (rand() < (this.game.virus ? this.game.virus.m.screen : 0.75)) { this.quarantined++; this.qRise = (this.qRise || 0) + 1; return; }
      this.slipped++; if (this.game.virus) this.game.virus.onSlipped();
      this.hidden.push(this.time + HOUR * (0.5 + rand() * 2.5));
    } else if (rand() < 0.012) { this.slipped++; this.hidden.push(this.time + HOUR * (1 + rand() * 3)); } // a scratch no one owned up to
    this.pop++; this.peak = Math.max(this.peak, this.pop);
  }

  // ------------------------------------------------------------ life in the camp
  spot() { const k = (rand() * Math.max(1, this.built)) | 0, s = this.slots[k] || { x: (C.x0 + C.x1) / 2, z: (C.z0 + C.z1) / 2 }; return { x: s.x + (rand() - 0.5) * 4, z: s.z + 3 + rand() }; }
  /** people die in the camp: some of them get up */
  lose(n, why) {
    n = Math.min(this.pop, n); if (n <= 0) return 0;
    this.pop -= n; this.deaths += n;
    if (why === 'cold') this.froze += n; else if (why === 'hunger') this.starved += n; else if (why === 'disease') this.diseased += n;
    // the dead are mostly dealt with; the odd one is missed
    for (let k = 0; k < n; k++) if (rand() < 0.12) { const p = this.spot(); this.rises.push({ x: p.x, z: p.z, t: this.time + 10 + rand() * 40 }); }
    return n;
  }
  outbreak() {
    const P = this.game.peds;
    this.outbreaks++;
    // someone turns at night in a crowded tent: by the time the guards get there, others are bitten
    const p = this.spot();
    let extra = Math.min(this.pop, 1 + Math.floor(rand() * (2 + this.pop * 0.04)));
    // vaccinated refugees: the bites kill some, but they do not turn
    const V = this.game.virus;
    if (V && V.on && V.vac.on) { const k = Math.round(extra * V.vac.eff * Math.min(1, (V.t - V.vac.since) / 480)); this.pop -= Math.min(this.pop, Math.ceil(k / 3)); this.deaths += Math.ceil(k / 3); extra -= k; }
    extra = Math.max(0, Math.min(this.pop, extra));
    this.pop -= extra; this.turned += extra + 1; this.deaths += extra;
    this.rises.push({ x: p.x, z: p.z, t: this.time });
    for (let k = 0; k < extra; k++) this.rises.push({ x: p.x + (rand() - 0.5) * 10, z: p.z + (rand() - 0.5) * 10, t: this.time + 4 + rand() * 50 });
    this.radio(`Outbreak inside the refugee camp: an infected refugee has turned among the tents`, true, 'bad');
    this.mood.fear = Math.min(1, this.mood.fear + 0.35); this.mood.hope = Math.max(0, this.mood.hope - 0.2);
    P.makeNoise(-1, p.x, p.z, 60, true);
  }

  live(dt) {
    const G = this.game, P = G.peds, cl = G.climate, temp = cl.temp, O = G.outside;
    const days = dt / DAY, n = this.pop;
    // rations: a kilo of food and a few litres of water a head a day; heating fuel in the cold
    this.food = Math.max(0, this.food - n * days);
    this.water = Math.max(0, this.water - n * 1.5 * days);
    const heat = temp < 10 ? n * 0.06 * (10 - temp) / 10 * days : 0;
    const warm = this.fuel >= heat; this.fuel = Math.max(0, this.fuel - heat);
    this.hunger = this.food <= 0 || this.water <= 0 ? this.hunger + days : Math.max(0, this.hunger - days * 2);
    this.cold = !warm && temp < 4 ? this.cold + days : Math.max(0, this.cold - days * 2);
    // hunger and cold kill, slowly: the old and the sick first
    if (this.hunger > 1 && rand() < n * 0.03 * days * 20) this.lose(1, 'hunger');
    if (this.cold > 0.2 && temp < 2 && rand() < n * 0.004 * (2 - temp) * days * 20) this.lose(1, 'cold');
    // the quarantine tent: those held there turn, and are put down
    if (this.qRise && rand() < days * 6) { this.qRise--; this.turned++; }
    // hidden bites turning
    for (let k = this.hidden.length - 1; k >= 0; k--) if (this.time > this.hidden[k]) { this.hidden.splice(k, 1); if (this.pop > 0) this.outbreak(); }
    for (let k = this.rises.length - 1; k >= 0; k--) if (this.time > this.rises[k].t) { P.riseAt(this.rises[k].x, this.rises[k].z); this.rises.splice(k, 1); }
    // the dead getting in, from inside or out
    let zin = 0;
    P.hash.query((C.x0 + C.x1) / 2, (C.z0 + C.z1) / 2, 90, (j) => { if (P.zom[j] === 2 && P.state[j] !== DOWN && inside(P.x[j], P.z[j])) zin++; return false; });
    this.zin = zin;
    if (zin && n) {
      if (rand() < dt * zin * 0.035) { // a bite among the tents
        this.pop--; this.deaths++; this.turned++;
        const p = this.spot(); this.rises.push({ x: p.x, z: p.z, t: this.time + 6 + rand() * 20 });
      }
      this.mood.fear = Math.min(1, this.mood.fear + dt * 0.01 * zin);
      if (rand() < dt * 0.05) P.makeNoise(-1, (C.x0 + C.x1) / 2, (C.z0 + C.z1) / 2, 50, true);
    }
    if (zin > 4 && this.guards < 2 && this.pop > 0) {
      this.state = 'overrun';
      const p = this.pop, stay = Math.round(p * 0.3);
      for (let k = 0; k < Math.min(30, stay); k++) { const s = this.spot(); this.rises.push({ x: s.x, z: s.z, t: this.time + rand() * 60 }); }
      this.deaths += stay; this.turned += stay; this.left += p - stay; this.pop = 0;
      this.radio('The refugee camp has been overrun. Those who could ran into the fields', true, 'bad');
      if (G.virus) G.virus.onRefugeFell();
      G.ui.radio('news', 'Contact lost with the refugee camp outside the quarantined city');
    }
    this.health(dt);
    // the mood in the tents
    const fd = this.foodDays();
    const fearT = 0.2 + (zin ? 0.4 : 0) + Math.min(0.3, this.outbreaks * 0.1) + (this.guards < 3 ? 0.15 : 0) + (O && O.ended ? 0.15 : 0);
    const hopeT = 0.55 - (fd < 1 ? 0.25 : 0) - (this.cold > 0.2 ? 0.2 : 0) - (n ? Math.min(0.3, this.sick / n) : 0) - (this.epi ? 0.1 : 0) - (O && O.ended ? 0.3 : 0) - Math.min(0.2, this.deaths / Math.max(20, this.peak) * 0.5) + (O && O.aid > 0.5 ? 0.1 : 0);
    const k = Math.min(1, dt / 30);
    this.mood.fear += (Math.max(0, Math.min(1, fearT)) - this.mood.fear) * k;
    this.mood.hope += (Math.max(0, Math.min(1, hopeT)) - this.mood.hope) * k;
    // with no food and no hope, people walk out
    if (fd < 0.3 && this.mood.hope < 0.25 && n > 0 && rand() < dt * 0.02) { const m = Math.min(n, 1 + ((rand() * 4) | 0)); this.pop -= m; this.left += m; }
    // tents go up as people come in
    const want = Math.min(N_TENT, Math.ceil(this.pop / PER_TENT) + 4);
    if (this.built < want && (this.buildT -= dt) <= 0) { this.buildT = 5; this.built++; }
  }

  /**
   * Disease in the tents. Latrines are dug as people arrive, but when more
   * come than they can dig for, or the water runs short, the camp fouls and
   * dysentery and cholera spread from tent to tent. The medical tent treats
   * with what the convoys bring. The dead are burned at the edge of the camp.
   */
  health(dt) {
    const n = this.pop, days = dt / DAY, G = this.game;
    if (!n) { this.sick = 0; return; }
    if (this.latrines < Math.ceil(n / 25) + 1 && (this.latT -= dt) <= 0) { this.latT = 25; this.latrines++; }
    const over = Math.max(0, n - this.latrines * 25) / n;
    const dry = this.water <= 0 ? 0.5 : this.water < n * 0.5 ? 0.2 : 0;
    const packed = n > this.cap ? Math.min(0.4, (n - this.cap) / Math.max(8, this.cap)) : 0;
    const ft = Math.min(1, 0.08 + over * 1.2 + dry + packed);
    this.filth += (ft - this.filth) * Math.min(1, days / (ft > this.filth ? 0.4 : 0.6));
    // new cases: dirt, and the ill passing it on (crowding makes it worse)
    const crowd = Math.max(0.6, n / Math.max(8, this.cap));
    const ex = n * days * (0.004 + this.filth * 0.12 + (this.sick / n) * (0.25 + crowd * 0.5) * (0.5 + this.filth));
    this.sick = Math.min(n, this.sick + Math.floor(ex) + (rand() < ex % 1 ? 1 : 0));
    // the medical tent
    const sd = this.sick * days;
    let cured = 0, died = 0;
    if (this.meds > 0) { this.meds = Math.max(0, this.meds - sd * 0.8); cured = sd * 2; died = sd * 0.03; }
    else { cured = sd * 0.35; died = sd * 0.14; }
    const c = Math.floor(cured) + (rand() < cured % 1 ? 1 : 0);
    this.sick = Math.max(0, this.sick - c);
    const d = Math.floor(died) + (rand() < died % 1 ? 1 : 0);
    if (d > 0) {
      this.sick = Math.max(0, this.sick - d); this.lose(d, 'disease');
      if (G.hygiene) G.hygiene.burnAt(C.x0 + 8, C.z1 - 8, 50);
    }
    // an epidemic in the camp is news
    if (!this.epi && this.sick >= Math.max(8, n * 0.15)) {
      this.epi = true;
      this.what = dry ? 'Cholera' : 'Dysentery';
      this.radio(`${this.what} in the refugee camp: ${this.sick} people are ill${this.meds > 0 ? '' : ', and the medical tent has run out of medicine'}`, true, 'warn');
      if (G.hygiene) G.hygiene.stats.epidemics++;
    } else if (this.epi && this.sick < n * 0.04) { this.epi = false; this.radio(`The ${this.what.toLowerCase()} in the refugee camp is over`, false, 'ok'); }
  }

  /** a supply convoy from outside got through (outside calls this with the relief level) */
  convoy(a) {
    if (this.state !== 'open') return;
    const n = Math.max(40, this.pop);
    this.food += n * 0.32 * a + 25 * a; this.water += n * 0.45 * a + 30 * a; this.fuel += n * 0.05 * a + 20 * a; this.unit.ammo += Math.round(200 * a); this.meds += n * 0.03 * a + 6 * a;
    this.convoys++;
  }

  update(dt) {
    const G = this.game;
    this.time += dt;
    if (!G.survival || G.survival.outbreakT < 0) return;
    if (!this.open) { if ((this.thinkT -= dt) <= 0) { this.thinkT = 5; this.tryOpen(); } return; }
    if (this.state !== 'none') {
      this.live(dt);
      this.stepBuses();
      if ((this.thinkT -= dt) <= 0) { this.thinkT = 8; this.decide(); }
      if ((this.guardT -= dt) <= 0) {
        this.guardT = 40;
        const O = G.outside;
        // once the country has gone under, the soldiers are called away
        if (O && O.ended && this.time - O.endT > DAY * 0.8 && this.guards > 0 && !this.recalled) {
          this.recalled = true;
          for (const q of G.military.soldiers) if (q && q.alive && q.unit === this.unit) { q.unit = 'camp'; this.unit.soldiers--; if (q.post) q.post.taken = null; q.post = null; G.military.walkTo(q, G.military.camp.x, G.military.camp.z); }
          this.radio('The guards at the refugee camp have been ordered back to the base', true, 'bad');
        } else if (this.state === 'open' && !this.recalled) this.manGuards();
      }
    }
    this.draw(dt);
  }

  draw(dt) {
    if (!this.open) return;
    const G = this.game;
    for (let i = 0; i < N_TENT; i++) {
      const s = this.slots[i];
      if (!s || i >= this.built) { this.tents.setMatrixAt(i, _m.makeScale(0, 0, 0)); continue; }
      _q.setFromAxisAngle(Y, s.r);
      // a tent of the overrun camp is left slumped
      const sy = this.state === 'overrun' && (i % 3 === 0) ? 0.45 : 1;
      this.tents.setMatrixAt(i, _m.compose(_v.set(s.x, this.ground(s.x, s.z), s.z), _q, _s.set(1, sy, 1)));
    }
    this.tents.instanceMatrix.needsUpdate = true;
    // people about the camp: fewer at night, all of them by the gate when a truck comes in
    const night = G.env.state.night > 0.5;
    const show = Math.min(N_FIG, Math.round(this.pop * (night ? 0.12 : 0.45)));
    for (let i = 0; i < N_FIG; i++) {
      const f = this.figState[i];
      if (i >= show) { this.figs.setMatrixAt(i, _m.makeScale(0, 0, 0)); f.w = 0; continue; }
      if (f.w <= 0) {
        const p = rand() < 0.2 ? { x: C.x1 - 14 + (rand() - 0.5) * 10, z: C.z0 + 18 + rand() * 6 } : this.spot();
        if (!f.tx) { f.x = p.x; f.z = p.z; }
        f.tx = p.x; f.tz = p.z; f.w = 4 + rand() * 18;
      }
      const dx = f.tx - f.x, dz = f.tz - f.z, d = Math.hypot(dx, dz);
      if (d > 0.3) { const sp = Math.min(d, 1.1 * dt); f.x += (dx / d) * sp; f.z += (dz / d) * sp; f.h = Math.atan2(dx, dz); f.bob += dt * 8; }
      else f.w -= dt;
      _q.setFromAxisAngle(Y, f.h);
      this.figs.setMatrixAt(i, _m.compose(_v.set(f.x, this.ground(f.x, f.z) + (d > 0.3 ? Math.abs(Math.sin(f.bob)) * 0.05 : 0), f.z), _q, _s.set(1, 1, 1)));
    }
    this.figs.instanceMatrix.needsUpdate = true;
  }

  info() {
    return {
      state: this.state, open: this.open, pop: this.pop, peak: this.peak, cap: this.cap, tents: this.built, guards: this.guards,
      arrived: this.arrived, byBus: this.byBus, byCar: this.byCar, onFoot: this.onFoot,
      quarantined: this.quarantined, slipped: this.slipped, deaths: this.deaths, froze: this.froze, starved: this.starved, outbreaks: this.outbreaks, left: this.left,
      foodDays: this.foodDays(), sick: this.sick, diseased: this.diseased, epi: this.epi ? this.what : '', latrines: this.latrines, filth: this.filth, meds: this.meds, waterDays: this.pop ? this.water / (this.pop * 1.5) : 99, fuel: this.fuel, cold: this.cold > 0.2, hunger: this.hunger > 0.5,
      fear: this.mood.fear, hope: this.mood.hope, buses: this.buses.length, convoys: this.convoys, zin: this.zin || 0,
    };
  }
}

function GR_say(G, g, text) { if (G.groups) G.groups.say(g, 'bus' + G.groups.list.indexOf(g), text, false, 'info'); }
