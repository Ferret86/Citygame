import { rand } from '../util/rng.js';
import { WORLD_HALF } from '../config.js';

/**
 * Survivor vehicles.
 *
 * A group of five or more wants a car. They pick one that was left in the
 * street or is still parked near their base, walk out with a can or two of
 * fuel and some tools, and try to get it going: a mechanic does it quickly and
 * can even fix a crashed one; without one it takes longer and sometimes the
 * thing just won't start. Then it lives at the kerb outside their base.
 *
 * What they use it for:
 *  - supply runs to places too far to walk to (a supermarket across town, a
 *    farm, a petrol station when the tank runs low). The engine is loud and
 *    draws the dead; the crew stays out of reach while they drive, but they
 *    have to get out to load up.
 *  - moving the group: when a group leaves for the countryside, as many as fit
 *    ride and the rest walk.
 *  - getting out: a group that has given up on the place may try to drive out
 *    of the region. If the army has closed the road, they turn back or try to
 *    get round the roadblock across the fields, under fire.
 * Fuel comes from the group's cans, from other cars' tanks and from the pumps.
 */
const DAY = 480;
const HUMAN = 0, BITTEN = 1, HIDE = 4, DOWN = 2;
const T_NONE = 0, T_RETURN = 4, T_SALV = 6;
const SEATS = 5;
const MODEL = ['hatchback', 'saloon', 'estate', 'van', 'pickup'];

export class Motor {
  constructor(game, groups) { this.game = game; this.GR = groups; this.reset(); }
  get T() { return this.game.traffic; }
  get P() { return this.game.peds; }
  get S() { return this.game.survival; }
  reset() { this.pool = []; this.claimT = 0; }

  // ------------------------------------------------------------------ getting a car
  /** cars that could be got going within r of (x, z) */
  candidates(x, z, r, mech) {
    const T = this.T, out = [];
    const ok = (c) => c.alive && !c.owner && !c.prio && !c.mil && !c.svc && !c.turn && !c.off && !c.bogged && !(c.claimed && this.GR.time - c.claimed < 200) && !(c.dud && mech < 0.4) && (!c.crashed || mech > 0.4) && c.type === 0 && c.fuel > -1;
    for (const c of T.parked) if (ok(c)) { const d = Math.hypot(c.x - x, c.z - z); if (d < r) out.push({ c, d }); }
    for (const c of T.cars) if (c.abandoned && ok(c)) { const d = Math.hypot(c.x - x, c.z - z); if (d < r) out.push({ c, d }); }
    return out;
  }

  /** is a party still out after a car? one that hasn't got there in 200 s gives up */
  partyOut(g) {
    const ids = g.carPartyIds; if (!ids) return false;
    const P = this.P;
    const live = ids.filter((i) => P.zom[i] === HUMAN && P.chop[i] && P.chop[i].motor && P.chop[i].car);
    if (!live.length) { g.carPartyIds = null; return false; }
    if (this.GR.time - g.carParty > 200 && live.every((i) => P.chopT[i] === 0)) {
      for (const i of live) { P.task[i] = 4; P.chop[i] = null; }
      g.carPartyIds = null;
      if (g.soc) this.GR.soc.ev(g, 'Gave up on getting to the car: too far');
      return false;
    }
    return true;
  }
  want(g) { const n = this.GR.size(g); return n >= 14 ? 2 : n >= 5 ? 1 : 0; }
  /** a group decides it wants a(nother) vehicle */
  acquire(g) {
    const s = g.home.sv, n = this.GR.size(g), mech = this.GR.soc.lvl(g, 'mechanic');
    const want = this.want(g);
    const have = this.pool.filter((v) => v.g === g).length + (this.partyOut(g) ? 1 : 0);
    if (have >= want || s.res < 4 || this.GR.night() || !this.GR.soc.free(g, 3)) return false;
    const d0 = s.door;
    const list = this.candidates(d0.x, d0.z, 170, mech);
    if (!list.length) return false;
    // nearer and fuller first; a crash needs a mechanic and more time
    list.sort((a, b) => (a.d - a.c.fuel * 3 + (a.c.crashed ? 60 : 0)) - (b.d - b.c.fuel * 3 + (b.c.crashed ? 60 : 0)));
    const c = list[0].c;
    const work = (c.crashed ? 70 : 25) * (1.6 - mech) + rand() * 10;
    c.claimed = this.GR.time;
    const party = [];
    const side = rand() < 0.5 ? 1 : -1;
    this.P.sendWork(g.home, T_SALV, () => ({ kind: 'car', motor: true, car: c, g, x: c.x + Math.cos(c.heading) * 2.2 * side, z: c.z - Math.sin(c.heading) * 2.2 * side, work }), 2, party);
    if (!party.length) { c.claimed = 0; return false; }
    // a can of fuel to get it home
    if (s.fuel >= 1 && c.fuel < 15) { this.P.carryU[party[0]] += 1; s.fuel -= 1; }
    g.carParty = this.GR.time; g.carPartyIds = party;
    if (g.soc) this.GR.soc.ev(g, `${party.length} went to get ${c.crashed ? 'a crashed car' : 'a car'} going`);
    return true;
  }

