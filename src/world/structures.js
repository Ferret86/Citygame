import * as THREE from 'three';
import { tintMaterial, instancedTint, DirtyRanges } from '../util/geometry.js';
import { Body } from '../sim/physics.js';
import { BLOCK_Y } from '../config.js';

const GY = -0.06;
import { rand } from '../util/rng.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const _e = new THREE.Euler();
const Y = new THREE.Vector3(0, 1, 0);

/**
 * Tall masonry structures built from panels: the cooling towers (hyperboloid
 * shells on a ring of raking columns) and the power-station chimney. Every
 * panel can be blown out; panels that lose their support fall, and a ring that
 * loses too much of its circumference brings down everything above it.
 */
export class Structures {
  constructor(game) {
    this.game = game;
    this.pieces = [];
    this.groups = [];
    this.pending = [];
  }

  /** a natural-draught cooling tower: hyperboloid shell from 8 m to the rim, throat at 80 % height */
  coolingTower(cx, cz, name) {
    const H = 58, y0 = 7.5, rows = 12, N = 30;
    const a = 14, yt = 46.5, c = 40;
    const r = (y) => a * Math.sqrt(1 + ((y - yt) / c) ** 2);
    const dr = (y) => a * ((y - yt) / (c * c)) / Math.sqrt(1 + ((y - yt) / c) ** 2);
    const g = this.group(name, cx, cz, N, rows + 1, 0.66); g.breach = 5;
    // raking columns: pairs leaning in opposite directions carry the shell (the air comes in between them)
    const rb = r(y0);
    for (let k = 0; k < N; k++) {
      const th = (k / N) * Math.PI * 2;
      const lean = k % 2 ? 0.32 : -0.32;
      this.piece(g, 0, k, cx + Math.sin(th) * rb, GY + y0 / 2, cz + Math.cos(th) * rb, 0.8, y0 / Math.cos(lean) + 0.3, 0.8, th, 0, lean, 0xb5b0a6);
    }
    const hRow = (H - y0) / rows;
    for (let j = 0; j < rows; j++) {
      const ym = y0 + (j + 0.5) * hRow, rm = r(ym), slope = Math.atan(dr(ym));
      const shade = 0.98 + 0.04 * rand() - (j === rows - 1 ? 0.06 : 0);
      const col = new THREE.Color(0xd2cec5).multiplyScalar(shade);
      for (let k = 0; k < N; k++) {
        const th = ((k + (j % 2) * 0.5) / N) * Math.PI * 2;
        this.piece(g, j + 1, k, cx + Math.sin(th) * rm, GY + ym, cz + Math.cos(th) * rm,
          (2 * Math.PI * rm / N) * 1.06, hRow / Math.cos(slope) + 0.05, 0.55, th, slope, 0, col);
      }
    }
    g.top = GY + H; g.r = r(y0) + 2;
    return g;
  }

  /** a tapering brick-lined concrete chimney with red bands near the top */
  chimney(cx, cz, name) {
    const H = 92, rows = 23, N = 10, hRow = H / rows;
    const g = this.group(name, cx, cz, N, rows, 0.62); g.breach = 3;
    const r = (y) => 3.8 - (y / H) * 1.5, slope = Math.atan(-1.5 / H);
    for (let j = 0; j < rows; j++) {
      const ym = (j + 0.5) * hRow, rm = r(ym);
      const red = (j === 19 || j === 21);
      for (let k = 0; k < N; k++) {
        const th = ((k + (j % 2) * 0.5) / N) * Math.PI * 2;
        this.piece(g, j, k, cx + Math.sin(th) * rm, BLOCK_Y + ym, cz + Math.cos(th) * rm,
          (2 * Math.PI * rm / N) * 1.08, hRow + 0.04, 0.9, th, slope, 0, red ? 0xc2463b : new THREE.Color(0xb8b2a8).multiplyScalar(0.97 + 0.05 * rand()));
      }
    }
    g.top = BLOCK_Y + H; g.r = 5;
    return g;
  }

