/**
 * How a group of survivors feels, and why.
 *
 * Three slow-moving states per group, each 0..1:
 *  - fear:    acute stress. Rises within seconds when the dead are at the
 *             wall or inside, a wall gives way or someone is bitten; ebbs
 *             over minutes once it is quiet again. Darkness and small
 *             numbers keep it up, a closed wall and guns bring it down.
 *  - content: day-to-day wellbeing. Food and clean water in hand, warmth,
 *             light, room to sleep, the sick getting medicine, nobody lost.
 *  - hope:    how they see the future. A wall that holds, their own well
 *             and gardens, a group that grows and gets things done keep
 *             it up; losses, hunger, illness, winter without firewood and
 *             the days going by with no rescue wear it down. It moves
 *             slowly, over hours of game time.
 *
 * Each group also has a temperament (grit): some shrug off what breaks others.
 * The states feed back: frightened people fight worse and waste rounds,
 * panicking ones scream (and the dead hear it), unhappy or hopeless ones
 * work slower, and a group that has given up starts to fall apart.
 */
const DAY = 480;
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (cur, tgt, dt, up, down) => cur + (tgt - cur) * Math.min(1, dt / (tgt > cur ? up : down));

export function initMood(g, rand) {
  g.grit = 0.8 + rand() * 0.4;            // temperament
  g.mood = { fear: 0.35, content: 0.45, hope: 0.5 };
  g.grief = 0; g.shock = 0; g.success = 0; // event memories, fading with time
  g.losses = 0; g.joined = 0; g.left = 0; g.kills = 0; g.saves = 0; g.hauls = 0;
  g.lossLog = []; g.lowT = 0; g.reasons = [];
}

/** event memories fade: grief over a couple of days, shock in about an hour, pride in half a day */
function fade(g, dt) {
  g.grief *= Math.exp(-dt / (DAY * 1.2));
  g.shock *= Math.exp(-dt / (DAY * 0.08));
  g.success *= Math.exp(-dt / (DAY * 0.5));
  while (g.lossLog.length && g.lossLog[0] < g.T - DAY) g.lossLog.shift();
}

/**
 * Re-assess group g. dt is the time since the last assessment (s).
 * GR is the Groups manager (for access to the game, people and compounds).
 */
