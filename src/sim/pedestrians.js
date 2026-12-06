import * as THREE from 'three';
import { NB, L, HALF_ROAD, BLOCK_Y } from '../config.js';
import { PartBuilder, tintMaterial, instancedTint } from '../util/geometry.js';
import { rand } from '../util/rng.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const SHIRTS = [0xd9483b, 0x3d6fb6, 0xf2c94c, 0x4f9d69, 0xf0efe9, 0x8c5aa8, 0xe07b39, 0x2c3e50, 0xe58fa8, 0x6cc3d5, 0x9b6b43];
const SKIN = [0xf1c9a5, 0xe0ac85, 0xc68a5f, 0x8d5a3b, 0xf6d7bd];

function personGeometry() {
  const b = new PartBuilder();
  b.box(0.16, 0.8, 0.18, -0.1, 0.4, 0, { color: 0x2f3440 });
  b.box(0.16, 0.8, 0.18, 0.1, 0.4, 0, { color: 0x2f3440 });
  b.box(0.48, 0.62, 0.28, 0, 1.1, 0, { color: 0xffffff, paint: 1 });
  b.add(new THREE.SphereGeometry(0.15, 8, 6), { color: 0xe8b894, pos: [0, 1.58, 0] });
  b.add(new THREE.SphereGeometry(0.155, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), { color: 0x3b2a20, pos: [0, 1.6, -0.01] });
  return b.build();
}

/** People walking on sidewalks, crossing at crosswalks, fleeing from blasts. */
export class Pedestrians {
  constructor(game) {
    this.game = game;
    this.buildGraph();
  }

