import { TRAITS, TREES, SPECIALS } from '../sim/virus.js';
import { PERKS } from '../sim/meta.js';
import { ICONS } from './icons.js';
import { TOOLS } from '../game.js';

const CHANNEL = { police: 'Police', fire: 'Fire', army: 'Army', news: 'News', civil: 'CB', weather: 'Weather', ems: 'EMS' };
const TOOL_ICON = { inspect: 'inspect', charge: 'charge', missile: 'missile', meteor: 'meteor', laser: 'laser', fire: 'fire', demolish: 'demolish', quake: 'quake', zombie: 'zombie', rebuild: 'rebuild' };

function money(v) {
  if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
  if (v >= 1e3) return '$' + (v / 1e3).toFixed(0) + 'K';
  return '$' + Math.round(v);
}

const MISSIONS = [
  { id: 'first', text: 'Blow something up', goal: 1, get: (g) => g.stats.pieces },
  { id: 'trees', text: 'Flatten 30 trees', goal: 30, get: (g) => g.stats.trees },
  { id: 'cars', text: 'Wreck 20 vehicles', goal: 20, get: (g) => g.stats.cars },
  { id: 'crash', text: 'Cause 5 traffic accidents', goal: 5, get: (g) => g.stats.crashes },
  { id: 'zombie', text: 'Release patient zero', goal: 1, get: (g) => g.stats.zombies },
  { id: 'infect', text: 'Infect 100 citizens', goal: 100, get: (g) => g.stats.infected },
  { id: 'hide', text: 'Have 25 citizens hiding indoors', goal: 25, get: (g) => g.peds.hiding },
  { id: 'loot', text: 'Watch survivors bring home 10 hauls', goal: 10, get: (g) => g.stats.loots },
  { id: 'overrun', text: 'Let the dead overrun a camp', goal: 1, get: (g) => g.stats.overrun },
  { id: 'chop', text: 'Watch survivors fell 10 trees for firewood', goal: 10, get: (g) => g.stats.chopped },
  { id: 'sick', text: 'Let disease claim 5 survivors', goal: 5, get: (g) => g.stats.sickDeaths },
  { id: 'roadkill', text: 'Let drivers run over 10 zombies', goal: 10, get: (g) => g.stats.roadkill },
  { id: 'tall', text: 'Topple a tower of 10+ floors', goal: 1, get: (g) => g.stats.tallDown },
  { id: 'money', text: 'Cause $750M in damage', goal: 750e6, get: (g) => g.stats.damage, fmt: money },
  { id: 'down', text: 'Collapse 25 buildings', goal: 25, get: (g) => g.stats.down },
  { id: 'level', text: 'Level 40% of the city', goal: 40, get: (g) => g.destruction, fmt: (v) => Math.floor(v) + '%' },
];

export class UI {
  constructor(game) {
    this.g = game;
    this.root = document.getElementById('hud');
    this.done = new Set();
    this.build();
    this.selectTool('inspect');
    this.setSpeed(1);
  }

  el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

  build() {
    const r = this.root;
    // time controls
    this.timePanel = this.el(`<div class="panel time-panel">
      <div class="clock-face">${ICONS.clock}</div>
      <div class="clock"><b id="clock">15:10</b><span id="period">afternoon</span></div>
      <div class="sep"></div>
      <div class="btn-row speed">
        <button data-speed="0" title="Pause (Space)">${ICONS.pause}</button>
        <button data-speed="1" title="Normal speed">${ICONS.play}</button>
        <button data-speed="2" title="Fast">${ICONS.fast}</button>
        <button data-speed="4" title="Fastest">${ICONS.faster}</button>
      </div>
      <div class="sep"></div>
      <div class="btn-row">
        <button data-rot="-1" title="Rotate left (Q)">${ICONS.rotl}</button>
        <button data-rot="1" title="Rotate right (E)">${ICONS.rotr}</button>
        <button data-night title="Skip ahead 3 hours (N)" class="daynight">${ICONS.moon}</button>
      </div>
    </div>`);
    r.appendChild(this.timePanel);
    this.timePanel.querySelectorAll('[data-speed]').forEach((b) => b.onclick = () => { this.g.audio.init(); this.g.audio.ui(); this.setSpeed(+b.dataset.speed); });
    this.timePanel.querySelectorAll('[data-rot]').forEach((b) => b.onclick = () => { this.g.audio.ui(); this.g.rig.rotate(+b.dataset.rot * Math.PI / 2); });
    this.timePanel.querySelector('[data-night]').onclick = () => { this.g.audio.ui(); this.g.env.hour = (this.g.env.hour + 3) % 24; };
    this.clockEl = this.timePanel.querySelector('#clock'); this.periodEl = this.timePanel.querySelector('#period');
    this.dnBtn = this.timePanel.querySelector('.daynight');

    // stats
    this.statsPanel = this.el(`<div class="panel stats-panel">
      <div class="stat" title="Citizens (panicking)"><i class="c-blue">${ICONS.people}</i><b id="s-pop">0</b><small id="s-panic"></small></div>
      <div class="stat" title="Vehicles on the road"><i class="c-yellow">${ICONS.car}</i><b id="s-cars">0</b><small id="s-carpanic"></small></div>
      <div class="stat zstat" title="Zombies (turning)" style="display:none"><i class="c-zombie">${ICONS.zombie}</i><b id="s-zom">0</b><small id="s-turning"></small></div>
      <div class="stat mstat" title="Army" style="display:none"><i class="c-green">${ICONS.shield}</i><b id="s-mil">0</b><small id="s-milx"></small></div>
      <div class="stat ostat" title="Beyond the cordon: click for details" style="display:none"><i class="c-red">${ICONS.globe}</i><b id="s-out">0</b><small id="s-outx"></small></div>
      <div class="stat vstat" title="The virus: click to mutate" style="display:none"><i class="c-zombie">${ICONS.zombie}</i><b id="s-vp">0</b><small id="s-vx"></small></div>
      <div class="stat" title="Buildings standing"><i class="c-green">${ICONS.building}</i><b id="s-bld">0</b></div>
      <div class="stat" title="Destruction"><i class="c-red">${ICONS.boom}</i><b id="s-dest">0%</b>
        <div class="meter"><span id="s-meter"></span></div></div>
      <div class="stat" title="Damage caused"><i class="c-orange">${ICONS.money}</i><b id="s-dmg">$0</b></div>
    </div>`);
    r.appendChild(this.statsPanel);
    addEventListener('resize', () => this.statsPanel.classList.remove('tight', 'tighter'));
    this.s = {}; for (const k of ['pop', 'panic', 'zom', 'turning', 'carpanic', 'cars', 'bld', 'dest', 'dmg', 'meter', 'mil', 'milx', 'out', 'outx', 'vp', 'vx']) this.s[k] = this.statsPanel.querySelector('#s-' + k);

    // menu
    this.menuPanel = this.el(`<div class="panel menu-panel">
      <button id="m-sound" title="Sound">${ICONS.sound}</button>
      <button id="m-settings" title="Settings">${ICONS.settings}</button>
      <button id="m-help" title="Help">${ICONS.help}</button>
    </div>`);
    r.appendChild(this.menuPanel);
    const snd = this.menuPanel.querySelector('#m-sound');
    snd.onclick = () => { this.g.audio.init(); this.g.audio.setMuted(!this.g.audio.muted); snd.innerHTML = this.g.audio.muted ? ICONS.mute : ICONS.sound; };
    this.menuPanel.querySelector('#m-settings').onclick = () => this.toggleSettings();
    this.menuPanel.querySelector('#m-help').onclick = () => this.showHelp(true);

    // settings popover
    this.settings = this.el(`<div class="panel popover settings hidden">
      <h4>Graphics</h4>
      <div class="seg" id="q-seg"><button data-q="auto">Auto</button><button data-q="low">Low</button><button data-q="medium">Medium</button><button data-q="high">High</button></div>
      <div class="q-note" id="q-note"></div>
      <label class="tog"><input type="checkbox" id="o-ink" checked><span></span>Ink outlines</label>
      <label class="tog"><input type="checkbox" id="o-ao" checked><span></span>Ambient occlusion</label>
      <label class="tog"><input type="checkbox" id="o-bloom" checked><span></span>Bloom</label>
      <h4>Season</h4>
      <div class="seg" id="season-seg"><button data-season="0">Spring</button><button data-season="1">Summer</button><button data-season="2">Autumn</button><button data-season="3">Winter</button></div>
      <h4>Time of day</h4>
      <input type="range" id="o-hour" min="0" max="24" step="0.1">
    </div>`);
    r.appendChild(this.settings);
    this.settings.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => {
      this.g.setQuality(b.dataset.q);
    });
    for (const k of ['ink', 'ao', 'bloom']) this.settings.querySelector('#o-' + k).onchange = (e) => { this.g.post.enabled[k] = e.target.checked; };
    // jump the calendar to the start of a season (the weather follows over the next hours)
    this.settings.querySelectorAll('[data-season]').forEach((b) => b.onclick = () => {
      const C = this.g.climate, want = +b.dataset.season;
      const yd = (C.yearDay % 20), target = want * 5;
      C.startDay += ((target - yd) % 20 + 20) % 20 || 0;
      if (want === 3) { C.tOff = -3; }
      this.radio('weather', `${['Spring', 'Summer', 'Autumn', 'Winter'][want]} has come`);
      this.settings.querySelectorAll('[data-season]').forEach((x) => x.classList.toggle('on', x === b));
    });
    this.hourSlider = this.settings.querySelector('#o-hour');
    this.hourSlider.oninput = (e) => { this.g.env.hour = +e.target.value; };

