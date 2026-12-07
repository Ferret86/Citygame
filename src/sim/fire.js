import * as THREE from 'three';
import { WORLD_HALF, CELL } from '../config.js';
import { K } from '../world/ground.js';
import { SITES } from '../world/outskirts.js';
import { rand } from '../util/rng.js';

const GR = 4;                                    // ground fire cell (m)
const GN = Math.ceil((WORLD_HALF * 2) / GR);
const FLAM = new Float32Array(16);               // how well each kind of ground burns
FLAM[K.GRASS] = 0.55; FLAM[K.FIELD] = 1; FLAM[K.HEDGE] = 0.9; FLAM[K.SOIL] = 0.2; FLAM[K.SAND] = 0.05;
const SEASON = [0.6, 1, 0.8, 0.25];
const RESIDENTIAL = /House|Cottage|Farm|Row|Villa|Bungalow|Barn|Inn|Church|Store|Shop/i;
const _v = new THREE.Vector3();

/**
 * Fire: buildings burn floor by floor (soot stays on the facade for good,
 * burnt-out floors may give way), fire jumps to neighbouring houses, cars burn
 * and their tanks go up, dry grass, crops and hedges carry a grass fire with
 * the wind, trees burn to charcoal. Fuel stores (petrol stations, the army fuel
 * dump, the power station's oil tanks) explode when fire or a blast reaches them.
 * Rain and snow put fires out; storms bring lightning.
 */
export class Fire {
  constructor(game) {
    this.game = game;
    this.gState = new Uint8Array(GN * GN);       // 0 unburnt, 1 burning, 2 burnt / can't burn
    this.gT = new Float32Array(GN * GN);
    this.reset();
  }

  reset() {
    const G = this.game;
    this.gState.fill(0); this.gT.fill(0);
    this.ground = [];          // burning ground cells
    this.pieces = [];          // burning building pieces
    this.cars = [];            // burning cars (and wrecks)
    this.trees = [];           // burning trees
    this.later = [];           // delayed blasts
    this.acc = 0; this.emitAcc = 0;
    this.wind = rand() * Math.PI * 2; this.windS = 0.6;
    this.lightT = 30 + rand() * 40;
    this.hazards = null;
    this.bolt && (this.bolt.visible = false);
    if (G.buildings.list.length && !this.near) this.prepare();
    for (const b of G.buildings.list) { b.fireN = 0; b.fireEvac = false; }
    if (G.scars) G.scars.reset();
  }

  /** neighbouring buildings (fire jumps across small gaps) and roofs above each top-floor cell */
  prepare() {
    const L = this.game.buildings.list;
    this.near = new Map(); this.roofOf = new Map();
    for (const a of L) {
      const n = [];
      for (const b of L) {
        if (a === b) continue;
        const gx = Math.max(0, b.min.x - a.max.x, a.min.x - b.max.x), gz = Math.max(0, b.min.z - a.max.z, a.min.z - b.max.z);
        if (gx < 7 && gz < 7) n.push(b);
      }
      this.near.set(a, n);
      for (const p of a.pieces) if (p.kind === 1 && p.supports) for (const id of p.supports) {
        if (!this.roofOf.has(id)) this.roofOf.set(id, []);
        this.roofOf.get(id).push(p);
      }
    }
  }

  /** fuel stores that explode */
  buildHazards() {
    const G = this.game, T = G.traffic, M = G.military, C = SITES.camp;
    const H = [];
    for (const st of T.stations || []) {
      T.station(st);
      const b = st.b; if (!b) continue;
      const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
      H.push({ name: `${b.name} station`, x, z, y: 1.5, b, litres: () => T.station(st), spend: () => { b.sv.fuel = 0; } });
    }
    H.push({ name: 'army fuel dump', x: C.x1 - 8, z: C.z1 - 18, y: 1, litres: () => (M && M.camp && M.camp.stage >= 3 ? M.camp.fuel : 0), spend: () => { M.camp.fuel = 0; } });
    for (const [x, z] of [[-730, -320], [-730, -340]]) { const h = { name: 'oil tank at the power station', x, z, y: 5, L: 2500 }; h.litres = () => h.L; h.spend = () => { h.L = 0; }; H.push(h); }
    for (const h of H) { h.heat = 0; h.used = false; }
    this.hazards = H;
  }

