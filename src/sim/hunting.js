import { GROUNDS } from '../world/outskirts.js';
import { rand } from '../util/rng.js';

const DAY = 480;
const HUMAN = 0, HIDE = 4, T_SALV = 6;

/**
 * Hunters. A group's hunter goes out alone, by day, to the woods and
 * pastures beyond the suburbs when the stores are not full: a deer in the
 * woods, or livestock left to wander the pastures. A bow makes no noise, so
 * on the way they put down the odd zombie without drawing the rest, and at
 * home they shoot from the windows before anyone has to reach for a gun.
 */
export class Hunting {
  constructor(game) { this.game = game; this.t = 0; }
  reset() { this.t = 0; this.edges = null; this.stats = { trips: 0, game: 0, arrows: 0, empty: 0 }; }

  update(dt) {
    const G = this.game, GR = G.groups;
    if (!GR || !G.survival || !G.survival.alert) return;
    if ((this.t -= dt) > 0) return;
    this.t = 5;
    if (GR.night()) return;
    const P = G.peds, soc = GR.soc, T = GR.time;
    for (const g of GR.list) {
      const h = soc.hunter(g);
      if (!h || !h.alive || g.raider) continue;
      const i = h.i, b = g.home, s = b.sv;
      if (P.zom[i] !== HUMAN || P.state[i] !== HIDE || P.task[i] !== 0 || P.home[i] !== b.id) continue;
      if (T - (g.huntT || -1e9) < DAY * 0.3) continue;
      const n = Math.max(1, GR.size(g));
      if (s.food / n > 6 && rand() > 0.15) continue; // the stores are full: they go now and then anyway
      if (!soc.free(g, 1, 25)) continue;
      // the nearest woods or pasture that is clear of the dead
      if (!this.edges) this.prep();
      let best = null, bd = 560;
      for (const q of this.edges) {
        const d = Math.hypot(q.x - s.door.x, q.z - s.door.z);
        if (d < bd && !P.zombieNear(q.x, q.z, 40)) { bd = d; best = q; }
      }
      if (!best) continue;
      const x = best.x + (rand() - 0.5) * 4, z = best.z + (rand() - 0.5) * 4;
      if (!P.sendOne(i, b, T_SALV, { kind: 'hunt', hunt: true, g, p: h, ground: best.kind, x, z, work: 30 + rand() * 40 })) continue;
      g.huntT = T; this.stats.trips++;
    }
  }

  /** where each wood or pasture can be reached: off the nearest path, a little way in (people keep to the paths until the last stretch) */
  prep() {
    const P = this.game.peds;
    this.edges = [];
    for (const q of GROUNDS) {
      let nb = null, nd = 140;
      for (const n of P.nodes) { const d = Math.hypot(n.x - q.x, n.z - q.z); if (d < nd) { nd = d; nb = n; } }
      if (!nb) continue;
      const k = Math.min(18, nd) / (nd || 1);
      const x = nb.x + (q.x - nb.x) * k, z = nb.z + (q.z - nb.z) * k;
      if (P.walkable(x, z)) this.edges.push({ x, z, kind: q.kind });
    }
  }

  /** out stalking (groups.salvaging): an arrow for any of the dead that come too close, no noise */
  stalking(i, t, dt) {
    const P = this.game.peds;
    if (rand() > dt * 0.4) return;
    const z = P.nearestZombie(P.x[i], P.z[i], 22);
    if (z < 0) return;
    if (rand() < 0.45 + t.p.lvl * 0.45) { if (!P.hit(z)) return; this.stats.arrows++; this.game.stats.arrows = (this.game.stats.arrows || 0) + 1; }
  }

  /** back from the hunt (groups.salvaged): something to carry home, or nothing */
  bagged(i, t) {
    const G = this.game, P = G.peds, GR = G.groups, p = t.p, g = t.g;
    const winter = G.climate.season === 3;
    const chance = (0.4 + p.lvl * 0.45) * (winter ? 0.7 : 1) * (t.ground === 'pasture' ? 1.15 : 1);
    if (rand() > chance) { this.stats.empty++; if (g.soc) GR.soc.ev(g, `${p.name} came back from the hunt empty-handed`); return; }
    const big = t.ground === 'pasture' && rand() < 0.5;
    const what = big ? pickOne(['a stray cow', 'a sheep', 'a runaway pig']) : pickOne(['a deer', 'a roe deer', 'two hares', 'a wild boar', 'some pheasants']);
    const meat = (big ? 7 : what.startsWith('two') || what.startsWith('some') ? 2 : 4) * (0.8 + p.lvl * 0.6);
    P.carryF[i] += meat;
    p.lvl = Math.min(1, p.lvl + 0.01);
    this.stats.game++;
    G.stats.hunted = (G.stats.hunted || 0) + 1;
    if (g.soc) GR.soc.ev(g, `${p.name} brought back ${what}`);
    if (rand() < 0.35) GR.say(g, 'hunt', `${p.name} of the ${g.name} group came back from the ${t.ground === 'pasture' ? 'pastures' : 'woods'} with ${what}`, false, 'ok');
  }
}

function pickOne(a) { return a[(rand() * a.length) | 0]; }
