import * as THREE from 'three';
import { NB, L, HALF_ROAD, CITY_HALF } from '../config.js';
import { PartBuilder, tintMaterial, instancedTint } from '../util/geometry.js';
import { SpatialHash } from '../util/spatial.js';
import { rand } from '../util/rng.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const SHIRTS = [0xd9483b, 0x3d6fb6, 0xf2c94c, 0x4f9d69, 0xf0efe9, 0x8c5aa8, 0xe07b39, 0x2c3e50, 0xe58fa8, 0x6cc3d5, 0x9b6b43];

const WALK = 0, WAIT = 1, DOWN = 2;
const PERSONAL = 0.75;   // personal space radius (m)

function personGeometry() {
  const b = new PartBuilder();
  b.box(0.16, 0.8, 0.18, -0.1, 0.4, 0, { color: 0x2f3440 });
  b.box(0.16, 0.8, 0.18, 0.1, 0.4, 0, { color: 0x2f3440 });
  b.box(0.48, 0.62, 0.28, 0, 1.1, 0, { color: 0xffffff, paint: 1 });
  b.add(new THREE.SphereGeometry(0.15, 8, 6), { color: 0xe8b894, pos: [0, 1.58, 0] });
  b.add(new THREE.SphereGeometry(0.155, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), { color: 0x3b2a20, pos: [0, 1.6, -0.01] });
  return b.build();
}

/**
 * Steering-based pedestrians. Every agent has a real position and velocity;
 * it seeks the next waypoint of the sidewalk graph (keeping to the right),
 * keeps personal space from neighbours, waits for the walk signal and flees
 * from danger. Data is stored in typed arrays so thousands of agents scale.
 */
export class Pedestrians {
  constructor(game, count = 650) {
    this.game = game;
    this.count = count;
    this.buildGraph();
  }

