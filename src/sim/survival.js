import * as THREE from 'three';
import { HALF_ROAD, CITY_HALF, SPACING, BLOCK_Y, FLOOR_H } from '../config.js';
import { rand } from '../util/rng.js';
import { PartBuilder } from '../util/geometry.js';
import { SITES } from '../world/outskirts.js';

export const DAY = 480;            // seconds per in-game day (one person eats 1 food + 1 water per day)
const WOODLESS = ['Hospital', 'Police Station', 'Fire Station', 'Prison', 'Prison Block', 'Office Tower', 'Skyscraper', 'Supermarket', 'Grocery', 'Pharmacy', 'Museum'];
const BAND = HALF_ROAD + 3.3;      // walkable street + sidewalk band around each road
const DISTRICTS = ['North-West', 'North-East', 'South-West', 'South-East'];
const _up = new THREE.Vector3(0, 1, 0);
// Installed standby generators (diesel, automatic transfer switch). cap: day tank in
// fuel units (1 unit = 20 l); rate: units per day at full load (night), ~75% by day.
// Hospital ~15 l/h, a police or fire station ~4 l/h, the prison ~12 l/h.
const STANDBY = {
  Hospital: { cap: 50, rate: 18, kw: 250 },
  'Police Station': { cap: 15, rate: 5, kw: 60 },
  'Fire Station': { cap: 15, rate: 5, kw: 60 },
  Prison: { cap: 60, rate: 14, kw: 200 },
  'Town Hall': { cap: 10, rate: 4, kw: 40 },
};
// what survivors drag into a camp: a petrol portable, run at night only and kept quiet
const PORTABLE = { cap: 4, rate: 1.5, kw: 5, portable: true };

/** a containerised diesel generator set: housing, louvres, exhaust stack, fuel tank skid */
function gensetGeometry() {
  const b = new PartBuilder();
  b.box(2.8, 0.25, 1.3, 0, 0.12, 0, { color: 0x2c2f31 });            // fuel tank skid
  b.box(2.6, 1.35, 1.15, 0, 0.92, 0, { color: 0xffffff, paint: 1 });  // canopy
  for (let k = 0; k < 4; k++) b.box(0.04, 0.8, 0.9, -1.31, 0.95, 0, { color: 0x3a3d3f }); // louvre grille
  b.box(0.3, 0.05, 0.6, 0.6, 1.62, 0, { color: 0x3a3d3f });           // radiator outlet
  b.add(new THREE.CylinderGeometry(0.08, 0.08, 0.7, 8), { color: 0x6b6460, pos: [0.9, 1.95, 0] }); // exhaust
  b.box(0.5, 0.35, 0.02, -0.4, 1.0, 0.585, { color: 0xf2c94c });       // warning plate
  return b.build();
}

