import { ICONS } from './icons.js';

/**
 * The spread map: the county and the country as two hex maps, filled in from the
 * outside world's numbers. The model behind it has no geography, only how many are
 * infected, dead and vaccinated in each area, so the map gives those numbers a place:
 * each hex has a fixed moment at which the wave reaches it (the distance from where it
 * came in, roughed up, with towns and cities as stepping stones), the earliest hexes
 * are the dead, the newest the infected, and the vaccinated fill in from the far side.
 */

const DAY = 480;
/** the map's own mark: a cluster of hexes, one of them burning */
export const MAP_GLYPH = `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"><path d="M14 8l7 4v8l-7 4-7-4v-8z"/><path d="M28 16l7 4v8l-7 4-7-4v-8z" fill="currentColor" fill-opacity=".85"/><path d="M14 24l7 4v8l-7 4-7-4v-8z"/><path d="M35 4l7 4v8" opacity=".5"/><path d="M35 32v8l-7 4" opacity=".5"/><circle cx="28" cy="24" r="2.5" fill="#000" stroke="none"/></svg>`;
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
// smooth value noise on a coarse lattice, so the front is ragged but not speckled
function noise(x, y) {
  const h = (i, j) => { let n = (i * 374761393 + j * 668265263) | 0; n = (n ^ (n >>> 13)) * 1274126177; return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, s = (t) => t * t * (3 - 2 * t);
  const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
  return a + (b - a) * s(fx) + (c - a) * s(fy) + (a - b - c + d) * s(fx) * s(fy);
}
const hexPts = (x, y, r) => Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 3 * k + Math.PI / 6; return `${(x + r * Math.cos(a)).toFixed(1)},${(y + r * Math.sin(a)).toFixed(1)}`; }).join(' ');

/** a map: hexes inside a shape, each with the moment the wave reaches it */
function build(W, H, cell, inside, seeds, rough) {
  const cells = [], dx = cell * Math.sqrt(3), dy = cell * 1.5;
  for (let j = 0, y = cell; y < H - cell * 0.5; j++, y += dy) {
    for (let x = cell + (j % 2 ? dx / 2 : 0); x < W - cell * 0.5; x += dx) {
      if (!inside(x, y)) continue;
      let o = Infinity;
      for (const s of seeds) o = Math.min(o, s.start + Math.hypot(x - s.x, y - s.y) * s.slow);
      o += (noise(x / 46, y / 46) - 0.5) * rough + (noise(x / 13 + 9, y / 13) - 0.5) * rough * 0.35;
      cells.push({ x, y, o });
    }
  }
  const sorted = cells.slice().sort((a, b) => a.o - b.o);
  sorted.forEach((c, k) => { c.rank = k; });
  return cells;
}

export class SpreadMap {
  constructor(ui) {
    this.ui = ui; this.g = ui.g;
    this.el = ui.el(`<div class="smap bio hidden"><div class="smap-card bio-frame"></div></div>`);
    document.body.appendChild(this.el);
    this.card = this.el.firstElementChild;
    this.el.addEventListener('click', (e) => { if (e.target === this.el || e.target.closest('[data-x]')) this.close(); });
    addEventListener('keydown', (e) => { if (this.isOpen && e.code === 'Escape') { this.close(); e.stopPropagation(); } }, true);
    this.maps = this.make();
  }
  get isOpen() { return !this.el.classList.contains('hidden'); }
  open() { this.el.classList.remove('hidden'); this.g.audio.ui(); this.build(); this.render(); }
  close() { if (!this.isOpen) return; this.el.classList.add('hidden'); }
  toggle() { if (this.isOpen) this.close(); else this.open(); }