  /** the party has worked on the car long enough: does it start? */
  fixed(i, t) {
    const c = t.car, g = t.g, P = this.P;
    if (!c || c.owner || !c.alive || !this.GR.list.includes(g)) return true;
    g.carParty = 0;
    if (this.pool.filter((v) => v.g === g).length >= this.want(g)) { c.claimed = 0; return true; } // one is enough after all
    const T = this.T, mech = this.GR.soc.lvl(g, 'mechanic');
    if (rand() > 0.72 + mech * 0.3) {
      c.claimed = 0; c.dud = true;
      if (g.soc) this.GR.soc.ev(g, 'Couldn\'t get the car to start');
      return true;
    }
    // pour in what they carried
    for (const j of this.partyOf(t)) { if (P.carryU[j] > 0) { c.fuel = Math.min(c.tank, c.fuel + P.carryU[j] * 20); P.carryU[j] = 0; } }
    if (c.fuel < 4) {
      // drain a neighbour's tank with a hose
      const d = T.donorNear(c.x, c.z, 40, c);
      if (d) { const l = Math.min(c.tank * 0.6 - c.fuel, d.fuel); c.fuel += l; d.fuel -= l; this.game.stats.siphoned++; }
    }
    if (c.fuel < 3) { c.claimed = 0; if (g.soc) this.GR.soc.ev(g, 'Got a car going, but there is no fuel for it'); return true; }
    const v = { c, g, mode: 'home', crew: [], name: `${this.colour(c)} ${c.crashed ? 'dented ' : ''}${MODEL[(rand() * MODEL.length) | 0]}`, trips: 0, t: this.GR.time };
    c.owner = g; c.motor = v; c.claimed = 0;
    if (c.crashed) { c.crashed = false; }
    this.pool.push(v);
    // in: the party drives it home
    for (const j of this.partyOf(t)) if (Math.hypot(P.x[j] - c.x, P.z[j] - c.z) < 25 && P.zom[j] === HUMAN) this.board(v, j);
    if (!v.crew.includes(i) && P.zom[i] === HUMAN) this.board(v, i);
    if (!this.launch(v)) { this.unloadAll(v, c.x, c.z); this.park(v, true); }
    else this.drive(v, g.home.sv.door, 'home');
    this.GR.say(g, 'car' + c.uid, `The ${g.name} group has got a ${v.name} running`);
    if (g.soc) this.GR.soc.ev(g, `Got a ${v.name} running (${Math.round(c.fuel)} L)`);
    return true;
  }
  partyOf(t) {
    const P = this.P, out = [];
    for (let j = 0; j < P.count; j++) if (P.chop[j] && P.chop[j].car === t.car && P.zom[j] === HUMAN) out.push(j);
    return out;
  }
  colour(c) {
    const h = c.color.getHex(), names = { 0xf2f2f0: 'white', 0xd23c33: 'red', 0x2f5fa8: 'blue', 0xf0c93a: 'yellow', 0x1f2328: 'black', 0xb7bcc2: 'silver', 0x3d7a4f: 'green', 0xe8e4da: 'cream', 0x7d3f8c: 'purple', 0xe07b39: 'orange', 0x5bb2d6: 'light blue', 0x9aa3ab: 'grey' };
    return names[h] || 'battered';
  }

