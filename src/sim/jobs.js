import * as THREE from 'three';

/**
 * Sandbox jobs: set demolition tasks with a target, a limited set of tools and
 * a limited number of shots, scored with one to three stars. Every job starts
 * on a freshly rebuilt city at midday in clear weather; the targets are picked
 * from whatever city the sandbox is in.
 *
 * Two kinds of job:
 *  - target jobs: bring something down (check() says when); the second star is
 *    for staying within par, the third for the job's own extra (stars()).
 *  - tally jobs: one tool, used once or a few times; whatever score() reaches in
 *    the window after the first shot counts against three tiers.
 */

const STORE = 'crumbleton.jobs.v1';
const cen = (b) => [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
const gap = (a, b) => Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x, a.min.z - b.max.z, b.min.z - a.max.z);
const lost = (b) => b.total - b.intact;
const money = (v) => '$' + (v >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : Math.round(v / 1e6) + 'M');

/** buildings of the town itself (not the farms and villages out in the country), nearest the middle first */
function town(G) {
  return G.buildings.list.filter((b) => !b.collapsed && b.total > 0 && Math.hypot(...cen(b)) < 420)
    .sort((a, b) => Math.hypot(...cen(a)) - Math.hypot(...cen(b)));
}
const group = (G, test) => G.structs.groups.find((g) => test(g.name));