  get dryness() {
    const C = this.game.climate;
    if (!C) return 0.7;
    let d = SEASON[C.season] * Math.min(1.3, 0.6 + (C.dry || 0) * 0.25) * (1 - 0.8 * (C.wet || 0));
    if (C.cover > 0.3) d *= 0.1;
    if (C.rain > 0.15) d *= 0.15;
    return Math.max(0, Math.min(1.3, d));
  }

  // ------------------------------------------------------------ ignition
  /** the incendiary tool */
  incendiary(p) {
    const G = this.game;
    G.fx.explosion(_v.set(p.x, p.y + 0.5, p.z), 2.2);
    G.audio.explosion(1.5, G.camDist(p));
    this.ignitePoint(p.x, p.y, p.z, 7, 1, true);
    this.groundFire(p.x, p.z, 6, true);
    G.scars.ash(p.x, p.z, 4, 0.7);
  }

  /** a blast sets fire to what it doesn't blow away */
  onExplosion(point, radius, power) {
    const G = this.game;
    this.ignitePoint(point.x, point.y, point.z, radius * 1.4, Math.min(0.7, 0.2 + radius / 30));
    this.groundFire(point.x, point.z, radius * 0.8, false);
    G.scars.ash(point.x, point.z, radius * 1.6, Math.min(1, 0.5 + radius / 20));
    G.structs.scorch(point.x, point.y, point.z, radius * 1.5, 0.5);
    if (!this.hazards) this.buildHazards();
    for (const h of this.hazards) {
      if (h.used) continue;
      const d = Math.hypot(h.x - point.x, h.z - point.z);
      if (d < radius * 1.25 + 5) this.detonate(h, 0.3 + rand() * 1.2);
    }
  }

  ignitePoint(x, y, z, r, k, force = false) {
    const G = this.game, B = G.buildings;
    let n = 0;
    for (const b of B.list) {
      if (b.intact === 0 || x < b.min.x - r || x > b.max.x + r || z < b.min.z - r || z > b.max.z + r || y > b.max.y + r) continue;
      for (const p of b.pieces) {
        if (p.state !== 0 || p.fire || p.kind === 2) continue;
        const d = p.center.distanceTo(_v.set(x, y, z));
        if (d < r && (force || rand() < k * (1 - d / r))) { this.ignitePiece(p, force ? 0.5 : 0.25); if (++n > 10) return; }
      }
    }
    for (const c of G.traffic.cars.concat(G.traffic.parked)) {
      if (Math.abs(c.x - x) < r && Math.abs(c.z - z) < r && Math.hypot(c.x - x, c.z - z) < r && (force || rand() < k)) this.igniteCar(c);
    }
    G.props.query(x, z, r, (p) => { if (p.kind !== 'lamp' && (force || rand() < k)) this.igniteTree(p); });
  }

  ignitePiece(p, heat = 0.25) {
    if (p.state !== 0 || p.fire || this.pieces.length > 1400) return false;
    const b = p.b;
    const wood = RESIDENTIAL.test(b.type || '') || (b.ny <= 2);
    p.fire = { heat, fuel: (wood ? 30 : 50) + rand() * 35, fuel0: 0, wood, t: 0 };
    p.fire.fuel0 = p.fire.fuel;
    b.fireN = (b.fireN || 0) + 1;
    const G = this.game, now = G.fire ? this.clock || 0 : 0;
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    this.reports = (this.reports || []).filter((r) => now - r.t < 90);
    if (b.fireN === 1 && G.ui && G.started && !this.reports.some((r) => Math.hypot(r.x - cx, r.z - cz) < 120)) {
      this.reports.push({ x: cx, z: cz, t: now });
      G.ui.radio('fire', `Fire reported: ${b.name}${b.ny > 4 ? `, ${b.ny} floors` : ''}`);
    }
    this.pieces.push(p);
    return true;
  }

