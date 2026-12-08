import { rand } from '../util/rng.js';

/**
 * The people behind the groups, and how the groups deal with one another.
 *
 * People: most survivors stay faceless, but the ones a group comes to depend
 * on get a name - whoever was a nurse, a mechanic, a hunter or a carpenter
 * before, and whoever ends up in charge. Their skills count (a nurse saves
 * the sick, a mechanic stretches the diesel, a carpenter gets the wall up
 * faster, a hunter makes every round count) and so does their loss. Some are
 * family. A leader holds a group together; when one dies the group mourns,
 * argues, and sometimes breaks apart over who comes next.
 *
 * Groups: neighbours sound each other out. They trade what they can spare for
 * what they lack (couriers carry the goods there and back, and couriers can be
 * bitten on the way), share food with friends who are starving, and become
 * allies who send fighters when the dead are at the other's wall. Mistrust
 * grows from refused offers, cheating and raids. Desperate or ruthless groups
 * take what they need at gunpoint; a group that does it twice is known as
 * raiders, and word gets around.
 */
const DAY = 480;
const HUMAN = 0, BITTEN = 1, HIDE = 4, DOWN = 2, T_SALV = 6, T_RETURN = 4;
const FIRST = ['Anna', 'Ben', 'Clara', 'David', 'Elif', 'Frank', 'Grace', 'Hassan', 'Ida', 'Jonas', 'Kira', 'Leon', 'Mara', 'Nils', 'Olga', 'Paul', 'Rosa',
  'Sami', 'Tess', 'Uwe', 'Vera', 'Will', 'Yusuf', 'Zoe', 'Aisha', 'Bruno', 'Carmen', 'Dmitri', 'Emma', 'Felix', 'Greta', 'Hugo', 'Inès', 'Jakob', 'Lena',
  'Marek', 'Nora', 'Omar', 'Pia', 'Rafael', 'Sofia', 'Theo', 'Ulla', 'Viktor', 'Wanda', 'Xavier', 'Yara', 'Zeno', 'Mehmet', 'Ruth', 'Karl', 'Lucia'];
const TRAITS = ['brave', 'anxious', 'kind', 'selfish', 'stubborn', 'calm', 'hot-headed', 'charismatic', 'practical', 'cautious'];
// what they did before; how common it is
const ROLES = {
  medic: { p: 0.05, label: 'Medic', jobs: ['nurse', 'paramedic', 'doctor', 'vet', 'pharmacist', 'care worker'] },
  mechanic: { p: 0.06, label: 'Mechanic', jobs: ['car mechanic', 'electrician', 'plumber', 'engineer', 'caretaker'] },
  marksman: { p: 0.05, label: 'Marksman', jobs: ['police officer', 'ex-soldier', 'sport shooter', 'security guard', 'firearms dealer'] },
  hunter: { p: 0.04, label: 'Hunter', jobs: ['bowhunter', 'gamekeeper', 'archery coach', 'deer stalker', 'poacher'] },
  builder: { p: 0.07, label: 'Builder', jobs: ['carpenter', 'bricklayer', 'roofer', 'site foreman', 'scaffolder'] },
  farmer: { p: 0.05, label: 'Grower', jobs: ['farmer', 'gardener', 'cook', 'allotment keeper', 'baker'] },
  scrounger: { p: 0.06, label: 'Scrounger', jobs: ['delivery driver', 'locksmith', 'scrap dealer', 'courier', 'bin man'] },
};
const LEAD_JOBS = ['teacher', 'shop manager', 'pastor', 'retired officer', 'nurse manager', 'union rep', 'headmistress', 'fire officer', 'publican', 'councillor'];
const KIN = [['spouse', 'spouse'], ['sibling', 'sibling'], ['child', 'parent'], ['parent', 'child'], ['partner', 'partner'], ['cousin', 'cousin']];
const GOODS = ['food', 'water', 'ammo', 'meds', 'fuel', 'wood', 'junk', 'timber', 'stone'];
const WORTH = { food: 1, water: 0.6, ammo: 0.12, meds: 2, fuel: 2.5, wood: 0.4, junk: 0.25, timber: 0.35, stone: 0.3 };
const CARRY = { food: 4, water: 4, ammo: 24, meds: 6, fuel: 1, wood: 4, junk: 2.5, timber: 3, stone: 3 };
const SLOT = { food: 'carryF', water: 'carryW', ammo: 'carryA', meds: 'carryM', fuel: 'carryU', wood: 'carryWd' };
const MATK = { junk: 0, timber: 1, stone: 2 };
const NOUN = { food: 'food', water: 'water', ammo: 'rounds', meds: 'medicine', fuel: 'cans of fuel', wood: 'firewood', junk: 'scrap', timber: 'timber', stone: 'stone' };
const pick = (a) => a[(rand() * a.length) | 0];
const clamp = (v, a = -1, b = 1) => (v < a ? a : v > b ? b : v);

export class Society {
  constructor(game, groups) {
    this.game = game; this.GR = groups;
    this.reset();
  }
  get P() { return this.game.peds; }
  get S() { return this.game.survival; }

  reset() {
    this.persons = []; this.byPed = new Map(); this.rolled = null; this.rels = new Map();
    this.nextId = 1; this.dealT = 0; this.aidT = 0;
  }

