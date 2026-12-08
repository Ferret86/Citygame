import * as THREE from 'three';
import { rand } from '../util/rng.js';

const DAY = 480;
const ZOMBIE = 2, DEAD = 3;
const T_SALV = 6;
const CELL = 16;
const GONE = 2e5; // buried or burned: off the map, but still counted among the dead
const N_RAT = 160, N_MOUND = 160, N_ASH = 80, N_LAT = 300;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const Y = new THREE.Vector3(0, 1, 0);
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Filth, rats, the dead in the street and the diseases that come with them.
 *
 * With the taps dry there is no flushing and no washing. Every household
 * slowly fouls its own nest (filth, 0..1), faster the more crowded it is;
 * a latrine dug in the yard takes most of that away. Bodies in the street
 * rot (not in the frost) and, with filth, bring rats. Rats get into the
 * stores. Filth, rot and rats make people ill, and in a crowded house an
 * illness passes from one to the next: that is how an epidemic starts.
 *
 * Groups deal with the dead near their home when it is quiet and light:
 * a party drags the bodies into a pile and either buries them in a mass
 * grave (slow, the digging is heard, impossible in frozen ground) or burns
 * them (needs wood; the fire, the smoke and the smell draw the dead from
 * far around for as long as it burns).
 */
export class Hygiene {
  constructor(game) { this.game = game; }