    // radio: the scanner picks up police, fire brigade, army and news channels
    this.radioP = this.el(`<div class="panel radio collapsed">
      <div class="r-head"><i>${ICONS.radio}</i><b>Radio</b><span class="r-new hidden">0</span><span class="r-live"></span></div>
      <ul id="r-list"></ul>
    </div>`);
    r.appendChild(this.radioP);
    this.rList = this.radioP.querySelector('#r-list'); this.rNew = this.radioP.querySelector('.r-new'); this.unread = 0;
    this.radioP.querySelector('.r-head').onclick = () => {
      this.radioP.classList.toggle('collapsed');
      this.unread = 0; this.rNew.classList.add('hidden');
    };
    if (innerWidth >= 1100) this.radioP.classList.remove('collapsed');

    // missions
    this.missions = this.el(`<div class="panel missions">
      <div class="m-head"><span class="m-badge">${this.done.size}</span><b>Demolition contracts</b></div>
      <ul id="m-list"></ul>
    </div>`);
    r.appendChild(this.missions);
    this.mList = this.missions.querySelector('#m-list');
    this.mBadge = this.missions.querySelector('.m-badge');
    this.missions.querySelector('.m-head').onclick = () => this.missions.classList.toggle('collapsed');
    if (innerWidth < 700) this.missions.classList.add('collapsed');

    // survivor group panel (inspect click on a group's building)
    this.gp = this.el(`<div class="panel grp-panel hidden"></div>`);
    r.appendChild(this.gp);
    this.gp.onclick = (e) => { if (e.target.closest('.gp-x')) this.closeGroup(); };
    // the world beyond the cordon
    this.op = this.el(`<div class="panel grp-panel out-panel hidden"></div>`);
    r.appendChild(this.op);
    this.op.onclick = (e) => { if (e.target.closest('.gp-x')) this.closeOutside(); };
    this.s.out.parentNode.onclick = () => { if (this.op.classList.contains('hidden')) { this.closeGroup(); this.closeVirus(); this.op.classList.remove('hidden'); this.missions.classList.add('gp-hide'); this.renderOutside(); } else this.closeOutside(); };
    // the virus: mutations and the race against the vaccine
    this.vp = this.el(`<div class="panel grp-panel virus-panel hidden"></div>`);
    r.appendChild(this.vp);
    this.vp.onclick = (e) => {
      if (e.target.closest('.gp-x')) { this.closeVirus(); return; }
      const tab = e.target.closest('[data-tab]');
      if (tab) { this.vTab = tab.dataset.tab; this.renderVirus(); return; }
      if (e.target.closest('[data-surrender]')) {
        if (this.vGiveUp && performance.now() - this.vGiveUp < 4000) { this.vGiveUp = 0; this.g.virus.surrender(); }
        else { this.vGiveUp = performance.now(); this.toast('Click again to end this run and bank its DNA in the strain lab.', 'warn'); }
        this.renderVirus(); return;
      }
      const b = e.target.closest('[data-buy]');
      if (b && this.g.virus.buy(b.dataset.buy)) this.renderVirus();
      if (e.target.closest('[data-shift]') && this.g.virus.shift()) { this.renderVirus(); return; }
      if (e.target.closest('[data-horde]') && this.g.virus.horde()) { this.renderVirus(); return; }
      if (e.target.closest('[data-seed]') && this.g.virus.seed()) { this.renderVirus(); this.toast('Click a street to release the new carrier.', 'warn'); }
    };
    this.s.vp.parentNode.onclick = () => { if (this.vp.classList.contains('hidden')) this.openVirus(); else this.closeVirus(); };
    addEventListener('keydown', (e) => { if (e.code === 'Escape') { this.closeGroup(); this.closeOutside(); this.closeVirus(); } });

    // toolbar
    this.toolbar = this.el(`<div class="panel toolbar"></div>`);
    TOOLS.forEach((t, i) => {
      const b = this.el(`<button class="tool ${t.action ? 'action' : ''}" data-tool="${t.id}" title="${t.name} (${(i + 1) % 10})">
        <span class="ico">${ICONS[TOOL_ICON[t.id]]}</span><span class="lbl">${t.name}</span><kbd>${(i + 1) % 10}</kbd></button>`);
      b.onclick = () => { this.g.audio.init(); this.g.audio.ui(); this.selectTool(t.id); };
      if (i === 6 || i === 7 || i === 8) this.toolbar.appendChild(this.el('<div class="tsep"></div>'));
      this.toolbar.appendChild(b);
    });
    r.appendChild(this.toolbar);