  init(g) {
    if (g.soc) return;
    g.soc = true; g.coh = 0.35 + rand() * 0.15; g.events = []; g.trades = 0; g.raids = 0; g.raided = 0; g.raider = false;
    g.leader = null; g.roles = {}; g.leaderLost = -1e9; g.fallen = [];
  }
  ev(g, txt) { g.events.unshift({ t: this.GR.time, txt }); if (g.events.length > 8) g.events.pop(); }
  clock() { const G = this.game, h = G.env.hour; return `D${G.climate.day + 1} ${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; }

  // ------------------------------------------------------------------ people
  person(g, i, role, job, lead = 0) {
    const p = {
      id: this.nextId++, i, name: `${pick(FIRST)} ${g.name}`, job, role, trait: pick(TRAITS), g, alive: true, joined: this.GR.time,
      lvl: 0.35 + rand() * 0.65, lead, kin: null, kinRel: '', died: null, cause: '',
    };
    // a group is named after whoever started it; everyone else is a stranger thrown together with them
    const founder = role === 'leader' && !this.persons.some((q) => q.g === g && q.name.endsWith(' ' + g.name));
    if (!founder) p.name = `${pick(FIRST)} ${this.GR.surname()}`;
    // family: some come in with a relative the group already knows
    const fam = this.persons.filter((q) => q.alive && q.g === g && !q.kin);
    if (fam.length && rand() < 0.22) {
      const q = pick(fam), k = pick(KIN);
      p.kin = q; q.kin = p; p.kinRel = k[0]; q.kinRel = k[1];
      // blood relatives share a name; partners and cousins often don't
      const same = k[0] === 'sibling' || k[0] === 'child' || k[0] === 'parent' || (k[0] === 'spouse' && rand() < 0.5);
      if (same) p.name = `${p.name.split(' ')[0]} ${q.name.split(' ').slice(1).join(' ')}`;
    }
    this.persons.push(p); this.byPed.set(i, p);
    return p;
  }

  /** new arrivals: does anyone bring a useful trade? */
  roll(g) {
    const P = this.P, b = g.home;
    if (!this.rolled || this.rolled.length < P.count) { const r = new Uint8Array(P.count + 256); if (this.rolled) r.set(this.rolled); this.rolled = r; }
    let h = P.headH[b.id];
    while (h >= 0) {
      const nx = P.nextH[h];
      if (P.zom[h] === HUMAN && P.home[h] === b.id && !this.rolled[h]) {
        this.rolled[h] = 1;
        for (const [role, R] of Object.entries(ROLES)) {
          if (rand() < R.p) {
            const p = this.person(g, h, role, pick(R.jobs));
            if (role === 'marksman') P.skill[h] = Math.max(P.skill[h], 0.5 + p.lvl * 0.4);
            if (this.GR.size(g) >= 4) this.ev(g, `${p.name} (${p.job}) joined`);
            break;
          }
        }
      }
      h = nx;
    }
  }

  /** someone tracked died */
  /** someone left the region (flown out, drove out): gone from the story, but not mourned */
  left(i, how) {
    const p = this.byPed.get(i);
    if (!p || !p.alive) return;
    p.alive = false; p.gone = true; p.died = this.GR.time; p.cause = how; this.byPed.delete(i);
    const g = p.g; if (!g || !g.soc) return;
    const what = p.role === 'leader' ? 'their leader' : p.role ? `their ${ROLES[p.role].label.toLowerCase()}` : '';
    this.ev(g, `${p.name}${what ? ', ' + what + ',' : ''} ${how}`);
    if (p.role === 'leader') { g.leader = null; g.leaderLost = this.GR.time - DAY; g.coh = Math.max(0.05, g.coh - 0.05); }
  }
  died(i, cause) {
    const p = this.byPed.get(i);
    if (!p || !p.alive) return;
    p.alive = false; p.died = this.GR.time; p.cause = cause; this.byPed.delete(i);
    const g = p.g; if (!g || !g.soc) return;
    g.fallen.unshift(p); if (g.fallen.length > 5) g.fallen.pop();
    const what = p.role === 'leader' ? 'their leader' : p.role ? `their ${ROLES[p.role].label.toLowerCase()}` : '';
    this.ev(g, `${p.name}${what ? ', ' + what + ',' : ''} ${cause}`);
    if (p.role === 'leader') {
      g.grief = Math.min(1.5, g.grief + 0.35); g.shock = Math.min(1, g.shock + 0.3); g.coh = Math.max(0.05, g.coh - 0.12);
      g.leader = null; g.leaderLost = this.GR.time;
      this.GR.say(g, 'leaderdead', `${p.name}, leader of the ${g.name} group, ${cause}`, true, 'bad');
    } else if (p.role && this.game.isVisible(g.home.sv.door.x, g.home.sv.door.z)) this.GR.say(g, 'dead' + p.id, `${p.name}, the ${g.name} group's ${ROLES[p.role].label.toLowerCase()}, ${cause}`);
    if (p.kin && p.kin.alive) {
      p.kin.grieving = this.GR.time; g.grief = Math.min(1.5, g.grief + 0.12);
      this.ev(g, `${p.kin.name} lost ${p.kin.kinRel === 'spouse' || p.kin.kinRel === 'partner' ? 'a partner' : 'family'}`);
    }
  }

  /** keep track of who is where, who leads, what skills each group has */
  refresh() {
    const P = this.P, B = this.game.buildings.list;
    for (const g of this.GR.list) { g.roles = {}; g.lead0 = null; }
    for (const p of this.persons) {
      if (!p.alive) continue;
      if (P.zom[p.i] !== HUMAN) { this.died(p.i, P.zom[p.i] === BITTEN ? 'was bitten' : 'died'); continue; }
      const h = P.home[p.i];
      if (h >= 0) {
        const ng = B[h].sv.grp;
        if (ng && ng !== p.g && ng.soc) {
          if (p.role === 'leader' && p.g) { p.g.leader = null; p.g.leaderLost = this.GR.time - DAY * 0.05; p.role = null; p.job = 'former leader'; }
          if (p.role && p.g && p.g.soc && this.GR.list.includes(p.g)) this.ev(p.g, `${p.name} left for the ${ng.name} group`);
          if (p.role && p.g && this.GR.list.includes(p.g)) this.ev(ng, `${p.name} (${p.job}) came over from the ${p.g.name} group`);
          p.g = ng;
        }
      }
      const g = p.g; if (!g || !g.roles || !p.alive) continue;
      if (p.role === 'leader') g.lead0 = p;
      else if (p.role && (!g.roles[p.role] || g.roles[p.role].lvl < p.lvl)) g.roles[p.role] = p;
    }
    for (const g of this.GR.list) {
      if (g.soc) g.leader = g.lead0;
      // a builder knows how to board a place up properly
      const s = g.home.sv;
      if (s.barBase === undefined) s.barBase = s.maxBar;
      s.maxBar = s.barBase + 0.25 * this.lvl(g, 'builder');
    }
  }