  // ------------------------------------------------------------------ in and out of traffic
  /** from the kerb (or the spot it was left in) back onto the road */
  launch(v) {
    const T = this.T, c = v.c;
    if (!T.parked.includes(c)) {
      if (c.abandoned) { c.abandoned = false; c.crashT = 0; c.v = 0; c.stuck = 0; c.blocked = 0; c.decided = false; c.leaving = false; c.panic = 0; }
      if (!T.cars.includes(c)) return false;
      return true;
    }
    const best = T.laneNear(c.x, c.z, 40);
    if (best && best.e.block !== undefined) return false;
    if (!best || best.e.cars.some((o) => Math.abs(o.s - best.s) < 9)) return false;
    T.parked.splice(T.parked.indexOf(c), 1);
    Object.assign(c, { parked: false, abandoned: false, crashed: false, edge: best.e, s: best.s, v: 0, turn: null, next: null, off: null, vmax: T.types[0].vmax * 0.9, leaving: false, decided: false, panic: 0, stuck: 0, blocked: 0, hold: 0, dest: null });
    T.constructor.onEdge(best.e, best.s, c); c.heading = c.h; c.y = 0;
    c.next = T.pickNext(best.e, c);
    best.e.cars.push(c); T.cars.push(c);
    return true;
  }
  /** drive to the road by p; then mode `arrive` */
  drive(v, p, arrive) {
    const T = this.T, c = v.c, L = T.laneNear(p.x, p.z, 120);
    if (!L) return false;
    v.mode = 'drive'; v.arrive = arrive; v.goal = p; v.since = this.GR.time; v.at = false;
    c.hold = 0; c.holdFn = null; c.leaving = false;
    T.sendTo(c, L.e, L.s, 0.1, (cc) => { cc.hold = 1e6; cc.dest = null; v.at = true; });
    return true;
  }
  /** pull in at the kerb and switch off */
  park(v, here = false) {
    const T = this.T, c = v.c;
    v.mode = 'home'; v.at = false;
    if (T.parked.includes(c)) return;
    const i = T.cars.indexOf(c); if (i >= 0) T.cars.splice(i, 1);
    T.release(c);
    if (!here && c.edge && !c.off) { c.x += c.edge.rx * 2.6; c.z += c.edge.rz * 2.6; }
    Object.assign(c, { parked: true, v: 0, dest: null, hold: 0, holdFn: null, turn: null, off: null, abandoned: false });
    const gi = c.t.glowBase + c.idx; T.headGlow.hide(gi); T.tailGlow.hide(gi);
    c.y = T.gTop(c.x, c.z);
    T.place(c); T.parked.push(c);
  }
  board(v, i) { this.P.board(i, v.c); if (!v.crew.includes(i)) v.crew.push(i); }
  /** everyone gets out at (x, z); those with a home walk in */
  unloadAll(v, x, z, home = true) {
    const P = this.P;
    for (const i of v.crew) {
      if (P.zom[i] !== HUMAN || !P.isRiding(i)) continue;
      P.unboard(i, x + (rand() - 0.5) * 3, z + (rand() - 0.5) * 3);
      if (home && P.home[i] >= 0) { P.task[i] = T_RETURN; P.chop[i] = null; }
      else { P.task[i] = T_NONE; P.chop[i] = null; P.home[i] = -1; P.seekShelter(i); }
    }
    v.crew = [];
  }
  crewAlive(v) { return v.crew.filter((i) => this.P.zom[i] === HUMAN && this.P.isRiding(i)); }

