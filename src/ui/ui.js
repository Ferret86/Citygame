import { TRAITS, TREES, SPECIALS } from '../sim/virus.js';
import { PERKS } from '../sim/meta.js';
import { ICONS } from './icons.js';
import { Evolve } from './evolve.js';
import { SpreadMap, MAP_GLYPH } from './spreadmap.js';
import { MiniMap } from './minimap.js';
import { GLYPH } from './glyphs.js';
import { TOOLS } from '../game.js';
import { JOBS } from '../sim/jobs.js';
import { cityOf, newCitySeed, goToCity, planLine, SIZES } from '../world/cities.js';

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

/** the first run as the virus, one step at a time */
const VSTEPS = [
  { id: 'zero', text: 'Click a street to release patient zero', goal: 1, get: (g) => (g.virus.started ? 1 : 0) },
  { id: 'inf10', text: 'Infect 10 people', goal: 10, get: (g) => g.virus.infections },
  { id: 'evo', text: 'Open Evolve and buy a first mutation', goal: 1, get: (g) => (g.virus.bought ? 1 : 0), when: (g) => g.virus.researchOpen() },
  { id: 'inf100', text: 'Infect 100 people', goal: 100, get: (g) => g.virus.infections },
  { id: 'out', text: 'Get an infected person out of the region', goal: 1, get: (g) => (g.outside && (g.outside.cum >= 1 || g.outside.carriers) ? 1 : 0) },
  { id: 'shelter', text: 'Break into a shelter full of survivors', goal: 1, get: (g) => (g.virus.fallen ? 1 : 0) },
  { id: 'county', text: 'Infect 10,000 people in the county', goal: 10000, get: (g) => (g.outside ? g.outside.ar[0].Z : 0) },
  { id: 'country', text: 'Infect a million across the country', goal: 1e6, get: (g) => (g.outside ? g.outside.ar[1].Z : 0) },
  { id: 'all', text: 'Leave no one alive', goal: 1, get: (g) => (g.virus.result === 'win' ? 1 : 0) },
];

