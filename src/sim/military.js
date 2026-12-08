import * as THREE from 'three';
import { BLOCK_Y, WORLD_HALF, HALF_ROAD } from '../config.js';
import { PartBuilder, tintMaterial, BOX } from '../util/geometry.js';
import { SITES } from '../world/outskirts.js';
import { rand } from '../util/rng.js';

const GY = -0.06;
const N_SOLDIERS = 220;
const OLIVE = 0x5d6640, SAND = 0xb8a57a, CONCRETE = 0xc9c6bd, WIRE = 0x3a3c3e;
const CONVOY = 4;                       // trucks in the first convoy
const CARGO = { soldiers: 16, ammo: 2500, fuel: 900 };
const BLOCK_SOLDIERS = [0, 2, 4, 2];    // soldiers delivered with each build stage of a roadblock
const ROAD_NAMES = { 'x-1': 'west', 'x1': 'east', 'z-1': 'north', 'z1': 'south' };

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const Y = new THREE.Vector3(0, 1, 0);

function soldierGeometry() {
  const b = new PartBuilder();
  b.box(0.17, 0.82, 0.22, -0.12, 0.41, 0, { color: 0x4f5638 });
  b.box(0.17, 0.82, 0.22, 0.12, 0.41, 0, { color: 0x4f5638 });
  b.box(0.48, 0.62, 0.28, 0, 1.13, 0, { color: 0x5d6640 });
  b.box(0.52, 0.4, 0.32, 0, 1.18, 0, { color: 0x3f4530 }); // vest
  b.box(0.22, 0.24, 0.22, 0, 1.58, 0, { color: 0xc89f7e });
  b.box(0.3, 0.13, 0.3, 0, 1.73, 0, { color: 0x4a5233 });   // helmet
  b.box(0.08, 0.1, 0.95, 0.18, 1.2, 0.3, { color: 0x1e1f21, rot: [0.25, 0, 0] }); // rifle
  return b.build();
}

/**
 * The army: once the outbreak is public it seals every road out of the region.
 * A convoy comes in from the south and sets up a camp by the south road; its trucks
 * then shuttle concrete, wire and soldiers out to the eight roads at the edge of the map.
 * Trucks burn fuel from the camp's stock (or whatever a petrol station still holds);
 * soldiers carry a limited amount of ammunition and walk when the trucks are dry.
 */
const COIL = new THREE.TorusGeometry(0.45, 0.018, 3, 14);

export class Military {
  constructor(game) {
    this.game = game;
    this.group = new THREE.Group();
    this.mat = tintMaterial({ roughness: 0.85 });
  }

  build(scene) {
    scene.add(this.group);
    const mat = tintMaterial({ roughness: 0.8, snow: 0.2 });
    this.mesh = new THREE.InstancedMesh(soldierGeometry(), mat, N_SOLDIERS);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
    this.reset();
  }

