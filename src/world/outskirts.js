import * as THREE from 'three';
import { HALF_ROAD, BLOCK_Y, CELL, CITY_HALF, WORLD_HALF } from '../config.js';
import { K } from './ground.js';
import { BOX } from '../util/geometry.js';
import { mulberry32 } from '../util/rng.js';

/*
 * Everything outside the city's ring road, laid out the way real towns grow:
 *  - suburbs continue the city grid: two more rings of residential streets with
 *    sidewalks, lamps, detached houses on deep plots, driveways and back gardens,
 *    plus a school, a shopping parade, a church, a park and a few low-rise flats;
 *  - the country roads run on into farmland: a patchwork of fields aligned with
 *    the roads, separated by hedgerows, with pastures, orchards and woods;
 *  - villages sit where a lane crosses a country road (church, green with a pond,
 *    shop and inn), with farms at the end of their lanes and a few lone farmsteads;
 *  - a river crosses the north and east under bridges into a large lake.
 */

const GY = -0.06;              // open-country ground
const Y = BLOCK_Y + 0.04;      // lot surface
const FAR = 1300;              // farmland runs on to the horizon past the playable area
const ROAD = 0x55585e, LANE = 0x60636a, SIDE = 0xc9c4b9, MK = 0xf3f1e8, LAWN = 0x8aab5f;
/**
 * The suburbs' street lines: the city's own lines they carry on (the middle,
 * the two country roads, the city's edge) and the suburban rings beyond the
 * edge. A bigger city has grown over the rings: a 10-block city keeps the
 * outer one, a 12-block city reaches the farmland.
 */
let LINES = [], RINGS = [];
const suburbLines = () => {
  RINGS = [330, 400].filter((r) => r > CITY_HALF + 40);
  LINES = [...new Set([0, 128, CITY_HALF, ...RINGS])].flatMap((l) => (l ? [-l, l] : [0])).sort((a, b) => a - b);
};
suburbLines();
const HWL = (l) => (Math.abs(l) === 128 || Math.abs(l) === CITY_HALF ? HALF_ROAD : 4.5);
const OUT = 404.5;             // outer edge of the suburbs
const CROPS = [0xd8c070, 0xc9b56a, 0xa7c46c, 0x9dbb5f, 0x9a7a55, 0xb59a62, 0xdccf5a, 0x8fb35a, 0xc4b066];
const chaikin = (P, n = 3) => {
  for (let it = 0; it < n; it++) {
    const Q = [P[0]];
    for (let k = 0; k < P.length - 1; k++) { const [ax, az] = P[k], [bx, bz] = P[k + 1]; Q.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]); }
    Q.push(P[P.length - 1]); P = Q;
  }
  return P;
};
const RIVER0 = [[-1300, -600], [-880, -560], [-640, -520], [-420, -470], [-250, -455], [-128, -470], [0, -455], [128, -450], [300, -470], [430, -420], [500, -300], [505, -128], [495, 0], [495, 128], [520, 250], [550, 350]];
const OUTLET0 = [[592, 530], [585, 650], [620, 760], [600, 900], [630, 1300]];
const RIVER = chaikin(RIVER0), OUTLET = chaikin(OUTLET0);
const RW = 16;                 // river width
const LAKES0 = [{ x: 565, z: 430, r: 92, p: 0.7 }, { x: 612, z: 488, r: 64, p: 2.1 }];
const LAKES = LAKES0.map((l) => ({ ...l }));
/**
 * Each city's river winds its own way past the town and its lake has its own
 * shore (wob 0: Crumbleton's, as drawn). The river only ever bends away from
 * the town, and keeps its course past the dam; the arrays are changed in place
 * because the flood model holds on to them.
 */
export function shapeWater(wob) {
  const R = mulberry32(wob * 15485863 + 101);
  LAKES.forEach((l, i) => { const b = LAKES0[i]; Object.assign(l, wob ? { p: b.p + R() * 6.28, r: b.r * (0.88 + R() * 0.2), x: b.x + (R() - 0.5) * 24, z: b.z + (R() - 0.3) * 20 } : b); });
  const P = RIVER0.map(([x, z], k) => {
    if (!wob || k < 3 || k > RIVER0.length - 3) return [x, z];
    const out = R() * 34;                                  // away from the town only
    return Math.abs(z) > Math.abs(x) ? [x + (R() - 0.5) * 30, z - out] : [x + out, z + (R() - 0.5) * 30];
  });
  // the river runs into the lake and the outlet out of the other, wherever their shores are now
  RIVER.length = 0; RIVER.push(...chaikin(wob ? [...P, [LAKES[0].x, LAKES[0].z]] : P));
  OUTLET.length = 0; OUTLET.push(...chaikin(wob ? [[LAKES[1].x, LAKES[1].z], ...OUTLET0] : OUTLET0));
}
// irregular shoreline: radius wobbles with the angle
const lakeR = (l, a) => l.r * (1 + 0.16 * Math.sin(3 * a + l.p) + 0.08 * Math.sin(5 * a + l.p * 2.3) + 0.05 * Math.sin(9 * a + l.p * 4.1));

const VILL = [{ x: -128, z: -650, m: 'z' }, { x: 710, z: -128, m: 'x' }, { x: 128, z: 640, m: 'z' }];

