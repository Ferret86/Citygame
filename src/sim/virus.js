import * as THREE from 'three';
import { rand } from '../util/rng.js';
import { PERKS } from './meta.js';

const DAY = 480;
const HUMAN = 0, BITTEN = 1, ZOMBIE = 2, LURK = 4, HIDE = 4;
const T_SHELTER = 1;
const N_NATION = 38500000;

/**
 * Mutations the player can buy. The virus only ever passes through saliva
 * and blood: a bite, a scratch, blood in a cut. Everything else is about
 * how well it hides, what it does to the dead, how it resists a cure and how
 * it gets on beyond the cordon.
 *   m:    what the mutation changes in the shared modifiers (see BASE)
 *   lock: a perk of the strain archive that has to be bought first (meta.js)
 *   spec: a special infected (see SPECIALS)
 */
export const TREES = ['Transmission', 'Stealth', 'The dead', 'Resistance', 'Beyond the cordon', 'Special infected'];
export const TRAITS = [
  // ---- transmission (saliva and blood only)
  { id: 'jaw', tree: 'Transmission', name: 'Locking jaw', cost: 3, desc: 'The dead hold on: a mate is less likely to pull them off, and a hand grabbed through the boards is bitten more often.', m: { jaw: 1 } },
  { id: 'jaw2', tree: 'Transmission', name: 'Death grip', cost: 7, req: 'jaw', desc: 'Once they have hold of someone, almost nobody gets them off in time.', m: { jaw: 2 } },
  { id: 'scratch', tree: 'Transmission', name: 'Infected nails', cost: 5, desc: 'Someone pulled free of the dead has often been scratched: the virus is under the nails.', m: { scratch: 0.25 } },
  { id: 'scratch2', tree: 'Transmission', name: 'Claws', cost: 9, req: 'scratch', lock: 'g_trans', desc: 'Torn nails like hooks. Half of those who get away have it in them.', m: { scratch: 0.5 } },
  { id: 'blood', tree: 'Transmission', name: 'Infectious blood', cost: 4, desc: 'Killing the dead up close sprays blood: some of those who club, stab or spear them get it in a cut.', m: { blood: 0.07 } },
  { id: 'blood2', tree: 'Transmission', name: 'Virulent blood', cost: 7, req: 'blood', desc: 'Even a drop is enough. Close-quarter kills infect far more often.', m: { blood: 0.16 } },
  { id: 'blood3', tree: 'Transmission', name: 'Arterial spray', cost: 12, req: 'blood2', lock: 'g_trans', desc: 'The dead burst like fruit. More than a quarter of close kills infect the killer.', m: { blood: 0.28 } },
  { id: 'tend', tree: 'Transmission', name: 'Haemorrhage', cost: 6, req: 'blood', desc: 'The bitten bleed and bleed. Whoever dresses the wound in a shelter can catch it.', m: { tend: 1 } },
  { id: 'corpse', tree: 'Transmission', name: 'Live in the dead', cost: 5, req: 'blood', desc: 'The virus survives in corpses for days: those who drag and bury bodies can catch it. Burning them is safe.', m: { corpse: 0.12 } },
  { id: 'corpse2', tree: 'Transmission', name: 'Septic remains', cost: 9, req: 'corpse', lock: 'g_trans', desc: 'Corpses stay deadly for weeks. Burial parties come home infected.', m: { corpse: 0.3 } },
  // ---- stealth
  { id: 'incub', tree: 'Stealth', name: 'Slow incubation', cost: 4, desc: 'Some of the bitten get back up as themselves and run for shelter. They turn a few minutes later, among the others.', m: { walk: 0.45, incub: 1.8 } },
  { id: 'incub2', tree: 'Stealth', name: 'Dormant infection', cost: 8, req: 'incub', desc: 'Most of the bitten carry on for much longer before they turn: they reach shelters, cars and the camps.', m: { walk: 0.75, incub: 3.2 } },
  { id: 'incub3', tree: 'Stealth', name: 'Silent carriers', cost: 13, req: 'incub2', lock: 'g_stealth', desc: 'Nearly everyone bitten walks on for a long time, unaware what they carry.', m: { walk: 0.9, incub: 4.5 } },
  { id: 'calm', tree: 'Stealth', name: 'Composure', cost: 4, req: 'incub', desc: 'Carriers who get back up do not panic: they walk on quietly with the others.', m: { calm: true } },
  { id: 'hidden', tree: 'Stealth', name: 'Small wounds', cost: 5, desc: 'Bites look like scratches. Groups notice the bitten among them later, and the camp checks miss more of them.', m: { notice: 0.18, screen: 0.45 } },
  { id: 'hidden2', tree: 'Stealth', name: 'No symptoms', cost: 9, req: 'hidden', desc: 'No fever, no pallor until the end. The checks at the refugee camp and the roadblocks catch hardly anyone.', m: { notice: 0.08, screen: 0.18 } },
  { id: 'lurk', tree: 'Stealth', name: 'Playing dead', cost: 5, desc: 'The freshly turned lie still and spring up when someone walks past further away.', m: { lurk: 1.7 } },
  { id: 'quiet', tree: 'Stealth', name: 'Silent dead', cost: 6, desc: 'No groaning, no shuffling: people notice the dead much later.', m: { see: 0.65 } },
  { id: 'quiet2', tree: 'Stealth', name: 'Shadows', cost: 11, req: 'quiet', lock: 'g_stealth', desc: 'The dead are on top of people before anyone sees them.', m: { see: 0.4 } },
  { id: 'night', tree: 'Stealth', name: 'Night stalkers', cost: 6, desc: 'The dead are quicker in the dark.', m: { night: 1.3 } },
  // ---- the dead
  { id: 'cold', tree: 'The dead', name: 'Cold resistance', cost: 5, desc: 'The dead keep moving in the frost and never freeze solid.', m: { cold: true } },
  { id: 'fast', tree: 'The dead', name: 'Sprinters', cost: 5, desc: 'The freshly turned run faster.', m: { speed: 1.18 } },
  { id: 'fast2', tree: 'The dead', name: 'Hunters', cost: 9, req: 'fast', desc: 'The dead run nearly as fast as the living.', m: { speed: 1.35 } },
  { id: 'fast3', tree: 'The dead', name: 'Frenzy', cost: 14, req: 'fast2', lock: 'g_dead', desc: 'The dead outrun the living.', m: { speed: 1.55 } },
  { id: 'ears', tree: 'The dead', name: 'Keen hearing', cost: 4, desc: 'The dead hear gunshots, generators and voices from much further away.', m: { hear: 1.4 } },
  { id: 'ears2', tree: 'The dead', name: 'Echo hunters', cost: 8, req: 'ears', desc: 'A single shot brings the dead of half a district.', m: { hear: 2 } },
  { id: 'sight', tree: 'The dead', name: 'Keen eyes', cost: 5, desc: 'The dead spot calm, quiet people from much further away.', m: { sight: 1.6 } },
  { id: 'horde', tree: 'The dead', name: 'Pack instinct', cost: 6, desc: 'A chase draws in the dead from twice as far.', m: { horde: 2 } },
  { id: 'pound', tree: 'The dead', name: 'Battering', cost: 5, desc: 'The dead tear through barricades and walls much faster.', m: { pound: 1.8 } },
  { id: 'pound2', tree: 'The dead', name: 'Siege', cost: 10, req: 'pound', lock: 'g_dead', desc: 'Boards, doors and compound walls fall in minutes.', m: { pound: 3 } },
  { id: 'tough', tree: 'The dead', name: 'Hardened bodies', cost: 7, req: 'pound', desc: 'A bullet that is not to the head does not always stop them.', m: { tough: 0.3 } },
  { id: 'tough2', tree: 'The dead', name: 'Bone armour', cost: 12, req: 'tough', lock: 'g_dead', desc: 'More than half the shots that hit only knock them down.', m: { tough: 0.55 } },
  { id: 'fire', tree: 'The dead', name: 'Slow to burn', cost: 5, desc: 'Fire takes much longer to stop the dead.', m: { fire: 0.4 } },
  { id: 'rise', tree: 'The dead', name: 'Quick turn', cost: 4, desc: 'The bitten who go down turn in a fraction of the time.', m: { rise: 0.4 } },
  // ---- resistance
  { id: 'resist', tree: 'Resistance', name: 'Spreads fast in the body', cost: 4, desc: 'Amputation rarely saves the bitten any more.', m: { amp: 0.12 } },
  { id: 'resist2', tree: 'Resistance', name: 'Systemic', cost: 8, req: 'resist', desc: 'In the blood within seconds: amputation almost never works.', m: { amp: 0.03 } },
  { id: 'resist3', tree: 'Resistance', name: 'Untreatable', cost: 12, req: 'resist2', lock: 'g_resist', desc: 'Nothing a doctor does helps any more.', m: { amp: 0 } },
  { id: 'antigen', tree: 'Resistance', name: 'Shifting antigens', cost: 6, desc: 'The virus keeps changing its coat: vaccine research goes slower.', m: { research: 0.7 } },
  { id: 'antigen2', tree: 'Resistance', name: 'Antigenic chaos', cost: 10, req: 'antigen', desc: 'Every sample is different. Vaccine research crawls.', m: { research: 0.45 } },
  { id: 'antigen3', tree: 'Resistance', name: 'Recombinant', cost: 16, req: 'antigen2', lock: 'g_resist', desc: 'It swaps genes with itself. The lab starts over again and again.', m: { research: 0.3 } },
  { id: 'labbug', tree: 'Resistance', name: 'Lab contamination', cost: 9, req: 'antigen', desc: 'A sample gets out in the field lab: one of the virologists is lost to it.', m: { labLoss: 1 } },
  // ---- beyond the cordon
  { id: 'travel', tree: 'Beyond the cordon', name: 'Hitchhiker', cost: 5, desc: 'The infected are more likely to get out of the region, by car or on foot.', m: { escape: 1.5 } },
  { id: 'travel2', tree: 'Beyond the cordon', name: 'Road fever', cost: 10, req: 'travel', desc: 'Carriers slip through the cordon all the time.', m: { escape: 2.2 } },
  { id: 'trace', tree: 'Beyond the cordon', name: 'Hard to trace', cost: 6, desc: 'Early cases outside are much less likely to be caught and sealed off.', m: { contain: 0.5 } },
  { id: 'trace2', tree: 'Beyond the cordon', name: 'Ghost clusters', cost: 11, req: 'trace', lock: 'g_beyond', desc: 'The authorities hardly ever find the first cases in time.', m: { contain: 0.15 } },
  { id: 'county', tree: 'Beyond the cordon', name: 'Rural spread', cost: 8, desc: 'The outbreak grows faster in the county around the city.', m: { rR: 1.35 } },
  { id: 'county2', tree: 'Beyond the cordon', name: 'Market towns', cost: 12, req: 'county', desc: 'Market days and farm fairs: the county goes much faster.', m: { rR: 1.7 } },
  { id: 'nation', tree: 'Beyond the cordon', name: 'Motorway strain', cost: 10, req: 'county', desc: 'Twice as many people carry it from the county into the rest of the country.', m: { flow: 2 } },
  { id: 'nation2', tree: 'Beyond the cordon', name: 'Air traffic', cost: 14, req: 'nation', desc: 'Flights and trains: the country goes faster.', m: { rN: 1.4 } },
  { id: 'nation3', tree: 'Beyond the cordon', name: 'Overwhelmed hospitals', cost: 18, req: 'nation2', lock: 'g_beyond', desc: 'Every hospital becomes a hotbed. The country falls far faster.', m: { rN: 1.85 } },
  // ---- special infected: very expensive, only some of the newly turned become one
  { id: 's3', tree: 'Special infected', name: 'Runner', cost: 22, spec: 3, desc: 'Lean and fast: outruns anyone and hears a chase from far away.', m: { s3: 1 } },
  { id: 's2', tree: 'Special infected', name: 'Screamer', cost: 26, spec: 2, desc: 'Every so often it lets out a shriek that brings every dead thing in a wide circle.', m: { s2: 1 } },
  { id: 's1', tree: 'Special infected', name: 'Brute', cost: 34, spec: 1, lock: 'bp_brute', desc: 'Huge. Takes three shots, shrugs off clubs and tears through barricades.', m: { s1: 1 } },
  { id: 's6', tree: 'Special infected', name: 'Climber', cost: 30, spec: 6, lock: 'bp_climber', desc: 'Goes straight over compound walls and in through windows.', m: { s6: 1 } },
  { id: 's5', tree: 'Special infected', name: 'Bloater', cost: 32, spec: 5, lock: 'bp_bloater', desc: 'Swollen with blood. When it dies it bursts over everyone near it.', m: { s5: 1 } },
  { id: 's4', tree: 'Special infected', name: 'Spitter', cost: 38, spec: 4, lock: 'bp_spitter', desc: 'Spits infected saliva at people a few metres away.', m: { s4: 1 } },
  { id: 's7', tree: 'Special infected', name: 'Mimic', cost: 44, spec: 7, lock: 'bp_mimic', desc: 'Looks and walks like a person. Nobody runs from it, and nobody steps in when it bites.', m: { s7: 1 } },
  { id: 's8', tree: 'Special infected', name: 'Alpha', cost: 55, spec: 8, lock: 'bp_alpha', desc: 'Leads the dead around it: they move faster, hit harder and follow it to its prey.', m: { s8: 1 } },
  { id: 'brood', tree: 'Special infected', name: 'Brood', cost: 30, needSpec: true, desc: 'Twice as many of the turned become special infected, and twice as many can be about at once.', m: { brood: 2 } },
  { id: 'brood2', tree: 'Special infected', name: 'Hive', cost: 50, req: 'brood', lock: 'g_spec', desc: 'Special infected everywhere.', m: { brood: 3.5 } },
];
/** the special infected: size, glow colour and the share of the newly turned that become one */
export const SPECIALS = {
  1: { name: 'Brute', scale: 1.38, glow: [0.75, 0.15, 0.05] },
  2: { name: 'Screamer', scale: 0.96, glow: [0.85, 0.75, 0.1] },
  3: { name: 'Runner', scale: 0.92, glow: [0.1, 0.65, 0.85] },
  4: { name: 'Spitter', scale: 1, glow: [0.55, 0.9, 0.05] },
  5: { name: 'Bloater', scale: 1.22, glow: [0.8, 0.35, 0.55] },
  6: { name: 'Climber', scale: 0.94, glow: [0.6, 0.3, 0.85] },
  7: { name: 'Mimic', scale: 1, glow: [0, 0, 0] },
  8: { name: 'Alpha', scale: 1.28, glow: [1, 0.05, 0.05] },
};
const MIN_KEYS = new Set(['notice', 'screen', 'amp', 'research', 'see', 'contain', 'rise']);
const BASE = {
  jaw: 0, blood: 0, corpse: 0, scratch: 0, tend: 0, walk: 0, incub: 1, notice: 1, screen: 0.75, calm: false, lurk: 1, see: 1, night: 1,
  cold: false, speed: 1, hear: 1, sight: 1, horde: 1, pound: 1, tough: 0, fire: 1, rise: 1,
  amp: 0.4, research: 1, labLoss: 0, escape: 1, contain: 1, rR: 1, rN: 1, flow: 1,
  s1: 0, s2: 0, s3: 0, s4: 0, s5: 0, s6: 0, s7: 0, s8: 0, brood: 1,
};
const TREE_DISC = { Transmission: 'd_trans', Stealth: 'd_stealth', 'The dead': 'd_dead', Resistance: 'd_resist', 'Beyond the cordon': 'd_beyond', 'Special infected': 'd_spec' };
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
  constructor(game) { this.game = game; this.on = false; this.m = { ...BASE }; this.spCount = new Int16Array(9); }

  /** the strain archive (perks bought with DNA from earlier runs) */
  get meta() { return this.game.meta; }
  perk(id) { return this.meta ? this.meta.lvl(id) : 0; }

  reset() {
    this.m = { ...BASE };
    this.points = this.on ? 4 + 3 * this.perk('start') : 0; this.earned = 0; this.owned = new Set();
    this.freeSeeds = this.on ? this.perk('seed') : 0; this.spCount = new Int16Array(9); this.scanT = 0; this.banked = null;
    this.infections = 0; this.acc = 0; this.t = 0;
    this.started = false; this.zero = false;
    this.res = { state: 'none', progress: 0, lab: this.perk('cuts') ? 3 : 4, fled: [], lostT: 0, startT: 0, readyT: 0 };
    this.result = null; this.reason = ''; this.strikes = 0; this.strikeT = 0; this.bombing = false;
    this.milestone = 0; this.log = []; this.retried = false; this.seeds = 0; this.dormantT = 0;
  }

  /** start a game as the virus */
  enable(on) {
    this.on = on; this.reset();
    // a virus that is played: a quarter of the bitten stay on their feet a little while from the start
    if (on) { this.m.walk = 0.25; this.m.incub = 1.3; this.m.notice = 0.35; } // and they hide the bite
    // what the strain is born with
    if (on && this.meta) for (const p of PERKS) if (p.trait && this.perk(p.id)) { const t = TRAITS.find((q) => q.id === p.trait); if (t) this.apply(t, 'Innate'); }
  }

  has(id) { return this.owned.has(id); }
  /** the price after the archive's discounts */
  cost(t) {
    const d = this.perk(TREE_DISC[t.tree]) * (t.tree === 'Special infected' ? 0.2 : 0.15);
    return Math.max(1, Math.round(t.cost * (1 - d)));
  }
  /** still locked: the archive has not unlocked it */
  locked(t) { return !!(t.lock && !this.perk(t.lock)); }
  /** what is still missing in this run */
  needs(t) {
    if (t.req && !this.owned.has(t.req)) return 'Needs ' + TRAITS.find((q) => q.id === t.req).name;
    if (t.needSpec && !TRAITS.some((q) => q.spec && this.owned.has(q.id))) return 'Needs a special infected';
    return '';
  }
  canBuy(t) { return this.on && !this.result && !this.owned.has(t.id) && !this.locked(t) && !this.needs(t) && this.points >= this.cost(t); }
  buy(id) {
    const t = TRAITS.find((q) => q.id === id);
    if (!t || !this.canBuy(t)) return false;
    this.points -= this.cost(t);
    this.apply(t, t.spec ? 'Special infected' : 'Mutation');
    this.game.audio.ui();
    return true;
  }
  apply(t, what) {
    this.owned.add(t.id);
    // a later stage of the same mutation overrides the earlier one
    for (const [k, v] of Object.entries(t.m)) {
      if (MIN_KEYS.has(k)) this.m[k] = Math.min(this.m[k], v);
      else if (typeof v === 'boolean') this.m[k] = v;
      else this.m[k] = Math.max(this.m[k], v);
    }
    if (t.id === 'labbug' && this.res.state === 'lab' && this.res.lab > 1) {
      this.res.lab--;
      this.game.ui.radio('army', 'An accident in the army\'s field lab: one of the virologists has been infected', true, 'warn');
    }
    this.note(`${what}: ${t.name}`);
  }
  get seedCost() { return this.freeSeeds > 0 ? 0 : Math.max(2, 6 + this.seeds * 3 - (this.perk('cheapseed') ? 3 : 0)); }
  /** spend points on a new carrier somewhere else in the region */
  seed() {
    if (!this.on || this.result || !this.started || this.points < this.seedCost) return false;
    if (this.freeSeeds > 0) this.freeSeeds--; else { this.points -= this.seedCost; this.seeds++; }
    this.started = false;
    this.note('A new carrier is ready to be released');
    this.game.ui.virusRetry();
    return true;
  }
  note(txt) { this.log.unshift({ t: this.t, txt }); if (this.log.length > 8) this.log.pop(); }
  gain(n, why) {
    if (!this.on || this.result) return;
    // the archive's Opportunist perk: a share more, carried over as fractions
    this.frac = (this.frac || 0) + n * 0.15 * this.perk('gain');
    const extra = Math.floor(this.frac); this.frac -= extra; n += extra;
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
  onShelterFell() { this.fallen = (this.fallen || 0) + 2; this.gain(4, 'a shelter fell'); }
  onRefugeFell() { this.fallen = (this.fallen || 0) + 6; this.gain(8, 'the refugee camp fell'); }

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
  splashIn(b, p = this.m.blood) {
    if (!this.on || !p || rand() > p) return false;
    const P = this.game.peds;
    let h = P.headH[b.id];
    while (h >= 0 && !(P.zom[h] === HUMAN && P.state[h] === HIDE)) h = P.nextH[h];
    if (h < 0) return false;
    P.zom[h] = BITTEN; P.knock[h] = 30 + rand() * 60 * this.m.incub; P.infected++;
    this.onInfect(); this.game.stats.infected++;
    this.game.stats.bloodInf = (this.game.stats.bloodInf || 0) + 1;
    return true;
  }

  /** infect person h right away (a scratch, spit, a burst Bloater): they may walk on for a while */
  infect(h, why) {
    const P = this.game.peds;
    if (h < 0 || P.zom[h] !== HUMAN) return false;
    P.zom[h] = BITTEN; P.knock[h] = 6 + rand() * 6; P.infected++;
    if (P.state[h] !== HIDE) P.inc[h] = this.m.walk ? 40 * this.m.incub * (0.6 + rand() * 0.8) : 0;
    this.onInfect(); this.game.stats.infected++;
    if (why) this.game.stats[why] = (this.game.stats[why] || 0) + 1;
    return true;
  }
  /** pulled free of the dead: scratched anyway? */
  scratched(h) { return this.on && this.m.scratch > 0 && rand() < this.m.scratch && this.infect(h, 'scratched'); }
  /** a bleeding bitten person in shelter b: someone dressing the wound may catch it */
  tendIn(b, dt) {
    if (!this.on || !this.m.tend || rand() > dt * 0.012) return false;
    return this.splashIn(b, 1);
  }

  // ------------------------------------------------------------------ special infected
  /** person i has just turned: maybe into a special */
  special(i) {
    if (!this.on) return 0;
    const m = this.m, br = m.brood, cap = Math.round(2.5 * br);
    for (const k of [8, 7, 1, 4, 5, 6, 2, 3]) {
      if (!m['s' + k] || this.spCount[k] >= cap) continue;
      if (rand() < 0.035 * br) { this.spCount[k]++; this.game.stats.specials = (this.game.stats.specials || 0) + 1; return k; }
    }
    return 0;
  }
  /** a Spitter at zombie z spits at person h */
  spit(z, h) {
    const G = this.game, P = G.peds;
    if (G.isVisible(P.x[z], P.z[z])) G.fx.chips(new THREE.Vector3((P.x[z] + P.x[h]) / 2, P.y[z] + 1.4, (P.z[z] + P.z[h]) / 2), 0x8fbf2a, 6, 4);
    return rand() < 0.4 && this.infect(h, 'spat');
  }
  /** a Bloater bursts where it fell */
  burst(x, z) {
    const G = this.game, P = G.peds;
    if (G.isVisible(x, z)) { const v = new THREE.Vector3(x, G.rubble.get(x, z) + 1, z); G.fx.chips(v, 0x6a0d0a, 26, 7); G.fx.chips(v, 0x7f9a2a, 12, 5); }
    G.audio.tone && G.audio.tone(90, 0.35, 'sawtooth', 0.07, 0.4);
    let n = 0;
    P.hash.query(x, z, 4, (j) => {
      if (P.zom[j] !== HUMAN || P.state[j] === HIDE || Math.hypot(P.x[j] - x, P.z[j] - z) > 4) return false;
      if (rand() < 0.55 && this.infect(j, 'burst')) n++;
      return false;
    });
    return n;
  }
  /** once a second: count the specials and mark the dead around each Alpha */
  scan() {
    const P = this.game.peds, c = new Int16Array(9), A = [];
    P.buff.fill(0);
    for (let i = 0; i < P.count; i++) {
      const k = P.spec[i];
      if (!k || (P.zom[i] !== ZOMBIE && P.zom[i] !== LURK)) continue;
      c[k]++;
      if (k === 8 && P.zom[i] === ZOMBIE) A.push(i);
    }
    this.spCount = c;
    for (const a of A) P.hash.query(P.x[a], P.z[a], 20, (j) => { if (P.zom[j] === ZOMBIE) P.buff[j] = 1; return false; });
  }

  // ------------------------------------------------------------------ the race
  update(dt) {
    const G = this.game, P = G.peds;
    this.t += dt;
    if (!this.on) return;
    if ((this.scanT -= dt) <= 0) { this.scanT = 1; this.scan(); }
    if (this.result) return;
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
        // the archive's Red tape: the paperwork takes half a day
        if (this.perk('redtape')) { if (!R.readyT) R.readyT = this.t + DAY * 0.5; if (this.t < R.readyT) return; }
        R.state = 'lab'; R.startT = this.t;
        if (this.m.labLoss && R.lab > 1) R.lab -= this.m.labLoss;
        G.ui.radio('army', 'The army has set up a field laboratory at its camp: virologists are working on a vaccine', true, 'warn');
        this.note('Vaccine research has begun at the army camp');
      }
      return;
    }
    if (R.state === 'lab') {
      // the camp falls when no soldier is left to hold it
      const held = M.soldiers.some((q) => q && q.alive && q.unit === 'camp');
      if (!held && (M.alive === 0 || P.countZombies(C.x, C.z, 70) >= 2)) { this.campFell(); return; }
      R.progress += step * this.m.research * (Math.max(0.5, R.lab) / 4) / (DAY * 6.5);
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
      if (this.infections < (this.perk('grace') ? 60 : 30)) {
        this.started = false; this.zero = false;
        G.ui.toast('Patient zero was put down before the virus took hold. Release another one.', 'warn');
        G.ui.virusRetry && G.ui.virusRetry();
        return;
      }
      // a little time to buy a new carrier, if the points are there
      if (this.points >= this.seedCost || this.dormantT) {
        if (!this.dormantT) { this.dormantT = this.t + DAY * 0.25 * (this.perk('grace') ? 2 : 1); G.ui.toast('The virus has died out in the city. Spend points on a new carrier, or it is over.', 'bad'); }
        if (this.t < this.dormantT) return;
      }
      this.end('lose', 'The last of the infected is gone. The virus has died out.');
    } else this.dormantT = 0;
  }

  /** DNA for the strain archive: everything the run got done counts a bit */
  dna(result) {
    const O = this.game.outside, days = this.t / DAY;
    const out = O ? O.Ir + O.In : 0;
    const parts = [
      ['Run', 5],
      ['Infections', Math.floor(Math.min(this.infections, 900) / 15)],
      ['Beyond the cordon', Math.round(this.milestone * 4 + (out > 0 ? Math.log10(1 + out) : 0))],
      ['Days', Math.round(Math.min(days, 20) * 2)],
      ['Shelters and camps', Math.min(30, this.fallen || 0)],
      ['Army camp overrun', this.res.state === 'fled' || this.res.state === 'lost' ? 10 : 0],
      ['Victory', result === 'win' ? 40 + Math.max(0, Math.round(30 - days * 2)) : 0],
    ].filter((p) => p[1] > 0);
    return { parts, total: parts.reduce((a, p) => a + p[1], 0) };
  }
  /** give up the run and bank what it earned */
  surrender() { if (this.on && !this.result && this.zero) this.end('lose', 'The strain was abandoned and banked in the archive.'); }

  end(result, reason) {
    if (this.result) return;
    this.result = result; this.reason = reason;
    const G = this.game;
    const d = this.dna(result), O = G.outside;
    this.banked = d;
    if (this.meta) this.meta.record({ result, days: +(this.t / DAY).toFixed(1), inf: this.infections, country: O ? O.In / N_NATION : 0, dna: d.total });
    G.ui.radio('news', reason, true, result === 'win' ? 'boom' : 'ok');
    G.ui.virusEnd && G.ui.virusEnd(result, reason);
  }

  info() {
    const O = this.game.outside, R = this.res;
    return {
      specials: Array.from(this.spCount),
      on: this.on, points: this.points, earned: this.earned, owned: this.owned, result: this.result, reason: this.reason,
      research: R.state, progress: R.progress, lab: R.lab, fled: R.fled.filter((r) => r.alive).map((r) => r.name),
      country: O ? O.In / N_NATION : 0, county: O ? O.Ir : 0, infections: this.infections, strikes: this.strikes, bombing: this.bombing, log: this.log,
    };
  }
}