  reset() {
    for (const o of [...this.group.children]) { this.group.remove(o); o.geometry.dispose(); }
    const T = this.game.terrain;
    if (T) { if (!this.solid0) this.solid0 = T.solid.slice(); else T.solid.set(this.solid0); }
    this.active = false; this.time = 0; this.deployT = Infinity; this.spawned = 0; this.campPower = false; this.genAt = null;
    this.soldiers = []; this.trucks = []; this.rises = []; this.runners = []; this.scanT = 0; this.lastToast = {};
    const C = SITES.camp, tr = this.game.traffic;
    this.camp = { stage: 0, ammo: 0, fuel: 0, x: (C.x0 + C.x1) / 2, z: (C.z0 + C.z1) / 2, gates: tr.edgesAt(C.road, C.gate), posts: [], slots: [] };
    // where idle trucks park inside the gate
    for (const dz of [-12, 12]) for (const dx of [11, 17.5]) this.camp.slots.push({ x: C.x0 + dx, z: C.gate + dz, truck: null });
    this.dispatchT = 0;
    // guard posts along the inside of the camp fence, then rows by the tents
    for (const dz of [-14, -4, 4, 14]) this.camp.posts.push({ x: C.x0 + 4, z: C.gate + dz, h: -Math.PI / 2 });
    for (const fx of [0.3, 0.7]) this.camp.posts.push({ x: C.x0 + (C.x1 - C.x0) * fx, z: C.z1 - 4, h: 0 }, { x: C.x0 + (C.x1 - C.x0) * fx, z: C.z0 + 4, h: Math.PI });
    for (const fz of [0.3, 0.7]) this.camp.posts.push({ x: C.x1 - 4, z: C.z0 + (C.z1 - C.z0) * fz, h: Math.PI / 2 });
    // the rest wait between the tent rows for a ride out
    for (const z of [C.z0 + 19, C.gate - 4, C.gate + 4, C.z1 - 19]) for (let k = 0; k < 9; k++) this.camp.posts.push({ x: C.x0 + 26 + k * 4, z: z + (k % 2) * 1.2, h: rand() * 6.28, idle: true });
    this.blocks = [];
    this.searchlights = []; this.floods = [];
    for (const ax of ['z', 'x']) for (const d of [-1, 1]) for (const c of [-128, 128]) {
      const a = d * SITES.block, x = ax === 'x' ? a : c, z = ax === 'x' ? c : a;
      const lanes = tr.edgesAt(x, z), out = lanes.find((l) => (ax === 'x' ? l.e.dx : l.e.dz) === d), inn = lanes.find((l) => l !== out);
      if (!out || !inn) continue;
      const side = c > 0 ? 'right' : 'left';
      this.blocks.push({ id: this.blocks.length, ax, d, c, a, x, z, out, inn, stage: 0, ammo: 0, pending: null, soldiers: 0,
        name: `${ROAD_NAMES[ax + d]} road (${ax === 'x' ? (c < 0 ? 'north' : 'south') : (c < 0 ? 'west' : 'east')} lane)`, side });
    }
    for (const b of this.blocks) for (const l of [b.out, b.inn]) delete l.e.block;
    for (let i = 0; i < N_SOLDIERS; i++) this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  get sealed() { return this.blocks.filter((b) => b.stage > 0).length; }
  get ammo() { return Math.round(this.camp.ammo + this.blocks.reduce((s, b) => s + b.ammo, 0) + this.soldiers.reduce((s, q) => s + (q.alive ? q.ammo : 0), 0)); }
  get alive() { return this.soldiers.filter((q) => q.alive).length; }

  toast(key, text, kind = 'info', every = 20) {
    if (this.time - (this.lastToast[key] ?? -999) < every) return;
    this.lastToast[key] = this.time;
    this.game.ui.radio('army', text, true, kind);
  }

  // ------------------------------------------------------------ events
  onAlert() {
    if (this.active) return;
    this.active = true;
    this.deployT = this.time + 14;
    this.game.ui.radio('army', 'The army is on its way: every road out of the region will be closed', true, 'boom');
  }
  onBreakout(c) {
    if (!this.runners.includes(c)) this.runners.push(c);
    if (this.game.isVisible(c.x, c.z)) this.toast('run', 'A driver tries to get round the roadblock', 'warn', 8);
  }
  onEscaped(c) {
    this.game.stats.breakouts++;
    this.toast('esc', 'A car slipped through the cordon', 'warn', 15);
  }
  onTruckDry(c) {
    const m = c.mil; if (!m) return;
    this.toast('dry', c.fuel <= 0 ? 'An army truck has run out of fuel: its soldiers go on on foot' : 'An army truck is stuck: its soldiers go on on foot', 'warn', 10);
    if (m.slot) { m.slot.truck = null; m.slot = null; }
    m.dry = true;
    // whoever rides along walks the rest of the way
    const goal = m.job ? m.job.block : null;
    for (let k = 0; k < m.cargo.soldiers; k++) {
      const q = this.addSoldier(c.x + (rand() - 0.5) * 3, c.z + (rand() - 0.5) * 3, m.cargo.ammoEach || 90);
      if (!q) break;
      if (goal) this.assignToBlock(q, goal); else this.assignToCamp(q);
    }
    if (goal) { goal.ammo += m.cargo.ammo; goal.pending = null; } else this.camp.ammo += m.cargo.ammo;
    m.cargo = { soldiers: 0, ammo: 0, fuel: 0 };
  }
  riseLater(x, z) { this.rises.push({ x, z, t: this.time + 4 + rand() * 8 }); }

  // ------------------------------------------------------------ trucks
  spawnTruck() {
    const tr = this.game.traffic;
    // in from the south, along the south road past the camp
    const lane = tr.edgesAt(SITES.camp.road, WORLD_HALF - 40).find((l) => l.e.dz < 0);
    if (!lane) return null;
    if (lane.e.cars.some((o) => o.s < 16) || tr.cars.some((o) => o.mil && Math.hypot(o.x - lane.e.sx, o.z - lane.e.sz) < 14)) return null;
    const c = tr.alloc(2); if (!c) return null;
    Object.assign(c, { edge: lane.e, s: 1, v: 6, vmax: 11, fuel: c.tank * 0.9, prio: true, mil: { cargo: { ...CARGO, campStage: 1 }, job: null } });
    tr.constructor.onEdge(lane.e, 1, c); c.heading = c.h;
    lane.e.cars.push(c); tr.cars.push(c);
    this.trucks.push(c);
    this.toCamp(c);
    return c;
  }

  /**
   * The camp has no grid: lights, radios, the field kitchen and the cold store run
   * on its generator, ~12 l of diesel an hour out of the camp's fuel dump, for as
   * long as there are soldiers in the camp to run it.
   */
  campGenerator(dt) {
    const C = this.camp, G = this.game;
    const manned = this.active && C.stage >= 2 && this.soldiers.some((q) => q && q.alive && q.unit === 'camp');
    const on = manned && C.fuel > 0;
    if (on) {
      C.fuel = Math.max(0, C.fuel - dt * 0.6);
      if (this.genAt && rand() < dt * 2 && G.isVisible && G.isVisible(this.genAt.x, this.genAt.z))
        G.fx.smoke.emit(this.genAt.x, this.genAt.y, this.genAt.z, (rand() - 0.5) * 0.3, 1.4, (rand() - 0.5) * 0.3, 2.5, 0.3, 1.8, [0.2, 0.2, 0.2, 0.45], [0.5, 0.5, 0.5, 0], 0.6, 0.3);
    }
    if (on !== this.campPower) {
      this.campPower = on;
      if (on) G.ui.radio('army', 'Camp generator running: lights and radios on');
      else if (manned) G.ui.radio('army', 'The camp generator has run dry: the camp is dark', true, 'warn');
    }
  }

  gateFor(c) {
    const tr = this.game.traffic;
    let best = this.camp.gates[0], bd = Infinity;
    for (const g of this.camp.gates) { const d = tr.routeLen(c, g.e, g.s); if (d < bd) { bd = d; best = g; } }
    return best;
  }
  toCamp(c) {
    const g = this.gateFor(c);
    this.game.traffic.sendTo(c, g.e, g.s, 10, (cc) => this.atCamp(cc));
  }

  /** a truck pulls up at the camp gate: unload, refuel, take the next job */
  atCamp(c) {
    const m = c.mil, C = this.camp;
    if (m.cargo.campStage && C.stage < 4) {
      C.stage++;
      this.buildCamp(C.stage);
      if (C.stage === 1) this.game.ui.radio('army', 'The army is setting up camp by the south road', true);
      else this.game.ui.radio('army', ['', '', 'Camp: tents are up, more troops arriving', 'Camp: watchtowers and fuel dump in place', 'Camp: helipad finished'][C.stage]);
    }
    for (let k = 0; k < m.cargo.soldiers; k++) { const q = this.addSoldier(c.x + (rand() - 0.5) * 4, c.z + (rand() - 0.5) * 4, 90); if (q) this.assignToCamp(q); }
    C.ammo += m.cargo.ammo; C.fuel += m.cargo.fuel;
    m.cargo = { soldiers: 0, ammo: 0, fuel: 0 };
    const need = c.tank - c.fuel, l = Math.min(need, C.fuel);
    c.fuel += l; C.fuel -= l;
    if (C.fuel < 400 && l < need) this.toast('fuel', 'The army camp is running out of fuel', 'warn', 60);
    this.assign(c);
  }

  /** what the camp should send a truck out with next */
  nextJob() {
    const C = this.camp;
    let best = null, bs = -Infinity;
    for (const b of this.blocks) {
      if (b.pending) continue;
      let score = -Infinity, kind = null;
      if (b.stage < 3) { score = 100 - b.stage * 40 - Math.hypot(b.x - C.x, b.z - C.z) * 0.02; kind = 'build'; }
      else if (b.ammo < 150 && C.ammo > 300) { score = 10; kind = 'supply'; }
      else if (b.soldiers < 4 && this.idleCamp().length > 2) { score = 5; kind = 'supply'; }
      if (score > bs) { bs = score; best = { block: b, kind }; }
    }
    return best;
  }
  idleCamp() { return this.soldiers.filter((q) => q.alive && q.unit === 'camp' && q.post && q.post.idle && q.st === 'guard'); }

  /** at the gate: off on the next job, or into the camp to wait for one */
  assign(c) {
    const tr = this.game.traffic, m = c.mil;
    m.job = null;
    // dry camp: try a petrol station on the way
    if (c.fuel < c.tank * 0.35) {
      const st = tr.findStation(c, 60);
      if (st) { tr.sendTo(c, st.e, st.s, 10, (cc) => { tr.fillUp(cc, st.st); this.toCamp(cc); }); return; }
    }
    const job = c.fuel > 25 ? this.nextJob() : null;
    if (job) this.load(c, job);
    else this.park(c);
  }
  park(c) {
    const C = SITES.camp, slot = this.camp.slots.find((s) => !s.truck);
    if (!slot) { c.hold = 8; c.holdFn = (cc) => this.assign(cc); return; }
    slot.truck = c; c.mil.slot = slot;
    this.game.traffic.release(c);
    c.drive = { pts: [{ x: C.x0 - 4, z: C.gate }, { x: C.x0 + 5, z: C.gate }, { x: slot.x, z: C.gate + Math.sign(slot.z - C.gate) * 4 }, { x: slot.x, z: slot.z }], fn: null };
  }
  /** a parked truck leaves the camp for job */
  unpark(c, job) {
    const tr = this.game.traffic, C = SITES.camp;
    let g = this.camp.gates[0], bd = Infinity;
    for (const q of this.camp.gates) { const D = tr.distTo(job.block.out.e.from); const d = q.e.len - q.s + D[q.e.to.id]; if (d < bd) { bd = d; g = q; } }
    if (g.e.cars.some((o) => Math.abs(o.s - g.s) < 14)) return false;
    const lx = g.e.sx + g.e.dx * g.s, lz = g.e.sz + g.e.dz * g.s;
    c.mil.slot.truck = null; c.mil.slot = null;
    c.drive = { pts: [{ x: C.x0 + 5, z: C.gate }, { x: C.x0 - 4, z: C.gate }, { x: lx - g.e.dx * 5, z: lz - g.e.dz * 5 + 0 }, { x: lx, z: lz }],
      fn: (cc) => { tr.putOnLane(cc, g.e, g.s); this.load(cc, job); } };
    job.block.pending = c;
    return true;
  }
  load(c, job) {
    const tr = this.game.traffic, m = c.mil;
    const b = job.block, idle = this.idleCamp();
    const want = job.kind === 'build' ? BLOCK_SOLDIERS[b.stage + 1] : Math.max(0, 4 - b.soldiers);
    const n = Math.min(want, Math.max(0, idle.length - 2));
    for (let k = 0; k < n; k++) this.removeSoldier(idle[k]); // they climb in the back
    const ammo = Math.min(this.camp.ammo, job.kind === 'build' ? 500 : 700);
    this.camp.ammo -= ammo;
    m.cargo = { soldiers: n, ammo, fuel: 0 };
    m.job = job; b.pending = c;
    tr.sendTo(c, b.out.e, b.out.s - 16, 12, (cc) => this.atBlock(cc));
  }

  /** unloading at a roadblock: barriers go up, soldiers take their posts */
  atBlock(c) {
    const m = c.mil, job = m.job, b = job.block;
    b.pending = null;
    if (job.kind === 'build' && b.stage < 3) {
      b.stage++;
      this.buildBlock(b);
      if (b.stage === 1) {
        b.out.e.block = b.out.s - 2; b.inn.e.block = b.inn.s - 2;
        const n = this.sealed;
        this.game.ui.radio('army', n === this.blocks.length ? 'The cordon is closed: no road leads out of the region any more' : `Roadblock on the ${b.name}: ${n}/${this.blocks.length} roads closed`, true, n === this.blocks.length ? 'boom' : 'info');
      }
    }
    b.ammo += m.cargo.ammo;
    for (let k = 0; k < m.cargo.soldiers; k++) { const q = this.addSoldier(c.x + (rand() - 0.5) * 3, c.z + (rand() - 0.5) * 3, 90); if (q) this.assignToBlock(q, b); }
    m.cargo = { soldiers: 0, ammo: 0, fuel: 0 };
    m.job = null;
    this.toCamp(c);
  }

  // ------------------------------------------------------------ soldiers
  addSoldier(x, z, ammo) {
    let i = this.soldiers.findIndex((q) => !q.alive);
    if (i < 0) { if (this.soldiers.length >= N_SOLDIERS) return null; i = this.soldiers.length; this.soldiers.push(null); }
    const q = { i, x, z, h: 0, alive: true, st: 'guard', path: [], post: null, unit: null, ammo, cd: rand(), scan: rand() * 0.5, bob: rand() * 6 };
    this.soldiers[i] = q;
    return q;
  }
  removeSoldier(q) {
    q.alive = false;
    if (q.post) q.post.taken = null;
    if (q.unit && q.unit !== 'camp') q.unit.soldiers--;
  }
  assignToCamp(q) {
    if (q.unit && q.unit !== 'camp') q.unit.soldiers--;
    q.unit = 'camp';
    const p = this.camp.posts.find((pp) => !pp.taken && !pp.idle) || this.camp.posts.find((pp) => !pp.taken);
    if (q.post) q.post.taken = null;
    q.post = p || null; if (p) p.taken = q;
    this.walkTo(q, p ? p.x : this.camp.x, p ? p.z : this.camp.z);
  }
  blockPosts(b) {
    if (!b.posts) {
      const P = (u, v, h) => { const w = this.local(b, u, v); return { x: w.x, z: w.z, h: this.outH(b) + h }; };
      b.posts = [P(-7, -11, 0), P(-7, 11, 0), P(-3, -3, 0), P(-3, 3, 0), P(-10, -16, 0.5), P(-10, 16, -0.5), P(-14, -9, 0), P(-14, 9, 0)];
    }
    return b.posts;
  }
  assignToBlock(q, b) {
    if (q.unit && q.unit !== 'camp') q.unit.soldiers--;
    q.unit = b; b.soldiers++;
    if (q.post) q.post.taken = null;
    const p = this.blockPosts(b).find((pp) => !pp.taken);
    q.post = p || null; if (p) p.taken = q;
    const t = p || this.local(b, -12, (rand() - 0.5) * 20);
    this.walkTo(q, t.x, t.z);
  }
  /** roadblock-local coordinates: u outward along the road from the barrier line, v across */
  local(b, u, v) { return b.ax === 'x' ? { x: b.a + u * b.d, z: b.c + v } : { x: b.c + v, z: b.a + u * b.d }; }
  outH(b) { return b.ax === 'x' ? (b.d > 0 ? Math.PI / 2 : -Math.PI / 2) : (b.d > 0 ? 0 : Math.PI); }

  /** walk along the roads (on the verge) to (x, z) */
  walkTo(q, x, z, o = 9) {
    const tr = this.game.traffic;
    q.path = [];
    if (Math.hypot(x - q.x, z - q.z) > 60) {
      const near = (px, pz) => { let best = null, bd = Infinity; for (const n of tr.nodes) { const d = Math.hypot(n.x - px, n.z - pz); if (d < bd) { bd = d; best = n; } } return best; };
      const a = near(q.x, q.z), t = near(x, z), D = tr.distTo(t);
      let n = a, guard = 0;
      while (n && n !== t && guard++ < 60) {
        let nx = null, nd = Infinity;
        for (const e of n.out) if (D[e.to.id] + e.len < nd) { nd = D[e.to.id] + e.len; nx = e; }
        if (!nx) break;
        // keep to the right-hand verge
        q.path.push({ x: n.x + nx.rx * o, z: n.z + nx.rz * o }, { x: nx.to.x - nx.dx * 10 + nx.rx * o, z: nx.to.z - nx.dz * 10 + nx.rz * o });
        n = nx.to;
      }
    }
    q.path.push({ x, z });
    q.st = 'walk';
  }

  // ------------------------------------------------------------ structures
  add(pb) {
    const mesh = new THREE.Mesh(pb.build(), this.mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.group.add(mesh);
  }
  solid(x0, z0, x1, z1) {
    const T = this.game.terrain; if (!T) return;
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += 1) for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z += 1) {
      const i = Math.floor((x + T.half) / T.res), j = Math.floor((z + T.half) / T.res);
      if (i >= 0 && j >= 0 && i < T.n && j < T.n) T.solid[i + j * T.n] = 1;
    }
  }
  tent(pb, x, z, w, d, rot, col = OLIVE) {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    pb.box(w, 1.6, d, x, GY + 0.8, z, { color: col, rot: [0, rot, 0] });
    for (const s of [-1, 1]) pb.box(w * 0.56, 0.12, d, x + cs * s * w * 0.24, GY + 2.15, z - sn * s * w * 0.24, { color: col, rot: [0, rot, s * -0.62] });
    const hx = (Math.abs(cs) * w + Math.abs(sn) * d) / 2, hz = (Math.abs(sn) * w + Math.abs(cs) * d) / 2;
    this.solid(x - hx, z - hz, x + hx, z + hz);
  }
  /** a searchlight on a watchtower, sweeping the ground in direction dir */
  light(x, z, dir, camp = false) { this.searchlights.push({ x, y: GY + 8.5, z, dir, arc: 0.85, reach: 36, speed: 0.3 + rand() * 0.25, ph: rand() * 6, target: -1, camp }); }
  sandbags(pb, x, z, w, d) {
    for (const [bx, bz, bw, bd] of [[x, z - d / 2, w, 0.7], [x, z + d / 2, w, 0.7], [x - w / 2, z, 0.7, d], [x + w / 2, z, 0.7, d]]) pb.box(bw, 1.1, bd, bx, GY + 0.55, bz, { color: SAND });
  }
  tower(pb, x, z) {
    for (const [lx, lz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) pb.box(0.25, 6, 0.25, x + lx, GY + 3, z + lz, { color: 0x6b5a44 });
    pb.box(3.6, 0.3, 3.6, x, GY + 6, z, { color: 0x6b5a44 });
    pb.box(3.6, 1.1, 0.15, x, GY + 6.7, z - 1.75, { color: SAND }); pb.box(3.6, 1.1, 0.15, x, GY + 6.7, z + 1.75, { color: SAND });
    pb.box(0.15, 1.1, 3.6, x - 1.75, GY + 6.7, z, { color: SAND }); pb.box(0.15, 1.1, 3.6, x + 1.75, GY + 6.7, z, { color: SAND });
    for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) pb.box(0.12, 2, 0.12, x + lx, GY + 7.6, z + lz, { color: 0x6b5a44 });
    pb.box(4, 0.2, 4, x, GY + 8.7, z, { color: OLIVE });
    pb.box(0.5, 0.35, 0.5, x + 1.5, GY + 8.3, z + 1.5, { color: 0xfff4d8, emit: 4 }); // searchlight
    this.solid(x - 2, z - 2, x + 2, z + 2);
  }

