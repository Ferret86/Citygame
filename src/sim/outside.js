import * as THREE from 'three';
import { WORLD_HALF, CELL, FLOOR_H } from '../config.js';
import { rand } from '../util/rng.js';

const DAY = 480, HOUR = DAY / 24;
const HUMAN = 0, BITTEN = 1, DEAD = 3, DOWN = 2, HIDE = 4, RIDE = 5;
const T_SALV = 6;
const N_REGION = 262000, N_NATION = 38500000;
const N_CRATES = 12;
// the country beyond the map: the towns nearest first
const TOWNS = [
  { name: 'Ashby Cross', km: 14, pop: 6800 }, { name: 'Hollin', km: 19, pop: 3100 }, { name: 'Market Wenlow', km: 23, pop: 12400 },
  { name: 'Redmere', km: 31, pop: 8800 }, { name: 'Kingsferry', km: 38, pop: 41000 }, { name: 'Stanbridge', km: 52, pop: 96000 },
];
const CITIES = [{ name: 'Carrow', km: 120 }, { name: 'Port Elstead', km: 190 }, { name: 'the capital', km: 260 }];
const HEAD = (x, z) => (Math.abs(x) > Math.abs(z) ? (x < 0 ? 'west' : 'east') : z < 0 ? 'north' : 'south');

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

/**
 * The world beyond the cordon.
 *
 * Nobody outside knows about the outbreak until an infected person gets
 * out: a bitten driver fleeing before the roads close, a car that breaks
 * through the cordon, a survivor with a hidden bite. How likely a car is to
 * carry one depends on how many people in the city are bitten and still
 * walking around. Out there the first cases often get caught, early on: the
 * police and the hospitals stamp out a cluster of a few. Once there are more
 * than a few hundred they are overwhelmed, and it spreads through the county
 * (a quarter of a million people) and from there into the rest of the
 * country (38 million). Both run their course along a logistic curve: slow,
 * then explosive, then saturated.
 *
 * The help the region gets depends on all this. After the alarm it takes a
 * few hours to organise; then helicopters hover over survivor groups and
 * drop pallets of food, water, medicine and ammunition on parachutes (they
 * never land: a landing in the zone is too great a risk), and supply
 * convoys keep the army camp and the refugee camp going. The worse it
 * gets outside the rarer the flights, until the country has its own dead to
 * deal with and the relief stops for good.
 */
export class Outside {
  constructor(game) { this.game = game; }

