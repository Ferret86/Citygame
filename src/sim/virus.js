import * as THREE from 'three';
import { rand } from '../util/rng.js';

const DAY = 480;
const HUMAN = 0, BITTEN = 1, ZOMBIE = 2, LURK = 4, HIDE = 4;
const T_SHELTER = 1;
const N_NATION = 38500000;

/**
 * Mutations the player can buy. The virus only ever passes through saliva
 * and blood: a bite, a scratch, blood in a cut. Everything else is about
 * how well it hides, what it does to the dead, and how it resists a cure.
 *   m: what the mutation changes in the shared modifiers (see BASE)
 */
export const TRAITS = [
  // ---- transmission (saliva and blood only)
  { id: 'jaw', tree: 'Transmission', name: 'Locking jaw', cost: 3, desc: 'The dead hold on: a mate is less likely to pull them off, and a hand grabbed through the boards is bitten more often.', m: { jaw: 1 } },
  { id: 'blood', tree: 'Transmission', name: 'Infectious blood', cost: 4, desc: 'Killing the dead up close sprays blood: some of those who club, stab or spear them get it in a cut.', m: { blood: 0.07 } },
  { id: 'blood2', tree: 'Transmission', name: 'Virulent blood', cost: 7, req: 'blood', desc: 'Even a drop is enough. Close-quarter kills infect far more often.', m: { blood: 0.16 } },
  { id: 'corpse', tree: 'Transmission', name: 'Live in the dead', cost: 5, req: 'blood', desc: 'The virus survives in corpses for days: those who drag and bury bodies can catch it. Burning them is safe.', m: { corpse: 0.12 } },
  // ---- stealth
  { id: 'incub', tree: 'Stealth', name: 'Slow incubation', cost: 4, desc: 'Some of the bitten get back up as themselves and run for shelter. They turn a few minutes later, among the others.', m: { walk: 0.45, incub: 1.8 } },
  { id: 'incub2', tree: 'Stealth', name: 'Dormant infection', cost: 8, req: 'incub', desc: 'Most of the bitten carry on for much longer before they turn: they reach shelters, cars and the camps.', m: { walk: 0.75, incub: 3.2 } },
  { id: 'hidden', tree: 'Stealth', name: 'Small wounds', cost: 5, desc: 'Bites look like scratches. Groups notice the bitten among them later, and the camp checks miss more of them.', m: { notice: 0.18, screen: 0.45 } },
  { id: 'hidden2', tree: 'Stealth', name: 'No symptoms', cost: 9, req: 'hidden', desc: 'No fever, no pallor until the end. The checks at the refugee camp and the roadblocks catch hardly anyone.', m: { notice: 0.08, screen: 0.18 } },
  // ---- the dead
  { id: 'cold', tree: 'The dead', name: 'Cold resistance', cost: 5, desc: 'The dead keep moving in the frost and never freeze solid.', m: { cold: true } },
  { id: 'fast', tree: 'The dead', name: 'Sprinters', cost: 5, desc: 'The freshly turned run faster.', m: { speed: 1.18 } },
  { id: 'fast2', tree: 'The dead', name: 'Hunters', cost: 9, req: 'fast', desc: 'The dead run nearly as fast as the living.', m: { speed: 1.35 } },
  { id: 'ears', tree: 'The dead', name: 'Keen hearing', cost: 4, desc: 'The dead hear gunshots, generators and voices from much further away.', m: { hear: 1.4 } },
  { id: 'pound', tree: 'The dead', name: 'Battering', cost: 5, desc: 'The dead tear through barricades and walls much faster.', m: { pound: 1.8 } },
  { id: 'tough', tree: 'The dead', name: 'Hardened bodies', cost: 7, req: 'pound', desc: 'A bullet that is not to the head does not always stop them.', m: { tough: 0.3 } },
  // ---- resistance
  { id: 'resist', tree: 'Resistance', name: 'Spreads fast in the body', cost: 4, desc: 'Amputation rarely saves the bitten any more.', m: { amp: 0.12 } },
  { id: 'antigen', tree: 'Resistance', name: 'Shifting antigens', cost: 6, desc: 'The virus keeps changing its coat: vaccine research goes slower.', m: { research: 0.7 } },
  { id: 'antigen2', tree: 'Resistance', name: 'Antigenic chaos', cost: 10, req: 'antigen', desc: 'Every sample is different. Vaccine research crawls.', m: { research: 0.45 } },
];
const BASE = { jaw: 0, blood: 0, corpse: 0, walk: 0, incub: 1, notice: 1, screen: 0.75, cold: false, speed: 1, hear: 1, pound: 1, tough: 0, amp: 0.4, research: 1 };
const FIRST = ['Anna', 'Marek', 'Ingrid', 'Tomas', 'Leila', 'Samuel', 'Yuki', 'Henrik', 'Clara', 'Rafael', 'Nadia', 'Erik'];
const LAST = ['Lindqvist', 'Okafor', 'Brandt', 'Novak', 'Haddad', 'Moreau', 'Sato', 'Varga', 'Kowalski', 'Ferreira', 'Holm', 'Aziz'];