    // hint + toast
    this.hint = this.el(`<div class="hint"><span class="h-ico">${ICONS.flag}</span><span id="hint-text"></span></div>`);
    r.appendChild(this.hint);
    this.toasts = this.el(`<div class="toasts"></div>`);
    r.appendChild(this.toasts);
    // tooltip
    this.tip = this.el(`<div class="tooltip hidden"><b></b><small></small><div class="bar"><span></span></div><em></em><p class="tip-sv"></p><p class="tip-who"></p><p class="tip-grp"></p></div>`);
    r.appendChild(this.tip);

    // title / help
    this.title = document.getElementById('title');
    document.getElementById('play').onclick = () => this.start();
    document.getElementById('play-virus').onclick = () => this.openLab();
    this.g.meta.onChange(() => { if (this.lab) this.renderLab(); });
    this.helpEl = document.getElementById('help');
    this.helpEl.querySelector('.close').innerHTML = ICONS.close;
    this.helpEl.querySelector('.close').onclick = () => this.showHelp(false);
    this.helpEl.onclick = (e) => { if (e.target === this.helpEl) this.showHelp(false); };
  }

  start(mode) {
    this.g.audio.init();
    this.g.audio.ui();
    this.title.classList.add('gone');
    this.root.classList.add('on');
    this.g.started = true;
    if (mode === 'virus') {
      this.g.virus.enable(true);
      document.body.classList.add('virus-mode');
      this.selectTool('zombie');
      this.s.vp.parentNode.style.display = '';
      setTimeout(() => this.toast('You are the virus. Click a street to release patient zero.', 'warn'), 600);
      return;
    }
    setTimeout(() => this.toast('Welcome to Crumbleton. Pick a tool from the toolbar below.', 'ok'), 600);
  }
  showHelp(on) { this.helpEl.classList.toggle('show', on); }
  toggleSettings() { this.settings.classList.toggle('hidden'); this.hourSlider.value = this.g.env.hour; }

  /** inspect click on building b: open the group panel if it belongs to a group */
  inspect(b) {
    if (this.g.groups.select(b)) { this.closeOutside(); this.closeVirus(); this.gp.classList.remove('hidden'); this.missions.classList.add('gp-hide'); this.renderGroup(); }
    else this.closeGroup();
  }
  closeGroup() {
    this.g.groups.select(null);
    this.gp.classList.add('hidden'); this.missions.classList.remove('gp-hide');
  }
  renderGroup() {
    const d = this.g.groups.info();
    if (!d) { this.closeGroup(); return; }
    const pct = (v) => Math.round(v * 100);
    const bar = (cls, label, v, word) => `<div class="gp-mood ${cls}"><span>${label}</span><i><b style="width:${pct(v)}%"></b></i><em>${word}</em></div>`;
    const row = (k, v, bad, wide) => `<div class="${bad ? 'bad' : ''}${wide ? ' wide' : ''}"><span>${k}</span><b>${v}</b></div>`;
    const why = d.reasons.map((r) => `<li class="${r.w >= 0 ? 'pos' : 'neg'}">${r.w >= 0 ? '+' : '−'} ${r.txt}</li>`).join('');
    this.gp.innerHTML = `<div class="gp-head"><b>${d.name}</b><button class="gp-x" title="Close (Esc)">×</button></div>
      <small>${d.home} · ${d.type} · integrity ${d.integ}%${d.picked ? ` · selected: ${d.picked}` : ''}</small>
      <p class="gp-line">${d.line}</p>
      ${bar('f', 'Fear', d.fear, d.fearW)}${bar('c', 'Contentment', d.content, d.contentW)}${bar('h', 'Hope', d.hope, d.hopeW)}
      <ul class="gp-why">${why}</ul>
      ${this.socPeople(d)}
      <h4>Numbers</h4>
      <div class="gp-grid">${row('Members', `${d.people} · ${d.out} out`)}${row('Sick', d.sick + (d.epi ? ' (epidemic)' : ''), d.sick > 0)}
        ${row('Together for', d.age)}${row('Temperament', d.grit)}
        ${row('Lost', d.losses, d.losses > 0)}${row('Joined / left', `${d.joined} / ${d.left}`)}
        ${row('Dead put down', d.kills)}${row('Saved from bites', d.saves)}
        ${row('Space', `${d.people} / ${d.cap}`, d.people > d.cap)}${row('Work rate', d.eff + '%', d.eff < 70)}
        ${row('Out building', d.crew)}${row('Out scavenging', d.salv)}</div>
      <h4>Supplies</h4>
      <div class="gp-grid">${row('Food', d.food, d.foodLow)}${row('Water', d.water, d.waterLow)}
        ${row('Medicine', d.meds, d.sick > 0 && d.meds < 1)}${row('Ammunition', d.ammo, d.ammo < d.people * 0.5)}
        ${row('Fuel cans', d.fuel)}${row('Firewood', d.wood)}
        ${row('Power', d.power)}${row('Water source', (d.collector ? 'rain barrels' : d.water === 'own well' ? 'well' : '—') + (d.filter ? ' + filter' : ''))}
        ${row('Gardens', d.garden ? 'growing' : 'none')}${row('Hygiene', d.hyg.filth > 0.6 ? 'filthy' : d.hyg.filth > 0.3 ? 'dirty' : 'clean', d.hyg.filth > 0.6)}
        ${row('Latrine', d.hyg.latrine ? 'dug' : 'none')}${row('Rats', d.hyg.rats > 0.5 ? 'plague' : d.hyg.rats > 0.2 ? 'some' : 'none', d.hyg.rats > 0.3)}
        ${row('Bodies nearby', d.hyg.bodies + (d.hyg.job ? (d.hyg.job === 'burn' ? ' · burning them' : ' · burying them') : ''), d.hyg.bodies >= 5)}${row('Building material', `${d.junk} junk · ${d.timber} timber · ${d.stone} stone`, false, true)}</div>
      <h4>Defences</h4>
      <div class="gp-grid">${row('Perimeter', d.wall)}${row('Wall condition', d.wallHp == null ? '—' : d.wallHp + '%', d.wallHp != null && d.wallHp < 50)}
        ${row('Barricade', d.barricade + '%')}${row('Towers', d.towers)}${row('Dead nearby', d.threat, d.threat >= 5)}
        ${row('Area', `${d.area} m²${d.perim ? ` · ${d.perim} m of wall` : ''}`, false, true)}</div>
      ${this.carHtml(d)}
      ${this.socHtml(d)}
      ${d.pref === 'country' ? '<p class="gp-note">They would rather be out of town.</p>' : ''}`;
  }
  closeOutside() {
    if (!this.op || this.op.classList.contains('hidden')) return;
    this.op.classList.add('hidden');
    if (this.gp.classList.contains('hidden')) this.missions.classList.remove('gp-hide');
  }
  // ------------------------------------------------------------ the virus
  openVirus() { this.closeGroup(); this.closeOutside(); this.vp.classList.remove('hidden'); this.missions.classList.add('gp-hide'); this.renderVirus(); }
  closeVirus() { if (!this.vp) return; this.vp.classList.add('hidden'); this.missions.classList.remove('gp-hide'); }
  virusStarted() {
    document.body.classList.add('v-started');
    this.selectTool('inspect');
    this.toast('Patient zero is loose. Every few infections earn a mutation point.', 'warn');
    this.openVirus();
  }
  virusRetry() { document.body.classList.remove('v-started'); this.selectTool('zombie'); }
  renderVirus() {
    const V = this.g.virus, d = V.info();
    const row = (k, v, bad) => `<div class="${bad ? 'bad' : ''}"><span>${k}</span><b>${v}</b></div>`;
    const pc = (f) => (f <= 0 ? '0%' : f < 0.001 ? '<0.1%' : f < 0.1 ? (f * 100).toFixed(1) + '%' : Math.round(f * 100) + '%');
    const who = { none: 'The army has no lab yet', lab: `In the army camp's field lab (${d.lab} virologists)`, fled: `The camp fell. ${d.fled.length} researcher${d.fled.length === 1 ? '' : 's'} hiding with survivors: ${d.fled.join(', ')}`, lost: 'No researchers left' }[d.research];
    const vx = d.vac;
    const vtitle = !vx.on ? 'Vaccine' : d.goal === 'booster' ? 'Update' : 'Vaccine';
    const vstate = !vx.on ? who : vx.eff > 0.5 ? `Out: the vaccinated cannot be infected. ${d.research === 'lost' ? '' : who}` : d.goal === 'booster' ? `The virus got past it. Working on an update: ${who}` : 'The virus got past it, and nobody can update it any more';
    const shift = vx.on && !d.result ? `<button class="v-seed v-shift" data-shift ${d.canShift ? '' : 'disabled'}>${vx.eff > 0.5 ? `Antigenic shift: get past the vaccine · ${d.shiftCost} points` : 'The vaccine does not protect right now'}</button>` : '';
    const num = (n) => (n < 1 ? '0' : n < 1000 ? Math.round(n) + '' : n < 1e6 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + 'k' : (n / 1e6).toFixed(1) + 'M');
    const lv = d.living, total = 38500000 + 262000 + 1200, left = (lv.city + lv.out) / total;
    const stall = d.stall > 480 * 0.5 && !d.result ? `<p class="v-stall">No new infection for ${Math.floor(d.stall / 20)} hours. After 36 the outbreak has burnt out and the run is over.</p>` : '';
    const head = d.result ? `<p class="v-result ${d.result}">${d.result === 'win' ? 'The virus has won.' : 'The virus has been beaten.'} ${d.reason}</p>` : '';
    const tab = this.vTab || TREES[0];
    const short = { 'Beyond the cordon': 'Beyond', 'Special infected': 'Specials' };
    const tabs = `<div class="v-tabs">${TREES.map((t) => {
      const n = TRAITS.filter((q) => q.tree === t && V.canBuy(q)).length;
      return `<button data-tab="${t}" class="${t === tab ? 'on' : ''}">${short[t] || t}${n ? `<i>${n}</i>` : ''}</button>`;
    }).join('')}</div>`;
    const list = TRAITS.filter((t) => t.tree === tab);
    const tr = `${tabs}<div class="v-traits">${list.map((t) => {
      const own = d.owned.has(t.id), lock = V.locked(t), need = V.needs(t), can = V.canBuy(t), c = V.cost(t);
      const sp = t.spec ? `<s style="background:rgb(${SPECIALS[t.spec].glow.map((v) => Math.round(60 + v * 195)).join(',')})"></s>` : '';
      const why = lock ? 'Unlock in the strain lab: ' + PERKS.find((p) => p.id === t.lock).name : need;
      return `<button class="v-trait ${own ? 'own' : can ? 'can' : ''} ${lock || need ? 'locked' : ''} ${t.spec ? 'spec' : ''}" ${can ? `data-buy="${t.id}"` : 'disabled'} title="${t.desc}">
        <b>${sp}${t.name}</b><em>${own ? '✓' : lock ? '🔒' : c}</em><small>${why || t.desc}</small></button>`;
    }).join('')}</div>`;
    const specs = d.specials.map((n, k) => (n ? `${n} ${SPECIALS[k].name}${n > 1 ? 's' : ''}` : '')).filter(Boolean).join(', ');
    this.vp.innerHTML = `<div class="gp-head"><b>The virus</b><button class="gp-x" title="Close (Esc)">×</button></div>
      <small>Spread only by saliva and blood: bites, scratches, blood in a cut</small>${head}
      <div class="v-points"><b>${d.points}</b><span>mutation point${d.points === 1 ? '' : 's'}</span><em>${d.infections} infected · ${d.earned} earned</em></div>
      ${d.result ? '' : V.started ? `<button class="v-seed" data-seed ${d.points >= V.seedCost ? '' : 'disabled'}>Release a new carrier elsewhere · ${V.seedCost ? V.seedCost + ' points' : `free (${V.freeSeeds} left)`}</button>` : '<p class="gp-note v-ready">A carrier is ready: click a street to release them.</p>'}
      ${stall}
      <div class="gp-mood v"><span>${vtitle}</span><i><b style="width:${Math.round((vx.on && !d.goal ? 1 : d.progress) * 100)}%"></b></i><em>${vx.on && !d.goal ? (vx.eff > 0.5 ? 'out' : 'beaten') : Math.round(d.progress * 100) + '%'}</em></div>
      <p class="gp-note">${vstate}</p>${shift}
      ${!d.result && d.hordeOk ? `<button class="v-seed v-horde" data-horde ${d.canHorde ? '' : 'disabled'}>Draw ${d.hordeSize} of the dead in from the county · ${d.hordeCost} points</button>` : ''}
      <div class="gp-mood o"><span>Humanity</span><i><b style="width:${Math.max(0, Math.min(100, left * 100))}%"></b></i><em>${num(lv.city + lv.out)} left</em></div>
      <p class="gp-note">The virus wins when no one is left: ${lv.city} in the region, ${num(lv.out)} beyond it.${d.floor > 0 ? ` A few always hold out somewhere: without Nowhere to hide (strain lab) the virus cannot finish them.` : ''}</p>
      <div class="gp-grid">${row('County infected', Math.round(d.county).toLocaleString('en'))}${row('Air strikes', d.strikes, d.bombing)}</div>
      ${specs ? `<p class="gp-note">Special infected about: ${specs}</p>` : ''}
      ${tr}
      ${!d.result && V.zero ? `<button class="v-giveup" data-surrender>${this.vGiveUp && performance.now() - this.vGiveUp < 4000 ? 'Really end the run?' : 'End the run and bank its DNA'}</button>` : ''}
      ${d.log.length ? `<h4>Recent</h4><ul class="gp-ev">${d.log.map((e) => `<li>${e.txt}</li>`).join('')}</ul>` : ''}`;
  }
  virusEnd(result, reason) {
    const V = this.g.virus, dna = V.banked || { parts: [], total: 0 };
    const card = this.el(`<div class="v-end ${result}"><div class="v-card"><h2>${result === 'win' ? 'The virus wins' : 'The virus is beaten'}</h2><p>${reason}</p>
      <div class="v-dna"><h4>DNA for the strain lab</h4>${dna.parts.map(([k, v]) => `<div><span>${k}</span><b>+${v}</b></div>`).join('')}<div class="tot"><span>Banked</span><b>${dna.total} DNA</b></div></div>
      <div class="v-btns"><button class="v-watch">Keep watching</button><button class="v-again">To the strain lab</button></div></div></div>`);
    this.root.appendChild(card);
    card.querySelector('.v-watch').onclick = () => card.remove();
    card.querySelector('.v-again').onclick = () => { card.remove(); this.openLab(); };
  }

  // ------------------------------------------------------------ the strain lab (carries over between runs)
  openLab() {
    this.g.audio.init(); this.g.audio.ui();
    if (!this.lab) {
      this.lab = this.el(`<div class="v-lab"></div>`);
      document.body.appendChild(this.lab);
      this.lab.onclick = (e) => {
        const p = e.target.closest('[data-perk]');
        if (p && this.g.meta.buy(p.dataset.perk)) { this.g.audio.ui(); this.renderLab(); return; }
        if (e.target.closest('[data-run]')) { this.closeLab(); this.newRun(); return; }
        if (e.target.closest('[data-close]')) { this.closeLab(); return; }
        if (e.target.closest('[data-wipe]')) {
          if (this.wipeT && performance.now() - this.wipeT < 4000) { this.g.meta.wipe(); this.wipeT = 0; } else { this.wipeT = performance.now(); this.toast('Click again to wipe the archive: all DNA and perks are lost.', 'bad'); }
          this.renderLab();
        }
      };
    }
    this.lab.classList.add('show');
    this.renderLab();
  }
  closeLab() { if (this.lab) this.lab.classList.remove('show'); }
  renderLab() {
    if (!this.lab || !this.lab.classList.contains('show')) return;
    const M = this.g.meta, d = M.d;
    const groups = {};
    for (const p of PERKS) (groups[p.group] = groups[p.group] || []).push(p);
    const perks = Object.entries(groups).map(([g, list]) => `<h4>${g}</h4><div class="l-perks">${list.map((p) => {
      const l = M.lvl(p.id), c = M.nextCost(p), can = M.canBuy(p);
      const shut = l < p.max && !M.open(p);
      const pips = p.max > 1 ? `<span class="pips">${Array.from({ length: p.max }, (_, k) => `<i class="${k < l ? 'on' : ''}"></i>`).join('')}</span>` : '';
      return `<button class="l-perk ${l >= p.max ? 'own' : can ? 'can' : ''}" ${can ? `data-perk="${p.id}"` : 'disabled'}>
        <b>${p.name}${pips}</b><em>${l >= p.max ? '✓' : shut ? '🔒' : c + ' DNA'}</em><small>${shut ? `Opens once the archive has earned ${p.need} DNA in total (${d.total} so far). Then ${c} DNA.` : p.desc}</small></button>`;
    }).join('')}</div>`).join('');
    const date = (t) => { const x = new Date(t); return x.toLocaleDateString('en', { month: 'short', day: 'numeric' }); };
    const pc = (f) => (f <= 0 ? '0%' : f < 0.001 ? '<0.1%' : (f * 100).toFixed(f < 0.1 ? 1 : 0) + '%');
    const runs = d.runs.length ? `<h4>Earlier runs</h4><table class="l-runs"><tr><th></th><th>Result</th><th>Days</th><th>Infected here</th><th>Country</th><th>DNA</th></tr>${d.runs.map((r) => `<tr class="${r.result}"><td>${date(r.t)}</td><td>${r.result === 'win' ? 'Won' : 'Beaten'}</td><td>${r.days}</td><td>${r.inf}</td><td>${pc(r.country)}</td><td>+${r.dna}</td></tr>`).join('')}</table>` : '<p class="l-note">No runs yet. Every run ends with DNA, win or lose: the further the virus gets, the more.</p>';
    const where = { account: 'Saved to your account', browser: 'Saved in this browser', memory: 'Not saved: this browser blocks storage' }[M.where];
    const inRun = this.g.virus.on && !this.g.virus.result && this.g.started;
    this.lab.innerHTML = `<div class="l-card">
      <div class="l-head"><div><h2>Strain lab</h2><p>What the virus learned in earlier runs. Perks hold for every run after you buy them. The stronger ones open up as the archive grows.</p></div>
        <div class="l-dna"><b>${d.dna}</b><span>DNA</span><small>${d.total} earned · ${d.n} run${d.n === 1 ? '' : 's'} · ${d.wins} won</small></div></div>
      <div class="l-body">${perks}${runs}</div>
      <div class="l-foot"><small>${where}</small><button class="l-wipe" data-wipe>${this.wipeT && performance.now() - this.wipeT < 4000 ? 'Really wipe?' : 'Wipe archive'}</button>
        ${inRun ? '<button class="l-back" data-close>Back to the run</button>' : this.g.started ? '<button class="l-back" data-close>Keep watching</button>' : '<button class="l-back" data-close>Back</button>'}
        <button class="l-run" data-run>${inRun ? 'Abandon and start a new run' : 'Start a run'}</button></div></div>`;
  }
  /** a fresh run as the virus, with the archive's perks */
  newRun() {
    const G = this.g;
    if (!G.started) { this.start('virus'); return; }
    for (const e of this.root.querySelectorAll('.v-end')) e.remove();
    G.rebuild(); G.virus.enable(true);
    document.body.classList.add('virus-mode'); document.body.classList.remove('v-started');
    this.s.vp.parentNode.style.display = '';
    this.selectTool('zombie'); this.closeVirus();
    this.toast('A new run: click a street to release patient zero.', 'warn');
  }

  renderOutside() {
    const d = this.g.outside.info();
    const num = (n) => (n < 1 ? '0' : n < 1000 ? Math.round(n) + '' : n < 1e6 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + 'k' : (n / 1e6).toFixed(1) + 'M');
    const pct = (f) => (f <= 0 ? '0%' : f < 0.001 ? '<0.1%' : f < 0.1 ? (f * 100).toFixed(1) + '%' : Math.round(f * 100) + '%');
    // a log scale: one case and a million both have to show
    const lw = (n, N) => (n < 1 ? 0 : Math.max(3, (Math.log10(n + 1) / Math.log10(N)) * 100));
    const bar = (label, n, N, f) => `<div class="gp-mood o"><span>${label}</span><i><b style="width:${lw(n, N)}%"></b></i><em>${num(n)} · ${pct(f)}</em></div>`;
    const row = (k, v, bad) => `<div class="${bad ? 'bad' : ''}"><span>${k}</span><b>${v}</b></div>`;
    const aidW = !d.alert ? 'no alarm yet' : d.ended ? 'called off' : d.aid > 0.75 ? 'full' : d.aid > 0.4 ? 'running' : d.aid > 0.05 ? (d.aid < 0.25 && d.flown ? 'cut back' : 'getting going') : 'organising';
    // the curves so far: county and country, on the same log scale
    const H = d.hist, W = 290, Hh = 46;
    const pts = (k, N) => H.map((h, j) => `${((j / Math.max(1, H.length - 1)) * W).toFixed(1)},${(Hh - lw(h[k], N) / 100 * Hh).toFixed(1)}`).join(' ');
    const aidPts = H.map((h, j) => `${((j / Math.max(1, H.length - 1)) * W).toFixed(1)},${(Hh - h[2] * Hh).toFixed(1)}`).join(' ');
    const chart = H.length > 2 ? `<svg class="op-chart" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none"><polyline points="${aidPts}" class="a"/><polyline points="${pts(0, d.NR)}" class="r"/><polyline points="${pts(1, d.NN)}" class="n"/></svg>
      <div class="op-key"><span class="r">county</span><span class="n">country</span><span class="a">relief</span></div>` : '';
    const f = d.first;
    const first = f ? `<p class="op-first"><b>First infected out: ${f.at}</b><br>${f.how}, ${f.road} side of the city</p>`
      : `<p class="op-first ok"><b>No infected person has left the region yet.</b><br>Cars getting out before the roads close, and anyone slipping through the cordon, can carry it.</p>`;
    const news = d.news.slice(0, 6).map((e) => `<li><time>${e.t}</time> ${e.text}</li>`).join('');
    this.op.innerHTML = `<div class="gp-head"><b>Beyond the cordon</b><button class="gp-x" title="Close (Esc)">×</button></div>
      <small>${d.ph.sub}</small>
      <p class="gp-line op-ph k${d.ph.k}">${d.ph.txt}</p>
      ${first}
      <div class="gp-grid">${row('Carriers out', d.carriers, d.carriers > 0)}${row('Not yet turned', d.pending, d.pending > 0)}${row('Outbreaks stopped', d.contained)}${row('Escaped by car', this.g.stats.escaped)}</div>
      <h4>Infected outside</h4>
      ${bar('County', d.Ir, d.NR, d.fr)}${bar('Country', d.In, d.NN, d.fn)}
      ${chart}
      <h4>Relief from outside</h4>
      <div class="gp-mood h"><span>Help</span><i><b style="width:${Math.round(d.aid * 100)}%"></b></i><em>${aidW}</em></div>
      <div class="gp-grid">${row('Supply drops', d.drops)}${row('Relief flights', d.flown)}${row('Aircraft lost', d.lost, d.lost > 0)}${row('Army convoys', d.supplies)}</div>
      ${this.refugeHtml()}
      ${news ? `<h4>News</h4><ul class="gp-ev">${news}</ul>` : ''}`;
  }
  refugeHtml() {
    const R = this.g.refuge; if (!R) return '';
    const r = R.info();
    const row = (k, v, bad) => `<div class="${bad ? 'bad' : ''}"><span>${k}</span><b>${v}</b></div>`;
    if (!r.open) return `<h4>Refugee camp</h4><p class="gp-note">${this.g.military.active ? 'The army may open a camp for survivors once its base is up.' : 'No camp yet.'}</p>`;
    const st = r.state === 'overrun' ? '<b class="op-bad">Overrun</b>' : r.zin ? `<b class="op-bad">The dead are inside the wire (${r.zin})</b>` : r.guards ? 'Open, guarded' : '<b class="op-bad">Open, unguarded</b>';
    const fd = (v) => (v > 50 ? '—' : v < 0.1 ? 'none' : v.toFixed(1) + ' days');
    const mood = r.fear > 0.6 ? 'terrified' : r.hope < 0.25 ? 'despairing' : r.fear > 0.4 ? 'tense' : r.hope > 0.5 ? 'hopeful' : 'waiting';
    return `<h4>Refugee camp</h4><p class="gp-note op-camp">${st} · the people there are ${mood}</p>
      <div class="gp-grid">${row('People', `${r.pop} / ${r.cap}`, r.pop > r.cap)}${row('Tents', r.tents)}
        ${row('Guards', r.guards, r.guards < 3)}${row('Trucks out', r.buses)}
        ${row('Food', fd(r.foodDays), r.foodDays < 1)}${row('Water', fd(r.waterDays), r.waterDays < 1)}
        <div class="wide"><span>Arrived</span><b>${r.arrived} (${r.byBus} by truck · ${r.byCar} by car · ${r.onFoot} on foot)</b></div>
        ${row('Bites caught', r.quarantined)}${row('Bites missed', r.slipped, r.slipped > 0)}
        ${row('Outbreaks', r.outbreaks, r.outbreaks > 0)}${row('Dead', r.deaths + (r.froze ? ` (${r.froze} froze)` : '') + (r.starved ? ` (${r.starved} starved)` : ''), r.deaths > 0)}
        ${row('Walked out', r.left)}${row('Heating fuel', Math.round(r.fuel) + ' l', r.cold)}
        ${row('Sick', r.sick + (r.epi ? ` (${r.epi.toLowerCase()})` : ''), r.epi)}${row('Died of disease', r.diseased, r.diseased > 0)}
        ${row('Latrines', r.latrines + (r.filth > 0.5 ? ' · filthy' : r.filth > 0.25 ? ' · dirty' : ''), r.filth > 0.5)}${row('Medicine', Math.round(r.meds), r.meds < 1)}</div>`;
  }
  carHtml(d) {
    if (!d.cars || !d.cars.length) return '';
    return `<h4>Vehicles</h4><ul class="gp-rels">${d.cars.map((v) => `<li><b>${v.name}</b><em>${v.fuel} / ${v.tank} L</em>
      <small>${v.what}${v.crew ? ` · ${v.crew} aboard` : ''}${v.trips ? ` · ${v.trips} run${v.trips > 1 ? 's' : ''}` : ''}</small></li>`).join('')}</ul>`;
  }
  socHtml(d) {
    const so = d.soc; if (!so) return '';
    const rels = so.rels.map((r) => `<li class="rel-${r.word.replace(/ /g, '-')}"><b>${r.name}</b>${r.raider ? ' <i class="gp-role raid">raiders</i>' : ''}<em>${r.word}</em>
      <small>${r.d} m${r.trades ? ` · ${r.trades} trade${r.trades > 1 ? 's' : ''}` : ''}${r.note ? ' · ' + r.note : ''}</small></li>`).join('');
    const evs = so.events.map((e) => `<li><time>${e.ago} ago</time> ${e.txt}</li>`).join('');
    return `${d.helpers ? `<p class="gp-note">${d.helpers} fighters from an allied group are helping.</p>` : ''}
      <h4>Neighbours</h4>${rels ? `<ul class="gp-rels">${rels}</ul>` : '<p class="gp-note">No dealings with other groups yet.</p>'}
      <div class="gp-grid">${'<div><span>Trades</span><b>' + so.trades + '</b></div><div><span>Raids / raided</span><b>' + so.raids + ' / ' + so.raided + '</b></div>'}</div>
      ${evs ? `<h4>Recent</h4><ul class="gp-ev">${evs}</ul>` : ''}`;
  }
  socPeople(d) {
    const so = d.soc; if (!so) return '';
    const stars = (v) => '●'.repeat(Math.max(1, Math.round(v * 3))) + '○'.repeat(3 - Math.max(1, Math.round(v * 3)));
    const who = (p) => `<li><b>${p.name}</b>${p.role ? ` <i class="gp-role">${p.role}</i>` : ''} <span class="gp-stars" title="skill">${stars(p.lvl)}</span>
      <small>${p.job}${p.trait ? ' · ' + p.trait : ''}${p.kin ? ' · ' + p.kin : ''}${p.out ? ' · out' : ''}${p.grieving ? ' · grieving' : ''}</small></li>`;
    const lead = so.leader ? who(so.leader) : '<li class="gp-none">No one in charge</li>';
    const mem = so.members.slice(0, 7).map(who).join('');
    const fallen = so.fallen.map((p) => `<li class="gp-dead">† <b>${p.name}</b>${p.role ? ` (${p.role})` : ''} <small>${p.cause}</small></li>`).join('');
    return `<h4>Who's who${so.raider ? ' <i class="gp-role raid">raiders</i>' : ''}</h4>
      <div class="gp-mood k"><span>Cohesion</span><i><b style="width:${Math.round(so.coh * 100)}%"></b></i><em>${so.coh > 0.7 ? 'close-knit' : so.coh > 0.45 ? 'pulling together' : so.coh > 0.25 ? 'strained' : 'falling apart'}</em></div>
      <ul class="gp-people">${lead}${mem}${fallen}</ul>`;
  }

  selectTool(id) {
    const t = TOOLS.find((x) => x.id === id);
    if (this.g.virus.on && id !== 'inspect' && (id !== 'zombie' || this.g.virus.started)) return;
    if (id !== 'inspect') this.closeGroup();
    this.g.setTool(id);
    if (t.action) return;
    this.toolbar.querySelectorAll('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === id));
    this.hint.querySelector('#hint-text').textContent = matchMedia('(pointer: coarse)').matches ? (t.touch || t.hint) : t.hint;
    this.hint.classList.remove('pop'); void this.hint.offsetWidth; this.hint.classList.add('pop');
    document.body.dataset.tool = id;
  }
  setSpeed(s) {
    this.g.speed = s;
    this.timePanel.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('on', +b.dataset.speed === s));
  }

  /** a message on one of the radio channels: police, fire, army, news, civil, weather */
  radio(ch, text, toast = false, kind = 'info') {
    const g = this.g, h = g.env ? g.env.hour : 12, day = g.climate ? g.climate.day + 1 : 1;
    const ts = `D${day} ${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
    const last = this.rList.firstElementChild;
    if (last && last.dataset.t === text) { const n = +(last.dataset.n || 1) + 1; last.dataset.n = n; last.querySelector('.x').textContent = '×' + n; last.querySelector('time').textContent = ts; }
    else {
      const li = this.el(`<li class="ch-${ch}" data-t=""><time>${ts}</time><em>${CHANNEL[ch] || ch}</em><span></span><b class="x"></b></li>`);
      li.dataset.t = text; li.querySelector('span').textContent = text;
      this.rList.prepend(li);
      while (this.rList.children.length > 60) this.rList.lastElementChild.remove();
    }
    if (this.radioP.classList.contains('collapsed')) { this.unread++; this.rNew.textContent = this.unread > 99 ? '99+' : this.unread; this.rNew.classList.remove('hidden'); }
    this.radioP.classList.remove('blip'); void this.radioP.offsetWidth; this.radioP.classList.add('blip');
    if (toast) this.toast(text, kind, false);
  }

  /** Mark the chosen graphics mode and say what auto picked. */
  showQuality(mode, level) {
    this.settings.querySelectorAll('[data-q]').forEach((x) => x.classList.toggle('on', x.dataset.q === mode));
    const name = { low: 'Low', medium: 'Medium', high: 'High' }[level];
    const note = { low: 'fewer particles, no AO or bloom, lighter shadows', medium: 'reduced particles and shadow detail', high: 'full detail' }[level];
    this.settings.querySelector('#q-note').textContent = mode === 'auto' ? `Auto: running at ${name} (${note})` : note;
    this.settings.querySelector('#o-ao').checked = this.g.post.enabled.ao;
    this.settings.querySelector('#o-bloom').checked = this.g.post.enabled.bloom;
  }

  toast(text, kind = 'info', log = true) {
    if (log && this.rList && this.g.started) this.radio(kind === 'boom' ? 'news' : kind === 'ok' ? 'civil' : 'news', text);
    const icon = kind === 'warn' ? ICONS.warn : kind === 'boom' ? ICONS.boom : kind === 'ok' ? ICONS.check : ICONS.flag;
    const t = this.el(`<div class="toast ${kind}"><i>${icon}</i><span>${text}</span></div>`);
    this.toasts.appendChild(t);
    while (this.toasts.children.length > 4) this.toasts.firstElementChild.remove();
    setTimeout(() => t.classList.add('out'), 3600);
    setTimeout(() => t.remove(), 4200);
  }

  update(dt) {
    const g = this.g;
    this.acc = (this.acc || 0) + dt;
    // tooltip follows the cursor
    const h = g.hover;
    if (g.started && h && h.building && (g.tool === 'inspect' || g.tool === 'demolish')) {
      const b = h.building, integ = b.total ? b.intact / b.total : 0;
      this.tip.classList.remove('hidden');
      this.tip.style.transform = `translate(${g.input.x + 18}px, ${g.input.y + 14}px)`;
      if (this.tipB !== b || this.acc > 0.2) {
        this.tipB = b;
        this.tip.querySelector('b').textContent = b.name;
        this.tip.querySelector('small').textContent = `${b.type} · ${b.ny} floor${b.ny > 1 ? 's' : ''}`;
        const bar = this.tip.querySelector('.bar span');
        bar.style.width = Math.round(integ * 100) + '%';
        bar.style.background = integ > 0.7 ? '#5aa463' : integ > 0.35 ? '#e3a23b' : '#d4513f';
        this.tip.querySelector('em').textContent = `Integrity ${Math.round(integ * 100)}%` + (g.tool === 'demolish' ? ' · click to demolish' : '');
        const sv = g.survival.describe(b);
        this.tip.querySelector('.tip-sv').textContent = (sv.camp ? sv.camp + ' · ' : '') + sv.line;
        const who = this.tip.querySelector('.tip-who'); who.textContent = sv.who; who.style.display = sv.who ? '' : 'none';
        const grp = this.tip.querySelector('.tip-grp'); grp.textContent = sv.grp; grp.style.display = sv.grp ? '' : 'none';
      }
    } else this.tip.classList.add('hidden');

    if (this.acc < 0.2) return;
    this.acc = 0;
    if (!this.op.classList.contains('hidden') && (this.opT = (this.opT || 0) + 1) % 3 === 0) this.renderOutside();
    if (!this.gp.classList.contains('hidden') && (this.gpT = (this.gpT || 0) + 1) % 3 === 0) this.renderGroup();
    // clock
    const hr = g.env.hour, hh = Math.floor(hr), mm = Math.floor((hr - hh) * 60);
    this.clockEl.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    const cl = g.climate, w = cl.weather;
    this.periodEl.textContent = `Day ${cl.day + 1} · ${cl.seasonName.toLowerCase()} · ${Math.round(cl.temp)}°C${w === 'clear' ? '' : ' · ' + w}`;
    this.periodEl.title = `${g.env.label}, ${Math.round(cl.temp)}°C`;
    const night = g.env.state.night > 0.5;
    if (night !== this.wasNight) { this.wasNight = night; this.dnBtn.innerHTML = night ? ICONS.sun : ICONS.moon; document.body.classList.toggle('night', night); }
    if (!this.settings.classList.contains('hidden') && document.activeElement !== this.hourSlider) this.hourSlider.value = hr;
    // stats
    const bs = g.buildings;
    g.destruction = (bs.stats.destroyed / bs.stats.totalPieces) * 100;
    const P = g.peds;
    this.s.pop.textContent = P.humans;
    if (P.zombies || P.dead || g.stats.zombies) {
      this.s.zom.parentNode.style.display = '';
      this.s.zom.textContent = P.zombies;
      const turning = P.count - P.humans - P.zombies - P.dead;
      const lying = turning + P.lurking;
      this.s.turning.textContent = lying ? `${lying} lurking` : '';
      this.s.zom.parentNode.title = `Zombies: ${P.zombies - P.lurking} walking, ${P.lurking} playing dead, ${turning} turning, ${P.dead} destroyed`;
    } else this.s.zom.parentNode.style.display = 'none';
    this.s.panic.textContent = [g.peds.panicking ? `${g.peds.panicking} fleeing` : '', g.peds.hiding ? `${g.peds.hiding} hidden` : ''].filter(Boolean).join(' · ');
    const TC = g.traffic.cars;
    let crashed = 0, left = 0, off = 0;
    for (const c of TC) { if (c.crashed) crashed++; else if (c.abandoned) left++; else if (c.off) off++; }
    this.s.cars.textContent = TC.length - crashed - left;
    this.s.carpanic.textContent = [g.traffic.fleeing ? `${g.traffic.fleeing} fleeing` : '', off ? `${off} off-road` : '', crashed ? `${crashed} crashed` : '', left ? `${left} abandoned` : ''].filter(Boolean).join(' · ');
    const M = g.military;
    if (M.active) {
      this.s.mil.parentNode.style.display = '';
      this.s.mil.textContent = M.alive;
      const kk = (v) => (v >= 10000 ? Math.round(v / 1000) + 'k' : v >= 1000 ? (v / 1000).toFixed(1) + 'k' : Math.round(v));
      this.s.milx.textContent = `${M.sealed}/${M.blocks.length} roads · ${kk(M.ammo)} rds · ${kk(M.camp.fuel + M.trucks.reduce((a, c) => a + (c.alive && !c.abandoned ? c.fuel : 0), 0))} l`;
      this.s.mil.parentNode.title = `Army: ${M.alive} soldiers, ${M.trucks.filter((c) => c.alive && !c.abandoned).length} trucks running, camp stage ${M.camp.stage}/4. Ammunition ${M.ammo} rounds, fuel in camp ${Math.round(M.camp.fuel)} l`;
    } else this.s.mil.parentNode.style.display = 'none';
    const O = g.outside;
    if (O && g.survival.outbreakT >= 0) {
      const ph = O.phase(), n = O.Ir + O.In;
      this.s.out.parentNode.style.display = '';
      this.s.out.textContent = n < 1 ? (O.carriers ? '!' : '0') : n < 1000 ? Math.round(n) : n < 1e6 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + 'k' : (n / 1e6).toFixed(1) + 'M';
      this.s.outx.textContent = O.ended ? 'no help coming' : ph.txt.toLowerCase();
      this.s.out.parentNode.title = `Beyond the cordon: ${ph.txt}. ${Math.round(n)} infected outside, relief ${O.ended ? 'called off' : Math.round(O.aid * 100) + '%'}. Click for details`;
      this.s.out.parentNode.classList.toggle('alarm', ph.k >= 2);
    } else this.s.out.parentNode.style.display = 'none';
    const V = g.virus;
    if (V.on) {
      const d = V.info();
      this.s.vp.textContent = d.points;
      this.s.vx.textContent = d.result ? (d.result === 'win' ? 'won' : 'beaten') : d.vac.on && d.vac.eff > 0.5 ? 'vaccine out' : d.goal ? `${d.goal === 'booster' ? 'update' : 'vaccine'} ${Math.round(d.progress * 100)}%` : 'spreading';
      this.s.vp.parentNode.classList.toggle('alarm', d.progress > 0.6 || (d.vac.on && d.vac.eff > 0.5) || d.stall > 480 * 0.5);
      if (!this.vp.classList.contains('hidden') && (this.vT = (this.vT || 0) + 1) % 3 === 0 && !this.vp.matches(':hover')) this.renderVirus();
    }
    this.s.bld.textContent = bs.list.filter((b) => !b.collapsed).length;
    this.s.dest.textContent = g.destruction.toFixed(1) + '%';
    this.s.meter.style.width = Math.min(100, g.destruction) + '%';
    this.s.dmg.textContent = money(g.stats.damage);
    this.renderMissions();
    // the stats bar grows as the story goes on: tighten it rather than run under the menu
    if ((this.fitT = (this.fitT || 0) + 1) % 30 === 0 && innerWidth > 900) {
      const sp = this.statsPanel, over = () => sp.getBoundingClientRect().right > this.menuPanel.getBoundingClientRect().left - 6;
      if (over()) { if (!sp.classList.contains('tight')) sp.classList.add('tight'); else sp.classList.add('tighter'); }
    }
  }

  renderMissions() {
    const g = this.g;
    const active = [];
    for (const m of MISSIONS) {
      const v = m.get(g);
      if (v >= m.goal && !this.done.has(m.id)) {
        this.done.add(m.id);
        this.toast(`Contract complete: ${m.text}`, 'ok');
        g.audio.tone(660, 0.15, 'triangle', 0.1, 1.5);
        setTimeout(() => g.audio.tone(990, 0.25, 'triangle', 0.1, 1.2), 120);
      }
    }
    for (const m of MISSIONS) { if (active.length < 4 && (!this.done.has(m.id) || active.length < 1 && false)) active.push(m); }
    const shown = MISSIONS.filter((m) => this.done.has(m.id)).slice(-1).concat(active).slice(0, 4);
    const html = shown.map((m) => {
      const v = Math.min(m.goal, m.get(g));
      const done = this.done.has(m.id);
      const pct = Math.min(100, (v / m.goal) * 100);
      const f = m.fmt || ((x) => Math.floor(x));
      return `<li class="${done ? 'done' : ''}"><span class="chk">${done ? ICONS.check : ''}</span>
        <div><p>${m.text}</p><div class="mbar"><span style="width:${pct}%"></span></div><small>${f(v)} / ${f(m.goal)}</small></div></li>`;
    }).join('');
    if (html !== this.lastM) { this.lastM = html; this.mList.innerHTML = html; }
    this.mBadge.textContent = `${this.done.size}/${MISSIONS.length}`;
  }
}
