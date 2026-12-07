import * as THREE from 'three';
import { HALF_ROAD, CITY_HALF, SPACING } from '../config.js';
import { rand } from '../util/rng.js';

export const DAY = 480;            // seconds per in-game day (one person eats 1 food + 1 water per day)
const BAND = HALF_ROAD + 3.3;      // walkable street + sidewalk band around each road
const DISTRICTS = ['North-West', 'North-East', 'South-West', 'South-East'];

/** what a building holds when the outbreak starts, per type */
function initialStock(b) {
  const vol = b.nx * b.nz * b.ny, shop = b.style && b.style.shop;
  const s = { food: 0, water: 0, ammo: 0, fuel: 0 };
  switch (b.type) {
    case 'Supermarket': s.food = 260; s.water = 180; s.fuel = 2; break;
    case 'Shops': case 'Shop': case 'Kiosk': case 'Café': case 'Pub':
      s.food = 30 + vol * 1.2; s.water = 25 + vol; break;
    case 'Office Tower': case 'Skyscraper': s.food = vol * 0.03; s.water = vol * 0.08; break;
    case 'Town Hall': s.food = 12; s.water = 20; s.ammo = 60; s.fuel = 3; break; // the police post
    case 'Museum': case 'Portico': s.food = 4; s.water = 8; break;
    default: // homes: a few days in the kitchen, the odd hunting rifle, a can in the garage
      s.food = vol * 0.22; s.water = vol * 0.12;
      if (rand() < 0.15) s.ammo = 4 + ((rand() * 10) | 0);
      if (rand() < 0.25) s.fuel = 0.5;
  }
  if (shop && !['Supermarket', 'Shops', 'Shop', 'Kiosk', 'Café', 'Pub'].includes(b.type)) { s.food += 25; s.water += 20; }
  return s;
}

/**
 * Survival layer: every building has supplies, power and a barricade.
 * Survivors hole up, eat and drink, fortify, send out looting parties and
 * defend themselves; a few defensible buildings become proper camps with
 * generators and guns. The power grid fails district by district.
 */
export class Survival {
  constructor(game) {
    this.game = game;
    this.labels = document.createElement('div');
    this.labels.className = 'camp-labels';
    document.getElementById('hud').appendChild(this.labels);
  }

  reset() {
    const g = this.game, B = g.buildings.list;
    this.time = 0; this.outbreakT = -1; this.alert = false; this.acc = 0;
    this.districts = DISTRICTS.map((name) => ({ name, on: true, failAt: Infinity }));
    for (const b of B) {
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      b.sv = {
        ...initialStock(b), barricade: 0, maxBar: 0.45, strength: 1,
        camp: false, generator: false, district: (cx > 0 ? 1 : 0) + (cz > 0 ? 2 : 0),
        res: 0, out: 0, starve: 0, lastParty: -999, power: true, lit: -1, occFlag: -1, overrun: false, everCamp: false,
        door: this.doorOf(b), cap: Math.max(3, (b.nx * b.nz * b.ny) >> 3),
      };
      if (b.type === 'Apartment Slab' || b.type === 'Tower Block' || b.type === 'Apartments') b.sv.maxBar = 0.6;
    }
    // camps: big, defensible buildings spread around the city
    const cand = B.filter((b) => ['Supermarket', 'Town Hall', 'Apartment Slab', 'Tower Block', 'Museum'].includes(b.type))
      .sort((a, b) => b.nx * b.nz * b.ny - a.nx * a.nz * a.ny);
    this.camps = [];
    for (const b of cand) {
      if (this.camps.length >= 4) break;
      if (this.camps.some((c) => Math.hypot(c.sv.door.x - b.sv.door.x, c.sv.door.z - b.sv.door.z) < 150)) continue;
      Object.assign(b.sv, { camp: true, everCamp: true, generator: true, fuel: b.sv.fuel + 3, ammo: b.sv.ammo + 40, maxBar: 1, strength: 3, cap: Math.max(40, b.sv.cap), food: b.sv.food + 40, water: b.sv.water + 40 });
      this.camps.push(b);
    }
    this.labels.innerHTML = '';
    for (const c of this.camps) {
      c.sv.label = document.createElement('div');
      c.sv.label.className = 'camp-label hidden';
      c.sv.label.innerHTML = `<b></b><div class="cl-row"><span class="cl-pop"></span><span class="cl-pw"></span></div>
        <div class="cl-bars"><i class="f"><span></span></i><i class="w"><span></span></i><i class="d"><span></span></i></div>
        <div class="cl-cap"><span>Food</span><span>Water</span><span>Barricade</span></div>`;
      this.labels.appendChild(c.sv.label);
    }
    this.applyPower(true);
  }