  /** a group of three or more wants someone to speak for it */
  elect(g) {
    const n = this.GR.size(g);
    if (g.leader || n < 3 || this.GR.time - g.leaderLost < DAY * 0.08) return;
    const P = this.P, b = g.home, cand = [];
    let h = P.headH[b.id];
    while (h >= 0) { if (P.zom[h] === HUMAN && P.home[h] === b.id && P.state[h] === HIDE) cand.push(h); h = P.nextH[h]; }
    if (!cand.length) return;
    // the one people listen to: a few names come up
    let best = null, bs = -1, second = null;
    for (let k = 0; k < Math.min(4, cand.length); k++) {
      const i = pick(cand), q = this.byPed.get(i);
      if (q && q.role && q.role !== 'leader' && q.g === g && rand() < 0.6) continue; // the nurse is needed at the beds
      const trait = q ? q.trait : pick(TRAITS);
      const sc = 0.3 + rand() * 0.5 + (trait === 'charismatic' ? 0.3 : trait === 'calm' ? 0.15 : trait === 'practical' ? 0.1 : trait === 'hot-headed' ? -0.05 : trait === 'anxious' ? -0.25 : 0);
      if (sc > bs) { second = best; bs = sc; best = { i, q, trait, sc }; } else if (!second || sc > second.sc) second = { i, q, trait, sc };
    }
    if (!best) return;
    const after = this.GR.time - g.leaderLost < DAY * 0.6;
    // after a death, a divided group may split over who comes next
    if (after && second && n >= 8 && g.coh < 0.45 && rand() < 0.4) {
      const k = Math.round(n * (0.25 + rand() * 0.15));
      if (this.GR.splitOff(g, k, `The ${g.name} group is split over who leads now: ${k} follow someone else`)) { g.coh = Math.max(0.05, g.coh - 0.05); }
    }
    let p = best.q;
    if (!p || p.g !== g) p = this.person(g, best.i, 'leader', pick(LEAD_JOBS));
    p.role = 'leader'; p.trait = best.trait; p.lead = Math.min(1, Math.max(0.15, best.sc));
    g.leader = p; g.coh = Math.min(0.95, g.coh + 0.05);
    const msg = after ? `${p.name} has taken over the ${g.name} group` : `${p.name} (${p.job}) speaks for the ${g.name} group`;
    this.ev(g, msg);
    if (n >= 6) this.GR.say(g, 'lead' + p.id, msg);
  }

  label(p) {
    if (p.role === 'leader') return 'Leader';
    if (p.role === 'medic' && this.doctorP(p)) return 'Doctor';
    return ROLES[p.role] ? ROLES[p.role].label : '';
  }
  doctorP(p) { return p.role === 'medic' && (p.lvl >= 0.9 || (p.job === 'doctor' && p.lvl >= 0.6)); }
  /** a real doctor in the group: can take off a bitten limb before the infection spreads */
  doctor(g) { const p = g && g.roles && g.roles.medic; return !!p && this.doctorP(p); }
  doctorB(b) { return !!(b && b.sv && b.sv.grp) && this.doctor(b.sv.grp); }
  /** the group's hunter (the person record), if any */
  hunter(g) { return g && g.roles && g.roles.hunter; }

  /**
   * Specialists get better with practice, and pass on what they know: with
   * someone to learn from, a member who has no trade slowly becomes an
   * apprentice and then a specialist in their own right - so a group does
   * not lose a skill for good when its only doctor or builder dies.
   */
  teach(g, dt) {
    if (!g.soc || !g.roles) return;
    const P = this.P, n = this.GR.size(g);
    for (const [role, p] of Object.entries(g.roles)) {
      if (!p || !p.alive) continue;
      p.lvl = Math.min(1, p.lvl + dt / (DAY * 30)); // practice
      if (n < 4 || p.lvl < 0.45) continue;
      const others = this.persons.filter((q) => q.alive && q.g === g && q.role === role);
      if (others.length >= 2 + (n >= 16 ? 1 : 0)) continue; // enough of them already
      g.teach = g.teach || {};
      const t = g.teach[role] = (g.teach[role] || 0) + dt * p.lvl / (DAY * 1.1);
      if (t < 1) continue;
      g.teach[role] = 0;
      // someone without a trade: untracked members first
      let h = P.headH[g.home.id], pick = -1;
      while (h >= 0) { if (P.zom[h] === HUMAN && P.home[h] === g.home.id && !this.byPed.has(h)) { pick = h; break; } h = P.nextH[h]; }
      if (pick < 0) continue;
      const q = this.person(g, pick, role, `${p.job.split(' ').pop()}'s apprentice`);
      q.lvl = 0.2 + rand() * 0.15; q.pupil = p.name;
      if (role === 'marksman') P.skill[pick] = Math.max(P.skill[pick], 0.4 + q.lvl * 0.4);
      this.ev(g, `${q.name} has learned the ${ROLES[role].label.toLowerCase()}'s trade from ${p.name}`);
      this.GR.game.stats.taught = (this.GR.game.stats.taught || 0) + 1;
    }
  }