  buildGraph() {
    this.nodes = [];
    const id = (i, j, k) => (i + j * NB) * 4 + k;
    for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
      const x0 = L(i) + HALF_ROAD + 1.6, x1 = L(i + 1) - HALF_ROAD - 1.6;
      const z0 = L(j) + HALF_ROAD + 1.6, z1 = L(j + 1) - HALF_ROAD - 1.6;
      for (const p of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) this.nodes.push({ x: p[0], z: p[1], links: [] });
    }
    const link = (a, b, cross, inter, axis) => {
      this.nodes[a].links.push({ from: a, to: b, cross, inter, axis });
      this.nodes[b].links.push({ from: b, to: a, cross, inter, axis });
    };
    const tnode = (i, j) => this.game.traffic.nodes[i + j * (NB + 1)];
    for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
      for (let k = 0; k < 4; k++) link(id(i, j, k), id(i, j, (k + 1) % 4), false);
      if (i < NB - 1) { // cross the north-south road to the east
        link(id(i, j, 1), id(i + 1, j, 0), true, tnode(i + 1, j), 1);
        link(id(i, j, 2), id(i + 1, j, 3), true, tnode(i + 1, j + 1), 1);
      }
      if (j < NB - 1) { // cross the east-west road to the south
        link(id(i, j, 3), id(i, j + 1, 0), true, tnode(i, j + 1), 0);
        link(id(i, j, 2), id(i, j + 1, 1), true, tnode(i + 1, j + 1), 0);
      }
    }
  }

  build(scene) {
    const n = this.count;
    this.mesh = new THREE.InstancedMesh(personGeometry(), tintMaterial({ roughness: 0.85 }), n);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tint = instancedTint(this.mesh, n);
    scene.add(this.mesh);
    const F = () => new Float32Array(n);
    Object.assign(this, {
      x: F(), z: F(), y: F(), vx: F(), vz: F(), hd: F(), spd: F(), lat: F(), ph: F(), panic: F(), alarm: F(),
      knock: F(), kvx: F(), kvy: F(), kvz: F(), fx: F(), fz: F(), sc: F(),
      state: new Uint8Array(n), link: new Array(n),
    });
    this.hash = new SpatialHash(CITY_HALF + 40, 2, n);
    this.reset();
  }

  reset() {
    const c = new THREE.Color();
    for (let i = 0; i < this.count; i++) {
      const a = this.nodes[(rand() * this.nodes.length) | 0];
      const l = a.links.filter((x) => !x.cross)[(rand() * 2) | 0];
      const b = this.nodes[l.to];
      const t = rand();
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      this.lat[i] = 0.35 + rand() * 0.75;
      this.x[i] = a.x + dx * t - (dz / len) * this.lat[i];
      this.z[i] = a.z + dz * t + (dx / len) * this.lat[i];
      this.vx[i] = 0; this.vz[i] = 0;
      this.hd[i] = Math.atan2(dx, dz);
      this.spd[i] = 1.15 + rand() * 0.5;
      this.ph[i] = rand() * 10; this.panic[i] = 0; this.alarm[i] = 0; this.knock[i] = 0; this.state[i] = WALK;
      this.sc[i] = 0.9 + rand() * 0.2;
      this.link[i] = l;
      c.set(SHIRTS[(rand() * SHIRTS.length) | 0]);
      this.tint.setXYZ(i, c.r, c.g, c.b);
    }
    this.tint.needsUpdate = true;
    this.panicking = 0;
    this.frame = 0;
  }

  /** is any pedestrian within r of (x, z)? (used by cars to yield) */
  anyNear(x, z, r) {
    const r2 = r * r;
    return this.hash.query(x, z, r, (j) => {
      const dx = this.x[j] - x, dz = this.z[j] - z;
      return dx * dx + dz * dz < r2;
    });
  }

  pickNext(i, node) {
    const n = this.nodes[node];
    const came = this.link[i].from;
    let opts = n.links.filter((l) => l.to !== came);
    if (!opts.length) opts = n.links;
    if (this.panic[i] > 0 || this.alarm[i] > 0) {
      let best = opts[0], bd = -1;
      for (const l of opts) {
        const m = this.nodes[l.to];
        const d = Math.hypot(m.x - this.fx[i], m.z - this.fz[i]);
        if (d > bd) { bd = d; best = l; }
      }
      return best;
    }
    if (this.game.incidents.length) {
      const safe = opts.filter((l) => this.dangerAt(this.nodes[l.to]) < 0.1);
      if (safe.length) opts = safe;
    }
    const walk = opts.filter((l) => !l.cross);
    if (walk.length && rand() < 0.55) return walk[(rand() * walk.length) | 0];
    return opts[(rand() * opts.length) | 0];
  }

  dangerAt(n) {
    let s = 0;
    for (const inc of this.game.incidents) {
      const d = Math.hypot(n.x - inc.x, n.z - inc.z);
      if (d < inc.r) s += (1 - d / inc.r) * inc.sev;
    }
    return s;
  }

  /** reverse direction if the current waypoint lies towards (fx, fz) */
  turnAway(i, fx, fz) {
    const l = this.link[i], to = this.nodes[l.to], fr = this.nodes[l.from];
    if (Math.hypot(to.x - fx, to.z - fz) < Math.hypot(fr.x - fx, fr.z - fz)) {
      this.link[i] = to.links.find((q) => q.to === l.from) || l;
    }
  }

  /** notice nearby incidents: close ones cause panic, distant ones unease */
  perceive(i) {
    let worst = 0, inc = null;
    for (const q of this.game.incidents) {
      const d = Math.hypot(q.x - this.x[i], q.z - this.z[i]);
      if (d > q.r) continue;
      const k = (1 - d / q.r) * q.sev;
      if (k > worst) { worst = k; inc = q; }
    }
    if (!inc) return;
    const wasCalm = this.panic[i] <= 0 && this.alarm[i] <= 0;
    this.fx[i] = inc.x; this.fz[i] = inc.z;
    if (worst > 0.35) this.panic[i] = Math.max(this.panic[i], 5 + worst * 8);
    else this.alarm[i] = Math.max(this.alarm[i], 6 + worst * 10);
    if (this.state[i] === WAIT && this.panic[i] > 0) this.state[i] = WALK;
    if (wasCalm) this.turnAway(i, inc.x, inc.z);
  }

  scare(center, radius, knockR) {
    for (let i = 0; i < this.count; i++) {
      const dx = this.x[i] - center.x, dz = this.z[i] - center.z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      this.panic[i] = 9 + rand() * 4; this.fx[i] = center.x; this.fz[i] = center.z;
      if (this.state[i] === WAIT) this.state[i] = WALK;
      if (d < knockR && this.state[i] !== DOWN) {
        const k = (1 - d / knockR) * 9;
        this.state[i] = DOWN; this.knock[i] = 2.2 + rand() * 1.5;
        this.kvx[i] = (dx / (d || 1)) * k; this.kvz[i] = (dz / (d || 1)) * k; this.kvy[i] = 3 + rand() * 4;
      }
      this.turnAway(i, center.x, center.z);
    }
  }

  update(dt) {
    const tr = this.game.traffic, rub = this.game.rubble, H = this.hash;
    const { x, z, vx, vz } = this;
    const n = this.count;
    H.clear();
    for (let i = 0; i < n; i++) H.insert(i, x[i], z[i]);
    let panicking = 0;
    const blend = Math.min(1, dt * 5);
    const incidents = this.game.incidents.length > 0;
    this.frame = (this.frame + 1) | 0;
    const fr = this.frame & 7;
    for (let i = 0; i < n; i++) {
      // ---- knocked down: ballistic, then get up where we landed
      if (this.state[i] === DOWN) {
        this.knock[i] -= dt;
        this.kvy[i] -= 18 * dt;
        x[i] += this.kvx[i] * dt; z[i] += this.kvz[i] * dt;
        this.y[i] += this.kvy[i] * dt;
        const g = rub.get(x[i], z[i]);
        if (this.y[i] < g) { this.y[i] = g; this.kvy[i] = 0; this.kvx[i] *= 0.8; this.kvz[i] *= 0.8; }
        vx[i] = 0; vz[i] = 0;
        if (this.knock[i] <= 0) this.state[i] = WALK;
        this.write(i, true);
        continue;
      }
      if (incidents && (i & 7) === fr) this.perceive(i);
      if (this.panic[i] > 0) { this.panic[i] -= dt; panicking++; }
      else if (this.alarm[i] > 0) { this.alarm[i] -= dt; panicking++; }
      let l = this.link[i];
      let a = this.nodes[l.from], b = this.nodes[l.to];
      let dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const lat = l.cross ? this.lat[i] * 0.45 : this.lat[i];
      let tx = b.x - dz * lat, tz = b.z + dx * lat;
      let ex = tx - x[i], ez = tz - z[i];
      let dist = Math.hypot(ex, ez);
      // ---- reached the waypoint (or walked past it): choose the next link
      if (dist < 0.9 || (ex * dx + ez * dz < 0 && dist < 3)) {
        l = this.link[i] = this.pickNext(i, l.to);
        a = b; b = this.nodes[l.to];
        dx = b.x - a.x; dz = b.z - a.z; len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
        const lt = l.cross ? this.lat[i] * 0.45 : this.lat[i];
        tx = b.x - dz * lt; tz = b.z + dx * lt;
        ex = tx - x[i]; ez = tz - z[i]; dist = Math.hypot(ex, ez) || 1;
        if (l.cross && this.panic[i] <= 0) this.state[i] = WAIT;
      }
      // ---- wait at the kerb for the walk signal
      const pan = this.panic[i] > 0;
      let want = pan ? 4.3 + this.spd[i] : this.alarm[i] > 0 ? this.spd[i] * 1.7 : this.spd[i];
      if (this.state[i] === WAIT) {
        if (this.panic[i] > 0 || tr.pedOk(l.inter, l.axis)) this.state[i] = WALK;
        else want = 0;
      }
      let dsx = (ex / dist) * want, dsz = (ez / dist) * want;
      // ---- personal space (separation) and slowing behind slower walkers
      let sx = 0, sz = 0, crowd = 0;
      const xi = x[i], zi = z[i];
      const calm = this.panic[i] <= 0;
      for (let cj = -1; cj <= 1; cj++) for (let ci = -1; ci <= 1; ci++) {
        const c = H.cellOf(xi + ci * 2, zi + cj * 2); if (c < 0) continue;
        for (let j = H.head[c]; j !== -1; j = H.next[j]) {
          if (j === i) continue;
          const ox = xi - x[j], oz = zi - z[j];
          const d2 = ox * ox + oz * oz;
          if (d2 > PERSONAL * PERSONAL || d2 < 1e-6) continue;
          const d = Math.sqrt(d2), f = (PERSONAL - d) / d * (pan ? 1.2 : 2.4); // panicking people push
          if (d < 0.6) crowd++;
          // panic is contagious: seeing someone run makes you run (weaker each hop)
          if (calm && this.panic[j] > 2.5 && rand() < dt * 2) {
            this.panic[i] = this.panic[j] * 0.6; this.fx[i] = this.fx[j]; this.fz[i] = this.fz[j];
            this.turnAway(i, this.fx[i], this.fz[i]);
          }
          sx += ox * f; sz += oz * f;
          // someone right in front: don't push through them
          if (-(ox * dsx + oz * dsz) > 0 && d < 0.55) { dsx *= 0.6; dsz *= 0.6; }
        }
      }
      // stampede: running in a dense crowd, people trip and fall
      if (pan && crowd >= 3 && rand() < dt * 0.8) {
        this.state[i] = DOWN; this.knock[i] = 1.4 + rand();
        this.kvx[i] = vx[i] * 0.5; this.kvz[i] = vz[i] * 0.5; this.kvy[i] = 1;
        continue;
      }
      vx[i] += (dsx + sx - vx[i]) * blend;
      vz[i] += (dsz + sz - vz[i]) * blend;
      const sp = Math.hypot(vx[i], vz[i]);
      const maxs = want + 1.2;
      if (sp > maxs) { vx[i] *= maxs / sp; vz[i] *= maxs / sp; }
      x[i] += vx[i] * dt; z[i] += vz[i] * dt;
      // ---- facing: walk direction, or towards the road while waiting
      const th = sp > 0.2 ? Math.atan2(vx[i], vz[i]) : (this.state[i] === WAIT ? Math.atan2(dx, dz) : this.hd[i]);
      let dh = th - this.hd[i];
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      this.hd[i] += dh * Math.min(1, dt * 8);
      this.ph[i] += dt * sp * 4.5;
      this.y[i] = rub.get(x[i], z[i]);
      this.write(i, false, sp);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.panicking = panicking;
  }

  write(i, down, sp = 0) {
    const ph = this.ph[i];
    const moving = Math.min(1, sp);
    const bob = down ? 0 : Math.abs(Math.sin(ph)) * 0.07 * moving;
    if (down) _e.set(-Math.PI / 2 * Math.min(1, (3.7 - this.knock[i]) * 3), this.hd[i], 0, 'YXZ');
    else _e.set(0, this.hd[i] + Math.sin(ph) * 0.08 * moving, Math.sin(ph) * 0.05 * moving, 'YXZ');
    _q.setFromEuler(_e);
    _m.compose(_v.set(this.x[i], this.y[i] + bob + (down ? 0.15 : 0), this.z[i]), _q, _s.setScalar(this.sc[i]));
    this.mesh.setMatrixAt(i, _m);
  }
}