  /** the entrance: middle of the building side that faces a street */
  doorOf(b) {
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    const cands = [[b.min.x - 0.3, cz], [b.max.x + 0.3, cz], [cx, b.min.z - 0.3], [cx, b.max.z + 0.3]];
    let best = cands[0], bd = 1e9;
    for (const [x, z] of cands) {
      const ux = Math.abs(x - (Math.round((x + CITY_HALF) / SPACING) * SPACING - CITY_HALF));
      const uz = Math.abs(z - (Math.round((z + CITY_HALF) / SPACING) * SPACING - CITY_HALF));
      const d = Math.min(ux, uz) - BAND;
      if (d < bd) { bd = d; best = [x, z]; }
    }
    return { x: best[0], z: best[1] };
  }

  cap(b) { return b.sv.cap; }
  powered(b) { return b.sv.generator && b.sv.fuel > 0 ? true : this.districts[b.sv.district].on; }
  intact(b) { return !b.collapsed && b.intact > b.total * 0.5; }

  /** first zombie released: the clock on the grid starts ticking */
  onOutbreak() {
    if (this.outbreakT >= 0) return;
    this.outbreakT = this.time;
    // each district's grid fails some hours in, as crews stop showing up
    for (const d of this.districts) d.failAt = this.time + DAY * (0.12 + rand() * 0.3);
  }

  /** the city realises what is happening: everyone heads for shelter */
  raiseAlert() {
    if (this.alert) return;
    this.alert = true;
    this.game.traffic.target = 45;
    this.game.ui.toast('Emergency broadcast: stay indoors, head for the camps', 'boom');
  }

  /** where should person i go to hole up? */
  pickShelter(x, z, exclude = -1) {
    const B = this.game.buildings.list, P = this.game.peds;
    let best = null, bs = -1e9;
    for (const b of B) {
      if (b.id === exclude || !this.intact(b) || b.sv.overrun) continue;
      const d = Math.hypot(b.sv.door.x - x, b.sv.door.z - z);
      if (d > (b.sv.camp ? 220 : 70)) continue;
      if (P.occH[b.id] >= b.sv.cap) continue;
      if (P.occZ[b.id] > 0) continue;
      const sup = Math.min(b.sv.food, b.sv.water * 1.5);
      const s = (b.sv.camp ? 120 : 0) + Math.min(40, sup) - d * 0.6 + b.sv.barricade * 30;
      if (s > bs) { bs = s; best = b; }
    }
    return best;
  }

  /** best building to loot for home building h */
  pickLoot(h) {
    const B = this.game.buildings.list, P = this.game.peds, sv = h.sv;
    const range = sv.camp ? 180 : 110;
    let best = null, bs = 0;
    for (const b of B) {
      if (b === h || b.collapsed || b.intact < b.total * 0.3) continue;
      if (P.occH[b.id] > 0 && !b.sv.overrun) continue; // other survivors live there
      const d = Math.hypot(b.sv.door.x - sv.door.x, b.sv.door.z - sv.door.z);
      if (d > range) continue;
      const v = b.sv.food * (sv.food < sv.water ? 1.3 : 1) + b.sv.water * (sv.water <= sv.food ? 1.3 : 1) + (sv.camp ? b.sv.ammo * 0.5 + b.sv.fuel * 4 : 0);
      if (v < 2) continue;
      const s = Math.min(v, 30) / (d + 40);
      if (s > bs && !P.zombieNear(b.sv.door.x, b.sv.door.z, 14)) { bs = s; best = b; }
    }
    return best;
  }