export const JOBS = [
  {
    id: 'clean', name: 'Clean start', tools: ['charge'], shots: 10, par: 5,
    pick(G) { const b = town(G).filter((b) => b.ny >= 4 && b.ny <= 7).slice(0, 30).sort((a, b) => a.nx * a.nz - b.nx * b.nz)[0]; return b && { b }; },
    brief: (c) => `Bring down <b>${c.b.name}</b> (${c.b.ny} floors) with demolition charges.`,
    goals: ['Bring it down', 'Use 5 charges or fewer', 'Damage the neighbours by fewer than 10 pieces'],
    check: (G, c) => ({ done: c.b.collapsed }),
    stars: (G, c, J) => [J.used <= 5, J.coll < 10],
    status: (G, c, J) => `${Math.round((1 - c.b.intact / c.b.total) * 100)}% of the building down`,
  },
  {
    id: 'power', name: 'Power station', tools: ['charge'], shots: 10, par: 5,
    pick(G) {
      const ch = G.structs.groups.find((g) => /chimney/.test(g.name)), towers = G.structs.groups.filter((g) => /cooling tower/.test(g.name));
      return ch && towers.length ? { gs: [ch, ...towers], at: [ch.cx, ch.cz] } : null;
    },
    brief: (c) => `Bring down the power station: the <b>chimney</b> and ${c.gs.length === 2 ? 'the <b>cooling tower</b>' : `all ${c.gs.length - 1} <b>cooling towers</b>`}. A tower's shell gives way where a wide breach is blown into its foot.`,
    goals: ['Everything down', 'Use 5 charges or fewer', 'All down within 15 s of the first charge'],
    check: (G, c) => ({ done: c.gs.every((g) => g.down) }),
    stars: (G, c, J) => [J.used <= 5, J.doneAt <= 15],
    status: (G, c) => `${c.gs.filter((g) => g.down).length} of ${c.gs.length} down`,
  },
  {
    id: 'tight', name: 'Tight fit', tools: ['charge'], shots: 12, par: 6,
    pick(G) {
      const L = town(G);
      for (const b of L) {
        if (b.ny < 4 || b.ny > 8) continue;
        const n = L.find((o) => o !== b && o.ny >= 3 && gap(b, o) > 0.5 && gap(b, o) < 7);
        if (n) return { b, n };
      }
      return null;
    },
    brief: (c) => `Bring down <b>${c.b.name}</b>, but <b>${c.n.name}</b> next door must stay standing: it may lose no more than a few pieces.`,
    goals: ['Bring it down, the neighbour standing', 'Use 6 charges or fewer', 'The neighbour loses 2 pieces or fewer'],
    check: (G, c, J) => (J.prot > Math.max(6, c.n.total * 0.12) ? { fail: `${c.n.name} was hit too hard` } : { done: c.b.collapsed }),
    stars: (G, c, J) => [J.used <= 6, J.prot <= 2],
    status: (G, c, J) => `${Math.round((1 - c.b.intact / c.b.total) * 100)}% down · neighbour lost ${J.prot} piece${J.prot === 1 ? '' : 's'}`,
  },
  {
    id: 'bridge', name: 'Cut the road', tools: ['missile'], shots: 6, par: 3,
    pick(G) {
      const B = G.structs.bridges || []; if (!B.length) return null;
      // a bridge and its twin: the nearest other one
      const a = B[0]; let b = null; for (const o of B) if (o !== a && (!b || Math.hypot(o.cx - a.cx, o.cz - a.cz) < Math.hypot(b.cx - a.cx, b.cz - a.cz))) b = o;
      const gs = b && Math.hypot(b.cx - a.cx, b.cz - a.cz) < 400 ? [a, b] : [a];
      return { gs, at: [gs.reduce((s, g) => s + g.cx, 0) / gs.length, gs.reduce((s, g) => s + g.cz, 0) / gs.length] };
    },
    brief: (c) => c.gs.length > 1 ? `Cut the road: drop a span of <b>both</b> bridges, the ${c.gs[0].name} and the ${c.gs[1].name}, with missile strikes.` : `Drop a span of the <b>${c.gs[0].name}</b> with missile strikes.`,
    goals: ['Every bridge cut', 'Use 3 missiles or fewer', 'One missile per bridge'],
    check: (G, c) => ({ done: c.gs.every((g) => g.spans.some((s) => s.down)) }),
    stars: (G, c, J) => [J.used <= 3, J.used <= c.gs.length],
    status: (G, c) => `${c.gs.filter((g) => g.spans.some((s) => s.down)).length} of ${c.gs.length} cut`,
  },
  {
    id: 'tower', name: 'Skyscraper', tools: ['charge', 'missile'], shots: 14, par: 7,
    pick(G) { const L = town(G); let best = null; for (const b of L) if (!best || b.ny > best.ny) best = b; return best && best.ny >= 8 && { b: best }; },
    brief: (c) => `Bring down <b>${c.b.name}</b>, the tallest tower in town at ${c.b.ny} floors. Charges and missiles allowed.`,
    goals: ['Bring the tower down', 'Use 7 shots or fewer', 'Damage the neighbours by fewer than 30 pieces'],
    check: (G, c) => ({ done: c.b.collapsed }),
    stars: (G, c, J) => [J.used <= 7, J.coll < 30],
    status: (G, c) => `${Math.round((1 - c.b.intact / c.b.total) * 100)}% of the tower down`,
  },
  {
    id: 'firestorm', name: 'Firestorm', tools: ['fire'], shots: 3, window: 60, tiers: [8, 16, 24],
    pick(G) { const b = town(G)[0]; return b && { at: cen(b) }; },
    brief: () => 'Three fires, one minute: set as many <b>buildings</b> alight as you can. Fire jumps across narrow gaps.',
    goals: ['8 buildings set alight', '16 buildings', '24 buildings'],
    score(G, c, J) { const s = J.lit || (J.lit = new Set()); for (const p of G.fire.pieces) if (p.b) s.add(p.b); return s.size; },
    status: (G, c, J) => `${J.score} building${J.score === 1 ? '' : 's'} caught fire · ${new Set(G.fire.pieces.map((p) => p.b)).size} burning now`,
  },
  {
    id: 'rush', name: 'Rush hour', tools: ['charge'], shots: 6, window: 60, tiers: [6, 12, 20],
    pick(G) { return { at: [0, 0] }; },
    brief: () => 'Six charges and one minute from the first bang: <b>wreck</b> as many vehicles as you can. Queues at the lights are the place.',
    goals: ['6 vehicles wrecked', '12 vehicles', '20 vehicles'],
    score: (G, c, J) => G.stats.cars - J.base.cars,
    status: (G, c, J) => `${J.score} wrecked`,
  },
  {
    id: 'quake', name: 'Aftershock', tools: ['quake'], shots: 1, window: 22, tiers: [10e6, 22e6, 35e6],
    pick(G) { const b = town(G)[0]; return b && { at: cen(b) }; },
    brief: () => 'One earthquake. Tall buildings suffer most: where does it do the most <b>damage</b>?',
    goals: ['$10M of damage', '$22M', '$35M'],
    score: (G, c, J) => G.stats.damage - J.base.damage,
    status: (G, c, J) => `${money(J.score)} of damage`,
  },
  {
    id: 'meteor', name: 'Extinction event', tools: ['meteor'], shots: 1, window: 15, tiers: [40e6, 100e6, 160e6],
    pick(G) { const b = town(G)[0]; return b && { at: cen(b) }; },
    brief: () => 'One meteor. Where does it do the most <b>damage</b>? Big, tall buildings are worth the most.',
    goals: ['$40M of damage', '$100M', '$160M'],
    score: (G, c, J) => G.stats.damage - J.base.damage,
    status: (G, c, J) => `${money(J.score)} of damage`,
  },
  {
    id: 'zero', name: 'Outbreak', tools: ['zombie'], shots: 3, window: 180, tiers: [6, 14, 28],
    pick(G) { const b = town(G)[0]; return b && { at: cen(b) }; },
    brief: () => 'Three zombies, three minutes from the first: how many citizens can they <b>infect</b>? Crowds help; armed citizens and police do not.',
    goals: ['6 infected', '14 infected', '28 infected'],
    score: (G, c, J) => G.stats.infected - J.base.infected,
    status: (G, c, J) => `${J.score} infected`,
  },
];