  buildCamp(stage) {
    const C = SITES.camp, pb = new PartBuilder(), x0 = C.x0, x1 = C.x1, z0 = C.z0, z1 = C.z1;
    if (stage === 1) {
      pb.box(x1 - x0, 0.1, z1 - z0, (x0 + x1) / 2, GY + 0.04, (z0 + z1) / 2, { color: 0xa79f86 });
      pb.box(C.road + HALF_ROAD - x0 + 2, 0.1, 12, (C.road + HALF_ROAD + x0) / 2, GY + 0.045, C.gate, { color: 0x8e8a80 });
      // fence (2.4 m mesh on posts) with the gate facing the road
      const fence = (ax0, az0, ax1, az1) => {
        const len = Math.hypot(ax1 - ax0, az1 - az0), n = Math.ceil(len / 4);
        pb.box(Math.max(0.06, Math.abs(ax1 - ax0)), 2.2, Math.max(0.06, Math.abs(az1 - az0)), (ax0 + ax1) / 2, GY + 1.2, (az0 + az1) / 2, { color: 0x7f868c });
        for (let k = 0; k <= n; k++) pb.box(0.12, 2.5, 0.12, ax0 + (ax1 - ax0) * k / n, GY + 1.25, az0 + (az1 - az0) * k / n, { color: 0x55595e });
        this.solid(ax0, az0, ax1, az1);
      };
      fence(x0, z0, x1, z0); fence(x0, z1, x1, z1); fence(x1, z0, x1, z1);
      fence(x0, z0, x0, C.gate - 7); fence(x0, C.gate + 7, x0, z1);
      this.sandbags(pb, x0 + 3, C.gate - 10, 4, 3); this.sandbags(pb, x0 + 3, C.gate + 10, 4, 3);
      pb.box(0.2, 0.2, 12, x0 - 1, GY + 1.0, C.gate, { color: 0xd64a3a }); // boom gate
      for (const dz of [-5, 5]) pb.box(1.2, 0.8, 1.2, x0 - 9, GY + 0.4, C.gate + dz * 2.2, { color: CONCRETE });
    } else if (stage === 2) {
      // two tight rows of tents along the south fence, the command tent by the fuel dump
      for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) this.tent(pb, x0 + 30 + k * 8.5, z0 + 12 + r * 14, 6, 10, 0);
      this.tent(pb, x1 - 12, C.gate + 4, 10, 16, 0, 0x6b6f4a); // command tent
      pb.box(0.12, 9, 0.12, x0 + 12, GY + 4.5, C.gate, { color: 0xd8d8d8 });
      pb.box(0.05, 1.2, 1.9, x0 + 12, GY + 8.3, C.gate + 1, { color: 0x3a6a3a });
      // the camp's generator set (100 kVA on a trailer) beside the command tent, with its own bowser
      const gx = x1 - 24, gz = C.gate + 14;
      pb.box(4.2, 0.3, 2.0, gx, GY + 0.55, gz, { color: 0x2c2f31 });
      pb.box(3.8, 1.7, 1.8, gx, GY + 1.55, gz, { color: 0x56603f });
      pb.box(0.05, 1.0, 1.4, gx - 1.93, GY + 1.55, gz, { color: 0x2f3328 });
      pb.box(0.14, 0.9, 0.14, gx + 1.4, GY + 2.85, gz, { color: 0x5b5551 });
      for (const w of [-1, 1]) pb.box(0.8, 0.8, 0.25, gx - 0.6, GY + 0.4, gz + w * 1.05, { color: 0x1d1e20 });
      pb.box(3, 1.2, 1.6, gx, GY + 0.9, gz + 3.4, { color: 0x3f4630 }); // fuel bowser
      this.genAt = { x: gx + 1.4, y: GY + 3.3, z: gz };
      this.solid(gx - 2.2, gz - 1.2, gx + 2.2, gz + 4.4);
      // floodlight masts over the tent lines and the vehicle yard
      for (const [fx, fz] of [[x0 + 14, C.gate - 10], [x0 + 14, C.gate + 10], [x0 + 43, C.gate], [x0 + 43, z0 + 19], [x0 + 43, z1 - 19]]) {
        pb.box(0.18, 7, 0.18, fx, GY + 3.5, fz, { color: 0x55595e });
        pb.box(1.1, 0.4, 0.5, fx, GY + 7.1, fz, { color: 0xfff6dc, emit: 3 });
        this.floods.push({ x: fx, z: fz, r: 22 });
      }
    } else if (stage === 3) {
      this.tower(pb, x0 + 4, z0 + 4); this.tower(pb, x1 - 4, z1 - 4);
      this.light(x0 + 5.5, z0 + 5.5, Math.atan2(-1, -1), true); this.light(x1 - 2.5, z1 - 2.5, Math.atan2(1, 1), true);
      for (let k = 0; k < 3; k++) pb.box(5, 1.2, 7, x1 - 8, GY + 0.6, z1 - 10 - k * 8.5, { color: 0x1d1e20 }); // fuel bladders
      for (let k = 0; k < 6; k++) pb.box(1.4, 0.8 + (k % 2) * 0.8, 1, x0 + 14 + (k % 3) * 2, GY + 0.4 + (k % 2) * 0.4, z1 - 8 - Math.floor(k / 3) * 2, { color: 0x4a5233 }); // ammo crates
      this.solid(x1 - 11, z1 - 31, x1 - 5, z1 - 6);
    } else if (stage === 4) {
      const hx = x1 - 11, hz = z0 + 13;
      pb.box(16, 0.12, 16, hx, GY + 0.07, hz, { color: 0x6f6f6c });
      pb.box(1.2, 0.13, 7, hx - 2.6, GY + 0.08, hz, { color: 0xf3f1e8 }); pb.box(1.2, 0.13, 7, hx + 2.6, GY + 0.08, hz, { color: 0xf3f1e8 }); pb.box(5, 0.13, 1.2, hx, GY + 0.08, hz, { color: 0xf3f1e8 });
      for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) this.tent(pb, x0 + 30 + k * 8.5, z1 - 26 + r * 14, 6, 10, 0);
    }
    this.add(pb);
  }

  buildBlock(b) {
    const pb = new PartBuilder(), L = (u, v) => this.local(b, u, v);
    const rot = b.ax === 'x' ? 0 : Math.PI / 2; // rotation that lays a "v" box across the road
    const across = (u, v, len, h, w, col, y = GY) => { const p = L(u, v); pb.box(w, h, len, p.x, y + h / 2, p.z, { color: col, rot: [0, rot, 0] }); };
    if (b.stage === 1) {
      // staggered concrete barriers right across the carriageway and verges, stop signs
      for (let k = -4; k < 4; k++) { across(0, k * 2 + 1, 1.8, 0.9, 0.6, CONCRETE, 0); across(3, k * 2 + 2, 1.8, 0.9, 0.6, CONCRETE, 0); }
      for (const v of [-6.8, 6.8]) { const p = L(-3, v); pb.box(0.1, 2.2, 0.1, p.x, 1.1, p.z, { color: 0x5c6066 }); pb.box(0.9, 0.9, 0.08, p.x, 2.2, p.z, { color: 0xc2463b, rot: [0, this.outH(b), 0] }); }
      const a = L(-1, -9), c = L(4, 9); this.solid(a.x, a.z, c.x, c.z);
    } else if (b.stage === 2) {
      // sandbag nests either side, coils of wire out across the fields
      for (const v of [-11, 11]) { const p = L(-7, v); this.sandbags(pb, p.x, p.z, 4, 4); }
      for (const s of [-1, 1]) {
        // concertina wire: overlapping coils of razor wire, each slightly tilted so they cross
        for (let v = 9, k = 0; v < 46; v += 0.42, k++) {
          const p = L(1.5, s * v);
          pb.add(COIL, { color: WIRE, pos: [p.x, GY + 0.46, p.z], rot: [0, (b.ax === 'x' ? 0 : Math.PI / 2) + (k % 2 ? 0.3 : -0.3), 0] });
        }
        const a = L(1, s * 9), c = L(2, s * 46); this.solid(a.x, a.z, c.x, c.z);
      }
      const t = L(-16, b.side === 'left' ? 16 : -16); this.tent(pb, t.x, t.z, 6, 8, b.ax === 'x' ? Math.PI / 2 : 0);
    } else if (b.stage === 3) {
      const t = L(-9, -20); this.tower(pb, t.x, t.z);
      this.light(t.x + 1.5, t.z + 1.5, this.outH(b));
      const t2 = L(-20, 18); this.tent(pb, t2.x, t2.z, 6, 8, b.ax === 'x' ? Math.PI / 2 : 0);
      for (let k = 0; k < 4; k++) { const p = L(-12 - (k % 2) * 1.6, 12 + Math.floor(k / 2) * 1.2); pb.box(1.4, 0.8, 1, p.x, GY + 0.4, p.z, { color: 0x4a5233 }); }
    }
    this.add(pb);
  }

  // ------------------------------------------------------------ update
  update(dt) {
    this.time += dt;
    const G = this.game, P = G.peds, tr = G.traffic;
    this.campGenerator(dt);
    if (this.active && this.spawned < CONVOY && this.time > this.deployT) {
      if (this.spawnTruck()) { this.spawned++; this.deployT = this.time + 5; if (this.spawned === 1) G.ui.radio('army', 'An army convoy is coming in on the south road', true); }
    }
    for (let k = this.trucks.length - 1; k >= 0; k--) {
      const c = this.trucks[k];
      if (!c.alive) { // blown up
        if (c.mil.job) c.mil.job.block.pending = null;
        if (c.mil.slot) c.mil.slot.truck = null;
        this.trucks.splice(k, 1);
      }
    }
    // trucks waiting in the camp go out when there is work
    if ((this.dispatchT -= dt) <= 0) {
      this.dispatchT = 2;
      for (const c of this.trucks) {
        if (!c.alive || c.abandoned || !c.mil.slot || !c.drive || c.drive.pts.length) continue;
        if (c.fuel < c.tank * 0.95 && this.camp.fuel > 1) { const l = Math.min(c.tank - c.fuel, this.camp.fuel); c.fuel += l; this.camp.fuel -= l; }
        const job = c.fuel > 25 ? this.nextJob() : null;
        if (job) { this.unpark(c, job); break; }
      }
      // running low out on a job: fill up at a petrol station on the way (or drain a car), then carry on
      const tr = this.game.traffic;
      for (const c of this.trucks) {
        const m = c.mil;
        if (!c.alive || c.abandoned || c.drive || c.off || c.hold || m.refuel || !m.job || c.fuel > c.tank * 0.3) continue;
        const st = tr.findStation(c, 40), job = m.job, b = job.block;
        const resume = (cc) => { cc.mil.refuel = false; if (cc.mil.job === job) tr.sendTo(cc, b.out.e, b.out.s - 16, 12, (q) => this.atBlock(q)); };
        m.refuel = true;
        if (st && tr.routeLen(c, st.e, st.s) < 900) tr.sendTo(c, st.e, st.s, 10, (cc) => { tr.fillUp(cc, st.st); resume(cc); });
        else if (tr.siphon(c, 40)) { const fn = c.holdFn; c.holdFn = (cc) => { fn(cc); resume(cc); }; }
        else m.refuel = false;
      }
    }
    for (let k = this.rises.length - 1; k >= 0; k--) if (this.time > this.rises[k].t) { P.riseAt(this.rises[k].x, this.rises[k].z); this.rises.splice(k, 1); }
    // people running the cordon: anything driving cross-country out near the edge of the map
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 0.5;
      this.runners = this.runners.filter((c) => c.alive && !c.abandoned && c.off);
      for (const c of tr.cars) if (c.off && !c.abandoned && !c.mil && Math.max(Math.abs(c.x), Math.abs(c.z)) > SITES.block - 140 && !this.runners.includes(c)) this.runners.push(c);
    }
    const night = G.env.state.night > 0.5;
    for (const q of this.soldiers) if (q && q.alive) this.soldier(q, dt, night);
    this.draw();
  }

  soldier(q, dt, night) {
    const G = this.game, P = G.peds;
    if (q.st === 'walk') {
      const t = q.path[0];
      const dx = t.x - q.x, dz = t.z - q.z, d = Math.hypot(dx, dz);
      const sp = 1.5 * dt;
      if (d < sp + 0.05) {
        q.x = t.x; q.z = t.z; q.path.shift();
        if (!q.path.length) {
          q.st = 'guard';
          if (q.post) q.h = q.post.h;
          if (q.rearm) {
            // restocked at the camp: back out to the post
            q.rearm = false;
            const l = Math.min(this.camp.ammo, 120 - q.ammo); q.ammo += l; this.camp.ammo -= l;
            if (q.post) this.walkTo(q, q.post.x, q.post.z);
          }
        }
      } else { q.x += (dx / d) * sp; q.z += (dz / d) * sp; q.h = Math.atan2(dx, dz); }
      q.bob += dt * 9;
    }
    q.cd -= dt; q.scan -= dt;
    if (q.scan > 0) return;
    q.scan = 0.45 + rand() * 0.15;
    // the dead up close: a rifle butt, or a bite
    const near = P.nearestZombie(q.x, q.z, 1.5);
    if (near >= 0) {
      if (rand() < 0.55) P.shoot(near, q.x, q.z);
      else { this.die(q); return; }
    }
    if (q.cd > 0) return;
    // out of rounds: draw from the post's stock, else walk back to camp for more
    if (q.ammo <= 0) {
      const u = q.unit;
      if (u && u !== 'camp' && u.ammo > 0) { const l = Math.min(u.ammo, 90); q.ammo += l; u.ammo -= l; }
      else if (u === 'camp' && this.camp.ammo > 0) { const l = Math.min(this.camp.ammo, 90); q.ammo += l; this.camp.ammo -= l; }
      else if (u && u !== 'camp' && this.camp.ammo > 0 && q.st === 'guard' && !q.rearm) {
        q.rearm = true; this.walkTo(q, this.camp.x, this.camp.z);
        this.toast('ammo' + u.id, `Soldiers at the ${u.name} roadblock are out of ammunition`, 'warn', 60);
      }
      if (q.ammo <= 0) return;
    }
    const range = night ? 32 : 48;
    // a car running the roadblock
    for (const c of this.runners) {
      const d = Math.hypot(c.x - q.x, c.z - q.z);
      if (d > (night ? 70 : 130) || c.abandoned) continue;
      const r = Math.min(q.ammo, 3);
      q.ammo -= r; G.stats.rounds += r; q.cd = 0.7 + rand() * 0.5;
      q.h = Math.atan2(c.x - q.x, c.z - q.z);
      const hit = rand() < 0.55 - d / 400;
      G.onPersonShot(q.x, q.z, c.x, c.z, false);
      P.makeNoise(-1, q.x, q.z, 80, true);
      if (hit) G.traffic.shootCar(c);
      return;
    }
    const z = P.nearestZombie(q.x, q.z, range);
    if (z >= 0) {
      const d = Math.hypot(P.x[z] - q.x, P.z[z] - q.z);
      const r = Math.min(q.ammo, rand() < 0.3 ? 2 : 1);
      q.ammo -= r; G.stats.rounds += r; q.cd = 0.8 + rand() * 0.6;
      q.h = Math.atan2(P.x[z] - q.x, P.z[z] - q.z);
      const hit = rand() < 0.75 - d / 120;
      G.onPersonShot(q.x, q.z, P.x[z], P.z[z], hit);
      P.makeNoise(-1, q.x, q.z, 70, true); // gunfire draws the dead in
      if (hit) P.shoot(z, q.x, q.z);
    }
  }

  die(q) {
    this.removeSoldier(q);
    this.game.stats.soldiersLost++;
    this.riseLater(q.x, q.z);
    if (this.game.isVisible(q.x, q.z)) this.toast('kia', 'A soldier has been bitten', 'warn', 6);
  }

  draw() {
    const M = this.mesh;
    for (let i = 0; i < this.soldiers.length; i++) {
      const q = this.soldiers[i];
      if (!q || !q.alive) { M.setMatrixAt(i, _m.makeScale(0, 0, 0)); continue; }
      const y = (this.game.rubble.get(q.x, q.z) || 0) + (q.st === 'walk' ? Math.abs(Math.sin(q.bob)) * 0.06 : 0);
      _m.compose(_v.set(q.x, Math.max(GY, y), q.z), _q.setFromAxisAngle(Y, q.h), _s);
      M.setMatrixAt(i, _m);
    }
    M.count = Math.max(1, this.soldiers.length);
    M.instanceMatrix.needsUpdate = true;
  }
}
