/**
 * Which city the world is built as. Every city has the same bones (the grid,
 * the river and lake, the roads out, the villages and farms around it), but
 * the seed and the kind decide what stands in each block: a market town of
 * terraces and gardens, a county city, a tower city, a mill town of
 * warehouses and works.
 *
 * The world is built once when the page loads. Another city needs a fresh
 * page: the choice is kept in session storage, the page reloads and picks it
 * up, and whatever was asked for next (a new run, a saved run) goes on there.
 */
import { mulberry32 } from '../util/rng.js';

export const HOME = 11; // the city the game has always had: Crumbleton

export const KINDS = {
  city: { name: 'County city', blurb: 'A tower or two downtown, flats and terraces around them, houses at the edge.',
    mod: {}, traits: [] },
  town: { name: 'Market town', blurb: 'Low and close: terraces, shops and gardens. Few places high enough to hold out in.',
    mod: { notice: 1.6, research: 0.8, rR: 0.85 },
    traits: [['-', 'Bites noticed sooner', 'Everyone knows everyone: a hidden bite is noticed and dealt with sooner'], ['+', 'Vaccine slower', 'Only a cottage hospital: the vaccine takes longer'], ['-', 'County slower', 'Few commuters: the county outside catches it slower']] },
  metro: { name: 'Tower city', blurb: 'Tall blocks far out from the centre. Many floors to clear, many doors to hold.',
    mod: { notice: 0.75, research: 1.25, rR: 1.2 },
    traits: [['+', 'Bites unnoticed longer', 'Nobody knows their neighbours: a hidden bite goes unnoticed longer'], ['-', 'Vaccine faster', 'A university clinic: the vaccine comes sooner'], ['+', 'County faster', 'A commuter belt: the county outside catches it faster']] },
  mill: { name: 'Mill town', blurb: 'Works, depots and warehouses among the terraces: big floors, few walls.',
    mod: { escape: 1.5, research: 0.85, notice: 1.2 },
    traits: [['+', 'More carriers get out', 'Lorries and vans leave day and night: more of the infected get out of the region'], ['+', 'Vaccine slower', 'No lab nearer than the county town: the vaccine takes longer'], ['-', 'Bites noticed sooner', 'Shift crews look out for each other: a hidden bite is noticed sooner']] },
};
/** what the kind means for the virus, in a few words: '' when nothing */
export function kindLine(kind) {
  const k = KINDS[kind]; if (!k || !k.traits.length) return '';
  const say = (c) => k.traits.filter((t) => t[0] === c).map((t) => t[1].toLowerCase()).join(', ');
  return [say('+') && 'in your favour: ' + say('+'), say('-') && 'against you: ' + say('-')].filter(Boolean).join(' · ');
}
/** how the kind of city tilts one of the virus's odds (1: not at all) */
export function kindMod(kind, k) { const m = KINDS[kind] && KINDS[kind].mod[k]; return m || 1; }

const A = ['Ash', 'Brack', 'Cold', 'Elm', 'Fen', 'Gall', 'Hart', 'Ivers', 'Kel', 'Lang', 'Mar', 'Nor', 'Oak', 'Pen', 'Rad', 'Shaw', 'Thorn', 'Wal', 'Whit', 'Wyck', 'Brom', 'Dun', 'Har', 'Stan'];
const B = ['ford', 'ley', 'bury', 'ton', 'wick', 'field', 'minster', 'stead', 'bridge', 'combe', 'ham', 'well', 'by', 'mouth', 'worth', 'gate'];

/** what the seed stands for: a name and a kind */
export function cityOf(seed) {
  seed = Math.max(1, Math.floor(+seed) || HOME);
  if (seed === HOME) return { seed, kind: 'city', name: 'Crumbleton' };
  const R = mulberry32(seed * 104729 + 7);
  const kinds = ['city', 'town', 'metro', 'mill'];
  const kind = kinds[Math.floor(R() * kinds.length)];
  const name = A[Math.floor(R() * A.length)] + B[Math.floor(R() * B.length)];
  return { seed, kind, name };
}
/** a seed for a city not seen lately */
export function newCitySeed(not = []) {
  for (let k = 0; k < 20; k++) { const s = 100 + Math.floor(Math.random() * 99000); if (!not.includes(s)) return s; }
  return 100 + Math.floor(Math.random() * 99000);
}