  /** the two maps, laid out once */
  make() {
    seed = 11;
    // the county: a ragged disc 60 km across with the city in the middle and its towns around it
    const W = 420, H = 380, cx = W / 2, cy = H / 2, R = 172, kmC = R / 60;
    const towns = this.g.outside.info().towns.map((t, i) => {
      const a = -Math.PI / 2 + i * 2.39996 + (rnd() - 0.5) * 0.5, r = Math.min(R - 16, t.km * kmC);
      return { ...t, x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
    });
    const inC = (x, y) => { const a = Math.atan2(y - cy, x - cx); return Math.hypot(x - cx, y - cy) < R * (0.9 + 0.1 * Math.sin(a * 3 + 1) + 0.06 * Math.sin(a * 7)); };
    const seedsC = [{ x: cx, y: cy, start: 0, slow: 1 }, ...towns.map((t) => ({ x: t.x, y: t.y, start: Math.hypot(t.x - cx, t.y - cy) * 0.75, slow: 1.25 }))];
    const county = { W, H, cx, cy, R, cell: 9.5, towns, cells: build(W, H, 9.5, inC, seedsC, 70), i: 0 };
    county.outline = this.outline(cx, cy, R, (a) => 0.9 + 0.1 * Math.sin(a * 3 + 1) + 0.06 * Math.sin(a * 7), 1.02);
    // the country: a long coastline, the county a small patch off centre, three big cities further out
    const W2 = 420, H2 = 380, kx = 210, ky = 236;
    const shape = (a) => 1 + 0.16 * Math.sin(a * 2 + 0.6) + 0.07 * Math.sin(a * 5 + 2) + 0.04 * Math.sin(a * 11);
    const Rn = 160, ox = W2 / 2, oy = H2 / 2 + 4;
    const inN = (x, y) => { const a = Math.atan2((y - oy) / 0.86, x - ox); return Math.hypot(x - ox, (y - oy) / 0.86) < Rn * shape(a); };
    const kmN = 0.62;
    const cities = [
      { name: 'Carrow', km: 120, a: -0.6 }, { name: 'Port Elstead', km: 190, a: 2.7 }, { name: 'the capital', km: 260, a: -1.9 },
    ].map((c) => { let x = kx + Math.cos(c.a) * c.km * kmN, y = ky + Math.sin(c.a) * c.km * kmN; for (let k = 0; k < 40 && !inN(x, y); k++) { x += (ox - x) * 0.08; y += (oy - y) * 0.08; } return { ...c, x, y }; });
    const seedsN = [{ x: kx, y: ky, start: 0, slow: 1 }, ...cities.map((c) => ({ x: c.x, y: c.y, start: Math.hypot(c.x - kx, c.y - ky) * 0.55, slow: 0.9 }))];
    const nation = { W: W2, H: H2, kx, ky, cell: 7.5, cities, cells: build(W2, H2, 7.5, inN, seedsN, 60), i: 1 };
    nation.outline = this.outline(ox, oy, Rn, shape, 1.04, 0.86);
    return [county, nation];
  }
  outline(cx, cy, R, f, pad, sy = 1) {
    const pts = []; for (let k = 0; k < 96; k++) { const a = (k / 96) * Math.PI * 2, r = R * f(a) * pad; pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r * sy).toFixed(1)}`); }
    return pts.join(' ');
  }

  build() {
    const [C, N] = this.maps;
    const hexes = (m) => m.cells.map((c, k) => `<polygon data-k="${k}" points="${hexPts(c.x, c.y, m.cell * 0.92)}"/>`).join('');
    const road = (a, b) => `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"/>`;
    const lbl = (p, cls, extra = '') => `<g class="sm-place ${cls}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">${extra}<circle r="3.2"/><text x="6" y="-5">${p.name}</text></g>`;
    const county = `<svg class="sm-svg" viewBox="0 0 ${C.W} ${C.H}">
      <defs><pattern id="sm-grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="rgba(166,226,46,.05)"/></pattern>
      <radialGradient id="sm-glow"><stop offset="0" stop-color="#ff3b30" stop-opacity=".55"/><stop offset="1" stop-color="#ff3b30" stop-opacity="0"/></radialGradient></defs>
      <rect width="100%" height="100%" fill="url(#sm-grid)"/>
      <polygon class="sm-edge" points="${C.outline}"/>
      <g class="sm-roads">${C.towns.map((t) => road({ x: C.cx, y: C.cy }, t)).join('')}</g>
      <g class="sm-hex" data-map="0">${hexes(C)}</g>
      <g class="sm-rings"><circle cx="${C.cx}" cy="${C.cy}" r="${(C.R / 60) * 10}"/><circle cx="${C.cx}" cy="${C.cy}" r="${(C.R / 60) * 30}"/><text x="${C.cx + 4}" y="${C.cy - (C.R / 60) * 30 - 4}">30 km</text></g>
      ${C.towns.map((t, i) => lbl(t, 'town', '') .replace('<circle', `<circle data-town="${i}"`)).join('')}
      <g class="sm-place city" transform="translate(${C.cx},${C.cy})"><circle class="pulse" r="14"/><rect x="-6" y="-6" width="12" height="12" transform="rotate(45)"/><text x="12" y="16">${this.g.city.name}</text></g>
    </svg>`;
    const nation = `<svg class="sm-svg" viewBox="0 0 ${N.W} ${N.H}">
      <rect width="100%" height="100%" fill="url(#sm-grid)"/>
      <polygon class="sm-edge" points="${N.outline}"/>
      <g class="sm-roads">${N.cities.map((c) => road({ x: N.kx, y: N.ky }, c)).join('')}</g>
      <g class="sm-hex" data-map="1">${hexes(N)}</g>
      ${N.cities.map((c, i) => lbl(c, 'big').replace('<circle', `<circle data-city="${i}"`)).join('')}
      <g class="sm-place home" transform="translate(${N.kx},${N.ky})"><circle class="pulse" r="11"/><circle r="5.5" class="cty"/><text x="9" y="16">the county</text></g>
    </svg>`;
    const panel = (i, title, sub, svg) => `<section class="sm-panel" data-p="${i}"><header><b>${title}</b><small>${sub}</small><em data-front></em></header>
      <div class="sm-mapbox">${svg}</div><div class="sm-stats" data-stats></div></section>`;
    this.card.innerHTML = `<div class="evo-head sm-head"><div class="evo-title"><i class="bio-mark">${MAP_GLYPH}</i><div><small>Live · epidemiological survey</small><h2>Spread map</h2></div></div>
        <p class="evo-paused sm-live"><span></span><em data-day></em></p>
        <div class="sm-key"><span class="h">Unharmed</span><span class="z">Infected</span><span class="k">Dead</span><span class="v">Vaccinated</span></div>
        <button class="evo-x" data-x title="Close (Esc)">${ICONS.close}</button></div>
      <div class="sm-main">${panel(0, 'County', '262,000 people · 60 km around the city', county)}${panel(1, 'Country', '38.5 million people', nation)}</div>
      <p class="sm-foot" data-foot></p>`;
    this.polys = [...this.card.querySelectorAll('.sm-hex')].map((g) => [...g.children]);
    this.last = [[], []];
  }