/**
 * Playing as the virus. Points come from infections, carriers who get out
 * of the region, bites that slip through the refugee camp's checks and
 * shelters that fall. They buy mutations.
 *
 * The army researches a vaccine in a lab tent at its camp once the camp is
 * built. If the camp is overrun, some of the researchers get away, join a
 * survivor group and carry on, very slowly. The vaccine finished: the virus
 * loses. The virus dies out: it loses. Half the country infected before the
 * vaccine is ready: it wins. Past a point, the army starts bombing the dead
 * in the city.
 */
export class Virus {
  constructor(game) { this.game = game; this.on = false; this.m = { ...BASE }; }

  reset() {
    this.m = { ...BASE };
    this.points = this.on ? 4 : 0; this.earned = 0; this.owned = new Set();
    this.infections = 0; this.acc = 0; this.t = 0;
    this.started = false; this.zero = false;
    this.res = { state: 'none', progress: 0, lab: 4, fled: [], lostT: 0, startT: 0 };
    this.result = null; this.reason = ''; this.strikes = 0; this.strikeT = 0; this.bombing = false;
    this.milestone = 0; this.log = []; this.retried = false; this.seeds = 0; this.dormantT = 0;
  }

  /** start a game as the virus */
  enable(on) {
    this.on = on; this.reset();
    // a virus that is played: a quarter of the bitten stay on their feet a little while from the start
    if (on) { this.m.walk = 0.25; this.m.incub = 1.3; this.m.notice = 0.35; } // and they hide the bite
  }

  has(id) { return this.owned.has(id); }
  canBuy(t) { return this.on && !this.result && !this.owned.has(t.id) && this.points >= t.cost && (!t.req || this.owned.has(t.req)); }
  buy(id) {
    const t = TRAITS.find((q) => q.id === id);
    if (!t || !this.canBuy(t)) return false;
    this.points -= t.cost; this.owned.add(id);
    // a later stage of the same mutation overrides the earlier one
    for (const [k, v] of Object.entries(t.m)) {
      if (k === 'notice' || k === 'screen' || k === 'amp' || k === 'research') this.m[k] = Math.min(this.m[k], v);
      else if (typeof v === 'boolean') this.m[k] = v;
      else this.m[k] = Math.max(this.m[k], v);
    }
    this.note(`Mutation: ${t.name}`);
    this.game.audio.ui();
    return true;
  }
  get seedCost() { return 6 + this.seeds * 3; }
  /** spend points on a new carrier somewhere else in the region */
  seed() {
    if (!this.on || this.result || !this.started || this.points < this.seedCost) return false;
    this.points -= this.seedCost; this.seeds++; this.started = false;
    this.note('A new carrier is ready to be released');
    this.game.ui.virusRetry();
    return true;
  }
  note(txt) { this.log.unshift({ t: this.t, txt }); if (this.log.length > 8) this.log.pop(); }
  gain(n, why) {
    if (!this.on || this.result) return;
    this.points += n; this.earned += n;
    if (why && n >= 2) this.note(`+${n} ${why}`);
  }

  // ------------------------------------------------------------------ hooks from the simulation
  onInfect() {
    if (!this.on) return;
    this.infections++;
    // the first cases are worth the most: that is where an outbreak is won or lost
    if (this.infections <= 25 || this.infections % 3 === 0) this.gain(1);
  }
  onCarrier() { this.gain(2, 'a carrier got out of the region'); }
  onSlipped() { this.gain(2, 'a bite got past the camp checks'); }
  onShelterFell() { this.gain(4, 'a shelter fell'); }
  onRefugeFell() { this.gain(8, 'the refugee camp fell'); }