  /** a looter grabs what they can carry */
  take(i, b) {
    const P = this.game.peds, s = b.sv;
    const f = Math.min(4, s.food), w = Math.min(4, s.water), a = Math.min(12, s.ammo), u = Math.min(1, s.fuel);
    s.food -= f; s.water -= w; s.ammo -= a; s.fuel -= u;
    P.carryF[i] = f; P.carryW[i] = w; P.carryA[i] = a; P.carryU[i] = u;
  }
  deposit(i, b) {
    const P = this.game.peds, s = b.sv;
    s.food += P.carryF[i]; s.water += P.carryW[i]; s.ammo += P.carryA[i]; s.fuel += P.carryU[i];
    if (P.carryF[i] + P.carryW[i] > 0.5) this.game.stats.loots++;
    P.carryF[i] = P.carryW[i] = P.carryA[i] = P.carryU[i] = 0;
  }

  update(dt) {
    const g = this.game, P = g.peds;
    this.time += dt;
    if (this.outbreakT < 0) { if (P.zombies > 0) this.onOutbreak(); else return; }
    // word spreads once the outbreak is impossible to deny, or after a few hours of chaos
    if (!this.alert && (g.stats.infected >= Math.max(40, P.count * 0.05) || this.time - this.outbreakT > DAY * 0.6)) this.raiseAlert();
    // the grid goes down district by district
    for (const d of this.districts) {
      if (d.on && this.time > d.failAt) { d.on = false; g.ui.toast(`Power is out in the ${d.name} district`, 'warn'); this.applyPower(); }
    }
    this.acc += dt;
    if (this.acc < 0.25) return;
    const step = this.acc; this.acc = 0;
    const night = g.env.state.night > 0.5;
    const B = g.buildings.list;
    let lifeDirty = false;
    for (const b of B) {
      const s = b.sv, res = P.resH[b.id], out = P.outH[b.id];
      s.res = res; s.out = out;
      if (!res && !out) {
        if (s.camp && s.everCamp && P.occZ[b.id] > 0 && !s.overrun && s.wasManned) { s.overrun = true; g.onCampOverrun(b); }
        if (s.occFlag !== 0) { s.occFlag = 0; lifeDirty = true; }
        continue;
      }
      if (s.camp) s.wasManned = true;
      if (s.occFlag !== 1) { s.occFlag = 1; lifeDirty = true; }
      const powered = this.powered(b);
      // eat and drink; tap water keeps running while the grid is up
      s.food = Math.max(0, s.food - res * step / DAY);
      if (!this.districts[s.district].on) s.water = Math.max(0, s.water - res * step / DAY);
      if (!powered) s.food = Math.max(0, s.food - s.food * 0.06 * step / DAY); // fridges are off: food spoils
      if (s.generator && s.fuel > 0) s.fuel = Math.max(0, s.fuel - step / DAY);
      if (s.generator && s.fuel <= 0 && s.lit !== 0) lifeDirty = true;
      // fortify
      if (s.barricade < s.maxBar) s.barricade = Math.min(s.maxBar, s.barricade + res * step * 0.0025);
      // nobody left to defend means nobody keeps the barricade up either
      const door = s.door;
      const danger = P.zombieNear(door.x, door.z, 26);
      // --- hunger: send a party out, or give up the place
      const need = Math.min(s.food, s.water) / Math.max(1, res);
      if (need <= 0.01) s.starve += step; else s.starve = 0;
      if (s.starve > DAY / 16) { P.abandon(b); s.starve = 0; continue; }
      const desperate = need < 0.3;
      if (res >= 1 && out === 0 && need < 1.2 && !danger && (!night || desperate) && this.time - s.lastParty > 25) {
        const t = this.pickLoot(b);
        if (t) {
          s.lastParty = this.time;
          const n = s.camp ? Math.min(4, Math.max(2, res >> 2)) : res >= 3 ? 2 : 1;
          P.sendParty(b, t, n);
        }
      }
      // --- camps: armed guards shoot zombies that come close (and the noise draws more)
      if (s.camp && res >= 3 && s.ammo > 0 && danger) {
        const shots = Math.min(3, res / 4) * step;
        for (let k = 0; k < shots + (rand() < shots % 1 ? 1 : 0) && s.ammo > 0; k++) {
          const z = P.nearestZombie(door.x, door.z, 30);
          if (z < 0) break;
          s.ammo--;
          const hit = rand() < (night && !powered ? 0.35 : 0.65);
          g.onGunshot(b, door, P.x[z], P.z[z], hit);
          if (hit) P.shoot(z, door.x, door.z);
          P.makeNoise(b.id, door.x, door.z, 70, true);
        }
      }
      // --- noise: generators hum, lit windows at night draw the dead
      if (s.generator && s.fuel > 0 && rand() < step / 30) P.makeNoise(b.id, door.x, door.z, 35, true);
      if (night && powered && rand() < step / 40) P.makeNoise(b.id, door.x, door.z, 45, true);
    }
    if (lifeDirty) this.applyPower();
    this.updateLabels();
  }

