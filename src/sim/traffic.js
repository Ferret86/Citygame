import * as THREE from 'three';
import { NB, L, LANE_OFF, STOP_DIST, BLOCK_Y, CITY_HALF, WORLD_HALF } from '../config.js';
import { PartBuilder, tintMaterial, instancedTint, DirtyRanges } from '../util/geometry.js';
import { Body } from './physics.js';
import { GlowPool } from '../world/props.js';
import { rand } from '../util/rng.js';
import { SpatialHash } from '../util/spatial.js';
import { FX_LAYER } from '../shared.js';
import { roadNet, SITES } from '../world/outskirts.js';
import { K } from '../world/ground.js';

const DAY = 480;          // seconds per in-game day (as in survival.js)
const TANK_DAYS = 0.8;    // a full tank lasts this many days of steady driving
// how a vehicle copes with the ground it drives on: speed factor and chance per second of bogging down
const PAVED = { v: 1, bog: 0 };
const TERRAIN = [];
for (const k of [K.ASPHALT, K.SIDEWALK, K.PLAZA, K.MARK, K.PARKING, K.CURB, K.YMARK, K.COURT]) TERRAIN[k] = PAVED;
TERRAIN[K.PATH] = { v: 0.8, bog: 0.002 };
TERRAIN[K.GRASS] = { v: 0.6, bog: 0.006 };
TERRAIN[K.FIELD] = { v: 0.45, bog: 0.02 };
TERRAIN[K.SOIL] = { v: 0.45, bog: 0.025 };
TERRAIN[K.HEDGE] = { v: 0.3, bog: 0.04 };
TERRAIN[K.SAND] = { v: 0.35, bog: 0.05 };
TERRAIN[K.WATER] = { v: 0, bog: 1 };
const OFFS = [0, 0.35, -0.35, 0.75, -0.75, 1.2, -1.2, 1.8, -1.8, 2.6, -2.6];
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
// what is actually on the road: mostly white, black, greys and silver, then blues and reds, a few others
const CAR_COLORS = [0xeeeeec, 0xe6e6e2, 0xf4f4f0, 0x1b1d20, 0x24272b, 0x15171a, 0x6d7278, 0x585d63, 0x80858b, 0xa9aeb3, 0xbabec2,
  0x2c4a78, 0x1f3354, 0x4a6e9a, 0x9e2a25, 0x7a1f1d, 0x2f4a38, 0x8c7f68, 0x5a4334, 0xc8692c, 0xd9b84a, 0x6b7b8c];
const PHASE = 26;

/** a wheel seen from outside: tyre tread, sidewall ring and a grey rim (the inner side is never seen) */
function addWheel(b, x, y, z, r, w, rimC = 0x8e949a) {
  const sd = Math.sign(x);
  b.add(new THREE.CylinderGeometry(r, r, w, 8, 1, true), { color: 0x1c1d20, pos: [x, y, z], rot: [0, 0, Math.PI / 2] });
  b.add(new THREE.RingGeometry(r * 0.62, r, 8), { color: 0x232427, pos: [x + sd * w / 2, y, z], rot: [0, sd * Math.PI / 2, 0] });
  b.add(new THREE.CircleGeometry(r * 0.62, 8), { color: rimC, pos: [x + sd * (w / 2 - 0.02), y, z], rot: [0, sd * Math.PI / 2, 0] });
}
/** a tapered box: the top face shrunk by dx at each side and moved back/forward by zf (front) and zr (rear) */
function taper(w, h, d, dx, zf, zr) {
  const g = new THREE.BoxGeometry(w, h, d), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) {
    p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * dx);
    p.setZ(i, p.getZ(i) > 0 ? p.getZ(i) - zf : p.getZ(i) + zr);
  }
  g.computeVertexNormals();
  return g;
}
/** paint goes darker towards the sills: road grime */
function grime(g, y0, y1, k = 0.78) {
  const p = g.attributes.position, c = g.attributes.color, a = g.attributes.aPaint;
  for (let i = 0; i < p.count; i++) if (a.getX(i) > 0.5) {
    const f = k + (1 - k) * Math.min(1, Math.max(0, (p.getY(i) - y0) / (y1 - y0)));
    c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f);
  }
  return g;
}
function carGeometry() {
  const b = new PartBuilder();
  const glass = 0x222b35, trim = 0x2a2c30;
  b.add(taper(1.78, 0.5, 4.2, 0.03, 0.12, 0.05), { color: 0xffffff, paint: 1, pos: [0, 0.6, 0] });           // body
  b.add(taper(1.6, 0.5, 2.3, 0.13, 0.5, 0.3), { color: glass, pos: [0, 1.1, -0.25] });                      // glasshouse
  b.box(1.32, 0.05, 1.45, 0, 1.36, -0.32, { color: 0xffffff, paint: 1 });                                 // roof
  for (const sd of [-1, 1]) b.box(0.03, 0.46, 0.14, sd * 0.72, 1.1, -0.3, { color: 0xffffff, paint: 1 });   // door pillars
  for (const sd of [-1, 1]) b.box(1.82, 0.16, 0.16, 0, 0.42, sd * 2.1, { color: trim });                   // bumpers
  b.box(0.7, 0.13, 0.04, 0, 0.66, 2.1, { color: 0x15171a });                                              // grille
  for (const sd of [-1, 1]) b.box(0.5, 0.11, 0.03, 0, 0.42, sd * 2.19, { color: 0xeeeeea });               // plates
  for (const sd of [-1, 1]) b.box(0.2, 0.1, 0.12, sd * 0.94, 0.94, 0.78, { color: 0xffffff, paint: 1 });   // mirrors
  for (const [x, z] of [[-0.8, 1.35], [0.8, 1.35], [-0.8, -1.35], [0.8, -1.35]]) addWheel(b, x, 0.33, z, 0.33, 0.24);
  for (const sd of [-1, 1]) b.box(0.38, 0.13, 0.04, sd * 0.58, 0.74, 2.07, { color: 0xfff3d0, emit: 1 });
  for (const sd of [-1, 1]) b.box(0.36, 0.13, 0.04, sd * 0.6, 0.76, -2.11, { color: 0x8a1810, emit: 2 });
  return grime(b.build(), 0.35, 0.75);
}
function vanGeometry() {
  const b = new PartBuilder();
  b.box(2.1, 0.5, 6.4, 0, 0.6, 0, { color: 0x3a3d42 });
  b.box(2.1, 2.3, 4.4, 0, 2.0, -0.9, { color: 0xffffff, paint: 1 });
  b.box(2.05, 1.5, 1.8, 0, 1.5, 2.2, { color: 0xffffff, paint: 1 });
  b.box(2.08, 0.6, 1.0, 0, 1.75, 2.5, { color: 0x2b3440 });
  for (const [x, z] of [[-0.95, 2.1], [0.95, 2.1], [-0.95, -1.5], [0.95, -1.5], [-0.95, -2.5], [0.95, -2.5]])
    b.add(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 10), { color: 0x1c1d20, pos: [x, 0.42, z], rot: [0, 0, Math.PI / 2] });
  b.box(0.36, 0.18, 0.06, -0.7, 0.9, 3.12, { color: 0xfff3d0, emit: 1 });
  b.box(0.36, 0.18, 0.06, 0.7, 0.9, 3.12, { color: 0xfff3d0, emit: 1 });
  b.box(0.3, 0.2, 0.06, -0.85, 0.8, -3.12, { color: 0x8a1810, emit: 2 });
  b.box(0.3, 0.2, 0.06, 0.85, 0.8, -3.12, { color: 0x8a1810, emit: 2 });
  return b.build();
}
function truckGeometry() {
  const b = new PartBuilder();
  b.box(2.4, 0.5, 8.0, 0, 0.75, 0, { color: 0x2f3328 });
  b.box(2.4, 1.9, 2.1, 0, 1.95, 2.85, { color: 0xffffff, paint: 1 });
  b.box(2.42, 0.7, 1.2, 0, 2.3, 3.4, { color: 0x2b3440 });
  b.box(2.5, 0.5, 5.6, 0, 1.25, -1.1, { color: 0xffffff, paint: 1 });
  b.box(2.5, 2.1, 5.4, 0, 2.55, -1.15, { color: 0x6b6d4c }); // canvas
  for (const [x, z] of [[-1.05, 2.8], [1.05, 2.8], [-1.05, -1.6], [1.05, -1.6], [-1.05, -3.0], [1.05, -3.0]])
    b.add(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 10), { color: 0x1c1d20, pos: [x, 0.55, z], rot: [0, 0, Math.PI / 2] });
  b.box(0.3, 0.18, 0.06, -0.8, 1.1, 3.92, { color: 0xfff3d0, emit: 1 });
  b.box(0.3, 0.18, 0.06, 0.8, 1.1, 3.92, { color: 0xfff3d0, emit: 1 });
  b.box(0.3, 0.2, 0.06, -1.0, 0.9, -4.02, { color: 0x8a1810, emit: 2 });
  b.box(0.3, 0.2, 0.06, 1.0, 0.9, -4.02, { color: 0x8a1810, emit: 2 });
  return b.build();
}
/** a fire engine: crew cab, equipment body with roller shutters, ladder and hose reel on the roof */
function engineGeometry() {
  const b = new PartBuilder();
  b.box(2.4, 0.5, 8.2, 0, 0.75, 0, { color: 0x26272a });
  b.box(2.45, 2.2, 2.6, 0, 2.05, 2.75, { color: 0xffffff, paint: 1 });          // crew cab
  b.box(2.47, 0.75, 1.3, 0, 2.5, 3.5, { color: 0x2b3440 });                      // windscreen
  b.box(2.47, 0.6, 1.0, 0, 2.5, 2.1, { color: 0x2b3440 });                       // crew windows
  b.box(2.5, 2.5, 5.1, 0, 2.2, -1.25, { color: 0xffffff, paint: 1 });           // body
  for (let k = 0; k < 3; k++) for (const sd of [-1, 1]) b.box(0.04, 1.7, 1.5, sd * 1.26, 2.15, -3.0 + k * 1.7, { color: 0xb9bcc0 }); // roller shutters
  for (const sd of [-1, 1]) b.box(0.05, 0.16, 7.9, sd * 1.24, 1.05, 0.1, { color: 0xf3f3ee });  // white stripe
  b.box(0.9, 0.12, 6.4, 0, 3.55, -0.8, { color: 0xc4c7cb });                     // ladder
  for (let k = 0; k < 9; k++) b.box(0.9, 0.06, 0.08, 0, 3.63, -3.8 + k * 0.75, { color: 0xd8dade });
  b.add(new THREE.CylinderGeometry(0.4, 0.4, 0.8, 10), { color: 0x9b2a20, pos: [0, 3.4, -3.3], rot: [0, 0, Math.PI / 2] }); // hose reel
  b.box(1.5, 0.14, 0.32, 0, 3.22, 3.5, { color: 0x202226 });                     // light bar base
  for (const [x, z] of [[-1.05, 2.9], [1.05, 2.9], [-1.05, -1.7], [1.05, -1.7], [-1.05, -3.1], [1.05, -3.1]])
    b.add(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 10), { color: 0x1c1d20, pos: [x, 0.55, z], rot: [0, 0, Math.PI / 2] });
  b.box(0.3, 0.18, 0.06, -0.8, 1.1, 4.07, { color: 0xfff3d0, emit: 1 });
  b.box(0.3, 0.18, 0.06, 0.8, 1.1, 4.07, { color: 0xfff3d0, emit: 1 });
  b.box(0.3, 0.2, 0.06, -1.0, 0.9, -4.12, { color: 0x8a1810, emit: 2 });
  b.box(0.3, 0.2, 0.06, 1.0, 0.9, -4.12, { color: 0x8a1810, emit: 2 });
  return b.build();
}
/** a patrol car: estate body with a blue side stripe and a light bar */
function policeGeometry() {
  const b = new PartBuilder();
  b.box(1.8, 0.64, 4.5, 0, 0.64, 0, { color: 0xffffff, paint: 1 });
  b.box(1.62, 0.6, 2.7, 0, 1.24, -0.45, { color: 0xffffff, paint: 1 });
  b.box(1.66, 0.42, 2.5, 0, 1.24, -0.45, { color: 0x2b3440 });
  b.box(1.5, 0.4, 0.06, 0, 1.22, 0.93, { color: 0x34404d });
  for (const sd of [-1, 1]) b.box(0.04, 0.26, 4.3, sd * 0.91, 0.66, 0, { color: 0x1d4c9a });
  b.box(1.82, 0.22, 0.4, 0, 0.5, 2.2, { color: 0x1d4c9a });
  b.box(1.2, 0.1, 0.3, 0, 1.59, 0.1, { color: 0x202226 });
  for (const [x, z] of [[-0.82, 1.45], [0.82, 1.45], [-0.82, -1.45], [0.82, -1.45]])
    b.add(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 10), { color: 0x1c1d20, pos: [x, 0.34, z], rot: [0, 0, Math.PI / 2] });
  b.box(0.36, 0.16, 0.06, -0.6, 0.74, 2.25, { color: 0xfff3d0, emit: 1 });
  b.box(0.36, 0.16, 0.06, 0.6, 0.74, 2.25, { color: 0xfff3d0, emit: 1 });
  b.box(0.32, 0.14, 0.06, -0.62, 0.8, -2.25, { color: 0x8a1810, emit: 2 });
  b.box(0.32, 0.14, 0.06, 0.62, 0.8, -2.25, { color: 0x8a1810, emit: 2 });
  return b.build();
}
function signalGeometry() {
  const b = new PartBuilder();
  b.add(new THREE.CylinderGeometry(0.09, 0.11, 4.6, 6), { color: 0x34383d, pos: [0, 2.3, 0] });
  b.box(0.42, 1.2, 0.36, 0, 4.4, 0, { color: 0x2a2d31 });
  return b.build();
}