  /**
   * A road bridge over the river: a deck of precast slabs (two across, three to a
   * span) resting on piers, parapets and road markings on top. A span that loses a
   * pier or too many slabs folds into the river; one missing slab already closes
   * the road.
   */
  bridge(name, ax, c, a0, a1, hw, color, bedAt) {
    const L = a1 - a0, ns = Math.max(2, Math.round(L / 11)), Ls = L / ns, sl = Ls / 3;
    const g = this.group(name, 0, 0, ns - 1, 1, 0); g.kind = 'bridge'; g.slabs = []; g.spans = [];
    const at = (a, o) => (ax === 'z' ? [c + o, a] : [a, c + o]);
    const rot = ax === 'z' ? 0 : Math.PI / 2;
    const piers = [];
    for (let i = 1; i < ns; i++) {
      const [x, z] = at(a0 + Ls * i, 0);
      const p = this.piece(g, 0, i - 1, x, -1.7, z, 2 * hw, 2, 1.4, rot, 0, 0, 0x8d8a84);
      p.ghost = true; piers.push(p);
    }
    const ROADC = new THREE.Color(color);
    for (let i = 0; i < ns; i++) {
      const sp = { slabs: [], ends: [i > 0 ? piers[i - 1] : null, i < ns - 1 ? piers[i] : null], down: false };
      for (let t = 0; t < 3; t++) for (const side of [-1, 1]) {
        const am = a0 + (i * 3 + t + 0.5) * sl, [x, z] = at(am, side * hw / 2);
        const p = this.piece(g, -1, 0, x, 0.035 - 0.5, z, hw + 0.01, 1, sl + 0.02, rot, 0, 0, ROADC.clone().multiplyScalar(0.97 + 0.05 * rand()));
        const [rx0, rz0] = at(am - sl / 2, side > 0 ? 0 : -hw), [rx1, rz1] = at(am + sl / 2, side > 0 ? hw : 0);
        p.rect = [Math.min(rx0, rx1), Math.min(rz0, rz1), Math.max(rx0, rx1), Math.max(rz0, rz1)];
        p.bed = bedAt(x, z);
        p.att = [];
        const [px, pz] = at(am, side * (hw - 0.25));
        p.att.push(this.piece(g, -1, 0, px, 0.035 + 0.52, pz, 0.4, 1.05, sl - 0.06, rot, 0, 0, 0xb9b4a8));
        const [ex, ez] = at(am, side * (hw - 0.95));
        p.att.push(this.piece(g, -1, 0, ex, 0.045, ez, 0.15, 0.02, sl, rot, 0, 0, 0xf3f1e8));
        if (side < 0 && t !== 1) { const [mx, mz] = at(am, 0); p.att.push(this.piece(g, -1, 0, mx, 0.045, mz, 0.24, 0.02, Math.min(3.5, sl * 0.6), rot, 0, 0, 0xf3f1e8)); }
        for (const q of p.att) q.slab = p;
        sp.slabs.push(p); g.slabs.push(p);
      }
      g.spans.push(sp);
    }
    const [x0, z0] = at(a0, -hw), [x1, z1] = at(a1, hw);
    g.rect = [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)];
    g.cx = (g.rect[0] + g.rect[2]) / 2; g.cz = (g.rect[1] + g.rect[3]) / 2;
    g.r = Math.hypot(g.rect[2] - g.rect[0], g.rect[3] - g.rect[1]) / 2 + 2; g.top = 1.4;
    g.ax = ax; g.c = c; g.a0 = a0; g.a1 = a1;
    this.bridges = this.bridges || []; this.bridges.push(g);
    return g;
  }

  /**
   * A concrete gravity dam across the river valley (x = upstream face, running
   * from z0 to z1): blocks four metres wide in lifts of 1.5 m, thick at the
   * foot and slim at the crest, with a railing along the top.
   */
  dam(name, x, z0, z1, H) {
    const N = Math.round((z1 - z0) / 4), rows = Math.round(H / 1.5), w = (z1 - z0) / N, hr = H / rows;
    const g = this.group(name, x, (z0 + z1) / 2, N, rows, 0); g.kind = 'dam';
    for (let j = 0; j < rows; j++) {
      const t = 9 - j * (6 / rows), shade = 0.9 + 0.1 * (j / rows);
      for (let k = 0; k < N; k++) {
        const col = new THREE.Color(0xbdb9ae).multiplyScalar(shade * (0.96 + 0.06 * rand()));
        const p = this.piece(g, j, k, x + t / 2, GY + (j + 0.5) * hr, z0 + (k + 0.5) * w, t, hr + 0.02, w + 0.02, 0, 0, 0, col);
        p.att = [];
        if (j === rows - 1) for (const o of [0.2, t - 0.2]) { const q = this.piece(g, -1, 0, x + o, GY + H + 0.5, z0 + (k + 0.5) * w, 0.12, 1, w - 0.1, 0, 0, 0, 0x7d8288); q.slab = p; p.att.push(q); }
      }
    }
    g.x = x; g.z0 = z0; g.z1 = z1; g.w = w; g.hr = hr; g.H = H;
    g.r = Math.hypot(z1 - z0, 9) / 2 + 2; g.top = GY + H + 1;
    return g;
  }

  /** is there a hole in a bridge deck at (x, z)? */
  gapAt(x, z) {
    const B = this.bridges; if (!B) return false;
    for (const g of B) {
      if (!g.cut) continue;
      const r = g.rect;
      if (x < r[0] || x > r[2] || z < r[1] || z > r[3]) continue;
      for (const p of g.slabs) if (!p.alive && x >= p.rect[0] && x <= p.rect[2] && z >= p.rect[1] && z <= p.rect[3]) return true;
    }
    return false;
  }

  group(name, cx, cz, N, rows, fail) {
    const g = { name, cx, cz, N, rows, fail, grid: [], pieces: [], alive: 0, total: 0, top: 0, r: 0 };
    for (let j = 0; j < rows; j++) g.grid.push(new Array(N).fill(null));
    this.groups.push(g);
    return g;
  }

  piece(g, row, col, x, y, z, sx, sy, sz, th, tilt, lean, color) {
    _q.setFromAxisAngle(Y, th);
    _q2.setFromEuler(_e.set(tilt, 0, lean));
    const p = { id: this.pieces.length, g, row, col, pos: new THREE.Vector3(x, y, z), quat: _q.clone().multiply(_q2), size: new THREE.Vector3(sx, sy, sz),
      color: new THREE.Color(color), alive: true, body: null };
    this.pieces.push(p); g.pieces.push(p); if (row >= 0) g.grid[row][col] = p; g.total++;
    return p;
  }

  build(scene) {
    const n = Math.max(1, this.pieces.length);
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), tintMaterial({ roughness: 0.92, flat: true, snow: 0.6 }), n);
    const geo = this.mesh.geometry, cnt = geo.attributes.position.count;
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(cnt * 3).fill(1), 3));
    geo.setAttribute('aPaint', new THREE.Float32BufferAttribute(new Float32Array(cnt).fill(1), 1));
    geo.setAttribute('aEmit', new THREE.Float32BufferAttribute(new Float32Array(cnt), 1));
    this.tint = instancedTint(this.mesh, n);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dirty = new DirtyRanges(this.mesh.instanceMatrix, 16, 128);
    scene.add(this.mesh);
    this.reset();
  }

  reset() {
    this.pending.length = 0;
    for (const p of this.pieces) {
      p.alive = true; p.body = null; p.burnt = 0;
      _m.compose(p.pos, p.quat, p.size);
      this.mesh.setMatrixAt(p.id, _m);
      this.tint.setXYZ(p.id, p.color.r, p.color.g, p.color.b);
    }
    for (const g of this.groups) {
      g.alive = g.total; g.down = false; g.cut = false;
      if (g.spans) for (const sp of g.spans) sp.down = false;
      if (g.slabs) for (const p of g.slabs) this.setBed(p, 0);
    }
    this.mesh.instanceMatrix.needsUpdate = true; this.tint.needsUpdate = true;
  }

  integrity(g) { return g.total ? g.alive / g.total : 0; }

  /** blast: panels inside the radius are blown out, the rest of the structure is then checked */
  explode(center, radius, power) {
    let n = 0;
    for (const g of this.groups) {
      if (Math.hypot(center.x - g.cx, center.z - g.cz) > g.r + radius + 4 || center.y > g.top + radius) continue;
      let hit = false;
      for (const p of g.pieces) {
        if (!p.alive) continue;
        const d = p.pos.distanceTo(center) - Math.max(p.size.x, p.size.y) * 0.4;
        if (d < radius * (0.65 + 0.35 * rand())) {
          _v.copy(p.pos).sub(center); _v.y = Math.max(_v.y, 0.3); _v.normalize();
          const k = 1 - Math.max(0, d) / radius;
          this.drop(p, _v.multiplyScalar(power * (0.4 + 0.7 * k)), true);
          n++; hit = true;
        }
      }
      if (hit) this.check(g);
    }
    return n;
  }

  /** earthquake: the columns and the lowest rings crack */
  quake(center, radius, strength, dt) {
    for (const g of this.groups) {
      const d = Math.hypot(center.x - g.cx, center.z - g.cz);
      if (d > radius) continue;
      const k = strength * (1 - d / radius) * dt;
      let hit = false;
      for (let j = 0; j < Math.min(3, g.rows); j++) for (const p of g.grid[j]) {
        if (p && p.alive && rand() < k * 0.03 * (3 - j)) { this.drop(p, _v.set(rand() - 0.5, 0.2, rand() - 0.5).multiplyScalar(3), true); hit = true; }
      }
      if (hit) this.check(g);
    }
  }

  /** the ground under a bridge slab: the deck while it's there, the river bed once it's gone */
  setBed(p, y) {
    const R = this.game.rubble, r = p.rect;
    for (let z = r[1]; z < r[3]; z += R.res) for (let x = r[0]; x < r[2]; x += R.res) {
      const k = R.idx(x + 0.01, z + 0.01); if (k >= 0) { R.base[k] = y; R.h[k] = y; }
    }
  }

  checkBridge(g) {
    for (const sp of g.spans) {
      if (sp.down) continue;
      let lost = 0; for (const p of sp.slabs) if (!p.alive) lost++;
      if (sp.ends.some((e) => e && !e.alive) || lost > sp.slabs.length * 0.3) {
        // the span folds into the river, the middle first
        sp.down = true;
        sp.slabs.forEach((p, i) => {
          if (!p.alive) return;
          p.alive = false; g.alive--;
          const mid = Math.abs(Math.floor(i / 2) - 1);
          this.pending.push({ p, t: 0.05 + mid * 0.25 + rand() * 0.15, v: new THREE.Vector3((rand() - 0.5), -2.5, (rand() - 0.5)), spin: new THREE.Vector3(rand() - 0.5, 0, rand() - 0.5).multiplyScalar(0.8) });
        });
      }
    }
    for (const p of g.slabs) if (!p.alive) for (const a of p.att) if (a.alive) { a.alive = false; g.alive--; this.pending.push({ p: a, t: 0.05 + rand() * 0.2, v: new THREE.Vector3(0, -1, 0), spin: null }); }
    if (!g.cut && g.slabs.some((p) => !p.alive)) {
      g.cut = true;
      this.game.onBridgeCut && this.game.onBridgeCut(g);
    }
  }

  checkDam(g) {
    const N = g.N;
    let lost = 0;
    for (let j = 0; j < g.rows; j++) for (let k = 0; k < N; k++) {
      const p = g.grid[j][k]; if (!p.alive) { lost++; continue; }
      if (j === 0) continue;
      const below = (kk) => kk >= 0 && kk < N && g.grid[j - 1][kk].alive;
      // concrete blocks are keyed together: one hangs on if both neighbours stand on something
      if (!below(k) && !(below(k - 1) && below(k + 1) && g.grid[j][k - 1] && g.grid[j][k - 1].alive && g.grid[j][k + 1] && g.grid[j][k + 1].alive)) {
        p.alive = false; g.alive--; lost++;
        this.pending.push({ p, t: 0.1 + rand() * 0.4, v: new THREE.Vector3(2 + rand() * 2, -1, (rand() - 0.5)), spin: null });
      }
    }
    for (const p of g.pieces) if (!p.alive && p.att) for (const a of p.att) if (a.alive) { a.alive = false; g.alive--; this.pending.push({ p: a, t: 0.05, v: new THREE.Vector3(1, -1, 0), spin: null }); }
    if (lost && this.game.flood) this.game.flood.onDam(g);
  }

  /** what still stands: carried from below, or bridged sideways from a carried neighbour */
  check(g) {
    if (g.kind === 'bridge') return this.checkBridge(g);
    if (g.kind === 'dam') return this.checkDam(g);
    const N = g.N, sup = [];
    for (let j = 0; j < g.rows; j++) {
      const row = new Uint8Array(N);
      for (let k = 0; k < N; k++) {
        const p = g.grid[j][k]; if (!p || !p.alive) continue;
        if (j === 0) { row[k] = 1; continue; }
        // offset brickwork: a panel rests on the two panels below it
        const a = sup[j - 1][k], b = sup[j - 1][(k + (j % 2 ? 1 : N - 1)) % N];
        if (a || b) row[k] = 1;
      }
      for (let it = 0; it < 2; it++) for (let k = 0; k < N; k++) {
        const p = g.grid[j][k];
        if (!row[k] && p && p.alive && (row[(k + 1) % N] === 1 || row[(k + N - 1) % N] === 1)) row[k] = 2;
      }
      sup.push(row);
    }
    // a ring that has lost too much of its circumference can't carry what's above: it all comes down
    let failRow = -1, fx = 0, fz = 0;
    for (let j = 0; j < g.rows - 1 && failRow < 0; j++) {
      let s = 0; fx = 0; fz = 0;
      for (let k = 0; k < N; k++) {
        if (sup[j][k]) s++;
        else { const th = (k / N) * Math.PI * 2; fx += Math.sin(th); fz += Math.cos(th); }
      }
      // ...or has a wide breach on one side: the shell sags into it
      let run = 0, best = 0;
      for (let k = 0; k < N * 2; k++) { if (!sup[j][k % N]) { run++; best = Math.max(best, run); } else run = 0; }
      if (s < N * g.fail || best >= g.breach) failRow = j;
    }
    const dl = Math.hypot(fx, fz) || 1; fx /= dl; fz /= dl;
    for (let j = 0; j < g.rows; j++) for (let k = 0; k < N; k++) {
      const p = g.grid[j][k];
      if (!p || !p.alive) continue;
      if (failRow >= 0 && j > failRow) {
        // topple towards the breach, the higher the faster
        const h = j - failRow;
        p.alive = false; g.alive--;
        this.pending.push({ p, t: 0.15 + h * 0.035 + rand() * 0.1, v: new THREE.Vector3(fx * h * 0.45, -1 - h * 0.1, fz * h * 0.45), spin: new THREE.Vector3(fz, 0, -fx).multiplyScalar(0.4 + h * 0.03) });
      } else if (!sup[j][k]) {
        p.alive = false; g.alive--;
        this.pending.push({ p, t: 0.1 + rand() * 0.3, v: new THREE.Vector3((rand() - 0.5) * 2, -1, (rand() - 0.5) * 2), spin: null });
      }
    }
    if (failRow >= 0 && !g.down) {
      g.down = true;
      const G = this.game;
      G.ui.radio('news', `The ${g.name} comes down`, true, 'boom');
      G.audio.explosion(10, G.camDist({ x: g.cx, z: g.cz }));
      G.rig.addShake(1.2 * Math.max(0.1, 1 - G.camDist({ x: g.cx, z: g.cz }) / 600));
      G.fx.bigDust(new THREE.Vector3(g.cx, GY + 4, g.cz), 14);
      if (G.scars) G.scars.dustAt(g.cx, g.cz, 26, 0.4);
    }
  }

  /** a panel breaks loose and becomes a falling body */
  drop(p, vel, blown, spin) {
    if (p.alive) { p.alive = false; p.g.alive--; }
    if (p.ghost) {
      // a pier under the deck: it goes in a burst of spray
      _m.makeScale(0, 0, 0); this.mesh.setMatrixAt(p.id, _m); this.dirty.mark(p.id);
      this.game.fx.steam(p.pos.x, 0.2, p.pos.z, 4, 6, 0.9);
      return;
    }
    if (p.rect) { this.setBed(p, p.bed); this.game.onDeckLost && this.game.onDeckLost(p); }
    const body = new Body({
      mesh: this.mesh, idx: p.id, dirty: this.dirty, pos: p.pos, quat: p.quat, scale: p.size,
      vel, ang: spin || new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(blown ? 3 : 1.2),
      onImpact: this.onImpact, onSleep: this.onSleep, kind: 'struct', ref: p, maxAge: 16,
    });
    p.body = body;
    this.game.physics.add(body);
    if (blown) this.game.fx.chips(p.pos, p.color.getHex(), 4, vel.length());
  }

  onImpact = (body, speed) => {
    const p = body.ref;
    if (p && (p.rect || p.slab || p.g.kind === 'dam') && body.pos.y < 0.6) {
      // into the river
      this.game.fx.steam(body.pos.x, 0.1, body.pos.z, 3, 4, 0.92);
      return;
    }
    if (speed > 13 && rand() < 0.45) {
      // shatters on the ground
      this.game.fx.chips(body.pos, body.ref.color.getHex(), 6, speed * 0.5);
      this.game.fx.dust(body.pos, 1.6, 1);
      this.game.rubble.raise(body.pos.x, body.pos.z, Math.max(body.scale.x, body.scale.y) * 0.5, body.pos.y - body.half.y * 0.3);
      body.hide();
    } else if (speed > 8 && rand() < 0.3) this.game.fx.dust(body.pos, 1.4, 1);
  };
  onSleep = (body) => {
    if (body.removed) return;
    const s = body.scale;
    this.game.rubble.raise(body.pos.x, body.pos.z, Math.max(s.x, s.y) * 0.45, body.pos.y + Math.min(s.x, s.z) * 0.3);
  };

  raycast(ray) {
    if (!this.mesh) return null;
    this._rc = this._rc || new THREE.Raycaster();
    this._rc.ray.copy(ray);
    const hits = this._rc.intersectObject(this.mesh, false);
    return hits.length ? { t: hits[0].distance, point: hits[0].point } : null;
  }

  /** a fire scorches the panels near (x, y, z) */
  scorch(x, y, z, r, k) {
    for (const g of this.groups) {
      if (Math.hypot(x - g.cx, z - g.cz) > g.r + r) continue;
      for (const p of g.pieces) {
        if (!p.alive || p.pos.distanceTo(_v.set(x, y, z)) > r) continue;
        p.burnt = Math.min(0.75, (p.burnt || 0) + k);
        const f = 1 - p.burnt;
        this.tint.setXYZ(p.id, p.color.r * f + 0.05 * p.burnt, p.color.g * f + 0.045 * p.burnt, p.color.b * f + 0.04 * p.burnt);
        this.tint.needsUpdate = true;
      }
    }
  }

  update(dt) {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const q = this.pending[i];
      if ((q.t -= dt) > 0) continue;
      this.pending.splice(i, 1);
      this.drop(q.p, q.v, false, q.spin);
      if (rand() < 0.08) this.game.fx.dust(q.p.pos, 2.5, 1);
    }
    this.dirty.flush();
  }
}
