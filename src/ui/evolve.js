import { TRAITS, TREES, SPECIALS } from '../sim/virus.js';
import { PERKS } from '../sim/meta.js';
import { ICONS } from './icons.js';
import { GLYPH, tierOf, ROMAN } from './glyphs.js';

/** what each branch of the virus is about, in one line a newcomer can act on */
export const TREE_META = {
  Transmission: { icon: 'drop', glyph: 'jaw', color: '#ff4a3d', code: 'TX', blurb: 'More ways to pass it on: bites, scratches, blood and corpses.' },
  Stealth: { icon: 'eye', glyph: 'night', color: '#b07cff', code: 'ST', blurb: 'The bitten walk on unnoticed and carry it into shelters.' },
  'The dead': { icon: 'zombie', glyph: 'horde', color: '#a6e22e', code: 'DX', blurb: 'Faster, tougher, keener dead that break into hideouts.' },
  Resistance: { icon: 'shield', glyph: 'antigen', color: '#38b6ff', code: 'RS', blurb: 'Beat the doctors and slow down the vaccine lab.' },
  'Beyond the cordon': { icon: 'globe', glyph: 'nation2', color: '#ffb020', code: 'BC', blurb: 'Spread into the county and the rest of the country. You need it to win.' },
  'Special infected': { icon: 'star', glyph: 's8', color: '#ff3dbd', code: 'SP', blurb: 'Rare, powerful mutants. Expensive, but they turn a fight.' },
};

const CW = 214, RH = 92, NW = 188, NH = 72; // grid cell and node size in px

/**
 * Lay a branch out as a small tree that grows to the right: a chain stays on one row,
 * a second child opens a new row, and lone mutations sit side by side.
 */
function layout(tree) {
  const list = TRAITS.filter((t) => t.tree === tree);
  const kids = {}; for (const t of list) if (t.req) (kids[t.req] = kids[t.req] || []).push(t);
  const depth = (t) => (t.req ? 1 + depth(list.find((q) => q.id === t.req)) : 0);
  const cols = Math.max(3, 1 + Math.max(...list.map(depth)));
  const pos = {}; let rows = 0, single = null;
  const place = (t, r, c) => {
    pos[t.id] = { r, c };
    (kids[t.id] || []).forEach((k, j) => place(k, j === 0 ? r : rows++, c + 1));
  };
  for (const t of list.filter((q) => !q.req)) {
    if (!kids[t.id]) {
      if (single && single.n < cols) { pos[t.id] = { r: single.r, c: single.n++ }; continue; }
      single = { r: rows++, n: 1 }; pos[t.id] = { r: single.r, c: 0 }; continue;
    }
    single = null;
    place(t, rows++, 0);
  }
  return { list, pos, rows, cols };
}