/** what a building holds when the outbreak starts, per type */
function initialStock(b) {
  const vol = b.nx * b.nz * b.ny, shop = b.style && b.style.shop;
  const s = { food: 0, water: 0, ammo: 0, fuel: 0, meds: 0, wood: 0, raw: 0 };
  switch (b.type) {
    case 'Supermarket': s.food = 260; s.water = 180; s.fuel = 2; s.meds = 10; break;
    case 'Grocery': s.food = 90 + vol * 1.5; s.water = 50 + vol; break;
    case 'Shops': case 'Shop': case 'Kiosk': case 'Café': case 'Pub':
      s.food = 30 + vol * 1.2; s.water = 25 + vol; break;
    case 'Pharmacy': s.meds = 80; s.water = 15; s.food = 8; break;
    case 'Hospital': s.meds = 300; s.food = 40; s.water = 90; s.fuel = 4; break;
    case 'Police Station': s.ammo = 220; s.food = 15; s.water = 20; s.fuel = 2; s.meds = 6; break;
    case 'Fire Station': s.food = 12; s.water = 40; s.fuel = 4; s.meds = 10; break;
    case 'Prison': s.ammo = 300; s.food = 150; s.water = 120; s.fuel = 4; s.meds = 20; break;
    case 'Prison Block': s.food = 40; s.water = 30; break;
    case 'Office Tower': case 'Skyscraper': s.food = vol * 0.03; s.water = vol * 0.08; break;
    case 'Town Hall': s.food = 12; s.water = 20; s.ammo = 15; s.fuel = 3; s.meds = 5; break;
    case 'Museum': case 'Portico': s.food = 4; s.water = 8; break;
    case 'Church': s.food = 10; s.water = 10; s.wood = 6; s.meds = 4; break;
    case 'Farmhouse': s.food = 45; s.water = 10; s.ammo = 16; s.wood = 25; s.fuel = 2; s.meds = 2; break;
    case 'Barn': s.food = 60; s.wood = 25; s.fuel = 3; break;
    case 'Boathouse': s.food = 8; s.wood = 4; s.raw = 999; break;
    case 'Petrol Station': s.fuel = 300; s.food = 15; s.water = 25; break; // 6000 litres in the tanks (one unit = 20 l)
    case 'Power Plant': s.food = 20; s.water = 40; s.fuel = 10; s.meds = 6; break;
    case 'Boiler House': s.food = 4; s.water = 10; s.wood = 30; break;
    default: // homes: a few days in the kitchen, the odd hunting rifle, a can in the garage, maybe a medicine cabinet
      s.food = vol * 0.22; s.water = vol * 0.12; s.wood = vol * 0.25;
      if (rand() < 0.15) s.ammo = 4 + ((rand() * 10) | 0);
      if (rand() < 0.25) s.fuel = 0.5;
      if (rand() < 0.3) s.meds = 1 + ((rand() * 4) | 0);
      if (b.rural) s.wood += 10; // a log pile by the shed
  }
  if (shop && !['Supermarket', 'Grocery', 'Shops', 'Shop', 'Kiosk', 'Café', 'Pub', 'Pharmacy'].includes(b.type)) { s.food += 25; s.water += 20; }
  // building material for barricades and walls (loads of ~30 kg): furniture, doors and shelving
  // ('junk'), timber (beams, planks, pallets), stone (rubble - only once a building is wrecked)
  s.junk = 0; s.timber = 0; s.stone = 0;
  switch (b.type) {
    case 'Barn': s.timber = 45; s.junk = 12; break;                       // stacked planks, old machinery
    case 'Farmhouse': s.timber = 14; s.junk = 10; break;
    case 'Supermarket': s.junk = 30; s.timber = 16; break;                // shelving, pallets
    case 'Grocery': case 'Shops': case 'Shop': case 'Kiosk': case 'Café': case 'Pub': s.junk = 10 + vol * 0.1; s.timber = 4; break;
    case 'Church': s.timber = 12; s.junk = 4; break;                      // pews
    case 'Boathouse': s.timber = 10; s.junk = 4; break;
    case 'Prison': case 'Prison Block': s.junk = 20; break;
    case 'Office Tower': case 'Skyscraper': s.junk = Math.min(60, vol * 0.05); break; // desks, partitions
    case 'Petrol Station': s.junk = 8; break;
    case 'Hospital': s.junk = 30; break;
    default: s.junk = Math.min(40, vol * 0.12); s.timber = b.rural ? 6 : 1.5; // furniture, doors, a woodshed
  }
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
    this.plant = { on: true, downAt: Infinity, parts: null, steamT: 0 };
    this.districts = DISTRICTS.map((name) => ({ name, on: true, failAt: Infinity, water: true, waterAt: Infinity }));
    this.gearDirty = true; this.gardensLost = 0; this.harvests = 0; this.fishCaught = 0;
    for (const b of B) {
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      b.sv = {
        ...initialStock(b), barricade: 0, maxBar: 0.45, strength: 1,
        camp: false, generator: false, district: (cx > 0 ? 1 : 0) + (cz > 0 ? 2 : 0),
        res: 0, out: 0, starve: 0, xp: 0, genOn: false, lastParty: -999, power: true, lit: -1, occFlag: -1, overrun: false, everCamp: false,
        door: this.doorOf(b), cap: Math.max(3, (b.nx * b.nz * b.ny) >> 3),
        sick: 0, collector: 0, garden: 0, grow: 0, ghp: 1, burning: false, cold: false, drinkRaw: false,
        // villages and farms draw water from their own wells
        well: !!b.rural && (b.type === 'Farmhouse' || Math.hypot(cx, cz) > 450),
        flat: !b.style || b.style.roof !== 'gable',
      };
      if (b.type === 'Prison' || b.type === 'Police Station') { b.sv.maxBar = 0.8; b.sv.strength = 2; }
      if (STANDBY[b.type]) { b.sv.gen = { ...STANDBY[b.type] }; b.sv.generator = true; b.sv.diesel = b.sv.gen.cap; }
      if (b.type === 'Apartment Slab' || b.type === 'Tower Block' || b.type === 'Apartments') b.sv.maxBar = 0.6;
    }
    // camps: big, defensible buildings spread around the city
    // hospitals, police stations and the prison are the obvious places to make a stand
    const PRI = { Prison: 1e5, 'Police Station': 9e4, Hospital: 8e4 };
    const cand = B.filter((b) => ['Supermarket', 'Town Hall', 'Apartment Slab', 'Tower Block', 'Museum', 'Hospital', 'Police Station', 'Prison'].includes(b.type))
      .sort((a, b) => (PRI[b.type] || b.nx * b.nz * b.ny) - (PRI[a.type] || a.nx * a.nz * a.ny));
    this.camps = [];
    for (const b of cand) {
      if (this.camps.length >= 5) break;
      if (this.camps.some((c) => Math.hypot(c.sv.door.x - b.sv.door.x, c.sv.door.z - b.sv.door.z) < (PRI[b.type] ? 50 : 150))) continue;
      if (!b.sv.gen) { b.sv.gen = { ...PORTABLE }; b.sv.diesel = 3; }
      Object.assign(b.sv, { camp: true, everCamp: true, generator: true, fuel: b.sv.fuel + 1, ammo: b.sv.ammo + 40, maxBar: 1, strength: 3, cap: Math.max(40, b.sv.cap), food: b.sv.food + 40, water: b.sv.water + 40 });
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
    if (b.doorHint) return { x: b.doorHint.x, z: b.doorHint.z };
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
  powered(b) { return b.sv.genOn && b.sv.diesel > 0 ? true : this.districts[b.sv.district].on; }
  /** someone runs the place: survivors inside, or the station's own crews still on duty */
  inUse(b) {
    if (b.sv.res > 0) return true;
    const sv = this.game.services;
    if (sv && b === sv.fs) return !sv.fireOut;
    if (sv && b === sv.ps) return !sv.policeOut;
    return false;
  }

  /** standby or portable generator: refuel from cans, start when the grid is down and the place is in use */
  generator(b, s, step, night) {
    const G = s.gen, g = this.game, P = g.peds, grid = this.districts[s.district].on, use = this.inUse(b);
    let dirty = false;
    // pour cans from the store into the day tank
    if (use && s.diesel < G.cap * 0.6 && s.fuel >= 1) { const l = Math.min(Math.floor(s.fuel), Math.ceil(G.cap - s.diesel)); s.fuel -= l; s.diesel += l; }
    const want = !grid && use && s.diesel > 0 && this.intact(b) && !s.overrun &&
      (G.portable ? night && !P.zombieNear(s.door.x, s.door.z, 45) : true);
    if (want !== s.genOn) {
      s.genOn = want; dirty = true;
      if (!G.portable) {
        if (want && !s.genSaid) { s.genSaid = true; g.ui.radio(b === g.services?.ps ? 'police' : b === g.services?.fs ? 'fire' : 'civil', `${b.name} is running on its emergency generator`); }
        if (!want && use && !grid && s.diesel <= 0) g.ui.radio(b === g.services?.ps ? 'police' : b === g.services?.fs ? 'fire' : 'civil', `${b.name}: the emergency generator has run dry`, true, 'warn');
      }
    }
    if (s.genOn) {
      s.diesel = Math.max(0, s.diesel - G.rate * (night ? 1 : 0.75) * (1 - (this.game.society ? this.game.society.lvlB(b, 'mechanic') : 0) * 0.25) * step / DAY);
      // a diesel at full chat carries a long way: it draws the dead
      if (!G.portable && rand() < step / 40) P.makeNoise(b.id, s.door.x, s.door.z, 32, true);
      const cam = g.rig.target;
      if (s.genPos && rand() < step * 2 && Math.abs(s.genPos.x - cam.x) < 220 && Math.abs(s.genPos.z - cam.z) < 220) {
        const q = s.genPos;
        g.fx.smoke.emit(q.x + q.ex, q.y + 1.9, q.z + q.ez, (rand() - 0.5) * 0.3, 1.2 + rand() * 0.6, (rand() - 0.5) * 0.3, 2 + rand() * 1.5, 0.25, 1.6, [0.22, 0.22, 0.22, 0.45], [0.5, 0.5, 0.5, 0], 0.6, 0.3);
      }
    }
    return dirty;
  }
  /** guards' marksmanship: the best shot in the building plus what they've learned */
  skill(b) { return Math.min(0.95, this.game.peds.bestSkill[b.id] + b.sv.xp); }
  /** fire one aimed shot (or a burst, if they're green); returns rounds used */
  fire(b, sk, panic = false) {
    const s = b.sv, rounds = Math.min(s.ammo, (sk > 0.65 ? 1 : sk > 0.35 ? 2 : 3) + (panic ? 1 : 0));
    s.ammo -= rounds; s.xp = Math.min(0.4, s.xp + 0.004 * rounds);
    this.game.stats.rounds += rounds;
    return rounds;
  }
  intact(b) { return !b.collapsed && b.intact > b.total * 0.5; }

  /** first zombie released: the clock on the grid starts ticking */
  onOutbreak() {
    if (this.outbreakT >= 0) return;
    this.outbreakT = this.time;
    // each district's grid fails some hours in, as crews stop showing up
    for (const d of this.districts) {
      d.failAt = this.time + DAY * (0.12 + rand() * 0.3);
      d.waterAt = d.failAt + DAY * (0.2 + rand() * 0.4); // the pumps keep going a little longer
    }
    // the power station keeps going until its crews stop coming in
    this.plant.downAt = this.time + DAY * (0.35 + rand() * 0.3);
  }

  /** the city realises what is happening: everyone heads for shelter */
  raiseAlert() {
    if (this.alert) return;
    this.alert = true;
    this.game.traffic.target = Math.round(this.game.traffic.baseTarget * 0.3);
    this.game.traffic.onAlert();
    this.game.military.onAlert();
    this.game.ui.radio('news', 'Emergency broadcast: stay indoors, head for the camps', true, 'boom');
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
      // safety in numbers: an organised group, better still one behind a wall
      const gr = b.sv.grp, gs = gr ? Math.min(30, (b.sv.res + b.sv.out) * 2) + (gr.comp ? 25 + gr.comp.stage * 15 : 0) : 0;
      // word gets around: a group that is falling apart is no refuge
      const mood = gr && gr.mood ? (gr.mood.content + gr.mood.hope - gr.mood.fear - 0.5) * 40 : 0;
      const s = (b.sv.camp ? 120 : 0) + Math.min(40, sup) - d * 0.6 + b.sv.barricade * 30 + gs + mood;
      if (s > bs) { bs = s; best = b; }
    }
    return best;
  }

  /** best building to loot for home building h */
  pickLoot(h) {
    const B = this.game.buildings.list, P = this.game.peds, sv = h.sv;
    const desperate = Math.min(sv.food, sv.water) < Math.max(1, sv.res) * 0.4;
    const range = (sv.camp ? 180 : 110) * (desperate ? 1.8 : 1) * (sv.well ? 2.5 : 1);
    const needMeds = sv.sick > 0 && sv.meds < sv.sick * 2 ? 3 : sv.meds < 2 ? 0.6 : 0.1;
    const needWood = !this.districts[sv.district].on && sv.wood < Math.max(1, sv.res) * 1.5 ? 1 : 0.1;
    let best = null, bs = 0;
    for (const b of B) {
      if (b === h || b.collapsed || b.intact < b.total * 0.3) continue;
      if (P.occH[b.id] > 0 && !b.sv.overrun) continue; // other survivors live there
      const d = Math.hypot(b.sv.door.x - sv.door.x, b.sv.door.z - sv.door.z);
      if (d > range) continue;
      const needFuel = sv.gen && sv.diesel + sv.fuel < sv.gen.cap * 0.5 ? 6 : sv.camp ? 4 : 0;
      const v = b.sv.food * (sv.food < sv.water ? 1.3 : 1) + b.sv.water * (sv.water <= sv.food ? 1.3 : 1) + (sv.camp ? b.sv.ammo * 0.5 : 0) + Math.min(10, b.sv.fuel) * needFuel
        + b.sv.meds * needMeds * 4 + b.sv.wood * needWood + (b.type === 'Boathouse' && sv.water < sv.res * 2 ? 15 : 0);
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
    const m = Math.min(6, s.meds), wd = Math.min(f + w > 4 ? 2 : 5, s.wood), r = Math.min(b.type === 'Boathouse' ? 6 : 0, s.raw);
    s.food -= f; s.water -= w; s.ammo -= a; s.fuel -= u; s.meds -= m; s.wood -= wd; if (b.type !== 'Boathouse') s.raw -= r;
    P.carryF[i] = f; P.carryW[i] = w; P.carryA[i] = a; P.carryU[i] = u; P.carryM[i] = m; P.carryWd[i] = wd; P.carryR[i] = r;
    if (b.type === 'Boathouse' && f > 0) this.fishCaught += f;
  }
  deposit(i, b) {
    const P = this.game.peds, s = b.sv;
    s.food += P.carryF[i]; s.water += P.carryW[i]; s.ammo += P.carryA[i]; s.fuel += P.carryU[i];
    s.meds += P.carryM[i]; s.wood += P.carryWd[i]; s.raw += P.carryR[i];
    if (P.carryMt[i] > 0) { const k = ['junk', 'timber', 'stone'][P.carryK[i]]; s[k] = (s[k] || 0) + P.carryMt[i]; P.carryMt[i] = 0; }
    if (P.carryF[i] + P.carryW[i] + P.carryM[i] + P.carryWd[i] + P.carryR[i] > 0.5) this.game.stats.loots++;
    s.ammo += P.gun[i]; P.gun[i] = 0; // hand the sidearm back
    P.carryF[i] = P.carryW[i] = P.carryA[i] = P.carryU[i] = P.carryM[i] = P.carryWd[i] = P.carryR[i] = 0;
  }

  /** the power station: while it runs it feeds every district; destroyed or abandoned, the whole region goes dark */
  updatePlant(dt) {
    const g = this.game, pl = this.plant;
    if (!pl.parts) pl.parts = g.buildings.list.filter((b) => b.type === 'Power Plant' || b.type === 'Boiler House');
    if (!pl.on) return;
    const towers = g.structs.groups.slice(1);
    const wrecked = pl.parts.some((b) => b.collapsed || b.intact < b.total * 0.55) || (towers.length && towers.every((t) => g.structs.integrity(t) < 0.5));
    if (wrecked || this.time > pl.downAt) {
      pl.on = false;
      g.ui.radio('news', wrecked ? 'The power station is wrecked: blackout across the region' : 'The power station shuts down: nobody is left to run it', true, 'boom');
      for (const d of this.districts) { d.on = false; d.waterAt = Math.min(d.waterAt, this.time + DAY * (0.15 + rand() * 0.3)); }
      this.applyPower();
      return;
    }
    // steam over the cooling towers, a thin plume from the stack
    pl.steamT -= dt;
    const cam = g.rig.target;
    if (pl.steamT <= 0 && Math.hypot(cam.x - SITES.plant.chimney[0], cam.z - SITES.plant.chimney[1]) < 900) {
      pl.steamT = 0.2;
      const sg = g.structs.groups;
      SITES.plant.towers.forEach(([x, z], i) => { const t = sg[i + 1]; if (!t || g.structs.integrity(t) > 0.75) g.fx.steam(x, 56, z, 11, 2); });
      if (!sg[0] || !sg[0].down) g.fx.steam(SITES.plant.chimney[0], 93, SITES.plant.chimney[1], 3, 1, 0.75);
    }
  }

  update(dt) {
    const g = this.game, P = g.peds;
    this.time += dt;
    this.updatePlant(dt);
    // before the outbreak only a blackout (the power station wrecked) needs the generators
    if (this.outbreakT < 0) { if (P.zombies > 0) this.onOutbreak(); else if (this.districts.every((d) => d.on)) return; }
    // word spreads once the outbreak is impossible to deny, or after a few hours of chaos
    if (!this.alert && this.outbreakT >= 0 && (g.stats.infected >= Math.max(40, P.count * 0.05) || this.time - this.outbreakT > DAY * 0.6)) this.raiseAlert();
    // the grid goes down district by district
    for (const d of this.districts) {
      if (d.on && this.time > d.failAt) { d.on = false; g.ui.radio('news', `Power is out in the ${d.name} district`, true, 'warn'); this.applyPower(); }
      if (d.water && this.time > d.waterAt) { d.water = false; g.ui.radio('news', `The taps run dry in the ${d.name} district`, true, 'warn'); }
    }
    this.acc += dt;
    if (this.acc < 0.25) return;
    const step = this.acc; this.acc = 0;
    const night = g.env.state.night > 0.5;
    const B = g.buildings.list, C = g.climate, temp = C.temp, rain = C.rain + C.snow * 0.4;
    const cam = g.rig.target;
    let lifeDirty = false;
    for (const b of B) {
      const s = b.sv, res = P.resH[b.id], out = P.outH[b.id];
      // the lake keeps giving fish; fields keep growing; no one needs to live there
      if (b.type === 'Boathouse') { s.food = Math.min(30, s.food + step * (C.season === 3 ? 0.008 : 0.03)); s.raw = 999; }
      else if (b.type === 'Barn' && C.growing) s.food = Math.min(90, s.food + step * 0.035);
      s.res = res; s.out = out;
      if (s.gen && this.generator(b, s, step, night)) lifeDirty = true;
      if (!res && !out) {
        if (s.camp && s.everCamp && P.occZ[b.id] > 0 && !s.overrun && s.wasManned) { s.overrun = true; g.onCampOverrun(b); }
        if (s.occFlag !== 0) { s.occFlag = 0; lifeDirty = true; }
        continue;
      }
      if (s.camp) s.wasManned = true;
      if (s.occFlag !== 1) { s.occFlag = 1; lifeDirty = true; }
      const powered = this.powered(b), dist = this.districts[s.district], grid = dist.on;
      const pd = res * step / DAY; // person-days this step
      // fire: without the grid they cook on wood, and in the cold they burn more of it to stay warm
      s.burning = false; s.cold = false;
      if (!grid && res) {
        const want = pd * (0.18 + (temp < 12 ? (12 - temp) * 0.045 : 0));
        if (s.wood >= want) { s.wood -= want; s.burning = true; } else { s.wood = 0; s.cold = temp < 6; }
        // a fire in a makeshift stove, an oil drum or the fireplace of a flat that never had one: in the cold, now and then the house goes up
        if (s.burning && temp < 4 && b.pieces && rand() < (step / DAY) * 0.025 * (1 + Math.max(0, -temp) * 0.06)) {
          const ps = b.pieces.filter((q) => q.state === 0 && !q.fire && q.kind !== 2);
          if (ps.length) {
            const q = ps[(rand() * ps.length) | 0];
            g.fire.ignitePiece(q, 0.5); g.stats.stoveFires = (g.stats.stoveFires || 0) + 1;
            const grp = s.grp;
            g.ui.radio('fire', `${grp ? `The ${grp.name} group's` : 'A'} makeshift stove has set ${b.name} on fire`, true, 'warn');
          }
        }
      }
      // eat; cold raw food goes less far
      s.food = Math.max(0, s.food - pd * (!grid && !s.burning ? 1.25 : 1));
      if (!powered) s.food = Math.max(0, s.food - s.food * 0.06 * (1 - (g.society ? g.society.lvlB(b, 'farmer') : 0) * 0.5) * step / DAY); // fridges are off: food spoils (a cook salts and dries it)
      // drink: the taps run while the pumps do; wells never run dry
      s.drinkRaw = false;
      if (!dist.water && !s.well) {
        if (s.water > 0) s.water = Math.max(0, s.water - pd);
        else if (s.raw > 0) { s.raw = Math.max(0, s.raw - pd); s.drinkRaw = true; } // unboiled
      }
      // a sand-and-charcoal filter (a builder or a mechanic knows how): rain and lake water made safe without boiling
      const SO = g.society;
      if (!s.filter && !dist.water && !s.well && res >= 1 && (s.collector || s.raw > 0) && SO && (SO.lvlB(b, 'builder') > 0 || SO.lvlB(b, 'mechanic') > 0)
        && ((s.junk || 0) >= 2 || s.wood >= 2) && rand() < step / (DAY * 0.25)) {
        s.filter = true; if ((s.junk || 0) >= 2) s.junk -= 2; else s.wood -= 2;
        this.gearDirty = true; g.stats.filters = (g.stats.filters || 0) + 1;
        if (s.grp) g.groups.say(s.grp, 'filter', `The ${s.grp.name} group has built a water filter: rainwater without boiling`, false, 'ok');
      }
      if (s.filter && s.raw > 0 && s.water < res * 2) {
        const k = Math.min(s.raw, res * 4 * step / DAY + 0.02);
        s.raw -= k; s.water += k;
      }
      // boil rain or lake water when there's wood for it
      if (s.raw > 0 && s.water < res * 2 && (grid || s.wood > 0.05)) {
        const k = Math.min(s.raw, res * 3 * step / DAY + 0.02);
        s.raw -= k; s.water += k; if (!grid) { s.wood = Math.max(0, s.wood - k * 0.06); s.burning = true; }
      }
      // rooftop rain barrels: built once the taps run dry
      if (!s.collector && !dist.water && !s.well && res >= 1 && this.intact(b) && rand() < step / (DAY * 0.12)) { s.collector = 10 + Math.min(40, res * 3); this.gearDirty = true; }
      if (s.collector && rain > 0.05 && (temp > 0 || s.burning)) s.raw = Math.min(s.collector + 40, s.raw + rain * step * s.collector / (DAY * 0.22));
      // gardens: on the roof or in the back yard, once people know they're in for the long haul
      if (!s.garden && this.alert && res >= 2 && C.growing && !C.drought && this.time - this.outbreakT > DAY * 0.8 && rand() < step / (DAY * 0.4)) {
        s.garden = Math.min(4, 1 + (res >> 2)); s.grow = 0; s.ghp = 1; this.gearDirty = true;
      }
      if (s.garden) this.tendGarden(b, s, step, C);
      // sickness: dirty water, cold, crowding. Medicine cures it; without it, some die - and get up again.
      if (res) {
        // filth, rot and rats, and in a crowded house the ill pass it on (hygiene.js)
        const risk = (s.drinkRaw ? 0.35 : 0) + (s.cold ? 0.12 + Math.max(0, -temp) * 0.01 : 0) + (res > 20 ? 0.02 : 0.004) + (g.hygiene ? g.hygiene.risk(s, res, b) : 0);
        const ex = pd * risk;
        s.sick = Math.min(res, s.sick + Math.floor(ex) + (rand() < ex % 1 ? 1 : 0));
        if (s.sick > 0) {
          s.sick = Math.min(s.sick, res);
          const sd = s.sick * step / DAY;
          const doc = g.society ? g.society.lvlB(b, 'medic') : 0; // someone who knows what they're doing
          const top = g.society && g.society.doctorB(b); // a real doctor: fewer deaths, less medicine wasted
          const ward = (b.type === 'Hospital' && powered ? 2.5 : 1) * (1 + doc * 1.5) * (top ? 1.5 : 1); // a working ward cures far more
          if (s.meds > 0) { s.meds = Math.max(0, s.meds - sd * 2 / ward); if (rand() < sd * 1.6 * ward) s.sick--; }
          else if (rand() < sd * (0.3 + doc * 0.4)) s.sick--;
          else if (rand() < sd * 0.35 * (1 - doc * 0.6)) { s.sick--; if (P.sicken(b)) g.stats.sickDeaths++; }
        }
      }
      // chimney smoke where they burn wood (only drawn near the camera)
      if (s.burning && rand() < step * 1.5 && Math.abs(s.door.x - cam.x) < 260 && Math.abs(s.door.z - cam.z) < 260) {
        const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, gr = 0.5 + rand() * 0.15;
        g.fx.smoke.emit(cx + (rand() - 0.5), b.max.y + 0.5, cz + (rand() - 0.5), 0.5 + rand() * 0.3, 1 + rand() * 0.6, rand() * 0.3, 5 + rand() * 3, 0.8, 4.5, [gr, gr, gr, 0.35], [gr * 1.4, gr * 1.4, gr * 1.4, 0], 0.4, 0.5);
      }
      // fortify
      if (s.barricade < s.maxBar) s.barricade = Math.min(s.maxBar, s.barricade + res * step * 0.0025);
      // nobody left to defend means nobody keeps the barricade up either
      const door = s.door;
      const danger = P.zombieNear(door.x, door.z, 26);
      // --- hunger: send a party out, or give up the place
      const need = Math.min(s.food, s.well || dist.water ? 99 : s.water + s.raw * 0.8) / Math.max(1, res);
      if (need <= 0.01) s.starve += step; else s.starve = 0;
      if (s.starve > DAY / 16) { P.abandon(b); s.starve = 0; continue; }
      const desperate = need < 0.3;
      const wantMeds = s.sick > 0 && s.meds < 1, wantWood = !grid && s.wood < res * (temp < 8 ? 1.5 : 0.6);
      if (res >= 1 && out === 0 && (need < 1.2 || wantMeds || wantWood) && !danger && (!night || desperate) && this.time - s.lastParty > 25) {
        const t = need < 1.2 || wantMeds || rand() < 0.5 ? this.pickLoot(b) : null;
        const n = s.camp ? Math.min(4, Math.max(2, res >> 2)) : res >= 3 ? 2 : 1;
        if (t) { s.lastParty = this.time; P.sendParty(b, t, n); }
        else if (wantWood && !night) {
          // nothing to scavenge: go and cut a tree (noisy work)
          const tree = this.pickTree(s.door);
          if (tree) { s.lastParty = this.time; tree.claimed = this.time; P.sendChop(b, tree, Math.min(2, n)); }
        }
      }
      // --- defence. Quiet first: a blade through the boards for the odd one at the door.
      if (danger && res >= 2) {
        const atDoor = P.countZombies(door.x, door.z, 3.2), around = P.countZombies(door.x, door.z, 30);
        if (atDoor > 0 && rand() < step * 0.07 * Math.min(1, res / 3) * Math.min(2, atDoor)) {
          // close work through a gap in the boards: sometimes a hand gets grabbed
          if (rand() < 0.12 * (1 + (g.virus ? g.virus.m.jaw : 0))) P.biteInside(b);
          else { const z = P.nearestZombie(door.x, door.z, 3.2); if (z >= 0) { P.kill(z, 0, 0, 0); g.stats.melee++; if (g.virus) g.virus.splashIn(b); } }
        }
        // guns only when it's really bad: a horde outside, or the barricade is giving way
        // a bow first: an arrow through the window makes no noise
        const hu = g.society ? g.society.lvlB(b, 'hunter') : 0;
        if (hu && around > 0 && rand() < step * 0.25 * (0.5 + hu) * (night && !powered ? 0.5 : 1)) {
          const z = P.nearestZombie(door.x, door.z, 30);
          if (z >= 0 && rand() < 0.5 + hu * 0.4) { P.kill(z, 0, 0, 0); g.stats.arrows = (g.stats.arrows || 0) + 1; }
        }
        const bad = around >= (hu ? 10 : 6) || (atDoor > 0 && s.barricade < s.maxBar * 0.35);
        s.firing = bad && s.ammo > 0;
        if (s.firing) {
          const sk = this.skill(b);
          const shots = Math.min(2, res / 5) * step;
          for (let k = 0; k < Math.floor(shots) + (rand() < shots % 1 ? 1 : 0) && s.ammo > 0; k++) {
            const z = P.nearestZombie(door.x, door.z, 30);
            if (z < 0) break;
            this.fire(b, sk);
            const hit = rand() < (0.3 + 0.6 * sk) * (night && !powered ? 0.6 : 1);
            g.onGunshot(b, door, P.x[z], P.z[z], hit);
            if (hit) P.shoot(z, door.x, door.z);
            P.makeNoise(b.id, door.x, door.z, 70, true);
          }
        }
      } else s.firing = false;
      // --- noise: the generator hums; windows are blacked out, but a chink of light can slip
      if (s.genOn && s.gen.portable && rand() < step / 90) P.makeNoise(b.id, door.x, door.z, 25, true);
      if (night && powered && rand() < step / 300) P.makeNoise(b.id, door.x, door.z, 35, true);
    }
    if (lifeDirty) this.applyPower();
    if (this.gearDirty) this.updateGear();
    this.updateLabels();
  }

  tendGarden(b, s, step, C) {
    if (!this.intact(b)) { s.garden = 0; this.gearDirty = true; return; }
    const was = s.ghp > 0.45;
    if (C.season === 3 || C.temp < -1) s.ghp -= step / (DAY * 0.6); // frost
    else if (C.growing) {
      // beds need water: rain does it, otherwise from the barrels, else the drinking water
      const need = s.garden * 0.35 * step / DAY;
      let watered = C.rain > 0.1;
      if (!watered && s.raw >= need) { s.raw -= need; watered = true; }
      else if (!watered && (this.districts[s.district].water || s.well)) watered = true;
      else if (!watered && s.water > s.res * 3) { s.water -= need; watered = true; }
      if (watered) { const q0 = Math.floor(s.grow * 5); s.ghp = Math.min(1, s.ghp + step / DAY); s.grow += step * (1 + (this.game.society ? this.game.society.lvlB(b, 'farmer') : 0) * 0.6) / (DAY * 2.2); if (Math.floor(s.grow * 5) !== q0) this.gearDirty = true; }
      else s.ghp -= step / (DAY * (C.drought ? 1 : 2));
      if (s.grow >= 1) { s.grow = 0; s.food += s.garden * 3; this.harvests++; this.game.stats.harvests++; }
    }
    if (s.ghp <= 0) { s.garden = 0; this.gardensLost++; this.gearDirty = true; return; }
    if (was !== s.ghp > 0.45) this.gearDirty = true;
  }

  /** a tree within reach of the door that nobody is already cutting */
  pickTree(door) {
    const P = this.game.peds;
    let best = null, bd = 1e9;
    this.game.props.query(door.x, door.z, 110, (p, d) => {
      if ((p.kind !== 'tree' && p.kind !== 'pine') || !p.alive || (p.claimed && this.time - p.claimed < 120)) return;
      if (!P.walkable(p.x, p.z)) return;
      if (d < bd && !P.zombieNear(p.x, p.z, 20)) { bd = d; best = p; }
    });
    return best;
  }

  /** rain barrels and vegetable beds on roofs and in back yards */
  updateGear() {
    this.gearDirty = false;
    const g = this.game;
    if (!this.gear) {
      const mk = (geo, color, n) => {
        const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, vertexColors: !!geo.attributes.color }), n);
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
        m.castShadow = true; m.receiveShadow = true; m.count = 0; g.scene.add(m); m.userData.base = new THREE.Color(color);
        return m;
      };
      this.gear = {
        barrel: mk(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 10).translate(0, 0.55, 0), 0x3f78b8, 1200),
        filt: mk(new THREE.CylinderGeometry(0.4, 0.4, 1.5, 10).translate(0, 0.75, 0), 0xcfc6ae, 400),
        bed: mk(new THREE.BoxGeometry(1, 0.3, 1).translate(0, 0.15, 0), 0x6b4a2e, 1200),
        plant: mk(new THREE.BoxGeometry(0.75, 0.6, 0.85).translate(0, 0.3, 0), 0x5fae3a, 1200),
        genset: mk(gensetGeometry(), 0x5b6450, 64),
      };
    }
    const { barrel, bed, plant, filt } = this.gear, m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
    let nb = 0, ng = 0, nf = 0;
    for (const b of g.buildings.list) {
      const s = b.sv;
      if ((!s.collector && !s.garden && !s.filter) || !this.intact(b)) continue;
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      // flat roofs get the gear on top; houses with pitched roofs put it in the yard behind
      let ox = cx, oz = cz, y = b.max.y, ax = 1, az = 0;
      if (!s.flat) {
        const dx = cx - s.door.x, dz = cz - s.door.z, d = Math.hypot(dx, dz) || 1;
        const half = Math.abs(dx) > Math.abs(dz) ? (b.max.x - b.min.x) / 2 : (b.max.z - b.min.z) / 2;
        ox = cx + dx / d * (half + 2.2); oz = cz + dz / d * (half + 2.2); y = g.rubble.get(ox, oz); ax = -dz / d; az = dx / d;
      } else { const ix = b.nx >> 1, iz = b.nz >> 1; ox = b.x0 + (ix + 0.5) * 3; oz = b.z0 + (iz + 0.5) * 3; y = BLOCK_Y + b.heights[ix + iz * b.nx] * FLOOR_H + 0.3; }
      if (s.collector) {
        const k = Math.min(4, 1 + Math.floor(s.collector / 12));
        for (let j = 0; j < k && nb < barrel.instanceMatrix.count; j++) {
          v.set(ox + ax * (j - k / 2) * 1.1 + (s.flat ? 1.5 : 0), y, oz + az * (j - k / 2) * 1.1 - (s.flat ? 1.5 : 0));
          m.compose(v, q, sc.set(1, 1, 1)); barrel.setMatrixAt(nb, m); barrel.setColorAt(nb, barrel.userData.base); nb++;
        }
      }
      if (s.filter && nf < 400) {
        // a tall drum of sand and charcoal beside the barrels
        v.set(ox - ax * 2.6 + (s.flat ? 1.5 : 0), y, oz - az * 2.6 - (s.flat ? 1.5 : 0));
        m.compose(v, q, sc.set(1, 1, 1)); filt.setMatrixAt(nf, m); filt.setColorAt(nf, filt.userData.base); nf++;
      }
      if (s.garden) {
        c.copy(plant.userData.base); if (s.ghp < 0.45) c.setHex(0xa08a48); // withering
        for (let j = 0; j < s.garden && ng < bed.instanceMatrix.count; j++) {
          v.set(ox - ax * (j - s.garden / 2) * 1.6 - (s.flat ? 2 : 0) - az * 2.2, y, oz - az * (j - s.garden / 2) * 1.6 + (s.flat ? 2 : 0) + ax * 2.2);
          q.setFromAxisAngle(_up, Math.atan2(ax, az));
          m.compose(v, q, sc.set(1.3, 1, 2.6)); bed.setMatrixAt(ng, m); bed.setColorAt(ng, bed.userData.base);
          v.y += 0.25; m.compose(v, q, sc.set(1.3, 0.15 + Math.min(1, s.grow) * (s.ghp < 0.45 ? 0.4 : 1), 2.6)); plant.setMatrixAt(ng, m); plant.setColorAt(ng, c);
          ng++;
        }
        q.identity();
      }
    }
    // generator sets: on the roof of flat-roofed buildings, in the yard behind the others
    const { genset } = this.gear;
    let nG = 0;
    for (const b of g.buildings.list) {
      const s = b.sv;
      if (!s.gen || !this.intact(b) || nG >= 64) { if (s.gen) s.genPos = null; continue; }
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      let x, y, z, rot = 0;
      if (s.flat) {
        // the corner cell away from the door, on top of whatever height it has there
        const ix = s.door.x > cx ? Math.min(1, b.nx - 1) : Math.max(0, b.nx - 2), iz = s.door.z > cz ? Math.min(1, b.nz - 1) : Math.max(0, b.nz - 2);
        x = b.x0 + (ix + 0.5) * 3; z = b.z0 + (iz + 0.5) * 3; y = BLOCK_Y + b.heights[ix + iz * b.nx] * FLOOR_H + 0.25;
        if (!b.heights[ix + iz * b.nx]) { x = cx; z = cz; y = b.max.y - 2.7; }
      } else {
        const dx = cx - s.door.x, dz = cz - s.door.z, d = Math.hypot(dx, dz) || 1;
        const half = Math.abs(dx) > Math.abs(dz) ? (b.max.x - b.min.x) / 2 : (b.max.z - b.min.z) / 2;
        x = cx + dx / d * (half + 1.6) - dz / d * 3; z = cz + dz / d * (half + 1.6) + dx / d * 3; y = g.rubble.get(x, z); rot = Math.atan2(dx, dz) + Math.PI / 2;
      }
      const k = s.gen.portable ? 0.45 : s.gen.kw >= 200 ? 1.35 : 1;
      q.setFromAxisAngle(_up, rot);
      m.compose(v.set(x, y, z), q, sc.set(k, k, k)); genset.setMatrixAt(nG, m); genset.setColorAt(nG, genset.userData.base); nG++;
      s.genPos = { x, y: y + (k - 1) * 1.6, z, ex: Math.cos(rot) * 0.9 * k, ez: -Math.sin(rot) * 0.9 * k };
    }
    q.identity();
    genset.count = nG; genset.instanceMatrix.needsUpdate = true; if (genset.instanceColor) genset.instanceColor.needsUpdate = true;
    barrel.count = nb; bed.count = ng; plant.count = ng; filt.count = nf; filt.instanceMatrix.needsUpdate = true; if (filt.instanceColor) filt.instanceColor.needsUpdate = true;
    barrel.instanceMatrix.needsUpdate = true; bed.instanceMatrix.needsUpdate = true; plant.instanceMatrix.needsUpdate = true;
    if (plant.instanceColor) plant.instanceColor.needsUpdate = true;
    if (barrel.instanceColor) barrel.instanceColor.needsUpdate = true;
    if (bed.instanceColor) bed.instanceColor.needsUpdate = true;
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
      el.querySelector('.cl-pop').textContent = `${s.res} inside${s.out ? ` · ${s.out} out` : ''} · ${Math.round(s.ammo)} rds, ${this.rank(c)}` + (s.firing ? ' · firing!' : '');
      el.querySelector('.cl-pw').textContent = this.districts[s.district].on ? '⚡ grid' : s.genOn ? `⚡ generator ${this.genHours(s)}` : s.diesel > 0 ? 'generator off' : 'no fuel';
      const days = (q) => Math.min(100, (q / Math.max(1, s.res)) * 25);
      el.querySelector('.f span').style.width = days(s.food) + '%';
      el.querySelector('.w span').style.width = days(s.water) + '%';
      el.querySelector('.d span').style.width = (s.barricade / s.maxBar) * 100 + '%';
    }
  }

  /** hours of running time left in the tank (and the cans) */
  genHours(s) { const h = ((s.diesel + s.fuel) / s.gen.rate) * 24; return h >= 48 ? `${Math.round(h / 24)} d` : `${Math.max(0, Math.round(h))} h`; }

  rank(b) { const k = this.skill(b); return k > 0.65 ? 'veteran' : k > 0.35 ? 'trained' : 'rookie'; }

  /** text for the building tooltip */
  describe(b) {
    const s = b.sv;
    if (!s) return '';
    const per = Math.max(1, s.res);
    const d = (q) => (s.res ? `${(q / per).toFixed(1)} d` : Math.round(q));
    const dist = this.districts[s.district];
    const parts = b.type === 'Boathouse' ? [`Fish ${Math.round(s.food)}`, 'Lake water'] : [`Food ${d(s.food)}`, `Water ${s.well ? 'well' : d(s.water)}`];
    if (s.raw >= 1 && b.type !== 'Boathouse') parts.push(`Rainwater ${Math.round(s.raw)}`);
    if (s.meds >= 1) parts.push(`Meds ${Math.round(s.meds)}`);
    if (s.wood >= 1) parts.push(`Wood ${Math.round(s.wood)}`);
    if (s.ammo >= 1) parts.push(`Ammo ${Math.round(s.ammo)}`);
    parts.push(this.powered(b) ? (s.genOn ? 'Generator power' : 'Power on') : 'No power');
    if (s.gen && !s.gen.portable) parts.push(`Standby generator ${s.gen.kw} kW, ${Math.round((s.diesel + s.fuel) * 20)} l diesel (${this.genHours(s)})`);
    if (this.outbreakT >= 0 && !s.well) parts.push(dist.water ? 'Taps on' : 'Taps dry');
    const gear = [];
    if (s.collector) gear.push('rain barrels');
    if (s.filter) gear.push('water filter');
    if (s.garden) gear.push(s.ghp < 0.45 ? 'garden withering' : `garden ${Math.round(s.grow * 100)}%`);
    if (s.burning) gear.push('fire lit');
    if (s.sick) gear.push(`${s.sick} sick`);
    if (this.game.hygiene && s.res) gear.push(...this.game.hygiene.describe(s));
    if (gear.length) parts.push(gear.join(', '));
    let who = s.res ? `${s.res} survivor${s.res > 1 ? 's' : ''} · barricade ${Math.round(s.barricade * 100)}%` : '';
    if (s.res && s.ammo >= 1) who += ` · ${this.rank(b)} shooters`;
    if (this.game.peds.occZ[b.id]) who = `${this.game.peds.occZ[b.id]} zombie${this.game.peds.occZ[b.id] > 1 ? 's' : ''} inside`;
    const grp = this.game.groups ? this.game.groups.describe(b) : '';
    return { line: parts.join(' · '), who, grp, camp: s.camp ? (s.overrun ? 'Camp (overrun)' : 'Survivor camp') : '' };
  }
}