  build(scene) {
    const geo = new THREE.BoxGeometry(1.3, 0.9, 1.3).translate(0, 0.45, 0);
    this.crateMesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x6f6a48, roughness: 0.9 }), N_CRATES);
    this.crateMesh.castShadow = true; this.crateMesh.frustumCulled = false;
    // the canopy: half a dome on its lines
    const can = new THREE.SphereGeometry(2.6, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(0, 4.2, 0);
    this.chute = new THREE.InstancedMesh(can, new THREE.MeshStandardMaterial({ color: 0xd8d2bf, roughness: 0.9, side: THREE.DoubleSide }), N_CRATES);
    this.chute.frustumCulled = false; this.chute.castShadow = true;
    scene.add(this.chute);
    scene.add(this.crateMesh);
    this.reset();
  }

  reset() {
    this.time = 0;
    this.carriers = 0; this.first = null; this.leaks = [];     // infected people who got out
    this.Ir = 0; this.In = 0;                                  // infected in the county / the rest of the country
    // playing as the virus: the living, the vaccinated, the infected and the destroyed, county and country
    this.ar = [{ N: N_REGION, H: N_REGION, V: 0, Z: 0, K: 0, b0: 0.4, t0: -1 }, { N: N_NATION, H: N_NATION, V: 0, Z: 0, K: 0, b0: 0.3, t0: -1 }];
    this.cum = 0;                                              // everyone infected outside so far
    this.contained = 0;                                        // outside clusters stamped out early
    this.aid = 0; this.ended = false; this.peak = 0;
    this.news = []; this.said = new Set();
    this.rescueT = 0; this.dropT = 0; this.supplyT = 0; this.footT = 0;
    this.flights = []; this.crates = [];
    this.evacuated = 0; this.flown = 0; this.drops = 0; this.lostFlights = 0; this.supplies = 0;
    this.hist = [];
    if (this.crateMesh) { for (let i = 0; i < N_CRATES; i++) { this.crateMesh.setMatrixAt(i, _m.makeScale(0, 0, 0)); this.chute.setMatrixAt(i, _m); } this.crateMesh.instanceMatrix.needsUpdate = true; this.chute.instanceMatrix.needsUpdate = true; }
  }

  get G() { return this.game; }
  clock() { const G = this.game, h = G.env.hour; return `D${G.climate.day + 1} ${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; }
  radio(ch, text, toast = false, kind = 'info') { this.game.ui.radio(ch, text, toast, kind); this.news.unshift({ t: this.clock(), text }); if (this.news.length > 12) this.news.pop(); }
  /** a mutation of the virus that changes the outside (1 when not playing the virus) */
  vm(k) { const V = this.game.virus; return V && V.on ? V.km(k) : 1; }
  once(key, fn) { if (this.said.has(key)) return; this.said.add(key); fn(); }

  // ------------------------------------------------------------ getting out
  /** how likely one person getting out now is to carry it unnoticed */
  carrierOdds() {
    const P = this.game.peds;
    const turning = Math.max(0, P.count - P.humans - P.zombies - P.dead);
    if (!P.zombies && !turning) return 0;
    // the bitten are the ones most desperate to get to a hospital outside
    return Math.min(0.6, (turning / Math.max(1, P.humans + turning)) * 3 + (P.zombies > 0 ? 0.002 : 0));
  }
  /** a car drove off the map (kind 'car') or broke through the cordon ('breakout') */
  car(kind, x, z) {
    if (!this.game.survival || this.game.survival.outbreakT < 0) return;
    const q = Math.min(0.9, this.carrierOdds() * (kind === 'breakout' ? 1.5 : 1) * this.vm('escape'));
    const p = 1 - Math.pow(1 - q, 1.6); // about 1.6 people to a car
    if (rand() < p) this.leak(kind === 'breakout' ? 'in a car that broke through the cordon' : 'in a car', x, z);
  }
  /** one person out of the region: bitten (known), or maybe hiding a bite */
  person(kind, bitten, x, z) {
    const p = bitten ? 1 : 0.03 * Math.min(1, this.carrierOdds() * 20 + 0.1) * this.vm('escape');
    if (rand() < p) this.leak('with survivors who drove out', x, z);
  }
  leak(how, x, z) {
    this.carriers++;
    if (this.game.virus) this.game.virus.onCarrier();
    const road = HEAD(x, z);
    const e = { t: this.time, at: this.clock(), how, road, town: TOWNS[(rand() * 3) | 0], due: this.time + HOUR * (1 + rand() * 3) };
    this.leaks.push(e);
    if (!this.first) {
      this.first = e;
      this.game.ui.toast(`An infected person has got out of the region ${how} (${road})`, 'bad');
      this.game.audio.tone(220, 0.4, 'sawtooth', 0.08, 0.6);
    } else if (this.carriers <= 8 || this.carriers % 10 === 0) this.game.ui.toast(`Another infected person got out ${how}`, 'warn');
  }

  // ------------------------------------------------------------ the spread
  /** the living outside the map (virus mode) */
  living() { return this.ar[0].H + this.ar[0].V + this.ar[1].H + this.ar[1].V; }
  /**
   * Playing as the virus the outside runs until no one is left. Each area
   * (the county, the country) has its living, its vaccinated and its
   * infected. The infected bite the living; the living destroy the infected,
   * harder once they are organised (a week or so after their first case) and
   * harder still with a vaccine in their arms. Once there is a vaccine the
   * living are vaccinated, and a bite only infects them when the virus has
   * shifted its coat. Some always hold out (bunkers, islands, the sea) unless
   * the virus has the mutation that finds them, and the last one in a hundred
   * are slow to find.
   */
  spreadVirus(dtH) {
    const V = this.game.virus, d = dtH / 24, A = this.ar;
    for (let k = this.leaks.length - 1; k >= 0; k--) {
      const e = this.leaks[k];
      if (this.time < e.due) continue;
      this.leaks.splice(k, 1);
      if (A[0].Z < 25 && rand() < 0.5 * this.vm('contain')) {
        this.contained++;
        this.once('cont' + this.contained, () => this.radio('news', this.contained === 1
          ? `${e.town.name}: police shot a man who attacked paramedics at a petrol station. The area has been sealed off`
          : `Another attack near ${e.town.name}: the person was stopped and the street sealed off`, false));
      } else {
        const n = Math.min(A[0].H, 1 + rand() * 2);
        A[0].Z += n; A[0].H -= n; this.cum += n;
        if (A[0].t0 < 0) A[0].t0 = this.time;
        this.once('case1', () => this.radio('news', `Several people attacked in ${e.town.name} (${e.town.km} km away). Police are asking residents to stay indoors`, true, 'warn'));
      }
    }
    const vac = V.vac.on, eff = V.vac.eff, B = V.outB(), D = V.outD(), floor = V.m.floor;
    for (let k = 0; k < 2; k++) {
      const a = A[k];
      if (a.Z < 0.05) { a.Z = 0; continue; }
      // the living get organised: a week after their first case they fight back in earnest
      const def = a.t0 < 0 ? 0.3 : Math.min(1, 0.3 + 0.7 * (this.time - a.t0) / (DAY * 8));
      const live = a.H + a.V;
      const reach = live > 0 ? Math.max(0, 1 - floor * a.N / live) : 0; // the holdouts nobody gets to
      const fin = live < 0.01 * a.N ? 0.3 : 1;                         // the last ones are hard to find
      const b = a.b0 * B * (k ? V.km('rN') : V.km('rR')) * fin * reach;
      const inf = Math.min(a.H, b * a.Z * a.H / a.N * d);
      const infV = Math.min(a.V, b * a.Z * a.V / a.N * (1 - eff) * d);
      // the ones the virus cannot reach dig in, then come out and clear the dead, harder every day
      const held = floor > 0 && live > 0 && live <= floor * a.N * 1.15;
      a.hold = held ? (a.hold || 0) + d : Math.max(0, (a.hold || 0) - d);
      if (held && a.hold > 2) this.once('hold' + k, () => this.radio('news', k ? 'Survivors across the country have dug in where the dead cannot reach them, and are starting to fight back' : 'Survivors in the county have dug in and are starting to clear the dead', true, 'warn'));
      const strike = held ? 0.25 * (1 + 0.3 * a.hold) / D * a.Z * d : 0;
      const kill = Math.min(a.Z, 0.7 / D * def * (vac ? 1.3 : 1) * a.Z * live / a.N * d + strike);
      a.H -= inf; a.V -= infV; a.Z += inf + infV - kill; a.K += kill; this.cum += inf + infV;
    }
    // people fleeing the county carry it into the rest of the country
    if (A[0].Z > 50 && A[1].H > 0) {
      const n = Math.min(A[1].H, 0.02 * V.m.flow * A[0].Z * d * A[1].H / A[1].N);
      A[1].Z += n; A[1].H -= n; this.cum += n;
      if (A[1].t0 < 0 && A[1].Z >= 1) A[1].t0 = this.time;
    }
    // the vaccine goes into arms, as long as the country still works
    if (vac) for (const a of A) {
      const ok = (a.H + a.V) / a.N > 0.3 ? 1 : 0.3;
      const n = a.H * 0.04 * ok * d;
      a.H -= n; a.V += n;
    }
    for (const a of A) { a.H = Math.max(0, a.H); a.V = Math.max(0, a.V); if (a.H + a.V < 0.5) { a.H = a.V = 0; } }
    this.Ir = A[0].Z; this.In = A[1].Z;
  }

  spread(dtH) {
    const S = this.game.survival;
    if (this.game.virus && this.game.virus.on) { this.spreadVirus(dtH); this.milestones(); this.relief(); return; }
    // carriers reach somewhere and turn: early, a cluster can be caught
    for (let k = this.leaks.length - 1; k >= 0; k--) {
      const e = this.leaks[k];
      if (this.time < e.due) continue;
      this.leaks.splice(k, 1);
      const resp = 1 / (1 + this.Ir / 300);
      if (this.Ir < 25 && rand() < 0.5 * resp * this.vm('contain')) {
        this.contained++;
        this.once('cont' + this.contained, () => this.radio('news', this.contained === 1
          ? `${e.town.name}: police shot a man who attacked paramedics at a petrol station. The area has been sealed off`
          : `Another attack near ${e.town.name}: the person was stopped and the street sealed off`, false));
      } else {
        this.Ir += 1 + rand() * 2;
        this.once('case1', () => this.radio('news', `Several people attacked in ${e.town.name} (${e.town.km} km away). Police are asking residents to stay indoors`, true, 'warn'));
      }
    }
    // the county
    if (this.Ir > 0) {
      const resp = 1 / (1 + this.Ir / 400);
      const r = 0.26 * (1 - 0.6 * resp) * this.vm('rR');
      this.Ir += (r * this.Ir * (1 - this.Ir / (N_REGION * 0.93))) * dtH; // some always hold out
      // a handful of cases can still burn out
      if (this.Ir < 6 && rand() < 0.06 * resp * dtH * this.vm('contain')) { this.Ir = 0; this.contained++; this.radio('news', 'The authorities say the attacks outside the city have been contained', false); }
    }
    // people fleeing the county carry it on
    if (this.Ir > 50) this.In += (this.Ir / N_REGION) * 1.2 * this.vm('flow') * dtH * (1 - this.In / N_NATION);
    if (this.In > 0) {
      const resp = 1 / (1 + this.In / 25000);
      this.In += 0.15 * (1 - 0.5 * resp) * this.vm('rN') * this.In * (1 - this.In / (N_NATION * 0.9)) * dtH;
    }
    this.Ir = Math.min(N_REGION, this.Ir); this.In = Math.min(N_NATION, this.In);
    this.milestones();
    this.relief();
  }
  relief() {
    const S = this.game.survival;
    // how much help the region still gets
    const fr = this.Ir / N_REGION, fn = this.In / N_NATION;
    const started = S.alert ? Math.min(1, (this.time - (this.alertT ?? this.time)) / (DAY * 0.3)) : 0;
    const strain = Math.max(0.15, 1 - 1.4 * fr) * Math.max(0, 1 - fn / 0.1);
    if (S.alert && this.alertT === undefined) this.alertT = this.time;
    const was = this.aid;
    this.aid = this.ended ? 0 : started * strain;
    this.peak = Math.max(this.peak, this.aid);
    if (this.peak > 0.3 && this.aid < 0.4 && was >= 0.4) this.radio('news', 'Relief flights and convoys into the quarantine zone are being cut back: they are needed elsewhere', true, 'warn');
    if (!this.ended && this.peak > 0.3 && strain < 0.03) {
      this.ended = true; this.aid = 0; this.endT = this.time;
      this.radio('army', 'All relief flights and supply convoys have been called off. You are on your own', true, 'bad');
    }
  }

  milestones() {
    const fr = this.Ir / N_REGION, fn = this.In / N_NATION, T = TOWNS;
    if (this.Ir > 60) this.once('r60', () => this.radio('news', `Outbreak confirmed in ${T[2].name}: the county is under quarantine. Hospitals in ${T[4].name} are overwhelmed`, true, 'warn'));
    if (this.Ir > 2500) this.once('r2k', () => this.radio('news', `${T[1].name} and ${T[3].name} have gone quiet. Refugees are jamming the motorway to ${CITIES[0].name}`, true, 'bad'));
    if (fr > 0.12) this.once('r12', () => this.radio('news', `The army has given up on ${T[5].name}. Burning towns are visible from the hills`, false, 'bad'));
    if (fr > 0.5) this.once('r50', () => this.radio('news', 'The county is lost: more of the dead than the living, the radio says', true, 'bad'));
    if (this.In > 200) this.once('n200', () => this.radio('news', `First cases in ${CITIES[0].name}, ${CITIES[0].km} km away`, true, 'warn'));
    if (this.In > 15000) this.once('n15k', () => this.radio('news', 'The government has declared a national emergency. All flights grounded, schools closed', true, 'bad'));
    if (fn > 0.01) this.once('n1', () => this.radio('news', `Martial law. Fighting in the streets of ${CITIES[1].name} and ${CITIES[2].name}`, true, 'bad'));
    if (fn > 0.06) this.once('n6', () => this.radio('news', 'Only the emergency broadcast is still on air, repeating the same message', true, 'bad'));
    if (fn > 0.2) this.once('n20', () => this.radio('news', 'The emergency broadcast has stopped. Static on every channel', true, 'bad'));
  }
  phase() {
    const fr = this.Ir / N_REGION, fn = this.In / N_NATION;
    if (!this.carriers) return { k: 0, txt: 'Contained', sub: 'No one infected has got out' };
    if (this.Ir < 1 && this.In < 1) return { k: 1, txt: this.leaks.length ? 'At risk' : 'Contained', sub: this.leaks.length ? 'Carriers on the loose outside' : 'Outside cases stamped out' };
    if (fn > 0.2) return { k: 5, txt: 'Collapse', sub: 'The whole country' };
    if (fn > 0.005) return { k: 4, txt: 'Nationwide', sub: 'Spreading across the country' };
    if (fr > 0.1) return { k: 3, txt: 'County overrun', sub: 'Spilling into the country' };
    return { k: 2, txt: 'Spreading', sub: 'Outbreak in the county' };
  }

  // ------------------------------------------------------------ relief
  /** an open spot to put a helicopter down near group g */
  lz(g) {
    const G = this.game, d = g.home.sv.door, T = G.traffic, P = G.peds;
    const L = T.laneNear(d.x, d.z, 70);
    const tries = [];
    if (L) for (const off of [0, 14, -14, 28, -28]) {
      const s = Math.max(4, Math.min(L.e.len - 4, L.s + off));
      tries.push({ x: L.e.sx + L.e.dx * s, z: L.e.sz + L.e.dz * s });
    }
    const b = g.home, cx = b.x0 + (b.nx * CELL) / 2, cz = b.z0 + (b.nz * CELL) / 2;
    const ax = d.x - cx, az = d.z - cz, al = Math.hypot(ax, az) || 1;
    tries.push({ x: d.x + (ax / al) * 18, z: d.z + (az / al) * 18 });
    for (const p of tries) {
      if (T.cars.some((c) => Math.abs(c.x - p.x) < 7 && Math.abs(c.z - p.z) < 7) || T.parked.some((c) => Math.abs(c.x - p.x) < 6 && Math.abs(c.z - p.z) < 6)) continue;
      if (G.buildings.list.some((o) => !o.collapsed && p.x > o.x0 - 3 && p.x < o.x0 + o.nx * CELL + 3 && p.z > o.z0 - 3 && p.z < o.z0 + o.nz * CELL + 3)) continue;
      if (P.countZombies(p.x, p.z, 30) > 4) continue;
      return p;
    }
    return null;
  }
  entry(p) {
    // they come in from the side of the map nearest the landing zone
    const H = WORLD_HALF - 6;
    if (Math.abs(p.x) > Math.abs(p.z)) return { x: Math.sign(p.x || 1) * H, z: p.z * 0.5 };
    return { x: p.x * 0.5, z: Math.sign(p.z || 1) * H };
  }

  pickGroup() {
    const GR = this.game.groups;
    let best = null, bs = 0;
    for (const g of GR.list) {
      const n = GR.size(g), s = g.home.sv;
      if (n < 2 || s.overrun || this.flights.some((f) => f.g === g) || this.crates.some((c) => c.g === g)) continue;
      const sc = Math.min(n, 20) * ((g.foodD < 3 ? 2 : 0.5) + (g.waterD < 3 ? 1.5 : 0.3) + (s.sick ? 1 : 0)) * (0.6 + rand() * 0.8);
      if (sc > bs) { bs = sc; best = g; }
    }
    return best;
  }
  /** hover well clear of the roofs around the drop point */
  hoverAt(p) {
    let top = 0;
    for (const o of this.game.buildings.list) {
      if (o.collapsed) continue;
      const x1 = o.x0 + o.nx * CELL, z1 = o.z0 + o.nz * CELL;
      const dx = Math.max(o.x0 - p.x, 0, p.x - x1), dz = Math.max(o.z0 - p.z, 0, p.z - z1);
      if (Math.hypot(dx, dz) < 16) top = Math.max(top, o.ny * FLOOR_H);
    }
    return Math.max(24, top + 12);
  }

  /** a relief helicopter: it hovers over the drop point and lowers a pallet on a parachute; it never lands */
  flyIn() {
    const G = this.game, A = G.armor;
    const g = this.pickGroup(); if (!g) return false;
    const p = this.lz(g); if (!p) return false;
    const e = this.entry(p);
    const n = this.flown + 1;
    const h = A.allocHeli([0.42, 0.47, 0.5], `Relief ${n}`, e.x, e.z);
    if (!h) return false;
    this.flown++;
    const hover = this.hoverAt(p);
    h.tgt = { x: p.x, z: p.z, land: false, fast: 55, hover };
    const f = { h, g, p, st: 'in', since: this.time, exit: e, hover };
    h.flight = f; this.flights.push(f);
    G.groups.say(g, 'drop' + n, `A relief helicopter is bringing supplies to the ${g.name} group at ${g.home.name}`, false, 'ok');
    if (g.soc) G.groups.soc.ev(g, 'A helicopter is bringing supplies');
    return true;
  }

  /** the outside helicopters, one step (armor calls this) */
  stepHeli(h, dt) {
    const G = this.game, P = G.peds, A = G.armor, f = h.flight;
    h.t += dt;
    h.rpm += (1 - h.rpm) * Math.min(1, dt * 0.5); h.rot += dt * 28 * h.rpm;
    if (!f) { A.freeHeli(h); return; }
    A.fly(h, dt); A.gunner(h, dt);
    if (f.st === 'in') {
      const d = Math.hypot(h.x - f.p.x, h.z - f.p.z), gy = A.ground(h.x, h.z);
      if (d < 3 && Math.hypot(h.vx, h.vz) < 2.5 && h.y < gy + f.hover + 2) {
        const c = this.crate(f.p.x, f.p.z, f.g, h.y - 2.5);
        if (c) { this.drops++; if (f.g.soc) G.groups.soc.ev(f.g, 'A pallet of supplies came down on a parachute'); }
        this.liftOff(f);
      } else if (this.time - f.since > 150) this.liftOff(f);
      return;
    }
    if (Math.abs(h.x) > WORLD_HALF - 20 || Math.abs(h.z) > WORLD_HALF - 20 || this.time - f.since > 120) { A.freeHeli(h); this.flights.splice(this.flights.indexOf(f), 1); }
  }
  liftOff(f) {
    f.st = 'out'; f.since = this.time;
    f.h.tgt = { x: f.exit.x, z: f.exit.z, land: false, fast: 60, hover: f.hover };
  }
  /** a blast or empty tank brought one down */
  downed(h) {
    const f = h.flight;
    this.lostFlights++;
    if (f) { const k = this.flights.indexOf(f); if (k >= 0) this.flights.splice(k, 1); }
    h.flight = null; h.outside = false; // the wreck stays where it fell
    this.radio('army', `${h.call} has gone down inside the quarantine zone`, true, 'bad');
  }

  // ------------------------------------------------------------ pallets
  crate(x, z, g, y = 0) {
    if (this.crates.length >= N_CRATES) this.crates.shift();
    const used = new Set(this.crates.map((c) => c.i));
    let i = 0; while (used.has(i)) i++;
    const c = { i, x, z, y, g, food: 40, water: 50, meds: 8, ammo: 120, t: this.time, out: 0, rot: rand() * 3, fall: y > 0 };
    this.crates.push(c);
    return c;
  }
  left(c) { return c.food + c.water + c.meds * 3 + c.ammo / 20; }
  fetch() {
    const G = this.game, GR = G.groups, P = G.peds;
    for (const c of [...this.crates]) {
      if (this.left(c) < 1 || this.time - c.t > DAY * 2) { this.crates.splice(this.crates.indexOf(c), 1); continue; }
      const g = c.g;
      if (!GR.list.includes(g) || c.out > 0 || c.fall || GR.night()) continue;
      if (P.countZombies(c.x, c.z, 20) > 2 || !GR.soc.free(g, 2)) continue;
      const out = [];
      P.sendWork(g.home, T_SALV, () => ({ kind: 'crate', crate: c, x: c.x + (rand() - 0.5) * 2, z: c.z + (rand() - 0.5) * 2, work: 2.5 }), 3, out);
      c.out = out.length;
    }
  }
  /** someone at the pallet loads up (groups.salvaged calls this) */
  unpack(i, t) {
    const P = this.game.peds, c = t.crate;
    c.out = Math.max(0, c.out - 1);
    if (!this.crates.includes(c)) return;
    const f = Math.min(5, c.food), w = Math.min(6, c.water), m = Math.min(2, c.meds), a = Math.min(30, c.ammo);
    c.food -= f; c.water -= w; c.meds -= m; c.ammo -= a;
    P.carryF[i] += f; P.carryW[i] += w; P.carryM[i] += m; P.carryA[i] += a;
  }

  // ------------------------------------------------------------ main loop
  update(dt) {
    const G = this.game, S = G.survival, M = G.military;
    this.time += dt;
    if (!S || S.outbreakT < 0) { this.draw(); return; }
    this.spread(dt / HOUR);
    // across the fields on foot, where no road runs: the cordon only closes roads
    if ((this.footT -= dt) <= 0) {
      this.footT = HOUR;
      const P = G.peds, open = M.active ? 1 - M.sealed / Math.max(1, M.blocks.length) : 1;
      const p = Math.min(0.95, (0.5 * open + 0.04) * Math.min(1, this.carrierOdds() * 6 + P.zombies / 400) * this.vm('escape'));
      if (rand() < p) this.leak(open > 0.5 ? 'on foot along a road' : 'on foot across the fields', (rand() - 0.5) * 2 * WORLD_HALF, (rand() - 0.5) * 2 * WORLD_HALF);
    }
    const a = this.aid;
    if (a > 0.05) {
      const night = G.env.state.night > 0.5 ? 1.8 : 1;
      if ((this.dropT -= dt) <= 0) { this.dropT = ((80 + rand() * 60) / a) * night; this.flyIn(); }
      if (M.active && M.camp.stage >= 1 && (this.supplyT -= dt) <= 0) {
        this.supplyT = DAY * 0.25;
        M.camp.ammo += Math.round(1500 * a); M.camp.fuel += Math.round(600 * a); this.supplies++;
        if (G.refuge) G.refuge.convoy(a);
        G.ui.radio('army', `A supply convoy reached the camp: ${Math.round(1500 * a)} rounds, ${Math.round(600 * a)} l of diesel`);
      }
    } else this.dropT = Math.max(this.dropT, 30);
    // pallets coming down: about 5 m/s under the canopy, drifting a little
    for (const c of this.crates) if (c.fall) {
      c.y -= dt * 5; c.x += dt * 0.6; c.rot += dt * 0.2;
      const gy = G.rubble.get(c.x, c.z) || 0;
      if (c.y <= gy) { c.y = gy; c.fall = false; }
    }
    this.fetch();
    if (((this.time / 5) | 0) !== this.lastH) { this.lastH = (this.time / 5) | 0; this.hist.push([this.Ir, this.In, this.aid]); if (this.hist.length > 240) this.hist.splice(0, 2); }
    this.draw();
  }

  /** what the radio does to a group's spirits (morale calls this) */
  moodFor(g, why) {
    const out = { hope: 0, fear: 0 };
    const S = this.game.survival; if (!S || !S.alert) return out;
    const fr = this.Ir / N_REGION, fn = this.In / N_NATION;
    if (this.ended) { out.hope -= 0.22; why('The radio says no one is coming', -0.7); }
    else if (this.aid > 0.4) {
      const R = this.game.refuge;
      out.hope += 0.05 + (R && R.state === 'open' ? 0.04 : 0);
      why(R && R.state === 'open' ? `The army runs a refugee camp (${R.pop} there)` : 'The radio says help is being organised', 0.3);
    }
    if (fn > 0.005) { out.hope -= 0.1; out.fear += 0.04; why('It is everywhere now, the radio says', -0.45); }
    else if (fr > 0.02) { out.hope -= 0.05; why('It has spread outside the city', -0.25); }
    return out;
  }

  draw() {
    const M = this.crateMesh; if (!M) return;
    for (let i = 0; i < N_CRATES; i++) { M.setMatrixAt(i, _m.makeScale(0, 0, 0)); this.chute.setMatrixAt(i, _m); }
    for (const c of this.crates) {
      const gy = this.game.rubble.get(c.x, c.z) || 0;
      const k = Math.max(0.35, Math.min(1, this.left(c) / 60));
      _q.setFromAxisAngle(_v.set(0, 1, 0), c.rot);
      M.setMatrixAt(c.i, _m.compose(_v.set(c.x, c.fall ? c.y : gy, c.z), _q, _s.set(1, k, 1)));
      if (c.fall) this.chute.setMatrixAt(c.i, _m.compose(_v.set(c.x, c.y, c.z), _q, _s.set(1, 1, 1)));
    }
    M.instanceMatrix.needsUpdate = true; this.chute.instanceMatrix.needsUpdate = true;
  }

  /** the numbers for the panel */
  info() {
    const ph = this.phase();
    return {
      ph, first: this.first, carriers: this.carriers, pending: this.leaks.length, contained: this.contained,
      Ir: this.Ir, In: this.In, fr: this.Ir / N_REGION, fn: this.In / N_NATION, NR: N_REGION, NN: N_NATION,
      aid: this.aid, ended: this.ended, alert: this.game.survival && this.game.survival.alert,
      evacuated: this.evacuated, flown: this.flown, drops: this.drops, lost: this.lostFlights, supplies: this.supplies,
      news: this.news, hist: this.hist, towns: TOWNS,
    };
  }
}