export function assess(GR, g, dt) {
  const G = GR.game, P = GR.P, S = GR.S, b = g.home, s = b.sv, c = g.comp, C = G.climate;
  g.T = GR.time;
  fade(g, dt);
  const n = Math.max(1, GR.size(g)), res = Math.max(1, s.res);
  const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
  const night = GR.night(), dist = S.districts[s.district];
  const powered = S.powered(b);
  const reasons = [];
  const why = (txt, w) => reasons.push({ txt, w });

  // ---- supplies (a unit is one person-day)
  const foodD = s.food / n;
  const tap = s.well || dist.water;
  const waterD = tap ? 99 : (s.water + s.raw * 0.8) / n;
  const minD = Math.min(foodD, waterD);
  const sup = 1 - Math.exp(-minD / 2.5);
  if (foodD < 1) why(foodD < 0.3 ? 'Almost out of food' : 'Food for less than a day', -0.9);
  else if (foodD < 3) why(`Food for ${Math.floor(foodD)} day${foodD >= 2 ? 's' : ''}`, -0.35);
  else if (foodD > 8) why(`Food for ${foodD > 30 ? 'weeks' : Math.floor(foodD) + ' days'}`, 0.35);
  if (!tap) {
    if (waterD < 1) why(s.drinkRaw ? 'Drinking unboiled water' : 'Water running out', -0.8);
    else if (waterD < 3) why(`Water for ${Math.floor(waterD)} day${waterD >= 2 ? 's' : ''}`, -0.3);
  } else if (s.well && !dist.water) why('Their own well', 0.4);
  // ---- health
  const sickF = s.sick / res;
  if (s.sick > 0) why(s.meds >= 1 ? `${s.sick} sick, being treated` : `${s.sick} sick, no medicine`, s.meds >= 1 ? -0.15 : -0.6 - sickF);
  // ---- comfort
  if (s.epi) why(`An epidemic: ${s.sick} ill`, -0.5);
  if (s.filth > 0.6) why('Filth and stench everywhere', -0.35);
  else if (s.latrine && !tap) why('A latrine dug', 0.08);
  if (s.rats > 0.3) why('Rats in the stores', -0.25);
  if (s.rotting > 4) why(`${s.bodies} bodies rotting nearby`, -0.3);
  const filthK = (s.filth || 0) * 0.15 + (s.rats || 0) * 0.08 + Math.min(0.12, (s.rotting || 0) * 0.012);
  const cold = s.cold, crowd = (s.res + s.out) / Math.max(3, s.cap);
  if (cold) why('Freezing: no firewood', -0.6);
  else if (s.burning && C.temp < 10) why('A fire going', 0.15);
  if (!dist.on) {
    if (powered) why('Generator running', 0.3);
    else if (night) why('Dark: no power', -0.2);
  }
  if (crowd > 1.15) why(`Crowded (${n} in a place for ${s.cap})`, -0.4 * Math.min(1, crowd - 1));
  // ---- security
  const stage = c ? c.stage : 0;
  let sec = c ? [0.15, 0.42, 0.68, 0.88][stage] : 0.08;
  sec += (s.barricade / Math.max(0.1, s.maxBar)) * Math.min(0.2, s.maxBar * 0.15) + Math.min(0.12, (s.ammo / n) * 0.02) + Math.min(0.1, n / 40);
  if (s.camp) sec += 0.15;
  sec = clamp(sec);
  if (c && stage >= 1) why(`${['', 'Barricade', 'Palisade', 'Wall'][stage]} closed around them`, 0.2 + stage * 0.12);
  else if (c) why('Wall not closed yet', -0.15);
  else if (s.reinf) why('Boarded up', 0.12);
  if (s.ammo / n < 0.5) why('Hardly any ammunition', -0.2);
  const zNear = P.countZombies(cx, cz, 45);
  const inside = P.occZ[b.id] > 0;
  const atWall = c && GR.time - c.attT < 6;
  const breached = c && GR.time - c.breachT < 90;
  if (inside) why('The dead are inside', -1.5);
  else if (breached) why('The wall has been breached', -1);
  else if (atWall) why('The dead are at the wall', -0.6);
  else if (zNear >= 3) why(`${zNear} of the dead close by`, -0.15 - Math.min(0.5, zNear * 0.03));
  // ---- events
  const lostDay = g.lossLog.length;
  if (lostDay) why(`Lost ${lostDay} ${lostDay > 1 ? 'people' : 'person'} today`, -0.5 - lostDay * 0.15);
  else if (g.grief > 0.15) why('Mourning their dead', -0.3);
  if (g.success > 0.25) why('Things are getting done', 0.3);
  if (g.recentJoin && GR.time - g.recentJoin < DAY * 0.3) why('New people have joined', 0.2);
  // ---- the long run
  const days = S.outbreakT >= 0 ? (S.time - S.outbreakT) / DAY : 0;
  const M = G.military;
  const army = M && M.active && M.camp && M.camp.stage > 0 && M.alive > 0;
  let rescue = 0;
  if (army && days < 1.5) { rescue = 0.08; why('The army is here', 0.1); }
  else if (days > 1.5 && !(GR.game.outside && GR.game.outside.aid > 0.4)) { rescue = -Math.min(0.2, (days - 1.5) * 0.05); why(`No rescue after ${Math.floor(days)} days`, rescue * 1.5); }
  let sust = 0;
  if (s.well || s.collector) sust += 0.35;
  if (s.garden) { sust += 0.35; why('Gardens growing', 0.2); }
  if (s.gen && s.diesel > 1) sust += 0.1;
  if (b.type === 'Farmhouse' || b.type === 'Barn') sust += 0.2;
  sust = clamp(sust);
  const winter = C.temp < 5 && s.wood < n * 1.5 && !dist.on;
  if (winter && !cold) why('Winter is coming and firewood is short', -0.3);

  // ---- the people, and the neighbours
  const so = GR.soc ? GR.soc.moodFactors(g, why) : { fear: 0, content: 0, hope: 0 };
  if (GR.game.outside) { const o = GR.game.outside.moodFor(g, why); so.hope += o.hope; so.fear += o.fear; }
  if (G.peds.frozen) { so.fear -= 0.12; so.hope += 0.05; why('The dead outside are frozen stiff', 0.35); }
  else if (C.temp < 0 && G.peds.zombies > 0) { so.fear -= 0.04; why('The cold slows the dead', 0.1); }
  // ---- where they are heading
  const m = g.mood, grit = g.grit;
  const threat = inside ? 1 : clamp(zNear / (5 + sec * 25)) * (1 - sec * 0.4);
  // the background dread of a world ending: worst in the first hours, and the more of the dead there are
  const dread = Math.min(0.2, P.zombies / 400) + (days < 1.5 ? 0.18 * (1 - days / 1.5) : 0);
  const fearT = clamp((0.14 + dread + threat * 0.7 + (atWall ? 0.3 * (1 - sec) : 0) + (breached ? 0.4 : 0) + g.shock * 0.6
    + (night && !powered ? 0.08 : 0) + (n <= 3 ? 0.12 : 0) - sec * 0.12 + (0.5 - m.hope) * 0.15 + so.fear) / grit);
  const contentT = clamp(0.12 + 0.38 * sup + (powered ? 0.08 : 0) + (cold ? -0.25 : 0.06) + sec * 0.12
    - 0.3 * sickF - (s.sick && s.meds < 1 ? 0.08 : 0) - Math.max(0, crowd - 1.1) * 0.5 - g.grief * 0.4
    - m.fear * 0.2 + Math.min(0.15, g.success * 0.3) + (s.drinkRaw ? -0.1 : 0) - filthK + (grit - 1) * 0.2 + so.content);
  const hopeT = clamp(0.2 + 0.24 * sec + 0.16 * sust + 0.14 * sup + 0.08 * Math.min(1, n / 10) + Math.min(0.12, g.success * 0.3)
    + rescue - g.grief * 0.5 - sickF * 0.2 - (s.epi ? 0.1 : 0) - (minD < 1 ? 0.25 : 0) - (winter ? 0.12 : 0) + (m.content - 0.5) * 0.2 + (grit - 1) * 0.3 + so.hope);
  m.fear = clamp(ease(m.fear, fearT, dt, 5, DAY * 0.08));
  m.content = clamp(ease(m.content, contentT, dt, DAY * 0.15, DAY * 0.1));
  m.hope = clamp(ease(m.hope, hopeT, dt, DAY * 0.35, DAY * 0.25));
  // how well they work and fight
  g.eff = Math.max(0.4, Math.min(1.25, 0.55 + 0.35 * m.content + 0.35 * m.hope - Math.max(0, m.fear - 0.5) * 0.6));
  reasons.sort((a, b2) => Math.abs(b2.w) - Math.abs(a.w));
  g.reasons = reasons.slice(0, 6);
  g.threat = threat; g.sec = sec; g.foodD = foodD; g.waterD = waterD;
}

export function fearWord(f) { return f < 0.2 ? 'calm' : f < 0.4 ? 'wary' : f < 0.6 ? 'on edge' : f < 0.8 ? 'frightened' : 'panicking'; }
export function contentWord(c) { return c > 0.7 ? 'content' : c > 0.5 ? 'getting by' : c > 0.32 ? 'unhappy' : c > 0.16 ? 'miserable' : 'desperate'; }
export function hopeWord(h) { return h > 0.7 ? 'confident' : h > 0.52 ? 'hopeful' : h > 0.36 ? 'uncertain' : h > 0.2 ? 'losing hope' : 'despairing'; }

/** a short line: "Frightened, unhappy, losing hope" -> mention what stands out */
export function moodLine(m) {
  const parts = [];
  if (m.fear >= 0.6) parts.push(fearWord(m.fear));
  parts.push(contentWord(m.content));
  parts.push(hopeWord(m.hope));
  if (m.fear < 0.6 && m.fear >= 0.4) parts.push(fearWord(m.fear));
  const t = parts.join(', ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
