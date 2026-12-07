import * as THREE from 'three';
import { NB, L, HALF_ROAD, SIDEWALK, BLOCK_Y, CELL, FLOOR_H, CITY_HALF, STOP_DIST, WORLD_HALF } from '../config.js';
import { GroundBuilder, K } from './ground.js';
import { mulberry32 } from '../util/rng.js';
import { BOX } from '../util/geometry.js';

export const FAC = {
  cream: 0xefe2c4, white: 0xf0eee6, gray: 0xd3d0c8, pink: 0xe9b6ad, yellow: 0xead08e, blue: 0xb5c8d6, sand: 0xd8bd94,
  brick: 0xa34f3b, dbrick: 0x7b3a2c, terra: 0xc56b48, mint: 0xbcd6bd, ochre: 0xd5a050, salmon: 0xe39b7d, lav: 0xc9bfd8,
};
const ROOFS = { slate: 0x4d535e, red: 0x8f3f2e, terra: 0xb2573a, blue: 0x5a6878, brown: 0x5b4434, green: 0x5d8a68, dark: 0x3d3f45 };
const TRIM = { white: 0xf6f3ea, cream: 0xe8dcc0, dgray: 0x4a4c50, green: 0x4f7c55, blue: 0x4b6c8d, red: 0xc2463b, navy: 0x34507a, orange: 0xd9773a };

const FIRST = ['Maple', 'Linden', 'Harbor', 'Juniper', 'Rosewood', 'Elm', 'Willow', 'Cedar', 'Aster', 'Beacon', 'Clover', 'Orchard', 'Sparrow', 'Marigold', 'Hazel', 'Foxglove', 'Primrose', 'Bramble', 'Kestrel', 'Laurel'];