  /** close-quarter kill of zombie z by person h: infectious blood may get into a cut */
  splash(h, p = this.m.blood) {
    if (!this.on || !p || h < 0) return false;
    const P = this.game.peds;
    if (P.zom[h] !== HUMAN || rand() > p) return false;
    P.zom[h] = BITTEN; P.knock[h] = 6 + rand() * 6; P.infected++;
    if (P.state[h] !== HIDE) P.inc[h] = this.m.walk ? 40 * this.m.incub * (0.6 + rand() * 0.8) : 0;
    this.onInfect(); this.game.stats.infected++;
    this.game.stats.bloodInf = (this.game.stats.bloodInf || 0) + 1;
    return true;
  }
  /** a bitten person inside a shelter that holds out: blood from the bitten member (one of the others caught it) */
  splashIn(b) {
    if (!this.on || !this.m.blood || rand() > this.m.blood) return false;
    const P = this.game.peds;
    let h = P.headH[b.id];
    while (h >= 0 && !(P.zom[h] === HUMAN && P.state[h] === HIDE)) h = P.nextH[h];
    if (h < 0) return false;
    P.zom[h] = BITTEN; P.knock[h] = 30 + rand() * 60 * this.m.incub; P.infected++;
    this.onInfect(); this.game.stats.infected++;
    this.game.stats.bloodInf = (this.game.stats.bloodInf || 0) + 1;
    return true;
  }

  // ------------------------------------------------------------------ the race
  update(dt) {
    const G = this.game, P = G.peds;
    this.t += dt;
    if (!this.on || this.result) return;
    if (P.zombies + P.lurking > 0 || G.stats.infected > 0) this.zero = true;
    this.acc += dt;
    if (this.acc < 1) return;
    const step = this.acc; this.acc = 0;
    this.research(step);
    this.airstrikes(step);
    this.outsideMilestones();
    this.judge();
  }

  research(step) {
    const G = this.game, M = G.military, R = this.res, P = G.peds;
    const C = M && M.camp;
    if (R.state === 'none') {
      if (M && M.active && C && C.stage >= 2) {
        R.state = 'lab'; R.startT = this.t;
        G.ui.radio('army', 'The army has set up a field laboratory at its camp: virologists are working on a vaccine', true, 'warn');
        this.note('Vaccine research has begun at the army camp');
      }
      return;
    }
    if (R.state === 'lab') {
      // the camp falls when no soldier is left to hold it
      const held = M.soldiers.some((q) => q && q.alive && q.unit === 'camp');
      if (!held && (M.alive === 0 || P.countZombies(C.x, C.z, 70) >= 2)) { this.campFell(); return; }
      R.progress += step * this.m.research * (R.lab / 4) / (DAY * 6.5);
    } else if (R.state === 'fled') {
      // the ones who got away work on, slowly, wherever they ended up
      let working = 0;
      for (const r of R.fled) {
        if (!r.alive) continue;
        if (P.zom[r.i] !== HUMAN) { r.alive = false; this.note(`${r.name}, a virologist, is lost`); G.ui.radio('civil', `${r.name}, one of the army's virologists, has been ${P.zom[r.i] === BITTEN ? 'bitten' : 'killed'}`, true, 'warn'); continue; }
        if (P.state[r.i] === HIDE && P.home[r.i] >= 0) working++;
        else if (P.task[r.i] === 0 && G.survival) { const t = G.survival.pickShelter(P.x[r.i], P.z[r.i]); if (t) { P.task[r.i] = T_SHELTER; P.dest[r.i] = t.id; } }
      }
      R.progress += step * this.m.research * working * 0.07 / (DAY * 6.5);
      if (!R.fled.some((r) => r.alive)) {
        R.state = 'lost';
        G.ui.radio('news', 'The last of the vaccine researchers is gone. There will be no cure', true, 'bad');
        this.note('Vaccine research is lost for good');
      }
    }
    if (R.progress >= 1 && (R.state === 'lab' || R.state === 'fled')) {
      R.progress = 1;
      this.end('lose', R.state === 'lab' ? 'The army\'s virologists have a vaccine. Mass vaccination begins and the outbreak is brought under control.' : 'Against all odds, the researchers hiding with the survivors finished the vaccine.');
    }
  }

  /** the army camp is overrun: some of the researchers run for it and join a group */
  campFell() {
    const G = this.game, P = G.peds, R = this.res, C = G.military.camp;
    this.gain(10, 'the army camp fell');
    const n = R.lab;
    let got = 0;
    for (let k = 0; k < n; k++) {
      if (rand() > 0.55) continue;
      const i = P.recruit ? P.recruit(C.x, C.z) : -1;
      if (i < 0) continue;
      // out of the camp gate on foot, looking for anyone still holding out
      P.x[i] = C.x + (rand() - 0.5) * 20; P.z[i] = C.z + (rand() - 0.5) * 20; P.confine && P.confine(i);
      P.home[i] = -1; P.task[i] = 0; P.panic[i] = 8;
      const t = G.survival && G.survival.pickShelter(P.x[i], P.z[i]);
      if (t) { P.task[i] = T_SHELTER; P.dest[i] = t.id; }
      const name = `Dr ${FIRST[(rand() * FIRST.length) | 0]} ${LAST[(rand() * LAST.length) | 0]}`;
      R.fled.push({ i, name, alive: true });
      got++;
    }
    R.lab = 0;
    if (got) {
      R.state = 'fled';
      G.ui.radio('army', `The army camp has been overrun. ${got} of the virologists got away and are looking for survivors to shelter with`, true, 'bad');
      this.note(`The army camp fell: ${got} researcher${got > 1 ? 's' : ''} escaped`);
    } else {
      R.state = 'lost';
      G.ui.radio('army', 'The army camp has been overrun. None of the vaccine researchers made it out', true, 'bad');
      this.note('The army camp fell with all its researchers');
    }
  }

