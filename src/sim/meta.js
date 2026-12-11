/**
 * The strain archive: what carries over from one game as the virus to the
 * next. Every run ends with DNA, whatever the result; DNA buys perks that
 * hold for every later run: a head start, cheaper trees, mutations the strain
 * is born with, the blueprints of the special infected and deeper tiers of
 * each tree.
 *
 * Saved in the browser (localStorage) and, where the page runs as a published
 * artifact with a signed-in viewer, in that viewer's own private record, so
 * the archive follows them to another device.
 */
const KEY = 'crumbleton-strain-archive-v1';

export const PERKS = [
  // ---- the start of a run
  { id: 'start', group: 'Head start', name: 'Primed strain', max: 3, cost: [40, 90, 160], desc: 'Begin every run with 3 more mutation points per level.' },
  { id: 'seed', group: 'Head start', name: 'Spare carriers', max: 2, cost: [80, 180], need: 80, desc: 'Each level gives one free extra carrier per run, released anywhere.' },
  { id: 'cheapseed', group: 'Head start', name: 'Cheap carriers', max: 1, cost: [60], desc: 'New carriers cost 3 points less.' },
  { id: 'gain', group: 'Head start', name: 'Opportunist', max: 2, cost: [100, 220], need: 150, desc: '+15% mutation points from every source, per level.' },
  { id: 'grace', group: 'Head start', name: 'Stubborn', max: 1, cost: [50], desc: 'Patient zero is free to replace until 60 infections, and a dying virus gets twice as long to come back.' },
  // ---- cheaper trees
  { id: 'd_trans', group: 'Cheaper trees', name: 'Transmission discount', max: 2, cost: [50, 120], desc: 'Transmission mutations cost 15% less per level.' },
  { id: 'd_stealth', group: 'Cheaper trees', name: 'Stealth discount', max: 2, cost: [50, 120], desc: 'Stealth mutations cost 15% less per level.' },
  { id: 'd_dead', group: 'Cheaper trees', name: 'The dead discount', max: 2, cost: [50, 120], desc: 'Mutations of the dead cost 15% less per level.' },
  { id: 'd_resist', group: 'Cheaper trees', name: 'Resistance discount', max: 2, cost: [50, 120], desc: 'Resistance mutations cost 15% less per level.' },
  { id: 'd_beyond', group: 'Cheaper trees', name: 'Beyond the cordon discount', max: 2, cost: [50, 120], desc: 'Mutations for the world outside cost 15% less per level.' },
  { id: 'd_spec', group: 'Cheaper trees', name: 'Specialised strains', max: 2, cost: [120, 250], need: 300, desc: 'Special infected cost 20% less per level.' },
  // ---- deeper tiers
  { id: 'g_trans', group: 'Deep genome', name: 'Transmission tier III', max: 1, cost: [100], need: 150, desc: 'Unlocks Claws, Arterial spray and Septic remains.' },
  { id: 'g_stealth', group: 'Deep genome', name: 'Stealth tier III', max: 1, cost: [100], need: 150, desc: 'Unlocks Silent carriers and Shadows.' },
  { id: 'g_dead', group: 'Deep genome', name: 'The dead tier III', max: 1, cost: [120], need: 250, desc: 'Unlocks Frenzy, Siege and Bone armour.' },
  { id: 'g_resist', group: 'Deep genome', name: 'Resistance tier III', max: 1, cost: [140], need: 350, desc: 'Unlocks Recombinant and Untreatable.' },
  { id: 'g_beyond', group: 'Deep genome', name: 'Beyond tier III', max: 1, cost: [140], need: 350, desc: 'Unlocks Ghost clusters and Overwhelmed hospitals.' },
  { id: 'g_end', group: 'Deep genome', name: 'Endgame genome', max: 1, cost: [450], need: 2500, desc: 'Unlocks Nowhere to hide: without it a few people always survive somewhere, and the virus can never win.' },
  { id: 'g_spec', group: 'Deep genome', name: 'Hive genome', max: 1, cost: [300], need: 1200, desc: 'Unlocks Hive: far more special infected at once.' },
  // ---- born with it
  { id: 'i_jaw', group: 'Innate mutations', name: 'Born with: Locking jaw', max: 1, cost: [70], trait: 'jaw', desc: 'Every run starts with Locking jaw for free.' },
  { id: 'i_incub', group: 'Innate mutations', name: 'Born with: Slow incubation', max: 1, cost: [110], need: 120, trait: 'incub', desc: 'Every run starts with Slow incubation for free.' },
  { id: 'i_blood', group: 'Innate mutations', name: 'Born with: Infectious blood', max: 1, cost: [100], need: 120, trait: 'blood', desc: 'Every run starts with Infectious blood for free.' },
  { id: 'i_hidden', group: 'Innate mutations', name: 'Born with: Small wounds', max: 1, cost: [120], need: 200, trait: 'hidden', desc: 'Every run starts with Small wounds for free.' },
  { id: 'i_ears', group: 'Innate mutations', name: 'Born with: Keen hearing', max: 1, cost: [70], trait: 'ears', desc: 'Every run starts with Keen hearing for free.' },
  { id: 'i_travel', group: 'Innate mutations', name: 'Born with: Hitchhiker', max: 1, cost: [90], need: 120, trait: 'travel', desc: 'Every run starts with Hitchhiker for free.' },
  { id: 'i_cold', group: 'Innate mutations', name: 'Born with: Cold resistance', max: 1, cost: [80], need: 80, trait: 'cold', desc: 'Every run starts with Cold resistance for free.' },
  // ---- blueprints of the special infected
  { id: 'bp_brute', group: 'Blueprints', name: 'Blueprint: Brute', max: 1, cost: [120], need: 60, desc: 'The Brute can be evolved in a run.' },
  { id: 'bp_climber', group: 'Blueprints', name: 'Blueprint: Climber', max: 1, cost: [150], need: 200, desc: 'The Climber can be evolved in a run.' },
  { id: 'bp_bloater', group: 'Blueprints', name: 'Blueprint: Bloater', max: 1, cost: [180], need: 350, desc: 'The Bloater can be evolved in a run.' },
  { id: 'bp_spitter', group: 'Blueprints', name: 'Blueprint: Spitter', max: 1, cost: [220], need: 500, desc: 'The Spitter can be evolved in a run.' },
  { id: 'bp_mimic', group: 'Blueprints', name: 'Blueprint: Mimic', max: 1, cost: [300], need: 800, desc: 'The Mimic can be evolved in a run.' },
  { id: 'bp_alpha', group: 'Blueprints', name: 'Blueprint: Alpha', max: 1, cost: [400], need: 1200, desc: 'The Alpha can be evolved in a run.' },
  // ---- where the runs are played
  { id: 'bigcity', group: 'Cities', name: 'Bigger cities', max: 2, cost: [150, 320], need: 250, desc: 'Level 1 opens cities of 10 × 10 blocks (1,700 people), level 2 of 12 × 12 blocks (2,500 people). Choose the size on the city card below. More people: more to infect, and more DNA.' },
  // ---- the other side
  { id: 'redtape', group: 'The army', name: 'Red tape', max: 1, cost: [150], need: 250, desc: 'The army\'s lab opens half a day later than it could.' },
  { id: 'cuts', group: 'The army', name: 'Budget cuts', max: 1, cost: [250], need: 600, desc: 'The army\'s lab has 3 virologists instead of 4.' },
];