  build(scene) {
    const mk = (geo, color, n, rough = 0.95) => {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: rough }), n);
      m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
      return m;
    };
    const rat = new THREE.BoxGeometry(0.2, 0.13, 0.42).translate(0, 0.07, 0);
    const tail = new THREE.BoxGeometry(0.04, 0.03, 0.34).translate(0, 0.04, -0.36);
    this.ratMesh = mk(mergeBoxes([rat, tail]), 0x3a322b, N_RAT);
    this.ratMesh.castShadow = false;
    this.mound = mk(new THREE.SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0x6e5435, N_MOUND);
    this.ash = mk(new THREE.CylinderGeometry(1, 1.15, 0.12, 12).translate(0, 0.06, 0), 0x2b2724, N_ASH);
    // a plank privy over the pit
    const shed = new THREE.BoxGeometry(1.1, 2, 1.1).translate(0, 1, 0), roof = new THREE.BoxGeometry(1.35, 0.1, 1.4).translate(0, 2.08, 0.05);
    this.latMesh = mk(mergeBoxes([shed, roof]), 0x7d5f3c, N_LAT);
  }

  reset() {
    const P = this.game.peds;
    this.time = 0; this.acc = 0; this.jobT = 0; this.ratT = 0;
    this.jobs = []; this.pyres = []; this.graves = []; this.ashes = [];
    this.stats = { buried: 0, burned: 0, epidemics: 0, latrines: 0, ratStores: 0 };
    this.rot = new Float32Array(P.x.length);
    this.grid = new Map();
    this.rats = []; this.dirty = true;
    for (const b of this.game.buildings.list) if (b.sv) Object.assign(b.sv, { filth: 0, latrine: false, rats: 0, germ: 0, bodies: 0, rotting: 0, epi: false });
    for (const g of (this.game.groups ? this.game.groups.list : [])) { g.bodyJob = null; g.bodyT = -1e9; }
    this.ratMesh.count = 0; this.mound.count = 0; this.ash.count = 0; this.latMesh.count = 0;
  }

  update(dt) {
    const G = this.game, S = G.survival;
    this.time += dt;
    this.stepPyres(dt);
    this.stepRats(dt);
    if (!S || S.outbreakT < 0) return;
    this.acc += dt;
    if (this.acc >= 2) { const step = this.acc; this.acc = 0; this.scan(step); this.households(step); }
    if ((this.jobT -= dt) <= 0) { this.jobT = 5; this.think(); }
    if (this.dirty) this.draw();
  }

  // ------------------------------------------------------------------ the dead in the street
  /** rot the dead and bucket them into a coarse grid */
  scan(step) {
    const P = this.game.peds, t = this.game.climate.temp, rot = this.rot, grid = this.grid;
    // warm weather rots a body within a day or two; frost stops it
    const rr = t > 2 ? 0.5 + Math.min(1, t / 20) : t > -2 ? 0.25 : 0.03;
    grid.clear();
    for (let i = 0; i < P.count; i++) {
      if (P.zom[i] !== DEAD) { rot[i] = 0; continue; }
      const x = P.x[i], z = P.z[i];
      if (x > 9e4) continue;
      if (rot[i] < 0) continue; // already on a pyre
      rot[i] += step * rr;
      const w = rot[i] < DAY * 0.1 ? 0.2 : rot[i] > DAY * 8 ? 0.3 : 1; // fresh / rotting / picked clean
      const key = Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
      let c = grid.get(key);
      if (!c) { c = { n: 0, w: 0, sx: 0, sz: 0 }; grid.set(key, c); }
      c.n++; c.w += w; c.sx += x; c.sz += z;
    }
  }

  /** bodies and rot around (x, z): the 5x5 cells about it (about 40 m each way) */
  around(x, z) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let n = 0, w = 0, best = null;
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
      const c = this.grid.get((cx + dx) * 4096 + cz + dz);
      if (!c) continue;
      n += c.n; w += c.w;
      if (!best || c.w > best.w) best = c;
    }
    return { n, w, best };
  }

  // ------------------------------------------------------------------ households
  households(step) {
    const G = this.game, S = G.survival, P = G.peds, t = G.climate.temp;
    const days = step / DAY;
    for (const b of G.buildings.list) {
      const s = b.sv, res = s.res;
      if (!res) { if (s.filth) s.filth = Math.max(0, s.filth - days * 0.3); s.rats = Math.max(0, s.rats - days); s.germ = 0; continue; }
      const dist = S.districts[s.district], noWater = !dist.water && !s.well;
      const near = this.around(s.door.x, s.door.z);
      s.bodies = near.n; s.rotting = near.w;
      const crowd = (res + s.out) / Math.max(3, s.cap);
      // no flushing and no washing: the place fouls; a latrine pit takes most of that away
      const gain = (noWater ? 0.9 : 0.1) * (s.latrine ? 0.2 : 1) * (0.6 + crowd * 0.8) + Math.min(1, near.w / 10) * 0.5;
      const clean = (noWater ? 0.6 : 1.5) * s.filth;
      s.filth = clamp(s.filth + (gain - clean) * days);
      if (!s.latrine && noWater && res >= 2 && S.alert && S.intact(b) && rand() < step / (DAY * 0.2)) {
        s.latrine = true; this.stats.latrines++; this.dirty = true;
      }
      // rats follow filth and the dead; the cold keeps them down
      const ratT = (s.filth > 0.45 || near.w > 5 ? clamp((s.filth - 0.35) * 1.5 + near.w / 15) : 0) * (t < 0 ? 0.4 : 1);
      s.rats = clamp(s.rats + (ratT - s.rats) * Math.min(1, days / (ratT > s.rats ? 0.8 : 0.4)));
      if (s.rats > 0.2 && s.food > 0) {
        const lost = s.food * 0.06 * s.rats * days;
        s.food -= lost;
        if (!s.ratMsg && s.rats > 0.4 && s.grp) { s.ratMsg = true; this.stats.ratStores++; G.groups.say(s.grp, 'rats', `Rats have got into the ${s.grp.name} group's food`, false, 'warn'); }
      } else if (s.rats < 0.1) s.ratMsg = false;
      s.germ = clamp(s.filth * 0.7 + Math.min(1, near.w / 12) * 0.4 + s.rats * 0.5);
      // an epidemic: too many ill at once
      const bad = Math.max(3, Math.ceil(res * 0.3));
      if (!s.epi && s.sick >= bad) {
        s.epi = true; this.stats.epidemics++;
        const what = s.drinkRaw ? 'Cholera' : s.filth > 0.5 ? 'Dysentery' : s.cold ? 'Pneumonia' : 'A fever';
        const who = s.grp ? `the ${s.grp.name} group` : b.name;
        G.ui.radio('civil', `${what} is spreading through ${who}: ${s.sick} of ${res} are ill`, false, 'warn');
      } else if (s.epi && s.sick <= Math.max(0, res * 0.08)) s.epi = false;
    }
    if (P && this.rats.length === 0) this.ratT = 0;
  }

  /** how likely it is that one of them falls ill per person-day: filth, rot and rats, and the ill passing it on */
  risk(s, res, b) {
    const crowd = (res + (s.out || 0)) / Math.max(3, s.cap);
    const germ = s.germ || 0;
    // a doctor isolates the sick and sees that hands are washed: it spreads far less
    const SO = this.game.society, doc = SO && b ? (SO.doctorB(b) ? 0.6 : SO.lvlB(b, 'medic') * 0.3) : 0;
    return germ * 0.3 + (s.sick / Math.max(1, res)) * (0.25 + crowd * 0.8) * (0.5 + germ) * (1 - doc);
  }

  // ------------------------------------------------------------------ dealing with the dead
  think() {
    const G = this.game, GR = G.groups, P = G.peds, t = G.climate.temp;
    if (!GR) return;
    for (let k = this.jobs.length - 1; k >= 0; k--) {
      const j = this.jobs[k];
      if (this.time - j.t0 > 150) { this.jobs.splice(k, 1); j.g.bodyJob = null; } // they never came back to finish it
    }
    if (GR.night()) return;
    const taken = new Set();
    for (const j of this.jobs) for (const q of j.ids) taken.add(q);
    for (const g of GR.list) {
      if (g.bodyJob || this.time - (g.bodyT || -1e9) < DAY * 0.12) continue;
      const b = g.home, s = b.sv;
      if (!s || s.rotting < 2.5 || s.bodies < 3 || g.raider) continue;
      if (!GR.soc.free(g, 2)) continue;
      const near = this.around(s.door.x, s.door.z), c = near.best;
      if (!c || c.n < 2) continue;
      const sp = this.clear(c.sx / c.n, c.sz / c.n, 4);
      if (!sp) continue;
      const x = sp.x, z = sp.z;
      if (P.countZombies(x, z, 28) > 1) continue;
      // the bodies within reach of that spot
      const ids = [];
      for (let i = 0; i < P.count && ids.length < 30; i++) {
        if (P.zom[i] !== DEAD || this.rot[i] < 0 || P.x[i] > 9e4 || taken.has(i)) continue;
        if (Math.abs(P.x[i] - c.sx / c.n) < 18 && Math.abs(P.z[i] - c.sz / c.n) < 18) ids.push(i);
      }
      if (ids.length < 2) continue;
      const frozen = t < -1;
      const canBurn = s.wood >= ids.length * 0.3 + 1;
      const method = frozen || (ids.length >= 6 && canBurn) ? 'burn' : 'bury';
      if (method === 'burn' && !canBurn) continue; // frozen ground and no wood: they wait
      const job = { g, b, x, z, ids, method, out: 0, done: false, t0: this.time, dragT: 0 };
      const out = [];
      P.sendWork(b, T_SALV, () => ({ kind: 'bodies', bodies: job, x: x + (rand() - 0.5) * 4, z: z + (rand() - 0.5) * 4, work: 14 + Math.min(18, ids.length * 1.2) }), ids.length > 8 ? 3 : 2, out);
      if (!out.length) continue;
      job.out = out.length;
      for (const q of ids) taken.add(q);
      g.bodyJob = job; g.bodyT = this.time;
      this.jobs.push(job);
    }
  }

  /** the nearest spot to (x, z) with r metres clear of any building (a grave or a fire needs room) */
  clear(x, z, r) {
    const B = this.game.buildings.list;
    const ok = (px, pz) => {
      for (const b of B) if (!b.collapsed && px > b.min.x - r && px < b.max.x + r && pz > b.min.z - r && pz < b.max.z + r) return false;
      return true;
    };
    if (ok(x, z)) return { x, z };
    for (let d = 3; d <= 24; d += 3) for (let k = 0; k < 12; k++) {
      const a = k / 12 * Math.PI * 2 + d, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (ok(px, pz)) return { x: px, z: pz };
    }
    return null;
  }

  /** a party member at the bodies (groups.salvaging): drag them into a pile; digging is heard */
  working(i, t, dt) {
    const G = this.game, P = G.peds, j = t.bodies;
    if (j.done) return;
    if (rand() < dt * 0.8) {
      const k = j.ids.findIndex((q) => this.rot[q] >= 0 && P.zom[q] === DEAD);
      if (k >= 0) this.pile(j, j.ids[k]);
    }
    if (j.method === 'bury') {
      if (rand() < dt * 0.25) P.makeNoise(-1, P.x[i], P.z[i], 26, true);
      if (rand() < dt * 1.2 && G.isVisible(j.x, j.z)) G.fx.chips(_v.set(j.x + (rand() - 0.5) * 2, 0.4, j.z + (rand() - 0.5) * 2), 0x6e5435, 1, 3);
    }
  }
  pile(j, q) {
    const P = this.game.peds, a = rand() * Math.PI * 2, r = rand() * 1.3;
    P.x[q] = j.x + Math.cos(a) * r; P.z[q] = j.z + Math.sin(a) * r;
    P.y[q] = this.game.rubble.get(P.x[q], P.z[q]) + rand() * 0.5;
    P.hd[q] = rand() * Math.PI * 2;
    this.rot[q] = -1;
  }

  /** a party member is done (groups.salvaged): the first one to finish closes the job */
  finished(i, t) {
    const G = this.game, P = G.peds, j = t.bodies;
    j.out--;
    if (j.out <= 0) { const k = this.jobs.indexOf(j); if (k >= 0) this.jobs.splice(k, 1); j.g.bodyJob = null; }
    if (j.done) return;
    j.done = true;
    const ids = j.ids.filter((q) => P.zom[q] === DEAD && P.x[q] < 9e4);
    for (const q of ids) if (this.rot[q] >= 0) this.pile(j, q);
    const n = ids.length, g = j.g, GR = G.groups;
    if (!n) return;
    if (j.method === 'bury') {
      // handling the dead: blood that is still infectious, if the virus has learned to live on in them
      const V = G.virus;
      if (V && V.m.corpse) V.splash(i, V.m.corpse * Math.min(2, n / 6 + 0.5));
      for (const q of ids) { P.x[q] = P.z[q] = GONE; }
      const old = this.graves.find((m) => Math.hypot(m.x - j.x, m.z - j.z) < 4);
      if (old) old.n += n; else this.graves.push({ x: j.x, z: j.z, n, y: G.rubble.get(j.x, j.z), a: rand() * Math.PI });
      if (this.graves.length > N_MOUND) this.graves.shift();
      this.stats.buried += n; this.dirty = true;
      GR.say(g, 'bury', `The ${g.name} group buried ${n} bodies in a pit near their shelter`, false, 'info');
      g.success += 0.04;
    } else {
      const s = j.b.sv; s.wood = Math.max(0, s.wood - (n * 0.3 + 1));
      const dur = 40 + n * 3;
      this.pyres.push({ x: j.x, z: j.z, y: G.rubble.get(j.x, j.z), ids, t: 0, dur, noiseT: 0 });
      G.fx.fireAt(_v.set(j.x, G.rubble.get(j.x, j.z), j.z), dur, 0.8 + Math.min(0.8, n * 0.05));
      G.fx.smokeAt(_v.set(j.x, G.rubble.get(j.x, j.z) + 1, j.z), dur + 20, 2.5);
      P.makeNoise(-1, j.x, j.z, 70, true);
      this.stats.burned += n;
      GR.say(g, 'burn', `The ${g.name} group is burning ${n} bodies. The smoke can be seen for miles`, false, 'warn');
      g.success += 0.03;
    }
  }

  /** the fires: the smell and the smoke draw the dead for as long as they burn */
  stepPyres(dt) {
    const G = this.game, P = G.peds;
    for (let k = this.pyres.length - 1; k >= 0; k--) {
      const p = this.pyres[k];
      p.t += dt;
      if ((p.noiseT -= dt) <= 0) { p.noiseT = 3; P.makeNoise(-1, p.x, p.z, 80, true); }
      if (p.ids) for (const q of p.ids) if (P.zom[q] === DEAD && P.x[q] < 9e4 && rand() < dt * 0.02) P.y[q] = Math.max(G.rubble.get(P.x[q], P.z[q]), P.y[q] - 0.05); // the pile sinks
      if (p.t >= p.dur) {
        if (p.ids) for (const q of p.ids) if (P.zom[q] === DEAD && P.x[q] < 9e4) { P.x[q] = P.z[q] = GONE; }
        this.ashes.push({ x: p.x, z: p.z, y: p.y, r: 1.2 + Math.min(1.5, (p.ids ? p.ids.length : 4) * 0.08) });
        if (this.ashes.length > N_ASH) this.ashes.shift();
        this.pyres.splice(k, 1); this.dirty = true;
      }
    }
  }
  /** a fire at (x, z) not fed by the city's dead: the refugee camp burns its own */
  burnAt(x, z, dur) {
    const G = this.game;
    if (this.pyres.some((p) => Math.hypot(p.x - x, p.z - z) < 6)) return;
    const y = G.rubble.get(x, z);
    this.pyres.push({ x, z, y, ids: null, t: 0, dur, noiseT: 0 });
    G.fx.fireAt(_v.set(x, y, z), dur, 0.7);
    G.fx.smokeAt(_v.set(x, y + 1, z), dur + 20, 2.2);
  }

  // ------------------------------------------------------------------ rats
  stepRats(dt) {
    const G = this.game, cam = G.rig.target, mesh = this.ratMesh;
    if ((this.ratT -= dt) <= 0) {
      this.ratT = 2;
      // who has rats near the camera: filthy homes, and heaps of the dead
      const spots = [];
      for (const b of G.buildings.list) {
        const s = b.sv;
        if (!s || s.rats < 0.2 || Math.abs(s.door.x - cam.x) > 200 || Math.abs(s.door.z - cam.z) > 200) continue;
        spots.push({ x: s.door.x, z: s.door.z, n: Math.round(s.rats * 9), r: 6 });
      }
      for (const c of this.grid.values()) {
        if (c.w < 4) continue;
        const x = c.sx / c.n, z = c.sz / c.n;
        if (Math.abs(x - cam.x) < 200 && Math.abs(z - cam.z) < 200) spots.push({ x, z, n: Math.min(8, Math.round(c.w * (this.game.climate.temp < 0 ? 0.3 : 0.8))), r: 5 });
      }
      const keep = [];
      for (const sp of spots) {
        let have = this.rats.filter((r) => r.hx === sp.x && r.hz === sp.z);
        for (const r of have.slice(0, sp.n)) keep.push(r);
        for (let k = have.length; k < sp.n && keep.length < N_RAT; k++) keep.push({ hx: sp.x, hz: sp.z, r: sp.r, x: sp.x + (rand() - 0.5) * sp.r, z: sp.z + (rand() - 0.5) * sp.r, a: rand() * 6.28, go: 0 });
        if (keep.length >= N_RAT) break;
      }
      this.rats = keep;
    }
    const P = G.peds;
    let n = 0;
    for (const r of this.rats) {
      // scurry, freeze, scurry; scatter from anyone close
      r.go -= dt;
      if (r.go < -0.4 - rand() * 2) { r.go = 0.3 + rand() * 0.8; r.a += (rand() - 0.5) * 2.5; }
      const dx = r.x - r.hx, dz = r.z - r.hz;
      if (dx * dx + dz * dz > r.r * r.r) r.a = Math.atan2(-dx, -dz) + (rand() - 0.5);
      if (r.go > 0) {
        const sp = 3.2 * dt;
        r.x += Math.sin(r.a) * sp; r.z += Math.cos(r.a) * sp;
      }
      if (P.humanNear && rand() < dt * 0.5 && P.humanNear(r.x, r.z, 3)) { r.go = 1; r.a += Math.PI; }
      _q.setFromAxisAngle(Y, r.a);
      _m.compose(_v.set(r.x, G.rubble.get(r.x, r.z), r.z), _q, _s.set(1, 1, 1));
      mesh.setMatrixAt(n++, _m);
    }
    mesh.count = n;
    if (n) mesh.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ drawing
  draw() {
    this.dirty = false;
    const G = this.game;
    let n = 0;
    for (const m of this.graves) {
      const r = 1.2 + Math.min(3, Math.sqrt(m.n) * 0.55);
      _q.setFromAxisAngle(Y, m.a);
      _m.compose(_v.set(m.x, m.y - 0.05, m.z), _q, _s.set(r, 0.35 + Math.min(0.5, m.n * 0.03), r * 1.5));
      this.mound.setMatrixAt(n++, _m);
    }
    this.mound.count = n; this.mound.instanceMatrix.needsUpdate = true;
    n = 0;
    for (const a of this.ashes) { _m.compose(_v.set(a.x, a.y, a.z), _q.identity(), _s.set(a.r, 1, a.r)); this.ash.setMatrixAt(n++, _m); }
    this.ash.count = n; this.ash.instanceMatrix.needsUpdate = true;
    // privies: in the yard behind the house, beside where a generator would go
    n = 0;
    for (const b of G.buildings.list) {
      const s = b.sv;
      if (!s || !s.latrine || n >= N_LAT || !G.survival.intact(b)) continue;
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      const dx = cx - s.door.x, dz = cz - s.door.z, d = Math.hypot(dx, dz) || 1;
      const half = Math.abs(dx) > Math.abs(dz) ? (b.max.x - b.min.x) / 2 : (b.max.z - b.min.z) / 2;
      const x = cx + dx / d * (half + 1.4) + dz / d * 3, z = cz + dz / d * (half + 1.4) - dx / d * 3;
      _q.setFromAxisAngle(Y, Math.atan2(-dx, -dz));
      _m.compose(_v.set(x, G.rubble.get(x, z), z), _q, _s.set(1, 1, 1));
      this.latMesh.setMatrixAt(n++, _m);
    }
    this.latMesh.count = n; this.latMesh.instanceMatrix.needsUpdate = true;
    _c.set(0);
  }

  /** for the building tooltip */
  describe(s) {
    const parts = [];
    if (s.latrine) parts.push('latrine');
    if (s.filth > 0.6) parts.push('filthy'); else if (s.filth > 0.3) parts.push('getting dirty');
    if (s.rats > 0.3) parts.push('rats');
    if (s.bodies >= 3) parts.push(`${s.bodies} bodies nearby`);
    if (s.epi) parts.push('epidemic');
    return parts;
  }
}

/** merge box geometries (non-indexed position/normal only) */
function mergeBoxes(list) {
  const geos = list.map((g) => g.toNonIndexed());
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