/** 2D oriented box overlap (separating axis test). h = heading, l/w = half length/width */
function obbOverlap(ax, az, ah, al, aw, bx, bz, bh, bl, bw) {
  const dx = bx - ax, dz = bz - az;
  if (dx * dx + dz * dz > (al + aw + bl + bw) ** 2) return false;
  const af = [Math.sin(ah), Math.cos(ah)], as = [Math.cos(ah), -Math.sin(ah)];
  const bf = [Math.sin(bh), Math.cos(bh)], bs = [Math.cos(bh), -Math.sin(bh)];
  for (const ax2 of [af, as, bf, bs]) {
    const dist = Math.abs(dx * ax2[0] + dz * ax2[1]);
    const ra = al * Math.abs(af[0] * ax2[0] + af[1] * ax2[1]) + aw * Math.abs(as[0] * ax2[0] + as[1] * ax2[1]);
    const rb = bl * Math.abs(bf[0] * ax2[0] + bf[1] * ax2[1]) + bw * Math.abs(bs[0] * ax2[0] + bs[1] * ax2[1]);
    if (dist > ra + rb) return false;
  }
  return true;
}

export class Traffic {
  constructor(game) {
    this.game = game;
    this.buildGraph();
    this.cars = [];
    this.time = 0;
    this.hash = new SpatialHash(WORLD_HALF, 8, 1024);
  }