  render() {
    if (!this.isOpen) return;
    const G = this.g, O = G.outside, V = G.virus;
    const num = (n) => (n < 1 ? '0' : n < 1000 ? Math.round(n) + '' : n < 1e6 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + 'k' : (n / 1e6).toFixed(n < 1e7 ? 2 : 1) + 'M');
    const pct = (f) => (f <= 0 ? '0%' : f < 0.001 ? '<0.1%' : f < 0.1 ? (f * 100).toFixed(1) + '%' : Math.round(f * 100) + '%');
    this.card.querySelector('[data-day]').textContent = `Day ${Math.floor(V.t / DAY) + 1} · updated live`;
    this.maps.forEach((m, i) => {
      const a = O.ar[i], n = m.cells.length;
      // how many hexes each state takes: at least one for a state that exists at all
      const cnt = (v) => (v < 0.5 ? 0 : Math.max(1, Math.round((v / a.N) * n)));
      const nK = cnt(a.K), nZ = Math.min(n - nK, cnt(a.Z)), nV = Math.min(n - nK - nZ, cnt(a.V));
      const ps = this.polys[i], last = this.last[i];
      for (let k = 0; k < n; k++) {
        const r = m.cells[k].rank;
        const st = r < nK ? 'k' : r < nK + nZ ? (r >= nK + nZ - Math.max(1, Math.round(nZ * 0.18)) ? 'z f' : 'z') : r >= n - nV ? 'v' : 'h';
        if (last[k] !== st) { ps[k].setAttribute('class', st); last[k] = st; }
      }
      // places: clear, infected, fallen, by the state of the hexes around them
      const near = (p) => { let z = 0, k2 = 0, t = 0; for (let k = 0; k < n; k++) { const c = m.cells[k]; if (Math.hypot(c.x - p.x, c.y - p.y) > m.cell * 2.6) continue; t++; const s = last[k]; if (s[0] === 'z') z++; else if (s === 'k') k2++; } return t ? (k2 / t > 0.5 ? 'fallen' : (z + k2) > 0 ? 'hit' : 'clear') : 'clear'; };
      for (const el of this.card.querySelectorAll(`[data-p="${i}"] .sm-place.town, [data-p="${i}"] .sm-place.big`)) {
        const c = el.querySelector('circle'), idx = +(c.dataset.town ?? c.dataset.city), p = i === 0 ? m.towns[idx] : m.cities[idx];
        el.setAttribute('class', `sm-place ${i === 0 ? 'town' : 'big'} ${near(p)}`);
      }
      const front = a.t0 < 0 ? (i === 0 ? 'No case yet beyond the cordon' : 'No case yet in the rest of the country') : a.Z < 0.5 && a.K > 0 ? 'Burnt out' : `First case day ${Math.floor(a.t0 / DAY) + 1}`;
      const box = this.card.querySelector(`[data-p="${i}"]`);
      box.querySelector('[data-front]').textContent = front;
      box.classList.toggle('quiet', a.t0 < 0);
      const row = (cls, k, v) => `<div class="${cls}"><i></i><span>${k}</span><b>${num(v)}</b><em>${pct(v / a.N)}</em></div>`;
      box.querySelector('[data-stats]').innerHTML = row('z', 'Infected', a.Z) + row('k', 'Dead', a.K) + row('v', 'Vaccinated', a.V) + row('h', 'Unharmed', a.H);
    });
    const a0 = O.ar[0], a1 = O.ar[1];
    const foot = a0.t0 < 0 ? 'Nobody infected has left the region yet. Hitchhiker and County spread are the mutations that carry it past the cordon; a carrier released near the edge of the city helps.'
      : a1.t0 < 0 ? 'The county is infected. Travel to the rest of the country comes with Nationwide spread, and with time.'
        : V.vac && V.vac.on && V.vac.eff > 0.5 ? 'The vaccine is protecting people: blue spreads where red cannot go. An antigenic shift gets the virus past it.'
          : 'The wave is loose in the country. Every hex is about the same number of people.';
    this.card.querySelector('[data-foot]').textContent = foot;
  }
}