export class UI {
  constructor(game) {
    this.g = game;
    this.root = document.getElementById('hud');
    this.done = new Set(); this.vdone = new Set();
    this.build();
    this.evo = new Evolve(this);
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
      <div class="stat sb" title="Buildings standing"><i class="c-green">${ICONS.building}</i><b id="s-bld">0</b></div>
      <div class="stat sb" title="Destruction"><i class="c-red">${ICONS.boom}</i><b id="s-dest">0%</b>
        <div class="meter"><span id="s-meter"></span></div></div>
      <div class="stat sb" title="Damage caused"><i class="c-orange">${ICONS.money}</i><b id="s-dmg">$0</b></div>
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
      <label class="tog"><input type="checkbox" id="o-ink"><span></span>Ink outlines</label>
      <label class="tog"><input type="checkbox" id="o-ao" checked><span></span>Ambient occlusion</label>
      <label class="tog"><input type="checkbox" id="o-bloom" checked><span></span>Bloom</label>
      <h4>Sound</h4>
      <label class="tog"><input type="checkbox" id="o-score"><span></span>Atmosphere in virus runs</label>
      <h4>Season</h4>
      <div class="seg" id="season-seg"><button data-season="0">Spring</button><button data-season="1">Summer</button><button data-season="2">Autumn</button><button data-season="3">Winter</button></div>
      <h4>Time of day</h4>
      <input type="range" id="o-hour" min="0" max="24" step="0.1">
    </div>`);
    r.appendChild(this.settings);
    const sc = this.settings.querySelector('#o-score'); sc.checked = this.g.audio.scoreOn;
    sc.onchange = () => { this.g.audio.init(); this.g.audio.setScore(sc.checked); };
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
    this.mJobs = this.el(`<button class="m-jobs">${ICONS.target}<span>Jobs</span><b></b></button>`);
    this.missions.querySelector('.m-head').after(this.mJobs);
    this.mJobs.onclick = (e) => { e.stopPropagation(); this.openJobs(); };

    // the job in hand: objective, shots, progress
    this.jobP = this.el(`<div class="panel job-panel hidden"></div>`);
    r.appendChild(this.jobP);
    this.jobP.onclick = (e) => {
      const b = e.target.closest('[data-j]');
      if (!b) { if (e.target.closest('.jp-head')) this.jobP.classList.toggle('mini'); return; }
      this.g.audio.ui();
      if (b.dataset.j === 'restart') this.jobRestart();
      else if (b.dataset.j === 'quit') this.jobQuit();
      else if (b.dataset.j === 'board') this.openJobs();
    };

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
    this.vp = this.el(`<div class="panel grp-panel virus-panel bio hidden"></div>`);
    r.appendChild(this.vp);
    this.vp.addEventListener('pointerdown', () => { this.vpDown = performance.now(); });
    this.vp.onclick = (e) => {
      if (e.target.closest('.gp-x')) { this.closeVirus(); return; }
      if (e.target.closest('[data-evo]')) { this.evo.open(); return; }
      if (e.target.closest('[data-map]')) { this.toggleMap(); return; }
      if (e.target.closest('[data-skip]')) { this.skipping = true; this.setSpeed(4); this.renderVirus(); return; }
      if (e.target.closest('[data-more]')) { this.vMore = !this.vMore; this.renderVirus(); return; }
      if (e.target.closest('[data-surrender]')) {
        if (this.vGiveUp && performance.now() - this.vGiveUp < 10000) { this.vGiveUp = 0; this.g.virus.surrender(); }
        else { this.vGiveUp = performance.now(); this.toast('Click again to end this run and bank its DNA in the strain lab.', 'warn'); }
        this.renderVirus(); return;
      }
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
    // playing the virus: the way into the evolution screen sits where the tools are
    this.evoBtn = this.el(`<button class="tool evo-tool" title="Evolve (V)"><span class="ico">${ICONS.dna}</span><span class="lbl">Evolve</span><b class="evo-badge hidden">0</b><kbd>V</kbd></button>`);
    this.evoBtn.onclick = () => this.toggleEvolve();
    this.toolbar.appendChild(this.evoBtn);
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
    document.getElementById('play').onclick = () => this.sandboxIn();
    this.sandCityBox();
    const jl = document.getElementById('play-jobs');
    if (jl) { jl.innerHTML = `${ICONS.target}<span><b>Demolition jobs</b><small>${JOBS.length} set tasks, scored in stars · ${this.g.jobs.total}/${JOBS.length * 3} ★</small></span>${ICONS.arrow}`; jl.onclick = () => this.sandboxIn('jobs'); }
    document.getElementById('play-virus').onclick = () => { if (this.g.meta.d.n > 0) this.openLab(); else this.start('virus'); };
    for (const i of this.title.querySelectorAll('[data-icon]')) i.innerHTML = ICONS[i.dataset.icon];
    document.getElementById('how').onclick = () => { this.helpEl.classList.add('both'); this.showHelp(true); };
    this.g.meta.onChange(() => { if (this.lab) this.renderLab(); });
    this.helpEl = document.getElementById('help');
    this.helpEl.querySelector('.close').innerHTML = ICONS.close;
    this.helpEl.querySelector('.close').onclick = () => this.showHelp(false);
    this.helpEl.onclick = (e) => { if (e.target === this.helpEl) this.showHelp(false); };
  }

  start(mode, resume) {
    const c = document.getElementById('play-continue'); if (c && !resume) { c.remove(); if (mode === 'virus') this.g.saver.clear(); }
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
      this.vdone.clear(); this.openVirus();
      if (resume) return;
      setTimeout(() => { this.toast(`You are the virus, loose in ${this.g.city.name}. Click a street to release patient zero.`, 'warn'); }, 600);
      return;
    }
    if (mode === 'jobs') { this.openJobs(); return; }
    setTimeout(() => this.toast(`Welcome to ${this.g.city.name}. Pick a tool from the toolbar below.`, 'ok'), 600);
  }
  /** the page is up: go on with what a reload into another city was asked to do */
  boot(then) {
    if (then === 'run') { this.start('virus'); return; }
    if (then === 'sandbox') { this.start(); return; }
    if (then === 'jobs') { this.start('jobs'); return; }
    this.offerContinue(then === 'continue');
  }
  /** the sandbox's city, picked freely on the title screen: any seed, any size */
  sandCityBox() {
    const el = document.getElementById('sand-city'), G = this.g;
    if (!el) return;
    if (!this.sandCity) { this.sandCity = G.city; this.sandSize = G.city.nb; }
    const c = this.sandCity, home = c.seed === 11;
    el.innerHTML = `<span class="sc-l">Sandbox city</span><b>${c.name}</b><small>${planLine(c.plan)}</small>
      <span class="sc-seg">${[8, 10, 12].map((n) => `<button class="${n === this.sandSize ? 'on' : ''}" data-sc-size="${n}" title="${SIZES[n].blocks}">${SIZES[n].name}</button>`).join('')}</span>
      <span class="sc-btns">${home ? '' : '<button data-sc-home>Crumbleton</button>'}<button data-sc-new>Another city</button></span>`;
    el.onclick = (e) => {
      const z = e.target.closest('[data-sc-size]');
      if (z) this.sandSize = +z.dataset.scSize;
      else if (e.target.closest('[data-sc-new]')) this.sandCity = cityOf(newCitySeed([G.city.seed, this.sandCity.seed]));
      else if (e.target.closest('[data-sc-home]')) this.sandCity = cityOf(11);
      else return;
      G.audio.ui(); this.sandCityBox();
    };
  }
  /** start the sandbox in the city picked for it: another city, or another size, needs a fresh page */
  sandboxIn(then) {
    const c = this.sandCity || this.g.city, nb = this.sandSize || this.g.city.nb;
    if (c.seed !== this.g.city.seed || nb !== this.g.city.nb) {
      this.toast(`Building ${c.name}…`, 'ok');
      if (goToCity(c.seed, then || 'sandbox', nb)) return;
      this.toast('This browser cannot switch cities: the sandbox starts here.', 'warn');
    }
    this.start(then);
  }
  /** a run that was left half way: offer it on the title screen */
  async offerContinue(go) {
    const m = await this.g.saver.info();
    if (!m || this.g.started) return;
    const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago'; };
    const num = (n) => (n < 1000 ? Math.round(n) + '' : n < 1e6 ? (n / 1e3).toFixed(1) + 'k' : (n / 1e6).toFixed(1) + 'M');
    const b = this.el(`<button id="play-continue" class="mode-card virus cont"><i class="m-ico">${ICONS.bio}</i><b>Continue the outbreak</b><span>${m.cityName || 'Crumbleton'} · strain ${m.gen} · day ${m.day} · ${num(m.inf)} infected · saved ${ago(m.t)}</span><em>Resume run ${ICONS.arrow}</em></button>`);
    const cards = document.getElementById('play').parentNode;
    cards.insertBefore(b, cards.firstChild);
    b.onclick = async () => {
      b.disabled = true; b.querySelector('em').textContent = 'Loading…';
      // the run was played in another city: build that one first
      if ((m.city || 11) !== this.g.city.seed || (m.nb || 8) !== this.g.city.nb) {
        if (goToCity(m.city || 11, 'continue', m.nb || 8)) return;
        b.disabled = false; b.querySelector('em').textContent = 'Cannot load here'; this.toast('This browser cannot switch cities: the saved run is in another one.', 'bad'); return;
      }
      try {
        this.start('virus', true);
        await this.g.saver.load();
        this.resumed();
      } catch (e) {
        console.warn('resume failed', e);
        this.g.saver.clear(); this.g.rebuild(true); this.g.virus.enable(true); this.virusRetry();
        this.toast('That saved run could not be loaded. A new run is starting.', 'warn');
      }
    };
    if (go) b.click();
  }
  /** after a run has been loaded: the HUD follows what was loaded */
  resumed() {
    const V = this.g.virus;
    document.body.classList.toggle('v-started', V.started);
    this.selectTool(V.started ? 'inspect' : 'zombie');
    this.setSpeed(1); this.openVirus();
    this.toast(`Run resumed: day ${Math.floor(V.t / 480) + 1}.`, 'ok');
    if (V.event) this.virusEvent();
  }
  /** something happened in the city: the strain has a choice to make */
  virusEvent() {
    const V = this.g.virus, e = V.eventDef(); if (!e) return;
    if (this.evCard) this.evCard.remove();
    this.evo.close(); if (this.smap) this.smap.close();
    this.g.audio.sting(e.follow ? 'consequence' : e.rare ? 'rare' : 'event');
    const opts = V.eventOpts();
    const card = this.el(`<div class="v-event bio"><div class="ve-card bio-frame">
      <div class="ve-top"><i class="ve-art">${GLYPH[e.glyph] || ICONS.bio}</i><div><small>${e.follow ? "Consequence" : e.rare ? "Rare incident" : "Incident"} · day ${Math.floor(V.t / 480) + 1} · simulation paused</small><h2>${e.title}</h2></div></div>
      <p class="ve-text">${e.text}</p>
      <div class="ve-opts">${opts.map((o, i) => `<button class="ve-opt" data-opt="${i}" ${o.need && V.points < o.need ? 'disabled' : ''}><span><b>${o.label}</b><small>${o.eff}</small></span>${o.need ? `<em>${o.need} pts</em>` : o.pts > 0 ? `<em class="gain">+${o.pts}</em>` : ''}</button>`).join('')}</div>
      <p class="ve-foot">You have ${V.points} point${V.points === 1 ? '' : 's'}. Unanswered, the last choice is taken.</p></div></div>`);
    document.body.appendChild(card); this.evCard = card;
    const resume = this.g.speed; if (resume) this.setSpeed(0);
    this.g.audio.tone(140, 0.35, 'sawtooth', 0.05, 1.4);
    card.onclick = (ev) => {
      const b = ev.target.closest('[data-opt]'); if (!b || b.disabled) return;
      if (!V.choose(+b.dataset.opt)) return;
      card.remove(); this.evCard = null;
      if (resume && this.g.speed === 0) this.setSpeed(resume);
      this.g.audio.ui(); this.renderVirus();
    };
  }
  toggleMap() { if (!this.smap) this.smap = new SpreadMap(this); this.smap.toggle(); }
  toggleEvolve() { if (this.evo.isOpen) this.evo.close(); else if (this.g.virus.on) this.evo.open(); }
  showHelp(on) { this.helpEl.classList.toggle('show', on); if (!on) setTimeout(() => this.helpEl.classList.remove('both'), 300); }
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
    if (this.evo && this.evo.isOpen) this.evo.render();
    if (this.vp.classList.contains('hidden')) return;
    const V = this.g.virus, d = V.info(), O = this.g.outside;
    const row = (k, v, bad) => `<div class="${bad ? 'bad' : ''}"><span>${k}</span><b>${v}</b></div>`;
    const num = (n) => (n < 1 ? '0' : n < 1000 ? Math.round(n) + '' : n < 1e6 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + 'k' : (n / 1e6).toFixed(1) + 'M');
    const who = { none: 'The army has no lab yet.', lab: `Researched in the army camp's field lab by ${d.lab} virologists.`, fled: `The camp fell. ${d.fled.length} researcher${d.fled.length === 1 ? '' : 's'} carry on in hiding: ${d.fled.join(', ')}.`, lost: 'No researchers are left.' }[d.research];
    const vx = d.vac;
    // ---- the next step, and what it means
    const steps = VSTEPS.filter((s) => !s.when || s.when(this.g)), step = steps.find((s) => !this.vdone.has(s.id));
    const tip = this.virusTip(d);
    const goal = d.result ? `<div class="vc-result ${d.result}"><b>${d.result === 'win' ? 'The virus has won.' : 'The virus has been beaten.'}</b> ${d.reason}</div>`
      : `<div class="vc-goal">${step ? `<div class="vc-step"><small>Objective ${String(steps.filter((s) => this.vdone.has(s.id)).length + 1).padStart(2, '0')} / ${String(steps.length).padStart(2, '0')}</small><p>${step.text}</p>${step.goal > 1 ? `<div class="mbar"><span style="width:${Math.min(100, (step.get(this.g) / step.goal) * 100)}%"></span></div>` : ''}</div>` : ''}
        ${tip ? `<p class="vc-tip"><i>${ICONS.target}</i><span>${tip}</span></p>` : ''}</div>`;
    // ---- evolve
    const can = TRAITS.filter((t) => V.canBuy(t)).length;
    const evolve = !V.researchOpen() ? `<button class="vc-evolve locked" data-evo><i>${ICONS.lock}</i><span><b>Evolve</b><small>Research opens after this first run</small></span></button>` : `<button class="vc-evolve ${can ? 'hot' : ''}" data-evo><i>${GLYPH.genome}</i><span><b>Evolve</b><small>${can ? `${can} mutation${can === 1 ? '' : 's'} you can afford` : d.result ? 'see what the virus became' : 'more points come with every infection'}</small></span><em><b>${d.points}</b>point${d.points === 1 ? '' : 's'}</em></button>`;
    // ---- the race
    const vPct = Math.round((vx.on && !d.goal ? 1 : d.progress) * 100);
    const vWord = !vx.on ? (d.research === 'none' ? 'not started' : vPct + '% ready') : vx.eff > 0.5 ? 'protecting people' : d.goal === 'booster' ? `update ${Math.round(d.progress * 100)}%` : 'beaten';
    const vLine = !vx.on ? who : vx.eff > 0.5 ? 'The vaccinated cannot be infected, only killed. An antigenic shift gets the virus past it.' : d.goal === 'booster' ? `The virus got past it. They are working on an update. ${who}` : 'The virus got past it for good.';
    const total = 38500000 + 262000 + 1200, lv = V.zero ? d.living : { city: V.cityLiving(), out: O ? O.living() : 0 }, left = (lv.city + lv.out) / total;
    const bars = `<div class="vc-bar vac ${vx.on && vx.eff > 0.5 ? 'bad' : ''}"><div><i>${ICONS.syringe}</i><b>Vaccine</b><em>${vWord}</em></div><span><s style="width:${vPct}%"></s></span><p>${vLine}</p></div>
      <div class="vc-bar hum"><div><i>${ICONS.people}</i><b>People alive</b><em>${num(lv.city + lv.out)}</em></div><span><s style="width:${Math.max(0, Math.min(100, left * 100))}%"></s></span><p>${lv.city.toLocaleString('en')} in the region, ${num(lv.out)} beyond it.${d.stand ? ' Last stand: nothing reaches the city any more.' : ''}</p></div>
      <button class="vc-map" data-map><i>${MAP_GLYPH}</i><span><b>Spread map</b><small>${O && O.ar[1].t0 >= 0 ? 'the country is infected' : O && O.ar[0].t0 >= 0 ? 'the county is infected' : 'county and country, live'}</small></span><kbd>M</kbd></button>`;
    // ---- what the points can do besides mutations
    const act = (key, icon, title, txt, cost, ok) => `<button class="vc-act" ${key} ${ok ? '' : 'disabled'}><i>${GLYPH[icon]}</i><span><b>${title}</b><small>${txt}</small></span><em>${cost}</em></button>`;
    const acts = [];
    if (!d.result && V.started) acts.push(act('data-seed', 'seed', 'New carrier', 'Release another infected person on any street.', V.seedCost ? V.seedCost + ' pts' : 'free', d.points >= V.seedCost));
    if (!d.result && vx.on) acts.push(act('data-shift', 'antigen', 'Antigenic shift', vx.eff > 0.5 ? 'Get past the vaccine until they update it.' : 'The vaccine does not protect right now.', d.shiftCost + ' pts', d.canShift));
    if (!d.result && d.hordeOk) acts.push(act('data-horde', 'horde', 'Call a horde', `Draw ${d.hordeSize} of the dead in from the county towards the survivors.`, d.hordeCost + ' pts', d.canHorde));
    // nothing to watch: the bitten are hiding their wounds and nobody has turned yet
    const P = this.g.peds, quietNow = V.started && !d.result && P.zombies === 0 && P.bitten > 0;
    const quiet = quietNow ? `<div class="vc-quiet"><p><b>Quiet for now.</b> ${P.bitten} bitten ${P.bitten === 1 ? 'is' : 'are'} hiding the wound. ${P.bitten === 1 ? 'It turns' : 'They turn'} within hours, and then it starts.</p>
      <button data-skip ${this.skipping ? 'disabled' : ''}>${this.skipping ? 'Skipping ahead…' : `Skip ahead ${ICONS.faster}`}</button></div>` : '';
    const stall = d.stall > 480 * 0.5 && !d.result ? `<p class="v-stall">No new infection for ${Math.floor(d.stall / 20)} hours. After 36 the outbreak has burnt out and the run is over.</p>` : '';
    // ---- for those who want the numbers
    const specs = d.specials.map((n, k) => (n ? `${n} ${SPECIALS[k].name}${n > 1 ? 's' : ''}` : '')).filter(Boolean).join(', ');
    const more = this.vMore ? `<div class="vc-more">
        <div class="gp-grid">${row('Infected here', d.infections.toLocaleString('en'))}${row('Points earned', d.earned)}${row('County infected', Math.round(d.county).toLocaleString('en'))}${row('Air strikes', d.strikes, d.bombing)}
        ${row('Mutations', d.owned.size)}${row('Hordes called', V.hordes || 0)}</div>
        ${specs ? `<p class="gp-note">Special infected about: ${specs}</p>` : ''}
        ${d.floor > 0 ? '<p class="gp-note">A few always hold out somewhere: without Nowhere to hide (strain lab) the virus cannot finish them.</p>' : ''}
        ${d.log.length ? `<h4>Recent</h4><ul class="gp-ev">${d.log.map((e) => `<li>${e.txt}</li>`).join('')}</ul>` : ''}
        ${!d.result && V.zero ? `<button class="v-giveup" data-surrender>${this.vGiveUp && performance.now() - this.vGiveUp < 10000 ? 'Really end the run?' : 'End the run and bank its DNA'}</button>` : ''}</div>` : '';
    const vhtml = `<div class="gp-head"><b>Outbreak</b><button class="gp-x" title="Close (Esc)">×</button></div>
      ${goal}${quiet}${stall}${evolve}${bars}
      ${acts.length ? `<div class="vc-acts">${acts.join('')}</div>` : ''}
      <button class="vc-toggle" data-more>${this.vMore ? 'Fewer details' : 'More details'}</button>${more}`;
    // unchanged numbers leave the card alone, so a button under the pointer stays the same button
    if (vhtml !== this.vhtml) { this.vhtml = vhtml; this.vp.innerHTML = vhtml; }
  }
  /** one plain sentence on what matters right now */
  virusTip(d) {
    const V = this.g.virus, O = this.g.outside, vx = d.vac;
    if (!V.started) return 'Pick a busy street: the more people around, the faster it spreads.';
    if (!V.researchOpen() && d.infections < 40) return 'This first strain is raw: no mutations yet. See how far it gets. When the run ends, the strain lab opens.';
    if (d.stall > 480 * 0.5) return 'Release a new carrier somewhere busy, or call a horde, before the outbreak burns out.';
    if (d.infections < 10) return 'Every new infection earns a mutation point. Keep the time running and watch.';
    if (V.bought === 0 && TRAITS.some((t) => V.canBuy(t))) return 'You have points to spend. Open Evolve and pick a first mutation.';
    if (vx.on && vx.eff > 0.5) return 'The vaccine is out. Buy an antigenic shift so the virus can infect the vaccinated again.';
    if (d.goal === 'vaccine' && d.progress > 0.5) return 'The vaccine is more than half done. Resistance mutations slow the lab down; overrunning the army camp stops it.';
    if (O && O.cum < 1 && d.infections > 60) return 'Nobody infected has left the region yet. Beyond the cordon mutations help carriers slip out.';
    if (d.floor > 0 && O && O.ar[1].Z > O.ar[1].N * 0.5) return 'A few people always hold out. Only Nowhere to hide, from the strain lab, can finish them: this run is about earning DNA.';
    if (d.research === 'lab' && !vx.on) return 'The army is researching a vaccine. Spread as far as you can before it is ready.';
    return '';
  }
  virusEnd(result, reason) {
    const V = this.g.virus, dna = V.banked || { parts: [], total: 0 }, first = this.g.meta.d.n === 1;
    this.evo.close(); this.g.saver.clear();
    const recap = this.recap({ hist: V.hist, marks: V.marks, reach: V.reach(), best: V.prevBest });
    this.g.audio.sting(result === 'win' ? 'win' : 'lose');
    if (V.prevBest && V.reach() > V.prevBest.reach) setTimeout(() => this.g.audio.sting('record'), 2200);
    const card = this.el(`<div class="v-end bio ${result}"><div class="v-card bio-frame ${recap ? 'recap' : ''}"><div class="v-main">
      <small class="v-code">${result === 'win' ? 'Extinction event' : 'Outbreak contained'} · day ${Math.floor(V.t / 480) + 1}</small>
      <h2>${result === 'win' ? 'The virus wins' : 'The virus is beaten'}</h2><p>${reason}</p>
      <div class="v-dna"><h4>DNA recovered</h4>${dna.parts.map(([k, v]) => `<div><span>${k}</span><b>+${v}</b></div>`).join('')}<div class="tot"><span>Banked</span><b>${dna.total} DNA</b></div></div>
      ${first ? `<div class="v-unlock"><i>${ICONS.flask}</i><div><b>Research unlocked</b><span>The strain lab is open. Spend DNA on permanent upgrades, and from the next run on, evolve mutations during the outbreak.</span></div></div>` : ''}
      <div class="v-btns"><button class="v-watch">Keep watching</button><button class="v-again">${first ? 'Enter the strain lab' : 'To the strain lab'} ${ICONS.arrow}</button></div></div>${recap}</div></div>`);
    this.root.appendChild(card);
    this.recapHover(card);
    card.querySelector('.v-watch').onclick = () => card.remove();
    card.querySelector('.v-again').onclick = () => { card.remove(); this.openLab(); };
  }