export class Jobs {
  constructor(game) {
    this.game = game;
    this.J = null;
    try { this.best = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { this.best = {}; }
    this.marks = new THREE.Group(); this.marks.renderOrder = 10;
    game.scene.add(this.marks);
  }
  get active() { return !!this.J && this.J.phase !== 'over'; }
  get total() { return Object.values(this.best).reduce((a, b) => a + b, 0); }
  available(G = this.game) { return JOBS.map((j) => ({ j, ok: !!j.pick(G) })); }

  start(id) {
    const G = this.game, job = JOBS.find((j) => j.id === id);
    this.clear();
    G.rebuild(true);
    const c = job.pick(G);
    if (!c) { G.ui.toast('This city has nothing for that job', 'warn'); return false; }
    // every job on the same footing: a clear midday
    G.env.hour = 12.5;
    const cl = G.climate; if (cl) { this.forceWas = cl.force; cl.force = 'clear'; cl.rain = 0; cl.wet = 0; cl.overcast = 0.05; }
    this.J = { job, c, used: 0, t: 0, since: -1, idle: 0, coll: 0, prot: 0, score: 0, phase: 'run', settle: 0,
      base: { cars: G.stats.cars, crashes: G.stats.crashes, down: G.stats.down, damage: G.stats.damage, infected: G.stats.infected } };
    // targets marked with a frame: orange to bring down, green to protect
    if (c.b) this.frame(c.b.min, c.b.max, 0xff7a3d);
    if (c.n) this.frame(c.n.min, c.n.max, 0x5fbf5a);
    if (c.gs) for (const g of c.gs) this.frameGroup(g, 0xff7a3d);
    if (c.towers) for (const t of c.towers) this.frameGroup(t, 0x5fbf5a);
    // the camera on the scene of the job
    const at = c.b ? cen(c.b) : c.at;
    const r = G.rig; r.goal.x = at[0]; r.goal.z = at[1]; r.goal.dist = c.gs ? (c.gs[0].spans ? 420 : 360) : c.b && c.b.ny > 9 ? 260 : 220;
    G.ui.setSpeed(1);
    G.ui.selectTool(job.tools[0]);
    return true;
  }
  frame(min, max, color) {
    const s = new THREE.Vector3().subVectors(max, min).addScalar(1.2), m = new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5);
    const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(s.x, s.y, s.z));
    const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: false }));
    l.position.copy(m); l.renderOrder = 10; l.userData.base = 0.9;
    this.marks.add(l);
    return l;
  }
  frameGroup(g, color) {
    const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = min.clone().negate();
    for (const p of g.pieces) { const h = p.size.length() * 0.5; min.min(p.pos.clone().subScalar(h)); max.max(p.pos.clone().addScalar(h)); }
    if (isFinite(min.x)) this.frame(min, max, color);
  }
  clear() {
    for (const m of [...this.marks.children]) { m.geometry.dispose(); m.material.dispose(); this.marks.remove(m); }
    if (this.J && this.game.climate) this.game.climate.force = this.forceWas || null;
    this.J = null;
  }
  quit() { this.clear(); }

  /** may this tool be used now? counts the shot if so */
  use(tool) {
    const J = this.J; if (!J || J.phase === 'over') return true;
    if (tool === 'inspect') return true;
    if (!J.job.tools.includes(tool)) { this.game.ui.toast('That tool is not part of this job', 'warn'); return false; }
    if (J.used >= J.job.shots) { this.game.ui.toast('No shots left: wait for the dust to settle, or restart', 'warn'); return false; }
    if (J.phase === 'settle' && !J.job.tiers) return false;
    J.used++; J.idle = 0;
    if (J.since < 0) J.since = 0;
    return true;
  }
  allows(tool) { return !this.J || tool === 'inspect' || this.J.job.tools.includes(tool); }
  left() { return this.J ? this.J.job.shots - this.J.used : 0; }

  onPiece(p) {
    const J = this.J; if (!J || J.phase === 'over' || !p.b) return;
    if (p.b === J.c.b) return;
    if (p.b === J.c.n) J.prot++; else J.coll++;
  }

  update(dt) {
    const J = this.J; if (!J || J.phase === 'over') return;
    const G = this.game, job = J.job;
    J.t += dt; if (J.since >= 0) J.since += dt;
    // the frames breathe, and go once their building is down
    const pulse = 0.65 + 0.3 * Math.sin(performance.now() * 0.005);
    for (const m of this.marks.children) m.material.opacity = pulse;
    if (job.tiers) {
      J.score = job.score(G, J.c, J);
      if (J.phase === 'run' && J.since >= 0 && (J.since >= job.window || J.score >= job.tiers[2])) { J.phase = 'settle'; J.settle = J.score >= job.tiers[2] ? 2 : 0.01; }
    } else {
      const st = job.check(G, J.c, J);
      if (st.fail) return this.end(false, st.fail);
      if (J.phase === 'run' && st.done) {
        J.phase = 'settle'; J.settle = 4; J.doneAt = J.since;
        if (this.marks.children[0]) this.marks.children[0].visible = false;
      }
      // out of shots and nothing more happening: the job is lost
      if (J.phase === 'run' && J.used >= job.shots && G.projectiles.length === 0 && (J.idle += dt) > 12) return this.end(false, 'Out of shots, and it is still standing');
    }
    if (J.phase === 'settle' && (J.settle -= dt) <= 0) {
      if (job.tiers) {
        const n = job.tiers.filter((t) => J.score >= t).length;
        if (n === 0) return this.end(false, `${job.goals[0]} was the target`);
        return this.end(true, null, n);
      }
      const st = job.check(G, J.c, J);
      if (st.fail) return this.end(false, st.fail);
      return this.end(true, null, 1 + job.stars(G, J.c, J).filter(Boolean).length);
    }
  }

  /** the star lines of a finished job, as [label, reached] */
  lines() {
    const J = this.J, job = J.job;
    if (job.tiers) return job.goals.map((g, i) => [g, J.won && J.score >= job.tiers[i]]);
    const s = J.won ? job.stars(this.game, J.c, J) : [false, false];
    return job.goals.map((g, i) => [g, J.won && (i === 0 || s[i - 1])]);
  }

  end(won, reason, stars = 0) {
    const J = this.J; J.phase = 'over'; J.won = won; J.reason = reason; J.stars = stars;
    const prev = this.best[J.job.id] || 0;
    J.record = won && stars > prev;
    if (J.record) { this.best[J.job.id] = stars; try { localStorage.setItem(STORE, JSON.stringify(this.best)); } catch { /* private mode */ } }
    const G = this.game;
    if (won) { G.audio.tone(660, 0.15, 'triangle', 0.1, 1.5); setTimeout(() => G.audio.tone(990, 0.3, 'triangle', 0.1, 1.2), 140); }
    else G.audio.tone(180, 0.4, 'sawtooth', 0.05, 1.2);
    G.ui.jobOver(J);
  }
}