  /** a role's skill in g, 0 if nobody has it */
  lvl(g, role) { const p = g && g.roles && g.roles[role]; return p ? p.lvl : 0; }
  lvlB(b, role) { return b && b.sv && b.sv.grp ? this.lvl(b.sv.grp, role) : 0; }

  // ------------------------------------------------------------------ morale hooks
  /** what the people and the neighbours add to a group's mood */
  moodFactors(g, why) {
    const out = { fear: 0, content: 0, hope: 0 };
    if (!g.soc) return out;
    const n = this.GR.size(g), L = g.leader;
    if (L) {
      const k = L.lead;
      out.hope += 0.12 * k; out.fear -= 0.08 * k; out.content += 0.04 * k;
      if (L.trait === 'hot-headed' || L.trait === 'selfish') out.content -= 0.05;
      if (k > 0.6) why(`Led by ${L.name}`, 0.15 + k * 0.1);
    } else if (n >= 5) {
      const lost = this.GR.time - g.leaderLost < DAY * 0.6;
      out.hope -= lost ? 0.12 : 0.06;
      why(lost ? 'Their leader is dead' : 'No one in charge', lost ? -0.45 : -0.15);
    }
    if (g.roles.medic) { out.hope += 0.04; out.content += 0.03; if (this.S && g.home.sv.sick > 0) why(`${g.roles.medic.name} tends the sick`, 0.25); }
    out.content += (g.coh - 0.5) * 0.12; out.hope += (g.coh - 0.5) * 0.15; out.fear -= (g.coh - 0.5) * 0.06;
    if (g.coh > 0.7) why('They stick together', 0.15); else if (g.coh < 0.2) why('Bickering and distrust', -0.25);
    let allies = 0, foes = 0, raidedBy = null;
    for (const r of this.rels.values()) {
      if (r.a !== g && r.b !== g) continue;
      const o = r.a === g ? r.b : r.a;
      if (!this.GR.list.includes(o)) continue;
      if (r.ally) allies++;
      if (r.enemy) { foes++; if (r.raidT > this.GR.time - DAY && r.raider === o) raidedBy = o; }
    }
    if (allies) { out.hope += Math.min(0.1, allies * 0.05); out.fear -= Math.min(0.06, allies * 0.03); why(`${allies} allied group${allies > 1 ? 's' : ''}`, 0.2); }
    if (raidedBy) { out.fear += 0.12; out.hope -= 0.08; why(`Raided by the ${raidedBy.name} group`, -0.6); }
    else if (foes) { out.fear += 0.05; why(`Enemies nearby`, -0.2); }
    if (g.raider) { out.content += 0.03; out.hope -= 0.04; } // full bellies, bad consciences
    return out;
  }

  // ------------------------------------------------------------------ relations
  rel(a, b) {
    const k = a.id < b.id ? a.id + ':' + b.id : b.id + ':' + a.id;
    let r = this.rels.get(k);
    if (!r) {
      r = { a, b, v: (rand() - 0.4) * 0.25 - (a.raider || b.raider ? 0.35 : 0), trades: 0, gifts: 0, ally: false, enemy: false, raidT: -1e9, raider: null, aidT: -1e9, note: '' };
      this.rels.set(k, r);
    }
    return r;
  }
  adjust(a, b, dv, note) {
    const r = this.rel(a, b);
    r.v = clamp(r.v + dv);
    if (note) r.note = note;
    if (!r.ally && !r.enemy && r.v >= 0.5 && r.trades + r.gifts >= 2 && !a.raider && !b.raider) {
      r.ally = true;
      const t = `The ${a.name} and ${b.name} groups have agreed to stand by each other`;
      this.ev(a, t); this.ev(b, t); this.GR.say(a, 'ally' + b.id, t, true, 'info');
    }
    if (r.ally && r.v < 0.25) { r.ally = false; const t = `The ${a.name} and ${b.name} groups have fallen out`; this.ev(a, t); this.ev(b, t); }
    if (!r.enemy && r.v <= -0.6) { r.enemy = true; r.ally = false; }
    if (r.enemy && r.v > -0.2) r.enemy = false;
    return r;
  }
  relWord(r) {
    return r.ally ? 'allies' : r.enemy ? 'enemies' : r.v > 0.4 ? 'friendly' : r.v > 0.12 ? 'on good terms' : r.v > -0.15 ? 'neutral' : r.v > -0.4 ? 'wary' : 'hostile';
  }
  dist(a, b) { const p = a.home.sv.door, q = b.home.sv.door; return Math.hypot(p.x - q.x, p.z - q.z); }

