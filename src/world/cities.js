/**
 * Which city the world is built as. Every city has the same bones (the grid,
 * the roads out, the villages and farms around it), but the seed lays it out
 * its own way: where the old centre with its towers stands, whether a canal
 * cuts across the town, whether a quarter of works and warehouses fills one
 * side, how the river winds past and the shape of the lake. What stands in
 * each block follows from that.
 *
 * The world is built once when the page loads. Another city needs a fresh
 * page: the choice is kept in session storage, the page reloads and picks it
 * up, and whatever was asked for next (a new run, a saved run) goes on there.
 */
import { mulberry32 } from '../util/rng.js';

export const HOME = 11; // the city the game has always had: Crumbleton

const A = ['Ash', 'Brack', 'Cold', 'Elm', 'Fen', 'Gall', 'Hart', 'Ivers', 'Kel', 'Lang', 'Mar', 'Nor', 'Oak', 'Pen', 'Rad', 'Shaw', 'Thorn', 'Wal', 'Whit', 'Wyck', 'Brom', 'Dun', 'Har', 'Stan'];
const B = ['ford', 'ley', 'bury', 'ton', 'wick', 'field', 'minster', 'stead', 'bridge', 'combe', 'ham', 'well', 'by', 'mouth', 'worth', 'gate'];

/** Crumbleton as it always was: the centre in the middle, no canal, no works quarter, the river and lake as drawn */
const HOME_PLAN = { cx: 0.5, cz: 0.5, canal: null, works: -1, wob: 0 };
const SIDES = ['north', 'east', 'south', 'west'];
/** what the seed stands for: a name and a layout */
export function cityOf(seed) {
  seed = Math.max(1, Math.floor(+seed) || HOME);
  if (seed === HOME) return { seed, name: 'Crumbleton', plan: HOME_PLAN };
  const R = mulberry32(seed * 104729 + 7);
  R(); // (once the kind of city: the names stay as they were)
  const name = A[Math.floor(R() * A.length)] + B[Math.floor(R() * B.length)];
  const P = mulberry32(seed * 7243 + 3);
  const off = () => Math.round((P() - 0.5) * 6) / 15; // the old centre: up to two blocks off the middle
  const plan = { cx: 0.5 + off(), cz: 0.5 + off(), canal: null, works: -1, wob: 1 + seed % 997 };
  if (P() < 0.45) plan.canal = { ax: P() < 0.5 ? 'x' : 'z', at: 0.2 + P() * 0.6 };
  if (P() < 0.5) plan.works = Math.floor(P() * 4);
  return { seed, name, plan };
}
/** the layout in a few words, for the lab's city card */
export function planLine(plan) {
  const out = [];
  const ns = plan.cz < 0.45 ? 'north' : plan.cz > 0.55 ? 'south' : '', ew = plan.cx < 0.45 ? 'west' : plan.cx > 0.55 ? 'east' : '';
  out.push(ns || ew ? `Old town in the ${ns}${ns && ew ? '-' : ''}${ew}` : 'Old town in the middle');
  if (plan.canal) out.push(`a canal runs ${plan.canal.ax === 'x' ? 'east to west' : 'north to south'}`);
  if (plan.works >= 0) out.push(`works in the ${SIDES[plan.works]}`);
  return out.join(' · ');
}
/** a seed for a city not seen lately */
export function newCitySeed(not = []) {
  for (let k = 0; k < 20; k++) { const s = 100 + Math.floor(Math.random() * 99000); if (!not.includes(s)) return s; }
  return 100 + Math.floor(Math.random() * 99000);
}

const KEY = 'crumbleton-city';
/** how big a city can be: blocks each way, and what the lab calls it */
export const SIZES = { 8: { name: 'Town', blocks: '8 × 8 blocks' }, 10: { name: 'City', blocks: '10 × 10 blocks' }, 12: { name: 'Big city', blocks: '12 × 12 blocks' } };
/** the city this page builds, and what to do once it stands (from a reload) */
export function pendingCity() {
  let seed = HOME, then = null, nb = 8;
  try {
    const u = new URLSearchParams(location.search), q = u.get('city'); if (q) seed = +q;
    if (u.get('size')) nb = +u.get('size');
    const s = sessionStorage.getItem(KEY);
    if (s) { const o = JSON.parse(s); if (o && o.seed) { seed = o.seed; then = o.then || null; nb = o.nb || 8; } sessionStorage.setItem(KEY, JSON.stringify({ seed, nb })); }
  } catch { /* no storage: the home city */ }
  return { ...cityOf(seed), nb: SIZES[nb] ? nb : 8, then };
}
/** build another city: false when the page cannot hand the choice over to its reload */
export function goToCity(seed, then, nb = 8) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ seed, then, nb }));
    if (JSON.parse(sessionStorage.getItem(KEY)).seed !== seed) return false;
  } catch { return false; }
  location.reload();
  return true;
}

/**
 * The block at (i, j) of an nb x nb grid, from one roll of the dice. The
 * blocks around the plan's centre are the tall old town; the canal's row is
 * canal; the works quarter fills the outer third on its side.
 */
export function blockType(plan, nb, i, j, r, n) {
  const ci = plan.cx * nb - 0.5, cj = plan.cz * nb - 0.5;
  const d = Math.max(Math.abs(i - ci), Math.abs(j - cj));
  const C = plan.canal;
  if (C && (C.ax === 'x' ? j : i) === canalRow(plan, nb)) return 'canal';
  if (plan.works >= 0 && d >= 2) {
    const t = 0.34 * nb, side = [j < t, i >= nb - t, j >= nb - t, i < t][plan.works];
    if (side && r < 0.55) return 'works';
  }
  if (d < 1) return r < 0.6 ? 'downtown' : 'midrise';
  if (d < 2) { if (n.civics < 1 && r < 0.12) { n.civics++; return 'civic'; } if (n.parks < 1 && r < 0.22) { n.parks++; return 'park'; } return r < 0.5 ? 'midrise' : r < 0.8 ? 'mixed' : 'downtown'; }
  if (d < 3) { if (n.parks < 3 && r < 0.12) { n.parks++; return 'park'; } if (n.commercials < 2 && r < 0.22) { n.commercials++; return 'commercial'; } return r < 0.6 ? 'mixed' : r < 0.8 ? 'midrise' : 'residential'; }
  if (n.parks < 4 && r < 0.08) { n.parks++; return 'park'; }
  return r < 0.72 ? 'residential' : 'mixed';
}
/** the row (or column) of blocks the canal runs along */
export function canalRow(plan, nb) { return plan.canal ? Math.max(1, Math.min(nb - 2, Math.round(plan.canal.at * nb - 0.5))) : -1; }