export function generateCity(game, seed = 7) {
  const R = mulberry32(seed);
  const gb = new GroundBuilder();
  const bs = game.buildings, props = game.props, st = props.statics;
  const parked = [];
  const pick = (a) => a[Math.floor(R() * a.length)];
  const nameOf = (kind) => `${pick(FIRST)} ${kind}`;

  // ---------------- tile map for building lookup
  const TH = WORLD_HALF + 10, TN = Math.ceil(TH * 2);
  const tiles = new Int16Array(TN * TN);
  game.tileMap = (x, z) => {
    const i = Math.floor(x + TH), j = Math.floor(z + TH);
    if (i < 0 || j < 0 || i >= TN || j >= TN) return null;
    const v = tiles[i + j * TN]; return v ? bs.list[v - 1] : null;
  };
  const markTiles = (b) => {
    for (let z = Math.floor(b.z0); z < b.z0 + b.nz * CELL; z++) for (let x = Math.floor(b.x0); x < b.x0 + b.nx * CELL; x++) {
      const i = Math.floor(x + TH), j = Math.floor(z + TH);
      if (i >= 0 && j >= 0 && i < TN && j < TN) tiles[i + j * TN] = b.id + 1;
    }
  };

  // ---------------- outskirts layout (computed first so fields and woods keep clear)
  const E0 = CITY_HALF + HALF_ROAD;
  // eight country roads leave the ring: x = L(2|6) going north/south, z = L(2|6) going west/east
  const ARMS = [];
  for (const k of [2, 6]) for (const dir of [-1, 1]) { ARMS.push({ ax: 'z', c: L(k), dir }); ARMS.push({ ax: 'x', c: L(k), dir }); }
  // point at distance s along arm a, offset o to its side (+ is towards +x / +z)
  const armPt = (a, s, o) => (a.ax === 'z' ? { x: a.c + o, z: a.dir * s } : { x: a.dir * s, z: a.c + o });
  const LAKE = { x: 440, z: 345, r: 100 };
  const zones = [{ x: LAKE.x, z: LAKE.z, r: LAKE.r + 25 }];
  const VILLAGES = [{ arm: 0, s: 640 }, { arm: 3, s: 650 }, { arm: 6, s: 620 }];
  const FARMS = [{ arm: 1, s: 470, o: -70 }, { arm: 2, s: 520, o: -75 }, { arm: 4, s: 560, o: 80 }, { arm: 5, s: 430, o: -70 }, { arm: 7, s: 700, o: 75 }, { arm: 0, s: 480, o: 80 }];
  const PRISON = { arm: 5, s: 600, o: 0 }; // placed by the west road on z = L(6)
  for (const v of VILLAGES) { const p = armPt(ARMS[v.arm], v.s, 0); zones.push({ x: p.x, z: p.z, r: 90 }); }
  for (const f of FARMS) { const p = armPt(ARMS[f.arm], f.s, f.o); zones.push({ x: p.x, z: p.z, r: 45 }); }
  { const p = armPt(ARMS[PRISON.arm], PRISON.s, -60); zones.push({ x: p.x, z: p.z, r: 75 }); }
  const inZone = (x, z, pad = 0) => zones.some((q) => Math.hypot(x - q.x, z - q.z) < q.r + pad);
  const nearArm = (x, z, d) => ARMS.some((a) => (a.ax === 'z' ? Math.abs(x - a.c) < d && Math.sign(z) === a.dir && Math.abs(z) > E0 : Math.abs(z - a.c) < d && Math.sign(x) === a.dir && Math.abs(x) > E0));

  // ---------------- countryside
  gb.quad(-2500, -2500, 2500, 2500, -0.4, K.GRASS, 0x93ad68);
  game.rubble.setBaseRect(-WORLD_HALF, -WORLD_HALF, WORLD_HALF, WORLD_HALF, -0.4);
  game.rubble.setBaseRect(-E0, -E0, E0, E0, 0);
  for (const a of ARMS) { const p0 = armPt(a, E0, -HALF_ROAD), p1 = armPt(a, WORLD_HALF, HALF_ROAD); game.rubble.setBaseRect(Math.min(p0.x, p1.x), Math.min(p0.z, p1.z), Math.max(p0.x, p1.x), Math.max(p0.z, p1.z), 0); }
  for (let n = 0; n < 70; n++) {
    const a = R() * Math.PI * 2, d = CITY_HALF + 60 + R() * 520;
    const cx = Math.cos(a) * d, cz = Math.sin(a) * d;
    if (Math.abs(cx) < CITY_HALF + 40 && Math.abs(cz) < CITY_HALF + 40) continue;
    const w = 40 + R() * 90, h = 40 + R() * 90, rr = Math.hypot(w, h) / 2;
    if (inZone(cx, cz, rr + 10) || nearArm(cx, cz, rr + 45)) continue;
    gb.rquad(cx, cz, w, h, R() * 0.5, -0.2, K.FIELD, pick([0xd6c070, 0xa7c46c, 0xb59a62, 0x9dbb5f, 0xc9b56a]));
  }
  // country roads extending from ring
  const e = CITY_HALF + HALF_ROAD;
  gb.quad(-e, -e, e, e, 0, K.ASPHALT, 0x55585e);
  for (const k of [2, 6]) {
    gb.quad(L(k) - HALF_ROAD, -e - 900, L(k) + HALF_ROAD, -e, 0, K.ASPHALT, 0x55585e);
    gb.quad(L(k) - HALF_ROAD, e, L(k) + HALF_ROAD, e + 900, 0, K.ASPHALT, 0x55585e);
    gb.quad(-e - 900, L(k) - HALF_ROAD, -e, L(k) + HALF_ROAD, 0, K.ASPHALT, 0x55585e);
    gb.quad(e, L(k) - HALF_ROAD, e + 900, L(k) + HALF_ROAD, 0, K.ASPHALT, 0x55585e);
    for (let s = e + 4; s < e + 900; s += 7) {
      gb.quad(L(k) - 0.12, s, L(k) + 0.12, s + 3.5, 0.05, K.MARK, 0xf2f2ea);
      gb.quad(L(k) - 0.12, -s - 3.5, L(k) + 0.12, -s, 0.05, K.MARK, 0xf2f2ea);
      gb.quad(s, L(k) - 0.12, s + 3.5, L(k) + 0.12, 0.05, K.MARK, 0xf2f2ea);
      gb.quad(-s - 3.5, L(k) - 0.12, -s, L(k) + 0.12, 0.05, K.MARK, 0xf2f2ea);
    }
  }
  // countryside trees
  for (let n = 0; n < 900; n++) {
    // clustered woods
    const a = R() * Math.PI * 2, d = CITY_HALF + 40 + Math.pow(R(), 0.7) * 600;
    let x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.abs(x) < e + 12 && Math.abs(z) < e + 12) continue;
    let nearRoad = false;
    for (const k of [2, 6]) if (Math.abs(x - L(k)) < 10 || Math.abs(z - L(k)) < 10) nearRoad = true;
    if (nearRoad || inZone(x, z, 10) || nearArm(x, z, 50)) continue;
    const cl = 1 + (R() * 5) | 0;
    for (let c = 0; c < cl; c++) {
      const tx = x + (R() - 0.5) * 18, tz = z + (R() - 0.5) * 18;
      props.add(R() < 0.45 ? 'pine' : 'tree', tx, 0, tz, R() * 6.28, 0.9 + R() * 0.7);
    }
  }

  // ---------------- road markings
  const MK = 0xf3f1e8;
  for (let a = 0; a <= NB; a++) {
    for (let b = 0; b < NB; b++) {
      const s0 = L(b) + STOP_DIST, s1 = L(b + 1) - STOP_DIST;
      // road along x at z = L(a)
      for (let s = s0 + 1; s < s1 - 2; s += 6) {
        gb.quad(s, L(a) - 0.12, s + 3, L(a) + 0.12, 0.05, K.MARK, MK);
        gb.quad(L(a) - 0.12, s, L(a) + 0.12, s + 3, 0.05, K.MARK, MK);
      }
      // stop lines (right-hand traffic)
      gb.quad(s1 - 0.5, L(a), s1, L(a) + HALF_ROAD - 0.4, 0.05, K.MARK, MK);   // eastbound stops at s1
      gb.quad(s0, L(a) - HALF_ROAD + 0.4, s0 + 0.5, L(a), 0.05, K.MARK, MK);   // westbound
      gb.quad(L(a) - HALF_ROAD + 0.4, s1 - 0.5, L(a), s1, 0.05, K.MARK, MK);   // southbound (+z) on right = -x
      gb.quad(L(a), s0, L(a) + HALF_ROAD - 0.4, s0 + 0.5, 0.05, K.MARK, MK);
    }
  }
  // crosswalks at every intersection
  for (let i = 0; i <= NB; i++) for (let j = 0; j <= NB; j++) {
    const x = L(i), z = L(j);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + dx, nj = j + dz;
      if (ni < 0 || nj < 0 || ni > NB || nj > NB) continue;
      for (let t = -HALF_ROAD + 0.7; t < HALF_ROAD - 0.5; t += 1.25) {
        if (dx) { const sx = x + dx * 6.6; gb.quad(Math.min(sx, sx + dx * 3), z + t, Math.max(sx, sx + dx * 3), z + t + 0.62, 0.06, K.MARK, MK); }
        else { const sz = z + dz * 6.6; gb.quad(x + t, Math.min(sz, sz + dz * 3), x + t + 0.62, Math.max(sz, sz + dz * 3), 0.06, K.MARK, MK); }
      }
    }
  }

  // ---------------- block types
  const types = [];
  const c = (NB - 1) / 2;
  const plazaAt = [Math.floor(c) + (R() < 0.5 ? 0 : 1), Math.floor(c) + (R() < 0.5 ? 0 : 1)];
  let parks = 0, civics = 0, commercials = 0;
  for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
    const d = Math.max(Math.abs(i - c), Math.abs(j - c));
    let t;
    if (i === plazaAt[0] && j === plazaAt[1]) t = 'plaza';
    else if (d < 1) t = R() < 0.6 ? 'downtown' : 'midrise';
    else if (d < 2) {
      const r = R();
      if (civics < 1 && r < 0.12) { t = 'civic'; civics++; }
      else if (parks < 1 && r < 0.22) { t = 'park'; parks++; }
      else t = r < 0.5 ? 'midrise' : r < 0.8 ? 'mixed' : 'downtown';
    } else if (d < 3) {
      const r = R();
      if (parks < 3 && r < 0.12) { t = 'park'; parks++; }
      else if (commercials < 2 && r < 0.22) { t = 'commercial'; commercials++; }
      else t = r < 0.6 ? 'mixed' : r < 0.8 ? 'midrise' : 'residential';
    } else {
      const r = R();
      if (parks < 4 && r < 0.08) { t = 'park'; parks++; }
      else t = r < 0.72 ? 'residential' : 'mixed';
    }
    types.push(t);
  }
  game.blockTypes = types;

  // ---------------- helpers
  const blocks = [];
  const roofProps = (nx, nz, floors, color) => {
    const pr = [];
    const n = 1 + Math.floor(R() * 3);
    for (let k = 0; k < n; k++) {
      const ix = Math.floor(R() * nx), iz = Math.floor(R() * nz);
      if (R() < 0.35) pr.push({ ix, iz, ox: 1.5, oz: 1.5, w: 2.6, h: 2.6, d: 2.6, color, win: 4 });
      else pr.push({ ix, iz, ox: 0.6 + R() * 1.8, oz: 0.6 + R() * 1.8, w: 1.5, h: 1.1, d: 1.1, color: 0x9a9da2, win: 4 });
    }
    return pr;
  };
  const addB = (lot, cx, cz, nx, nz, floors, style, opts = {}) => {
    const heights = opts.heights || new Array(nx * nz).fill(floors);
    const props = opts.props || (style.roof === 'flat' && opts.noProps !== true ? roofProps(nx, nz, floors, style.facade) : []);
    if (style.roof === 'gable' && R() < 0.8) {
      const ix = Math.floor(R() * nx), iz = Math.floor(R() * nz);
      props.push({ ix, iz, ox: 0.6 + R() * 1.8, oz: 0.6 + R() * 1.8, w: 0.8, h: 3.6, d: 0.8, color: FAC.dbrick, win: 4 });
    }
    const b = bs.add({ x0: lot.x0 + cx * CELL, z0: lot.z0 + cz * CELL, nx, nz, heights, style, props, name: opts.name || nameOf(opts.kind || 'House'), type: opts.kind || 'Building' });
    markTiles(b);
    return b;
  };
  const S = (facade, trim, win, roof = 'flat', extra = {}) => ({ facade, trim, win, roof, roofColor: extra.roofColor ?? ROOFS.slate, roofAxis: extra.roofAxis ?? 'x', shop: !!extra.shop, roofH: extra.roofH });
  const tree = (x, z, s = 1, kind = 'tree') => props.add(kind, x, BLOCK_Y, z, R() * 6.28, s * (0.85 + R() * 0.35));
  const bush = (x, z, s = 1) => props.add('bush', x, BLOCK_Y, z, R() * 6.28, s * (0.8 + R() * 0.5));
  const Y = BLOCK_Y + 0.04; // lot surface; overlays are stacked 4 cm apart to avoid z-fighting
  const lotQuad = (lot, cx0, cz0, cx1, cz1, kind, color, y = Y) => gb.quad(lot.x0 + cx0 * CELL, lot.z0 + cz0 * CELL, lot.x0 + cx1 * CELL, lot.z0 + cz1 * CELL, y, kind, color);
  const bench = (x, z, rot) => {
    st.add(BOX, { color: 0x8a5a3a, pos: [x, BLOCK_Y + 0.45, z], scale: [1.7, 0.08, 0.5], rot: [0, rot, 0] });
    const bx = Math.sin(rot) * 0.22, bz = Math.cos(rot) * 0.22;
    st.add(BOX, { color: 0x8a5a3a, pos: [x - bx, BLOCK_Y + 0.75, z - bz], scale: [1.7, 0.4, 0.07], rot: [0, rot, 0] });
    st.add(BOX, { color: 0x34373c, pos: [x, BLOCK_Y + 0.22, z], scale: [1.5, 0.44, 0.4], rot: [0, rot, 0] });
  };
  const umbrella = (x, z, col) => {
    st.add(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 5), { color: 0xdddddd, pos: [x, BLOCK_Y + 1.15, z] });
    st.add(new THREE.ConeGeometry(1.5, 0.55, 8), { color: col, pos: [x, BLOCK_Y + 2.35, z] });
    st.add(new THREE.CylinderGeometry(0.45, 0.45, 0.06, 10), { color: 0xf3f0ea, pos: [x, BLOCK_Y + 0.75, z] });
  };
  const fence = (x0, z0, x1, z1, col = 0xf4f2ec, h = 0.9) => {
    const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
    st.add(BOX, { color: col, pos: [(x0 + x1) / 2, BLOCK_Y + h * 0.8, (z0 + z1) / 2], scale: [0.07, 0.1, len], rot: [0, ang, 0] });
    st.add(BOX, { color: col, pos: [(x0 + x1) / 2, BLOCK_Y + h * 0.4, (z0 + z1) / 2], scale: [0.07, 0.1, len], rot: [0, ang, 0] });
    const n = Math.max(1, Math.round(len / 2));
    for (let k = 0; k <= n; k++) { const t = k / n; st.add(BOX, { color: col, pos: [x0 + (x1 - x0) * t, BLOCK_Y + h / 2, z0 + (z1 - z0) * t], scale: [0.12, h, 0.12] }); }
  };
  const hedge = (x0, z0, x1, z1) => {
    const w = Math.max(0.8, Math.abs(x1 - x0)), d = Math.max(0.8, Math.abs(z1 - z0));
    st.add(BOX, { color: 0x4f7f3c, pos: [(x0 + x1) / 2, BLOCK_Y + 0.55, (z0 + z1) / 2], scale: [w, 1.1, d] });
  };
  const parking = (lot, cx0, cz0, cx1, cz1, horiz = true) => {
    const x0 = lot.x0 + cx0 * CELL, z0 = lot.z0 + cz0 * CELL, x1 = lot.x0 + cx1 * CELL, z1 = lot.z0 + cz1 * CELL;
    gb.quad(x0, z0, x1, z1, Y + 0.04, K.PARKING, 0x6a6c70);
    // two rows of stalls
    if (horiz) {
      const rows = [z0 + 0.3, z1 - 5.3];
      for (const rz of rows) for (let x = x0 + 0.5; x + 2.7 < x1; x += 2.7) {
        gb.quad(x, rz, x + 0.12, rz + 5, Y + 0.12, K.MARK, MK);
        if (R() < 0.6) parked.push({ x: x + 1.35, z: rz + 2.5, rot: (rz === rows[0] ? 0 : Math.PI) + (R() - 0.5) * 0.06 });
      }
    } else {
      const cols = [x0 + 0.3, x1 - 5.3];
      for (const rx of cols) for (let z = z0 + 0.5; z + 2.7 < z1; z += 2.7) {
        gb.quad(rx, z, rx + 5, z + 0.12, Y + 0.12, K.MARK, MK);
        if (R() < 0.6) parked.push({ x: rx + 2.5, z: z + 1.35, rot: (rx === cols[0] ? Math.PI / 2 : -Math.PI / 2) + (R() - 0.5) * 0.06 });
      }
    }
  };

  // ---------------- per block generation
  for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
    const t = types[i + j * NB];
    const bx0 = L(i) + HALF_ROAD, bz0 = L(j) + HALF_ROAD, bx1 = L(i + 1) - HALF_ROAD, bz1 = L(j + 1) - HALF_ROAD;
    gb.box(bx0, bz0, bx1, bz1, 0, BLOCK_Y, K.SIDEWALK, 0xc9c4b9);
    game.rubble.setBaseRect(bx0, bz0, bx1, bz1, BLOCK_Y);
    const lot = { x0: bx0 + SIDEWALK, z0: bz0 + SIDEWALK, i, j };
    blocks.push({ i, j, t, bx0, bz0, bx1, bz1 });
    const grassC = 0x8aa962;

    // sidewalk furniture: lamps + street trees
    const sideTrees = t === 'mixed' || t === 'midrise' || t === 'downtown' || t === 'plaza' || (t === 'residential' && R() < 0.5);
    const sides = [
      { ax: 'x', fixed: bz0 + 0.7, rot: Math.PI, a0: bx0, a1: bx1, tz: bz0 + 1.6 },
      { ax: 'x', fixed: bz1 - 0.7, rot: 0, a0: bx0, a1: bx1, tz: bz1 - 1.6 },
      { ax: 'z', fixed: bx0 + 0.7, rot: -Math.PI / 2, a0: bz0, a1: bz1, tz: bx0 + 1.6 },
      { ax: 'z', fixed: bx1 - 0.7, rot: Math.PI / 2, a0: bz0, a1: bz1, tz: bx1 - 1.6 },
    ];
    for (const sd of sides) {
      for (let a = sd.a0 + 9; a < sd.a1 - 8; a += 17) {
        if (sd.ax === 'x') props.add('lamp', a, BLOCK_Y, sd.fixed, sd.rot, 1);
        else props.add('lamp', sd.fixed, BLOCK_Y, a, sd.rot, 1);
      }
      if (sideTrees) for (let a = sd.a0 + 17.5; a < sd.a1 - 12; a += 17) {
        if (sd.ax === 'x') tree(a, sd.tz, 0.7); else tree(sd.tz, a, 0.7);
      }
    }

    if (t === 'downtown') {
      lotQuad(lot, 0, 0, 15, 15, K.PLAZA, 0xd8d0c0);
      if (R() < 0.5) {
        // perimeter block with courtyard
        const f1 = pick([FAC.white, FAC.gray, FAC.cream, FAC.blue, FAC.sand]);
        addB(lot, 0, 0, 15, 4, 7 + Math.floor(R() * 4), S(f1, pick([TRIM.navy, TRIM.red, TRIM.dgray]), pick([2, 0, 6]), 'flat', { shop: true }), { kind: 'Tower Block', name: nameOf('Plaza') });
        addB(lot, 0, 11, 15, 4, 6 + Math.floor(R() * 5), S(pick([FAC.cream, FAC.pink, FAC.white]), pick([TRIM.white, TRIM.orange]), pick([0, 6]), 'flat', { shop: true }), { kind: 'Apartments', name: nameOf('Court') });
        const tw = 9 + Math.floor(R() * 4);
        addB(lot, 0, 4, 5, 7, tw, S(pick([FAC.gray, FAC.blue, FAC.sand, FAC.cream, FAC.pink]), TRIM.dgray, 2, 'flat'), { kind: 'Office Tower', name: nameOf('Tower') });
        addB(lot, 10, 4, 5, 7, 5 + Math.floor(R() * 4), S(pick([FAC.yellow, FAC.salmon, FAC.mint]), TRIM.white, 0, 'flat', { shop: true }), { kind: 'Apartments', name: nameOf('House') });
        if (R() < 0.5) parking(lot, 5, 4, 10, 11, false);
        else { lotQuad(lot, 5, 4, 10, 11, K.GRASS, grassC, Y + 0.04); for (let k = 0; k < 5; k++) tree(lot.x0 + (6 + R() * 3) * CELL, lot.z0 + (5 + R() * 5) * CELL, 0.9); }
      } else {
        // central stepped tower
        const base = 10 + Math.floor(R() * 4);
        const heights = [];
        for (let z = 0; z < 7; z++) for (let x = 0; x < 7; x++) {
          const edge = x === 0 || z === 0 || x === 6 || z === 6;
          heights.push(edge ? base - 3 : (x === 3 && z === 3 ? base + 2 : base));
        }
        addB(lot, 4, 4, 7, 7, base, S(pick([FAC.blue, FAC.sand, FAC.cream, FAC.mint]), TRIM.dgray, 2, 'flat'), { heights, kind: 'Skyscraper', name: nameOf('Tower') });
        addB(lot, 0, 0, 4, 3, 2, S(FAC.cream, TRIM.red, 0, 'flat', { shop: true }), { kind: 'Shops', name: nameOf('Market') });
        addB(lot, 11, 12, 4, 3, 2, S(FAC.pink, TRIM.navy, 0, 'flat', { shop: true }), { kind: 'Café', name: nameOf('Café') });
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          tree(lot.x0 + 22.5 + Math.cos(a) * 17, lot.z0 + 22.5 + Math.sin(a) * 17, 0.8);
        }
        for (let k = 0; k < 4; k++) bench(lot.x0 + 8 + k * 9, lot.z0 + 40, 0);
      }
    } else if (t === 'midrise') {
      lotQuad(lot, 0, 0, 15, 15, K.GRASS, grassC);
      const pal = pick([[FAC.pink, TRIM.white], [FAC.white, TRIM.red], [FAC.blue, TRIM.white], [FAC.cream, TRIM.orange], [FAC.mint, TRIM.white]]);
      const fl = 6 + Math.floor(R() * 4);
      const hor = R() < 0.5;
      if (hor) {
        addB(lot, 1, 1, 13, 4, fl, S(pal[0], pal[1], 6, 'flat'), { kind: 'Apartment Slab', name: nameOf('Heights') });
        addB(lot, 11, 6, 4, 8, 4 + Math.floor(R() * 3), S(pick([FAC.white, FAC.gray]), TRIM.dgray, 0, 'flat'), { kind: 'Apartments', name: nameOf('Lofts') });
        parking(lot, 1, 6, 10, 10, true);
        lotQuad(lot, 0, 11, 10, 15, K.PATH, 0xcdbb98, Y + 0.04);
        addB(lot, 1, 11, 4, 3, 1, S(FAC.cream, TRIM.blue, 0, 'flat', { shop: true }), { kind: 'Shop', name: nameOf('Corner Shop') });
        for (let k = 0; k < 6; k++) tree(lot.x0 + (16 + k * 4.2), lot.z0 + 38 + (R() - 0.5) * 4, 0.85);
      } else {
        addB(lot, 1, 1, 4, 13, fl, S(pal[0], pal[1], 6, 'flat'), { kind: 'Apartment Slab', name: nameOf('Heights') });
        addB(lot, 7, 10, 7, 4, 3 + Math.floor(R() * 3), S(pick([FAC.yellow, FAC.sand]), TRIM.white, 0, 'flat', { shop: true }), { kind: 'Apartments', name: nameOf('Row') });
        lotQuad(lot, 6, 1, 15, 9, K.GRASS, 0x8fae66, Y + 0.04);
        for (let k = 0; k < 9; k++) tree(lot.x0 + (7 + R() * 7.5) * CELL, lot.z0 + (1.5 + R() * 6.5) * CELL, 0.95);
        for (let k = 0; k < 6; k++) bush(lot.x0 + (7 + R() * 7.5) * CELL, lot.z0 + (1.5 + R() * 6.5) * CELL);
        bench(lot.x0 + 30, lot.z0 + 14, Math.PI / 2);
      }
    } else if (t === 'mixed') {
      lotQuad(lot, 0, 0, 15, 15, K.GRASS, grassC);
      // perimeter of narrow row houses with pitched roofs
      const runs = [
        { a0: 0, len: 15, fixed: 0, dir: 'x' }, { a0: 0, len: 15, fixed: 11, dir: 'x' },
        { a0: 4, len: 7, fixed: 0, dir: 'z' }, { a0: 4, len: 7, fixed: 11, dir: 'z' },
      ];
      const fl0 = 3 + Math.floor(R() * 2);
      for (const run of runs) {
        let a = run.a0; const end = run.a0 + run.len;
        while (a < end) {
          let w = 3 + Math.floor(R() * 3); if (end - a - w < 3) w = end - a;
          const floors = Math.max(2, fl0 + Math.floor(R() * 3) - 1);
          const fac = pick([FAC.brick, FAC.brick, FAC.cream, FAC.pink, FAC.yellow, FAC.terra, FAC.white, FAC.dbrick, FAC.salmon, FAC.ochre, FAC.lav]);
          const brick = fac === FAC.brick || fac === FAC.dbrick;
          const gable = R() < 0.75;
          const style = S(fac, brick ? TRIM.white : pick([TRIM.green, TRIM.blue, TRIM.white, TRIM.dgray]), brick ? 3 : 1, gable ? 'gable' : 'flat',
            { roofColor: pick([ROOFS.slate, ROOFS.red, ROOFS.terra, ROOFS.brown, ROOFS.blue]), roofAxis: run.dir, shop: R() < 0.45 && floors > 2 });
          if (run.dir === 'x') addB(lot, a, run.fixed, w, 4, floors, style, { kind: 'Townhouse', name: nameOf(pick(['House', 'Hall', 'Rooms', 'Lodge'])) });
          else addB(lot, run.fixed, a, 4, w, floors, style, { kind: 'Townhouse', name: nameOf(pick(['House', 'Hall', 'Rooms', 'Lodge'])) });
          a += w;
        }
      }
      // courtyard gardens
      lotQuad(lot, 4, 4, 11, 11, K.GRASS, 0x92b06a, Y + 0.04);
      lotQuad(lot, 5, 5, 7, 10, K.SOIL, 0x7a5a3c, Y + 0.12);
      for (let k = 0; k < 6; k++) tree(lot.x0 + (8 + R() * 2.5) * CELL, lot.z0 + (4.6 + R() * 5.8) * CELL, 0.9);
      if (R() < 0.6) { umbrella(lot.x0 + 22, lot.z0 + 22, 0xc94d3f); umbrella(lot.x0 + 27, lot.z0 + 26, 0xd9813a); }
    } else if (t === 'residential') {
      lotQuad(lot, 0, 0, 15, 15, K.GRASS, 0x8eac63);
      for (let pz = 0; pz < 3; pz++) for (let px = 0; px < 3; px++) {
        const cx = px * 5, cz = pz * 5;
        const x0 = lot.x0 + cx * CELL, z0 = lot.z0 + cz * CELL;
        if (R() < 0.12) { // garden plot
          lotQuad(lot, cx + 0.5, cz + 0.5, cx + 4.5, cz + 4.5, K.SOIL, 0x7a5a3c, Y + 0.08);
          for (let k = 0; k < 3; k++) tree(x0 + 3 + R() * 9, z0 + 3 + R() * 9, 0.8);
          continue;
        }
        const w = R() < 0.5 ? 3 : 4, d = 3;
        const rot = R() < 0.5;
        const nx = rot ? d : w, nz = rot ? w : d;
        const ox = cx + Math.floor((5 - nx) / 2), oz = cz + Math.floor((5 - nz) / 2);
        const fac = pick([FAC.cream, FAC.white, FAC.pink, FAC.yellow, FAC.blue, FAC.brick, FAC.mint, FAC.sand, FAC.salmon, FAC.lav]);
        addB(lot, ox, oz, nx, nz, R() < 0.55 ? 2 : 1,
          S(fac, pick([TRIM.white, TRIM.green, TRIM.blue, TRIM.dgray]), 5, 'gable', { roofColor: pick([ROOFS.slate, ROOFS.red, ROOFS.terra, ROOFS.brown, ROOFS.blue, ROOFS.dark]), roofAxis: nx >= nz ? 'x' : 'z' }),
          { kind: 'House', name: `${pick(FIRST)} Cottage` });
        // yard
        if (R() < 0.6) fence(x0 + 0.3, z0 + 0.3, x0 + 14.7, z0 + 0.3); else hedge(x0 + 0.3, z0 + 0.2, x0 + 14.7, z0 + 1);
        if (R() < 0.5) fence(x0 + 0.3, z0 + 0.3, x0 + 0.3, z0 + 14.7);
        gb.quad(x0 + 6, z0 + 11.5, x0 + 9, z0 + 15, Y + 0.08, K.PATH, 0xd4c3a0);
        for (let k = 0; k < 2; k++) tree(x0 + (R() < 0.5 ? 2 : 12.5) + R(), z0 + 2 + R() * 10, 0.75);
        bush(x0 + 4 + R() * 7, z0 + 12.6, 0.7);
      }
    } else if (t === 'park') {
      lotQuad(lot, 0, 0, 15, 15, K.GRASS, 0x86a85c);
      const cx = lot.x0 + 22.5, cz = lot.z0 + 22.5;
      gb.rquad(cx, cz, 3, 64, Math.PI / 4, Y + 0.08, K.PATH, 0xd6c6a2);
      gb.rquad(cx, cz, 3, 64, -Math.PI / 4, Y + 0.12, K.PATH, 0xd6c6a2);
      gb.disc(cx + 8, cz - 8, 7, Y + 0.16, K.WATER, 0x5a93b8);
      gb.ring(cx + 8, cz - 8, 7, 7.5, BLOCK_Y, BLOCK_Y + 0.25, K.PLAZA, 0xcfc5b2);
      for (let k = 0; k < 34; k++) {
        const x = lot.x0 + 2 + R() * 41, z = lot.z0 + 2 + R() * 41;
        if (Math.hypot(x - cx - 8, z - cz + 8) < 9) continue;
        if (Math.abs((x - cx) - (z - cz)) < 3 || Math.abs((x - cx) + (z - cz)) < 3) continue;
        tree(x, z, 1 + R() * 0.4, R() < 0.25 ? 'pine' : 'tree');
      }
      for (let k = 0; k < 10; k++) bush(lot.x0 + 3 + R() * 39, lot.z0 + 3 + R() * 39);
      bench(cx - 3, cz + 6, Math.PI / 4); bench(cx + 5, cz + 4, -Math.PI / 4); bench(cx - 6, cz - 3, -Math.PI / 4);
    } else if (t === 'plaza') {
      lotQuad(lot, 0, 0, 15, 15, K.PLAZA, 0xe2d6bd);
      const cx = lot.x0 + 22.5, cz = lot.z0 + 26;
      gb.ring(cx, cz, 5.2, 6, BLOCK_Y, BLOCK_Y + 0.5, K.PLAZA, 0xd8d2c4);
      gb.disc(cx, cz, 5.25, BLOCK_Y + 0.32, K.WATER, 0x63a6cf);
      st.add(new THREE.CylinderGeometry(0.7, 1.0, 1.6, 12), { color: 0xd8d2c4, pos: [cx, BLOCK_Y + 0.8, cz] });
      st.add(new THREE.CylinderGeometry(1.6, 0.6, 0.35, 14), { color: 0xd8d2c4, pos: [cx, BLOCK_Y + 1.7, cz] });
      st.add(new THREE.SphereGeometry(0.5, 10, 8), { color: 0x9fd2ee, emit: 4, pos: [cx, BLOCK_Y + 2.2, cz] });
      gb.disc(cx, cz, 13, Y + 0.04, K.PLAZA, 0xd7c8a8);
      for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2; tree(cx + Math.cos(a) * 17, cz + Math.sin(a) * 17, 0.85); }
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + 0.3; bench(cx + Math.cos(a) * 9.5, cz + Math.sin(a) * 9.5, -a + Math.PI / 2); }
      for (let k = 0; k < 6; k++) umbrella(lot.x0 + 6 + (k % 3) * 4.5, lot.z0 + 38 + Math.floor(k / 3) * 4, k % 2 ? 0xc94d3f : 0xe08a3c);
      addB(lot, 2, 0, 11, 3, 3, S(FAC.cream, TRIM.white, 1, 'gable', { roofColor: ROOFS.green, roofAxis: 'x' }), { kind: 'Town Hall', name: 'Town Hall' });
      addB(lot, 11, 12, 3, 3, 1, S(FAC.white, TRIM.red, 0, 'flat', { shop: true }), { kind: 'Kiosk', name: nameOf('Kiosk'), noProps: true });
    } else if (t === 'civic') {
      lotQuad(lot, 0, 0, 15, 15, K.GRASS, 0x8aa961);
      addB(lot, 2, 2, 11, 7, 3, S(FAC.white, TRIM.cream, 1, 'gable', { roofColor: ROOFS.green, roofAxis: 'x' }), { kind: 'Museum', name: nameOf('Museum') });
      addB(lot, 6, 9, 3, 2, 2, S(FAC.white, TRIM.cream, 1, 'gable', { roofColor: ROOFS.green, roofAxis: 'z' }), { kind: 'Portico', name: 'Museum Portico' });
      lotQuad(lot, 6, 11, 9, 15, K.PLAZA, 0xddd2bc, Y + 0.08);
      for (let k = 0; k < 8; k++) { tree(lot.x0 + 3 + k * 5.5, lot.z0 + 41, 0.8, 'pine'); }
      for (let k = 0; k < 6; k++) bush(lot.x0 + 4 + R() * 12, lot.z0 + 34 + R() * 4);
    } else if (t === 'commercial') {
      lotQuad(lot, 0, 0, 15, 15, K.GRASS, grassC);
      addB(lot, 1, 1, 10, 6, 2, S(pick([FAC.white, FAC.gray, FAC.sand]), pick([TRIM.red, TRIM.navy, TRIM.orange]), 2, 'flat', { shop: true }), { kind: 'Supermarket', name: nameOf('Mart') });
      parking(lot, 0, 8, 15, 15, true);
      addB(lot, 12, 1, 3, 5, 3, S(FAC.terra, TRIM.white, 3, 'gable', { roofColor: ROOFS.slate, roofAxis: 'z' }), { kind: 'Pub', name: `The ${pick(FIRST)} Arms` });
    }
  }

  // ================= OUTSKIRTS =================
  const ON = [], OL = [], ATT = []; // path nodes, links, nodes to tie into the city sidewalks
  const node = (x, z) => { ON.push({ x, z }); return ON.length - 1; };
  const link = (a, b) => OL.push([a, b]);
  const PAD = 0x8eac63;
  const pad = (x0, z0, x1, z1, col = PAD) => {
    gb.box(x0, z0, x1, z1, -0.4, BLOCK_Y, K.GRASS, col, K.CURB, 0x7d8f58);
    game.rubble.setBaseRect(x0, z0, x1, z1, BLOCK_Y);
  };
  // a building at world position with its front door facing (fx, fz)
  const place = (x0, z0, nx, nz, floors, style, kind, name, door) => {
    const b = addB({ x0, z0 }, 0, 0, nx, nz, floors, style, { kind, name });
    b.doorHint = door; b.rural = true;
    return b;
  };
  const houseStyle = () => {
    const fac = pick([FAC.cream, FAC.white, FAC.pink, FAC.yellow, FAC.blue, FAC.brick, FAC.mint, FAC.sand, FAC.salmon, FAC.lav]);
    return (axis) => S(fac, pick([TRIM.white, TRIM.green, TRIM.blue, TRIM.dgray]), 5, 'gable', { roofColor: pick([ROOFS.slate, ROOFS.red, ROOFS.terra, ROOFS.brown, ROOFS.blue, ROOFS.dark]), roofAxis: axis });
  };
  // a house on a plot beside an arm; side = -1/+1, plot starts at distance s along the road
  const plotHouse = (a, s, side, len, depth, kind, chain) => {
    const off0 = HALF_ROAD + 4, off1 = off0 + depth;
    const p0 = armPt(a, s, side * off0), p1 = armPt(a, s + len, side * off1);
    const x0 = Math.min(p0.x, p1.x), x1 = Math.max(p0.x, p1.x), z0 = Math.min(p0.z, p1.z), z1 = Math.max(p0.z, p1.z);
    if (inZone((x0 + x1) / 2, (z0 + z1) / 2) && kind !== 'Village') return null;
    pad(x0, z0, x1, z1);
    // house footprint near the road
    const along = a.ax === 'z' ? 'z' : 'x';
    const w = 3 + (R() < 0.5 ? 1 : 0), d = 3;
    const nx = along === 'x' ? w : d, nz = along === 'x' ? d : w;
    const mid = armPt(a, s + len / 2, side * (off0 + 4 + d * CELL / 2));
    const bx0 = Math.round((mid.x - (nx * CELL) / 2) * 2) / 2, bz0 = Math.round((mid.z - (nz * CELL) / 2) * 2) / 2;
    const door = armPt(a, s + len / 2, side * (off0 + 3.6));
    const b = place(bx0, bz0, nx, nz, R() < 0.6 ? 2 : 1, houseStyle()(along), kind === 'Village' ? 'House' : 'House', kind === 'Village' ? `${pick(FIRST)} Cottage` : `${pick(FIRST)} House`, door);
    // garden: fence along the road, trees and a vegetable patch at the back
    const f0 = armPt(a, s + 0.5, side * (off0 + 0.4)), f1 = armPt(a, s + len - 0.5, side * (off0 + 0.4));
    if (R() < 0.6) fence(f0.x, f0.z, f1.x, f1.z); else hedge(Math.min(f0.x, f1.x), Math.min(f0.z, f1.z), Math.max(f0.x, f1.x) + (a.ax === 'z' ? 0.8 : 0), Math.max(f0.z, f1.z) + (a.ax === 'x' ? 0.8 : 0));
    for (let k = 0; k < 2; k++) { const t = armPt(a, s + 3 + R() * (len - 6), side * (off1 - 3 - R() * 6)); tree(t.x, t.z, 0.8); }
    if (R() < 0.35) { const q0 = armPt(a, s + 3, side * (off1 - 2)), q1 = armPt(a, s + len * 0.6, side * (off1 - 8)); gb.quad(Math.min(q0.x, q1.x), Math.min(q0.z, q1.z), Math.max(q0.x, q1.x), Math.max(q0.z, q1.z), BLOCK_Y + 0.04, K.SOIL, 0x7a5a3c); }
    if (chain) { const dn = node(door.x, door.z); link(dn, chain(s + len / 2, side)); }
    return b;
  };

  for (let ai = 0; ai < ARMS.length; ai++) {
    const a = ARMS[ai];
    // road-side paths: a chain of nodes on each shoulder, crossing every few nodes
    const STEP = 28, chainIdx = { [-1]: [], [1]: [] }, sAt = [];
    for (let s = E0 + 8; s < WORLD_HALF - 10; s += STEP) {
      sAt.push(s);
      for (const side of [-1, 1]) { const p = armPt(a, s, side * (HALF_ROAD - 1.2)); chainIdx[side].push(node(p.x, p.z)); }
    }
    for (const side of [-1, 1]) for (let k = 1; k < chainIdx[side].length; k++) link(chainIdx[side][k - 1], chainIdx[side][k]);
    for (let k = 0; k < sAt.length; k += 3) link(chainIdx[-1][k], chainIdx[1][k]);
    ATT.push(chainIdx[-1][0], chainIdx[1][0]);
    const chain = (s, side) => chainIdx[side][Math.max(0, Math.min(sAt.length - 1, Math.round((s - E0 - 8) / STEP)))];
    a.chain = chain;
    // suburbs: detached houses on both sides close to the city
    for (const side of [-1, 1]) for (let s = E0 + 14; s < E0 + 150; s += 27 + R() * 4) if (R() < 0.85) plotHouse(a, s, side, 26, 30, 'Suburb', chain);
  }

  // villages: a tight cluster of cottages, a church, a store, a pub
  VILLAGES.forEach((v, vi) => {
    const a = ARMS[v.arm];
    for (const side of [-1, 1]) for (let s = v.s - 80; s < v.s + 80; s += 20) {
      if (s + 19 > v.s - 13 && s < v.s + 13) continue;
      plotHouse(a, s, side, 19, 24, 'Village', a.chain);
    }
    // centre: church on one side, store + pub on the other
    const along = a.ax === 'z' ? 'z' : 'x';
    const c0 = armPt(a, v.s - 9, -(HALF_ROAD + 5)), c1 = armPt(a, v.s + 9, -(HALF_ROAD + 30));
    pad(Math.min(c0.x, c1.x), Math.min(c0.z, c1.z), Math.max(c0.x, c1.x), Math.max(c0.z, c1.z), 0xb9b29e);
    const cm = armPt(a, v.s, -(HALF_ROAD + 17));
    const cnx = along === 'x' ? 4 : 6, cnz = along === 'x' ? 6 : 4;
    place(cm.x - cnx * 1.5, cm.z - cnz * 1.5, cnx, cnz, 3, S(FAC.gray, TRIM.white, 1, 'gable', { roofColor: ROOFS.slate, roofAxis: along === 'x' ? 'z' : 'x' }), 'Church', `St. ${pick(FIRST)}'s Church`, armPt(a, v.s, -(HALF_ROAD + 7)));
    const t0 = armPt(a, v.s - 12, HALF_ROAD + 5), t1 = armPt(a, v.s + 12, HALF_ROAD + 26);
    pad(Math.min(t0.x, t1.x), Math.min(t0.z, t1.z), Math.max(t0.x, t1.x), Math.max(t0.z, t1.z), 0xc9c4b9);
    const sm = armPt(a, v.s - 4, HALF_ROAD + 13), pm = armPt(a, v.s + 6.5, HALF_ROAD + 13);
    place(sm.x - 6, sm.z - 6, 4, 4, 1, S(FAC.cream, TRIM.red, 0, 'flat', { shop: true }), 'Grocery', `${pick(FIRST)} Village Store`, armPt(a, v.s - 4, HALF_ROAD + 6));
    place(pm.x - 4.5, pm.z - 4.5, 3, 3, 2, S(FAC.terra, TRIM.white, 3, 'gable', { roofColor: ROOFS.slate, roofAxis: along }), vi === 1 ? 'Pharmacy' : 'Pub', vi === 1 ? `${pick(FIRST)} Chemist` : `The ${pick(FIRST)} Inn`, armPt(a, v.s + 6.5, HALF_ROAD + 6));
    for (const d of [c0, t0]) { const n0 = node(d.x, d.z); link(n0, a.chain(v.s, d === c0 ? -1 : 1)); }
    const cd = armPt(a, v.s, -(HALF_ROAD + 7)); link(node(cd.x, cd.z), a.chain(v.s, -1));
    const sd = armPt(a, v.s - 4, HALF_ROAD + 6); link(node(sd.x, sd.z), a.chain(v.s, 1));
  });

  // farms: farmhouse, big red barn, fields, a track to the road
  FARMS.forEach((f) => {
    const a = ARMS[f.arm], side = Math.sign(f.o);
    const yard = armPt(a, f.s, f.o);
    pad(yard.x - 24, yard.z - 24, yard.x + 24, yard.z + 24, 0xa79a74);
    const along = a.ax === 'z' ? 'z' : 'x';
    const hs = houseStyle();
    place(yard.x - 18, yard.z - 18, 4, 3, 2, hs(along), 'Farmhouse', `${pick(FIRST)} Farm`, { x: yard.x - 12, z: yard.z - 7.5 });
    place(yard.x + 2, yard.z - 2, 6, 5, 2, S(0xa8362a, TRIM.white, 4, 'gable', { roofColor: ROOFS.dark, roofAxis: 'x' }), 'Barn', `${pick(FIRST)} Barn`, { x: yard.x + 11, z: yard.z - 2.5 });
    // track
    const t0 = armPt(a, f.s - 2, side * (HALF_ROAD)), t1 = armPt(a, f.s + 2, f.o - side * 24);
    gb.quad(Math.min(t0.x, t1.x), Math.min(t0.z, t1.z), Math.max(t0.x, t1.x), Math.max(t0.z, t1.z), -0.3, K.PATH, 0xc9b48a);
    // crops around the yard
    for (let k = 0; k < 4; k++) {
      const ang = k * Math.PI / 2 + 0.4, fx = yard.x + Math.cos(ang) * 62, fz = yard.z + Math.sin(ang) * 62;
      if (!nearArm(fx, fz, 30)) gb.rquad(fx, fz, 55, 45, ang * 0.2, -0.2, K.FIELD, pick([0xd6c070, 0xa7c46c, 0xb59a62, 0x9dbb5f]));
    }
    const tn = node(t1.x, t1.z), hn = node(yard.x - 12, yard.z - 7.5), bn = node(yard.x + 11, yard.z - 2.5);
    link(tn, a.chain(f.s, side)); link(tn, hn); link(tn, bn);
    for (let k = 0; k < 5; k++) tree(yard.x - 22 + R() * 6, yard.z + 8 + R() * 14, 1);
  });

  // prison: walled compound with an armoury
  {
    const a = ARMS[PRISON.arm], c = armPt(a, PRISON.s, -62);
    const x0 = c.x - 48, x1 = c.x + 48, z0 = c.z - 42, z1 = c.z + 42;
    pad(x0, z0, x1, z1, 0xb4b0a6);
    const wall = (ax0, az0, ax1, az1) => st.add(BOX, { color: 0x9c9a94, pos: [(ax0 + ax1) / 2, BLOCK_Y + 2.5, (az0 + az1) / 2], scale: [Math.max(0.6, ax1 - ax0), 5, Math.max(0.6, az1 - az0)] });
    wall(x0, z0, x1, z0 + 0.6); wall(x0, z0, x0 + 0.6, z1); wall(x1 - 0.6, z0, x1, z1);
    wall(x0, z1 - 0.6, c.x - 6, z1); wall(c.x + 6, z1 - 0.6, x1, z1); // gate facing the road (+z side)
    for (const [tx, tz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) st.add(BOX, { color: 0x85837e, pos: [tx, BLOCK_Y + 4.5, tz], scale: [3, 9, 3] });
    const grey = S(FAC.gray, TRIM.dgray, 2, 'flat');
    place(c.x - 40, c.z - 36, 12, 4, 3, grey, 'Prison Block', 'Cell Block A', { x: c.x - 22, z: c.z - 23.4 });
    place(c.x + 4, c.z - 36, 12, 4, 3, grey, 'Prison Block', 'Cell Block B', { x: c.x + 22, z: c.z - 23.4 });
    place(c.x - 9, c.z + 10, 6, 5, 2, S(FAC.sand, TRIM.navy, 2, 'flat'), 'Prison', `${pick(FIRST)} State Prison`, { x: c.x, z: c.z + 25.5 });
    const gn = node(c.x, z1 + 2), yn = node(c.x, c.z + 26);
    link(gn, a.chain(PRISON.s, -1)); link(gn, yn);
    gb.quad(c.x - 5, z1 - 1, c.x + 5, a.c - HALF_ROAD, -0.3, K.PATH, 0xc9b48a);
    for (const dx of [-22, 22]) link(node(c.x + dx, c.z - 22.5), yn);
  }

  // the lake: open water, a sandy shore, a boathouse with a jetty
  {
    const { x: lx, z: lz, r } = LAKE;
    gb.disc(lx, lz, r + 9, -0.37, K.SAND, 0xd9c99a, 40);
    gb.disc(lx + 30, lz + 40, r * 0.7 + 9, -0.37, K.SAND, 0xd9c99a, 32);
    gb.disc(lx, lz, r, -0.33, K.WATER, 0x4f86ad, 40);
    gb.disc(lx + 30, lz + 40, r * 0.7, -0.33, K.WATER, 0x4f86ad, 32);
    const hx = lx, hz = lz - r - 16;
    pad(hx - 10, hz - 8, hx + 10, hz + 8, 0xb9a77f);
    place(hx - 6, hz - 4.5, 4, 3, 1, S(0x8a6a4a, TRIM.white, 4, 'gable', { roofColor: ROOFS.green, roofAxis: 'x' }), 'Boathouse', `${pick(FIRST)} Boathouse`, { x: hx, z: hz - 5 });
    for (let k = 0; k < 14; k++) st.add(BOX, { color: 0x8a6a4a, pos: [hx + 7, -0.05, hz + 8 + k * 2.2], scale: [2.4, 0.2, 2] });
    // track to the east road (z = L(6))
    gb.quad(hx - 2, L(6) + HALF_ROAD, hx + 2, hz - 8, -0.3, K.PATH, 0xc9b48a);
    const a = ARMS.find((q) => q.ax === 'x' && q.c === L(6) && q.dir === 1);
    const b0 = node(hx, hz - 6), b1 = node(hx, L(6) + HALF_ROAD + 4);
    link(b0, b1); link(b1, a.chain(hx, 1));
    for (let k = 0; k < 60; k++) {
      const ang = R() * Math.PI * 2, d = r + 14 + R() * 30;
      const tx = lx + Math.cos(ang) * d, tz = lz + Math.sin(ang) * d;
      if (Math.abs(tz - L(6)) > 14 && Math.abs(tx - hx) > 12) tree(tx, tz, 1, R() < 0.4 ? 'pine' : 'tree');
    }
  }
  game.outskirts = { nodes: ON, links: OL, attach: ATT, lake: LAKE };

  // ================= SPECIAL BUILDINGS IN TOWN =================
  {
    const city = bs.list.filter((b) => !b.rural);
    const take = (filter, n) => { const out = []; const c = city.filter(filter); while (out.length < n && c.length) out.push(c.splice(Math.floor(R() * c.length), 1)[0]); return out; };
    for (const b of take((b) => (b.type === 'Apartment Slab' || b.type === 'Office Tower') && b.ny >= 5, 1)) { b.type = 'Hospital'; b.name = `${pick(FIRST)} General Hospital`; }
    for (const b of take((b) => b.type === 'Apartments' && b.ny >= 3 && b.ny <= 7, 1)) { b.type = 'Police Station'; b.name = `${pick(FIRST)} Police Station`; }
    for (const b of take((b) => ['Shop', 'Shops', 'Café', 'Kiosk'].includes(b.type), 3)) { b.type = 'Pharmacy'; b.name = `${pick(FIRST)} Pharmacy`; }
    for (const b of city) if (b.type === 'Shop' || b.type === 'Shops') b.type = 'Grocery';
  }

  game.blocks = blocks;
  game.parkedSpots = parked;
  const ground = gb.build();
  return ground;
}