  // ------------------------------------------------------------------ jobs
  /** somewhere too far to walk that is worth the fuel */
  pickRun(g, v) {
    const B = this.game.buildings.list, P = this.P, s = g.home.sv, d0 = s.door;
    const lowFuel = v.c.fuel < v.c.tank * 0.4;
    let best = null, bs = 0;
    for (const b of B) {
      if (b === g.home || b.collapsed || b.intact < b.total * 0.4 || b.sv.overrun) continue;
      if (P.occH[b.id] > 0) continue; // somebody lives there
      const d = Math.hypot(b.sv.door.x - d0.x, b.sv.door.z - d0.z);
      if (d < 140 || d > 1100) continue;
      const bv = b.sv;
      let val = bv.food * (g.foodD < 3 ? 1.4 : 0.8) + bv.water * (g.waterD < 3 ? 1 : 0.3) + bv.meds * (s.sick ? 4 : 1.2) + bv.ammo * 0.15 + bv.fuel * (lowFuel || (s.gen && s.fuel < 3) ? 6 : 1.5);
      if (b.type === 'Petrol Station' && lowFuel) val += 40;
      if (val < 12) continue;
      const sc = Math.min(val, 80) / (d + 250) - P.countZombies(bv.door.x, bv.door.z, 30) * 0.004;
      if (sc > bs) { bs = sc; best = b; }
    }
    return best;
  }

  think() {
    const GR = this.GR, P = this.P, T = this.T;
    // the pool: lost, wrecked or left behind
    for (const v of [...this.pool]) {
      const c = v.c;
      const gone = !c.alive || (!T.cars.includes(c) && !T.parked.includes(c));
      if (gone || !GR.list.includes(v.g)) {
        if (gone) { const at = { x: c.x, z: c.z }; for (const i of this.crewAlive(v)) this.hurt(i, 0.6, v.g); this.unloadAll(v, at.x, at.z, false); if (v.g.soc) GR.soc.ev(v.g, `Lost the ${v.name}`); }
        else if (v.mode !== 'escape') this.unloadAll(v, c.x, c.z, false);
        this.drop(v); continue;
      }
    }
    for (const g of GR.list) {
      if (!g.soc || GR.size(g) < 5) continue;
      const vs = this.pool.filter((v) => v.g === g);
      if (vs.length < 2 && ((this.claimT += 1) & 3) === 0) this.acquire(g);
      for (const v of vs) if (v.mode === 'home') this.atHome(g, v);
    }
  }

  /** a parked car: top it up, maybe send it out */
  atHome(g, v) {
    const c = v.c, s = g.home.sv, GR = this.GR;
    // keep it near the door if the group has moved
    if (v.homeId !== undefined && v.homeId !== g.home.id && this.GR.soc.free(g, 1)) {
      const k = this.homeFolk(g, 1);
      if (k.length && this.launch(v)) { for (const i of k) this.board(v, i); this.drive(v, s.door, 'home'); return; }
    }
    if (c.fuel < c.tank * 0.5 && s.fuel >= 1 && !(s.gen && s.fuel + s.diesel < 3)) { s.fuel -= 1; c.fuel = Math.min(c.tank, c.fuel + 20); }
    if (GR.night() || c.fuel < 12 || !GR.soc.free(g, 2) || GR.time - (v.back || -1e9) < 60) return;
    // escape: a group that has given up, while the road might still be open
    const m = g.mood;
    if (m && m.hope < 0.22 && m.fear > 0.3 && c.fuel > 25 && rand() < 0.06) { this.escape(g, v); return; }
    // supply run when something is short
    const need = g.foodD < 4 || (s.sick > 0 && s.meds < 2) || (!s.well && g.waterD < 3) || c.fuel < c.tank * 0.4 || (s.gen && s.fuel < 2);
    if (!need || rand() > 0.35) return;
    const t = this.pickRun(g, v);
    if (!t) return;
    const crew = this.homeFolk(g, Math.min(3, s.res - 1));
    if (crew.length < 2 || !this.launch(v)) { for (const i of crew) { this.P.task[i] = T_NONE; this.P.chop[i] = null; } return; }
    for (const i of crew) { this.board(v, i); this.arm(g, i); }
    v.target = t; v.trips++;
    this.drive(v, t.sv.door, 'loot');
    GR.say(g, 'run' + v.c.uid, `The ${g.name} group is driving out to ${t.name}`);
    if (g.soc) GR.soc.ev(g, `Supply run to ${t.name} in the ${v.name}`);
  }
  arm(g, i) { const s = g.home.sv; if (s.ammo >= 6 && this.P.gun[i] <= 0) { const r = Math.min(8, Math.floor(s.ammo / 3)); this.P.gun[i] = r; s.ammo -= r; } }
  homeFolk(g, k) {
    const P = this.P, b = g.home, out = [];
    let h = P.headH[b.id];
    while (h >= 0 && out.length < k) { if (P.zom[h] === HUMAN && P.home[h] === b.id && P.state[h] === HIDE && !P.task[h]) out.push(h); h = P.nextH[h]; }
    // they are now out on group business
    for (const i of out) { P.task[i] = T_SALV; P.chop[i] = { kind: 'ride', motor: true }; }
    return out;
  }