  // ------------------------------------------------------------------ the economy of the end of the world
  /** what one more unit of good k is worth to group g (in rough person-days of food) */
  need(g, k) {
    const s = g.home.sv, n = Math.max(1, this.GR.size(g)), dist = this.S.districts[s.district], tap = s.well || dist.water;
    let m;
    switch (k) {
      case 'food': m = 1.6 / (0.4 + s.food / n); break;
      case 'water': m = tap ? 0.05 : 1.3 / (0.4 + (s.water + s.raw * 0.8) / n); break;
      case 'ammo': m = 0.8 / (0.4 + s.ammo / (n * 3)); break;
      case 'meds': m = s.sick > 0 ? 3 / (0.5 + s.meds / s.sick) : 0.5 / (1 + s.meds / 3); break;
      case 'fuel': m = s.gen ? 1.5 / (0.5 + (s.fuel + s.diesel) / 2) : 0.15; break;
      case 'wood': m = !dist.on ? 1 / (0.5 + s.wood / n) : 0.15; break;
      default: m = g.comp && g.comp.stage < g.comp.target ? 0.9 / (0.5 + (s[k] || 0) / 20) : 0.1;
    }
    return Math.min(8, m) * WORTH[k];
  }
  /** how much of k g can do without */
  spare(g, k) {
    const s = g.home.sv, n = Math.max(1, this.GR.size(g)), tap = s.well || this.S.districts[s.district].water;
    const keep = { food: 3 * n, water: tap ? 0 : 2.5 * n, ammo: 2 * n, meds: 2 + s.sick * 2, fuel: s.gen ? 2 : 0, wood: 2 * n, junk: 15, timber: 15, stone: 15 }[k];
    return Math.max(0, (s[k] || 0) - keep);
  }
  /** is g in a state to send people out? */
  free(g, k = 2, r = 30) {
    const s = g.home.sv, P = this.P;
    return s.res >= k + 1 && !s.overrun && P.occZ[g.home.id] === 0 && !P.zombieNear(s.door.x, s.door.z, r) && this.GR.S.intact(g.home);
  }