  /** past a point the army bombs the biggest crowds of the dead in the city */
  airstrikes(step) {
    const G = this.game, P = G.peds, M = G.military;
    if (!M || !M.active) return;
    const O = G.outside;
    const bad = P.zombies > 180 || (O && O.Ir > 2000);
    if (!this.bombing) {
      if (!bad) return;
      this.bombing = true;
      G.ui.radio('army', 'The army has ordered air strikes on the infected in the city. Stay indoors', true, 'bad');
      this.note('The army has started bombing the city');
    }
    if (this.res.state === 'lost' && M.alive === 0) return; // nobody left to call them in
    if ((this.strikeT -= step) > 0) return;
    this.strikeT = DAY * (0.12 + rand() * 0.1);
    // the densest crowd of the dead out in the open
    const cells = new Map();
    for (let i = 0; i < P.count; i++) {
      if (P.zom[i] !== ZOMBIE || P.state[i] === HIDE) continue;
      const k = Math.floor(P.x[i] / 24) * 4096 + Math.floor(P.z[i] / 24);
      const c = cells.get(k) || { n: 0, x: 0, z: 0 };
      c.n++; c.x += P.x[i]; c.z += P.z[i]; cells.set(k, c);
    }
    let best = null;
    for (const c of cells.values()) if (c.n >= 5 && (!best || c.n > best.n)) best = c;
    if (!best) return;
    const x = best.x / best.n, z = best.z / best.n;
    G.launch(new THREE.Vector3(x, G.rubble.get(x, z), z), 'missile');
    this.strikes++;
    G.stats.airstrikes = (G.stats.airstrikes || 0) + 1;
  }

  outsideMilestones() {
    const O = this.game.outside; if (!O) return;
    const inf = O.Ir + O.In;
    const lvl = inf < 100 ? 0 : Math.floor(Math.log10(inf)) - 1; // 100, 1000, 10000 ...
    while (this.milestone < lvl) { this.milestone++; this.gain(3, `${Math.pow(10, this.milestone + 1).toLocaleString('en')} infected beyond the cordon`); }
  }

  judge() {
    const G = this.game, P = G.peds, O = G.outside;
    if (!this.zero) return;
    if (O && O.In >= N_NATION * 0.5) { this.end('win', 'Half the country is infected and there is no vaccine. Nothing can stop it now.'); return; }
    const outside = O ? O.Ir + O.In + O.leaks.length : 0;
    let bitten = 0; for (let i = 0; i < P.count; i++) if (P.zom[i] === BITTEN) { bitten++; break; }
    if (P.zombies + P.lurking === 0 && !bitten && outside < 1) {
      if (!this.started) return; // a new carrier is about to be released
      // put down before it ever took hold: another patient zero
      if (this.infections < 30) {
        this.started = false; this.zero = false;
        G.ui.toast('Patient zero was put down before the virus took hold. Release another one.', 'warn');
        G.ui.virusRetry && G.ui.virusRetry();
        return;
      }
      // a little time to buy a new carrier, if the points are there
      if (this.points >= this.seedCost || this.dormantT) {
        if (!this.dormantT) { this.dormantT = this.t + DAY * 0.25; G.ui.toast('The virus has died out in the city. Spend points on a new carrier, or it is over.', 'bad'); }
        if (this.t < this.dormantT) return;
      }
      this.end('lose', 'The last of the infected is gone. The virus has died out.');
    } else this.dormantT = 0;
  }

  end(result, reason) {
    if (this.result) return;
    this.result = result; this.reason = reason;
    const G = this.game;
    G.ui.radio('news', reason, true, result === 'win' ? 'boom' : 'ok');
    G.ui.virusEnd && G.ui.virusEnd(result, reason);
  }

  info() {
    const O = this.game.outside, R = this.res;
    return {
      on: this.on, points: this.points, earned: this.earned, owned: this.owned, result: this.result, reason: this.reason,
      research: R.state, progress: R.progress, lab: R.lab, fled: R.fled.filter((r) => r.alive).map((r) => r.name),
      country: O ? O.In / N_NATION : 0, county: O ? O.Ir : 0, infections: this.infections, strikes: this.strikes, bombing: this.bombing, log: this.log,
    };
  }
}