const blank = () => ({ dna: 0, total: 0, runs: [], perks: {}, wins: 0, best: 0, n: 0, bestRun: null });
/** a run's curve thinned to at most n points, the last one kept */
/** the moments of a run worth keeping in the archive: the turns, and the mutations as ticks */
export function keepMarks(m) {
  if (!Array.isArray(m)) return [];
  const ok = m.filter((x) => x && isFinite(x.t) && typeof x.txt === 'string' && ['key', 'bad', 'event', 'mut'].includes(x.kind));
  const turns = ok.filter((x) => x.kind !== 'mut').slice(-12), muts = ok.filter((x) => x.kind === 'mut').slice(0, 40);
  return [...turns, ...muts].map((x) => ({ t: Math.round(x.t), kind: x.kind, txt: x.txt.slice(0, 80) }));
}
export function thin(c, n = 60) {
  if (!Array.isArray(c)) return [];
  c = c.filter((p) => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])).map((p) => [+p[0], +p[1]]);
  if (c.length <= n) return c;
  const out = []; for (let i = 0; i < n - 1; i++) out.push(c[Math.floor((i * (c.length - 1)) / (n - 1))]);
  out.push(c[c.length - 1]); return out;
}
function clean(o) {
  const d = blank();
  if (!o || typeof o !== 'object') return d;
  d.dna = Math.max(0, +o.dna || 0); d.total = Math.max(0, +o.total || 0);
  d.wins = +o.wins || 0; d.best = +o.best || 0; d.n = +o.n || 0;
  if (Array.isArray(o.runs)) d.runs = o.runs.slice(0, 12).map((r) => ({ t: +r.t || 0, result: r.result === 'win' ? 'win' : 'lose', days: +r.days || 0, inf: +r.inf || 0, country: +r.country || 0, dna: +r.dna || 0, city: typeof r.city === 'string' ? r.city.slice(0, 24) : '', reach: +r.reach || 0, curve: thin(r.curve, 48), marks: keepMarks(r.marks) }));
  const b = o.bestRun; if (b && typeof b === 'object' && +b.reach > 0) d.bestRun = { reach: +b.reach, days: +b.days || 0, result: b.result === 'win' ? 'win' : 'lose', t: +b.t || 0, curve: thin(b.curve) };
  if (o.perks && typeof o.perks === 'object') for (const p of PERKS) { const v = +o.perks[p.id] || 0; if (v > 0) d.perks[p.id] = Math.min(p.max, v); }
  return d;
}
const timeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