  think() {
    const GR = this.GR, list = GR.list;
    for (const g of list) { this.init(g); this.roll(g); }
    this.refresh();
    for (const g of list) this.elect(g);
    for (const g of list) this.teach(g, 2);
    // cohesion: time together, a good leader and success knit a group; misery and strangers unravel it
    for (const g of list) {
      const m = g.mood, L = g.leader;
      const d = 0.12 + (L ? L.lead * 0.25 : -0.05) + Math.min(0.2, g.success * 0.3) - (m.content < 0.3 ? 0.25 : 0) - (m.fear > 0.7 ? 0.1 : 0);
      g.coh = clamp(g.coh + d / DAY, 0.05, 0.95);
      if (g.lastN !== undefined && GR.size(g) > g.lastN + 1) g.coh = Math.max(0.05, g.coh - (GR.size(g) - g.lastN) / Math.max(4, GR.size(g)) * 0.15);
      g.lastN = GR.size(g);
      // trust fades unless it is kept up
      for (const r of this.rels.values()) if (r.a === g) r.v *= 1 - 2 / (DAY * 4);
    }
    // close neighbours who keep their heads down and look out for each other come to trust one another
    if ((this.nearT = (this.nearT || 0) - 2) <= 0) {
      this.nearT = 10;
      const alive = new Set(list);
      for (const [k, r] of this.rels) if (!alive.has(r.a) || !alive.has(r.b)) this.rels.delete(k);
      this.persons = this.persons.filter((p) => p.alive || (p.g && alive.has(p.g) && this.GR.time - p.died < DAY * 3));
      for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
        const a = list[x], b = list[y];
        if (a.raider || b.raider || !a.soc || !b.soc || this.dist(a, b) > 200) continue;
        const r = this.rel(a, b);
        if (!r.enemy) this.adjust(a, b, 0.008);
      }
    }
    // allies under attack get help
    if ((this.aidT -= 2) <= 0) { this.aidT = 4; this.aid(); }
    // one group at a time sounds out its neighbours
    if ((this.dealT -= 2) <= 0) {
      this.dealT = 3;
      const g = list.length ? pick(list) : null;
      if (g && g.soc && GR.S.alert && !GR.night() || (g && g.raider)) this.act(g);
    }
  }

  act(g) {
    const GR = this.GR, m = g.mood, n = GR.size(g);
    if (!g || !g.soc || n < 3) return;
    if (this.tryRaid(g)) return;
    if (GR.night()) return;
    if (this.tryGift(g)) return;
    if (rand() < 0.6) this.tryTrade(g);
  }

  neighbours(g, range) {
    const out = [];
    for (const h of this.GR.list) {
      if (h === g || !h.soc || h.home.sv.overrun || this.GR.size(h) < 2) continue;
      const d = this.dist(g, h); if (d <= range) out.push({ h, d });
    }
    return out;
  }

  /** send couriers from g to h with a load each of good x, to bring back good y */
  dispatch(g, h, kind, x, qx, y, qy, n, work, extra = {}) {
    const P = this.P, s = g.home.sv, party = [];
    const deal = { g, h, kind, x, qx, y, qy, party, done: 0, ...extra };
    const door = h.home.sv.door;
    P.sendWork(g.home, T_SALV, () => ({ kind, b: h.home, x: door.x, z: door.z, work, deal }), n, party);
    if (!party.length) return null;
    // load up
    if (x && qx > 0) {
      const share = Math.min(qx, s[x] || 0) / party.length;
      for (const i of party) {
        if (SLOT[x]) P[SLOT[x]][i] += share; else { P.carryMt[i] = share; P.carryK[i] = MATK[x]; }
        s[x] -= share;
      }
    }
    return deal;
  }

  tryTrade(g) {
    if (!this.free(g, 2) || g.raider) return false;
    // the nearest dozen neighbours are the ones anyone would walk to
    const nb = this.neighbours(g, 650).sort((p, q) => p.d - q.d).slice(0, 12);
    const tab = (o) => { const n = {}, sp = {}; for (const k of GOODS) { n[k] = this.need(o, k); sp[k] = this.spare(o, k); } return { n, sp }; };
    const G0 = tab(g);
    let best = null, bs = 0;
    for (const { h, d } of nb) {
      const key = g.id < h.id ? g.id + ':' + h.id : h.id + ':' + g.id, r0 = this.rels.get(key);
      if ((r0 && r0.enemy) || h.raider) continue;
      const H = tab(h), r = r0 || { v: 0 };
      for (const x of GOODS) {
        const sx = G0.sp[x]; if (sx * WORTH[x] < 2) continue;
        const ga = G0.n[x], hb = H.n[x];
        if (hb <= ga * 1.15) continue;
        for (const y of GOODS) {
          if (y === x) continue;
          const sy = H.sp[y]; if (sy * WORTH[y] < 2) continue;
          const gy = G0.n[y], hy = H.n[y];
          if (gy <= hy * 1.15) continue;
          // how much value 2-3 couriers can carry each way
          const W = Math.min(sx * WORTH[x], sy * WORTH[y], 3 * CARRY[x] * WORTH[x], 3 * CARRY[y] * WORTH[y]);
          const gain = (gy / WORTH[y] - ga / WORTH[x]) * W + (hb / WORTH[x] - hy / WORTH[y]) * W;
          const sc = gain * (1 + r.v) - d / 200;
          if (sc > bs) { bs = sc; best = { h, x, y, W }; }
        }
      }
    }
    if (!best) return false;
    const { h, x, y, W } = best, r = this.rel(g, h);
    // the other side has to open the gate to strangers first
    const L = h.leader;
    const accept = 0.7 + r.v * 0.5 - (h.mood.fear > 0.6 ? 0.35 : 0) - (L && L.trait === 'stubborn' ? 0.2 : 0) - (L && L.trait === 'cautious' && r.trades === 0 ? 0.15 : 0) + (h.mood.content < 0.3 ? 0.1 : 0);
    if (rand() > accept) {
      this.adjust(g, h, -0.04, 'turned down a trade');
      this.ev(g, `The ${h.name} group turned down a trade`);
      return true;
    }
    // haggling: the side that needs it more gives a little more
    const fair = 0.9 + r.v * 0.1;
    const qx = W / WORTH[x], qy = (W / WORTH[y]) * fair;
    const n = Math.min(3, Math.max(2, Math.ceil(Math.max(qx / CARRY[x], qy / CARRY[y]))));
    const deal = this.dispatch(g, h, 'trade', x, qx, y, qy, n, 6 + rand() * 6);
    if (!deal) return false;
    this.ev(g, `Couriers sent to the ${h.name} group: ${Math.round(qx)} ${NOUN[x]} for ${Math.round(qy)} ${NOUN[y]}`);
    if (this.game.isVisible(g.home.sv.door.x, g.home.sv.door.z) || this.game.isVisible(h.home.sv.door.x, h.home.sv.door.z))
      this.GR.say(g, 'trade' + h.id, `The ${g.name} group is trading ${NOUN[x]} for ${NOUN[y]} with the ${h.name} group`);
    return true;
  }

  /** friends who are starving get fed */
  tryGift(g) {
    if (!this.free(g, 2) || g.raider || g.foodD < 5) return false;
    const L = g.leader, kind = L && L.trait === 'kind';
    for (const { h } of this.neighbours(g, 500)) {
      const r = this.rel(g, h);
      if (!(r.ally || r.v > 0.3 || kind) || r.enemy || h.foodD > 0.8 || this.GR.time - (r.giftT || -1e9) < DAY * 0.3) continue;
      const q = Math.min(this.spare(g, 'food'), 3 * CARRY.food);
      if (q < 3) continue;
      const deal = this.dispatch(g, h, 'gift', 'food', q, null, 0, Math.min(3, Math.ceil(q / CARRY.food)), 4);
      if (!deal) return false;
      r.giftT = this.GR.time;
      this.ev(g, `Sent ${Math.round(q)} days of food to the starving ${h.name} group`);
      this.GR.say(g, 'gift' + h.id, `The ${g.name} group is sending food to the starving ${h.name} group`);
      return true;
    }
    return false;
  }

  /** allies send fighters when the dead are at the other's wall */
  aid() {
    const GR = this.GR, P = this.P;
    for (const r of this.rels.values()) {
      if (!r.ally) continue;
      for (const [a, b] of [[r.a, r.b], [r.b, r.a]]) {
        if (!GR.list.includes(a) || !GR.list.includes(b)) continue;
        const sb = b.home.sv, c = b.comp;
        const pressed = (c && GR.time - c.attT < 4) || P.occZ[b.home.id] > 0 || P.countZombies(sb.door.x, sb.door.z, 30) >= 8;
        if (!pressed || GR.time - r.aidT < 90 || !this.free(a, 4, 12) || a.home.sv.ammo < 10 || this.dist(a, b) > 600) continue;
        const k = Math.min(4, a.home.sv.res - 3);
        const deal = this.dispatch(a, b, 'aid', null, 0, null, 0, k, 70);
        if (!deal) continue;
        for (const i of deal.party) { const q = Math.min(10, Math.floor(a.home.sv.ammo / k)); P.gun[i] += q; a.home.sv.ammo -= q; }
        r.aidT = GR.time;
        const t = `The ${a.name} group is sending ${deal.party.length} fighters to help the ${b.name} group`;
        this.ev(a, t); this.ev(b, t); GR.say(a, 'aid' + b.id, t, true, 'info');
      }
    }
  }

  /** desperate or ruthless groups take what they need */
  tryRaid(g) {
    const GR = this.GR, s = g.home.sv, n = GR.size(g), m = g.mood, L = g.leader;
    if (n < 5 || s.res < 5 || s.ammo < 10 || !this.free(g, 4)) return false;
    const desperate = g.foodD < 1.2 || (s.sick > 1 && s.meds < 1) || (!s.well && g.waterD < 0.8);
    const ruthless = L && (L.trait === 'selfish' || L.trait === 'hot-headed');
    let grudge = null;
    for (const r of this.rels.values()) if (r.enemy && (r.a === g || r.b === g) && r.raider && r.raider !== g) grudge = r.raider;
    if (!desperate && !g.raider && !grudge) return false;
    const p = (desperate ? 0.18 : 0) + (ruthless ? 0.15 : 0) + (g.raider ? 0.25 : 0) + (grudge ? 0.12 : 0) + (m.hope < 0.3 ? 0.08 : 0) - g.coh * 0.1 - (L && L.trait === 'kind' ? 0.15 : 0);
    if (rand() > p * 0.5) return false;
    // whom: richer, weaker, not friends
    let best = null, bs = 0;
    for (const { h, d } of this.neighbours(g, 700)) {
      const r = this.rel(g, h);
      if (r.ally || (r.v > 0.35 && h !== grudge) || h.home.sv.camp) continue;
      const hs = h.home.sv;
      const loot = hs.food * WORTH.food + hs.ammo * WORTH.ammo + hs.meds * WORTH.meds + hs.fuel * WORTH.fuel;
      const def = this.defence(h);
      const sc = (loot / (def + 2)) * (h === grudge ? 2 : 1) - d / 300;
      if (sc > bs && loot > 8) { bs = sc; best = h; }
    }
    if (!best) return false;
    const k = Math.min(6, s.res - 2, Math.floor(s.ammo / 4));
    if (k < 3) return false;
    const deal = this.dispatch(g, best, 'raid', null, 0, null, 0, k, 3);
    if (!deal) return false;
    for (const i of deal.party) { const q = Math.min(10, Math.floor(s.ammo / k)); this.P.gun[i] += q; s.ammo -= q; }
    this.ev(g, `${deal.party.length} armed members set out for the ${best.name} group's place`);
    if (this.game.isVisible(s.door.x, s.door.z)) GR.say(g, 'raidout', `Armed members of the ${g.name} group are heading for ${best.home.name}`, false, 'warn');
    return true;
  }

  defence(h) {
    const s = h.home.sv, c = h.comp, res = s.res + this.helpers(h.home).length;
    const wall = c ? [1, 1.3, 1.8, 2.4][c.stage] : 1;
    return res * 0.55 * (1 + (s.barricade / Math.max(0.1, s.maxBar)) * 0.4) * wall + Math.min(res, s.ammo / 4) * 0.5 * (1 + this.lvl(h, 'marksman'));
  }
  helpers(b) {
    const s = b.sv; if (!s.aid) return [];
    const P = this.P, t = this.GR.time;
    s.aid = s.aid.filter((a) => a.until > t && P.zom[a.i] === HUMAN && P.hb[a.i] === b.id && P.state[a.i] === HIDE);
    return s.aid;
  }

  /** a courier, a fighter or a raider has reached the other group's door */
  reach(i, t) {
    const d = t.deal; if (!d) return;
    if (t.kind === 'aid') { const s = t.b.sv; (s.aid || (s.aid = [])).push({ i, until: this.GR.time + t.work }); }
    else if (t.kind === 'raid' && !d.resolved) this.raid(d);
    else if (t.kind === 'raid') this.P.taskT[i] = 0.5;
  }

  /** the job at the other end is done (salvaged() hands it over here); returns true if handled */
  finish(i, t) {
    const P = this.P, d = t.deal, GR = this.GR;
    if (!d) return true;
    const { g, h } = d, hs = h.home.sv;
    if (t.kind === 'trade' || t.kind === 'gift') {
      // hand over the load
      if (d.x) {
        if (SLOT[d.x]) { hs[d.x] += P[SLOT[d.x]][i]; P[SLOT[d.x]][i] = 0; }
        else if (P.carryMt[i] > 0) { hs[d.x] = (hs[d.x] || 0) + P.carryMt[i]; P.carryMt[i] = 0; }
      }
      // and take the other side's goods home
      if (d.y && d.qy > 0) {
        const share = Math.min(d.qy / d.party.length, hs[d.y] || 0);
        hs[d.y] -= share;
        if (SLOT[d.y]) P[SLOT[d.y]][i] += share; else { P.carryMt[i] = share; P.carryK[i] = MATK[d.y]; }
      }
      d.done++;
      if (d.done === 1) {
        const r = this.rel(g, h);
        if (t.kind === 'trade') { r.trades++; g.trades++; h.trades++; this.adjust(g, h, 0.2, 'traded'); this.ev(h, `Traded with the ${g.name} group`); g.success += 0.05; h.success += 0.05; }
        else { r.gifts++; this.adjust(g, h, 0.35, 'sent food when they starved'); this.ev(h, `The ${g.name} group sent food`); h.success += 0.15; h.grief = Math.max(0, h.grief - 0.05); }
      }
    } else if (t.kind === 'aid') {
      if (!d.thanked) { d.thanked = true; this.adjust(g, h, 0.15, 'came to help'); }
    }
    return true;
  }

  /** gunfight at the door */
  raid(d) {
    d.resolved = true;
    const P = this.P, G = this.game, GR = this.GR, { g, h } = d, hb = h.home, hs = hb.sv, door = hs.door;
    const raiders = d.party.filter((i) => P.zom[i] === HUMAN && P.task[i] === T_SALV && Math.hypot(P.x[i] - door.x, P.z[i] - door.z) < 45);
    if (!raiders.length) return;
    let A = 0;
    for (const i of raiders) A += (0.6 + P.skill[i]) * (P.gun[i] > 0 ? 1.6 : 0.7);
    A *= 1 + this.lvl(g, 'marksman') * 0.3;
    const D = this.defence(h);
    const p = A / (A + D), win = rand() < p;
    // the shooting: muzzle flashes, noise that carries for blocks
    const shots = 6 + ((rand() * 10) | 0);
    for (let k = 0; k < shots; k++) {
      const r = raiders[k % raiders.length];
      G.onPersonShot(P.x[r], P.z[r], door.x + (rand() - 0.5) * 4, door.z + (rand() - 0.5) * 4, false);
      if (P.gun[r] > 0) P.gun[r]--;
    }
    hs.ammo = Math.max(0, hs.ammo - Math.min(hs.ammo, shots));
    P.makeNoise(-1, door.x, door.z, 110, true);
    // casualties on both sides
    let lostA = 0, lostD = 0;
    for (const i of raiders) if (rand() < (1 - p) * 0.3) { this.slay(i, g, 'was shot raiding the ' + h.name + ' group'); lostA++; }
    const victims = [];
    let q = P.headH[hb.id];
    while (q >= 0) { if (P.zom[q] === HUMAN && P.home[q] === hb.id && P.state[q] === HIDE) victims.push(q); q = P.nextH[q]; }
    for (const i of victims) if (lostD < 4 && rand() < p * 0.12) { this.slay(i, h, `was shot by raiders from the ${g.name} group`); lostD++; }
    const alive = raiders.filter((i) => P.zom[i] === HUMAN);
    let took = '';
    if (win) {
      const frac = 0.35 + rand() * 0.2, got = [];
      for (const k of ['food', 'ammo', 'meds', 'fuel', 'water']) {
        let amt = (hs[k] || 0) * frac, given = 0;
        for (const i of alive) {
          const cap = CARRY[k] * 1.5, x = Math.min(cap, amt - given); if (x <= 0) break;
          P[SLOT[k]][i] += x; given += x;
        }
        hs[k] -= given; if (given >= 1) got.push(`${Math.round(given)} ${NOUN[k]}`);
      }
      took = got.slice(0, 3).join(', ');
      g.raids++; g.success += 0.2; if (g.raids >= 2 || (g.leader && g.leader.trait === 'selfish')) g.raider = true;
      h.raided++;
    } else { g.shock = Math.min(1, g.shock + 0.3); }
    for (const i of alive) { P.task[i] = T_RETURN; P.chop[i] = null; if (P.state[i] === HIDE) P.leave(i, false); }
    h.shock = Math.min(1, h.shock + (win ? 0.8 : 0.45));
    const r = this.rel(g, h);
    r.raidT = GR.time; r.raider = g; r.v = -1; r.enemy = true; r.ally = false; r.note = win ? 'raided them' : 'tried to raid them';
    // word gets around
    for (const { h: o } of this.neighbours(g, 800)) if (o !== h) this.adjust(g, o, -0.25);
    const head = win ? `Raiders from the ${g.name} group robbed the ${h.name} group at ${hb.name}` : `The ${h.name} group fought off raiders from the ${g.name} group`;
    const tail = `${lostD ? ` · ${lostD} defender${lostD > 1 ? 's' : ''} killed` : ''}${lostA ? ` · ${lostA} raider${lostA > 1 ? 's' : ''} killed` : ''}`;
    this.ev(g, (win ? `Raided the ${h.name} group${took ? ': ' + took : ''}` : `Raid on the ${h.name} group failed`) + tail);
    this.ev(h, (win ? `Robbed by the ${g.name} group${took ? ': ' + took : ''}` : `Fought off the ${g.name} group`) + tail);
    GR.say(h, 'raid' + g.id, head + tail, true, win ? 'bad' : 'warn');
  }

  /** a person dies by violence (and, like everyone now, will get up again) */
  slay(i, g, cause) {
    const P = this.P, home = P.home[i];
    if (P.state[i] === HIDE) { P.zom[i] = BITTEN; P.knock[i] = 25 + rand() * 40; }
    else { P.zom[i] = BITTEN; P.state[i] = DOWN; P.fall[i] = 0; P.kvy[i] = 0; P.kvx[i] = P.kvz[i] = 0; P.knock[i] = 10 + rand() * 20; }
    P.infected++;
    this.died(i, cause);
    if (home >= 0) this.GR.loss(home, false);
  }

  // ------------------------------------------------------------------ the panel
  panel(g) {
    if (!g.soc) return null;
    const P = this.P, people = this.persons.filter((p) => p.alive && p.g === g);
    const desc = (p) => ({
      name: p.name, role: this.label(p), job: p.job + (p.pupil && p.lvl < 0.45 ? ', still learning' : ''), trait: p.trait,
      lvl: p.role === 'leader' ? p.lead : p.lvl, kin: p.kin ? `${p.kinRel} of ${p.kin.name.split(' ')[0]}${p.kin.alive ? '' : ' †'}` : '',
      out: P.state[p.i] !== HIDE, grieving: p.grieving && this.GR.time - p.grieving < DAY,
    });
    const rels = [];
    for (const r of this.rels.values()) {
      if (r.a !== g && r.b !== g) continue;
      const o = r.a === g ? r.b : r.a;
      if (!this.GR.list.includes(o) || (!r.note && !r.trades && Math.abs(r.v) < 0.15)) continue;
      rels.push({ name: `${o.name} group`, word: this.relWord(r), v: r.v, trades: r.trades, note: r.note, raider: o.raider, d: Math.round(this.dist(g, o)) });
    }
    rels.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    return {
      leader: g.leader ? desc(g.leader) : null, members: people.filter((p) => p !== g.leader).map(desc), fallen: g.fallen.map((p) => ({ name: p.name, role: this.label(p), cause: p.cause })),
      coh: g.coh, rels: rels.slice(0, 6), events: g.events.slice(0, 6).map((e) => ({ ago: this.ago(e.t), txt: e.txt })), raider: g.raider, trades: g.trades, raids: g.raids, raided: g.raided,
    };
  }
  ago(t) { const s = this.GR.time - t, h = s / 20; return h < 1 ? `${Math.max(1, Math.round(s / 20 * 60))} min` : h < 24 ? `${Math.round(h)} h` : `${(h / 24).toFixed(1)} d`; }
}