  /** moving house: as many as fit ride with the group's vehicles */
  convoy(g, from, to) {
    const vs = this.pool.filter((v) => v.g === g && v.mode === 'home');
    if (!vs.length) return 0;
    const P = this.P;
    let rode = 0;
    for (const v of vs) {
      if (v.c.fuel < 6) continue;
      const folk = [];
      let h = P.headH[from.id];
      while (h >= 0 && folk.length < SEATS) { if (P.zom[h] === HUMAN && P.home[h] === from.id && P.state[h] === HIDE && !P.task[h]) folk.push(h); h = P.nextH[h]; }
      if (!folk.length || !this.launch(v)) continue;
      const s = from.sv, k = Math.max(1, P.occH[from.id]);
      for (const i of folk) {
        // their share of the supplies goes in the boot
        P.carryF[i] = Math.min(6, s.food / k); P.carryW[i] = Math.min(6, s.water / k); P.carryA[i] = Math.min(20, s.ammo / k); P.carryM[i] = Math.min(6, s.meds / k); P.carryU[i] = Math.min(2, Math.floor(s.fuel / k));
        s.food -= P.carryF[i]; s.water -= P.carryW[i]; s.ammo -= P.carryA[i]; s.meds -= P.carryM[i]; s.fuel -= P.carryU[i];
        P.home[i] = to.id; P.task[i] = T_RETURN; P.chop[i] = null;
        this.board(v, i); rode++;
      }
      this.drive(v, to.sv.door, 'home');
    }
    return rode;
  }

  /** drive out of the region */
  escape(g, v) {
    const crew = this.homeFolk(g, SEATS);
    if (crew.length < 2 || !this.launch(v)) { for (const i of crew) { this.P.task[i] = T_NONE; this.P.chop[i] = null; } return; }
    const s = g.home.sv, P = this.P;
    for (const i of crew) { this.board(v, i); P.carryF[i] = Math.min(3, s.food / 6); s.food -= P.carryF[i]; }
    v.mode = 'escape'; v.since = this.GR.time; v.from = g;
    const c = v.c;
    c.hold = 0; c.dest = null; c.leaving = true; c.decided = false;
    c.next = this.T.pickNext(c.edge, c);
    this.GR.say(g, 'flee' + c.uid, `${crew.length} of the ${g.name} group are trying to drive out of the region`, true, 'warn');
    GR_ev(this.GR, g, `${crew.length} left in the ${v.name} to try and get out`);
  }