const KEY = 'crumbleton-city';
/** the city this page builds, and what to do once it stands (from a reload) */
export function pendingCity() {
  let seed = HOME, then = null;
  try {
    const q = new URLSearchParams(location.search).get('city'); if (q) seed = +q;
    const s = sessionStorage.getItem(KEY);
    if (s) { const o = JSON.parse(s); if (o && o.seed) { seed = o.seed; then = o.then || null; } sessionStorage.setItem(KEY, JSON.stringify({ seed })); }
  } catch { /* no storage: the home city */ }
  return { ...cityOf(seed), then };
}
/** build another city: false when the page cannot hand the choice over to its reload */
export function goToCity(seed, then) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ seed, then }));
    if (JSON.parse(sessionStorage.getItem(KEY)).seed !== seed) return false;
  } catch { return false; }
  location.reload();
  return true;
}

/** the block a seed's dice roll gives, by kind (every kind takes the same number of rolls) */
export function blockType(kind, d, r, n) {
  if (kind === 'town') {
    if (d < 1) return r < 0.5 ? 'mixed' : 'midrise';
    if (d < 2) { if (n.civics < 1 && r < 0.12) { n.civics++; return 'civic'; } if (n.parks < 1 && r < 0.22) { n.parks++; return 'park'; } return r < 0.75 ? 'mixed' : 'residential'; }
    if (d < 3) { if (n.parks < 3 && r < 0.12) { n.parks++; return 'park'; } if (n.commercials < 1 && r < 0.18) { n.commercials++; return 'commercial'; } return r < 0.35 ? 'mixed' : 'residential'; }
    if (n.parks < 5 && r < 0.12) { n.parks++; return 'park'; }
    return 'residential';
  }
  if (kind === 'metro') {
    if (d < 1) return r < 0.8 ? 'downtown' : 'midrise';
    if (d < 2) { if (n.civics < 1 && r < 0.1) { n.civics++; return 'civic'; } if (n.parks < 1 && r < 0.16) { n.parks++; return 'park'; } return r < 0.6 ? 'downtown' : 'midrise'; }
    if (d < 3) { if (n.parks < 2 && r < 0.1) { n.parks++; return 'park'; } if (n.commercials < 2 && r < 0.18) { n.commercials++; return 'commercial'; } return r < 0.65 ? 'midrise' : 'mixed'; }
    if (n.parks < 3 && r < 0.06) { n.parks++; return 'park'; }
    return r < 0.4 ? 'midrise' : r < 0.75 ? 'mixed' : 'residential';
  }
  if (kind === 'mill') {
    if (d < 1) return r < 0.4 ? 'downtown' : 'midrise';
    if (d < 2) { if (n.civics < 1 && r < 0.12) { n.civics++; return 'civic'; } if (n.commercials < 1 && r < 0.2) { n.commercials++; return 'commercial'; } return r < 0.45 ? 'works' : r < 0.75 ? 'mixed' : 'midrise'; }
    if (d < 3) { if (n.parks < 2 && r < 0.08) { n.parks++; return 'park'; } if (n.commercials < 2 && r < 0.16) { n.commercials++; return 'commercial'; } return r < 0.55 ? 'works' : r < 0.85 ? 'mixed' : 'residential'; }
    if (n.parks < 3 && r < 0.06) { n.parks++; return 'park'; }
    return r < 0.3 ? 'works' : r < 0.8 ? 'residential' : 'mixed';
  }
  // the county city: the original mix
  if (d < 1) return r < 0.6 ? 'downtown' : 'midrise';
  if (d < 2) { if (n.civics < 1 && r < 0.12) { n.civics++; return 'civic'; } if (n.parks < 1 && r < 0.22) { n.parks++; return 'park'; } return r < 0.5 ? 'midrise' : r < 0.8 ? 'mixed' : 'downtown'; }
  if (d < 3) { if (n.parks < 3 && r < 0.12) { n.parks++; return 'park'; } if (n.commercials < 2 && r < 0.22) { n.commercials++; return 'commercial'; } return r < 0.6 ? 'mixed' : r < 0.8 ? 'midrise' : 'residential'; }
  if (n.parks < 4 && r < 0.08) { n.parks++; return 'park'; }
  return r < 0.72 ? 'residential' : 'mixed';
}