/** places the simulation needs to know about: power station, petrol stations, the army's camp and roadblocks */
export const SITES = {
  plant: { x0: -745, z0: -445, x1: -495, z1: -300, road: -640, towers: [[-560, -340], [-560, -408]], chimney: [-640, -392], sub: [-417, -306] },
  // kerbside petrol stations by the country roads; side: which side of the road the forecourt is on
  stations: [
    { a: 440, ax: 'x', c: -128, side: -1 }, { a: 447, ax: 'z', c: 128, side: 1 },
    { a: -450, ax: 'x', c: 128, side: -1 }, { a: -428, ax: 'z', c: -128, side: 1 },
  ],
  camp: { x0: -116, z0: 432, x1: -36, z1: 516, road: -128, gate: 470 },
  // the refugee camp the army opens later: open farmland across the south road, a little further out
  refuge: { x0: -258, z0: 604, x1: -146, z1: 724, road: -128, gate: 664 },
  block: 845, // the army closes every road out of the region this far out
  // a concrete gravity dam holds back an embanked reservoir upstream of the town
  dam: { x: -800, z0: -606, z1: -486, H: 9, level: 7.5, res: [[-800, -606], [-1450, -790], [-1450, -300], [-800, -486]] },
};
/** woods and pastures where a hunter can find game (filled when the countryside is built) */
export const GROUNDS = [];
/** the water courses, for the flood model */
export const WATER = { RIVER, OUTLET, RW, LAKES, lakeR };
/** point in polygon */
export const inPoly = (x, z, P) => {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < ((P[j][0] - P[i][0]) * (z - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
  return c;
};

/** drivable roads outside the city, for the traffic graph: { ax: axis the road runs along, c: its across coordinate, a0..a1, hw } */
export function roadNet() {
  suburbLines();
  const E0 = CITY_HALF + HALF_ROAD, roads = [];
  for (const l of LINES) {
    const hw = HWL(l), arm = Math.abs(l) === 128;
    if (!arm && !RINGS.includes(Math.abs(l)) && OUT - E0 < 30) continue; // no suburbs left to run into
    const spans = RINGS.includes(Math.abs(l)) ? [[-OUT, OUT]] : [[arm ? -FAR : -OUT, -E0], [E0, arm ? FAR : OUT]];
    for (const [a0, a1] of spans) { roads.push({ ax: 'x', c: l, a0, a1, hw, arm }); roads.push({ ax: 'z', c: l, a0, a1, hw, arm }); }
  }
  // the lane through each village, crossing its main road
  roads.push({ ax: 'z', c: SITES.plant.road, a0: SITES.plant.z1, a1: -128 - HALF_ROAD, hw: 4, lane: true }); // works road to the power station
  for (const V of VILL) roads.push(V.m === 'z' ? { ax: 'x', c: V.z, a0: V.x - 156, a1: V.x + 156, hw: 3.5, lane: true } : { ax: 'z', c: V.x, a0: V.z - 156, a1: V.z + 156, hw: 3.5, lane: true });
  return { roads, LINES, OUT };
}

export function buildOutskirts(ctx) {
  const { game, gb, props, seed, addB, S, FAC, TRIM, ROOFS, FIRST, parked } = ctx;
  const st = props.statics, rub = game.rubble;
  const R = mulberry32(seed * 7919 + 17);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const rnd = (a, b) => a + R() * (b - a);
  suburbLines();
  const E0 = CITY_HALF + HALF_ROAD, W = WORLD_HALF;
  const box = (x, y, z, sx, sy, sz, color, rot = 0) => st.add(BOX, { color, pos: [x, y, z], scale: [sx, sy, sz], rot: [0, rot, 0] });
  const tree = (x, z, y = GY, s = 1, kind) => props.add(kind || (R() < 0.3 ? 'pine' : 'tree'), x, y, z, R() * 6.28, s * (0.85 + R() * 0.35));
  const Q = (x0, z0, x1, z1, y, kind, col) => gb.quad(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), y, kind, col);
  const base = (x0, z0, x1, z1, y) => rub.setBaseRect(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), y);

  // pedestrian paths of the outskirts (handed to the pedestrian graph)
  const nodes = [], links = [], attach = [];
  const node = (x, z) => { nodes.push({ x, z }); return nodes.length - 1; };
  const link = (a, b) => { if (a !== b && a >= 0 && b >= 0) links.push([a, b]); };

  // ---------------- reserved areas and water
  const reserved = [];
  const reserve = (x0, z0, x1, z1) => reserved.push([Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)]);
  const inRes = (x, z, pad = 0) => reserved.some((r) => x > r[0] - pad && x < r[2] + pad && z > r[1] - pad && z < r[3] + pad);
  const rectRes = (x0, z0, x1, z1) => reserved.some((r) => x1 > r[0] && x0 < r[2] && z1 > r[1] && z0 < r[3]);
  const segD = (x, z, a, b) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
  };
  const lineD = (x, z, P) => { let d = 1e9; for (let k = 1; k < P.length; k++) d = Math.min(d, segD(x, z, P[k - 1], P[k])); return d; };
  const riverD = (x, z) => Math.min(lineD(x, z, RIVER), lineD(x, z, OUTLET));
  const lakeD = (x, z) => Math.min(...LAKES.map((l) => Math.hypot(x - l.x, z - l.z) - lakeR(l, Math.atan2(z - l.z, x - l.x))));
  const blob = (l, add, y, kind, col) => {
    const c = new THREE.Color(col), n = 72;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, r0 = lakeR(l, a0) + add, r1 = lakeR(l, a1) + add;
      gb._tri([l.x, y, l.z], [l.x + Math.cos(a1) * r1, y, l.z + Math.sin(a1) * r1], [l.x + Math.cos(a0) * r0, y, l.z + Math.sin(a0) * r0], [0, 1, 0], c, kind);
    }
  };
  const DAM = SITES.dam;
  const inResv = (x, z) => x < DAM.x + 2 && inPoly(x, z, DAM.res);
  const wet = (x, z, pad = 0) => riverD(x, z) < RW / 2 + pad || lakeD(x, z) < pad || inResv(x, z) || (x < DAM.x + 14 + pad && x > DAM.x - 40 && z > DAM.z0 - 8 && z < DAM.z1 + 8);
  const rectWet = (x0, z0, x1, z1, pad) => {
    for (let x = x0; x <= x1 + 0.1; x += Math.max(8, (x1 - x0) / 8)) for (let z = z0; z <= z1 + 0.1; z += Math.max(8, (z1 - z0) / 8)) if (wet(x, z, pad)) return true;
    return false;
  };

  const vw = (V, u, v) => (V.m === 'z' ? { x: V.x + v, z: V.z + u } : { x: V.x + u, z: V.z + v });
  for (const V of VILL) for (const [u0, v0, u1, v1] of [[-129, -37, 129, 37], [-32, -132, 32, 132], [-5, -156, 5, 156], [-27, 152, 27, 206], [-27, -206, 27, -152]]) { const a = vw(V, u0, v0), b = vw(V, u1, v1); reserve(a.x, a.z, b.x, b.z); }
  const FARMS = [
    { x: 208, z: -600, ax: 'x', from: 128 + HALF_ROAD }, { x: -560, z: -208, ax: 'z', from: -128 - HALF_ROAD },
    { x: -208, z: 560, ax: 'x', from: -128 - HALF_ROAD }, { x: 760, z: 208, ax: 'z', from: 128 + HALF_ROAD },
  ];
  for (const f of FARMS) {
    reserve(f.x - 26, f.z - 26, f.x + 26, f.z + 26);
    if (f.ax === 'x') reserve(f.from, f.z - 3, f.x, f.z + 3); else reserve(f.x - 3, f.from, f.x + 3, f.z);
  }
  const PRISON = { x: -600, z: 66 };
  reserve(PRISON.x - 52, PRISON.z - 46, PRISON.x + 52, 128 - HALF_ROAD);
  { const P = SITES.plant; reserve(P.x0, P.z0, P.x1, P.z1); reserve(P.road - 6, P.z1, P.road + 6, -128); reserve(P.x1, P.sub[1] - 14, P.sub[0] + 8, P.sub[1] + 14); }
  const stRect = (S) => { const o = S.side * HALF_ROAD, d = S.side * 30; return S.ax === 'x' ? [S.a - 22, S.c + o, S.a + 22, S.c + d] : [S.c + o, S.a - 22, S.c + d, S.a + 22]; };
  for (const S of SITES.stations) { const r = stRect(S); reserve(r[0], r[1], r[2], r[3]); }
  { const C = SITES.camp; reserve(C.x0 - 4, C.z0 - 4, C.x1 + 4, C.z1 + 4); }
  { const C = SITES.refuge; reserve(C.x0 - 10, C.z0 - 10, C.x1 + 10, C.z1 + 10); reserve(C.x1, C.gate - 8, C.road, C.gate + 8); }
  reserve(-1460, -800, SITES.dam.x + 14, -290); // reservoir, dam and embankments
  for (const c of [-128, 128]) for (const d of [-1, 1]) { const a = d * SITES.block; reserve(a - 22, c - 34, a + 22, c + 34); reserve(c - 34, a - 22, c + 34, a + 22); }
  const BH = { x: 612, z: 0 };
  { let z = 200; while (lakeD(BH.x + 7, z) > 0 && z < 520) z += 0.5; BH.z = z - 20; } // boathouse just above the shore, jetty out over the water
  reserve(BH.x - 12, BH.z - 10, BH.x + 12, BH.z + 10); reserve(BH.x - 3, 128, BH.x + 3, BH.z);

  // ---------------- ground
  gb.quad(-2500, -2500, 2500, 2500, GY, K.GRASS, 0x93ad68);
  rub.setBaseRect(-W, -W, W, W, GY);

  // ---------------- river and lake
  {
    const strip = (P, w, y, kind, col) => {
      for (let k = 1; k < P.length; k++) {
        const [ax, az] = P[k - 1], [bx, bz] = P[k], len = Math.hypot(bx - ax, bz - az);
        gb.rquad((ax + bx) / 2, (az + bz) / 2, w, len, Math.atan2(bx - ax, bz - az), y, kind, col);
        gb.disc(bx, bz, w / 2, y, kind, col, 16);
      }
    };
    strip(RIVER, RW + 12, -0.04, K.GRASS, 0x7e9c55);
    strip(OUTLET, RW + 12, -0.04, K.GRASS, 0x7e9c55);
    for (const l of LAKES) blob(l, 9, -0.04, K.SAND, 0xd6c79a);
    strip(RIVER, RW, -0.03, K.WATER, 0x4f86ad);
    strip(OUTLET, RW, -0.03, K.WATER, 0x4f86ad);
    for (const l of LAKES) blob(l, 0, -0.03, K.WATER, 0x4f86ad);
    // reeds and trees around the shore
    for (const l of LAKES) for (let k = 0; k < 46; k++) {
      const a = R() * Math.PI * 2, d = lakeR(l, a) + rnd(11, 24), x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d;
      if (lakeD(x, z) > 9 && !inRes(x, z, 3)) tree(x, z, GY, rnd(0.9, 1.6), R() < 0.3 ? 'pine' : 'tree');
    }
    // river bed / lake floor for the height field (bridges are put back below)
    for (const P of [RIVER, OUTLET]) for (let k = 1; k < P.length; k++) {
      const [ax, az] = P[k - 1], [bx, bz] = P[k], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 4);
      for (let t = 0; t <= n; t++) { const x = ax + (bx - ax) * t / n, z = az + (bz - az) * t / n; base(x - 5, z - 5, x + 5, z + 5, -0.6); }
    }
    for (const l of LAKES) base(l.x - l.r * 0.7, l.z - l.r * 0.7, l.x + l.r * 0.7, l.z + l.r * 0.7, -0.6);
    // reeds and willows along the banks
    for (const P of [RIVER, OUTLET]) for (let k = 1; k < P.length; k++) {
      const [ax, az] = P[k - 1], [bx, bz] = P[k], len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let t = 0; t < len; t += rnd(10, 26)) {
        const side = R() < 0.5 ? -1 : 1, o = RW / 2 + rnd(3, 9);
        const x = ax + (bx - ax) * t / len + nx * o * side, z = az + (bz - az) * t / len + nz * o * side;
        if (Math.abs(x) > W + 300 || Math.abs(z) > W + 300) continue;
        if (Math.abs(x - 128) < 14 || Math.abs(x + 128) < 14 || Math.abs(z - 128) < 14 || Math.abs(z + 128) < 14) continue;
        if (!inRes(x, z)) tree(x, z, GY, rnd(0.9, 1.5), 'tree');
      }
    }
  }

  // ---------------- the dam and its reservoir
  {
    const D = DAM, P = D.res;
    // the reservoir bed: silt, only seen if the water goes
    const mud = new THREE.Color(0x6f6450);
    gb._tri([P[0][0], -0.02, P[0][1]], [P[1][0], -0.02, P[1][1]], [P[2][0], -0.02, P[2][1]], [0, 1, 0], mud, K.SOIL);
    gb._tri([P[0][0], -0.02, P[0][1]], [P[2][0], -0.02, P[2][1]], [P[3][0], -0.02, P[3][1]], [0, 1, 0], mud, K.SOIL);
    // earth embankments run from the dam's ends round the reservoir
    for (const [a, b] of [[P[0], P[1]], [P[3], P[2]]]) {
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), rot = Math.atan2(dx, dz);
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      let nx = dz / len, nz = -dx / len;
      if (nx * (mx + 1125) + nz * (mz + 545) < 0) { nx = -nx; nz = -nz; } // outwards, away from the water
      for (const [w, h, y, c] of [[26, 3, 1.5, 0x86a35a], [18, 3, 4.5, 0x8aa65e], [10, 3.5, 7.75, 0x8faa62], [4, 0.1, 9.55, 0xa39d8c]]) box(mx + nx * 3, GY + y, mz + nz * 3, w, h, len + 30, c, rot);
    }
    // the dam wall (destructible), a gatehouse on the crest and the outlet works at its foot
    game.structs.dam('dam', D.x, D.z0, D.z1, D.H);
    box(D.x + 4, GY + D.H + 1.6, D.z0 - 7, 7, 3.2, 6, 0xc9c2b3); box(D.x + 4, GY + D.H + 3.35, D.z0 - 7, 7.6, 0.3, 6.6, 0x6b5b4b);
    box(D.x + 16, GY + 2, (D.z0 + D.z1) / 2 + 30, 10, 4, 14, 0xbab3a4); box(D.x + 16, GY + 4.1, (D.z0 + D.z1) / 2 + 30, 10.6, 0.3, 14.6, 0x5d6168);
  }

  // ---------------- street network: suburbs continue the city grid; four roads run on into the country
  const streets = [];
  for (const l of LINES) {
    const hw = HWL(l), arm = Math.abs(l) === 128;
    if (!arm && !RINGS.includes(Math.abs(l)) && OUT - E0 < 30) continue; // no suburbs left to run into
    const spans = RINGS.includes(Math.abs(l)) ? [[-OUT, OUT]] : [[arm ? -FAR : -OUT, -E0], [E0, arm ? FAR : OUT]];
    for (const [a0, a1] of spans) { streets.push({ ax: 'x', c: l, a0, a1, hw, arm }); streets.push({ ax: 'z', c: l, a0, a1, hw, arm }); }
  }
  const xs = streets.filter((s) => s.ax === 'x');
  // where a country road crosses the river the road is a bridge deck (built below), not asphalt on the ground
  const BR = [];
  const onBridge = (x, z, pad = 0) => BR.some((b) => (b.ax === 'z' ? Math.abs(x - b.c) < 8 && z > b.a0 - pad && z < b.a1 + pad : Math.abs(z - b.c) < 8 && x > b.a0 - pad && x < b.a1 + pad));
  for (const s of streets) {
    s.br = [];
    if (!s.arm) continue;
    let run = null;
    for (let a = Math.max(s.a0, -W); a <= Math.min(s.a1, W); a += 1) {
      const w = s.ax === 'x' ? wet(a, s.c, 6) : wet(s.c, a, 6);
      if (w && run === null) run = a;
      if (!w && run !== null) { s.br.push([run - 2, a + 2]); BR.push({ ax: s.ax, c: s.c, a0: run - 2, a1: a + 2 }); run = null; }
    }
  }
  const roadQ = (s, p0, p1, col) => {
    const put = (u, v) => (s.ax === 'x' ? Q(u, s.c - s.hw, v, s.c + s.hw, 0, K.ASPHALT, col) : Q(s.c - s.hw, u, s.c + s.hw, v, 0, K.ASPHALT, col));
    let p = p0;
    for (const [b0, b1] of s.br) { if (b1 <= p || b0 >= p1) continue; if (b0 > p) put(p, b0); p = Math.max(p, b1); }
    if (p < p1) put(p, p1);
  };
  for (const s of streets) {
    const col = s.arm ? ROAD : LANE;
    if (s.ax === 'x') { roadQ(s, s.a0, s.a1, col); continue; }
    const cuts = xs.filter((q) => q.c + q.hw > s.a0 && q.c - q.hw < s.a1 && s.c > q.a0 && s.c < q.a1).map((q) => [q.c - q.hw, q.c + q.hw]).sort((a, b) => a[0] - b[0]);
    let p = s.a0;
    for (const [c0, c1] of cuts) { if (c0 > p) roadQ(s, p, c0, col); p = Math.max(p, c1); }
    if (p < s.a1) roadQ(s, p, s.a1, col);
  }
  const roadBase = () => {
    for (const s of streets) {
      const a0 = Math.max(-W, s.a0), a1 = Math.min(W, s.a1);
      if (s.ax === 'x') base(a0, s.c - s.hw, a1, s.c + s.hw, 0); else base(s.c - s.hw, a0, s.c + s.hw, a1, 0);
    }
  };

  // ---------------- house helpers
  // a row of plots facing a street: F = { ax: axis the row runs along, front: across-coordinate of the plot fronts, sgn: into the plots }
  const P2 = (F, a, d) => (F.ax === 'x' ? { x: a, z: F.front + F.sgn * d } : { x: F.front + F.sgn * d, z: a });
  const QL = (F, a0, d0, a1, d1, y, kind, col) => { const p = P2(F, a0, d0), q = P2(F, a1, d1); Q(p.x, p.z, q.x, q.z, y, kind, col); };
  const facing = (F) => (F.ax === 'x' ? (F.sgn > 0 ? Math.PI : 0) : (F.sgn > 0 ? -Math.PI / 2 : Math.PI / 2));
  const build = (F, a0, nA, d0, nC, floors, style, kind, name, noProps = false) => {
    const p = P2(F, a0, d0), q = P2(F, a0 + nA * CELL, d0 + nC * CELL);
    const nx = F.ax === 'x' ? nA : nC, nz = F.ax === 'x' ? nC : nA;
    const b = addB({ x0: Math.min(p.x, q.x), z0: Math.min(p.z, q.z) }, 0, 0, nx, nz, floors, style, { kind, name, noProps });
    b.doorHint = P2(F, a0 + nA * CELL / 2, d0 - 0.6); b.rural = true;
    return b;
  };
  const SUB_FAC = [FAC.cream, FAC.white, FAC.pink, FAC.yellow, FAC.blue, FAC.sand, FAC.mint, FAC.salmon, FAC.lav, FAC.gray, FAC.brick];
  const VIL_FAC = [FAC.white, FAC.cream, FAC.brick, FAC.dbrick, FAC.sand, FAC.gray, FAC.ochre, FAC.white];
  const ROOF_C = [ROOFS.slate, ROOFS.red, ROOFS.terra, ROOFS.brown, ROOFS.blue, ROOFS.dark];
  const houseStyle = (F, village) => S(pick(village ? VIL_FAC : SUB_FAC), pick([TRIM.white, TRIM.green, TRIM.blue, TRIM.dgray, TRIM.cream]), 5, 'gable', { roofColor: pick(village ? [ROOFS.slate, ROOFS.red, ROOFS.dark, ROOFS.terra, ROOFS.brown] : ROOF_C), roofAxis: F.ax });
  const fenceL = (x0, z0, x1, z1, y = Y, col = 0xf4f2ec, h = 0.9) => {
    const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
    box((x0 + x1) / 2, y + h * 0.8, (z0 + z1) / 2, 0.07, 0.1, len, col, ang);
    box((x0 + x1) / 2, y + h * 0.4, (z0 + z1) / 2, 0.07, 0.1, len, col, ang);
    const n = Math.max(1, Math.round(len / 2.5));
    for (let k = 0; k <= n; k++) { const t = k / n; box(x0 + (x1 - x0) * t, y + h / 2, z0 + (z1 - z0) * t, 0.12, h, 0.12, col); }
  };
  const hedgeL = (x0, z0, x1, z1, y = Y, h = 1.1, col = 0x4f7f3c) => box((x0 + x1) / 2, y + h / 2, (z0 + z1) / 2, Math.max(0.8, Math.abs(x1 - x0)), h, Math.max(0.8, Math.abs(z1 - z0)), col);
  const boundary = (F, a, d0, d1, village) => {
    const p = P2(F, a, d0), q = P2(F, a, d1);
    if (R() < (village ? 0.5 : 0.3)) hedgeL(p.x, p.z, q.x, q.z, Y, 1.2); else fenceL(p.x, p.z, q.x, q.z, Y, village ? 0x9a8468 : pick([0xf4f2ec, 0xb08a62, 0x8d7a66]), village ? 1.0 : 1.6);
  };
  const garden = (F, p0, p1, d0, d1, village) => {
    if (d1 - d0 < 4) return;
    const nT = village ? 2 + ((R() * 2) | 0) : 1 + ((R() * 2) | 0);
    for (let k = 0; k < nT; k++) { const t = P2(F, rnd(p0 + 2, p1 - 2), rnd(d0 + 2, d1 - 1.5)); tree(t.x, t.z, BLOCK_Y, village ? 0.75 : 0.85, R() < 0.2 ? 'pine' : 'tree'); }
    if (R() < (village ? 0.6 : 0.25)) { const a = rnd(p0 + 1, Math.max(p0 + 1, p1 - 8)); QL(F, a, d1 - 6, Math.min(p1 - 1, a + 7), d1 - 1.5, Y + 0.04, K.SOIL, 0x7a5a3c); }
    if (R() < 0.4) { const s = P2(F, R() < 0.5 ? p0 + 2 : p1 - 2, d1 - 2); box(s.x, Y + 1.0, s.z, 2.2, 2.0, 2.4, pick([0x8a6a4a, 0x9aa0a6, 0x6f8a6a, 0xb7a68a])); }
    if (!village && R() < 0.1 && p1 - p0 > 14) { const a = (p0 + p1) / 2; QL(F, a - 2.2, d0 + 1.5, a + 2.2, d0 + 8, Y + 0.04, K.WATER, 0x5fb4d8); }
    for (let k = 0; k < 2; k++) { const b = P2(F, rnd(p0 + 1, p1 - 1), rnd(d0 + 1, d1 - 1)); props.add('bush', b.x, BLOCK_Y, b.z, R() * 6, 0.8 + R() * 0.4); }
  };
  // one family house on its plot
  const housePlot = (F, p0, p1, depth, o) => {
    const w = p1 - p0, nA = w >= 18.5 ? 4 : 3, nC = R() < 0.3 ? 4 : 3;
    const set = o.village ? rnd(2.5, 4) : rnd(5, 7);
    const drive = !o.village && w - nA * CELL >= 4.4;
    const left = R() < 0.5;
    const ha0 = drive ? (left ? p1 - 1.3 - nA * CELL : p0 + 1.3) : p0 + (w - nA * CELL) / 2;
    const floors = o.floors ?? (R() < (o.village ? 0.65 : 0.55) ? 2 : 1);
    const b = build(F, ha0, nA, set, nC, floors, houseStyle(F, o.village), 'House', o.village ? `${pick(FIRST)} Cottage` : `${pick(FIRST)} House`);
    const mid = ha0 + nA * CELL / 2;
    QL(F, mid - 0.6, 0, mid + 0.6, set, Y + 0.04, K.PLAZA, 0xd9d3c6);
    if (drive) {
      const da0 = left ? p0 + 0.7 : p1 - 3.7, da1 = da0 + 3;
      QL(F, da0, 0, da1, set + nC * CELL * 0.7, Y + 0.04, K.PARKING, 0x8e8c88);
      if (R() < 0.6) { const c = P2(F, (da0 + da1) / 2, set * 0.5 + 1.8); parked.push({ x: c.x, z: c.z, rot: facing(F) + (R() - 0.5) * 0.1 }); }
    } else if (o.village && R() < 0.4) {
      // low front hedge or stone wall with a gap for the path
      const wall = R() < 0.5, h = wall ? 0.8 : 0.9, col = wall ? 0xa9a399 : 0x4f7f3c;
      const a = P2(F, p0 + 0.4, 0.5), b1 = P2(F, mid - 1, 0.5), c = P2(F, mid + 1, 0.5), d = P2(F, p1 - 0.4, 0.5);
      box((a.x + b1.x) / 2, Y + h / 2, (a.z + b1.z) / 2, Math.max(0.5, Math.abs(b1.x - a.x)), h, Math.max(0.5, Math.abs(b1.z - a.z)), col);
      box((c.x + d.x) / 2, Y + h / 2, (c.z + d.z) / 2, Math.max(0.5, Math.abs(d.x - c.x)), h, Math.max(0.5, Math.abs(d.z - c.z)), col);
    }
    garden(F, p0, p1, set + nC * CELL + 1, depth, o.village);
    return b;
  };
  // fill a row with plots of 14-19 m
  const fillRow = (F, a0, a1, depth, o) => {
    let a = a0;
    while (a1 - a >= 13) {
      let w = rnd(14, 19.5);
      if (a1 - (a + w) < 13) w = a1 - a > 26 ? (a1 - a) / 2 : a1 - a;
      if (a > a0 + 0.1) boundary(F, a, (o.village ? 4 : 7), depth, o.village);
      housePlot(F, a, a + w, depth, o);
      a += w;
    }
  };

  // ---------------- suburban blocks
  const SW = 2.5;
  const cellsS = [];
  for (let i = 0; i < LINES.length - 1; i++) for (let j = 0; j < LINES.length - 1; j++) {
    const cx = (LINES[i] + LINES[i + 1]) / 2, cz = (LINES[j] + LINES[j + 1]) / 2;
    if (Math.abs(cx) < CITY_HALF && Math.abs(cz) < CITY_HALF) continue;
    cellsS.push({ i, j, x0: LINES[i] + HWL(LINES[i]), x1: LINES[i + 1] - HWL(LINES[i + 1]), z0: LINES[j] + HWL(LINES[j]), z1: LINES[j + 1] - HWL(LINES[j + 1]), inner: Math.max(Math.abs(cx), Math.abs(cz)) < CITY_HALF + 44, kind: 'houses' });
  }
  {
    const inner = cellsS.filter((c) => c.inner && (c.x1 - c.x0 > 100 || c.z1 - c.z0 > 100));
    const outer = cellsS.filter((c) => !c.inner && (c.x1 - c.x0 > 100 || c.z1 - c.z0 > 100));
    const take = (list) => list.splice((R() * list.length) | 0, 1)[0] || {};
    for (const k of ['shops', 'school', 'church', 'flats', 'flats', 'park']) take(inner.length ? inner : outer).kind = k;
    for (const k of ['park', 'shops', 'school']) take(outer).kind = k;
  }
  const sideLamps = (x0, z0, x1, z1) => {
    const sides = [
      { ax: 'x', f: z0 + 0.7, rot: Math.PI, a0: x0, a1: x1, t: z0 + 1.6 }, { ax: 'x', f: z1 - 0.7, rot: 0, a0: x0, a1: x1, t: z1 - 1.6 },
      { ax: 'z', f: x0 + 0.7, rot: -Math.PI / 2, a0: z0, a1: z1, t: x0 + 1.6 }, { ax: 'z', f: x1 - 0.7, rot: Math.PI / 2, a0: z0, a1: z1, t: x1 - 1.6 },
    ];
    for (const sd of sides) {
      for (let a = sd.a0 + 12; a < sd.a1 - 10; a += 26) {
        if (sd.ax === 'x') props.add('lamp', a, BLOCK_Y, sd.f, sd.rot, 1); else props.add('lamp', sd.f, BLOCK_Y, a, sd.rot, 1);
      }
      if (R() < 0.5) for (let a = sd.a0 + 25; a < sd.a1 - 12; a += 26) { if (sd.ax === 'x') tree(a, sd.t, BLOCK_Y, 0.65, 'tree'); else tree(sd.t, a, BLOCK_Y, 0.65, 'tree'); }
    }
  };
  const blockNodes = new Map();
  for (const c of cellsS) {
    const { x0, z0, x1, z1 } = c;
    gb.box(x0, z0, x1, z1, GY, BLOCK_Y, K.SIDEWALK, SIDE);
    base(x0, z0, x1, z1, BLOCK_Y);
    gb.quad(x0 + SW, z0 + SW, x1 - SW, z1 - SW, Y, K.GRASS, LAWN);
    sideLamps(x0, z0, x1, z1);
    const longX = x1 - x0 >= z1 - z0;
    const F1 = longX ? { ax: 'x', front: z0 + SW, sgn: 1 } : { ax: 'z', front: x0 + SW, sgn: 1 };
    const F2 = longX ? { ax: 'x', front: z1 - SW, sgn: -1 } : { ax: 'z', front: x1 - SW, sgn: -1 };
    const a0 = (longX ? x0 : z0) + SW, a1 = (longX ? x1 : z1) - SW;
    const depth = ((longX ? z1 - z0 : x1 - x0) - 2 * SW) / 2;
    const ab = (a, d) => P2(F1, a, d);
    if (c.kind === 'houses') {
      fillRow(F1, a0, a1, depth, { floors: c.inner && R() < 0.4 ? 2 : undefined });
      fillRow(F2, a0, a1, depth, {});
      // shared back fence / hedge between the gardens
      const p = ab(a0, depth), q = ab(a1, depth);
      if (R() < 0.5) fenceL(p.x, p.z, q.x, q.z, Y, 0xb08a62, 1.7); else hedgeL(p.x - (longX ? 0 : 0.4), p.z - (longX ? 0.4 : 0), q.x + (longX ? 0 : 0.4), q.z + (longX ? 0.4 : 0), Y, 1.6);
    } else if (c.kind === 'shops') {
      // a shopping parade: car park in front, supermarket, chemist, café
      QL(F1, a0, 0, a1, 22, Y + 0.04, K.PARKING, 0x6a6c70);
      for (let a = a0 + 1; a + 2.7 < a1 - 1; a += 2.7) {
        for (const r of [0.5, 16.5]) { QL(F1, a, r, a + 0.12, r + 5, Y + 0.1, K.MARK, MK); if (R() < 0.45) { const p = P2(F1, a + 1.35, r + 2.5); parked.push({ x: p.x, z: p.z, rot: facing(F1) + (r > 8 ? Math.PI : 0) + (R() - 0.5) * 0.06 }); } }
      }
      const fr = S(FAC.white, TRIM.red, 0, 'flat', { shop: true });
      build(F1, a0 + 4, 12, 23, 8, 1, fr, 'Supermarket', `${pick(FIRST)} Superstore`);
      build(F1, a0 + 44, 4, 23, 4, 1, S(FAC.mint, TRIM.green, 0, 'flat', { shop: true }), 'Pharmacy', `${pick(FIRST)} Pharmacy`);
      build(F1, a0 + 58, 4, 23, 4, 2, S(FAC.salmon, TRIM.white, 0, 'flat', { shop: true }), 'Café', `${pick(FIRST)} Café`);
      if (a1 - a0 > 90) build(F1, a0 + 72, 6, 23, 4, 1, S(FAC.yellow, TRIM.orange, 0, 'flat', { shop: true }), 'Grocery', `${pick(FIRST)} Market`);
      for (let a = a0 + 3; a < a1; a += 9) { const t = ab(a, depth * 2 - 3); tree(t.x, t.z, BLOCK_Y, 0.8, 'tree'); }
    } else if (c.kind === 'school') {
      QL(F1, a0 + 2, 6, a0 + 46, 18, Y + 0.04, K.PLAZA, 0xd8d0c0);
      build(F1, a0 + 2, 14, 18, 5, 2, S(FAC.brick, TRIM.white, 2, 'flat'), 'School', `${pick(FIRST)} School`);
      // sports field with a running track
      const f0 = a0 + 50, f1 = Math.min(a1 - 3, f0 + 60);
      QL(F1, f0, 6, f1, depth * 2 - 6, Y + 0.04, K.COURT, 0xb5674a);
      QL(F1, f0 + 4, 10, f1 - 4, depth * 2 - 10, Y + 0.08, K.GRASS, 0x76ad4e);
      QL(F1, (f0 + f1) / 2 - 0.1, 10, (f0 + f1) / 2 + 0.1, depth * 2 - 10, Y + 0.12, K.MARK, MK);
      for (let a = a0 + 3; a < f0 - 3; a += 8) { const t = ab(a, depth * 2 - 3); tree(t.x, t.z, BLOCK_Y, 0.8, 'tree'); }
    } else if (c.kind === 'church') {
      const mid = (a0 + a1) / 2;
      const fc = pick([FAC.gray, FAC.sand, FAC.brick]);
      build(F1, mid - 6, 4, 14, 8, 3, S(fc, TRIM.white, 1, 'gable', { roofColor: ROOFS.slate, roofAxis: F1.ax === 'x' ? 'z' : 'x' }), 'Church', `St. ${pick(FIRST)}'s Church`);
      build(F1, mid - 3, 2, 8, 2, 7, S(fc, TRIM.white, 1, 'flat'), 'Church', 'Bell tower', true);
      QL(F1, mid - 1.2, 0, mid + 1.2, 8, Y + 0.04, K.PLAZA, 0xd9d3c6);
      for (let k = 0; k < 40; k++) { const g = ab(rnd(a0 + 4, mid - 10), rnd(6, depth * 2 - 6)); box(g.x, Y + 0.4, g.z, 0.6, 0.8, 0.18, 0x9c9a95); }
      for (let k = 0; k < 8; k++) { const t = ab(rnd(mid + 12, a1 - 3), rnd(4, depth * 2 - 4)); tree(t.x, t.z, BLOCK_Y, 1, R() < 0.5 ? 'pine' : 'tree'); }
    } else if (c.kind === 'flats') {
      const fl = S(pick([FAC.cream, FAC.sand, FAC.gray, FAC.white]), TRIM.dgray, 2, 'flat');
      build(F1, a0 + 6, 11, 7, 4, 4, fl, 'Apartments', `${pick(FIRST)} Court`);
      build(F2, a1 - 6 - 33, 11, 7, 4, 4, fl, 'Apartments', `${pick(FIRST)} Gardens`);
      const pa = a0 + 45, pb = a1 - 45;
      if (pb - pa > 10) { QL(F1, pa, 4, pb, depth * 2 - 4, Y + 0.04, K.PARKING, 0x6a6c70); for (let a = pa + 1; a < pb - 2; a += 2.7) if (R() < 0.5) { const p = P2(F1, a + 1.3, depth); parked.push({ x: p.x, z: p.z, rot: facing(F1) + (R() < 0.5 ? Math.PI : 0) }); } }
      for (let k = 0; k < 10; k++) { const t = ab(rnd(a0 + 2, a1 - 2), R() < 0.5 ? rnd(2, 6) : rnd(depth * 2 - 6, depth * 2 - 2)); tree(t.x, t.z, BLOCK_Y, 0.8, 'tree'); }
    } else if (c.kind === 'park') {
      const m = ab((a0 + a1) / 2, depth);
      QL(F1, a0, depth - 1.2, a1, depth + 1.2, Y + 0.04, K.PATH, 0xd2c4a2);
      QL(F1, (a0 + a1) / 2 - 1.2, 0, (a0 + a1) / 2 + 1.2, depth * 2, Y + 0.04, K.PATH, 0xd2c4a2);
      gb.disc(m.x + (longX ? 25 : 0), m.z + (longX ? 0 : 25), 9, Y + 0.06, K.WATER, 0x4f86ad, 24);
      for (let k = 0; k < 5; k++) { const p = ab(a0 + 8 + k * 2.5, 8); box(p.x, Y + 0.6, p.z, 1.2, 1.2, 1.2, pick([0xd9773a, 0x4b6c8d, 0xead08e, 0xc2463b])); }
      for (let k = 0; k < 28; k++) { const t = ab(rnd(a0 + 2, a1 - 2), rnd(2, depth * 2 - 2)); if (Math.abs(t.x - m.x) > 3 && Math.abs(t.z - m.z) > 3) tree(t.x, t.z, BLOCK_Y, rnd(0.8, 1.3), R() < 0.25 ? 'pine' : 'tree'); }
    }
    // pedestrian corners
    const ids = [node(x0 + 1.6, z0 + 1.6), node(x1 - 1.6, z0 + 1.6), node(x1 - 1.6, z1 - 1.6), node(x0 + 1.6, z1 - 1.6)];
    for (let k = 0; k < 4; k++) link(ids[k], ids[(k + 1) % 4]);
    blockNodes.set(c.i + ',' + c.j, ids);
    for (const id of ids) if (Math.max(Math.abs(nodes[id].x), Math.abs(nodes[id].z)) < E0 + 3) attach.push(id);
  }
  for (const c of cellsS) {
    const me = blockNodes.get(c.i + ',' + c.j), ex = blockNodes.get(c.i + 1 + ',' + c.j), ez = blockNodes.get(c.i + ',' + (c.j + 1));
    if (ex) { link(me[1], ex[0]); link(me[2], ex[3]); }
    if (ez) { link(me[3], ez[0]); link(me[2], ez[1]); }
  }
  const suburbNodes = nodes.length;

  // ---------------- country-road footpaths (both shoulders), joined to the suburb corners
  const ARMS = [];
  for (const c of [-128, 128]) for (const dir of [-1, 1]) { ARMS.push({ ax: 'z', c, dir }); ARMS.push({ ax: 'x', c, dir }); }
  const armPt = (a, s, o) => (a.ax === 'z' ? { x: a.c + o, z: a.dir * s } : { x: a.dir * s, z: a.c + o });
  const STEP = 28;
  for (const a of ARMS) {
    const ch = { [-1]: [], [1]: [] };
    a.s0 = OUT + 6;
    for (let s = a.s0; s < W - 10; s += STEP) for (const side of [-1, 1]) { const p = armPt(a, s, side * (HALF_ROAD - 1.2)); ch[side].push(node(p.x, p.z)); }
    for (const side of [-1, 1]) {
      for (let k = 1; k < ch[side].length; k++) link(ch[side][k - 1], ch[side][k]);
      const p = nodes[ch[side][0]];
      let best = -1, bd = 1e9;
      for (let k = 0; k < suburbNodes; k++) { const d = Math.hypot(nodes[k].x - p.x, nodes[k].z - p.z); if (d < bd) { bd = d; best = k; } }
      if (bd < 60) link(ch[side][0], best); else attach.push(ch[side][0]); // no suburbs in between: straight onto the city's pavements
    }
    for (let k = 0; k < ch[-1].length; k += 3) link(ch[-1][k], ch[1][k]);
    a.chain = (s, side) => ch[side][Math.max(0, Math.min(ch[side].length - 1, Math.round((s - a.s0) / STEP)))];
  }
  const armOf = (ax, c, dir) => ARMS.find((a) => a.ax === ax && a.c === c && a.dir === dir);

  // ---------------- farmsteads
  const farmstead = (fx, fz, chainNode) => {
    gb.box(fx - 23, fz - 23, fx + 23, fz + 23, GY, BLOCK_Y, K.PATH, 0xb8ab88, K.GRASS, 0x7d8f58);
    base(fx - 23, fz - 23, fx + 23, fz + 23, BLOCK_Y);
    const FA = { ax: 'x', front: fz - 23, sgn: 1 };
    build(FA, fx - 21, 4, 3, 3, 2, houseStyle(FA, true), 'Farmhouse', `${pick(FIRST)} Farm`);
    build({ ax: 'x', front: fz + 23, sgn: -1 }, fx - 2, 7, 3, 5, 2, S(pick([0xa8362a, 0x8a3a2c, 0x7d6a55]), TRIM.white, 4, 'gable', { roofColor: pick([ROOFS.dark, ROOFS.slate]), roofAxis: 'x' }), 'Barn', `${pick(FIRST)} Barn`);
    build({ ax: 'z', front: fx - 23, sgn: 1 }, fz + 2, 4, 3, 3, 1, S(0x9aa0a6, TRIM.dgray, 4, 'flat'), 'Barn', 'Machine shed');
    // silos
    for (const k of [0, 1]) {
      st.add(new THREE.CylinderGeometry(2.2, 2.2, 13, 14), { color: 0xc9ccc9, pos: [fx + 16 - k * 5.5, BLOCK_Y + 6.5, fz - 17] });
      st.add(new THREE.ConeGeometry(2.4, 1.6, 14), { color: 0x8a8f94, pos: [fx + 16 - k * 5.5, BLOCK_Y + 13.8, fz - 17] });
    }
    // hay bales and a windbreak of trees
    for (let k = 0; k < 6; k++) st.add(new THREE.CylinderGeometry(0.75, 0.75, 1.2, 10), { color: 0xd9c27a, pos: [fx + 4 + (k % 3) * 1.7, BLOCK_Y + 0.75, fz - 9 + ((k / 3) | 0) * 1.6], rot: [Math.PI / 2, 0, 0] });
    for (let k = 0; k < 9; k++) tree(fx - 25 + k * 6, fz + 27, GY, 1.2, 'pine');
    const y0 = node(fx, fz - 10), hn = node(fx - 15, fz - 20.6), bn = node(fx + 8.5, fz + 1.6);
    link(y0, hn); link(y0, bn); link(y0, chainNode);
    return y0;
  };
  for (const f of FARMS) {
    if (f.ax === 'x') Q(f.from, f.z - 2, f.x - Math.sign(f.x - f.from) * 23, f.z + 2, -0.025, K.PATH, 0xc9b48a);
    else Q(f.x - 2, f.from, f.x + 2, f.z - Math.sign(f.z - f.from) * 23, -0.025, K.PATH, 0xc9b48a);
    const arm = f.ax === 'x' ? armOf('z', Math.sign(f.from) * 128, Math.sign(f.z)) : armOf('x', Math.sign(f.from) * 128, Math.sign(f.x));
    const s = f.ax === 'x' ? Math.abs(f.z) : Math.abs(f.x);
    const side = f.ax === 'x' ? Math.sign(f.x - arm.c) : Math.sign(f.z - arm.c);
    const tn = node(f.ax === 'x' ? f.from + Math.sign(f.x - f.from) * 2 : f.x, f.ax === 'x' ? f.z : f.from + Math.sign(f.z - f.from) * 2);
    link(tn, arm.chain(s, side));
    farmstead(f.x, f.z, tn);
  }

  // ---------------- villages
  VILL.forEach((V, vi) => {
    const arm = V.m === 'z' ? armOf('z', V.x, Math.sign(V.z)) : armOf('x', V.z, Math.sign(V.x));
    const along = V.m === 'z' ? V.z : V.x, across = V.m === 'z' ? V.x : V.z, cross = V.m === 'z' ? 'x' : 'z';
    const s0 = Math.abs(along);
    // the lane crossing the main road, with a farm at each end
    for (const sv of [-1, 1]) {
      const a = vw(V, -3.5, sv * HALF_ROAD), b = vw(V, 3.5, sv * 156);
      Q(a.x, a.z, b.x, b.z, 0, K.ASPHALT, LANE); base(a.x, a.z, b.x, b.z, 0);
    }
    // plots along the main road
    const mainRow = (side, u0, u1) => fillRow({ ax: V.m, front: across + side * 7.5, sgn: side }, along + u0, along + u1, 26, { village: true });
    const crossRow = (side, v0, v1) => fillRow({ ax: cross, front: along + side * 5, sgn: side }, across + v0, across + v1, 24, { village: true });
    const padRow = (F, a0, a1, depth) => { const p = P2(F, a0, 0), q = P2(F, a1, depth); gb.box(Math.min(p.x, q.x), Math.min(p.z, q.z), Math.max(p.x, q.x), Math.max(p.z, q.z), GY, BLOCK_Y, K.GRASS, LAWN, K.GRASS, 0x7d9a58); base(p.x, p.z, q.x, q.z, BLOCK_Y); };
    for (const [side, u0, u1] of [[-1, -125, -74], [-1, 56, 125], [1, -125, -54], [1, 32, 125]]) {
      padRow({ ax: V.m, front: across + side * 7.5, sgn: side }, along + u0, along + u1, 26); mainRow(side, u0, u1);
    }
    for (const [side, v0, v1] of [[-1, -128, -37], [-1, 37, 128], [1, -128, -37], [1, 37, 128]]) {
      padRow({ ax: cross, front: along + side * 5, sgn: side }, across + v0, across + v1, 24); crossRow(side, v0, v1);
    }
    // shop and inn by the crossroads, a chemist in one village
    const FS = { ax: V.m, front: across + 7.5, sgn: 1 };
    padRow(FS, along - 52, along - 5, 26); padRow(FS, along + 5, along + 30, 26);
    build(FS, along - 28, 6, 3, 4, 1, S(FAC.cream, TRIM.green, 0, 'flat', { shop: true }), 'Grocery', `${pick(FIRST)} Village Store`);
    build(FS, along + 9, 6, 3, 4, 2, S(pick([FAC.white, FAC.terra, FAC.cream]), TRIM.dgray, 3, 'gable', { roofColor: ROOFS.slate, roofAxis: V.m }), 'Pub', `The ${pick(FIRST)} Inn`);
    if (vi === 1) build(FS, along - 49, 5, 3, 4, 1, S(FAC.mint, TRIM.white, 0, 'flat', { shop: true }), 'Pharmacy', `${pick(FIRST)} Chemist`);
    else housePlot(FS, along - 52, along - 32, 26, { village: true });
    for (const [u, v] of [[-25, 12], [12, 12], [20, 18]]) { const p = vw(V, u, v + 2); tree(p.x, p.z, BLOCK_Y, 0.9, 'tree'); }
    // churchyard: wall, church with its tower, graves, yews
    {
      const F = { ax: V.m, front: across - 7.5, sgn: -1 };
      padRow(F, along - 72, along - 8, 27);
      const p0 = vw(V, -72, -7.5), p1 = vw(V, -8, -34.5);
      const wx0 = Math.min(p0.x, p1.x), wx1 = Math.max(p0.x, p1.x), wz0 = Math.min(p0.z, p1.z), wz1 = Math.max(p0.z, p1.z);
      for (const [x0, z0, x1, z1] of [[wx0, wz0, wx1, wz0 + 0.5], [wx0, wz1 - 0.5, wx1, wz1], [wx0, wz0, wx0 + 0.5, wz1], [wx1 - 0.5, wz0, wx1, wz1]]) box((x0 + x1) / 2, Y + 0.5, (z0 + z1) / 2, x1 - x0, 1.0, z1 - z0, 0xa9a399);
      const fc = pick([FAC.gray, FAC.sand]);
      build(F, along - 54, 7, 5, 4, 3, S(fc, TRIM.white, 1, 'gable', { roofColor: ROOFS.slate, roofAxis: V.m }), 'Church', `St. ${pick(FIRST)}'s Church`);
      build(F, along - 60, 2, 6, 2, 8, S(fc, TRIM.white, 1, 'flat'), 'Church', 'Church tower', true);
      for (let k = 0; k < 50; k++) { const g = vw(V, k < 18 ? rnd(-71, -62) : rnd(-31, -11), -rnd(9, 33)); box(g.x, Y + 0.4, g.z, 0.55, 0.8, 0.18, 0x9c9a95, V.m === 'z' ? Math.PI / 2 : 0); }
      for (const [u, v] of [[-68, -30], [-12, -30], [-68, -11], [-20, -18]]) { const p = vw(V, u, v); tree(p.x, p.z, BLOCK_Y, 1.1, 'pine'); }
    }
    // the village green with a pond and a big old tree
    {
      const a = vw(V, 9, -7.5), b = vw(V, 54, -36);
      Q(a.x, a.z, b.x, b.z, -0.04, K.GRASS, 0x8fbb62);
      const pc = vw(V, 38, -24);
      gb.disc(pc.x, pc.z, 8.5, -0.035, K.SAND, 0xc9b98a, 24); gb.disc(pc.x, pc.z, 7, -0.028, K.WATER, 0x4f86ad, 24);
      const t = vw(V, 18, -20); tree(t.x, t.z, GY, 2.0, 'tree');
      for (const [u, v] of [[48, -12], [12, -32], [28, -10]]) { const p = vw(V, u, v); tree(p.x, p.z, GY, 1.2, 'tree'); }
      const m = vw(V, 24, -14); box(m.x, GY + 1.2, m.z, 1.2, 2.4, 1.2, 0xbdb8ad);
    }
    // farms at the ends of the lane
    const fA = [];
    for (const sv of [-1, 1]) {
      const c = vw(V, 0, sv * 179);
      const ln = node(vw(V, 0, sv * 150).x, vw(V, 0, sv * 150).z);
      fA.push(ln);
      farmstead(c.x, c.z, ln);
    }
    // footpaths along the lane, joined to the road paths at the crossroads
    for (const sv of [-1, 1]) {
      let prev = -1;
      for (let v = 10; v <= 150; v += 25) { const p = vw(V, 2.5, sv * v); const n = node(p.x, p.z); link(prev, n); prev = n; if (v === 10) link(n, arm.chain(s0, sv)); }
      link(prev, fA[sv < 0 ? 0 : 1]);
    }
  });

  // ---------------- prison: walled compound with an armoury, by the west road
  {
    const c = PRISON, x0 = c.x - 48, x1 = c.x + 48, z0 = c.z - 42, z1 = c.z + 42;
    gb.box(x0, z0, x1, z1, GY, BLOCK_Y, K.PLAZA, 0xb4b0a6, K.CURB, 0x8f8c84);
    base(x0, z0, x1, z1, BLOCK_Y);
    const wall = (ax0, az0, ax1, az1) => box((ax0 + ax1) / 2, BLOCK_Y + 2.5, (az0 + az1) / 2, Math.max(0.6, ax1 - ax0), 5, Math.max(0.6, az1 - az0), 0x9c9a94);
    wall(x0, z0, x1, z0 + 0.6); wall(x0, z0, x0 + 0.6, z1); wall(x1 - 0.6, z0, x1, z1);
    wall(x0, z1 - 0.6, c.x - 6, z1); wall(c.x + 6, z1 - 0.6, x1, z1);
    for (const [tx, tz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) box(tx, BLOCK_Y + 4.5, tz, 3, 9, 3, 0x85837e);
    const grey = S(FAC.gray, TRIM.dgray, 2, 'flat');
    build({ ax: 'x', front: c.z - 24, sgn: -1 }, c.x - 40, 12, 0, 4, 3, grey, 'Prison Block', 'Cell Block A');
    build({ ax: 'x', front: c.z - 24, sgn: -1 }, c.x + 4, 12, 0, 4, 3, grey, 'Prison Block', 'Cell Block B');
    build({ ax: 'x', front: c.z + 25, sgn: -1 }, c.x - 9, 6, 0, 5, 2, S(FAC.sand, TRIM.navy, 2, 'flat'), 'Prison', `${pick(FIRST)} State Prison`);
    Q(c.x - 5, z1, c.x + 5, 128 - HALF_ROAD, -0.025, K.PATH, 0xc9b48a);
    const arm = armOf('x', 128, -1);
    const gn = node(c.x, z1 + 2), yn = node(c.x, c.z + 26);
    link(gn, arm.chain(-c.x, -1)); link(gn, yn);
    for (const dx of [-22, 22]) link(node(c.x + dx, c.z - 23), yn);
  }

  // ---------------- boathouse on the lake
  {
    const { x: hx, z: hz } = BH;
    gb.box(hx - 10, hz - 8, hx + 10, hz + 6, GY, BLOCK_Y, K.PATH, 0xb9a77f, K.GRASS, 0x7d8f58);
    base(hx - 10, hz - 8, hx + 10, hz + 6, BLOCK_Y);
    build({ ax: 'x', front: hz - 5, sgn: 1 }, hx - 6, 4, 0, 3, 1, S(0x8a6a4a, TRIM.white, 4, 'gable', { roofColor: ROOFS.green, roofAxis: 'x' }), 'Boathouse', `${pick(FIRST)} Boathouse`);
    for (let k = 0; k < 14; k++) box(hx + 7, -0.0, hz + 6 + k * 2.2, 2.4, 0.2, 2, 0x8a6a4a);
    for (let k = 0; k < 3; k++) box(hx + 10.5, 0.1, hz + 14 + k * 6, 1.6, 0.5, 4.5, pick([0xf0eee6, 0xc2463b, 0x4b6c8d]));
    Q(hx - 2, 128 + HALF_ROAD, hx + 2, hz - 8, -0.025, K.PATH, 0xc9b48a);
    const arm = armOf('x', 128, 1);
    const b0 = node(hx, hz - 6), b1 = node(hx, 128 + HALF_ROAD + 3);
    link(b0, b1); link(b1, arm.chain(hx, 1));
  }

  // ---------------- power station by the river: turbine hall, boiler house, chimney, two cooling towers, switchyard
  {
    const P = SITES.plant, x0 = P.x0, x1 = P.x1, z0 = P.z0, z1 = P.z1;
    gb.box(x0, z0, x1, z1, GY, BLOCK_Y, K.PLAZA, 0xa9a69f, K.CURB, 0x8f8c84);
    base(x0, z0, x1, z1, BLOCK_Y);
    Q(P.road - 4, z1, P.road + 4, -128 - HALF_ROAD, 0, K.ASPHALT, LANE); base(P.road - 4, z1, P.road + 4, -128 - HALF_ROAD, 0);
    // perimeter fence with a gate on the works road
    const fence = (ax0, az0, ax1, az1) => box((ax0 + ax1) / 2, BLOCK_Y + 1.2, (az0 + az1) / 2, Math.max(0.12, ax1 - ax0), 2.4, Math.max(0.12, az1 - az0), 0x8d939a);
    fence(x0, z0, x1, z0 + 0.12); fence(x0, z0, x0 + 0.12, z1); fence(x1 - 0.12, z0, x1, z1);
    fence(x0, z1 - 0.12, P.road - 7, z1); fence(P.road + 7, z1 - 0.12, x1, z1);
    box(P.road + 8, BLOCK_Y + 1.4, z1 - 4, 3, 2.8, 3, 0xe8e4da); // gatehouse
    const grey = S(0xb9bcc0, TRIM.dgray, 2, 'flat'), red = S(FAC.dbrick, TRIM.dgray, 2, 'flat');
    build({ ax: 'x', front: z1 - 24, sgn: -1 }, -712, 20, 0, 9, 5, grey, 'Power Plant', `${pick(FIRST)} Power Station`, true);
    build({ ax: 'x', front: z1 - 54, sgn: -1 }, -712, 12, 0, 12, 9, red, 'Boiler House', 'Boiler House', true);
    // chimney and cooling towers are built from panels and can be brought down (world/structures.js)
    const [cx, cz] = P.chimney;
    game.structs.chimney(cx, cz, 'power station chimney');
    st.add(new THREE.CylinderGeometry(4.6, 4.9, 1.2, 18), { color: 0x9c978e, pos: [cx, BLOCK_Y + 0.6, cz] }); // plinth
    P.towers.forEach(([tx, tz], i) => {
      game.structs.coolingTower(tx, tz, `${i ? 'north' : 'south'} cooling tower`);
      st.add(new THREE.CylinderGeometry(21.6, 21.6, 1.3, 40, 1, true), { color: 0xa6a299, pos: [tx, GY + 0.6, tz] }); // basin wall
      st.add(new THREE.CylinderGeometry(21.5, 21.5, 0.3, 40), { color: 0x4f6168, pos: [tx, GY + 0.9, tz] });      // pond
    });
    // pipes from the halls to the towers, storage tanks, switchyard
    box(-614, BLOCK_Y + 2, -374, 40, 1.4, 1.4, 0x8a8f94); box(-594, BLOCK_Y + 2, -374, 1.4, 1.4, 68, 0x8a8f94);
    for (const [tx, tz] of [[-730, -320], [-730, -340]]) st.add(new THREE.CylinderGeometry(7, 7, 10, 20), { color: 0xd8d6d0, pos: [tx, BLOCK_Y + 5, tz] });
    box(-726, BLOCK_Y + 1, -420, 30, 2, 26, 0x2a2a2c); // coal heap
    for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) box(-526 + j * 9, BLOCK_Y + 1.6, -318 + k * -7, 3, 3.2, 2.2, 0x6c7378);
    for (const gx of [-532, -514]) { box(gx, BLOCK_Y + 6, -328, 0.5, 12, 0.5, 0x9aa1a8); box(gx, BLOCK_Y + 6, -306, 0.5, 12, 0.5, 0x9aa1a8); box(gx, BLOCK_Y + 11.8, -317, 0.5, 0.5, 22, 0x9aa1a8); }
    // the line into town: pylons to the substation by the suburbs
    const pylon = (x, z) => {
      for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) st.add(BOX, { color: 0x8d949a, pos: [x + lx * 0.6, GY + 13, z + lz * 0.6], scale: [0.35, 26, 0.35], rot: [lz * 0.05, 0, -lx * 0.05] });
      for (const y of [18, 23]) box(x, GY + y, z, 0.4, 0.4, 13, 0x8d949a);
      box(x, GY + 27, z, 0.3, 2.5, 0.3, 0x8d949a);
    };
    const [sx, sz] = P.sub, px = [-505, -462];
    for (const x of px) pylon(x, sz);
    for (const y of [18, 23]) for (const o of [-6, 6]) box((-514 + sx - 9) / 2, GY + y - 0.8, sz + o, sx - 9 + 514, 0.06, 0.06, 0x2a2c30);
    gb.box(sx - 9, sz - 11, sx + 6, sz + 11, GY, BLOCK_Y, K.PATH, 0xb3ad9f, K.CURB, 0x8f8c84); base(sx - 9, sz - 11, sx + 6, sz + 11, BLOCK_Y);
    for (let k = 0; k < 3; k++) box(sx - 2, BLOCK_Y + 1.5, sz - 7 + k * 7, 3, 3, 2.4, 0x6c7378);
    for (const [ax0, az0, ax1, az1] of [[sx - 9, sz - 11, sx + 6, sz - 10.9], [sx - 9, sz + 10.9, sx + 6, sz + 11], [sx - 9, sz - 11, sx - 8.9, sz + 11], [sx + 5.9, sz - 11, sx + 6, sz + 11]]) fence(ax0, az0, ax1, az1);
    for (const [lx, lz] of [[x0 + 20, z1 - 6], [x1 - 20, z1 - 6], [x0 + 6, z0 + 30], [-600, z1 - 6]]) props.add('lamp', lx, BLOCK_Y, lz, 0, 1);
  }

  // ---------------- petrol stations: pumps at the kerb, a canopy and a small shop
  for (const PS of SITES.stations) {
    const F = { ax: PS.ax, front: PS.c + PS.side * HALF_ROAD, sgn: PS.side };
    { const p = P2(F, PS.a - 20, 0), q = P2(F, PS.a + 20, 28); gb.box(Math.min(p.x, q.x), Math.min(p.z, q.z), Math.max(p.x, q.x), Math.max(p.z, q.z), GY, BLOCK_Y, K.PARKING, 0x77777a, K.CURB, 0xb8b4aa); base(p.x, p.z, q.x, q.z, BLOCK_Y); }
    for (const a of [PS.a - 8, PS.a, PS.a + 8]) { const p = P2(F, a, 1.4); box(p.x, BLOCK_Y + 0.8, p.z, 0.9, 1.6, 0.9, a === PS.a ? 0xc2463b : 0xf0eee6); }
    { const p = P2(F, PS.a, 3.5); const sxw = PS.ax === 'x' ? 26 : 8, szw = PS.ax === 'x' ? 8 : 26; box(p.x, BLOCK_Y + 5.2, p.z, sxw, 0.6, szw, 0xf0eee6); box(p.x, BLOCK_Y + 4.75, p.z, sxw + 0.1, 0.3, szw + 0.1, 0xc2463b); }
    for (const a of [PS.a - 11, PS.a + 11]) for (const d of [1, 6]) { const p = P2(F, a, d); box(p.x, BLOCK_Y + 2.5, p.z, 0.35, 5, 0.35, 0xd8d6d0); }
    { const p = P2(F, PS.a + 18, 1); box(p.x, BLOCK_Y + 4, p.z, 0.3, 8, 0.3, 0x5c6066); box(p.x, BLOCK_Y + 7.4, p.z, 0.4, 1.6, 2.4, 0xc2463b); }
    build(F, PS.a - 6, 4, 14, 3, 1, S(FAC.white, TRIM.red, 3, 'flat', { shop: true }), 'Petrol Station', `${pick(FIRST)} Petrol`, true);
    if (R() < 0.7) { const c = P2(F, PS.a - 15, 20); parked.push({ x: c.x, z: c.z, rot: facing(F) }); }
    props.add('lamp', P2(F, PS.a + 20, 26).x, BLOCK_Y, P2(F, PS.a + 20, 26).z, 0, 1);
  }

  // ---------------- farmland patchwork: fields aligned with the roads, hedgerows, pastures, orchards, woods
  const cuts = () => {
    const out = [];
    const span = (a, b, kind) => {
      if (kind === 'corr') { out.push({ a, b, corr: true }); return; }
      const n = Math.max(1, Math.round((b - a) / 115));
      let p = a;
      for (let k = 1; k <= n; k++) { const q = k === n ? b : a + (b - a) * k / n + (R() - 0.5) * (b - a) / n * 0.35; out.push({ a: p, b: q }); p = q; }
    };
    span(-FAR, -410); span(-410, -137); span(-137, -119, 'corr'); span(-119, 119); span(119, 137, 'corr'); span(137, 410); span(410, FAR);
    return out;
  };
  const CX = cuts(), CZ = cuts();
  const hedgeRun = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / len, dz = (z1 - z0) / len;
    const g = pick([0x4f7f3c, 0x58853f, 0x4a7537]);
    for (let t = 0; t < len;) {
      const seg = rnd(6, 16), e = Math.min(len, t + seg * 0.85);
      const ax = x0 + dx * t, az = z0 + dz * t, bx = x0 + dx * e, bz = z0 + dz * e;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (!inRes(mx, mz, 2) && !wet(mx, mz, 4) && Math.abs(mx) < W + 150 && Math.abs(mz) < W + 150) {
        const h = rnd(1.2, 1.9);
        box(mx, GY + h / 2, mz, Math.max(1.3, Math.abs(bx - ax)), h, Math.max(1.3, Math.abs(bz - az)), g);
        if (R() < 0.3) tree(ax, az, GY, rnd(1, 1.6));
      }
      t += seg;
    }
  };
  GROUNDS.length = 0;
  for (let i = 0; i < CX.length; i++) for (let j = 0; j < CZ.length; j++) {
    const cx = CX[i], cz = CZ[j];
    if (cx.corr || cz.corr) continue;
    const mx = (cx.a + cx.b) / 2, mz = (cz.a + cz.b) / 2;
    if (Math.abs(mx) < 410 && Math.abs(mz) < 410) continue;
    const x0 = cx.a + 1.5, x1 = cx.b - 1.5, z0 = cz.a + 1.5, z1 = cz.b - 1.5;
    const dist = Math.max(Math.abs(mx), Math.abs(mz));
    const near = dist < W + 200;
    const res = rectRes(x0, z0, x1, z1), isWet = rectWet(x0, z0, x1, z1, 14);
    let kind;
    if (res || isWet) kind = R() < 0.6 ? 'wetfield' : 'wetpasture'; // fitted around water, farms and villages
    else {
      const r = R(), pf = 0.1 + 0.22 * Math.min(1, Math.max(0, (dist - 480) / 300));
      kind = r < pf && near ? 'forest' : r < pf + 0.2 ? 'pasture' : r < pf + 0.25 && near ? 'orchard' : 'field';
    }
    if (kind === 'field') {
      // big cells are split into two or three strips
      const longX = x1 - x0 > z1 - z0, n = (longX ? x1 - x0 : z1 - z0) > 95 ? (R() < 0.5 ? 2 : 3) : 1;
      for (let k = 0; k < n; k++) {
        const a = k / n, b = (k + 1) / n;
        const fx0 = longX ? x0 + (x1 - x0) * a + (k ? 0.8 : 0) : x0, fx1 = longX ? x0 + (x1 - x0) * b - (k < n - 1 ? 0.8 : 0) : x1;
        const fz0 = longX ? z0 : z0 + (z1 - z0) * a + (k ? 0.8 : 0), fz1 = longX ? z1 : z0 + (z1 - z0) * b - (k < n - 1 ? 0.8 : 0);
        gb.quad(fx0, fz0, fx1, fz1, -0.035, K.FIELD, pick(CROPS));
        if (k && near) { if (longX) hedgeRun(fx0 - 0.8, z0, fx0 - 0.8, z1); else hedgeRun(x0, fz0 - 0.8, x1, fz0 - 0.8); }
      }
    } else if (kind === 'wetfield' || kind === 'wetpasture') {
      // fields and meadows run down to the river bank
      const col = kind === 'wetfield' ? pick(CROPS) : pick([0x9cba68, 0xa2bd6c, 0x8fb25e]);
      const ts = isWet ? 6 : 10;
      const nx = Math.max(1, Math.round((x1 - x0) / ts)), nz = Math.max(1, Math.round((z1 - z0) / ts));
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const tx0 = x0 + (x1 - x0) * a / nx, tx1 = x0 + (x1 - x0) * (a + 1) / nx, tz0 = z0 + (z1 - z0) * b / nz, tz1 = z0 + (z1 - z0) * (b + 1) / nz;
        if (rectRes(tx0 - 2, tz0 - 2, tx1 + 2, tz1 + 2)) continue;
        if (isWet && (wet(tx0, tz0, 9) || wet(tx1, tz0, 9) || wet(tx0, tz1, 9) || wet(tx1, tz1, 9) || wet((tx0 + tx1) / 2, (tz0 + tz1) / 2, 9))) continue;
        gb.quad(tx0, tz0, tx1, tz1, kind === 'wetfield' ? -0.035 : -0.045, kind === 'wetfield' ? K.FIELD : K.GRASS, col);
      }
    } else if (kind === 'pasture') {
      if (near) GROUNDS.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, kind });
      if (!res) gb.quad(x0, z0, x1, z1, -0.045, K.GRASS, pick([0x9cba68, 0xa2bd6c, 0x8fb25e]));
      if (near) for (let k = 0; k < 3; k++) { const x = rnd(x0 + 5, x1 - 5), z = rnd(z0 + 5, z1 - 5); if (!inRes(x, z, 4)) tree(x, z, GY, rnd(1.1, 1.7), 'tree'); }
      // grazing animals
      if (near && !res) for (let k = 0; k < 8; k++) { const x = rnd(x0 + 6, x1 - 6), z = rnd(z0 + 6, z1 - 6); box(x, GY + 0.75, z, 0.9, 0.9, 1.8, R() < 0.5 ? 0xf2efe8 : 0x6a4a36, R() * 6); }
    } else if (kind === 'orchard') {
      gb.quad(x0, z0, x1, z1, -0.045, K.GRASS, 0x94b462);
      for (let x = x0 + 4; x < x1 - 3; x += 7) for (let z = z0 + 4; z < z1 - 3; z += 7) tree(x + (R() - 0.5), z + (R() - 0.5), GY, 0.7, 'tree');
    } else if (kind === 'forest') {
      GROUNDS.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, kind });
      gb.quad(x0, z0, x1, z1, -0.045, K.GRASS, 0x6f8c4c);
      const pinew = R();
      for (let x = x0 + 3; x < x1 - 2; x += 8) for (let z = z0 + 3; z < z1 - 2; z += 8) {
        const tx = x + rnd(-3, 3), tz = z + rnd(-3, 3);
        if (R() < 0.08) continue;
        tree(tx, tz, GY, rnd(1.0, 1.8), R() < pinew ? 'pine' : 'tree');
      }
    }
    // hedgerows on the cell edges (north and west; south / east where the neighbour is a road or the suburbs)
    if (!near || kind === 'forest') continue;
    const nbX = CX[i + 1], nbZ = CZ[j + 1];
    if (R() < 0.6) hedgeRun(cx.a + 0.2, cz.a + 0.2, cx.b - 0.2, cz.a + 0.2);
    if (R() < 0.6) hedgeRun(cx.a + 0.2, cz.a + 0.2, cx.a + 0.2, cz.b - 0.2);
    if ((!nbZ || nbZ.corr || Math.abs(cz.b) === 410) && R() < 0.7) hedgeRun(cx.a + 0.2, cz.b - 0.2, cx.b - 0.2, cz.b - 0.2);
    if ((!nbX || nbX.corr || Math.abs(cx.b) === 410) && R() < 0.7) hedgeRun(cx.b - 0.2, cz.a + 0.2, cx.b - 0.2, cz.b - 0.2);
  }

  // ---------------- country roads: markings, gravel shoulders, bridges
  for (const a of ARMS) {
    const crossAt = []; // stretches where something joins or crosses the road
    for (const V of VILL) { const ok = V.m === a.ax && (V.m === 'z' ? V.x === a.c && Math.sign(V.z) === a.dir : V.z === a.c && Math.sign(V.x) === a.dir); if (ok) crossAt.push([Math.abs(V.m === 'z' ? V.z : V.x) - 5, Math.abs(V.m === 'z' ? V.z : V.x) + 5]); }
    const isCross = (s) => crossAt.some(([p, q]) => s > p && s < q);
    const riverAt = (s) => wet(armPt(a, s, 0).x, armPt(a, s, 0).z, 6);
    // centre dashes all the way out from the ring (skipping the suburb crossings), edge lines in the country
    for (let s = E0 + 4; s < FAR; s += 7) {
      if (s < OUT + 2 && LINES.some((l) => Math.abs(s - Math.abs(l)) < 7)) continue;
      const p = armPt(a, s, 0), q = armPt(a, s + 3.5, 0);
      if (onBridge(p.x, p.z, 1) || onBridge(q.x, q.z, 1)) continue;
      if (a.ax === 'z') Q(p.x - 0.12, p.z, p.x + 0.12, q.z, 0.05, K.MARK, MK); else Q(p.x, p.z - 0.12, q.x, p.z + 0.12, 0.05, K.MARK, MK);
    }
    for (let s = OUT + 2; s < FAR; s += 20) {
      const e = Math.min(FAR, s + 20);
      for (const side of [-1, 1]) {
        if (!isCross(s + 10)) {
          // edge lines stop at the bridge ends
          let s0 = s, s1 = e;
          for (let t = s; t <= e; t += 1) if (onBridge(armPt(a, t, 0).x, armPt(a, t, 0).z)) { if (t - s < e - t) s0 = Math.max(s0, t + 1); else { s1 = Math.min(s1, t); break; } }
          if (s1 - s0 > 1 && !onBridge(armPt(a, (s0 + s1) / 2, 0).x, armPt(a, (s0 + s1) / 2, 0).z)) {
            const p = armPt(a, s0, side * (HALF_ROAD - 0.45)), q = armPt(a, s1, side * (HALF_ROAD - 0.3));
            Q(p.x, p.z, q.x, q.z, 0.05, K.MARK, MK);
          }
        }
        if (!riverAt(s) && !riverAt(e)) { const p = armPt(a, s, side * HALF_ROAD), q = armPt(a, e, side * (HALF_ROAD + 1.4)); Q(p.x, p.z, q.x, q.z, -0.03, K.PATH, 0xa39d8c); }
      }
    }
  }
  // the bridges themselves: destructible decks on piers
  for (const b of BR) {
    const m = (b.a0 + b.a1) / 2, side = b.ax === 'z' ? (m < 0 ? 'north' : 'south') : (m < 0 ? 'west' : 'east');
    const half = b.ax === 'z' ? (b.c < 0 ? 'west' : 'east') : (b.c < 0 ? 'north' : 'south');
    b.g = game.structs.bridge(`${side} road bridge (${half})`, b.ax, b.c, b.a0, b.a1, HALF_ROAD + 0.6, ROAD, (x, z) => (wet(x, z, 0) ? -1.3 : GY));
    // abutments: concrete wing walls on both banks
    for (const a of [b.a0, b.a1]) for (const sd of [-1, 1]) {
      const o = sd * (HALF_ROAD + 1.1);
      if (b.ax === 'z') box(b.c + o, 0.1, a, 1.2, 1.4, 3, 0xa9a59b); else box(a, 0.1, b.c + o, 3, 1.4, 1.2, 0xa9a59b);
    }
  }
  roadBase();

  return { nodes, links, attach, lake: LAKES[0] };
}