  buildGraph() {
    const N = NB + 1;
    this.nodes = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) this.nodes.push({ i, j, x: L(i), z: L(j), out: [], inn: [], offset: rand() * PHASE, light: false, res: [], sd: STOP_DIST });
    this.edges = [];
    const link = (a, b, lo, speed, w) => {
      const dx = Math.sign(b.x - a.x), dz = Math.sign(b.z - a.z);
      const rx = -dz, rz = dx; // right-hand side
      const e = {
        id: this.edges.length, from: a, to: b, dx, dz, rx, rz, axis: dx ? 0 : 1,
        sx: a.x + dx * a.sd + rx * lo, sz: a.z + dz * a.sd + rz * lo,
        ex: b.x - dx * b.sd + rx * lo, ez: b.z - dz * b.sd + rz * lo,
        cars: [], speed, w,
      };
      e.len = Math.hypot(e.ex - e.sx, e.ez - e.sz);
      this.edges.push(e); a.out.push(e); b.inn.push(e);
    };
    const node = (i, j) => (i < 0 || j < 0 || i >= N || j >= N) ? null : this.nodes[i + j * N];
    for (const a of this.nodes) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const b = node(a.i + dx, a.j + dz); if (b) link(a, b, LANE_OFF, 1, 1);
    }
    this.cityEdges = this.edges.length;
    this.buildOutskirts(link);
    this.nodes.forEach((n, k) => { n.id = k; });
    for (const n of this.nodes) n.light = n.i !== undefined && n.out.length >= 3;
    for (const e of this.edges) e.rev = e.to.out.find((o) => o.to === e.from);
    // spawning is spread by road length; country roads carry thinner traffic than the city
    let acc = 0;
    this.cum = this.edges.map((e) => (acc += e.len * e.w));
    this.cityShare = this.cum[this.cityEdges - 1] / acc;
    this.dist = new Map();
    // petrol stations: where on which lanes cars pull up at the pumps
    this.stations = SITES.stations.map((S) => {
      const x = S.ax === 'x' ? S.a : S.c, z = S.ax === 'x' ? S.c : S.a;
      return { x, z, stops: this.edgesAt(x, z), b: null };
    });
  }

  /** lanes running through road point (x, z), with the distance along each */
  edgesAt(x, z) {
    const out = [];
    for (const e of this.edges) {
      const a = e.from, b = e.to;
      if (e.dx ? Math.abs(a.z - z) > 1 || (x - a.x) * (x - b.x) > 0 : Math.abs(a.x - x) > 1 || (z - a.z) * (z - b.z) > 0) continue;
      const s = (x - e.sx) * e.dx + (z - e.sz) * e.dz;
      if (s > 2 && s < e.len - 2) out.push({ e, s });
    }
    return out;
  }

  /** shortest driving distance from every node to node t */
  distTo(t) {
    let D = this.dist.get(t.id);
    if (D) return D;
    D = new Float32Array(this.nodes.length).fill(Infinity);
    D[t.id] = 0;
    const open = [t];
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (D[open[k].id] < D[open[bi].id]) bi = k;
      const n = open.splice(bi, 1)[0];
      for (const e of n.inn) { if (e.cut) continue; const d = D[n.id] + e.len + 12; if (d < D[e.from.id]) { if (D[e.from.id] === Infinity) open.push(e.from); D[e.from.id] = d; } }
    }
    this.dist.set(t.id, D);
    return D;
  }
  /** how far car c has to drive to reach point s on edge e */
  routeLen(c, e, s) {
    if (c.edge === e && c.s <= s) return s - c.s;
    const D = this.distTo(e.from);
    return c.edge.len - c.s + D[c.edge.to.id] + s;
  }
  /** send car c to stop at s on lane e, then call fn */
  sendTo(c, e, s, hold, fn) {
    c.dest = { e, s, hold, fn };
    // turning round is quicker than going all the way round the block
    if (!c.turn && !c.off && c.edge.rev) {
      const fwd = this.routeLen(c, e, s);
      const r = c.edge.rev, D = this.distTo(e.from), back = (r === e && r.len - c.s <= s) ? s - (r.len - c.s) : c.s + D[r.to.id] + s;
      if (back + 20 < fwd) c.wantU = true;
    }
    if (!c.turn && !c.resNode) { c.next = this.pickNext(c.edge, c); c.turnCache = null; }
  }
  station(st) {
    if (!st.b) { let bd = 60; for (const b of this.game.buildings.list) if (b.type === 'Petrol Station') { const d = Math.hypot(b.sv.door.x - st.x, b.sv.door.z - st.z); if (d < bd) { bd = d; st.b = b; } } }
    return st.b && !st.b.collapsed && st.b.intact > st.b.total * 0.4 ? st.b.sv.fuel * 20 : 0; // litres left
  }
  /** nearest petrol station that still has fuel in its tanks */
  findStation(c, min = 20) {
    let best = null, bd = 3000;
    for (const st of this.stations) {
      if (this.station(st) < min) continue;
      for (const p of st.stops) { const d = this.routeLen(c, p.e, p.s); if (d < bd) { bd = d; best = { st, e: p.e, s: p.s }; } }
    }
    return best;
  }
  fillUp(c, st) {
    const l = Math.min(c.tank - c.fuel, this.station(st));
    if (l > 0) { c.fuel += l; st.b.sv.fuel -= l / 20; this.game.stats.refuels++; }
  }
  /** a car (parked or left behind) with fuel in its tank within r of (x, z) */
  donorNear(x, z, r, self) {
    let best = null, bd = r;
    for (const o of this.parked) if (o.fuel > 3 && !o.owner) { const d = Math.hypot(o.x - x, o.z - z); if (d < bd) { bd = d; best = o; } }
    for (const o of this.cars) if (o !== self && o.abandoned && !o.prio && o.fuel > 3) { const d = Math.hypot(o.x - x, o.z - z); if (d < bd) { bd = d; best = o; } }
    return best;
  }
  /** after the alert: running low, find fuel - a petrol station, or a hose and a tank to drain */
  seekFuel(c) {
    if (c.dest || c.hold) return;
    if (this.siphon(c, 14)) return; // a parked car right there: quicker than queueing at the pumps
    const st = this.findStation(c);
    if (st) { this.sendTo(c, st.e, st.s, 8, (cc) => { cc.dest = null; this.fillUp(cc, st.st); }); return; }
    this.siphon(c, 30);
  }
  /** stop and drain another car's tank with a hose */
  siphon(c, r) {
    const d = this.donorNear(c.x, c.z, r, c);
    if (!d) return false;
    c.hold = 10 + rand() * 8; c.stuck = 0;
    c.holdFn = (cc) => { const l = Math.min(cc.tank - cc.fuel, d.fuel); if (l > 0) { cc.fuel += l; d.fuel -= l; this.game.stats.siphoned++; } };
    return true;
  }

  /** suburban streets, country roads out to the edge of the map and the village lanes */
  buildOutskirts(link) {
    const { roads, OUT } = roadNet();
    const E0 = CITY_HALF + 6, RIM = WORLD_HALF - 8, TOL = 8;
    const map = new Map();
    for (const n of this.nodes) map.set(n.x + ',' + n.z, n);
    const getNode = (x, z) => {
      const k = x + ',' + z;
      let n = map.get(k);
      if (!n) { n = { x, z, out: [], inn: [], offset: 0, light: false, res: [], sd: 4, rural: true }; map.set(k, n); this.nodes.push(n); }
      return n;
    };
    const on = (r, a) => a >= r.a0 - TOL && a <= r.a1 + TOL;
    for (const r of roads) {
      const pts = [];
      for (const q of roads) if (q.ax !== r.ax && on(r, q.c) && on(q, r.c)) pts.push({ a: q.c, hw: q.hw });
      for (let a of [r.a0, r.a1]) {
        if (Math.abs(Math.abs(a) - E0) < 1) a = Math.sign(a) * CITY_HALF;      // runs into the city's edge road
        else if (Math.abs(a) > RIM) a = Math.sign(a) * RIM;                    // leaves the map
        if (!pts.some((p) => Math.abs(p.a - a) < TOL)) pts.push({ a, hw: 0, end: Math.abs(a) >= RIM ? 'rim' : 'dead' });
      }
      pts.sort((p, q) => p.a - q.a);
      const lo = r.hw >= 6 ? LANE_OFF : r.hw >= 4.5 ? 2.6 : 1.8;
      const ns = pts.map((p) => {
        const n = r.ax === 'x' ? getNode(p.a, r.c) : getNode(r.c, p.a);
        if (n.rural) { if (p.end) n.sd = 3; else n.sd = Math.max(n.sd, p.hw + 4.5, r.hw + 3); if (p.end === 'rim') n.rim = true; }
        return n;
      });
      for (let k = 0; k < ns.length - 1; k++) {
        const a = ns[k], b = ns[k + 1];
        if (a === b || (!a.rural && !b.rural)) continue;
        const mid = Math.abs((pts[k].a + pts[k + 1].a) / 2);
        const country = r.arm && mid > OUT;
        const speed = r.lane ? 0.65 : country ? 1.55 : 0.85;
        const w = r.lane ? 0.25 : country ? 0.3 : 0.45;
        link(a, b, lo, speed, w); link(b, a, lo, speed, w);
      }
    }
  }

  /** 0 green, 1 yellow, 2 red for traffic travelling along `axis` */
  signal(node, axis) {
    if (!node.light) return 0;
    const t = (this.time + node.offset) % PHASE;
    const a = t < 13 ? 0 : 1, tt = t % 13;
    if (a !== axis) return 2;
    return tt < 10 ? 0 : tt < 12.4 ? 1 : 2;
  }
  /** seconds of red left for traffic along `axis` */
  redLeft(node, axis) {
    const t = (this.time + node.offset) % PHASE;
    if (axis === 0) return t >= 12.4 ? PHASE - t : 0;
    if (t < 13) return 13 - t;
    return t >= 25.4 ? PHASE - t + 13 : 0;
  }
  /** may a pedestrian start crossing a road that runs along `roadAxis`? */
  pedOk(node, roadAxis) {
    if (!node || !node.light) return true;
    return this.redLeft(node, roadAxis) >= 7;
  }

  build(scene) {
    const mat = tintMaterial({ roughness: 0.4, metalness: 0.15, snow: 0.35, refl: 0.9 });
    this.types = [
      { geo: carGeometry(), n: Math.round(700 * (NB / 8) ** 2), len: 4.4, half: [0.9, 0.75, 2.1], off: 0.75, vmax: 13, tank: 50 },
      { geo: vanGeometry(), n: 50, len: 6.6, half: [1.05, 1.5, 3.2], off: 1.5, vmax: 10, tank: 80 },
      { geo: truckGeometry(), n: 16, len: 8.4, half: [1.25, 1.7, 4.1], off: 1.7, vmax: 11, tank: 400 }, // army trucks
      { geo: engineGeometry(), n: 6, len: 8.6, half: [1.25, 1.8, 4.15], off: 1.8, vmax: 12, tank: 250, top: 3.3, bar: 3.5 }, // fire engines
      { geo: policeGeometry(), n: 10, len: 4.6, half: [0.9, 0.8, 2.25], off: 0.8, vmax: 15, tank: 60, top: 1.68, bar: 0.1 }, // patrol cars
    ];
    let glowN = 0;
    for (const t of this.types) {
      t.mesh = new THREE.InstancedMesh(t.geo, mat, t.n);
      t.mesh.castShadow = true; t.mesh.receiveShadow = true; t.mesh.frustumCulled = false;
      t.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      t.tint = instancedTint(t.mesh, t.n);
      t.dirty = new DirtyRanges(t.mesh.instanceMatrix, 16, 64);
      t.free = [];
      for (let i = t.n - 1; i >= 0; i--) t.free.push(i);
      t.glowBase = glowN; glowN += t.n;
      scene.add(t.mesh);
    }
    this.headGlow = new GlowPool(scene, glowN, 0xffd9a0);
    this.tailGlow = new GlowPool(scene, glowN, 0xff3020);
    // traffic signals
    this.signals = [];
    for (const n of this.nodes) {
      if (!n.light) continue;
      for (const e of n.inn) {
        // pole on the near-right corner of the approach
        const x = n.x - e.dx * 7.6 + e.rx * 7.6, z = n.z - e.dz * 7.6 + e.rz * 7.6;
        this.signals.push({ node: n, axis: e.axis, x, z, rot: Math.atan2(-e.dx, -e.dz) });
      }
    }
    this.sigMesh = new THREE.InstancedMesh(signalGeometry(), tintMaterial({ roughness: 0.6 }), this.signals.length);
    this.sigMesh.castShadow = true;
    const bulbGeo = new THREE.SphereGeometry(0.17, 8, 6);
    this.bulbMesh = new THREE.InstancedMesh(bulbGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), this.signals.length);
    this.signals.forEach((s, i) => {
      _m.compose(_v.set(s.x, BLOCK_Y, s.z), _q.setFromAxisAngle(Y, s.rot), _s.set(1, 1, 1));
      this.sigMesh.setMatrixAt(i, _m);
      s.bulb = i;
    });
    this.sigMesh.frustumCulled = false; this.bulbMesh.frustumCulled = false;
    scene.add(this.sigMesh, this.bulbMesh);
    this.lastSig = -1;
    this.reset();
  }

  reset() {
    for (const e of this.edges) { e.cars.length = 0; e.cut = false; }
    this.dist.clear();
    for (const n of this.nodes) n.res.length = 0;
    for (const t of this.types) {
      t.free.length = 0;
      for (let i = t.n - 1; i >= 0; i--) t.free.push(i);
      _m.makeScale(0, 0, 0);
      for (let i = 0; i < t.n; i++) t.mesh.setMatrixAt(i, _m);
      t.mesh.instanceMatrix.needsUpdate = true;
    }
    for (let i = 0; i < this.headGlow.mesh.count; i++) { this.headGlow.hide(i); this.tailGlow.hide(i); }
    this.cars = [];
    this.wrecks = [];
    this.parked = [];
    // parked cars
    for (const p of this.game.parkedSpots) {
      const car = this.alloc(0); if (!car) break;
      car.parked = true; car.x = p.x; car.z = p.z; car.heading = p.rot; car.y = BLOCK_Y;
      this.place(car);
      this.parked.push(car);
    }
    this.alertT = -1;
    this.target = Math.round(150 * (NB / 8) ** 2 / this.cityShare);
    this.baseTarget = this.target;
    for (let k = 0; k < this.target; k++) this.spawn(true);
  }

  alloc(type) {
    const t = this.types[type];
    if (!t.free.length) {
      // recycle the oldest wreck of this type
      const w = this.wrecks.findIndex((c) => c.type === type);
      if (w < 0) return null;
      const old = this.wrecks.splice(w, 1)[0];
      if (old.body) old.body.removed = true;
      t.free.push(old.idx);
    }
    const idx = t.free.pop();
    const c = new THREE.Color(type === 3 ? 0xc3231b : type === 4 ? 0xf2f3f1 : type === 2 ? 0x55603d : type === 1 ? (rand() < 0.5 ? 0xf2f2f0 : CAR_COLORS[(rand() * CAR_COLORS.length) | 0]) : CAR_COLORS[(rand() * CAR_COLORS.length) | 0]);
    if (type < 2) c.multiplyScalar(0.94 + Math.random() * 0.1); // no two cars quite the same shade
    t.tint.setXYZ(idx, c.r, c.g, c.b); t.tint.needsUpdate = true;
    const T = this.types[type];
    return { uid: this.uidSeq = (this.uidSeq || 0) + 1, type, t, idx, color: c, x: 0, y: 0, z: 0, heading: 0, v: 0, edge: null, s: 0, turn: null, next: null,
      blocked: 0, stuck: 0, blocker: null, alive: true, parked: false, hl: T.half[2], hw: T.half[0],
      panic: 0, reckless: false, fx: 0, fz: 0, crashed: false, crashT: 0, lastUturn: -99,
      tank: T.tank, fuel: T.tank * (0.15 + rand() * 0.85), off: null, bogged: false, abandoned: false, leaving: false };
  }

  spawn(initial = false) {
    if (this.apoc) return this.unpark();
    const type = rand() < 0.14 ? 1 : 0;
    for (let tries = 0; tries < 20; tries++) {
      const e = this.pickEdge();
      const s = initial ? rand() * e.len : rand() * 8;
      if (e.cars.some((c) => Math.abs(c.s - s) < 10)) continue;
      const x = e.sx + e.dx * s, z = e.sz + e.dz * s;
      if (this.cars.some((c) => Math.abs(c.x - x) < 10 && Math.abs(c.z - z) < 10)) continue;
      if (this.game.rubble.pile(x, z) > 0.4) continue;
      if (!initial && this.game.isVisible(x, z)) continue;
      const car = this.alloc(type); if (!car) return null;
      car.edge = e; car.s = s; car.v = initial ? 8 : 4; car.vmax = this.types[type].vmax * (0.85 + rand() * 0.3);
      car.next = this.pickNext(e, car);
      Traffic.onEdge(e, s, car); car.heading = car.h;
      e.cars.push(car);
      this.cars.push(car);
      return car;
    }
    return null;
  }

  /** after the alert nobody new arrives: someone gets into a parked car that still has fuel */
  unpark() {
    for (let k = 0; k < 15; k++) {
      const car = this.parked[(rand() * this.parked.length) | 0];
      if (!car || car.owner || car.fuel < 4 || this.game.isVisible(car.x, car.z)) continue;
      let best = null, bd = 5;
      for (const e of this.edges) {
        const s = (car.x - e.sx) * e.dx + (car.z - e.sz) * e.dz;
        if (s < 3 || s > e.len - 3 || e.block !== undefined) continue;
        const lat = Math.abs((car.x - e.sx) * e.rx + (car.z - e.sz) * e.rz);
        if (lat < bd) { bd = lat; best = { e, s }; }
      }
      if (!best || best.e.cars.some((o) => Math.abs(o.s - best.s) < 9)) continue;
      this.parked.splice(this.parked.indexOf(car), 1);
      Object.assign(car, { parked: false, edge: best.e, s: best.s, v: 0, turn: null, next: null, vmax: this.types[0].vmax * (0.85 + rand() * 0.3), leaving: rand() < 0.75 });
      Traffic.onEdge(best.e, best.s, car); car.heading = car.h; car.y = 0;
      car.next = this.pickNext(best.e, car);
      best.e.cars.push(car); this.cars.push(car);
      return car;
    }
    return null;
  }

  pickEdge() {
    const C = this.cum, r = rand() * C[C.length - 1];
    let lo = 0, hi = C.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (C[m] < r) lo = m + 1; else hi = m; }
    return this.edges[lo];
  }

  /** how dangerous is it near node n (sum of incident severities) */
  danger(n) {
    let s = 0;
    for (const inc of this.game.incidents) {
      const d = Math.hypot(n.x - inc.x, n.z - inc.z), R = inc.r * 1.2;
      if (d < R) s += (1 - d / R) * inc.sev;
    }
    return s;
  }

  pickNext(e, c = null) {
    if (c && c.dest) {
      const T = c.dest.e;
      if (e.to === T.from && (T === e.rev || e.to.out.includes(T))) return T;
      const D = this.distTo(T.from);
      let best = null, bd = Infinity;
      for (const o of e.to.out) { if ((o === e.rev && e.to.out.length > 1) || o.cut) continue; const d = o.len + D[o.to.id]; if (d < bd) { bd = d; best = o; } }
      if (best) return best;
    }
    let opts = e.to.out.filter((o) => o.to !== e.from && !o.cut);
    if (!opts.length) return e.rev;
    if (this.game.incidents.length) {
      if (c && c.panic > 0) {
        // fleeing: take the exit that leads farthest from the danger
        let best = opts[0], bd = -1;
        for (const o of opts) { const d = Math.hypot(o.to.x - c.fx, o.to.z - c.fz) + rand() * 6; if (d > bd) { bd = d; best = o; } }
        return best;
      }
      // everyone else routes around danger zones
      const safe = opts.filter((o) => this.danger(o.to) < 0.15);
      if (safe.length) opts = safe;
      else return opts.reduce((a, b) => (this.danger(a.to) < this.danger(b.to) ? a : b));
    }
    // the world has ended: most drivers try to get out of town
    if (c && c.leaving) {
      let best = opts[0], bd = -1e9;
      for (const o of opts) { const d = Math.max(Math.abs(o.to.x), Math.abs(o.to.z)) + rand() * 40 - this.danger(o.to) * 200; if (d > bd) { bd = d; best = o; } }
      return best;
    }
    // prefer going straight
    const straight = opts.find((o) => o.dx === e.dx && o.dz === e.dz);
    if (straight && rand() < 0.5) return straight;
    return opts[(rand() * opts.length) | 0];
  }

  makeTurn(e, n) {
    const p0 = [e.ex, e.ez], p2 = [n.sx, n.sz];
    let p1;
    if (e.dx === n.dx && e.dz === n.dz) p1 = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2];
    else if (e.dx === -n.dx && e.dz === -n.dz) { // u-turn
      p1 = [e.to.x + e.dx * 2, e.to.z + e.dz * 2];
    } else {
      // intersection of the two lane lines
      if (e.dx !== 0) p1 = [n.sx, e.ez]; else p1 = [e.ex, n.sz];
    }
    let len = 0, px = p0[0], pz = p0[1];
    for (let k = 1; k <= 8; k++) {
      const t = k / 8, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
      const x = a * p0[0] + b * p1[0] + c * p2[0], z = a * p0[1] + b * p1[1] + c * p2[1];
      len += Math.hypot(x - px, z - pz); px = x; pz = z;
    }
    const pts = [];
    for (let k = 0; k <= 10; k++) { const t = k / 10, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t; pts.push(a * p0[0] + b * p1[0] + c * p2[0], a * p0[1] + b * p1[1] + c * p2[1]); }
    return { p0, p1, p2, len, u: 0, next: n, from: e, pts };
  }

  turnOf(c) {
    if (!c.turnCache || c.turnCache.next !== c.next || c.turnCache.from !== c.edge) c.turnCache = this.makeTurn(c.edge, c.next);
    return c.turnCache;
  }
  static bez(T, u, out) {
    const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, cc = u * u;
    out.x = a * T.p0[0] + b * T.p1[0] + cc * T.p2[0];
    out.z = a * T.p0[1] + b * T.p1[1] + cc * T.p2[1];
    const tx = 2 * (1 - u) * (T.p1[0] - T.p0[0]) + 2 * u * (T.p2[0] - T.p1[0]);
    const tz = 2 * (1 - u) * (T.p1[1] - T.p0[1]) + 2 * u * (T.p2[1] - T.p1[1]);
    out.h = Math.atan2(tx, tz);
    return out;
  }
  static onEdge(e, s, out) { out.x = e.sx + e.dx * s; out.z = e.sz + e.dz * s; out.h = Math.atan2(e.dx, e.dz); return out; }

  /** where the car's centre will be after driving d metres along its route */
  pathPoint(c, d, out) {
    let T;
    if (!c.turn) {
      const e = c.edge, rem = e.len - c.s;
      if (d <= rem) return Traffic.onEdge(e, c.s + d, out);
      d -= rem; T = this.turnOf(c);
      if (d <= T.len) return Traffic.bez(T, d / T.len, out);
      d -= T.len;
    } else {
      T = c.turn;
      const remT = (1 - T.u) * T.len;
      if (d <= remT) return Traffic.bez(T, T.u + d / T.len, out);
      d -= remT;
    }
    return Traffic.onEdge(T.next, Math.min(d, T.next.len), out);
  }

  priority(c) { return (c.turn ? 10 + c.turn.u : c.v * 0.1) + c.uid * 1e-7; }

  /**
   * Sweep the car's footprint along its future path. Returns the distance at
   * which it would touch another car, a pedestrian or rubble.
   */
  scan(c, look, tunnel = false) {
    const P = this._p || (this._p = { x: 0, z: 0, h: 0 });
    const hx = Math.sin(c.heading), hz = Math.cos(c.heading);
    const H = this.hash, cars = this.cars, peds = this.game.peds, rub = this.game.rubble, G = this.game;
    c.blocker = null; c.blockKind = 0;
    for (let d = 1.2; d <= look; d += 1.2) {
      this.pathPoint(c, d, P);
      const fx = P.x + Math.sin(P.h) * c.hl, fz = P.z + Math.cos(P.h) * c.hl;
      if (rub.pile(fx, fz) > 0.5 || G.scars.craterAt(fx, fz) > 0.3) { c.blockKind = 1; return d; }
      if (G.structs.bridges && G.structs.gapAt(fx, fz)) { c.blockKind = 1; if (!c.turn && d < 30) c.wantU = true; return d; }
      const pk = peds.anyNear(fx, fz, c.hw + 0.55, c.panic > 0 || c.prio);
      if (pk && !(c.prio && pk === 1)) { c.blockKind = pk === 1 ? 1 : 2; return d; } // army trucks roll over the bodies // a body in the road blocks it like debris
      let hit = null;
      H.query(P.x, P.z, 4, (k) => {
        const o = cars[k];
        if (o === c || (c.prio && o.pushed)) return false; // a truck squeezes past wrecks it already shoved aside
        // ignore cars behind us
        if ((o.x - c.x) * hx + (o.z - c.z) * hz < -0.5) return false;
        // a panicking reckless driver has tunnel vision: only sees what drives the same way
        // ...and nobody expects a car flying across a red light
        if ((tunnel || (o.reckless && o.panic > 0 && o.v > 4)) && Math.cos(o.heading - c.heading) < 0.8) return false;
        if (obbOverlap(P.x, P.z, P.h, c.hl + 0.25, c.hw + 0.2, o.x, o.z, o.heading, o.hl, o.hw)) { hit = o; return true; }
        return false;
      });
      if (hit) { c.blocker = hit; c.blockKind = 3; return d; }
    }
    return Infinity;
  }

  /** does turn path A cross the remaining path of an already committed car? */
  conflicts(T, o) {
    const OT = o.turn || o.turnCache;
    if (!OT) return false;
    if (OT.from === T.from) return false; // same approach lane: plain car following
    const k0 = o.turn ? Math.floor(o.turn.u * 10) : 0;
    const A = T.pts, B = OT.pts;
    for (let i = 0; i < A.length; i += 2) for (let j = k0 * 2; j < B.length; j += 2) {
      const dx = A[i] - B[j], dz = A[i + 1] - B[j + 1];
      if (dx * dx + dz * dz < 2.7 * 2.7) return true;
    }
    return false;
  }
  release(c) {
    if (!c.resNode) return;
    const r = c.resNode.res, i = r.indexOf(c);
    if (i >= 0) r.splice(i, 1);
    c.resNode = null;
  }

  /** turn back into the opposite lane if it is free */
  uTurn(c) {
    if (c.turn || c.off || !c.edge.rev || this.time - c.lastUturn < 6) return false;
    const r = c.edge.rev, ns = Math.max(0, r.len - c.s);
    const x = r.sx + r.dx * ns, z = r.sz + r.dz * ns;
    const cars = this.cars;
    if (this.hash.query(x, z, 7, (k) => cars[k] && cars[k] !== c && Math.hypot(cars[k].x - x, cars[k].z - z) < 7)) return false;
    this.release(c);
    c.s = ns; c.edge = r; c.turnCache = null; c.blocked = 0; c.stuck = 0; c.lastUturn = this.time;
    c.next = this.pickNext(r, c);
    Traffic.onEdge(r, ns, c); c.heading = c.h;
    return true;
  }

  /** drivers notice danger zones: flee, turn around or reroute */
  perceive(c) {
    let worst = 0, inc = null;
    for (const q of this.game.incidents) {
      const d = Math.hypot(q.x - c.x, q.z - c.z), R = q.r * 1.3;
      if (d > R) continue;
      const k = (1 - d / R) * q.sev;
      if (k > worst) { worst = k; inc = q; }
    }
    if (!inc) return;
    c.fx = inc.x; c.fz = inc.z;
    if (worst > 0.25 && c.panic <= 0) {
      c.panic = 12 + worst * 12;
      c.reckless = rand() < Math.min(0.45, 0.15 + worst * 0.25); // some drivers lose it
    }
    if (c.off) return;
    // driving towards the danger: turn around, or at least pick another exit
    const dx = inc.x - c.x, dz = inc.z - c.z, d = Math.hypot(dx, dz) || 1;
    const toward = (dx * Math.sin(c.heading) + dz * Math.cos(c.heading)) / d;
    if (toward > 0.4 && d < inc.r && worst > 0.15) { if (this.uTurn(c)) return; }
    if (!c.turn && !c.resNode) { const nx = this.pickNext(c.edge, c); if (nx !== c.next) { c.next = nx; c.turnCache = null; } }
  }

  crash(a, b) {
    const rel = Math.hypot(a.v * Math.sin(a.heading) - b.v * Math.sin(b.heading), a.v * Math.cos(a.heading) - b.v * Math.cos(b.heading));
    for (const c of [a, b]) {
      if (c.crashed) continue;
      if (c.prio) { c.v *= 0.3; continue; } // a heavy army truck just shrugs it off
      c.crashed = true; c.crashT = 0; c.panic = 0; c.reckless = false;
      this.release(c);
      c.heading += (rand() - 0.5) * Math.min(0.9, 0.15 + rel * 0.04);
      c.v = 0;
      // dented, slightly darker paint
      c.t.tint.setXYZ(c.idx, c.color.r * 0.8, c.color.g * 0.8, c.color.b * 0.8); c.t.tint.needsUpdate = true;
      this.place(c);
    }
    this.game.onCrash(a, b, rel);
  }

  /** blinking hazard lights of crashed cars */
  hazard(c) {
    const gi = c.t.glowBase + c.idx, on = Math.floor(this.time * 2.5 + c.uid) % 2 === 0;
    const hx = Math.sin(c.heading), hz = Math.cos(c.heading);
    this.tailGlow.set(gi, c.x - hx * 2.4, 0.05, c.z - hz * 2.4, 3.2, on ? 1.4 : 0.05, c.heading, 0.9);
    this.headGlow.set(gi, c.x + hx * 2.4, 0.05, c.z + hz * 2.4, 3.2, on ? 0.9 : 0.05, c.heading, 0.9);
  }

  /** a left-turning car yields to oncoming traffic */
  mustYieldLeft(c, e, nx) {
    if (e.dx * nx.dz - e.dz * nx.dx >= 0) return false; // not a left turn
    const opp = e.to.inn.find((o) => o.dx === -e.dx && o.dz === -e.dz);
    if (!opp) return false;
    for (const oc of opp.cars) {
      if (opp.len - oc.s > 30 || oc.v < 0.5) continue;
      const on = oc.next;
      if (on && opp.dx * on.dz - opp.dz * on.dx < 0) continue; // they turn left too: no conflict
      return true;
    }
    return false;
  }

  update(dt) {
    this.time += dt;
    const cars = this.cars;
    for (const e of this.edges) e.cars.length = 0;
    for (const c of cars) if (!c.turn && !c.off && !c.drive && !c.pushed) c.edge.cars.push(c);
    for (const e of this.edges) if (e.cars.length > 1) e.cars.sort((a, b) => a.s - b.s);
    const turning = new Map();
    for (const c of cars) if (c.turn && !c.pushed) { const k = c.turn.next.id; if (!turning.has(k)) turning.set(k, []); turning.get(k).push(c); }
    // spatial hash of all cars (moving + parked)
    const H = this.hash;
    H.clear();
    this.all = cars;
    for (let k = 0; k < cars.length; k++) H.insert(k, cars[k].x, cars[k].z);

    // free space at the start of an edge (rear of the last car to enter it)
    const entrySpace = (nx) => {
      let near = Infinity;
      if (nx.cars.length) near = nx.cars[0].s - nx.cars[0].hl;
      const tc = turning.get(nx.id);
      if (tc) for (const o of tc) if (o.turn) near = Math.min(near, -(1 - o.turn.u) * o.turn.len - o.hl);
      return near;
    };

    this.frame = (this.frame || 0) + 1;
    // drop stale crossing reservations (cars that died, were abandoned or left the road while holding one)
    if ((this.frame & 31) === 0) for (const n of this.nodes) if (n.res.length) {
      for (let i = n.res.length - 1; i >= 0; i--) { const o = n.res[i]; if (!o.alive || o.abandoned || o.crashed || o.off || o.drive || o.resNode !== n) n.res.splice(i, 1); }
    }
    let fleeing = 0;
    for (const c of cars) {
      if (!c.alive) continue;
      if (c.crashed || c.abandoned) {
        // stays where it is and blocks the lane until it is towed away (nobody tows anything after the end)
        c.crashT += dt;
        if (c.shove) { // shoved off the road by an army truck
          const S = c.shove, k = Math.min(1, dt / S.t);
          c.x += S.dx * k; c.z += S.dz * k; c.heading += S.r * k; S.dx -= S.dx * k; S.dz -= S.dz * k; S.r -= S.r * k; S.t -= dt;
          c.y = this.gTop(c.x, c.z); this.place(c);
          if (S.t <= 0) c.shove = null;
        }
        if (c.crashed) this.hazard(c);
        if (c.crashT > 150 && !this.apoc && !this.game.isVisible(c.x, c.z)) this.despawn(c);
        continue;
      }
      if (c.panic > 0) { c.panic -= dt; fleeing++; } else c.reckless = false;
      if (c.drive) { this.driveScript(c, dt); continue; }
      this.burn(c, dt);
      if (c.prio && !c.drive) { // watchdog: a truck that hasn't got anywhere for a long time works its way through somehow
        if (c.wx === undefined || (c.x - c.wx) ** 2 + (c.z - c.wz) ** 2 > 9 || c.hold > 0 || c.fuel <= 0) { c.wx = c.x; c.wz = c.z; c.wt = 0; }
        else if ((c.wt += dt) > 40) { c.wt = 0; if (this.unjam(c)) continue; }
      }
      if (c.off) { this.driveOff(c, dt); if (c.panic > 0) fleeing++; continue; }
      if (!c.prio && ((this.frame + c.uid) & 7) === 0 && this.game.incidents.length) this.perceive(c);
      if (!c.turn) {
        if (c.wantU && this.uTurn(c)) c.wantU = false;
        if (this.apoc && !c.prio && ((this.frame + c.uid) & 63) === 0) {
          if (c.fuel < c.tank * 0.3) this.seekFuel(c);
          if (c.shelterT !== undefined && (c.shelterT -= 64 / 30) <= 0 && !c.hold) { this.disembark(c); continue; }
        }
      }
      const reck = c.reckless && c.panic > 0;
      const len = c.hl * 2;
      let gap = Infinity;
      if (!c.turn) {
        const e = c.edge;
        const ahead = e.cars[e.cars.indexOf(c) + 1];
        const toEnd = e.len - c.s;
        const stopGap = toEnd - c.hl + 1.1; // front bumper stays behind the crosswalk
        if (ahead) gap = ahead.s - ahead.hl - c.s - c.hl;
        if (c.prio && ahead && (ahead.abandoned || ahead.crashed) && gap < 3 && c.v < 0.5) { this.shove(c, ahead); gap = Infinity; }
        else {
          const sig = this.signal(e.to, e.axis);
          if (!c.resNode && !reck && (sig === 2 || (sig === 1 && toEnd > 6 + c.v * 0.7))) gap = stopGap;
          else {
            const nx = c.next, T = this.turnOf(c);
            const space = entrySpace(nx);
            const node = e.to;
            if (reck) gap = toEnd + T.len + space - c.hl - 1.5; // reckless: runs the light, ignores right of way
            else if (!c.resNode) {
              let blocked = toEnd > 0.8 && space < len + 3;                       // don't block the box
              if (!blocked && toEnd > 0.8 && this.mustYieldLeft(c, e, nx)) blocked = true; // yield to oncoming
              if (!blocked) for (const o of node.res) if (this.conflicts(T, o)) { blocked = true; break; } // crossing paths
              if (blocked) gap = stopGap;
              else {
                gap = toEnd + T.len + space - c.hl - 1.5;
                // close enough to the stop line: reserve the crossing
                if (toEnd < Math.max(4, (c.v * c.v) / 14 + 4)) { node.res.push(c); c.resNode = node; }
              }
            } else gap = toEnd + T.len + space - c.hl - 1.5;
          }
        }
        // pull up at a pump / a camp gate / short of a roadblock
        if (c.dest && e === c.dest.e && c.s <= c.dest.s + 0.5) {
          const g2 = c.dest.s - c.s;
          if (g2 < gap) gap = g2;
          if (g2 < 1.6 && c.v < 0.6 && !c.hold) { c.hold = c.dest.hold; c.holdFn = c.dest.fn; c.dest = null; }
        }
        if (e.block !== undefined && c.s < e.block) {
          const g3 = e.block - c.s - c.hl - 2;
          if (g3 < gap) gap = g3;
          if (g3 < 18 && c.v < 0.5 && !c.prio && !c.decided) this.atBlock(c);
        }
      } else {
        const space = entrySpace(c.turn.next);
        const own = (1 - c.turn.u) * c.turn.len;
        let sp = space;
        // ignore ourselves in the turning list
        if (c.turn.next.cars.length) sp = c.turn.next.cars[0].s - c.turn.next.cars[0].hl;
        else sp = Infinity;
        const tc = turning.get(c.turn.next.id);
        if (tc) for (const o of tc) if (o !== c && o.turn && o.turn.u > c.turn.u) sp = Math.min(sp, -(1 - o.turn.u) * o.turn.len - o.hl);
        gap = own + sp - c.hl - 1.5;
      }
      // geometric look-ahead: other cars from any direction, pedestrians, rubble
      const look = Math.min(30, 4 + (c.v * c.v) / 12 + c.v * 0.6) * (reck ? 0.35 : 1);
      const hit = this.scan(c, look, reck);
      if (c.hold > 0) {
        gap = Math.min(gap, 0); c.hold -= dt; c.stuck = 0;
        if (c.hold <= 0) { c.hold = 0; const fn = c.holdFn; c.holdFn = null; if (fn) fn(c); }
      }
      if (hit - 1.6 < gap) gap = hit - 1.6;
      // speed control: brake to stop within the free gap
      const vmax = (c.fuel > 0 ? c.vmax : 0) * (c.panic > 0 ? 1.4 : 1) * (c.turn ? Math.min(c.turn.from.speed, c.turn.next.speed, 1) : c.edge.speed);
      const desired = Math.min(vmax, Math.sqrt(Math.max(0, gap - 1.0) * 2 * 7));
      if (c.v < desired) c.v = Math.min(desired, c.v + (c.panic > 0 ? 6 : 4) * dt);
      else c.v = Math.max(desired, c.v - (reck ? 7 : 16) * dt);
      if (gap < 0.3) c.v = 0;

      // stuck handling
      if (c.v < 0.2) {
        c.stuck += dt;
        if (c.blockKind === 1 || (c.blockKind === 3 && c.blocker && (c.blocker.crashed || c.blocker.abandoned))) c.blocked += dt;
      } else { c.stuck = 0; c.blocked = 0; }
      if (c.fuel <= 0 && c.v < 0.1 && !c.hold) { if (!c.prio && this.apoc && !c.triedSiphon && (c.triedSiphon = true) && this.siphon(c, 25)) continue; this.abandon(c); continue; } // ran dry: left where it stopped
      // desperate drivers leave the road when it is blocked or jammed
      const desperate = !c.prio && (c.panic > 0 || this.apoc);
      // gridlock with a civilian car: the soldiers order the driver out and push the car aside
      if (c.prio && c.blockKind === 3 && c.blocker && !c.blocker.prio && !c.blocker.abandoned && !c.blocker.crashed && !c.blocker.off && !c.blocker.drive && c.blocker.stuck > 20 && c.stuck > 15) this.disembark(c.blocker);
      if (c.prio && c.blockKind === 3 && c.blocker && (c.blocker.abandoned || c.blocker.crashed) && !c.blocker.pushed && c.v < 0.5) this.shove(c, c.blocker);
      else if (c.prio && !c.turn && c.stuck > 30) this.goAround(c);
      else if (c.blocked > 3 && !c.turn) { if (c.prio) this.goAround(c); else if (!this.uTurn(c) && desperate) this.goOff(c); }
      else if (!c.turn && !c.hold && c.blockKind && ((c.panic > 0 && c.stuck > 8) ||
        (this.apoc && c.stuck > 20 && (c.blockKind !== 3 || !c.blocker || c.blocker.stuck > 20 || c.blocker.abandoned || c.blocker.off)))) { if (c.prio) this.goAround(c); else this.goOff(c); }
      // the exit we wanted is jammed (a car left in the junction): take another one
      else if (!c.turn && !c.resNode && c.stuck > 8 && !c.blockKind && c.edge.len - c.s < 16 && this.signal(c.edge.to, c.edge.axis) === 0) {
        const alts = c.edge.to.out.filter((o) => o !== c.next && o !== c.edge.rev && entrySpace(o) > c.hl * 2 + 3);
        if (alts.length) { c.next = alts[(rand() * alts.length) | 0]; c.turnCache = null; c.stuck = 0; }
      }
      if (c.off) { this.place(c); continue; }
      if (c.stuck > 40 && !this.apoc && !c.prio && !this.game.isVisible(c.x, c.z)) { this.despawn(c); continue; }

      // integrate along the route
      if (!c.turn) {
        c.s += c.v * dt;
        const e = c.edge;
        if (c.s >= e.len && e.to.rim && !c.prio && !this.game.isVisible(c.x, c.z)) { if (this.apoc) { this.game.stats.escaped++; if (!c.motor && !c.mil) this.game.outside.car('car', c.x, c.z); } this.despawn(c); continue; } // drives off the map
        if (c.s >= e.len) {
          c.turn = this.turnOf(c);
          c.turn.u = (c.s - e.len) / c.turn.len;
          c.turnCache = null;
        } else Traffic.onEdge(e, c.s, c);
      }
      if (c.turn) {
        const T = c.turn;
        T.u += (c.v * dt) / T.len;
        if (T.u >= 1) {
          this.release(c);
          c.edge = T.next; c.s = (T.u - 1) * T.len; c.turn = null; c.next = this.pickNext(c.edge, c);
          Traffic.onEdge(c.edge, c.s, c);
        } else Traffic.bez(T, T.u, c);
      }
      c.heading = c.h;
      c.y = 0;
      this.place(c);
    }
    // collisions (only happen when someone drives recklessly)
    for (const c of cars) {
      if (!c.alive || c.crashed || c.v < 1.5) continue;
      this.hash.query(c.x, c.z, 7, (k) => {
        const o = cars[k];
        if (!o || o === c || !o.alive) return false;
        if (obbOverlap(c.x, c.z, c.heading, c.hl * 0.92, c.hw * 0.9, o.x, o.z, o.heading, o.hl * 0.92, o.hw * 0.9)) { this.crash(c, o); return true; }
        return false;
      });
    }
    this.fleeing = fleeing;
    for (let k = cars.length - 1; k >= 0; k--) if (!cars[k].alive) cars.splice(k, 1);
    let active = 0;
    for (const c of cars) if (!c.crashed && !c.abandoned && !c.prio) active++;
    if (this.alertT >= 0) this.target = Math.round(this.baseTarget * 0.3 * Math.max(0.15, Math.exp(-(this.time - this.alertT) / (DAY * 1.2))));
    if (active < this.target && rand() < dt * 3) this.spawn(false);
    else if (active > this.target && rand() < dt * 0.6) {
      // people stop driving: cars quietly leave the streets where nobody's looking
      const c = cars[(rand() * cars.length) | 0];
      if (c && !c.crashed && !c.abandoned && !c.prio && !c.dest && !this.game.isVisible(c.x, c.z)) this.despawn(c);
    }
    // signal bulbs
    const ph = Math.floor(this.time * 4);
    if (ph !== this.lastSig) {
      this.lastSig = ph;
      const col = new THREE.Color();
      for (const s of this.signals) {
        const st = this.signal(s.node, s.axis);
        col.setRGB(...(st === 0 ? [0.2, 2.2, 0.6] : st === 1 ? [2.4, 1.6, 0.2] : [2.6, 0.15, 0.1]));
        this.bulbMesh.setColorAt(s.bulb, col);
        const yOff = st === 0 ? 4.0 : st === 1 ? 4.4 : 4.8;
        const fx = Math.sin(s.rot) * 0.2, fz = Math.cos(s.rot) * 0.2;
        _m.compose(_v.set(s.x + fx, BLOCK_Y + yOff, s.z + fz), _q.identity(), _s.set(1, 1, 1));
        this.bulbMesh.setMatrixAt(s.bulb, _m);
      }
      this.bulbMesh.instanceColor.needsUpdate = true;
      this.bulbMesh.instanceMatrix.needsUpdate = true;
    }
    for (const t of this.types) t.dirty.flush();
    this.headGlow.flush(); this.tailGlow.flush();
  }

  /** a scripted manoeuvre off the lanes (army trucks turning in and out of their camp) */
  driveScript(c, dt) {
    const D = c.drive;
    if (!D.pts.length) {
      c.v = 0;
      if (D.fn) { const fn = D.fn; D.fn = null; fn(c); }
      if (c.drive === D) this.place(c);
      return;
    }
    const p = D.pts[0], dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz);
    if (d < 0.5) { D.pts.shift(); return; }
    c.heading += Math.max(-1.6 * dt, Math.min(1.6 * dt, angDiff(Math.atan2(dx, dz), c.heading)));
    c.v = Math.min(4, 0.6 + d);
    const sp = Math.min(d, c.v * dt);
    c.x += (dx / d) * sp; c.z += (dz / d) * sp;
    c.h = c.heading; c.y = this.gTop(c.x, c.z);
    this.place(c);
  }
  /** put a car that has been off the lanes back onto lane e at s */
  putOnLane(c, e, s) {
    c.drive = null; c.off = null; c.edge = e; c.s = s; c.turn = null; c.turnCache = null; c.stuck = 0; c.blocked = 0; c.v = 0;
    Traffic.onEdge(e, s, c); c.heading = c.h; c.y = 0;
    c.next = this.pickNext(e, c);
  }

  get apoc() { return !!(this.game.survival && this.game.survival.alert); }

  /** the emergency broadcast: petrol stations stop pumping, many drivers try to get out of town */
  onAlert() {
    this.alertT = this.time;
    for (const c of this.cars) if (!c.crashed && !c.abandoned && !c.prio && rand() < 0.7) c.leaving = true;
  }

  /** a driver reaches a closed roadblock: some try to get round it, most turn back */
  atBlock(c) {
    if (c.motor && this.game.groups && this.game.groups.motor.atBlock(c)) return;
    c.decided = true;
    if (c.leaving && rand() < 0.35) {
      const e = c.edge, R = WORLD_HALF - 10;
      c.breakout = true; c.leaving = false; c.panic = 30;
      this.goOff(c, e.dx ? Math.sign(e.dx) * R : c.x + (rand() - 0.5) * 60, e.dz ? Math.sign(e.dz) * R : c.z + (rand() - 0.5) * 60);
      this.game.military.onBreakout(c);
    } else {
      c.leaving = false; c.wantU = true; c.shelterT = 20 + rand() * 50;
      this.game.stats.turnedBack++;
    }
  }
  /** turned back at the cordon: they leave the car somewhere and look for a roof */
  disembark(c) {
    c.shelterT = undefined;
    this.abandon(c);
    const i = this.game.peds.placeHuman(c.x + Math.cos(c.heading) * 2, c.z - Math.sin(c.heading) * 2);
    if (i >= 0) this.game.stats.sheltered++;
  }
  /** soldiers fire on a car running the cordon */
  shootCar(c) {
    c.hits = (c.hits || 0) + 1;
    const G = this.game, p = new THREE.Vector3(c.x, 1.2, c.z);
    G.fx.chips(p, 0xd8e4ea, 3, 4);
    if (c.hits >= 3 && rand() < 0.45) {
      // the driver is hit: the car rolls to a stop
      c.breakout = false;
      this.abandon(c);
      c.t.tint.setXYZ(c.idx, c.color.r * 0.7, c.color.g * 0.7, c.color.b * 0.7); c.t.tint.needsUpdate = true;
      G.stats.shotDrivers++;
      G.military.riseLater(c.x, c.z);
      return true;
    }
    return false;
  }

  burn(c, dt) {
    if (c.fuel <= 0) return;
    const load = Math.abs(c.v) > 0.3 ? 0.35 + 0.65 * Math.min(1.5, Math.abs(c.v) / 12) : 0.12;
    c.fuel -= (c.tank / (DAY * TANK_DAYS)) * dt * load * (c.off ? 1.8 : 1);
    if (c.fuel < c.tank * 0.1 && !this.apoc) c.fuel = c.tank; // fills up at a petrol station (while they still pump)
    if (c.fuel < 0) c.fuel = 0;
  }

  abandon(c) {
    if (c.abandoned) return;
    c.abandoned = true; c.v = 0; c.crashT = 0; c.panic = 0; c.reckless = false;
    this.release(c);
    const gi = c.t.glowBase + c.idx;
    this.headGlow.hide(gi); this.tailGlow.hide(gi);
    if (c.fuel <= 0) this.game.stats.dry++;
    if (c.mil) this.game.military.onTruckDry(c);
    if (c.svc) this.game.services.onVehicleLost(c);
    if (c.motor && this.game.groups) this.game.groups.motor.abandoned(c);
    if (c.bus && this.game.refuge) this.game.refuge.busLost(c);
  }

  // ------------------------------------------------------------ off-road
  gKind(x, z) {
    const T = this.game.terrain; if (!T) return K.ASPHALT;
    const i = Math.floor((x + T.half) / T.res), j = Math.floor((z + T.half) / T.res);
    return i < 0 || j < 0 || i >= T.n || j >= T.n ? K.GRASS : T.kind[i + j * T.n];
  }
  gTop(x, z) {
    const T = this.game.terrain; if (!T) return 0;
    const i = Math.floor((x + T.half) / T.res), j = Math.floor((z + T.half) / T.res);
    return i < 0 || j < 0 || i >= T.n || j >= T.n ? -0.06 : Math.max(-0.06, T.top[i + j * T.n]);
  }
  /** can a car be here at all? (not in a house, a lake, a rubble heap or a tree) */
  passable(x, z) {
    const W = WORLD_HALF - 3;
    if (x < -W || x > W || z < -W || z > W) return false;
    const T = this.game.terrain;
    if (T) { const c = Math.floor((x + T.half) / T.res) + Math.floor((z + T.half) / T.res) * T.n; if (T.kind[c] === K.WATER || T.solid[c]) return false; }
    const b = this.game.tileMap(x, z); if (b && !b.collapsed) return false;
    if (this.game.rubble.pile(x, z) > 0.7) return false;
    if (this.game.scars && this.game.scars.craterAt(x, z) > 0.3) return false;
    if (this.game.structs.gapAt(x, z)) return false;
    let tree = false;
    this.game.props.query(x, z, 1.6, (p) => { if (p.kind === 'tree' || p.kind === 'pine') tree = true; });
    return !tree;
  }
  carNear(x, z, c, r) {
    const cars = this.cars;
    return this.hash.query(x, z, r, (k) => { const o = cars[k]; return o && o !== c && Math.hypot(o.x - x, o.z - z) < r; });
  }
  overlapAny(c, x, z, h = c.heading) {
    const cars = this.cars;
    return this.hash.query(x, z, 6, (k) => { const o = cars[k]; return o && o !== c && obbOverlap(x, z, h, c.hl + 0.15, c.hw + 0.1, o.x, o.z, o.heading, o.hl, o.hw); });
  }
  wetness() {
    const C = this.game.climate;
    return C ? Math.min(1.5, C.wet + C.cover * 0.8) : 0;
  }

  /** leave the road: head across open ground, away from the danger (or out of town) */
  goOff(c, tx, tz) {
    this.release(c);
    let ax = c.x - (c.panic > 0 ? c.fx : 0), az = c.z - (c.panic > 0 ? c.fz : 0);
    if (Math.hypot(ax, az) < 5) { ax = Math.sin(c.heading); az = Math.cos(c.heading); }
    const d = Math.hypot(ax, az), R = WORLD_HALF - 10;
    let gx = Math.max(-R, Math.min(R, c.x + (ax / d) * 2000)), gz = Math.max(-R, Math.min(R, c.z + (az / d) * 2000));
    if (tx !== undefined) { gx = tx; gz = tz; }
    c.off = { gx, gz, t: 0, st: 0, stall: 0, back: c.blockKind === 3 ? 0.9 : 0, bogT: 0, join: null, from: c.edge, fromS: c.s, free: 0, h: c.heading };
    c.turn = null; c.turnCache = null; c.stuck = 0; c.blocked = 0;
    this.game.stats.offroad++;
  }

  /** an army truck pushes a dead car out of the lane onto the verge */
  shove(t, o) {
    const hx = Math.sin(t.heading), hz = Math.cos(t.heading), rx = hz, rz = -hx; // truck's right
    const side = ((o.x - t.x) * rx + (o.z - t.z) * rz) >= -0.5 ? 1 : -1;
    let d = side;
    let m = 7;
    if (!this.passable(o.x + rx * m * d, o.z + rz * m * d)) { if (this.passable(o.x - rx * m * d, o.z - rz * m * d)) d = -d; else m = 3.5; }
    o.pushed = true; o.turn = null; this.release(o);
    o.shove = { dx: rx * m * d + hx * 2, dz: rz * m * d + hz * 2, r: (rand() - 0.5) * 1.2, t: 1.6 };
    t.stuck = 0; t.blocked = 0;
    if (this.game.isVisible(o.x, o.z)) { this.game.audio.crash(3, this.game.camDist(o)); this.game.fx.chips(new THREE.Vector3(o.x, 0.8, o.z), 0xb8c4cc, 4, 3); }
  }

  /** move a jammed army truck past the jam: out of sight it just gets there, in sight it drives round off-road */
  unjam(c) {
    let e, s0;
    if (c.turn) { e = c.turn.next; s0 = 10; }
    else if (c.edge.len - c.s < 20 && c.next) { e = c.next; s0 = 10; }
    else { e = c.edge; s0 = c.s + 25; }
    for (let s = s0; s < e.len - 4; s += 12) {
      if (e.cars.some((q) => Math.abs(q.s - s) < 10) || this.cars.some((q) => q !== c && q.alive && Math.abs(q.x - (e.sx + e.dx * s)) < 6 && Math.abs(q.z - (e.sz + e.dz * s)) < 6)) continue;
      this.release(c);
      if (!this.game.isVisible(c.x, c.z) && !this.game.isVisible(e.sx + e.dx * s, e.sz + e.dz * s)) { this.putOnLane(c, e, s); this.place(c); return true; }
      if (c.turn) return false;
      this.goOff(c, e.sx + e.dx * s, e.sz + e.dz * s); c.off.around = true; c.off.back = 1; this.game.stats.offroad--;
      return true;
    }
    return false;
  }

  /** army trucks don't give up: round the obstacle on the verge and back onto the same road */
  goAround(c) {
    const e = c.edge, a = Math.min(e.len - 4, c.s + 45);
    this.goOff(c, e.sx + e.dx * a, e.sz + e.dz * a);
    c.off.around = true; c.off.back = 1;
    this.game.stats.offroad--;
  }

  /** pick a heading: open ground towards the goal, avoiding houses, water, trees, cars and soft fields */
  steerOff(c) {
    const o = c.off, wet = this.wetness();
    const gx = o.join ? o.join.x : o.gx, gz = o.join ? o.join.z : o.gz;
    const goalH = Math.atan2(gx - c.x, gz - c.z);
    let best = c.heading, bs = -1e9, bf = 0;
    for (const da of OFFS) {
      const h = c.heading + da, sx = Math.sin(h), sz = Math.cos(h);
      let free = 15, cost = 0;
      for (let d = 2.5; d <= 15; d += 2.5) {
        const x = c.x + sx * (d + c.hl * 0.5), z = c.z + sz * (d + c.hl * 0.5);
        if (!this.passable(x, z) || !this.passable(x + sz * c.hw, z - sx * c.hw) || !this.passable(x - sz * c.hw, z + sx * c.hw) || this.carNear(x, z, c, 3.2)) { free = d - 2.5; break; }
        const t = TERRAIN[this.gKind(x, z)] || TERRAIN[K.GRASS];
        cost += (1 - t.v) + t.bog * 25 * (0.4 + wet);
      }
      const sc = Math.min(free, 12) * 1.4 + Math.cos(angDiff(goalH, h)) * (o.join ? 16 : 10) - cost * 1.2 - Math.abs(da) * 1.2;
      if (sc > bs) { bs = sc; best = h; bf = free; }
    }
    o.h = best; o.free = bf;
    if (bf < 1.5 && o.back <= 0) o.back = 1.2; // boxed in: back up a little
  }

  /** a lane close by that leads the right way: get back onto the road there */
  findJoin(c) {
    const o = c.off, goalH = Math.atan2(o.gx - c.x, o.gz - c.z), rub = this.game.rubble;
    let best = null, bd = 1e9;
    for (const e of this.edges) {
      const s = (c.x - e.sx) * e.dx + (c.z - e.sz) * e.dz;
      if (o.t < 15 && (e === o.from || e === (o.from && o.from.rev)) && !(o.around && e === o.from && s > o.fromS + 9)) continue;
      if (s < 2 || s > e.len - 16) continue;
      const lat = (c.x - e.sx) * e.rx + (c.z - e.sz) * e.rz;
      if (Math.abs(lat) > 16) continue;
      const eh = Math.atan2(e.dx, e.dz);
      if (Math.cos(angDiff(eh, c.heading)) < 0.2 || Math.cos(angDiff(eh, goalH)) < 0.2) continue;
      if (this.danger(e.to) > 0.3) continue;
      if (e.block !== undefined && s < e.block + 6) continue; // not back in front of the roadblock
      const js = s + 12, x = e.sx + e.dx * js, z = e.sz + e.dz * js;
      if (rub.pile(x, z) > 0.3 || e.cars.some((q) => q.s > s - 8 && q.s < js + 12)) continue;
      const sc = Math.abs(lat) - Math.cos(angDiff(eh, goalH)) * 6;
      if (sc < bd) { bd = sc; best = { e, s: js, x, z }; }
    }
    o.join = best;
  }

  driveOff(c, dt) {
    const o = c.off, G = this.game;
    o.t += dt;
    const sx = Math.sin(c.heading), sz = Math.cos(c.heading);
    if (c.bogged) {
      // wheels spinning in the mud
      c.v = 0; o.bogT += dt;
      if (c.fuel > 0 && rand() < dt * 3 && G.isVisible(c.x, c.z)) G.fx.dust(new THREE.Vector3(c.x - sx * c.hl, c.y + 0.4, c.z - sz * c.hl), 0.7, 1);
      if (c.fuel > 0 && o.bogT > 5 && rand() < dt * 0.05) { c.bogged = false; o.bogT = 0; o.back = 1; c.y += 0.12; } // rocked it loose
      else if (o.bogT > 22 || c.fuel <= 0) { G.stats.bogged++; this.abandon(c); }
      this.place(c);
      return;
    }
    if ((o.st -= dt) <= 0) {
      o.st = 0.25 + rand() * 0.1;
      if (o.t > 4 && !o.join && ((this.frame + c.uid) & 3) === 0) this.findJoin(c);
      this.steerOff(c);
    }
    const T = TERRAIN[this.gKind(c.x, c.z)] || TERRAIN[K.GRASS];
    if (o.back > 0) {
      o.back -= dt;
      c.v = c.fuel > 0 ? -2 : 0;
      const h = c.heading - Math.max(-0.7 * dt, Math.min(0.7 * dt, angDiff(o.h, c.heading)));
      const nx = c.x + Math.sin(h) * c.v * dt, nz = c.z + Math.cos(h) * c.v * dt;
      if (this.passable(nx - Math.sin(h) * c.hl, nz - Math.cos(h) * c.hl) && !this.overlapAny(c, nx, nz, h)) { c.x = nx; c.z = nz; c.heading = h; } else { o.back = 0; c.v = 0; }
    } else {
      const dh = angDiff(o.h, c.heading);
      const h0 = c.heading;
      c.heading += Math.max(-1.4 * dt, Math.min(1.4 * dt, dh)) * Math.min(1, 0.35 + Math.abs(c.v) / 5);
      let vT = c.fuel > 0 ? c.vmax * (c.panic > 0 ? 1.1 : 0.85) * Math.max(0.25, T.v) : 0;
      vT = Math.min(vT, Math.sqrt(Math.max(0, o.free - 1.5) * 2 * 5));
      if (Math.abs(dh) > 1.1) vT = Math.min(vT, 3);
      // people in the way (the undead are fair game once the world has ended)
      if (G.peds.anyNear(c.x + sx * (c.hl + 1.5), c.z + sz * (c.hl + 1.5), c.hw + 0.8, this.apoc || c.panic > 0) === 2) vT = 0;
      c.v = c.v < vT ? Math.min(vT, Math.max(0, c.v) + 3 * dt) : Math.max(vT, c.v - 9 * dt);
      const hx = Math.sin(c.heading), hz = Math.cos(c.heading);
      const nx = c.x + hx * c.v * dt, nz = c.z + hz * c.v * dt;
      if (!this.passable(nx + hx * c.hl, nz + hz * c.hl) || this.overlapAny(c, nx, nz)) { c.v = 0; o.st = 0; c.heading = h0; } else { c.x = nx; c.z = nz; }
      // soft ground: the faster and the wetter, the likelier it bogs down
      if (c.v > 2 && T.bog > 0 && rand() < dt * T.bog * (1 + this.wetness() * 3) * (c.v / 8)) {
        c.bogged = true; o.bogT = 0; c.v = 0;
        if (G.isVisible(c.x, c.z)) G.ui.toast('A car got stuck in the mud', 'info');
      }
    }
    c.h = c.heading;
    c.y = this.gTop(c.x, c.z) - (c.bogged ? 0.14 : 0);
    if (Math.abs(c.v) < 0.2) o.stall += dt; else o.stall = 0;
    if (o.stall > 12 && c.prio && c.fuel > 0) { o.stall = 0; o.back = 1.5; o.join = null; }
    // an army truck that can't find its way round in a reasonable time gets there somehow (out of sight)
    if (c.prio && o.around && o.t > 45 && !G.isVisible(c.x, c.z) && o.from) {
      const e = o.from, s = Math.min(e.len - 3, o.fromS + 30);
      if (!e.cars.some((q) => Math.abs(q.s - s) < 10)) { this.putOnLane(c, e, s); this.place(c); return; }
    }
    if (o.stall > 12) {
      if (this.apoc || c.fuel <= 0) { this.abandon(c); this.place(c); return; }
      if (!G.isVisible(c.x, c.z)) { this.despawn(c); return; }
    }
    // reached the edge of the map: gone
    const W = WORLD_HALF - 14;
    if ((Math.abs(c.x) > W || Math.abs(c.z) > W) && !c.prio && !G.isVisible(c.x, c.z)) { if (this.apoc) { G.stats.escaped++; if (!c.motor && !c.mil) G.outside.car(c.breakout ? 'breakout' : 'car', c.x, c.z); } if (c.breakout) G.military.onEscaped(c); this.despawn(c); return; }
    // back onto a road
    const J = o.join;
    if (J) {
      const e = J.e, s = (c.x - e.sx) * e.dx + (c.z - e.sz) * e.dz, lat = (c.x - e.sx) * e.rx + (c.z - e.sz) * e.rz;
      const ang = Math.abs(angDiff(c.heading, Math.atan2(e.dx, e.dz)));
      if (Math.abs(lat) < 0.9 && ang < 0.45 && s > 0 && s < e.len - 1 && !e.cars.some((q) => Math.abs(q.s - s) < 9)) {
        c.off = null; c.edge = e; c.s = s; c.turn = null; c.turnCache = null; c.stuck = 0; c.blocked = 0;
        c.next = this.pickNext(e, c);
        Traffic.onEdge(e, s, c); c.heading = c.h; c.y = 0;
      } else if (s > J.s - 4) {
        const js = J.s + 10;
        if (js < e.len - 2) { J.s = js; J.x = e.sx + e.dx * js; J.z = e.sz + e.dz * js; } else o.join = null;
      }
    }
    this.place(c);
  }

  despawn(c) {
    if (c.motor && this.game.groups) this.game.groups.motor.gone(c);
    c.alive = false;
    this.release(c);
    const gi = c.t.glowBase + c.idx;
    this.headGlow.hide(gi); this.tailGlow.hide(gi);
    _m.makeScale(0, 0, 0); c.t.mesh.setMatrixAt(c.idx, _m); c.t.dirty.mark(c.idx);
    c.t.free.push(c.idx);
  }

  place(c) {
    _m.compose(_v.set(c.x, c.y, c.z), _q.setFromAxisAngle(Y, c.heading), _s.set(1, 1, 1));
    c.t.mesh.setMatrixAt(c.idx, _m);
    c.t.dirty.mark(c.idx);
    const gi = c.t.glowBase + c.idx;
    if (!c.parked && !c.abandoned) {
      const hx = Math.sin(c.heading), hz = Math.cos(c.heading);
      this.headGlow.set(gi, c.x + hx * 6, 0.05, c.z + hz * 6, 4, 0.55, c.heading, 1.7);
      this.tailGlow.set(gi, c.x - hx * 2.6, 0.05, c.z - hz * 2.6, 2.6, 0.5, c.heading, 0.8);
    }
  }

  /** remove a car from traffic and turn it into a wreck body */
  wreck(c, from, strength) {
    if (!c.alive) return;
    c.alive = false;
    this.release(c);
    const gi = c.t.glowBase + c.idx;
    this.headGlow.hide(gi); this.tailGlow.hide(gi);
    const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1);
    const pi = this.parked.indexOf(c); if (pi >= 0) this.parked.splice(pi, 1);
    // scorched paint
    c.t.tint.setXYZ(c.idx, c.color.r * 0.25 + 0.04, c.color.g * 0.25 + 0.035, c.color.b * 0.25 + 0.03);
    c.t.tint.needsUpdate = true;
    const T = this.types[c.type];
    _v.set(c.x - from.x, 0, c.z - from.z); const d = _v.length() || 1; _v.divideScalar(d);
    const up = Math.max(2, strength * 0.7);
    const body = new Body({
      mesh: T.mesh, idx: c.idx, dirty: T.dirty, pos: new THREE.Vector3(c.x, c.y + T.off, c.z),
      quat: _q.setFromAxisAngle(Y, c.heading), scale: _s.set(1, 1, 1),
      half: new THREE.Vector3(...T.half), offset: new THREE.Vector3(0, T.off, 0),
      vel: new THREE.Vector3(_v.x * strength * 0.8, up, _v.z * strength * 0.8),
      ang: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(strength * 0.35),
      kind: 'car', maxAge: 12,
      onSleep: (b) => { if (!b.removed) this.game.rubble.raise(b.pos.x, b.pos.z, 1.6, b.pos.y + 0.3); },
    });
    body.impacted = true;
    c.body = body;
    this.wrecks.push(c);
    this.game.physics.add(body);
    this.game.onCarWrecked(c);
    if (this.game.fire && rand() < 0.75) this.game.fire.onWreck(c, body);
  }

  /** the lane (and the point along it) closest to (x, z) */
  laneNear(x, z, maxD = 80) {
    let best = null, bd = maxD;
    for (const e of this.edges) {
      if (e.cut || e.len < 12) continue;
      const t = Math.max(5, Math.min(e.len - 5, (x - e.sx) * e.dx + (z - e.sz) * e.dz));
      const d = Math.hypot(e.sx + e.dx * t - x, e.sz + e.dz * t - z);
      if (d < bd) { bd = d; best = { e, s: t, d }; }
    }
    return best;
  }

  /** a bridge is down: the lanes across it are closed, routes are worked out afresh */
  cutAt(rect) {
    const inR = (x, z) => x > rect[0] - 2 && x < rect[2] + 2 && z > rect[1] - 2 && z < rect[3] + 2;
    for (const e of this.edges) {
      if (e.cut) continue;
      for (let t = 0; t <= e.len; t += 2) if (inR(e.sx + e.dx * t, e.sz + e.dz * t)) { e.cut = true; break; }
    }
    this.dist.clear();
    for (const c of this.cars) if (!c.turn && !c.resNode && !c.drive) { const nx = this.pickNext(c.edge, c); if (nx !== c.next) { c.next = nx; c.turnCache = null; } }
  }
  /** cars on a slab that falls away go into the river */
  fallAt(r) {
    for (const c of this.cars.concat(this.parked)) {
      if (!c.alive || c.x < r[0] - 1 || c.x > r[2] + 1 || c.z < r[1] - 1 || c.z > r[3] + 1) continue;
      this.wreck(c, { x: c.x, z: c.z + 0.1 }, 1);
      if (c.body) c.body.vel.set(0, -1, 0);
    }
  }

  blast(center, radius, power) {
    let n = 0;
    const all = this.cars.concat(this.parked);
    for (const c of all) {
      const d = Math.hypot(c.x - center.x, c.z - center.z);
      if (d < radius) { this.wreck(c, center, power * (1 - d / radius) + 4); n++; }
    }
    return n;
  }
  crushAt(p, r) {
    const all = this.cars.concat(this.parked);
    for (const c of all) if (Math.hypot(c.x - p.x, c.z - p.z) < r && p.y < 4) this.wreck(c, p, 2);
  }
  /** used to tell pedestrians where cars are (not needed now) */
}