export class Meta {
  constructor() {
    this.d = blank(); this.where = 'memory'; this.doc = null; this.chain = Promise.resolve(); this.listeners = [];
    try { const s = localStorage.getItem(KEY); if (s) this.d = clean(JSON.parse(s)); this.where = 'browser'; } catch { /* private mode */ }
    this.ready = this.cloud();
  }

  /** the viewer's own private record, when the page runs as a published artifact */
  async cloud() {
    try {
      const C = typeof window !== 'undefined' && window.claude;
      if (!C || typeof C.use !== 'function') return;
      const [db, user] = await Promise.all([timeout(C.use('db'), 15000), timeout(C.use('user'), 15000)]);
      if (!db || !user) return;
      const id = await timeout(user.id(), 10000);
      if (!id) return;
      const doc = db.collection('data/users/' + id).doc('strain');
      const snap = await timeout(doc.get(), 10000);
      if (!snap) return; // no answer: keep what the browser has, and do not overwrite the record
      if (snap.exists && !(snap.metadata && snap.metadata.fromCache)) {
        const r = clean(snap.data());
        if (r.total >= this.d.total) { this.d = r; this.local(); }
      }
      this.doc = doc; this.where = 'account';
      if (!snap.exists || clean(snap.data()).total < this.d.total) this.save(); // the browser has the newer archive
      this.changed();
    } catch { /* no account record: the browser copy still works */ }
  }
  local() { try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch { /* ignore */ } }
  save() {
    this.local();
    if (!this.doc) return;
    const data = JSON.parse(JSON.stringify(this.d));
    this.chain = this.chain.then(() => this.doc.set(data)).catch(() => {}); // one write at a time
  }
  onChange(fn) { this.listeners.push(fn); }
  changed() { for (const f of this.listeners) try { f(); } catch { /* ignore */ } }

  lvl(id) { return this.d.perks[id] || 0; }
  perk(id) { return PERKS.find((p) => p.id === id); }
  nextCost(p) { const l = this.lvl(p.id); return l >= p.max ? 0 : p.cost[l]; }
  /** perks open up as the archive grows: total DNA ever earned */
  open(p) { return !p.need || this.d.total >= p.need; }
  canBuy(p) { const c = this.nextCost(p); return c > 0 && this.open(p) && this.d.dna >= c; }
  buy(id) {
    const p = this.perk(id);
    if (!p || !this.canBuy(p)) return false;
    this.d.dna -= this.nextCost(p); this.d.perks[id] = this.lvl(id) + 1;
    this.save(); this.changed();
    return true;
  }
  /** a run is over: bank its DNA */
  record(run) {
    const d = this.d;
    d.dna += run.dna; d.total += run.dna; d.n++;
    if (run.result === 'win') d.wins++;
    d.best = Math.max(d.best, run.country || 0);
    const { curve, reach, marks, ...row } = run, t = Date.now();
    if (reach > 0 && (!d.bestRun || reach > d.bestRun.reach)) d.bestRun = { reach, days: run.days, result: run.result, t, curve: thin(curve) };
    d.runs.unshift({ t, ...row, reach: reach || 0, curve: thin(curve, 48), marks: keepMarks(marks) });
    d.runs.length = Math.min(d.runs.length, 12);
    this.save(); this.changed();
  }
  /** start over: forget every perk (a fresh archive) */
  wipe() { this.d = blank(); this.save(); this.changed(); }
}