  /**
   * Water on the fire around (x, y, z): firefighters' hoses. k is how much heat a
   * burning floor loses; returns how many burning things were hit.
   */
  douse(x, y, z, r, k) {
    let n = 0;
    for (const p of this.pieces) {
      const c = p.center;
      if (Math.abs(c.x - x) > r || Math.abs(c.z - z) > r || Math.abs(c.y - y) > r + 2) continue;
      p.fire.heat -= k; n++;
      // a soaked floor doesn't catch again straight away
      if (p.fire.heat < 0.06) p.fire.fuel = Math.min(p.fire.fuel, p.fire.fuel0 * 0.6);
    }
    for (const kk of this.ground) {
      const [cx, cz] = this.cellXZ(kk);
      if (Math.abs(cx - x) < r && Math.abs(cz - z) < r && rand() < k * 3) { this.gT[kk] = 0; n++; }
    }
    for (const e of this.cars) {
      const q = e.c || e.body.pos;
      if (Math.abs(q.x - x) < r && Math.abs(q.z - z) < r && rand() < k * 2) { e.fuel = 0; e.t = Math.min(e.t, 0.5); n++; }
    }
    for (const p of this.trees) if (Math.abs(p.x - x) < r && Math.abs(p.z - z) < r) { p.burning -= k * 30; n++; }
    return n;
  }

  igniteCar(c) {
    if (!c.alive || c.burning || this.cars.length > 120) return;
    const T = this.game.traffic;
    c.burning = 8 + rand() * 16;
    if (!c.parked && !c.abandoned) {
      T.abandon(c);
      if (!c.prio) this.game.peds.placeHuman(c.x + Math.cos(c.heading) * 2.5, c.z - Math.sin(c.heading) * 2.5);
    }
    this.cars.push({ c, t: c.burning, fuel: c.fuel || 0 });
  }
  /** a wreck from a blast keeps burning where it comes to rest; with fuel left the tank may go up */
  onWreck(c, body) {
    if (this.cars.length > 120) return;
    this.cars.push({ body, t: 8 + rand() * 18, fuel: (c.fuel || 0) * (rand() < 0.4 ? 1 : 0), wreck: true });
  }

  igniteTree(p) {
    if (!p.alive || p.burning || p.burnt || this.trees.length > 600) return;
    p.burning = 10 + rand() * 14;
    this.trees.push(p);
  }

  groundFire(x, z, r, force) {
    const T = this.game.terrain;
    const D = this.dryness;
    for (let dz = -r; dz <= r; dz += GR) for (let dx = -r; dx <= r; dx += GR) {
      if (dx * dx + dz * dz > r * r) continue;
      const k = this.gIdx(x + dx, z + dz);
      if (k < 0 || this.gState[k]) continue;
      const f = this.flam(k);
      if (f > 0 && (force || rand() < f * Math.max(0.15, D))) this.igniteCell(k);
    }
  }
  gIdx(x, z) {
    const i = Math.floor((x + WORLD_HALF) / GR), j = Math.floor((z + WORLD_HALF) / GR);
    return i < 0 || j < 0 || i >= GN || j >= GN ? -1 : i + j * GN;
  }
  cellXZ(k) { return [(k % GN + 0.5) * GR - WORLD_HALF, (Math.floor(k / GN) + 0.5) * GR - WORLD_HALF]; }
  flam(k) {
    const T = this.game.terrain; if (!T) return 0;
    const [x, z] = this.cellXZ(k);
    const i = Math.floor((x + T.half) / T.res), j = Math.floor((z + T.half) / T.res);
    if (i < 0 || j < 0 || i >= T.n || j >= T.n) return 0;
    if (this.game.scars.craterAt(x, z) > 0.3) return 0;
    return FLAM[T.kind[i + j * T.n]] || 0;
  }
  igniteCell(k) {
    if (this.gState[k] || this.ground.length > 1800) return;
    this.gState[k] = 1; this.gT[k] = 6 + rand() * 7;
    this.ground.push(k);
    const [x, z] = this.cellXZ(k);
    this.game.scars.glow(x, z, GR * 0.8, 0.9);
  }