  buildGraph() {
    // nodes at the four corners of every block's sidewalk
    this.nodes = [];
    const id = (i, j, k) => (i + j * NB) * 4 + k;
    for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
      const x0 = L(i) + HALF_ROAD + 1.6, x1 = L(i + 1) - HALF_ROAD - 1.6;
      const z0 = L(j) + HALF_ROAD + 1.6, z1 = L(j + 1) - HALF_ROAD - 1.6;
      const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      pts.forEach((p, k) => this.nodes.push({ x: p[0], z: p[1], links: [] }));
    }
    const link = (a, b, cross, inter, axis) => {
      this.nodes[a].links.push({ to: b, cross, inter, axis });
      this.nodes[b].links.push({ to: a, cross, inter, axis });
    };
    const tnode = (i, j) => this.game.traffic.nodes[i + j * (NB + 1)];
    for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
      for (let k = 0; k < 4; k++) link(id(i, j, k), id(i, j, (k + 1) % 4), false);
      // cross the road to the east (road runs along z)
      if (i < NB - 1) {
        link(id(i, j, 1), id(i + 1, j, 0), true, tnode(i + 1, j), 1);
        link(id(i, j, 2), id(i + 1, j, 3), true, tnode(i + 1, j + 1), 1);
      }
      // cross the road to the south (road runs along x)
      if (j < NB - 1) {
        link(id(i, j, 3), id(i, j + 1, 0), true, tnode(i, j + 1), 0);
        link(id(i, j, 2), id(i, j + 1, 1), true, tnode(i + 1, j + 1), 0);
      }
    }
  }

  build(scene) {
    this.count = 650;
    this.mesh = new THREE.InstancedMesh(personGeometry(), tintMaterial({ roughness: 0.85 }), this.count);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tint = instancedTint(this.mesh, this.count);
    scene.add(this.mesh);
    this.reset();
  }

  reset() {
    this.peds = [];
    const c = new THREE.Color();
    for (let i = 0; i < this.count; i++) {
      const a = (rand() * this.nodes.length) | 0;
      const n = this.nodes[a];
      const l = n.links.filter((x) => !x.cross)[(rand() * 2) | 0];
      const p = {
        i, from: a, to: l.to, link: l, t: rand(), speed: 1.1 + rand() * 0.6, lat: (rand() - 0.5) * 1.8,
        x: n.x, z: n.z, y: BLOCK_Y, heading: 0, phase: rand() * 10, panic: 0, fleeFrom: null, knocked: 0, kvy: 0, wait: 0,
        alive: true, scale: 0.9 + rand() * 0.2,
      };
      this.peds.push(p);
      c.set(SHIRTS[(rand() * SHIRTS.length) | 0]);
      this.tint.setXYZ(i, c.r, c.g, c.b);
    }
    this.tint.needsUpdate = true;
  }

  nextLink(p) {
    const n = this.nodes[p.to];
    let opts = n.links.filter((l) => l.to !== p.from);
    if (!opts.length) opts = n.links;
    if (p.panic > 0 && p.fleeFrom) {
      // run away: choose the neighbour farthest from danger
      let best = null, bd = -1;
      for (const l of opts) {
        const m = this.nodes[l.to];
        const d = Math.hypot(m.x - p.fleeFrom.x, m.z - p.fleeFrom.z);
        if (d > bd) { bd = d; best = l; }
      }
      return best;
    }
    // prefer staying on the block (crossing less often)
    const walk = opts.filter((l) => !l.cross);
    if (walk.length && rand() < 0.55) return walk[(rand() * walk.length) | 0];
    return opts[(rand() * opts.length) | 0];
  }

  scare(center, radius, knockR) {
    for (const p of this.peds) {
      const d = Math.hypot(p.x - center.x, p.z - center.z);
      if (d < radius) {
        p.panic = 9 + rand() * 4; p.fleeFrom = center.clone();
        if (d < knockR && p.knocked <= 0) {
          p.knocked = 2.2 + rand() * 1.5; p.kvy = 4 + rand() * 4;
          const k = (1 - d / knockR) * 8;
          p.kvx = ((p.x - center.x) / (d || 1)) * k; p.kvz = ((p.z - center.z) / (d || 1)) * k;
          p.ky = p.y;
        }
        // turn around if running towards the danger
        const n = this.nodes[p.to];
        if (Math.hypot(n.x - center.x, n.z - center.z) < d) { const f = p.from; p.from = p.to; p.to = f; p.t = 1 - p.t; }
      }
    }
  }

  update(dt) {
    const tr = this.game.traffic, rub = this.game.rubble;
    let panicking = 0;
    for (const p of this.peds) {
      if (p.knocked > 0) {
        p.knocked -= dt;
        p.kvy -= 18 * dt; p.ky += p.kvy * dt; p.x += p.kvx * dt; p.z += p.kvz * dt;
        const g = rub.get(p.x, p.z);
        if (p.ky < g) { p.ky = g; p.kvy = 0; p.kvx *= 0.8; p.kvz *= 0.8; }
        p.y = p.ky;
        this.write(p, true);
        if (p.knocked <= 0) { // stand back up on the nearest graph segment
          const a = this.nodes[p.from], b = this.nodes[p.to];
          const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
          p.t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
        }
        continue;
      }
      if (p.panic > 0) { p.panic -= dt; panicking++; }
      const speed = p.panic > 0 ? 4.2 + p.speed : p.speed;
      const a = this.nodes[p.from], b = this.nodes[p.to];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      // waiting at crosswalk for the walk signal
      if (p.link.cross && p.t === 0 && p.panic <= 0 && !tr.pedOk(p.link.inter, p.link.axis)) {
        p.wait += dt;
      } else {
        p.t += (speed * dt) / len;
      }
      if (p.t >= 1) {
        p.from = p.to;
        p.link = this.nextLink(p);
        p.to = p.link.to;
        p.t = 0;
      }
      const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
      const tx = a.x + (b.x - a.x) * p.t, tz = a.z + (b.z - a.z) * p.t;
      const lat = p.link.cross ? p.lat * 0.5 : p.lat * 0.6;
      const nx = tx - dz * lat, nz = tz + dx * lat;
      // smooth position
      const k = Math.min(1, dt * 8);
      p.x += (nx - p.x) * k; p.z += (nz - p.z) * k;
      p.heading = Math.atan2(dx, dz);
      p.phase += dt * speed * 4.5;
      p.y = Math.max(rub.get(p.x, p.z), p.link.cross ? 0 : BLOCK_Y);
      this.write(p, false);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.panicking = panicking;
  }

  write(p, down) {
    const bob = down ? 0 : Math.abs(Math.sin(p.phase)) * 0.07;
    if (down) _e.set(-Math.PI / 2 * Math.min(1, (3.7 - p.knocked) * 3), p.heading, 0, 'YXZ');
    else _e.set(0, p.heading + Math.sin(p.phase) * 0.08, Math.sin(p.phase) * 0.05, 'YXZ');
    _q.setFromEuler(_e);
    _m.compose(_v.set(p.x, p.y + bob + (down ? 0.15 : 0), p.z), _q, _s.setScalar(p.scale));
    this.mesh.setMatrixAt(p.i, _m);
  }
}