export class Evolve {
  constructor(ui) {
    this.ui = ui; this.g = ui.g;
    this.tree = TREES[0]; this.sel = null;
    this.el = ui.el(`<div class="evo bio hidden"><div class="evo-card bio-frame"></div></div>`);
    document.body.appendChild(this.el);
    this.card = this.el.firstElementChild;
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el || e.target.closest('[data-x]')) { this.close(); return; }
      const tr = e.target.closest('[data-tree]');
      if (tr) { this.tree = tr.dataset.tree; this.sel = null; this.g.audio.ui(); this.render(); return; }
      const nd = e.target.closest('[data-node]');
      if (nd) { this.sel = nd.dataset.node; this.render(); return; }
      if (e.target.closest('[data-evolve]')) this.evolve();
    });
    addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      if (e.code === 'Escape') { this.close(); e.stopPropagation(); }
      if (e.code === 'Enter' && this.sel) this.evolve();
    }, true);
  }
  get isOpen() { return !this.el.classList.contains('hidden'); }
  evolve() {
    if (!this.g.virus.buy(this.sel)) return;
    this.flash = this.sel;
    this.g.audio.tone(220, 0.18, 'sawtooth', 0.06, 2.2);
    this.render(); this.ui.renderVirus();
  }
  open(tree) {
    const V = this.g.virus;
    if (!V.researchOpen()) { this.ui.toast('Research opens after your first run. This strain is still raw: spread it as far as it goes.', 'warn'); return; }
    if (tree) this.tree = tree;
    // pick the branch with something to buy, if the current one has nothing
    if (!tree && !TRAITS.some((t) => t.tree === this.tree && V.canBuy(t))) {
      const t = TREES.find((x) => TRAITS.some((q) => q.tree === x && V.canBuy(q))); if (t) this.tree = t;
    }
    this.sel = null;
    // the world waits while you think
    this.resume = this.g.speed; if (this.g.speed) this.ui.setSpeed(0);
    this.el.classList.remove('hidden');
    this.g.audio.ui();
    this.render();
  }
  close() {
    if (!this.isOpen) return;
    this.el.classList.add('hidden');
    if (this.resume && this.g.speed === 0) this.ui.setSpeed(this.resume);
    this.ui.renderVirus();
  }
  /** the state a mutation is in, for its look and for the button */
  state(t) {
    const V = this.g.virus;
    if (V.owned.has(t.id)) return 'own';
    if (V.locked(t)) return 'lab';
    if (V.needs(t)) return 'req';
    return V.points >= V.cost(t) ? 'can' : 'poor';
  }
  render() {
    if (!this.isOpen) return;
    const V = this.g.virus, d = V.info(), M = this.g.meta;
    const meta = TREE_META[this.tree];
    const L = layout(this.tree);
    if (!this.sel || !L.pos[this.sel]) {
      // select the cheapest thing you can buy, else the first that is not yet owned
      const can = L.list.filter((t) => this.state(t) === 'can').sort((a, b) => V.cost(a) - V.cost(b));
      this.sel = (can[0] || L.list.find((t) => !V.owned.has(t.id)) || L.list[0]).id;
    }
    // ---- the branches
    const side = TREES.map((t) => {
      const m = TREE_META[t], all = TRAITS.filter((q) => q.tree === t);
      const own = all.filter((q) => V.owned.has(q.id)).length, can = all.filter((q) => V.canBuy(q)).length;
      return `<button class="evo-tree ${t === this.tree ? 'on' : ''}" data-tree="${t}" style="--c:${m.color}">
        <i>${GLYPH[m.glyph]}</i><span><b>${t}</b><small><u style="width:${(own / all.length) * 100}%"></u></small></span><code>${own}/${all.length}</code>${can ? `<em title="You can afford ${can}">${can}</em>` : ''}</button>`;
    }).join('');
    // ---- the graph
    const px = (p) => ({ x: p.c * CW + 14, y: p.r * RH + 14 });
    const links = L.list.filter((t) => t.req && L.pos[t.req]).map((t) => {
      const a = px(L.pos[t.req]), b = px(L.pos[t.id]);
      const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2, mx = (x1 + x2) / 2;
      const lit = V.owned.has(t.req) ? (V.owned.has(t.id) ? 'lit full' : 'lit') : '';
      return `<path class="${lit}" d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/>`;
    }).join('');
    const nodes = L.list.map((t) => {
      const p = px(L.pos[t.id]), st = this.state(t), c = V.cost(t);
      const glow = t.spec ? `rgb(${SPECIALS[t.spec].glow.map((v) => Math.round(60 + v * 195)).join(',')})` : '';
      const tier = tierOf(t.id);
      const dot = `${GLYPH[t.id] || ICONS[meta.icon]}${tier > 1 ? `<sup>${ROMAN[tier]}</sup>` : ''}`;
      const tag = st === 'own' ? `${ICONS.check}<span>evolved</span>` : st === 'lab' ? `${ICONS.lock}<span>strain lab</span>` : `<span>${c} pts</span>`;
      return `<button class="evo-node ${st} ${t.id === this.sel ? 'sel' : ''} ${t.id === this.flash ? 'flash' : ''}" data-node="${t.id}" style="left:${p.x}px;top:${p.y}px;${glow ? `--g:${glow}` : ''}">
        <div class="n-b"><div class="n-in"><i>${dot}</i><b>${t.name}</b><em>${tag}</em></div></div></button>`;
    }).join('');
    this.flash = null;
    const W = L.cols * CW + 14, H = L.rows * RH + 14;
    // ---- the detail of the selected mutation
    const t = TRAITS.find((q) => q.id === this.sel), st = this.state(t), c = V.cost(t);
    const req = [];
    if (t.req) { const r = TRAITS.find((q) => q.id === t.req); req.push([V.owned.has(r.id), `Evolve <b>${r.name}</b> first`]); }
    if (t.needSpec) req.push([TRAITS.some((q) => q.spec && V.owned.has(q.id)), 'Have at least one <b>special infected</b>']);
    if (t.lock) { const p = PERKS.find((q) => q.id === t.lock); req.push([!V.locked(t), `Unlocked in the strain lab: <b>${p.name}</b>`]); }
    const btn = st === 'own' ? `<button class="evo-go done" disabled>${ICONS.check} Evolved</button>`
      : st === 'lab' ? `<button class="evo-go" disabled>${ICONS.lock} Buy it in the strain lab between runs</button>`
        : st === 'req' ? `<button class="evo-go" disabled>${ICONS.lock} Needs the step before it</button>`
          : d.result ? `<button class="evo-go" disabled>The run is over</button>`
            : st === 'poor' ? `<button class="evo-go" disabled>${c - V.points} more point${c - V.points === 1 ? '' : 's'} needed</button>`
              : `<button class="evo-go can" data-evolve><span>Evolve</span><code>${c} pts</code></button>`;
    const spec = t.spec ? `<p class="evo-spec">About one in thirty of the newly turned becomes a ${t.name}.${d.specials[t.spec] ? ` ${d.specials[t.spec]} about right now.` : ''}</p>` : '';
    const idx = L.list.indexOf(t) + 1;
    const html = `
      <header class="evo-head">
        <div class="evo-title"><i class="bio-mark">${ICONS.bio}</i><div><small>Strain · generation ${M.d.n + 1}</small><h2>Evolution</h2></div></div>
        <p class="evo-paused"><span></span>Simulation paused</p>
        <div class="evo-pts"><small>Mutation points</small><b>${d.points}</b></div>
        <button class="evo-x" data-x title="Close (Esc)">${ICONS.close}</button>
      </header>
      <div class="evo-main">
        <nav class="evo-side">${side}</nav>
        <section class="evo-graph" style="--c:${meta.color}">
          <p class="evo-blurb"><code>${meta.code}</code>${meta.blurb}</p>
          <div class="evo-scroll"><div class="evo-canvas" style="width:${W}px;height:${H}px">
            <svg class="evo-links" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${links}</svg>${nodes}</div></div>
          <div class="evo-key"><span class="k can">can evolve</span><span class="k poor">too expensive</span><span class="k req">needs the step before</span><span class="k lab">strain lab</span><span class="k own">evolved</span></div>
        </section>
        <aside class="evo-detail" style="--c:${meta.color}">
          <div class="evo-hero ${st}" ${t.spec ? `style="--g:rgb(${SPECIALS[t.spec].glow.map((v) => Math.round(60 + v * 195)).join(',')})"` : ''}><i class="r1"></i><i class="r2"></i><div class="evo-art">${GLYPH[t.id] || ICONS[meta.icon]}</div>${tierOf(t.id) > 1 ? `<sup>${ROMAN[tierOf(t.id)]}</sup>` : ''}</div>
          <small class="evo-kind"><code>${meta.code}-${String(idx).padStart(2, '0')}</code>${this.tree}</small>
          <h3>${t.name}</h3>
          <p class="evo-desc">${t.desc}</p>${spec}
          ${req.length ? `<ul class="evo-req">${req.map(([ok, txt]) => `<li class="${ok ? 'ok' : ''}"><i>${ok ? ICONS.check : ICONS.lock}</i><span>${txt}</span></li>`).join('')}</ul>` : ''}
          <div class="evo-cost"><span>Cost</span><b>${st === 'own' ? '—' : c}</b><span>Available</span><b>${d.points}</b></div>
          ${btn}
        </aside>
      </div>`;
    // only touch the page when something changed: a rebuilt node under a pressed mouse loses the click
    if (html === this.html) return;
    this.html = html; this.card.innerHTML = html;
    const s = this.card.querySelector('.evo-node.sel');
    if (s && this.scrollTo !== this.sel) { this.scrollTo = this.sel; s.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }
}