  /** the run told as a curve: how far the strain reached each day, the moments on the way, and the best run before it */
  recap(V) {
    const H = V.hist || [], best = V.best;
    if (H.length < 2) return '';
    const fmt = (n) => (n < 1000 ? Math.round(n) + '' : n < 1e6 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + 'k' : (n / 1e6).toFixed(n < 1e7 ? 2 : 1) + 'M');
    const B = best && best.curve && best.curve.length > 1 ? best.curve : null;
    const W = 400, Ht = 170, L = 38, R = 10, T = 10, Bm = 24, pw = W - L - R, ph = Ht - T - Bm;
    const days = Math.max(1, H[H.length - 1][0], B ? B[B.length - 1][0] : 0);
    const top = Math.max(10, ...H.map((p) => p[1]), ...(B ? B.map((p) => p[1]) : [0]));
    const ymax = Math.ceil(Math.log10(top));
    const X = (d) => L + (d / days) * pw, Y = (n) => T + ph - (Math.log10(Math.max(1, n)) / ymax) * ph;
    const path = (c) => c.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
    // the value on the drawn line: between two points it runs straight (in log space, as drawn)
    const at = (c, d) => {
      if (!c.length || d < c[0][0]) return 0;
      for (let i = 1; i < c.length; i++) if (c[i][0] >= d) { const [x0, y0] = c[i - 1], [x1, y1] = c[i], f = x1 > x0 ? (d - x0) / (x1 - x0) : 1, l0 = Math.log10(Math.max(1, y0)), l1 = Math.log10(Math.max(1, y1)); return Math.round(10 ** (l0 + (l1 - l0) * f)); }
      return c[c.length - 1][1];
    };
    const tick = (k) => ['1', '10', '100', '1k', '10k', '100k', '1M', '10M', '100M'][k] || '1e' + k;
    const step = ymax > 6 ? 2 : 1;
    let grid = '';
    for (let k = 0; k <= ymax; k += step) grid += `<line x1="${L}" x2="${W - R}" y1="${Y(10 ** k)}" y2="${Y(10 ** k)}" class="rc-grid"/><text x="${L - 6}" y="${Y(10 ** k) + 3.5}" class="rc-ax" text-anchor="end">${tick(k)}</text>`;
    const dstep = days > 60 ? 20 : days > 24 ? 10 : days > 10 ? 5 : days > 4 ? 2 : 1;
    // days counted as the rest of the game counts them: the first day is day 1
    for (let d = 0; d <= days + 0.01; d += dstep) grid += `<text x="${X(d)}" y="${Ht - 8}" class="rc-ax" text-anchor="${d === 0 ? 'start' : 'middle'}">${d === 0 ? 'day 1' : d + 1}</text>`;
    // the moments: key turns as dots on the curve, mutations as ticks along the bottom
    const M = (V.marks || []).filter((m) => m.kind !== 'mut');
    const dots = M.map((m) => { const d = m.t / 480, n = at(H, d); return `<g class="rc-m ${m.kind}"><circle cx="${X(d).toFixed(1)}" cy="${Y(n).toFixed(1)}" r="4"/><circle class="hit" cx="${X(d).toFixed(1)}" cy="${Y(n).toFixed(1)}" r="10"><title>Day ${(d + 1) | 0}: ${m.txt}</title></circle></g>`; }).join('');
    const muts = (V.marks || []).filter((m) => m.kind === 'mut').map((m) => `<line class="rc-mut" x1="${X(m.t / 480).toFixed(1)}" x2="${X(m.t / 480).toFixed(1)}" y1="${T + ph}" y2="${T + ph - 6}"><title>Day ${((m.t / 480) + 1) | 0}: evolved ${m.txt}</title></line>`).join('');
    const svg = `<svg class="rc-svg" viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Infected over time, this run${B ? ' and the best run before it' : ''}">
      ${grid}${B ? `<path d="${path(B)}" class="rc-best"/>` : ''}<path d="${path(H)}" class="rc-run"/>${muts}${dots}
      <line class="rc-cross" y1="${T}" y2="${T + ph}" x1="0" x2="0"/></svg>`;
    // how it compares
    const reach = V.reach, end = H[H.length - 1][0];
    let cmp;
    if (V.past) cmp = !best ? `<b>${fmt(reach)}</b> reached. <em class="rc-rec">Your best run</em>` : `<b>${fmt(reach)}</b> reached. Your best run got to ${fmt(best.reach)} in ${best.days} days${B ? `; at the same point it had ${fmt(at(B, end))}` : ''}.`;
    else if (!best) cmp = `<b>${fmt(reach)}</b> reached. This is the run to beat next time.`;
    else if (reach > best.reach) cmp = `<em class="rc-rec">New record</em> <b>${fmt(reach)}</b> reached, ${fmt(reach - best.reach)} more than your best run (${fmt(best.reach)} in ${best.days} days).`;
    else { const same = B ? at(B, end) : 0; cmp = `<b>${fmt(reach)}</b> reached. Your best run got to ${fmt(best.reach)}${B && same ? `; at the same point it had ${fmt(same)}` : ''}.`; }
    const list = M.slice(-8).map((m) => `<li class="${m.kind}"><span>Day ${((m.t / 480) + 1) | 0}</span>${m.txt}</li>`).join('');
    const nm = (V.marks || []).filter((m) => m.kind === 'mut').length;
    this.recapData = { H, B, X, days, L, pw, fmt, at };
    return `<div class="v-recap"><h4>${V.title || 'How the strain spread'}</h4>
      <div class="rc-legend"><span class="run">This run</span>${B ? `<span class="best">${V.past ? 'Best run' : 'Best run before'}</span>` : ''}<span class="tick">Mutation evolved${nm ? ` (${nm})` : ''}</span></div>
      <div class="rc-plot">${svg}<div class="rc-tip"></div></div>
      <p class="rc-cmp">${cmp}</p>
      ${list ? `<ol class="rc-list">${list}</ol>` : ''}</div>`;
  }
  /** a crosshair over the curve: the day, this run and the best run on that day */
  recapHover(card) {
    const plot = card.querySelector('.rc-plot'), D = this.recapData;
    if (!plot || !D) return;
    const svg = plot.querySelector('svg'), cross = svg.querySelector('.rc-cross'), tip = plot.querySelector('.rc-tip');
    plot.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect(), vx = ((e.clientX - r.left) / r.width) * 400;
      const d = Math.max(0, Math.min(D.days, ((vx - D.L) / D.pw) * D.days));
      cross.setAttribute('x1', D.X(d)); cross.setAttribute('x2', D.X(d)); cross.style.opacity = 1;
      tip.innerHTML = `<b>Day ${(d + 1) | 0}</b><span class="run">This run <i>${d <= D.H[D.H.length - 1][0] ? D.fmt(D.at(D.H, d)) : '—'}</i></span>${D.B ? `<span class="best">Best before <i>${d <= D.B[D.B.length - 1][0] ? D.fmt(D.at(D.B, d)) : '—'}</i></span>` : ''}`;
      const px = e.clientX - plot.getBoundingClientRect().left;
      tip.style.left = Math.min(px + 12, plot.clientWidth - 140) + 'px'; tip.style.opacity = 1;
    });
    plot.addEventListener('pointerleave', () => { cross.style.opacity = 0; tip.style.opacity = 0; });
  }

  // ------------------------------------------------------------ the strain lab (carries over between runs)
  openLab() {
    this.g.audio.init(); this.g.audio.ui();
    if (!this.lab) {
      this.lab = this.el(`<div class="v-lab bio"></div>`);
      document.body.appendChild(this.lab);
      this.lab.onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-runi]')) { e.preventDefault(); e.target.click(); } };
      this.lab.onclick = (e) => {
        const p = e.target.closest('[data-perk]');
        if (p && this.g.meta.buy(p.dataset.perk)) { this.g.audio.ui(); this.renderLab(); return; }
        const lt = e.target.closest('[data-ltab]');
        if (lt) { this.labTab = lt.dataset.ltab; this.renderLab(); return; }
        const ri = e.target.closest('[data-runi]');
        if (ri) { this.labRun = +ri.dataset.runi; this.g.audio.ui(); this.renderLab(); return; }
        if (e.target.closest('[data-run]')) { this.closeLab(); this.runIn(); return; }
        if (e.target.closest('[data-city-new]')) { this.nextCity = cityOf(newCitySeed([this.g.city.seed, this.nextCity && this.nextCity.seed])); this.g.audio.ui(); this.renderLab(); return; }
        { const z = e.target.closest('[data-city-size]'); if (z) { this.nextSize = +z.dataset.citySize; this.g.audio.ui(); this.renderLab(); return; } }
        if (e.target.closest('[data-city-keep]')) { this.nextCity = this.g.city; this.g.audio.ui(); this.renderLab(); return; }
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
    const GROUPS = {
      'Head start': { glyph: 'start', icon: 'play', blurb: 'Start every run stronger: more points, spare carriers, a second chance.' },
      'Cheaper trees': { glyph: 'discount', icon: 'money', blurb: 'Mutations of one branch cost less in every run.' },
      'Deep genome': { glyph: 'genome', icon: 'dna', blurb: 'Open the strongest mutations of each branch, and the one the virus needs to win.' },
      'Innate mutations': { glyph: 'blood', icon: 'zombie', blurb: 'The virus is born with these: no points needed in the run.' },
      'Blueprints': { glyph: 's1', icon: 'star', blurb: 'New special infected you can evolve during a run.' },
      Cities: { glyph: 'county', icon: 'building', blurb: 'Bigger cities for your runs: more blocks, more people, more to infect.' },
      'The army': { glyph: 'redtape', icon: 'shield', blurb: 'Make the army slower and weaker.' },
      History: { glyph: 'history', icon: 'clock', blurb: 'What your earlier runs achieved.' },
    };
    const names = Object.keys(GROUPS).filter((g) => g === 'History' || PERKS.some((p) => p.group === g));
    const tab = this.labTab && names.includes(this.labTab) ? this.labTab : names[0];
    const nav = names.map((g) => {
      const list = PERKS.filter((p) => p.group === g), can = list.filter((p) => M.canBuy(p)).length;
      const own = list.reduce((n, p) => n + M.lvl(p.id), 0), all = list.reduce((n, p) => n + p.max, 0);
      return `<button class="evo-tree ${g === tab ? 'on' : ''}" data-ltab="${g}" style="--c:#a6e22e"><i>${GLYPH[GROUPS[g].glyph]}</i><span><b>${g}</b><small>${g === 'History' ? '' : `<u style="width:${all ? (own / all) * 100 : 0}%"></u>`}</small></span><code>${g === 'History' ? d.n : `${own}/${all}`}</code>${can ? `<em>${can}</em>` : ''}</button>`;
    }).join('');
    // the next thing the archive opens
    const shut = PERKS.filter((p) => !M.open(p)).sort((a, b) => a.need - b.need);
    const next = shut[0];
    const where = { account: 'Saved to your account', browser: 'Saved in this browser', memory: 'Not saved: this browser blocks storage' }[M.where];
    const prog = next ? `<div class="l-next"><div><span>Archive: <b>${d.total}</b> DNA earned in all runs · ${where}</span><span>next unlock at <b>${next.need}</b>: ${shut.filter((p) => p.need === next.need).map((p) => p.name).join(', ')}</span></div><i><s style="width:${Math.min(100, (d.total / next.need) * 100)}%"></s></i></div>`
      : `<div class="l-next"><div><span>Archive: <b>${d.total}</b> DNA earned. Everything is open · ${where}</span></div></div>`;
    const date = (t) => new Date(t).toLocaleDateString('en', { month: 'short', day: 'numeric' });
    const pc = (f) => (f <= 0 ? '0%' : f < 0.001 ? '<0.1%' : (f * 100).toFixed(f < 0.1 ? 1 : 0) + '%');
    let body;
    if (tab === 'History') {
      // a run with its curve kept can be opened again: its recap, against the best run
      const sel = Math.min(this.labRun || 0, d.runs.length - 1), R = d.runs[sel];
      let rc = '';
      if (R && R.curve && R.curve.length > 1) {
        const B = d.bestRun, own = B && B.t === R.t;
        rc = this.recap({ hist: R.curve, marks: R.marks, reach: R.reach, best: own ? null : B, past: true, title: `${R.city || 'Crumbleton'} · ${date(R.t)} · ${R.result === 'win' ? 'won' : 'beaten'} on day ${Math.ceil(R.days) || 1}` });
      } else if (R) rc = '<p class="l-note">This run was played before the archive kept its curve.</p>';
      body = d.runs.length ? `<table class="l-runs"><tr><th></th><th>City</th><th>Result</th><th>Days</th><th>Infected here</th><th>Country</th><th>DNA</th></tr>${d.runs.map((r, i) => `<tr class="${r.result} ${i === sel ? 'sel' : ''} ${r.curve && r.curve.length > 1 ? 'can' : ''}" data-runi="${i}" tabindex="0"><td>${date(r.t)}</td><td>${r.city || 'Crumbleton'}</td><td>${r.result === 'win' ? 'Won' : 'Beaten'}</td><td>${r.days}</td><td>${r.inf}</td><td>${pc(r.country)}</td><td>+${r.dna}</td></tr>`).join('')}</table>${rc}`
        : '<p class="l-note">No runs yet. Every run ends with DNA, win or lose: the further the virus gets, the more.</p>';
    } else {
      body = `<div class="l-perks">${PERKS.filter((p) => p.group === tab).map((p) => {
        const l = M.lvl(p.id), c = M.nextCost(p), can = M.canBuy(p), max = l >= p.max, open = M.open(p);
        const pips = p.max > 1 ? `<span class="pips">${Array.from({ length: p.max }, (_, k) => `<i class="${k < l ? 'on' : ''}"></i>`).join('')}</span>` : '';
        const foot = max ? `<span class="l-own">${ICONS.check} ${p.max > 1 ? 'All levels' : 'Owned'}</span>`
          : !open ? `<span class="l-shut">${ICONS.lock} Opens at ${p.need} DNA earned <i><s style="width:${Math.min(100, (d.total / p.need) * 100)}%"></s></i></span>`
            : `<button class="l-buy ${can ? 'can' : ''}" ${can ? `data-perk="${p.id}"` : 'disabled'}>${can ? `Buy${p.max > 1 ? ` level ${l + 1}` : ''} · ${c} DNA` : `${c} DNA · ${c - d.dna} more needed`}</button>`;
        return `<div class="l-perk ${max ? 'own' : !open ? 'shut' : can ? 'can' : ''}"><div class="l-top"><i class="l-art">${GLYPH[p.id] || (p.group === 'Cities' && GLYPH.county) || GLYPH.genome}</i><b>${p.name}${pips}</b></div><p>${p.desc}</p>${foot}</div>`;
      }).join('')}</div>`;
    }
    const inRun = this.g.virus.on && !this.g.virus.result && this.g.started;
    const bought = PERKS.reduce((n, p) => n + M.lvl(p.id), 0);
    const how = bought ? '' : `<ol class="l-how"><li><i>${ICONS.play}</i><b>Play a run</b><span>Infect the city and beyond. You will lose the first runs: that is expected.</span></li>
      <li><i>${ICONS.dna}</i><b>Earn DNA</b><span>Every run pays DNA, win or lose. The further the virus gets, the more.</span></li>
      <li><i>${ICONS.flask}</i><b>Buy perks here</b><span>They last for every later run. Strong ones open as your archive grows.</span></li></ol>`;
    this.lab.innerHTML = `<div class="l-card bio-frame">
      <header class="evo-head"><div class="evo-title"><i class="bio-mark">${ICONS.flask}</i><div><small>Archive · ${d.n} run${d.n === 1 ? '' : 's'} · ${d.wins} won</small><h2>Strain lab</h2></div></div>
        <p class="evo-paused">Permanent upgrades, bought with DNA from earlier runs</p>
        <div class="evo-pts"><small>DNA</small><b>${d.dna}</b></div></header>
      ${how}${prog}
      <div class="l-main"><nav class="evo-side">${nav}</nav>
        <section class="l-body"><p class="evo-blurb">${GROUPS[tab].blurb}</p>${body}</section></div>
      <div class="l-foot">${this.cityCard()}<button class="l-wipe" data-wipe>${this.wipeT && performance.now() - this.wipeT < 4000 ? 'Really wipe?' : 'Wipe archive'}</button>
        ${inRun ? '<button class="l-back" data-close>Back to the run</button>' : this.g.started ? '<button class="l-back" data-close>Keep watching</button>' : '<button class="l-back" data-close>Back</button>'}
        <button class="l-run" data-run>${inRun ? 'Abandon and start a new run' : 'Start a run'} ${ICONS.arrow}</button></div></div>`;
    if (tab === 'History') this.recapHover(this.lab);
  }
  /** the city the next run is played in: a new one each time, unless the player keeps this one */
  cityCard() {
    const G = this.g;
    if (!this.nextCity) this.nextCity = G.meta.d.n > 0 ? cityOf(newCitySeed([G.city.seed])) : G.city;
    const c = this.nextCity, same = c.seed === G.city.seed;
    // the sizes the archive has opened (the perk 'Bigger cities')
    const open = [8, 10, 12].slice(0, 1 + G.meta.lvl('bigcity'));
    if (!open.includes(this.nextSize)) this.nextSize = open.includes(G.city.nb) ? G.city.nb : 8;
    const sizes = open.length > 1 ? `<span class="l-size">${open.map((n) => `<button class="${n === this.nextSize ? 'on' : ''}" data-city-size="${n}" title="${SIZES[n].blocks}">${SIZES[n].name}</button>`).join('')}</span>` : '';
    return `<div class="l-city"><i>${ICONS.building}</i><div><small>Next run in · ${SIZES[this.nextSize].name.toLowerCase()} · ${SIZES[this.nextSize].blocks}</small><b>${c.name}</b><em class="l-city-tr">${planLine(c.plan)}</em></div>
      <div class="l-city-btns">${sizes}<button data-city-new>Another city</button>${same ? '' : `<button data-city-keep>Stay in ${G.city.name}</button>`}</div></div>`;
  }
  /** start the next run in the city chosen for it: another city needs a fresh page */
  runIn() {
    const c = this.nextCity || this.g.city;
    this.nextCity = null;
    const nb = this.nextSize || this.g.city.nb;
    if (c.seed !== this.g.city.seed || nb !== this.g.city.nb) {
      if (this.g.started && this.g.virus.on && this.g.virus.started && !this.g.virus.result) this.g.saver.clear(); // the abandoned run
      this.toast(`Building ${c.name}…`, 'ok');
      if (goToCity(c.seed, 'run', nb)) return;
      this.toast('This browser cannot switch cities: the run starts here again.', 'warn');
    }
    this.newRun();
  }
  /** a fresh run as the virus, with the archive's perks */
  newRun() {
    const G = this.g;
    if (!G.started) { this.start('virus'); return; }
    for (const e of this.root.querySelectorAll('.v-end')) e.remove();
    G.rebuild(); G.virus.enable(true); G.saver.clear();
    document.body.classList.add('virus-mode'); document.body.classList.remove('v-started');
    this.s.vp.parentNode.style.display = '';
    this.selectTool('zombie'); this.vdone.clear(); this.evo.close(); this.openVirus();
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
    if (this.g.jobs.active && id !== 'rebuild' && !this.g.jobs.allows(id)) { this.toast('That tool is not part of this job', 'warn'); return; }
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
    if (!this.mmap && g.terrain) this.mmap = new MiniMap(this);
    if (this.mmap) this.mmap.update(dt);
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
      for (const st of VSTEPS) if (!this.vdone.has(st.id) && (!st.when || st.when(g)) && st.get(g) >= st.goal) {
        this.vdone.add(st.id);
        if (st.id !== 'zero' && st.id !== 'all') { this.toast(`Step done: ${st.text}`, 'ok'); g.audio.tone(660, 0.15, 'triangle', 0.1, 1.5); }
      }
      const can = d.result ? 0 : TRAITS.reduce((n, t) => n + (V.canBuy(t) ? 1 : 0), 0);
      const lk = !V.researchOpen(); if (lk !== this.evoLk) { this.evoLk = lk; this.evoBtn.classList.toggle('locked', lk); this.evoBtn.querySelector('.ico').innerHTML = lk ? ICONS.lock : ICONS.dna; }
      if (can !== this.evoCan) { this.evoCan = can; const b = this.evoBtn.querySelector('.evo-badge'); b.textContent = can; b.classList.toggle('hidden', !can); this.evoBtn.classList.toggle('hot', can > 0); }
      // skipping a quiet stretch: back to normal speed the moment something happens
      if (this.skipping) {
        const P = g.peds, V = g.virus;
        if (P.zombies > 0 || this.evCard || V.result || g.speed !== 4 || !V.started) {
          this.skipping = false;
          if (g.speed === 4 && !V.result) this.setSpeed(1);
          if (P.zombies > 0) this.toast('The first of them has turned.', 'warn');
          this.renderVirus();
        }
      }
      if (this.smap && this.smap.isOpen && (this.smT = (this.smT || 0) + 1) % 4 === 0) this.smap.render();
      // not while a finger or the mouse is on it: rebuilding the card under a press loses the click
      if (!this.vp.classList.contains('hidden') && (this.vT = (this.vT || 0) + 1) % 3 === 0 && !this.vp.matches(':hover') && performance.now() - (this.vpDown || 0) > 900) this.renderVirus();
    }
    this.s.bld.textContent = bs.list.filter((b) => !b.collapsed).length;
    this.s.dest.textContent = g.destruction.toFixed(1) + '%';
    this.s.meter.style.width = Math.min(100, g.destruction) + '%';
    this.s.dmg.textContent = money(g.stats.damage);
    this.renderMissions();
    if (g.jobs.J && (this.jT = (this.jT || 0) + 1) % 6 === 0) this.renderJob();
    // the stats bar grows as the story goes on: tighten it rather than run under the menu
    if ((this.fitT = (this.fitT || 0) + 1) % 30 === 0 && innerWidth > 900) {
      const sp = this.statsPanel, over = () => sp.getBoundingClientRect().right > this.menuPanel.getBoundingClientRect().left - 6;
      if (over()) { if (!sp.classList.contains('tight')) sp.classList.add('tight'); else sp.classList.add('tighter'); }
    }
  }

  // ------------------------------------------------------------ jobs
  stars(n, of = 3) { return Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}">${ICONS.star}</i>`).join(''); }
  openJobs() {
    if (this.g.virus.on) return;
    this.closeJobCard();
    if (!this.board) {
      this.board = this.el(`<div class="job-board"><div class="panel jb-card"><button class="close">${ICONS.close}</button>
        <h2>Demolition jobs</h2><p class="jb-sub"></p><div class="jb-list"></div></div></div>`);
      document.body.appendChild(this.board);
      this.board.onclick = (e) => {
        if (e.target === this.board || e.target.closest('.close')) { this.closeJobs(); return; }
        const b = e.target.closest('[data-job]'); if (!b || b.disabled) return;
        this.g.audio.ui(); this.jobStart(b.dataset.job);
      };
    }
    const avail = this.g.jobs.available(), best = this.g.jobs.best;
    this.board.querySelector('.jb-sub').innerHTML = `Set tasks in ${this.g.city.name}, each on a freshly rebuilt city with only some of the tools. Bring the target down, stay within par and spare what you should for all three stars. <b>${this.g.jobs.total}/${JOBS.length * 3} ★</b>`;
    this.board.querySelector('.jb-list').innerHTML = avail.map(({ j, ok }, i) => `<button class="jb-job ${best[j.id] ? 'done' : ''}" data-job="${j.id}" ${ok ? '' : 'disabled'}>
      <span class="jb-n">${i + 1}</span><span class="jb-t"><b>${j.name}</b><small>${ok ? j.tools.map((t) => `<i title="${t}">${ICONS[TOOL_ICON[t]]}</i>`).join('') + ` ${j.shots} shot${j.shots === 1 ? '' : 's'}` : 'Not in this city'}</small></span>
      <span class="jb-s">${this.stars(best[j.id] || 0)}</span></button>`).join('');
    this.board.classList.add('show');
    if (this.g.speed && !this.g.jobs.active) { this.boardPaused = this.g.speed; this.setSpeed(0); }
  }
  closeJobs() {
    if (!this.board) return;
    this.board.classList.remove('show');
    if (this.boardPaused && this.g.speed === 0) this.setSpeed(this.boardPaused);
    this.boardPaused = 0;
  }
  jobStart(id) {
    this.closeJobs(); this.closeJobCard(); this.closeGroup(); this.closeOutside();
    if (!this.g.jobs.start(id)) return;
    const J = this.g.jobs.J;
    document.body.classList.add('on-job');
    this.toolbar.querySelectorAll('.tool[data-tool]').forEach((b) => b.classList.toggle('job-ok', b.dataset.tool === 'inspect' || J.job.tools.includes(b.dataset.tool)));
    this.missions.classList.add('gp-hide');
    this.jobP.classList.remove('hidden');
    this.jobP.classList.toggle('mini', innerWidth < 700);
    this.renderJob(true);
    this.toast(`Job: ${J.job.name}`, 'ok', false);
  }
  jobRestart() { const J = this.g.jobs.J; if (J) this.jobStart(J.job.id); }
  jobQuit() {
    this.g.jobs.quit(); this.closeJobCard();
    document.body.classList.remove('on-job');
    this.jobP.classList.add('hidden'); this.missions.classList.remove('gp-hide');
    this.selectTool('inspect');
  }
  renderJob(force) {
    const J = this.g.jobs.J; if (!J) return;
    const job = J.job, left = job.shots - J.used;
    const st = job.status(this.g, J.c, J);
    let timer = '';
    if (job.tiers) timer = J.since < 0 ? `${job.window} s from the first shot` : `${Math.max(0, Math.ceil(job.window - J.since))} s left`;
    const html = `<div class="jp-head">${ICONS.target}<b>${job.name}</b><button data-j="board" title="All jobs">${ICONS.flag}</button></div>
      <p class="jp-brief">${job.brief(J.c)}</p>
      <div class="jp-shots">${job.tools.map((t) => `<i>${ICONS[TOOL_ICON[t]]}</i>`).join('')}<b>${left}</b><span>of ${job.shots} left${job.par ? ` · par ${job.par}` : ''}</span></div>
      <p class="jp-status">${st}${timer ? `<em>${timer}</em>` : ''}</p>
      <ul class="jp-goals">${job.goals.map((g) => `<li>${ICONS.star}<span>${g}</span></li>`).join('')}</ul>
      <div class="jp-btns"><button data-j="restart">${ICONS.rebuild}Restart</button><button data-j="quit">${ICONS.close}Leave job</button></div>`;
    if (force || html !== this.lastJ) { this.lastJ = html; this.jobP.innerHTML = html; }
  }
  jobOver(J) {
    this.renderJob(true);
    const lines = this.g.jobs.lines(), i = JOBS.indexOf(J.job), next = JOBS[i + 1];
    const card = this.el(`<div class="job-over"><div class="panel jo-card ${J.won ? 'won' : 'lost'}">
      <small>${J.won ? 'Job done' : 'Job failed'}</small><h2>${J.job.name}</h2>
      <div class="jo-stars">${this.stars(J.stars)}</div>
      ${J.won ? (J.record ? '<p class="jo-rec">New best</p>' : '') : `<p class="jo-why">${J.reason}</p>`}
      <ul>${lines.map(([g, ok]) => `<li class="${ok ? 'ok' : ''}">${ok ? ICONS.check : ICONS.close}<span>${g}</span></li>`).join('')}</ul>
      <p class="jo-stat">${J.job.status(this.g, J.c, J)} · ${J.used} shot${J.used === 1 ? '' : 's'} used</p>
      <div class="jo-btns"><button data-o="retry">${ICONS.rebuild}Try again</button>${next ? `<button data-o="next" class="main">Next: ${next.name}${ICONS.arrow}</button>` : ''}<button data-o="board">${ICONS.flag}All jobs</button><button data-o="free">Free play</button></div>
    </div></div>`);
    this.closeJobCard();
    document.body.appendChild(card); this.jobCard = card;
    card.onclick = (e) => {
      const b = e.target.closest('[data-o]'); if (!b) return;
      this.g.audio.ui();
      const o = b.dataset.o;
      if (o === 'retry') this.jobStart(J.job.id);
      else if (o === 'next') this.jobStart(next.id);
      else if (o === 'board') { this.jobQuit(); this.openJobs(); }
      else this.jobQuit();
    };
  }
  closeJobCard() { if (this.jobCard) { this.jobCard.remove(); this.jobCard = null; } }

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
    const jt = `${this.g.jobs.total}/${JOBS.length * 3} ★`; if (this.mJobs.lastT !== jt) { this.mJobs.lastT = jt; this.mJobs.querySelector('b').textContent = jt; }
  }
}
