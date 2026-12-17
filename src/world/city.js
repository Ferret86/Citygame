import * as THREE from 'three';
import { NB, L, HALF_ROAD, SIDEWALK, BLOCK_Y, CELL, FLOOR_H, CITY_HALF, STOP_DIST, WORLD_HALF } from '../config.js';
import { GroundBuilder, K } from './ground.js';
import { mulberry32 } from '../util/rng.js';
import { BOX } from '../util/geometry.js';
import { buildOutskirts } from './outskirts.js';
import { blockType, canalRow } from './cities.js';
import { shapeWater } from './outskirts.js';

export const FAC = {
  // muted building materials: limestone, render, concrete, brick (keys kept from the old pastel set)
  cream: 0xd9ccb0, white: 0xdedbd3, gray: 0xaeaca6, pink: 0xc9a294, yellow: 0xd2bd8f, blue: 0xa3acb3, sand: 0xc4ab88,
  brick: 0x8e4a3a, dbrick: 0x6a3a2f, terra: 0xa8644b, mint: 0xb3bcaa, ochre: 0xbf9560, salmon: 0xc58f78, lav: 0xb4adb5,
};
const ROOFS = { slate: 0x4a4f57, red: 0x7d3f31, terra: 0x985442, blue: 0x56606a, brown: 0x564538, green: 0x667d6c, dark: 0x3d3f43 };
const TRIM = { white: 0xe6e2d8, cream: 0xd8ccb2, dgray: 0x4a4c50, green: 0x4f6b52, blue: 0x4d6274, red: 0xa04538, navy: 0x36485f, orange: 0xb87a4a };

const FIRST = ['Maple', 'Linden', 'Harbor', 'Juniper', 'Rosewood', 'Elm', 'Willow', 'Cedar', 'Aster', 'Beacon', 'Clover', 'Orchard', 'Sparrow', 'Marigold', 'Hazel', 'Foxglove', 'Primrose', 'Bramble', 'Kestrel', 'Laurel'];