  /** traffic: a car of ours has reached a closed roadblock */
  atBlock(c) {
    const v = c.motor; if (!v) return false;
    c.decided = true;
    if (v.mode === 'escape' && rand() < 0.65) {
      c.breakout = true; c.leaving = false; c.panic = 30;
      const e = c.edge, R = WORLD_HALF - 10;
      this.T.goOff(c, e.dx ? Math.sign(e.dx) * R : c.x + (rand() - 0.5) * 60, e.dz ? Math.sign(e.dz) * R : c.z + (rand() - 0.5) * 60);
      this.game.military.onBreakout(c);
      GR_ev(this.GR, v.g, `The ${v.name} is trying to get round the army roadblock`);
      return true;
    }
    // turn back home
    c.leaving = false; c.wantU = true;
    if (v.mode === 'escape') { v.mode = 'drive'; GR_ev(this.GR, v.g, `The ${v.name} turned back at the roadblock`); this.rejoin(v); }
    this.drive(v, v.g.home.sv.door, 'home');
    return true;
  }
  /** escapees who come back are taken in again */
  rejoin(v) { const P = this.P; for (const i of this.crewAlive(v)) { P.home[i] = v.g.home.id; P.task[i] = T_SALV; P.chop[i] = { kind: 'ride', motor: true }; } }

  /** traffic: the car is gone (off the map, or removed) */
  gone(c) {
    const v = c.motor; if (!v) return;
    const W = WORLD_HALF - 40, P = this.P;
    if (Math.abs(c.x) > W || Math.abs(c.z) > W) {
      // through: they're out of our story
      const n = this.crewAlive(v).length;
      for (const i of this.crewAlive(v)) { const bit = P.zom[i] === BITTEN; P.ride[i] = null; P.zom[i] = 3; P.state[i] = DOWN; P.x[i] = P.z[i] = 1e5; P.home[i] = -1; P.task[i] = 0; this.GR.soc.left(i, 'got out of the region'); if (this.game.outside) this.game.outside.person('crew', bit, c.x, c.z); }
      v.crew = [];
      this.game.stats.escaped += n;
      this.GR.say(v.g, 'out' + c.uid, `${n} survivors of the ${v.g.name} group got out of the region`, true, 'info');
      GR_ev(this.GR, v.g, `${n} got out of the region in the ${v.name}`);
    } else if (this.crewAlive(v).length) this.unloadAll(v, c.x, c.z, v.mode !== 'escape');
    this.drop(v);
  }
  /** traffic: the car stopped for good (no fuel, stuck, driver shot) */
  abandoned(c) {
    const v = c.motor; if (!v) return;
    const P = this.P, G = this.game;
    const shot = c.hits >= 3;
    if (shot) {
      // the soldiers hit the driver; the rest run for it
      const crew = this.crewAlive(v);
      for (let k = 0; k < crew.length; k++) if (k === 0 || rand() < 0.35) this.hurt(crew[k], 1, v.g, 'was shot at the roadblock');
      GR_ev(this.GR, v.g, `The ${v.name} was shot up at the roadblock`);
      this.GR.say(v.g, 'shot' + c.uid, `Soldiers fired on a car of the ${v.g.name} group at the roadblock`, true, 'bad');
    } else GR_ev(this.GR, v.g, `The ${v.name} ${c.fuel <= 0 ? 'ran dry' : 'got stuck'}: they walk back`);
    this.unloadAll(v, c.x, c.z, v.mode !== 'escape');
    c.owner = null; c.motor = null;
    this.pool.splice(this.pool.indexOf(v), 1);
    G.stats.carsLost = (G.stats.carsLost || 0) + 1;
  }
  hurt(i, p, g, cause = 'died in the car') {
    const P = this.P;
    if (P.zom[i] !== HUMAN || rand() > p) return;
    if (P.isRiding(i)) { const c = P.ride[i]; P.unboard(i, c.x, c.z); }
    P.zom[i] = BITTEN; P.state[i] = DOWN; P.fall[i] = 0; P.kvx[i] = P.kvz[i] = P.kvy[i] = 0; P.knock[i] = 10 + rand() * 20; P.infected++;
    this.GR.soc.died(i, cause);
    if (P.home[i] >= 0) this.GR.loss(P.home[i], false);
  }
  drop(v) {
    const c = v.c; if (c) { c.owner = null; c.motor = null; c.leaving = false; }
    const k = this.pool.indexOf(v); if (k >= 0) this.pool.splice(k, 1);
  }