  /** fuel store blows up after a moment */
  detonate(h, delay) {
    if (h.used) return;
    h.used = true;
    this.later.push({ t: delay, fn: () => {
      const L = h.litres(), G = this.game;
      if (L < 30) { this.ignitePoint(h.x, 1, h.z, 8, 0.8); return; }
      const r = Math.min(26, 5 + Math.sqrt(L) * 0.25);
      h.spend();
      G.ui.radio('fire', `The ${h.name} explodes`, true, 'boom');
      G.explode(new THREE.Vector3(h.x, h.y, h.z), r, 16 + r * 0.7);
      this.groundFire(h.x, h.z, r * 1.3, true);
      for (let k = 0; k < 4; k++) G.fx.fireAt(new THREE.Vector3(h.x + (rand() - 0.5) * r, 0.3, h.z + (rand() - 0.5) * r), 40 + rand() * 50, 1.4);
    } });
  }

  /** a storm: now and then lightning strikes something tall */
  lightning() {
    const G = this.game, cam = G.rig.target;
    const near = rand() < 0.6;
    const x = near ? cam.x + (rand() - 0.5) * 500 : (rand() - 0.5) * WORLD_HALF * 1.8;
    const z = near ? cam.z + (rand() - 0.5) * 500 : (rand() - 0.5) * WORLD_HALF * 1.8;
    // the tallest thing around takes the hit
    let best = null, by = 0;
    for (const b of G.buildings.list) {
      if (b.intact === 0 || Math.abs(b.min.x - x) > 80 || Math.abs(b.min.z - z) > 80) continue;
      if (b.max.y > by) { by = b.max.y; best = b; }
    }
    let tx = x, ty = 0, tz = z;
    if (best && by > 8) {
      const tops = best.pieces.filter((p) => p.state === 0 && p.kind !== 2).sort((a, b) => b.center.y - a.center.y);
      const p = tops[0];
      if (p) { tx = p.center.x; ty = p.center.y + 1.6; tz = p.center.z; if (rand() < 0.55) this.ignitePiece(p, 0.4); }
    } else {
      let tree = null;
      G.props.query(x, z, 40, (p) => { if (!tree && p.kind !== 'lamp') tree = p; });
      if (tree) { tx = tree.x; tz = tree.z; ty = 6; this.igniteTree(tree); }
      else this.groundFire(x, z, 4, false);
    }
    this.strike(tx, ty, tz);
    if (G.started && rand() < 0.5) G.ui.radio('weather', best && by > 8 ? `Lightning strike on ${best.name}` : 'Lightning strike out in the fields');
  }
  strike(x, y, z) {
    const G = this.game;
    if (!this.bolt) {
      const pts = new Float32Array(3 * 14);
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      this.bolt = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(6, 6, 8), toneMapped: false, transparent: true }));
      this.bolt.frustumCulled = false; this.bolt.layers.set(1);
      G.scene.add(this.bolt);
    }
    const a = this.bolt.geometry.attributes.position;
    let px = x + (rand() - 0.5) * 60, pz = z + (rand() - 0.5) * 60;
    for (let i = 0; i < 14; i++) {
      const t = i / 13, yy = y + (1 - t) * 420;
      const jx = i === 13 ? x : px + (x - px) * t + (rand() - 0.5) * 14, jz = i === 13 ? z : pz + (z - pz) * t + (rand() - 0.5) * 14;
      a.setXYZ(i, jx, yy, jz);
    }
    a.needsUpdate = true;
    this.bolt.visible = true; this.boltT = 0.18;
    G.flash = Math.min(0.7, G.flash + 0.45);
    G.fx.flash(new THREE.Vector3(x, y, z), 3000, 500);
    G.audio.explosion(4, G.camDist({ x, z }) + 250);
  }

  // ------------------------------------------------------------ simulation
  update(dt) {
    const G = this.game;
    this.clock = (this.clock || 0) + dt;
    if (this.boltT !== undefined && (this.boltT -= dt) <= 0 && this.bolt) this.bolt.visible = false;
    for (let i = this.later.length - 1; i >= 0; i--) { const l = this.later[i]; if ((l.t -= dt) <= 0) { this.later.splice(i, 1); l.fn(); } }
    // storms bring lightning
    if (G.climate && G.climate.front === 'storm' && (this.lightT -= dt) <= 0) { this.lightT = 20 + rand() * 50; this.lightning(); }
    this.wind += (rand() - 0.5) * dt * 0.05;
    this.windS = G.climate && G.climate.front === 'storm' ? 1.4 : 0.6;
    this.emit(dt);
    this.acc += dt;
    if (this.acc < 0.25) return;
    const step = this.acc; this.acc = 0;
    if (!this.hazards) this.buildHazards();
    const C = G.climate, wet = C ? Math.min(1, C.rain + C.snow * 0.5) : 0;
    this.stepPieces(step, wet);
    this.stepGround(step);
    this.stepCars(step);
    this.stepTrees(step, wet);
    this.stepHazards(step);
    G.scars.update(step);
  }

  stepPieces(step, wet) {
    const G = this.game, B = G.buildings, A = B.aLife;
    let dirty = false;
    const wx = Math.sin(this.wind), wz = Math.cos(this.wind);
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i], f = p.fire, b = p.b;
      if (p.state !== 0) { this.endPiece(i, p, false); dirty = true; continue; }
      f.t += step;
      f.heat = Math.min(1, f.heat + step * 0.07);
      if (wet > 0.15) f.heat -= step * 0.05 * wet;
      if (f.heat < 0.06) { this.endPiece(i, p, false); dirty = true; continue; }
      f.fuel -= step * (0.3 + f.heat);
      const soot = 0.15 + 0.85 * (1 - Math.max(0, f.fuel) / f.fuel0);
      if (soot > p.dmg + 0.04) B.setDamage(p, soot);
      if (p.kind === 0 && Math.abs(A.getZ(p.inst) - f.heat) > 0.05) { A.setZ(p.inst, f.heat); dirty = true; }
      if (f.fuel <= 0) {
        // burnt out: the floor may give way, now and then a gas line goes up
        this.endPiece(i, p, true); dirty = true;
        if (p.kind === 1 || rand() < (f.wood ? 0.5 : 0.18)) { B.destroyPiece(p, _v.copy(p.center).setY(p.center.y + 2), 1.2, rand() < 0.6); B.markDirty(b); }
        if (f.wood && p.kind === 0 && rand() < 0.035) G.explode(p.center.clone(), 3.5, 9);
        continue;
      }
      // spread inside the building: mostly upwards
      if (rand() < step * 0.07 * f.heat) {
        if (p.kind === 0) {
          const r = rand();
          let ix = p.ix, iy = p.iy, iz = p.iz;
          if (r < 0.45) iy++; else if (r < 0.6) iy--; else if (r < 0.7) ix++; else if (r < 0.8) ix--; else if (r < 0.9) iz++; else iz--;
          if (ix >= 0 && iz >= 0 && iy >= 0 && ix < b.nx && iz < b.nz && iy < b.ny) {
            const id = b.cells[ix + b.nx * (iz + b.nz * iy)];
            if (id >= 0) this.ignitePiece(B.pieces[id]);
            else if (iy > p.iy) { const roofs = this.roofOf.get(p.id); if (roofs) for (const q of roofs) this.ignitePiece(q); }
          }
        }
      }
      // across to the house next door, out into the garden, onto cars parked by the wall
      if (p.kind === 0 && (p.style[3] & 51) && rand() < step * 0.02 * f.heat) {
        const near = this.near.get(b);
        if (near && near.length) {
          const o = near[(rand() * near.length) | 0];
          const dx = (o.min.x + o.max.x) / 2 - p.center.x, dz = (o.min.z + o.max.z) / 2 - p.center.z;
          const dl = Math.hypot(dx, dz) || 1;
          if (rand() < 0.4 + 0.6 * Math.max(0, (dx * wx + dz * wz) / dl)) this.igniteNearest(o, p.center);
        }
        if (p.iy === 0) {
          this.groundFire(p.center.x + (rand() - 0.5) * 10, p.center.z + (rand() - 0.5) * 10, 3, false);
          for (const c of G.traffic.parked) if (Math.abs(c.x - p.center.x) < 6 && Math.abs(c.z - p.center.z) < 6 && rand() < 0.3) this.igniteCar(c);
        }
      }
    }
    if (dirty) A.needsUpdate = true;
    // people inside get out, everyone around keeps clear
    if ((this.evacT = (this.evacT || 0) - step) <= 0) {
      this.evacT = 2;
      const seen = new Set();
      for (const p of this.pieces) {
        const b = p.b;
        if (seen.has(b)) continue; seen.add(b);
        const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
        G.addIncident(cx, cz, 30 + b.fireN * 2, Math.min(1, 0.3 + b.fireN * 0.05), 6);
        if (!b.fireEvac && b.fireN >= 2 && b.sv) { b.fireEvac = true; G.peds.abandon(b); }
        G.peds.burn(cx, cz, Math.max(b.max.x - b.min.x, b.max.z - b.min.z) * 0.5, 2);
      }
    }
  }
  igniteNearest(o, c) {
    const B = this.game.buildings;
    let best = null, bd = 1e9;
    for (const q of o.pieces) {
      if (q.state !== 0 || q.fire || q.kind === 2) continue;
      const d = q.center.distanceToSquared(c);
      if (d < bd) { bd = d; best = q; }
    }
    if (best && bd < 14 * 14) this.ignitePiece(best);
  }
  endPiece(i, p, burnt) {
    this.pieces.splice(i, 1);
    const B = this.game.buildings;
    if (p.kind === 0) B.aLife.setZ(p.inst, 0);
    if (burnt) B.setDamage(p, 1);
    p.fire = null;
    p.b.fireN = Math.max(0, p.b.fireN - 1);
    if (p.b.fireN === 0 && p.b.fireEvac) p.b.fireEvac = false;
  }

  stepGround(step) {
    const G = this.game, S = G.scars, st = this.gState, D = this.dryness;
    const wx = Math.sin(this.wind), wz = Math.cos(this.wind);
    const wetKill = G.climate && G.climate.rain > 0.2;
    for (let n = this.ground.length - 1; n >= 0; n--) {
      const k = this.ground[n];
      this.gT[k] -= step * (wetKill ? 4 : 1);
      const [x, z] = this.cellXZ(k);
      if (this.gT[k] <= 0) {
        st[k] = 2; this.ground.splice(n, 1);
        S.glow(x, z, GR * 0.8, 0); S.ash(x, z, GR * 0.85, 0.85);
        continue;
      }
      const i = k % GN, j = (k / GN) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= GN || jj >= GN) continue;
        const q = ii + jj * GN;
        if (st[q]) continue;
        const f = this.flam(q);
        if (f <= 0) { st[q] = 2; continue; }
        const wf = Math.max(0.25, 1 + this.windS * 1.6 * (di * wx + dj * wz) / Math.hypot(di, dj));
        if (rand() < f * D * 0.16 * step * wf / (di && dj ? 1.4 : 1)) this.igniteCell(q);
      }
      // trees, hedges and houses in the way
      if (rand() < step * 0.5) {
        G.props.query(x, z, GR, (p) => { if (p.kind !== 'lamp' && rand() < 0.5) this.igniteTree(p); });
        if (rand() < 0.25) G.peds.burn(x, z, GR, 2);
        const b = G.buildings.buildingAt(x + (rand() - 0.5) * 8, z + (rand() - 0.5) * 8);
        if (b && b.intact && rand() < 0.12) this.igniteNearest(b, _v.set(x, 1.5, z));
        for (const c of G.traffic.parked) if (Math.abs(c.x - x) < GR && Math.abs(c.z - z) < GR && rand() < 0.3) this.igniteCar(c);
      }
    }
  }

  stepCars(step) {
    const G = this.game;
    for (let n = this.cars.length - 1; n >= 0; n--) {
      const e = this.cars[n];
      e.t -= step;
      const c = e.c, pos = e.body ? e.body.pos : c;
      if (c && !c.alive) { this.cars.splice(n, 1); continue; } // blown up in the meantime
      if (c && e.t < 6) { const k = Math.max(0.15, e.t / 6); c.t.tint.setXYZ(c.idx, c.color.r * k * 0.4 + 0.03, c.color.g * k * 0.4 + 0.03, c.color.b * k * 0.4 + 0.03); c.t.tint.needsUpdate = true; }
      if (e.t > 0) continue;
      this.cars.splice(n, 1);
      if (c) c.burning = 0;
      const ammo = c && c.mil && c.mil.cargo ? c.mil.cargo.ammo : 0;
      if (e.fuel > 4 && rand() < (e.wreck ? 0.5 : 0.8)) {
        const r = Math.min(7, 2.6 + e.fuel / 14 + ammo / 400);
        G.explode(new THREE.Vector3(pos.x, (pos.y || 0) + 0.8, pos.z), r, 8 + r);
      } else {
        if (c) { c.burnt = true; c.fuel = 0; }
        G.scars.ash(pos.x, pos.z, 3, 0.7);
      }
      if (c && c.alive) { c.t.tint.setXYZ(c.idx, 0.07, 0.065, 0.06); c.t.tint.needsUpdate = true; }
    }
  }

  stepTrees(step, wet) {
    const G = this.game;
    for (let n = this.trees.length - 1; n >= 0; n--) {
      const p = this.trees[n];
      p.burning -= step * (1 + wet * 3);
      if (rand() < step * 0.1) { const k = this.gIdx(p.x, p.z); if (k >= 0 && !this.gState[k] && this.flam(k) > 0) this.igniteCell(k); }
      // crowns light the next tree
      if (rand() < step * 0.12 * this.dryness) G.props.query(p.x + Math.sin(this.wind) * 4, p.z + Math.cos(this.wind) * 4, 6, (q) => { if (q !== p && q.kind !== 'lamp' && rand() < 0.4) this.igniteTree(q); });
      if (p.burning > 0 && p.alive) continue;
      this.trees.splice(n, 1);
      p.burning = 0; p.burnt = true;
      if (p.t.tint) { p.t.tint.setXYZ(p.idx, 0.09, 0.08, 0.07); p.t.tint.needsUpdate = true; }
      G.scars.ash(p.x, p.z, 3.5, 0.8);
      if (p.alive && rand() < 0.3) G.props.knock(p, _v.set(p.x + rand() - 0.5, 0, p.z + rand() - 0.5), 2);
    }
  }

  stepHazards(step) {
    for (const h of this.hazards) {
      if (h.used) continue;
      let hot = h.b && h.b.fireN > 0;
      if (!hot) { const k = this.gIdx(h.x, h.z); for (let d = -2; d <= 2 && !hot; d++) for (let e = -2; e <= 2 && !hot; e++) { const q = k + d + e * GN; if (q >= 0 && this.gState[q] === 1) hot = true; } }
      if (!hot) for (const e of this.cars) { const c = e.c || e.body.pos; if (Math.abs(c.x - h.x) < 10 && Math.abs(c.z - h.z) < 10) { hot = true; break; } }
      h.heat = hot ? h.heat + step : Math.max(0, h.heat - step * 0.5);
      if (h.heat > 8 + rand() * 30) this.detonate(h, 0);
    }
  }

  // ------------------------------------------------------------ flames and smoke
  emit(dt) {
    const G = this.game, cam = G.rig.target, F = G.fx;
    const R = 520;
    this.emitAcc = Math.min(3, this.emitAcc + dt * 60);
    let budget = Math.floor(this.emitAcc);
    if (budget <= 0) return;
    this.emitAcc -= budget;
    const flame = (x, y, z, s, up = 3) => F.fire.emit(x, y, z, (rand() - 0.5) * 0.8 + Math.sin(this.wind) * 0.6, up + rand() * 3, (rand() - 0.5) * 0.8 + Math.cos(this.wind) * 0.6,
      0.6 + rand() * 0.6, s * 1.4, s * 0.35, [2.6, 1.3, 0.35, 1], [1.2, 0.2, 0.02, 0], 1, 3);
    const smoke = (x, y, z, s, g = 0.1) => F.smoke.emit(x, y, z, Math.sin(this.wind) * 1.6 + (rand() - 0.5), 3 + rand() * 2.5, Math.cos(this.wind) * 1.6 + (rand() - 0.5),
      9 + rand() * 7, s * 1.5, s * 7, [g, g, g, 0.75], [g * 2.2, g * 2.2, g * 2.2, 0], 0.3, 1.1);
    const pick = (arr) => arr[(rand() * arr.length) | 0];
    const total = this.pieces.length + this.ground.length + this.cars.length + this.trees.length;
    if (!total) return;
    for (let k = 0; k < budget * 3 && budget > 0; k++) {
      const r = rand() * total;
      if (r < this.pieces.length) {
        const p = pick(this.pieces);
        if (Math.abs(p.center.x - cam.x) > R || Math.abs(p.center.z - cam.z) > R) continue;
        const f = p.fire, m = p.kind === 0 ? p.style[3] : 4;
        // flames lick out of a window on an outside wall, or through the roof
        const sides = [];
        if (m & 1) sides.push([1, 0]); if (m & 2) sides.push([-1, 0]); if (m & 16) sides.push([0, 1]); if (m & 32) sides.push([0, -1]);
        const h = p.kind === 0 ? p.size.y * 0.5 : 0.5;
        if (sides.length && rand() < 0.75) {
          const [sx, sz] = pick(sides);
          const x = p.center.x + sx * (CELL * 0.5 + 0.1) + (sz ? (rand() - 0.5) * CELL * 0.7 : 0);
          const z = p.center.z + sz * (CELL * 0.5 + 0.1) + (sx ? (rand() - 0.5) * CELL * 0.7 : 0);
          flame(x + sx * 0.4, p.center.y - h * 0.2 + rand() * h * 0.5, z + sz * 0.4, 0.6 + f.heat * 0.9, 2);
        } else if (m & 4) flame(p.center.x + (rand() - 0.5) * CELL, p.center.y + h, p.center.z + (rand() - 0.5) * CELL, 0.8 + f.heat * 1.2, 4);
        if (rand() < 0.35) smoke(p.center.x, p.center.y + h + 1, p.center.z, 1 + f.heat * 1.5, 0.06 + rand() * 0.06);
        budget--;
      } else if (r < this.pieces.length + this.ground.length) {
        const k = pick(this.ground), [x, z] = this.cellXZ(k);
        if (Math.abs(x - cam.x) > R || Math.abs(z - cam.z) > R) continue;
        flame(x + (rand() - 0.5) * GR, 0.1, z + (rand() - 0.5) * GR, 0.7, 1.5);
        if (rand() < 0.3) smoke(x, 1.5, z, 1.2, 0.22 + rand() * 0.1);
        budget--;
      } else if (r < this.pieces.length + this.ground.length + this.cars.length) {
        const e = pick(this.cars), pos = e.body ? e.body.pos : e.c;
        if (Math.abs(pos.x - cam.x) > R || Math.abs(pos.z - cam.z) > R) continue;
        flame(pos.x + (rand() - 0.5) * 2, (pos.y || 0) + 1.2, pos.z + (rand() - 0.5) * 2, 0.9, 3);
        if (rand() < 0.5) smoke(pos.x, (pos.y || 0) + 2.5, pos.z, 1, 0.05);
        budget--;
      } else {
        const p = pick(this.trees);
        if (Math.abs(p.x - cam.x) > R || Math.abs(p.z - cam.z) > R) continue;
        flame(p.x + (rand() - 0.5) * 2.5, p.y + 2.5 + rand() * 3 * p.scale, p.z + (rand() - 0.5) * 2.5, 1, 3);
        if (rand() < 0.3) smoke(p.x, p.y + 6, p.z, 1, 0.12);
        budget--;
      }
    }
  }

  get burning() { return this.pieces.length + this.ground.length + this.cars.length + this.trees.length; }
}