export function generateCity(game, seed = 7, plan = { cx: 0.5, cz: 0.5, canal: null, works: -1, wob: 0 }) {
  const R = mulberry32(seed);
  const D = mulberry32((seed ^ 0x2c1b3c6d) >>> 0); // decoration only: keeps the layout stream unchanged
  shapeWater(plan.wob);
  const gb = new GroundBuilder();
  const bs = game.buildings, props = game.props, st = props.statics;
  // remember solid static boxes (hedges, walls, sheds) so that cars driving off-road go round them
  const barriers = [], stAdd = st.add.bind(st);
  st.add = (geo, o = {}) => {
    if (geo === BOX && o.pos && o.scale) {
      const [sx, sy, sz] = o.scale, y0 = o.pos[1] - sy / 2, y1 = o.pos[1] + sy / 2;
      if (y1 > 0.75 && y0 < 0.6 && sy > 0.5) barriers.push([o.pos[0], o.pos[2], sx, sz, o.rot ? o.rot[1] : 0]);
    }
    return stAdd(geo, o);
  };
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

  // ---------------- the city's own ground (the outskirts are built in outskirts.js)
  const E0 = CITY_HALF + HALF_ROAD;
  // (the old countryside generator used the city's random stream here; burn the same
  //  numbers so the city itself keeps exactly the layout it always had)
  {
    const LAKE = { x: 440, z: 345, r: 100 }, zones = [{ x: LAKE.x, z: LAKE.z, r: LAKE.r + 25 }];
    const ARMS = [];
    for (const k of [2, 6]) for (const dir of [-1, 1]) { ARMS.push({ ax: 'z', c: L(k), dir }); ARMS.push({ ax: 'x', c: L(k), dir }); }
    const armPt = (a, s, o) => (a.ax === 'z' ? { x: a.c + o, z: a.dir * s } : { x: a.dir * s, z: a.c + o });
    for (const v of [{ arm: 0, s: 640 }, { arm: 3, s: 650 }, { arm: 6, s: 620 }]) { const p = armPt(ARMS[v.arm], v.s, 0); zones.push({ x: p.x, z: p.z, r: 90 }); }
    for (const f of [{ arm: 1, s: 470, o: -70 }, { arm: 2, s: 520, o: -75 }, { arm: 4, s: 560, o: 80 }, { arm: 5, s: 430, o: -70 }, { arm: 7, s: 700, o: 75 }, { arm: 0, s: 480, o: 80 }]) { const p = armPt(ARMS[f.arm], f.s, f.o); zones.push({ x: p.x, z: p.z, r: 45 }); }
    { const p = armPt(ARMS[5], 600, -60); zones.push({ x: p.x, z: p.z, r: 75 }); }
    const inZone = (x, z, pad = 0) => zones.some((q) => Math.hypot(x - q.x, z - q.z) < q.r + pad);
    const nearArm = (x, z, d) => ARMS.some((a) => (a.ax === 'z' ? Math.abs(x - a.c) < d && Math.sign(z) === a.dir && Math.abs(z) > E0 : Math.abs(z - a.c) < d && Math.sign(x) === a.dir && Math.abs(x) > E0));
    for (let n = 0; n < 70; n++) {
      const a = R() * Math.PI * 2, d = CITY_HALF + 60 + R() * 520;
      const cx = Math.cos(a) * d, cz = Math.sin(a) * d;
      if (Math.abs(cx) < CITY_HALF + 40 && Math.abs(cz) < CITY_HALF + 40) continue;
      const w = 40 + R() * 90, h = 40 + R() * 90, rr = Math.hypot(w, h) / 2;
      if (inZone(cx, cz, rr + 10) || nearArm(cx, cz, rr + 45)) continue;
      R(); R();
    }
    for (let n = 0; n < 900; n++) {
      const a = R() * Math.PI * 2, d = CITY_HALF + 40 + Math.pow(R(), 0.7) * 600;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (Math.abs(x) < E0 + 12 && Math.abs(z) < E0 + 12) continue;
      let nearRoad = false;
      for (const k of [2, 6]) if (Math.abs(x - L(k)) < 10 || Math.abs(z - L(k)) < 10) nearRoad = true;
      if (nearRoad || inZone(x, z, 10) || nearArm(x, z, 50)) continue;
      const cl = 1 + (R() * 5) | 0;
      for (let c = 0; c < cl; c++) { R(); R(); R(); R(); R(); }
    }
  }
  gb.quad(-E0, -E0, E0, E0, 0, K.ASPHALT, 0x55585e);
  game.rubble.setBaseRect(-E0, -E0, E0, E0, 0);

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
  const ci = plan.cx * NB - 0.5, cj = plan.cz * NB - 0.5;
  const plazaAt = [Math.floor(ci) + (R() < 0.5 ? 0 : 1), Math.floor(cj) + (R() < 0.5 ? 0 : 1)];
  { // the square is never on the canal
    const k = canalRow(plan, NB), a = plan.canal && plan.canal.ax === 'x' ? 1 : 0;
    if (plazaAt[a] === k) plazaAt[a] += plazaAt[a] + 1 < NB - 1 ? 1 : -1;
  }
  let parks = 0, civics = 0, commercials = 0;
  for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
    const n = { parks, civics, commercials };
    const t = i === plazaAt[0] && j === plazaAt[1] ? 'plaza' : blockType(plan, NB, i, j, R(), n);
    ({ parks, civics, commercials } = n);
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
    // roofscape detail from the decoration stream: vents, AC rows, tanks, skylights, antennas
    const cell = () => [Math.floor(D() * nx), Math.floor(D() * nz)];
    const m = Math.min(10, 2 + Math.floor(nx * nz / 5)) + Math.floor(D() * 3);
    for (let k = 0; k < m; k++) {
      const [ix, iz] = cell(), r = D(), ox = 0.5 + D() * 2, oz = 0.5 + D() * 2;
      if (r < 0.3) pr.push({ ix, iz, ox, oz, w: 0.22, h: 0.9 + D() * 0.8, d: 0.22, color: 0x7d8186, win: 4 }); // vent pipe
      else if (r < 0.5) { // row of small AC units
        const c = D() < 0.5 ? 0xb5b7b9 : 0x8f9396;
        for (let q = 0; q < 2 + Math.floor(D() * 2); q++) pr.push({ ix, iz, ox: 0.4 + q * 0.95, oz, w: 0.8, h: 0.6, d: 0.7, color: c, win: 4 });
      } else if (r < 0.62 && floors >= 4) { // water tank on legs
        pr.push({ ix, iz, ox: 1.5, oz: 1.5, w: 1.9, h: 0.5, d: 1.9, color: 0x4a4038, win: 4 });
        pr.push({ ix, iz, ox: 1.5, oz: 1.5, w: 1.6, h: 2.2, d: 1.6, color: 0x7a5e44, win: 4, lift: 0.5 });
      } else if (r < 0.78) pr.push({ ix, iz, ox: 1.5, oz: 1.5, w: 1.4 + D() * 0.8, h: 0.28, d: 1.2, color: 0x2e3a46, win: 4 }); // skylight / solar
      else if (r < 0.88) pr.push({ ix, iz, ox: 1.2, oz: 1.6, w: 1.2, h: 0.7, d: 0.8, color: 0x6e7175, win: 4 }); // hatch / fan box
      else pr.push({ ix, iz, ox, oz, w: 0.08, h: 2.5 + D() * 2.5, d: 0.08, color: 0x55585c, win: 4 }); // antenna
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
    if (style.roof === 'gable' && nx * nz > 4 && D() < 0.5) {
      const ix = Math.floor(D() * nx), iz = Math.floor(D() * nz);
      props.push({ ix, iz, ox: 0.6 + D() * 1.8, oz: 0.6 + D() * 1.8, w: 0.7, h: 3.2, d: 0.6, color: D() < 0.5 ? FAC.dbrick : FAC.brick, win: 4 });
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

  // a perimeter of narrow row houses with pitched roofs along the runs given
  const rowHouses = (lot, runs) => {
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
      // small street furniture (own random stream, so the city layout stays the same)
      const at = (kind, a, off, rot = sd.rot) => {
        const f = sd.fixed + (sd.fixed < (sd.ax === 'x' ? (bz0 + bz1) / 2 : (bx0 + bx1) / 2) ? off : -off);
        if (sd.ax === 'x') props.add(kind, a, BLOCK_Y, f, rot); else props.add(kind, f, BLOCK_Y, a, rot);
      };
      const dense = t === 'downtown' || t === 'mixed' || t === 'midrise' || t === 'plaza';
      if (t !== 'park' && t !== 'industrial') {
        for (let a = sd.a0 + 9; a < sd.a1 - 8; a += 17) if (D() < (dense ? 0.55 : 0.25)) at('bin', a + 1.1, -0.1);
        if (D() < 0.5) at('hydrant', sd.a0 + 12.5 + Math.floor(D() * 2) * 17, -0.2);
        if (D() < (dense ? 0.6 : 0.3)) at('sign', D() < 0.5 ? sd.a0 + 5.5 : sd.a1 - 5.5, -0.25, sd.rot + (D() < 0.5 ? 0 : Math.PI / 2));
        if (dense && D() < 0.18) at('postbox', sd.a0 + 22 + Math.floor(D() * 2) * 17, 0.6, sd.rot + Math.PI);
      }
      if (dense && D() < 0.6) for (const a of [sd.a0 + 2.4, sd.a0 + 3.6, sd.a1 - 2.4, sd.a1 - 3.6]) at('bollard', a, -0.25);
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
      rowHouses(lot, [
        { a0: 0, len: 15, fixed: 0, dir: 'x' }, { a0: 0, len: 15, fixed: 11, dir: 'x' },
        { a0: 4, len: 7, fixed: 0, dir: 'z' }, { a0: 4, len: 7, fixed: 11, dir: 'z' },
      ]);
      // courtyard gardens
      lotQuad(lot, 4, 4, 11, 11, K.GRASS, 0x92b06a, Y + 0.04);
      lotQuad(lot, 5, 5, 7, 10, K.SOIL, 0x7a5a3c, Y + 0.12);
      for (let k = 0; k < 6; k++) tree(lot.x0 + (8 + R() * 2.5) * CELL, lot.z0 + (4.6 + R() * 5.8) * CELL, 0.9);
      if (R() < 0.6) { umbrella(lot.x0 + 22, lot.z0 + 22, 0xc94d3f); umbrella(lot.x0 + 27, lot.z0 + 26, 0xd9813a); }
    } else if (t === 'canal') {
      // the canal: water between stone quays, a towpath each side, a row of narrow houses facing it, a footbridge
      const alongX = plan.canal.ax === 'x';
      lotQuad(lot, 0, 0, 15, 15, K.GRASS, grassC);
      rowHouses(lot, alongX ? [{ a0: 0, len: 15, fixed: 0, dir: 'x' }, { a0: 0, len: 15, fixed: 11, dir: 'x' }] : [{ a0: 0, len: 15, fixed: 0, dir: 'z' }, { a0: 0, len: 15, fixed: 11, dir: 'z' }]);
      const A0 = alongX ? bx0 : bz0, A1 = alongX ? bx1 : bz1, o = alongX ? lot.z0 : lot.x0;
      const W0 = o + 5 * CELL + 1.5, W1 = o + 10 * CELL - 1.5; // the water, 12 m wide
      const QA = (a0, w0, a1, w1, y, k, col) => (alongX ? gb.quad(a0, w0, a1, w1, y, k, col) : gb.quad(w0, a0, w1, a1, y, k, col));
      QA(A0 + SIDEWALK, o + 4 * CELL, A1 - SIDEWALK, o + 11 * CELL, Y + 0.04, K.PATH, 0xcdbb98);      // towpaths
      QA(A0 + SIDEWALK, W0, A1 - SIDEWALK, W1, Y + 0.08, K.WATER, 0x3f7598);
      QA(A0 - 0.2, W0, A0 + SIDEWALK, W1, BLOCK_Y + 0.06, K.WATER, 0x355f7c);                         // under the pavement at either end
      QA(A1 - SIDEWALK, W0, A1 + 0.2, W1, BLOCK_Y + 0.06, K.WATER, 0x355f7c);
      const qbox = (a, w, la, lw, h, col) => st.add(BOX, { color: col, pos: alongX ? [a, BLOCK_Y + h / 2, w] : [w, BLOCK_Y + h / 2, a], scale: alongX ? [la, h, lw] : [lw, h, la] });
      const mid = (A0 + A1) / 2, len = A1 - A0 - 2 * SIDEWALK;
      for (const w of [W0 - 0.3, W1 + 0.3]) qbox(mid, w, len, 0.6, 0.45, 0xa7a197);                // quay edges
      // the pavement crosses each end on a low bridge: a parapet either side of it
      for (const a of [A0 + 0.4, A0 + SIDEWALK - 0.2, A1 - SIDEWALK + 0.2, A1 - 0.4]) qbox(a, (W0 + W1) / 2, 0.4, W1 - W0 + 1.2, 1.0, 0x9c9a94);
      const fb = mid + (R() - 0.5) * 12;
      qbox(fb, (W0 + W1) / 2, 2.6, W1 - W0 + 2, 0.35, 0x8a6a4a); qbox(fb - 1.2, (W0 + W1) / 2, 0.12, W1 - W0 + 2, 1.1, 0x5c4a3a); qbox(fb + 1.2, (W0 + W1) / 2, 0.12, W1 - W0 + 2, 1.1, 0x5c4a3a);
      for (let a = A0 + SIDEWALK + 4; a < A1 - SIDEWALK - 3; a += 7) for (const w of [o + 4 * CELL + 1, o + 11 * CELL - 1]) { if (Math.abs(a - fb) < 3) continue; if (alongX) tree(a, w, 0.8); else tree(w, a, 0.8); }
      if (R() < 0.7) { const a = A0 + SIDEWALK + 6 + R() * (len - 14); qbox(a, (W0 + W1) / 2 + (R() < 0.5 ? -3 : 3), 9, 2.2, 0.7, pick([0x3d5f45, 0x8a3a2c, 0x34507a])); }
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
    } else if (t === 'works') {
      // a mill town's works: a long shed, a brick works hall with its chimney, a yard of lorries and pallets
      lotQuad(lot, 0, 0, 15, 15, K.PARKING, 0x77797c);
      const hor = R() < 0.5;
      const shed = S(pick([FAC.gray, FAC.sand, FAC.white]), pick([TRIM.dgray, TRIM.blue, TRIM.red]), 3, 'gable', { roofColor: pick([ROOFS.blue, ROOFS.dark, ROOFS.slate]), roofAxis: hor ? 'x' : 'z' });
      if (hor) addB(lot, 0, 0, 15, 5, 2, shed, { kind: 'Warehouse', name: nameOf('Warehouse') });
      else addB(lot, 0, 0, 5, 15, 2, shed, { kind: 'Warehouse', name: nameOf('Warehouse') });
      const hx = hor ? 1 : 7, hz = hor ? 7 : 1;
      const hall = addB(lot, hx, hz, 7, 6, 3 + Math.floor(R() * 2), S(pick([FAC.brick, FAC.dbrick]), TRIM.white, 3, 'flat'), { kind: 'Works', name: nameOf('Works'), props: [{ ix: 1, iz: 1, ox: 1.2, oz: 1.2, w: 1.6, h: 9, d: 1.6, color: FAC.dbrick, win: 4 }] });
      void hall;
      const yx = hor ? 9 : 7, yz = hor ? 7 : 8;
      for (let k = 0; k < 6; k++) st.add(BOX, { color: pick([0xa0783c, 0x8c6a3a, 0x6b6e73]), pos: [lot.x0 + (yx + 0.5 + R() * 4.5) * CELL, BLOCK_Y + 0.5, lot.z0 + (yz + 0.5 + R() * (hor ? 3.5 : 5.5)) * CELL], scale: [1.4, 1, 1.4], rot: [0, R() * 0.6, 0] });
      addB(lot, hor ? 12 : 13, hor ? 12 : 13, hor ? 3 : 2, hor ? 3 : 2, 1, S(FAC.white, TRIM.dgray, 0, 'flat'), { kind: 'Shop', name: nameOf('Canteen') });
    }
  }

  // ================= OUTSKIRTS =================
  game.outskirts = buildOutskirts({ game, gb, props, seed, addB, S, FAC, TRIM, ROOFS, FIRST, parked });

  // ================= SPECIAL BUILDINGS IN TOWN =================
  {
    const city = bs.list.filter((b) => !b.rural);
    const take = (filter, n) => { const out = []; const c = city.filter(filter); while (out.length < n && c.length) out.push(c.splice(Math.floor(R() * c.length), 1)[0]); return out; };
    // every city has its hospital and its stations: a low town gives them the nearest it has
    const SPECIAL = ['Hospital', 'Police Station', 'Fire Station'];
    const takeOr = (n, ...filters) => { for (const f of filters) { const out = take((b) => !SPECIAL.includes(b.type) && f(b), n); if (out.length) return out; } return []; };
    const central = (b) => Math.max(Math.abs(b.min.x + b.max.x), Math.abs(b.min.z + b.max.z)) < 500;
    for (const b of takeOr(1, (b) => (b.type === 'Apartment Slab' || b.type === 'Office Tower') && b.ny >= 5, (b) => b.ny >= 3 && b.nx * b.nz >= 20 && central(b), (b) => b.ny >= 2 && central(b))) { b.type = 'Hospital'; b.name = `${pick(FIRST)} General Hospital`; }
    for (const b of takeOr(1, (b) => b.type === 'Apartments' && b.ny >= 3 && b.ny <= 7, (b) => ['Townhouse', 'Apartments'].includes(b.type) && b.ny >= 2 && central(b))) { b.type = 'Police Station'; b.name = `${pick(FIRST)} Police Station`; }
    for (const b of takeOr(1, (b) => b.type === 'Apartments' && b.ny >= 2 && b.ny <= 4 && central(b), (b) => ['Townhouse', 'Apartments', 'Warehouse'].includes(b.type) && b.ny >= 2 && central(b))) { b.type = 'Fire Station'; b.name = `${pick(FIRST)} Fire Station`; }
    for (const b of take((b) => ['Shop', 'Shops', 'Café', 'Kiosk'].includes(b.type), 3)) { b.type = 'Pharmacy'; b.name = `${pick(FIRST)} Pharmacy`; }
    for (const b of city) if (b.type === 'Shop' || b.type === 'Shops') b.type = 'Grocery';
  }

  game.blocks = blocks;
  game.parkedSpots = parked;
  st.add = stAdd;
  const T = game.terrain = gb.raster(WORLD_HALF, 2);
  T.solid = new Uint8Array(T.n * T.n);
  for (const [x, z, sx, sz, r] of barriers) {
    const cs = Math.cos(r), sn = Math.sin(r);
    for (let u = -sx / 2; u <= sx / 2 + 0.01; u += Math.min(0.7, sx)) for (let v = -sz / 2; v <= sz / 2 + 0.01; v += Math.min(0.7, sz)) {
      const px = x + u * cs + v * sn, pz = z - u * sn + v * cs;
      const i = Math.floor((px + T.half) / T.res), j = Math.floor((pz + T.half) / T.res);
      if (i >= 0 && j >= 0 && i < T.n && j < T.n) T.solid[i + j * T.n] = 1;
    }
  }
  const ground = gb.build();
  return ground;
}