  /** push power / occupancy to the facade shader, and street lamps to the grid */
  applyPower(force = false) {
    const g = this.game, bs = g.buildings, a = bs.aLife;
    if (!a) return;
    for (const b of bs.list) {
      const s = b.sv, lit = this.powered(b) ? 1 : 0, occ = s.occFlag === 1 ? 1 : 0;
      if (!force && s.lit === lit && s.occShown === occ) continue;
      s.lit = lit; s.occShown = occ;
      for (const p of b.pieces) if (p.inst !== undefined && p.inst >= 0) a.setXY(p.inst, lit, occ);
    }
    a.needsUpdate = true;
    const glow = g.props.glow;
    for (const p of g.props.types.lamp.list) {
      if (!p.alive) continue;
      const d = (p.x > 0 ? 1 : 0) + (p.z > 0 ? 2 : 0);
      glow.aI.setX(p.glow, this.districts[d].on ? 1 : 0);
    }
    glow.aI.needsUpdate = true;
  }

  updateLabels() {
    const g = this.game, cam = g.camera, v = new THREE.Vector3();
    const W = innerWidth, H = innerHeight;
    for (const c of this.camps) {
      const s = c.sv, el = s.label;
      const show = (this.alert || s.res > 0) && !c.collapsed;
      v.set((c.min.x + c.max.x) / 2, c.max.y + 4, (c.min.z + c.max.z) / 2).project(cam);
      if (!show || v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { el.classList.add('hidden'); continue; }
      el.classList.remove('hidden');
      el.classList.toggle('overrun', s.overrun);
      el.style.transform = `translate(${((v.x + 1) / 2) * W}px, ${((1 - v.y) / 2) * H}px) translate(-50%, -100%)`;
      el.querySelector('b').textContent = s.overrun ? `${c.name} · overrun` : `Camp ${c.name}`;
      el.querySelector('.cl-pop').textContent = `${s.res} inside${s.out ? ` · ${s.out} out looting` : ''}`;
      el.querySelector('.cl-pw').textContent = this.powered(c) ? (s.generator && !this.districts[s.district].on ? '⚡ generator' : '⚡ grid') : 'no power';
      const days = (q) => Math.min(100, (q / Math.max(1, s.res)) * 25);
      el.querySelector('.f span').style.width = days(s.food) + '%';
      el.querySelector('.w span').style.width = days(s.water) + '%';
      el.querySelector('.d span').style.width = (s.barricade / s.maxBar) * 100 + '%';
    }
  }

  /** text for the building tooltip */
  describe(b) {
    const s = b.sv;
    if (!s) return '';
    const per = Math.max(1, s.res);
    const d = (q) => (s.res ? `${(q / per).toFixed(1)} d` : Math.round(q));
    const parts = [`Food ${d(s.food)}`, `Water ${d(s.water)}`];
    if (s.ammo >= 1) parts.push(`Ammo ${Math.round(s.ammo)}`);
    parts.push(this.powered(b) ? 'Power on' : 'No power');
    let who = s.res ? `${s.res} survivor${s.res > 1 ? 's' : ''} · barricade ${Math.round(s.barricade * 100)}%` : '';
    if (this.game.peds.occZ[b.id]) who = `${this.game.peds.occZ[b.id]} zombie${this.game.peds.occZ[b.id] > 1 ? 's' : ''} inside`;
    return { line: parts.join(' · '), who, camp: s.camp ? (s.overrun ? 'Camp (overrun)' : 'Survivor camp') : '' };
  }
}
