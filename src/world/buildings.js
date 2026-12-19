import * as THREE from 'three';
import { CELL, FLOOR_H, BLOCK_Y } from '../config.js';
import { makeBlockMaterial, makeRoofMaterial, makePrismGeometry } from './buildingMaterials.js';
import { DirtyRanges } from '../util/geometry.js';
import { Body } from '../sim/physics.js';
import { rand } from '../util/rng.js';

const FRAG_POOL = 7000;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const _c = new THREE.Color();
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const OCT = [];
for (let x = -1; x <= 1; x += 2) for (let y = -1; y <= 1; y += 2) for (let z = -1; z <= 1; z += 2) OCT.push([x * 0.25, y * 0.25, z * 0.25]);

/**
 * All buildings of the city. Every building is a grid of storey-sized cells
 * plus roof segments and rooftop props; every piece is destructible and can
 * turn into a physics body.
 */
export class Buildings {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.pieces = [];
    this.nBlock = 0; this.nRoof = 0;
    this.fragCursor = 0;
    this.fragOwner = [];
    this.dirtyQueue = [];
    this.stats = { totalPieces: 0, destroyed: 0 };
  }

  /** desc: {x0,z0,nx,nz,heights,style,name,type,props} */
  add(desc) {
    const { nx, nz } = desc;
    const heights = desc.heights;
    const ny = Math.max(...heights);
    const b = {
      id: this.list.length, name: desc.name, type: desc.type, x0: desc.x0, z0: desc.z0, nx, nz, ny, heights,
      style: desc.style, cells: new Int32Array(nx * ny * nz).fill(-1), pieces: [], intact: 0, total: 0,
      dirty: false, inQueue: false, min: new THREE.Vector3(), max: new THREE.Vector3(), collapsed: false,
    };
    const st = desc.style;
    const bTone = ((b.id * 0.6180339 + desc.x0 * 0.0137) % 1 + 1) % 1 * 0.4;
    const hAt = (ix, iz) => (ix < 0 || iz < 0 || ix >= nx || iz >= nz) ? 0 : heights[ix + iz * nx];
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const h = hAt(ix, iz);
      for (let iy = 0; iy < h; iy++) {
        let mask = 0;
        if (hAt(ix + 1, iz) <= iy) mask |= 1;
        if (hAt(ix - 1, iz) <= iy) mask |= 2;
        if (iy === h - 1) mask |= 4;
        if (iy === 0) mask |= 8;
        if (hAt(ix, iz + 1) <= iy) mask |= 16;
        if (hAt(ix, iz - 1) <= iy) mask |= 32;
        const p = {
          id: this.pieces.length, kind: 0, b, ix, iy, iz, inst: this.nBlock++, state: 0, dmg: 0,
          center: new THREE.Vector3(desc.x0 + (ix + 0.5) * CELL, BLOCK_Y + (iy + 0.5) * FLOOR_H, desc.z0 + (iz + 0.5) * CELL),
          size: new THREE.Vector3(CELL, FLOOR_H, CELL), rotY: 0,
          color: st.facade, color2: st.trim,
          style: [st.win, ((iy === 0 && st.shop) ? 1 : 0) + bTone, rand() * 100, mask], // y: shop flag + per-building tone 0..0.4
          supports: null,
        };
        b.cells[ix + nx * (iz + nz * iy)] = p.id;
        this.pieces.push(p); b.pieces.push(p);
      }
    }
    // gable roof segments
    if (st.roof === 'gable') {
      const along = st.roofAxis === 'x';
      const segs = along ? nx : nz, width = (along ? nz : nx) * CELL;
      const top = BLOCK_Y + heights[0] * FLOOR_H;
      const rh = st.roofH || Math.min(width * 0.42, 5.5);
      for (let k = 0; k < segs; k++) {
        const sup = [];
        const iy = heights[0] - 1;
        for (let w = 0; w < (along ? nz : nx); w++) {
          const ix = along ? k : w, iz = along ? w : k;
          const id = b.cells[ix + nx * (iz + nz * iy)];
          if (id >= 0) sup.push(id);
        }
        const cx = along ? desc.x0 + (k + 0.5) * CELL : desc.x0 + nx * CELL / 2;
        const cz = along ? desc.z0 + nz * CELL / 2 : desc.z0 + (k + 0.5) * CELL;
        const p = {
          id: this.pieces.length, kind: 1, b, inst: this.nRoof++, state: 0, dmg: 0,
          center: new THREE.Vector3(cx, top, cz),
          size: new THREE.Vector3(CELL + 0.02, rh, width + 0.7), rotY: along ? 0 : Math.PI / 2,
          color: st.roofColor, color2: st.facade, supports: sup, seed: rand() * 100,
        };
        this.pieces.push(p); b.pieces.push(p);
      }
    }
    // rooftop props (AC units, chimneys, stair houses)
    for (const pr of desc.props || []) {
      const h = hAt(pr.ix, pr.iz); if (!h) continue;
      const below = b.cells[pr.ix + nx * (pr.iz + nz * (h - 1))];
      const base = BLOCK_Y + h * FLOOR_H + (pr.lift || 0);
      const p = {
        id: this.pieces.length, kind: 2, b, inst: this.nBlock++, state: 0, dmg: 0,
        center: new THREE.Vector3(desc.x0 + pr.ix * CELL + pr.ox, base + pr.h / 2, desc.z0 + pr.iz * CELL + pr.oz),
        size: new THREE.Vector3(pr.w, pr.h, pr.d), rotY: 0,
        color: pr.color, color2: pr.color2 || pr.color, style: [pr.win ?? 4, 0, rand() * 100, 63], supports: [below],
      };
      this.pieces.push(p); b.pieces.push(p);
    }
    b.total = b.pieces.length; b.intact = b.total;
    b.min.set(desc.x0, BLOCK_Y, desc.z0);
    b.max.set(desc.x0 + nx * CELL, BLOCK_Y + ny * FLOOR_H + (st.roof === 'gable' ? 6 : 3), desc.z0 + nz * CELL);
    this.list.push(b);
    return b;
  }

  build(scene) {
    this.stats.totalPieces = this.pieces.length;
    const nB = this.nBlock + FRAG_POOL;
    this.fragStart = this.nBlock;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mk = (n, s) => new THREE.InstancedBufferAttribute(new Float32Array(n * s), s);
    this.aColor = mk(nB, 3); this.aColor2 = mk(nB, 3); this.aStyle = mk(nB, 4); this.aFrag = mk(nB, 4); this.aDmg = mk(nB, 1);
    this.aLife = mk(nB, 3); // x: has power, y: survivors inside, z: on fire
    for (let i = 0; i < nB; i++) this.aLife.setXYZ(i, 1, 0, 0);
    for (const [k, a] of Object.entries({ aColor: this.aColor, aColor2: this.aColor2, aStyle: this.aStyle, aFrag: this.aFrag, aDmg: this.aDmg, aLife: this.aLife })) geo.setAttribute(k, a);
    this.blockMesh = new THREE.InstancedMesh(geo, makeBlockMaterial(), nB);
    this.blockMesh.frustumCulled = false;
    this.blockMesh.castShadow = true; this.blockMesh.receiveShadow = true;
    this.blockMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.blockDirty = new DirtyRanges(this.blockMesh.instanceMatrix, 16, 512);

    const rgeo = makePrismGeometry();
    const nR = Math.max(1, this.nRoof);
    this.rColor = mk(nR, 3); this.rColor2 = mk(nR, 3); this.rDmg = mk(nR, 1); this.rSeed = mk(nR, 1);
    rgeo.setAttribute('aColor', this.rColor); rgeo.setAttribute('aColor2', this.rColor2);
    rgeo.setAttribute('aDmg', this.rDmg); rgeo.setAttribute('aSeed', this.rSeed);
    this.roofMesh = new THREE.InstancedMesh(rgeo, makeRoofMaterial(), nR);
    this.roofMesh.frustumCulled = false;
    this.roofMesh.castShadow = true; this.roofMesh.receiveShadow = true;
    this.roofMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.roofDirty = new DirtyRanges(this.roofMesh.instanceMatrix, 16, 256);

    this.resetInstances();
    scene.add(this.blockMesh, this.roofMesh);
  }

  resetInstances() {
    _m.makeScale(0, 0, 0);
    for (let i = this.fragStart; i < this.fragStart + FRAG_POOL; i++) { this.blockMesh.setMatrixAt(i, _m); this.aFrag.setXYZW(i, 0, 0, 0, 0.5); }
    for (const p of this.pieces) {
      p.state = 0; p.dmg = 0;
      _q.setFromAxisAngle(Y_AXIS, p.rotY);
      _m.compose(p.center, _q, p.size);
      if (p.kind === 1) {
        this.roofMesh.setMatrixAt(p.inst, _m);
        _c.set(p.color); this.rColor.setXYZ(p.inst, _c.r, _c.g, _c.b);
        _c.set(p.color2); this.rColor2.setXYZ(p.inst, _c.r, _c.g, _c.b);
        this.rDmg.setX(p.inst, 0); this.rSeed.setX(p.inst, p.seed);
      } else {
        this.blockMesh.setMatrixAt(p.inst, _m);
        _c.set(p.color); this.aColor.setXYZ(p.inst, _c.r, _c.g, _c.b);
        _c.set(p.color2); this.aColor2.setXYZ(p.inst, _c.r, _c.g, _c.b);
        this.aStyle.setXYZW(p.inst, ...p.style);
        this.aFrag.setXYZW(p.inst, 0, 0, 0, 1);
        this.aDmg.setX(p.inst, 0);
        if (this.aLife) this.aLife.setZ(p.inst, 0);
      }
      p.fire = 0;
    }
    for (const b of this.list) { b.intact = b.total; b.collapsed = false; b.dirty = false; b.inQueue = false; }
    this.fragOwner = new Array(FRAG_POOL).fill(null);
    this.fragCursor = 0;
    this.dirtyQueue.length = 0;
    this.stats.destroyed = 0;
    for (const a of [this.aColor, this.aColor2, this.aStyle, this.aFrag, this.aDmg, this.aLife, this.rColor, this.rColor2, this.rDmg, this.rSeed, this.blockMesh.instanceMatrix, this.roofMesh.instanceMatrix]) {
      a.clearUpdateRanges(); a.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- queries
  buildingAt(x, z) {
    const t = this.game.tileMap; return t ? t(x, z) : null;
  }
  cellAt(b, x, y, z) {
    const ix = Math.floor((x - b.x0) / CELL), iz = Math.floor((z - b.z0) / CELL), iy = Math.floor((y - BLOCK_Y) / FLOOR_H);
    if (ix < 0 || iz < 0 || iy < 0 || ix >= b.nx || iz >= b.nz || iy >= b.ny) return null;
    const id = b.cells[ix + b.nx * (iz + b.nz * iy)];
    if (id < 0) return null;
    const p = this.pieces[id];
    return p.state === 0 ? p : null;
  }
  /** top of the highest intact cell under (x, y, z) */
  supportTop(x, y, z) {
    const b = this.buildingAt(x, z); if (!b) return null;
    const ix = Math.floor((x - b.x0) / CELL), iz = Math.floor((z - b.z0) / CELL);
    if (ix < 0 || iz < 0 || ix >= b.nx || iz >= b.nz) return null;
    let iy = Math.min(b.ny - 1, Math.floor((y - BLOCK_Y) / FLOOR_H));
    for (; iy >= 0; iy--) {
      const id = b.cells[ix + b.nx * (iz + b.nz * iy)];
      if (id >= 0 && this.pieces[id].state === 0) return { y: BLOCK_Y + (iy + 1) * FLOOR_H, piece: this.pieces[id] };
    }
    return null;
  }
  /** Ray cast against intact cells. Returns {point, piece, building, t} */
  raycast(ray, maxT = 2000) {
    let best = null;
    const o = ray.origin, d = ray.direction;
    for (const b of this.list) {
      if (b.intact === 0) continue;
      // slab test
      let t0 = 0, t1 = maxT;
      for (const ax of ['x', 'y', 'z']) {
        const inv = 1 / (d[ax] || 1e-9);
        let ta = (b.min[ax] - o[ax]) * inv, tb = (b.max[ax] - o[ax]) * inv;
        if (ta > tb) { const t = ta; ta = tb; tb = t; }
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        if (t0 > t1) break;
      }
      if (t0 > t1 || (best && t0 > best.t)) continue;
      for (let t = t0; t <= t1; t += 0.35) {
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        let p = this.cellAt(b, x, y, z);
        if (!p && y > BLOCK_Y + b.heights[0] * FLOOR_H - 0.1) p = this.roofAt(b, x, y, z);
        if (p) {
          if (!best || t < best.t) best = { t, point: new THREE.Vector3(x, y, z), piece: p, building: b };
          break;
        }
      }
    }
    return best;
  }
  roofAt(b, x, y, z) {
    if (b.style.roof !== 'gable') return null;
    for (const p of b.pieces) {
      if (p.kind !== 1 || p.state !== 0) continue;
      const dx = Math.abs(x - p.center.x), dz = Math.abs(z - p.center.z);
      const along = p.rotY === 0;
      const len = along ? dx : dz, across = along ? dz : dx;
      if (len > p.size.x / 2) continue;
      const hw = p.size.z / 2; if (across > hw) continue;
      const top = p.center.y + p.size.y * (1 - across / hw);
      if (y >= p.center.y && y <= top) return p;
    }
    return null;
  }

  // ---------------------------------------------------------------- damage
  setDamage(p, d) {
    p.dmg = Math.min(1, d);
    if (p.kind === 1) { this.rDmg.setX(p.inst, p.dmg); this.rDmg.needsUpdate = true; }
    else { this.aDmg.setX(p.inst, p.dmg); this.aDmg.needsUpdate = true; }
  }

  /** Blast: destroys pieces within radius, damages pieces further out. */
  explode(center, radius, power, opt = {}) {
    let destroyed = 0;
    const r2 = radius * 1.9;
    for (const b of this.list) {
      if (b.intact === 0) continue;
      if (center.x < b.min.x - r2 || center.x > b.max.x + r2 || center.z < b.min.z - r2 || center.z > b.max.z + r2 || center.y > b.max.y + r2) continue;
      let touched = false;
      for (const p of b.pieces) {
        if (p.state !== 0) continue;
        const d = p.center.distanceTo(center) - (p.kind === 0 ? 1.3 : 0.6);
        if (d < radius * (0.8 + 0.35 * rand())) {
          const k = 1 - Math.max(0, d) / radius;
          this.destroyPiece(p, center, power * (0.4 + 0.8 * k), opt.fragment !== false && (k > 0.25 || rand() < 0.5));
          destroyed++; touched = true;
        } else if (d < r2) {
          const k = 1 - d / r2;
          if (k > 0.05) { this.setDamage(p, p.dmg + k * (opt.scorch ?? 1)); touched = true; }
        }
      }
      if (touched) this.markDirty(b);
    }
    return destroyed;
  }

  markDirty(b) {
    b.dirty = true;
    if (!b.inQueue) { b.inQueue = true; this.dirtyQueue.push(b); }
  }

  /** Remove a piece from the structure; it becomes debris. */
  destroyPiece(p, from, strength, fragment) {
    if (p.state !== 0) return;
    p.state = 1;
    p.b.intact--;
    this.stats.destroyed++;
    this.game.onPieceDestroyed(p);
    // a collapsing storey powders the street around it
    if (this.game.scars) this.game.scars.dustAt(p.center.x, p.center.z, 7 + p.center.y * 0.25, 0.1);
    _v.copy(p.center).sub(from);
    const dist = Math.max(0.5, _v.length());
    _v.divideScalar(dist);
    if (p.kind === 0 && fragment) {
      // shatter into 8 chunks
      this.hidePiece(p);
      for (let k = 0; k < 8; k++) {
        const o = OCT[k];
        const slot = this.allocFrag();
        const i = this.fragStart + slot;
        this.aColor.copyAt(i, this.aColor, p.inst); this.aColor2.copyAt(i, this.aColor2, p.inst);
        this.aStyle.copyAt(i, this.aStyle, p.inst);
        this.aFrag.setXYZW(i, o[0], o[1], o[2], 0.5);
        this.aDmg.setX(i, Math.min(1, p.dmg + 0.25));
        const pos = new THREE.Vector3(p.center.x + o[0] * p.size.x, p.center.y + o[1] * p.size.y, p.center.z + o[2] * p.size.z);
        const dir = new THREE.Vector3(o[0], o[1], o[2]).multiplyScalar(2).add(_v).normalize();
        const sp = strength * (0.5 + rand() * 0.7);
        const body = new Body({
          mesh: this.blockMesh, idx: i, dirty: this.blockDirty, pos,
          scale: _s.set(p.size.x * 0.5, p.size.y * 0.5, p.size.z * 0.5),
          vel: dir.multiplyScalar(sp).add(new THREE.Vector3(0, strength * 0.35 * rand(), 0)),
          ang: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(strength * 0.5),
          onImpact: this.onFragImpact, onSleep: this.onSleep, kind: 'frag', ref: this,
        });
        this.fragOwner[slot] = body;
        this.game.physics.add(body);
      }
      this.markAttrs();
      this.game.fx.chips(p.center, p.color, 6, strength);
    } else {
      const mesh = p.kind === 1 ? this.roofMesh : this.blockMesh;
      const dirty = p.kind === 1 ? this.roofDirty : this.blockDirty;
      _q.setFromAxisAngle(Y_AXIS, p.rotY);
      const body = new Body({
        mesh, idx: p.inst, dirty, pos: p.center, quat: _q, scale: p.size,
        half: p.kind === 1 ? new THREE.Vector3(p.size.x / 2, p.size.y * 0.3, p.size.z * 0.4) : null,
        vel: _v.clone().multiplyScalar(strength * (0.4 + rand() * 0.6)).add(new THREE.Vector3(0, strength * 0.2 * rand(), 0)),
        ang: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(strength * 0.25),
        onImpact: this.onWholeImpact, onSleep: this.onSleep, kind: 'whole', ref: p,
      });
      body.piece = p; body.sys = this;
      this.game.physics.add(body);
    }
  }

  /** piece loses support and falls */
  dropPiece(p, delayKick = 0) {
    if (p.state !== 0) return;
    p.state = 1;
    p.b.intact--;
    this.stats.destroyed++;
    this.game.onPieceDestroyed(p, true);
    const mesh = p.kind === 1 ? this.roofMesh : this.blockMesh;
    const dirty = p.kind === 1 ? this.roofDirty : this.blockDirty;
    _q.setFromAxisAngle(Y_AXIS, p.rotY);
    const body = new Body({
      mesh, idx: p.inst, dirty, pos: p.center, quat: _q, scale: p.size,
      half: p.kind === 1 ? new THREE.Vector3(p.size.x / 2, p.size.y * 0.3, p.size.z * 0.4) : null,
      vel: new THREE.Vector3((rand() - 0.5) * 1.5 + delayKick.x || 0, -rand() * 1.5, (rand() - 0.5) * 1.5 + delayKick.z || 0),
      ang: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.6),
      onImpact: this.onWholeImpact, onSleep: this.onSleep, kind: 'whole', ref: p,
    });
    body.piece = p; body.sys = this;
    this.game.physics.add(body);
  }

  hidePiece(p) {
    _m.makeScale(0, 0, 0);
    if (p.kind === 1) { this.roofMesh.setMatrixAt(p.inst, _m); this.roofDirty.mark(p.inst); }
    else { this.blockMesh.setMatrixAt(p.inst, _m); this.blockDirty.mark(p.inst); }
  }

  allocFrag() {
    const slot = this.fragCursor;
    this.fragCursor = (this.fragCursor + 1) % FRAG_POOL;
    const old = this.fragOwner[slot];
    if (old && !old.removed) old.hide();
    return slot;
  }
  markAttrs() {
    this.aColor.needsUpdate = true; this.aColor2.needsUpdate = true; this.aStyle.needsUpdate = true;
    this.aFrag.needsUpdate = true; this.aDmg.needsUpdate = true;
  }

  // physics callbacks (called with this = undefined; use body refs)
  onWholeImpact = (body, speed, sup) => {
    const g = this.game;
    if (speed > 9) g.fx.dust(body.pos, 1.5 + Math.min(4, speed * 0.15), speed > 14 ? 3 : 1);
    g.audio.thud(speed, body.pos);
    // crush whatever intact cell we landed on
    if (sup.piece && speed > 15 && rand() < 0.45) {
      this.destroyPiece(sup.piece, body.pos, speed * 0.25, true);
      this.markDirty(sup.piece.b);
    }
    g.crushAt(body.pos, 2.2);
    // big chunks break apart on hard landing
    if (body.piece && body.piece.kind === 0 && speed > 11 && rand() < 0.55) {
      this.shatterBody(body, speed);
    }
  };
  onFragImpact = (body, speed) => {
    if (speed > 10 && rand() < 0.25) this.game.fx.dust(body.pos, 1.2, 1);
  };
  onSleep = (body) => {
    if (body.removed) return;
    const s = body.scale;
    const r = Math.max(s.x, s.z) * 0.55;
    this.game.rubble.raise(body.pos.x, body.pos.z, r, body.pos.y + Math.min(s.y, s.x) * 0.25);
    if (this.game.scars) this.game.scars.dustAt(body.pos.x, body.pos.z, r * 2.6 + 1.5, 0.12);
  };

  shatterBody(body, speed) {
    const p = body.piece;
    body.hide();
    for (let k = 0; k < 8; k++) {
      const o = OCT[k];
      const slot = this.allocFrag();
      const i = this.fragStart + slot;
      this.aColor.copyAt(i, this.aColor, p.inst); this.aColor2.copyAt(i, this.aColor2, p.inst);
      this.aStyle.copyAt(i, this.aStyle, p.inst);
      this.aFrag.setXYZW(i, o[0], o[1], o[2], 0.5);
      this.aDmg.setX(i, Math.min(1, p.dmg + 0.2));
      _v.set(o[0] * p.size.x, o[1] * p.size.y, o[2] * p.size.z).applyQuaternion(body.quat);
      const pos = body.pos.clone().add(_v);
      pos.y = Math.max(pos.y, body.pos.y);
      const out = _v.clone().normalize();
      const nb = new Body({
        mesh: this.blockMesh, idx: i, dirty: this.blockDirty, pos, quat: body.quat,
        scale: _s.set(p.size.x * 0.5, p.size.y * 0.5, p.size.z * 0.5),
        vel: out.multiplyScalar(speed * 0.18 * (0.5 + rand())).add(new THREE.Vector3(body.vel.x * 0.5, speed * 0.12 * rand(), body.vel.z * 0.5)),
        ang: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(4),
        onSleep: this.onSleep, kind: 'frag',
      });
      nb.impacted = true;
      this.fragOwner[slot] = nb;
      this.game.physics.add(nb);
    }
    this.markAttrs();
    this.game.fx.chips(body.pos, p.color, 5, speed * 0.4);
  }

  // ---------------------------------------------------------------- structure
  update(dt) {
    let n = 0;
    while (this.dirtyQueue.length && n < 6) {
      const b = this.dirtyQueue.shift();
      b.inQueue = false;
      if (b.dirty) { b.dirty = false; this.checkStructure(b); n++; }
    }
    this.blockDirty.flush();
    this.roofDirty.flush();
  }

  checkStructure(b) {
    const { nx, nz, ny, cells } = b;
    const S = new Int8Array(nx * nz * ny).fill(-1); // support distance, -1 = unsupported
    const P = this.pieces;
    const alive = (k) => cells[k] >= 0 && P[cells[k]].state === 0;
    const layerCount = new Int32Array(ny);
    for (let iy = 0; iy < ny; iy++) {
      const base = nx * nz * iy;
      const queue = [];
      for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
        const k = ix + nx * iz + base;
        if (!alive(k)) continue;
        layerCount[iy]++;
        if (iy === 0 || S[k - nx * nz] >= 0) { S[k] = 0; queue.push(k); }
      }
      // spread horizontally (cantilever up to 2 cells)
      let qi = 0;
      while (qi < queue.length) {
        const k = queue[qi++]; const s = S[k]; if (s >= 2) continue;
        const ix = (k - base) % nx, iz = ((k - base) / nx) | 0;
        const nb = [ix > 0 ? k - 1 : -1, ix < nx - 1 ? k + 1 : -1, iz > 0 ? k - nx : -1, iz < nz - 1 ? k + nx : -1];
        for (const m of nb) if (m >= 0 && alive(m) && S[m] < 0) { S[m] = s + 1; queue.push(m); }
      }
    }
    // weak-storey collapse: a floor that lost most of its cells can't carry what's above it
    let collapseFrom = ny;
    let maxAbove = 0;
    for (let iy = ny - 1; iy >= 0; iy--) {
      if (maxAbove > 3 && layerCount[iy] < maxAbove * 0.3) collapseFrom = iy + 1;
      maxAbove = Math.max(maxAbove, layerCount[iy]);
    }
    let fell = 0;
    const kick = new THREE.Vector3((rand() - 0.5) * 3, 0, (rand() - 0.5) * 3);
    for (let iy = 0; iy < ny; iy++) for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const k = ix + nx * (iz + nz * iy);
      if (!alive(k)) continue;
      if (S[k] < 0 || iy >= collapseFrom) { this.dropPiece(P[cells[k]], kick); fell++; }
    }
    // roofs & props
    for (const p of b.pieces) {
      if (p.kind === 0 || p.state !== 0) continue;
      let ok = 0;
      for (const id of p.supports) if (P[id].state === 0) ok++;
      if (ok < p.supports.length * 0.5 || ok === 0) { this.dropPiece(p, kick); fell++; }
    }
    if (fell > 0) {
      this.game.onCollapse(b, fell);
      // falling pieces may unsettle neighbours later; re-check once more
      this.markDirty(b);
    }
    if (!b.collapsed && b.intact < b.total * 0.25) { b.collapsed = true; this.game.onBuildingDown(b); }
  }

  /** Earthquake: random damage to everything within radius */
  quake(center, radius, strength, dt) {
    for (const b of this.list) {
      if (b.intact === 0) continue;
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      const d = Math.hypot(cx - center.x, cz - center.z);
      if (d > radius) continue;
      const k = (1 - d / radius) * strength;
      // taller buildings suffer more
      const tall = 0.5 + b.ny / 10;
      if (rand() < k * dt * 2.5 * tall) {
        const p = b.pieces[(rand() * b.pieces.length) | 0];
        if (p.state === 0) {
          if (p.kind === 0 && p.iy <= 2 && rand() < 0.5) { this.destroyPiece(p, p.center.clone().add(new THREE.Vector3(rand() - 0.5, 0, rand() - 0.5)), 3, rand() < 0.5); }
          else this.setDamage(p, p.dmg + 0.3);
          this.markDirty(b);
        }
      }
    }
  }

  integrity(b) { return b.total ? b.intact / b.total : 0; }
}