  /** every frame: arrivals, the loot stop, noise */
  update(dt) {
    const P = this.P, G = this.game, S = this.S;
    for (const v of [...this.pool]) {
      const c = v.c;
      if (!c.alive) continue;
      // the engine carries
      if (!c.parked && c.v > 1 && rand() < dt * 0.7) P.makeNoise(-1, c.x, c.z, 40, true);
      if (v.mode === 'escape' && this.GR.time - v.since > 420) { this.rejoin(v); this.drive(v, v.g.home.sv.door, 'home'); GR_ev(this.GR, v.g, `The ${v.name} found no way out and is coming back`); continue; }
      if (v.mode === 'drive') {
        if (this.GR.time - v.since > 300 && !v.at) { this.unloadAll(v, c.x, c.z); this.park(v, true); continue; } // lost its way: walk
        if (!v.at) continue;
        if (v.arrive === 'home') {
          const d = v.g.home.sv.door;
          this.unloadAll(v, d.x, d.z);
          this.park(v); v.back = this.GR.time; v.homeId = v.g.home.id;
        } else if (v.arrive === 'loot') { v.mode = 'loot'; v.stop = 0; }
        else if (v.arrive === 'refuge') {
          // the car is left by the camp gate: those in it go in
          for (const i of this.crewAlive(v)) { P.ride[i] = null; G.refuge.fromCar(i); }
          v.crew = [];
          this.park(v, true); this.drop(v);
          if (v.g.soc && this.GR.list.includes(v.g)) this.GR.soc.ev(v.g, `The ${v.name} reached the refugee camp`);
        }
      } else if (v.mode === 'loot') {
        const t = v.target, crew = this.crewAlive(v);
        v.stop += dt;
        // out of the car and into the building: the dead come to the noise
        const z = P.countZombies(c.x, c.z, 18);
        if (z > 0 && rand() < dt * z * 0.02) { const i = crew[(rand() * crew.length) | 0]; if (i !== undefined) { if (P.gun[i] > 0) { const zz = P.nearestZombie(c.x, c.z, 18); if (zz >= 0) P.fireAt(i, zz, true); } else this.hurt(i, 0.5, v.g, `was bitten at ${t.name}`); } }
        if (v.stop > 22 || !crew.length || z > 8) {
          if (t.type === 'Petrol Station' && !t.collapsed) { const l = Math.min(c.tank - c.fuel, t.sv.fuel * 20); if (l > 0) { c.fuel += l; t.sv.fuel -= l / 20; G.stats.refuels++; } }
          // a car boot holds a lot more than two arms
          if (z <= 8) for (const i of crew) { S.take(i, t); const f = P.carryF[i], w = P.carryW[i], a = P.carryA[i], m = P.carryM[i], u = P.carryU[i]; S.take(i, t); P.carryF[i] += f; P.carryW[i] += w; P.carryA[i] += a; P.carryM[i] += m; P.carryU[i] += u; }
          GR_ev(this.GR, v.g, z > 8 ? `Had to leave ${t.name} empty-handed` : `Loaded up at ${t.name}`);
          c.hold = 0; c.holdFn = null; c.dest = null;
          this.drive(v, v.g.home.sv.door, 'home');
        }
      }
    }
  }

  /** panel rows for group g */
  list(g) {
    return this.pool.filter((v) => v.g === g).map((v) => ({
      name: v.name, fuel: Math.round(v.c.fuel), tank: Math.round(v.c.tank), trips: v.trips,
      what: v.mode === 'home' ? 'parked at the base' : v.mode === 'loot' ? `loading up at ${v.target.name}` : v.mode === 'escape' ? 'trying to get out of the region' : v.arrive === 'loot' ? `driving to ${v.target.name}` : 'on the way back',
      crew: this.crewAlive(v).length,
    }));
  }
}
function GR_ev(GR, g, txt) { if (g && g.soc) GR.soc.ev(g, txt); }
