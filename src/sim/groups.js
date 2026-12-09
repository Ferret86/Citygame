import * as THREE from 'three';
import { CITY_HALF, SPACING, HALF_ROAD, BLOCK_Y, FLOOR_H, CELL } from '../config.js';
import { rand } from '../util/rng.js';
import { PartBuilder } from '../util/geometry.js';
import { K } from '../world/ground.js';
import { Society } from './society.js';
import { Motor } from './motor.js';
import { initMood, assess, moodLine, fearWord, contentWord, hopeWord } from './morale.js';

const DAY = 480;
const BAND = HALF_ROAD + 3.3;      // street + sidewalk band around each road
const SEG = 3;                      // wall segment length (m)
const HUMAN = 0, ZOMBIE = 2;
const HIDE = 4;
const T_SALV = 6, T_BUILD = 7;
// what one metre of each stage needs: material per metre, person-seconds of work per metre, hit points per metre
const STAGE = [
  null,
  { name: 'barricade', cost: 1.0, work: 9, hp: 45 },     // junk, furniture, pallets, car doors - or an abatis of felled trees
  { name: 'palisade', cost: 1.6, work: 16, hp: 130 },    // sharpened logs dug in, rails and a firing step
  { name: 'wall', cost: 3.0, work: 26, hp: 420 },        // rubble and brick core faced with sandbags, walkway behind
];
const EARTH = { cost: 0.6, work: 55 };                  // or an earth rampart with a timber revetment: little to carry, a lot of digging
const MAT = ['junk', 'timber', 'stone'];
const CARRY = { junk: 2.5, timber: 3, stone: 3 };       // one load per person (~30 kg)
const SOFT = new Set([K.GRASS, K.SOIL, K.FIELD, K.HEDGE, K.PATH, K.SAND]);
const SURNAMES = ['Adeyemi', 'Bauer', 'Carver', 'Dvořák', 'Eriksen', 'Ferreira', 'Galloway', 'Hoffmann', 'Ishikawa', 'Jovanović', 'Kerr', 'Laurent', 'Mbeki', 'Nowak', 'Olsen', 'Pacheco', 'Quinlan', 'Reyes', 'Schmidt', 'Thorne', 'Ueda', 'Vasquez', 'Wolff', 'Xu', 'Yildiz', 'Zielinski', 'Achterberg', 'Bianchi', 'Castillo', 'Doyle', 'Engel', 'Fontaine', 'Grant', 'Horvat', 'Ivanova', 'Jansen', 'Kaplan', 'Lund', 'Mercer', 'Nilsen', 'Oyelaran', 'Park', 'Rossi', 'Sandoval', 'Tran', 'Ulrich', 'Varela', 'Wright', 'Young', 'Zimmer', 'Asante', 'Bergström', 'Chen', 'Dimitrov', 'Ekström', 'Fraser', 'Gallo', 'Hughes', 'Iqbal', 'Juarez', 'Kovač', 'Lambert', 'Moretti', 'Nyberg', 'Ortiz', 'Pereira', 'Rasmussen', 'Silva', 'Toivonen', 'Vogel', 'Novak', 'Brennan', 'Okafor', 'Lindqvist', 'Marchetti', 'Kowalski', 'Haddad', 'Fischer', 'Moreau', 'Tanaka', 'Delgado', 'Murphy', 'Petrov', 'Svensson',
  'Weber', 'Costa', 'Nakamura', 'Duarte', 'Abbott', 'Rahman', 'Byrne', 'Kaya', 'Larsen', 'Ortega', 'Quinn', 'Varga', 'Walsh', 'Yilmaz', 'Hale', 'Ibsen', 'Jensen', 'Keller'];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// ------------------------------------------------------------------ models (3 m long along x, outside towards +z)
function junkGeometry() {
  const b = new PartBuilder();
  b.box(1.2, 0.14, 1.0, -0.95, 0.07, 0, { color: 0x9c7b52 }); b.box(1.2, 0.14, 1.0, -0.95, 0.22, 0.05, { color: 0x8c6c45 }); // pallets
  b.box(1.2, 0.14, 1.0, -0.9, 0.37, -0.05, { color: 0x9c7b52 });
  b.box(0.8, 0.8, 0.8, 0.05, 0.4, -0.1, { color: 0x7d6446 }); b.box(0.6, 0.55, 0.6, 0.2, 1.07, -0.05, { color: 0x8a6c4a }); // crates
  b.box(0.7, 1.35, 0.6, 1.05, 0.68, -0.1, { color: 0xd8d6cf });                               // a fridge
  b.add(new THREE.BoxGeometry(1.1, 0.9, 0.08), { color: 0x8e3b2f, pos: [-0.4, 0.75, 0.42], rot: [0.25, 0.1, 0.12] }); // car door
  const tyre = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10);
  b.add(tyre, { color: 0x1f1f1f, pos: [0.65, 0.12, 0.35] }); b.add(tyre, { color: 0x1f1f1f, pos: [0.65, 0.36, 0.35] });
  b.box(3.0, 0.16, 0.05, 0, 0.55, 0.47, { color: 0x6e5236 }); b.box(3.0, 0.16, 0.05, 0, 1.0, 0.47, { color: 0x6e5236 }); // planks nailed across
  b.add(new THREE.BoxGeometry(1.4, 0.05, 0.05), { color: 0x6b6b6b, pos: [-1.0, 1.15, 0.5], rot: [0, 0, 0.5] }); // rebar
  return b.build();
}
function abatisGeometry() {
  const b = new PartBuilder();
  const log = new THREE.CylinderGeometry(0.2, 0.24, 3.1, 7).rotateZ(Math.PI / 2);
  b.add(log, { color: 0x6b4e32, pos: [0, 0.24, -0.2] }); b.add(log, { color: 0x5e4430, pos: [0.15, 0.62, -0.35] });
  // sharpened branches pointing out at the attackers
  for (let k = 0; k < 7; k++) {
    const x = -1.35 + k * 0.45;
    b.add(new THREE.CylinderGeometry(0.03, 0.07, 1.6, 5), { color: 0x7a5a3a, pos: [x, 0.75, 0.45], rot: [1.05, 0, (k % 2 ? 0.25 : -0.2)] });
  }
  b.box(0.9, 0.5, 0.7, -0.9, 0.95, -0.25, { color: 0x4f6b32 }); b.box(0.8, 0.4, 0.6, 0.9, 0.9, -0.3, { color: 0x58733a }); // leaves still on
  return b.build();
}
function palisadeGeometry() {
  const b = new PartBuilder();
  for (let k = 0; k < 9; k++) {
    const x = -1.33 + k * 0.333, h = 2.55 + ((k * 37) % 7) * 0.05;
    b.add(new THREE.CylinderGeometry(0.155, 0.17, h, 7), { color: k % 3 ? 0x7a5c3c : 0x6c5034, pos: [x, h / 2, 0] });
    b.add(new THREE.ConeGeometry(0.155, 0.38, 7), { color: 0x8a6b48, pos: [x, h + 0.19, 0] });
  }
  b.box(3.0, 0.14, 0.12, 0, 0.7, -0.24, { color: 0x5e4430 }); b.box(3.0, 0.14, 0.12, 0, 2.05, -0.24, { color: 0x5e4430 }); // rails
  b.box(3.0, 0.1, 0.6, 0, 1.25, -0.55, { color: 0x6e5236 });                                    // firing step
  for (const x of [-1.2, 1.2]) b.box(0.12, 1.25, 0.12, x, 0.62, -0.8, { color: 0x5e4430 });
  return b.build();
}
function wallGeometry() {
  const b = new PartBuilder();
  b.box(3.0, 2.5, 1.1, 0, 1.25, 0, { color: 0x8b8378 });                  // rubble and brick core
  for (let r = 0; r < 8; r++) for (let k = 0; k < 6; k++) {                // sandbag courses on the face
    const x = -1.25 + k * 0.5 + (r % 2 ? 0.25 : 0);
    if (x > 1.3) continue;
    b.box(0.48, 0.27, 0.32, x, 0.16 + r * 0.3, 0.66, { color: r % 2 ? 0xb9a67b : 0xaf9c70 });
  }
  for (let k = 0; k < 3; k++) b.box(0.7, 0.4, 1.0, -1.0 + k * 1.0, 2.7, 0.05, { color: 0xb3a173 }); // crenels
  b.box(3.0, 1.2, 0.9, 0, 0.6, -1.0, { color: 0x7d7468 });                // walkway behind
  return b.build();
}
function earthGeometry() {
  const b = new PartBuilder();
  for (let k = 0; k < 10; k++) b.box(0.29, 2.3, 0.08, -1.35 + k * 0.3, 1.15, 0.75, { color: k % 2 ? 0x6e5236 : 0x654a30 }); // revetment planks
  for (const x of [-1.2, 0, 1.2]) b.box(0.2, 2.6, 0.2, x, 1.3, 0.86, { color: 0x5a4028 });
  b.box(3.0, 2.2, 1.4, 0, 1.1, 0, { color: 0x6b5a3a });                   // rammed earth
  b.box(3.0, 1.3, 1.4, 0, 0.65, -1.3, { color: 0x75633f });               // the bank behind, also the firing step
  for (let k = 0; k < 5; k++) b.box(0.55, 0.28, 0.4, -1.2 + k * 0.6, 2.35, 0.3, { color: 0xb3a173 }); // sandbag parapet
  return b.build();
}
function gateGeometry() {
  const b = new PartBuilder();
  for (const x of [-1.45, 1.45]) b.box(0.32, 3.3, 0.32, x, 1.65, 0, { color: 0x5a4028 });
  b.box(3.2, 0.3, 0.32, 0, 3.15, 0, { color: 0x5a4028 });
  for (const s of [-1, 1]) {
    for (let k = 0; k < 6; k++) b.box(0.22, 2.5, 0.08, s * (0.15 + k * 0.23), 1.35, 0.05, { color: k % 2 ? 0x7a5c3c : 0x6c5034 });
    b.add(new THREE.BoxGeometry(1.6, 0.14, 0.06), { color: 0x5e4430, pos: [s * 0.72, 1.35, 0.12], rot: [0, 0, s * 0.95] }); // brace
    b.box(1.4, 0.14, 0.06, s * 0.72, 0.4, 0.12, { color: 0x5e4430 }); b.box(1.4, 0.14, 0.06, s * 0.72, 2.3, 0.12, { color: 0x5e4430 });
  }
  return b.build();
}
function towerGeometry() {
  const b = new PartBuilder();
  for (const [x, z] of [[-1.1, -1.1], [1.1, -1.1], [1.1, 1.1], [-1.1, 1.1]]) b.box(0.2, 4.6, 0.2, x, 2.3, z, { color: 0x5e4430 });
  b.add(new THREE.BoxGeometry(0.08, 3.2, 0.08), { color: 0x5e4430, pos: [0, 2.2, 1.1], rot: [0, 0, 0.6] }); // cross bracing
  b.add(new THREE.BoxGeometry(0.08, 3.2, 0.08), { color: 0x5e4430, pos: [1.1, 2.2, 0], rot: [0.6, 0, 0] });
  b.box(2.8, 0.15, 2.8, 0, 4.0, 0, { color: 0x7a5c3c });
  for (const [w, d, x, z] of [[2.8, 0.08, 0, 1.36], [2.8, 0.08, 0, -1.36], [0.08, 2.8, 1.36, 0], [0.08, 2.8, -1.36, 0]]) b.box(w, 0.9, d, x, 4.5, z, { color: 0x6c5034 });
  for (const [x, z] of [[-1.3, -1.3], [1.3, -1.3], [1.3, 1.3], [-1.3, 1.3]]) b.box(0.1, 1.6, 0.1, x, 4.85, z, { color: 0x5e4430 });
  b.add(new THREE.ConeGeometry(2.3, 1.0, 4).rotateY(Math.PI / 4), { color: 0x4f5a3a, pos: [0, 6.1, 0] }); // tarp roof
  b.box(0.5, 0.25, 0.5, 0, 4.25, 0.9, { color: 0xfff1c8, emit: 2.5 }); // lantern
  for (let k = 0; k < 8; k++) b.box(0.5, 0.06, 0.06, -1.4, 0.4 + k * 0.48, 0, { color: 0x6e5236 }); // ladder rungs
  return b.build();
}
function stockGeometry(kind) {
  const b = new PartBuilder();
  if (kind === 'timber') {
    const log = new THREE.CylinderGeometry(0.2, 0.2, 3, 7).rotateZ(Math.PI / 2);
    for (let r = 0; r < 3; r++) for (let k = 0; k < 4 - r; k++) b.add(log, { color: (r + k) % 2 ? 0x7a5a3a : 0x6b4e32, pos: [0, 0.2 + r * 0.35, -0.6 + k * 0.4 + r * 0.2] });
  } else if (kind === 'stone') {
    b.add(new THREE.CylinderGeometry(0.3, 1.5, 1.0, 7), { color: 0x8c857b, pos: [0, 0.5, 0] });
    for (let k = 0; k < 5; k++) b.box(0.45, 0.2, 0.25, -0.8 + k * 0.4, 0.1, 1.2, { color: 0xa0533e }); // bricks
    for (let k = 0; k < 4; k++) b.box(0.48, 0.27, 0.32, -0.6 + k * 0.5, 0.14, -1.3, { color: 0xb9a67b }); // filled sandbags
  } else {
    b.box(1.1, 0.7, 0.9, -0.6, 0.35, 0, { color: 0x7d6446 }); b.box(0.9, 0.5, 0.8, 0.55, 0.25, 0.2, { color: 0xc9c4ba });
    b.add(new THREE.BoxGeometry(1.2, 0.9, 0.08), { color: 0x2f5f8f, pos: [0.3, 0.6, -0.4], rot: [0.3, 0.4, 0] });
    b.box(1.4, 0.14, 1.0, 0, 0.77, 0, { color: 0x9c7b52 });
  }
  return b.build();
}

/**
 * Survivor groups. People holed up together form a group with a name and a
 * leader; small households join bigger groups nearby, and some groups decide
 * the city is a death trap and trek out to a farm or village. A group of
 * four or more fortifies: it boards up its building together, then rings it
 * with a wall that it builds up in stages - a barricade of junk (or an abatis
 * of felled trees), a palisade of logs, and finally a rubble-and-sandbag wall
 * (or an earth rampart) with watchtowers and a gate. Material has to be found
 * and carried home: furniture and car parts in town, rubble from wrecked
 * buildings, timber from barns and the woods outside town. Building is loud
 * work done by day. The dead pound on the wall; the people behind it kill
 * them through the gaps and shoot from the walkway, and repair what breaks.
 */
export class Groups {
  constructor(game) {
    this.game = game;
    this.soc = new Society(game, this);
    game.society = this.soc;
    this.motor = new Motor(game, this);
  }
  surname() { return SURNAMES[(rand() * SURNAMES.length) | 0]; }
  /** a family name no other group is using */
  freshName() {
    const used = new Set(this.list.map((g) => g.name));
    for (let k = 0; k < 30; k++) { const n = this.surname(); if (!used.has(n)) return n; }
    return this.surname();
  }

  build(scene) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true });
    const mk = (geo, n) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.count = 0;
      scene.add(m); return m;
    };
    this.mesh = {
      junk: mk(junkGeometry(), 2400), abatis: mk(abatisGeometry(), 1600), palisade: mk(palisadeGeometry(), 2400),
      stone: mk(wallGeometry(), 1800), earth: mk(earthGeometry(), 1200), gate: mk(gateGeometry(), 80), tower: mk(towerGeometry(), 320),
      sJunk: mk(stockGeometry('junk'), 80), sTimber: mk(stockGeometry('timber'), 80), sStone: mk(stockGeometry('stone'), 80),
    };
    // boards nailed over the ground-floor windows of barricaded buildings
    this.planks = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.24, 0.05), new THREE.MeshStandardMaterial({ color: 0x8a6a46, roughness: 0.95 }), 12000);
    this.planks.castShadow = true; this.planks.frustumCulled = false; this.planks.count = 0;
    scene.add(this.planks);
    // selection highlight: a tinted ground area, a glowing edge and the home building's outline
    this.hl = new THREE.Group(); this.hl.visible = false; scene.add(this.hl);
    const hm = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.hlArea = new THREE.Mesh(new THREE.BufferGeometry(), hm(0xffb347, 0.16));
    this.hlEdge = new THREE.Mesh(new THREE.BufferGeometry(), hm(0xffc35a, 0.85));
    this.hlBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9, depthTest: false }));
    this.hlArea.renderOrder = 2; this.hlEdge.renderOrder = 3; this.hlBox.renderOrder = 4;
    this.hlRel = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.hlRel.renderOrder = 3;
    this.hl.add(this.hlArea, this.hlEdge, this.hlBox, this.hlRel);
    this.sel = null; this.selKey = '';
    this.labels = document.createElement('div');
    this.labels.className = 'camp-labels';
    document.getElementById('hud').appendChild(this.labels);
    this.reset();
  }

  reset() {
    this.list = []; this.comps = []; this.time = 0; this.thinkT = 0; this.defT = 0; this.plankT = 0; this.nextId = 1;
    this.dirty = true; this.plankKey = '';
    this.sel = null; this.selKey = ''; if (this.hl) this.hl.visible = false;
    this.soc.reset(); this.motor.reset();
    this.labels.innerHTML = '';
    for (const b of this.game.buildings.list) if (b.sv) { b.sv.grp = null; b.sv.reinf = 0; }
    for (const M of Object.values(this.mesh)) M.count = 0;
    this.planks.count = 0;
  }

  // ------------------------------------------------------------------ helpers
  get P() { return this.game.peds; }
  get S() { return this.game.survival; }
  inCity(x, z) { return Math.abs(x) < CITY_HALF + BAND && Math.abs(z) < CITY_HALF + BAND; }
  center(b) { return { x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 }; }
  night() { return this.game.env.state.night > 0.5; }
  size(g) { return g.home.sv.res + g.home.sv.out; }
  say(g, key, text, toast = false, kind) {
    if (g.said[key] && this.time - g.said[key] < 120) return;
    g.said[key] = this.time;
    this.game.ui.radio('civil', text, toast, kind);
  }
  matOf(s) { return (s.junk || 0) + (s.timber || 0) + (s.stone || 0); }

  create(b) {
    const c = this.center(b), rural = !this.inCity(c.x, c.z);
    const g = {
      id: this.nextId++, name: this.freshName(), home: b, founded: this.time, said: {}, comp: null, noCompT: 0, lastMove: this.time,
      // some would rather get out of the city: wood, wells, fields and fewer of the dead
      pref: rural ? 'country' : rand() < 0.35 ? 'country' : 'town', label: null,
    };
    initMood(g, rand);
    b.sv.grp = g; this.list.push(g);
    return g;
  }

  // ------------------------------------------------------------------ the main loop
  update(dt) {
    const G = this.game;
    this.time += dt;
    this.drawSelection();
    if (!G.started || !this.S.alert) { if (this.dirty) this.draw(); return; }
    if ((this.defT -= dt) <= 0) { this.defT = 0.5; for (const c of this.comps) this.defend(c, 0.5); }
    if ((this.thinkT -= dt) <= 0) { this.thinkT = 0.5; this.think(); }
    this.motor.update(dt); // a quarter of the groups each time: every group every 2 s
    if ((this.plankT -= dt) <= 0) { this.plankT = 3; this.drawPlanks(); }
    if (this.dirty) this.draw();
    this.updateLabels();
  }

  think() {
    const P = this.P, B = this.game.buildings.list;
    // who is out on group work (one pass over everyone)
    for (const g of this.list) { g.salv = 0; g.crew = 0; }
    for (let i = 0; i < P.count; i++) {
      if (P.zom[i] !== HUMAN || P.home[i] < 0) continue;
      const g = B[P.home[i]].sv.grp; if (!g) continue;
      if (P.task[i] === T_SALV) g.salv++; else if (P.task[i] === T_BUILD) g.crew++;
    }
    // form groups in every occupied shelter; drop the ones that are gone
    for (const b of B) {
      const s = b.sv;
      if (s.res + s.out > 0) { if (!s.grp) this.create(b); continue; }
      if (s.grp && s.grp.home === b) this.dissolve(s.grp);
    }
    this.phase = ((this.phase || 0) + 1) & 3;
    for (const g of [...this.list]) {
      if (g.home.sv.grp !== g || (g.id & 3) !== this.phase) continue;
      assess(this, g, 2);
      if (this.consequences(g)) continue;
      const n = this.size(g);
      if (n <= 3 && this.merge(g)) continue;
      if (g.pref === 'country' && this.relocate(g)) continue;
      this.fortify(g);
      if (g.comp) this.work(g);
      else if (n >= 4 && g.mood.hope > 0.15 && this.time - g.founded > 30 && this.time > g.noCompT && this.S.intact(g.home) && !g.home.sv.overrun) this.plan(g);
    }
    if (this.phase === 0) this.soc.think();
    if (this.phase === 2) this.motor.think();
  }

  /** the people of g who are at home and free to go somewhere */
  homeFolk(g) {
    const P = this.P, b = g.home, out = [];
    let h = P.headH[b.id];
    while (h >= 0) { const nx = P.nextH[h]; if (P.zom[h] === HUMAN && P.home[h] === b.id && P.state[h] === HIDE && !P.task[h]) out.push(h); h = nx; }
    return out;
  }

  /** what the mood does to the group: screams in panic, quarrels, people walking out */
  consequences(g) {
    const P = this.P, b = g.home, s = b.sv, m = g.mood, n = this.size(g), d = s.door;
    // panic: someone loses it, and the dead hear
    if (m.fear > 0.78 && s.res && rand() < (m.fear - 0.7) * 0.8) {
      P.makeNoise(b.id, d.x, d.z, 55, true);
      if (this.game.isVisible(d.x, d.z)) this.say(g, 'panic', `Screaming from ${b.name}: the ${g.name} group is panicking`, false, 'warn');
    }
    if (this.night() || P.zombieNear(d.x, d.z, 30)) return false;
    // given up: a few walk out to a group that seems to be doing better, or anywhere
    if (m.hope < 0.2 && m.content < 0.32) g.lowT += 2; else g.lowT = Math.max(0, g.lowT - 1);
    if (g.lowT > 90 && n >= 2 && rand() < 0.06) {
      const folk = this.homeFolk(g);
      const k = Math.min(folk.length, 1 + ((rand() * Math.max(1, n / 4)) | 0));
      let best = null, bs = (m.content + m.hope - m.fear) + 0.25;
      for (const h of this.list) {
        if (h === g || h.home.sv.overrun) continue;
        const hs = h.home.sv, dd = Math.hypot(hs.door.x - d.x, hs.door.z - d.z);
        if (dd > 500 || this.P.occH[h.home.id] + k > hs.cap) continue;
        const sc = h.mood.content + h.mood.hope - h.mood.fear - dd / 2000;
        if (sc > bs) { bs = sc; best = h; }
      }
      const t = best ? best.home : this.S.pickShelter(d.x, d.z, b.id);
      if (t && k > 0) {
        for (let j = 0; j < k; j++) { const i = folk[j]; P.carryF[i] = Math.min(2, s.food / n); s.food -= P.carryF[i]; P.moveTo(i, t); }
        g.left += k; g.lowT = 40;
        if (best) { best.joined += k; best.recentJoin = this.time; }
        if (g.soc) this.soc.ev(g, `${k} gave up and left${best ? ` for the ${best.name} group` : ''}`);
        this.say(g, 'desert', best ? `${k} of the ${g.name} group have given up on ${b.name} and gone over to the ${best.name} group`
          : `${k} of the ${g.name} group have given up and left ${b.name}`, false, 'warn');
        return true;
      }
    }
    // quarrels over food and space: a faction splits off and finds its own place
    const crowd = n / Math.max(3, s.cap);
    if (n >= 8 && m.content < 0.22 && (crowd > 1.05 || g.foodD < 1.5) && rand() < 0.025 * (1.5 - m.hope)) {
      const k = Math.round(n * (0.25 + rand() * 0.2));
      if (this.splitOff(g, k, `Quarrel over ${g.foodD < 1.5 ? 'food' : 'space'} at ${b.name}: ${k} people split from the ${g.name} group`)) return true;
    }
    return false;
  }

  /** k people leave g together with their share and find a place of their own */
  splitOff(g, k, msg) {
    const P = this.P, b = g.home, s = b.sv, d = s.door, n = Math.max(1, this.size(g));
    const folk = this.homeFolk(g); k = Math.min(folk.length, k);
    const t = this.S.pickShelter(d.x, d.z, b.id);
    if (!t || k < 2 || t.sv.grp === g) return false;
    const share = s.food * k / n;
    for (let j = 0; j < k; j++) { const i = folk[j]; P.carryF[i] = Math.min(4, share / k); P.carryA[i] = Math.min(6, s.ammo * 0.3 / k); P.moveTo(i, t); }
    s.food = Math.max(0, s.food - share); s.ammo = Math.max(0, s.ammo * 0.7);
    g.left += k; g.shock = Math.min(1, g.shock + 0.15); g.grief += 0.05;
    this.say(g, 'split', msg, false, 'warn');
    if (g.soc) this.soc.ev(g, msg);
    return true;
  }

  /** someone of building bid died (bitten, or of illness) */
  loss(bid, bitten) {
    const b = this.game.buildings.list[bid], g = b && b.sv && b.sv.grp;
    if (!g || !g.mood) return;
    const n = Math.max(1, this.size(g));
    g.losses++; g.lossLog.push(this.time);
    g.grief = Math.min(1.5, g.grief + Math.min(0.6, 1.2 / n + 0.08));
    if (bitten) g.shock = Math.min(1, g.shock + 0.25);
  }
  saved(bid) {
    const b = this.game.buildings.list[bid], g = b && b.sv && b.sv.grp;
    if (g && g.mood) { g.saves++; g.success += 0.05; }
  }

  dissolve(g) {
    const n = g.peak || 0;
    if (n >= 5) this.say(g, 'gone', `The ${g.name} group at ${g.home.name} is gone`, false, 'warn');
    if (g.comp) { g.comp.g = null; g.comp.abandoned = true; }
    g.home.sv.grp = null;
    this.list.splice(this.list.indexOf(g), 1);
    if (g.label) g.label.remove();
  }

  /** move everyone at home in b over to building t, taking their share of the supplies */
  moveAll(b, t) {
    const P = this.P, s = b.sv;
    let h = P.headH[b.id], n = 0;
    const people = [];
    while (h >= 0) { const nx = P.nextH[h]; if (P.zom[h] === HUMAN && P.home[h] === b.id && P.state[h] === HIDE && !P.task[h]) people.push(h); h = nx; }
    const k = people.length || 1;
    for (const i of people) {
      P.carryF[i] = Math.min(4, s.food / k); P.carryW[i] = Math.min(4, s.water / k); P.carryA[i] = Math.min(12, s.ammo / k);
      P.carryM[i] = Math.min(6, s.meds / k); P.carryU[i] = Math.min(1, Math.floor(s.fuel / k));
      s.food -= P.carryF[i]; s.water -= P.carryW[i]; s.ammo -= P.carryA[i]; s.meds -= P.carryM[i]; s.fuel -= P.carryU[i];
      const mk = s.timber > s.junk ? 1 : 0, have = mk ? s.timber : s.junk;
      P.carryMt[i] = Math.min(2, have / k); P.carryK[i] = mk; s[MAT[mk]] -= P.carryMt[i];
      P.moveTo(i, t);
      n++;
    }
    return n;
  }

  /** a small household joins a bigger group nearby, or two small ones band together */
  merge(g) {
    const P = this.P, b = g.home, s = b.sv, d0 = s.door;
    if (s.camp || g.comp || this.time - g.lastMove < 40 || this.night() || rand() > 0.3) return false;
    if (P.zombieNear(d0.x, d0.z, 25) || s.res === 0) return false;
    const n = this.size(g), rural = !this.inCity(d0.x, d0.z);
    let best = null, bs = -1e9;
    for (const h of this.list) {
      if (h === g) continue;
      const hb = h.home, hs = hb.sv;
      if (hs.overrun || P.occZ[hb.id] > 0 || !this.S.intact(hb)) continue;
      const d = Math.hypot(hs.door.x - d0.x, hs.door.z - d0.z);
      if (d > (rural ? 320 : 170)) continue;
      if (P.occH[hb.id] + n > hs.cap) continue;
      // nobody joins a group that is starving or has given up
      if (h.mood && (h.foodD < 1 || h.mood.content + h.mood.hope < 0.45)) continue;
      const hn = this.size(h);
      const strong = hn >= 4 || hs.camp || h.comp;
      // two small households: the one in the poorer building moves to the better one
      const better = hs.cap * 0.5 + Math.min(40, hs.food + hs.water) * 0.5 + hs.barricade * 20 > s.cap * 0.5 + Math.min(40, s.food + s.water) * 0.5 + s.barricade * 20;
      if (!strong && (hn < n || !better || d > 120)) continue;
      const sc = hn * 2 + (h.comp ? 30 + 15 * h.comp.stage : 0) + (hs.camp ? 40 : 0) - d * 0.15 + (h.mood.content + h.mood.hope - h.mood.fear) * 15;
      if (sc > bs && !P.zombieNear(hs.door.x, hs.door.z, 25)) { bs = sc; best = h; }
    }
    if (!best) return false;
    const moved = this.moveAll(b, best.home);
    if (!moved) return false;
    g.lastMove = best.lastMove = this.time;
    best.joined += moved; best.recentJoin = this.time; best.success += 0.04 * moved;
    if (moved >= 2 || this.game.isVisible(d0.x, d0.z)) this.say(best, 'join' + g.id, `${moved} survivor${moved > 1 ? 's' : ''} from ${b.name} join the ${best.name} group at ${best.home.name}`);
    return true;
  }

  /** a group that wants out of the city treks to a farm or a village */
  relocate(g) {
    const P = this.P, b = g.home, s = b.sv, d0 = s.door, n = this.size(g);
    if (!this.inCity(d0.x, d0.z) || n < 4 || n > 30 || s.out > 0) return false;
    if ((g.comp && g.comp.stage >= 1) || this.time - g.founded < DAY * 0.12 || this.time - g.lastMove < 60 || this.night() || rand() > 0.12) return false;
    if (P.zombieNear(d0.x, d0.z, 40)) return false;
    const B = this.game.buildings.list;
    let best = null, bs = -1e9;
    for (const t of B) {
      if (!t.rural || !this.S.intact(t) || t.sv.overrun || P.occZ[t.id] > 0) continue;
      if (P.occH[t.id] + n > Math.max(t.sv.cap, n)) continue;
      const tg = t.sv.grp;
      if (tg && this.size(tg) > 0) continue; // somebody lives there already (they may merge later)
      if (this.comps.some((c) => this.inRect(c.r, t.sv.door.x, t.sv.door.z, 6))) continue;
      const d = Math.hypot(t.sv.door.x - d0.x, t.sv.door.z - d0.z);
      if (d > 700) continue;
      let sc = (t.sv.well ? 30 : 0) + (t.type === 'Farmhouse' ? 25 : t.type === 'Barn' ? -10 : 0) + Math.min(40, t.sv.food) * 0.4 + (t.sv.timber || 0) * 0.3 - d * 0.04;
      if (sc <= bs) continue; // the dead around it can only make it worse
      sc -= P.countZombies(t.sv.door.x, t.sv.door.z, 70) * 8;
      if (sc > bs) { bs = sc; best = t; }
    }
    if (!best || bs < -20) return false;
    best.sv.cap = Math.max(best.sv.cap, n + 4); // they'll squeeze in, sheds and all
    // as many as fit go in the group's vehicles, the rest walk
    const rode = this.motor.convoy(g, b, best);
    const moved = rode + this.moveAll(b, best);
    if (!moved) return false;
    // the group goes with them
    s.grp = null; best.sv.grp = g; g.home = best; g.lastMove = this.time; g.founded = this.time - 20;
    if (g.comp) this.dropComp(g.comp);
    this.say(g, 'trek', `The ${g.name} group (${moved}) is leaving the city for ${best.name}`, true, 'info');
    return true;
  }

  /** boarding up together: more hands, more boards, stronger doors */
  fortify(g) {
    const s = g.home.sv, n = this.size(g);
    g.peak = Math.max(g.peak || 0, n);
    const want = n >= 6 ? 2 : n >= 3 ? 1 : 0;
    if (s.reinf < want && s.res >= 2) {
      const need = 6 + 4 * s.reinf;
      const k = s.junk >= need ? 'junk' : s.timber >= need ? 'timber' : null;
      if (k) {
        s[k] -= need; s.reinf++; s.maxBar = Math.min(1.25, s.maxBar + 0.25); s.strength += 0.6;
        if (this.game.isVisible(s.door.x, s.door.z) || n >= 6) this.say(g, 'reinf' + s.reinf, `The ${g.name} group is ${s.reinf === 1 ? 'boarding up' : 'reinforcing'} ${g.home.name}`);
      } else if (!g.salv && !this.night() && s.res >= 3) this.salvage(g, rand() < 0.5 ? 'junk' : 'timber', 2);
    }
  }

  // ------------------------------------------------------------------ compounds
  inRect(r, x, z, m = 0) { return x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m; }

  /** lay out a ring around the group's home: the city block in town, the house and its yard outside */
  plan(g) {
    const b = g.home, c = this.center(b), T = this.game.terrain, tr = this.game.traffic;
    let r, city = false, comp0 = null;
    // walls somebody else left behind: move in and carry on
    const old = this.comps.find((o) => o.abandoned && this.inRect(o.r, c.x, c.z));
    if (old) {
      old.abandoned = false; old.g = g; g.comp = old; this.dirty = true;
      this.say(g, 'adopt', `The ${g.name} group has taken over the abandoned compound at ${b.name}`);
      return;
    }
    if (this.inCity(c.x, c.z) && Math.abs(c.x) < CITY_HALF && Math.abs(c.z) < CITY_HALF) {
      const i = Math.floor((c.x + CITY_HALF) / SPACING), j = Math.floor((c.z + CITY_HALF) / SPACING);
      const x0 = -CITY_HALF + i * SPACING, z0 = -CITY_HALF + j * SPACING;
      const lot = { x0: x0 + BAND + 0.45, x1: x0 + SPACING - BAND - 0.45, z0: z0 + BAND + 0.45, z1: z0 + SPACING - BAND - 0.45 };
      city = true;
      if (this.size(g) >= 15) {
        // a big group takes the whole block: the buildings along its edge become part of the wall, the gaps get closed
        r = lot;
      } else {
        // a small one fences its own yard, out to the edge of the lot at most
        const m = 4.5;
        r = { x0: Math.max(lot.x0, b.min.x - m), x1: Math.min(lot.x1, b.max.x + m), z0: Math.max(lot.z0, b.min.z - m), z1: Math.min(lot.z1, b.max.z + m) };
      }
      if (this.comps.some((o) => !(r.x1 < o.r.x0 + 1 || r.x0 > o.r.x1 - 1 || r.z1 < o.r.z0 + 1 || r.z0 > o.r.z1 - 1))) { g.noCompT = this.time + 120; return; }
      comp0 = { lot, yard: r !== lot };
    } else {
      // a yard around the house (and the barn, on a farm), pulled in off roads, water and other houses
      const box = { x0: b.min.x, z0: b.min.z, x1: b.max.x, z1: b.max.z };
      if (b.type === 'Farmhouse') for (const o of this.game.buildings.list) {
        if (o.type !== 'Barn' || o.collapsed) continue;
        const oc = this.center(o);
        if (Math.hypot(oc.x - c.x, oc.z - c.z) < 32) { box.x0 = Math.min(box.x0, o.min.x); box.z0 = Math.min(box.z0, o.min.z); box.x1 = Math.max(box.x1, o.max.x); box.z1 = Math.max(box.z1, o.max.z); }
      }
      const bad = (x, z) => {
        const k = tr.gKind(x, z);
        if (k === K.ASPHALT || k === K.WATER || k === K.MARK || k === K.YMARK || k === K.PARKING) return true;
        const o = this.game.tileMap(x, z); if (o && !o.collapsed && o !== b && o.type !== 'Barn') return true;
        if (this.game.structs.gapAt && this.game.structs.gapAt(x, z)) return true;
        return false;
      };
      const edgeBad = (side, m) => {
        for (let t = -m; t <= (side % 2 ? box.z1 - box.z0 : box.x1 - box.x0) + m; t += 1.5) {
          const x = side === 0 ? box.x0 + t : side === 2 ? box.x0 + t : side === 1 ? box.x1 + m : box.x0 - m;
          const z = side === 0 ? box.z0 - m : side === 2 ? box.z1 + m : box.z0 + t;
          if (bad(x, z)) return true;
        }
        return false;
      };
      const m = [9, 9, 9, 9];
      for (let s = 0; s < 4; s++) while (m[s] > 2.2 && edgeBad(s, m[s])) m[s] -= 1;
      r = { x0: box.x0 - m[3], x1: box.x1 + m[1], z0: box.z0 - m[0], z1: box.z1 + m[2] };
      if (this.comps.some((o) => !o.abandoned && !(r.x1 < o.r.x0 - 2 || r.x0 > o.r.x1 + 2 || r.z1 < o.r.z0 - 2 || r.z0 > o.r.z1 + 2))) { g.noCompT = this.time + 120; return; }
    }
    const comp = { g, r, city, yard: !!(comp0 && comp0.yard), lot: comp0 && comp0.lot, segs: [], sides: [], stage: 0, target: 1, towers: [], abandoned: false, attT: -99, breachT: -99, stockAt: null };
    // segments, clockwise: north (z0), east (x1), south (z1), west (x0)
    const corners = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
    for (let s = 0; s < 4; s++) {
      const [ax, az] = corners[s], [bx, bz] = corners[(s + 1) % 4];
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / SEG)), step = len / n;
      const ux = (bx - ax) / len, uz = (bz - az) / len, nx = uz, nz = -ux; // outward normal (clockwise ring)
      const side = { list: [], ax, az, ux, uz, step, n };
      for (let k = 0; k < n; k++) {
        const sx = ax + ux * step * k, sz = az + uz * step * k, ex = sx + ux * step, ez = sz + uz * step;
        const mx = (sx + ex) / 2, mz = (sz + ez) / 2;
        const seg = { comp, side: s, k, ax: sx, az: sz, bx: ex, bz: ez, mx, mz, nx, nz, len: step, stage: 0, prog: 0, hp: 0, maxHp: 0, kind: null, att: -99, covered: false, gap: false, gate: false, rep: false };
        this.classify(seg, b);
        side.list.push(seg); comp.segs.push(seg);
      }
      comp.sides.push(side);
    }
    // the gate: the open segment nearest the door
    let gd = 1e9;
    for (const sg of comp.segs) {
      if (sg.covered || sg.gap) continue;
      const d = Math.hypot(sg.mx - b.sv.door.x, sg.mz - b.sv.door.z);
      if (d < gd) { gd = d; comp.gate = sg; }
    }
    if (comp.gate) comp.gate.gate = true;
    const open = comp.segs.filter((sg) => !sg.covered && !sg.gap).length;
    if (open === 0 || open * SEG > 230) { g.noCompT = this.time + 300; return; } // nothing to close, or far too much
    // the stockpile sits inside, near the door
    const dc = this.center(b), dx = b.sv.door.x - dc.x, dz = b.sv.door.z - dc.z, dd = Math.hypot(dx, dz) || 1;
    comp.stockAt = { x: b.sv.door.x + dz / dd * 4 - dx / dd * (city ? -1.5 : 2), z: b.sv.door.z - dx / dd * 4 - dz / dd * (city ? -1.5 : 2), rot: Math.atan2(dx, dz) };
    if (city) { comp.stockAt.x = Math.max(r.x0 + 2, Math.min(r.x1 - 2, comp.stockAt.x)); comp.stockAt.z = Math.max(r.z0 + 2, Math.min(r.z1 - 2, comp.stockAt.z)); }
    g.comp = comp; this.comps.push(comp); this.dirty = true;
    const where = city ? `the block around ${b.name}` : b.name;
    this.say(g, 'plan', `The ${g.name} group (${this.size(g)}) is starting to wall in ${where}`, this.game.isVisible(b.sv.door.x, b.sv.door.z));
  }

  /** is this stretch already closed by a building, or impossible to build on (road, river)? */
  classify(seg, home) {
    const G = this.game, tr = G.traffic;
    let inB = 0, wet = 0, road = 0;
    for (let t = 0; t <= 4; t++) {
      const x = seg.ax + (seg.bx - seg.ax) * t / 4, z = seg.az + (seg.bz - seg.az) * t / 4;
      const o = G.tileMap(x - seg.nx * 0.6, z - seg.nz * 0.6) || G.tileMap(x, z);
      if (o && !o.collapsed && o.intact > o.total * 0.5) inB++;
      const k = tr.gKind(x, z);
      if (k === K.WATER) wet++;
      if (!seg.comp.city && (k === K.ASPHALT || k === K.MARK || k === K.YMARK)) road++;
    }
    seg.covered = inB >= 3;
    seg.gap = !seg.covered && (wet >= 2 || road >= 2);
    seg.soft = SOFT.has(tr.gKind(seg.mx, seg.mz));
  }

  /** the group lets go of it; what they built stays standing for whoever comes next */
  dropComp(c) {
    c.abandoned = true;
    if (c.g && c.g.home.sv.door0) { c.g.home.sv.door = c.g.home.sv.door0; c.g.home.sv.door0 = null; c.doorMoved = false; }
    if (c.g) c.g.comp = null;
    c.g = null;
    this.dirty = true;
  }

  /** what comes next: repairs first, then the lowest unfinished stretch (from the gate round) */
  nextJob(c, avoid = null) {
    let best = null, bs = 1e9;
    const gate = c.gate || c.segs[0];
    for (const s of c.segs) {
      if (s.covered || s.gap || s === avoid) continue;
      const busy = s.busy > this.time;
      const dmg = s.stage > 0 && s.hp < s.maxHp * 0.6;
      const up = s.stage < c.target;
      if (!dmg && !up) continue;
      const d = Math.hypot(s.mx - gate.mx, s.mz - gate.mz);
      const sc = (dmg ? 0 : 1000) + s.stage * 200 + d + (busy ? 60 : 0) - s.prog * 50;
      if (sc < bs) { bs = sc; best = s; }
    }
    return best;
  }

  /** the material the next stage of segment s needs, and which variant gets built */
  need(c, s) {
    const st = c.g.home.sv;
    if (s.stage > 0 && s.hp < s.maxHp * 0.6) return { kind: s.kind, mat: s.kind === 'earth' ? 'timber' : s.kind === 'junk' ? 'junk' : s.kind === 'abatis' || s.kind === 'palisade' ? 'timber' : 'stone', per: 0.4 };
    const n = s.stage + 1;
    if (n === 1) {
      // junk barricade in town, an abatis of felled trees where there is wood
      if (s.kind1 === 'abatis' || (!s.kind1 && (st.timber || 0) > (st.junk || 0))) return { kind: 'abatis', mat: 'timber', per: STAGE[1].cost };
      return { kind: 'junk', mat: 'junk', per: STAGE[1].cost };
    }
    if (n === 2) return { kind: 'palisade', mat: 'timber', per: STAGE[2].cost };
    if (s.kind3 === 'earth' || ((st.stone || 0) < STAGE[3].cost * s.len && s.soft && (st.timber || 0) >= EARTH.cost * s.len)) return { kind: 'earth', mat: 'timber', per: EARTH.cost };
    return { kind: 'stone', mat: 'stone', per: STAGE[3].cost };
  }

  /** send builders and material parties */
  work(g) {
    const c = g.comp, b = g.home, s = b.sv, P = this.P, n = this.size(g), d0 = s.door;
    if (s.overrun || !this.S.intact(b)) { this.dropComp(c); this.say(g, 'lost', `The ${g.name} group has lost ${b.name}`, true, 'bad'); return; }
    // ambitions grow with the group and with time
    const days = (this.time - g.founded) / DAY;
    c.target = n >= 9 && days > 0.7 ? 3 : n >= 6 && days > 0.3 ? 2 : 1;
    if (c.stage < c.target) {
      // only move on once the whole ring stands at the current stage
      const behind = c.segs.some((sg) => !sg.covered && !sg.gap && sg.stage < c.stage + 1);
      if (!behind) {
        c.stage++;
        if (c.stage > (c.best || 0)) {
          c.best = c.stage; g.success += 0.35;
          const what = { 1: 'barricade', 2: 'palisade', 3: 'wall' }[c.stage];
          this.say(g, 'stage' + c.stage, `The ${g.name} group has closed its ${what} around ${b.name}`, true, 'info');
        }
        this.dirty = true;
      }
    }
    // once the ring is closed, the street door is bricked up: everyone goes in and out by the gate
    if (c.stage >= 1 && !c.doorMoved && c.gate && !this.inRect(c.r, s.door.x, s.door.z, -0.3)) {
      c.doorMoved = true; s.door0 = s.door;
      s.door = { x: c.gate.mx - c.gate.nx * 1.4, z: c.gate.mz - c.gate.nz * 1.4 };
    }
    // re-check stretches covered by buildings that have since come down
    if ((c.recheck = (c.recheck || 0) - 1) <= 0) { c.recheck = 10; for (const sg of c.segs) if (sg.covered) { this.classify(sg, b); if (!sg.covered) this.dirty = true; } }
    if (this.night() || s.res < 2) return;
    if (P.zombieNear(d0.x, d0.z, 22)) return;
    const job = this.nextJob(c);
    if (!job) return;
    const nd = this.need(c, job);
    const have = s[nd.mat] || 0, want = nd.per * job.len;
    const crewMax = Math.min(5, Math.max(1, s.res - (s.res >= 6 ? 2 : 1)));
    if (have >= want * 0.5 && g.crew < crewMax && !P.zombieNear(job.mx, job.mz, 25)) {
      const k = Math.min(crewMax - g.crew, Math.max(1, Math.ceil(have / Math.max(0.1, want))), 3);
      this.sendBuilders(g, k);
    }
    // keep material coming
    const stockGoal = want * 4;
    const out = n >= 8 ? 6 : 3; // people out fetching at most
    if (have < stockGoal && g.salv < out && s.res >= 3) this.salvage(g, nd.mat, Math.min(3, s.res - 2));
    // timber for the next stage while the current one is still going up
    else if (c.target >= 2 && (s.timber || 0) < 10 && g.salv < out && s.res >= 5) this.salvage(g, 'timber', 2);
  }

  sendBuilders(g, k) {
    const P = this.P, c = g.comp;
    const sent = P.sendWork(g.home, T_BUILD, () => {
      const seg = this.nextJob(c) || c.gate;
      seg.busy = this.time + 20;
      return this.buildPoint(seg);
    }, k);
    g.crew += sent;
  }
  buildPoint(seg) {
    // in town the crew works from the street side (the lot behind is someone's yard); outside from the inside
    const out = seg.comp.city && !seg.comp.yard, o = out ? 0.9 : -0.9, f = rand() - 0.5;
    return { kind: 'build', yard: seg.comp.city && !out, seg, comp: seg.comp, x: seg.mx + seg.nx * o + (seg.bx - seg.ax) / seg.len * f * seg.len * 0.6, z: seg.mz + seg.nz * o + (seg.bz - seg.az) / seg.len * f * seg.len * 0.6, until: this.time + 140 + rand() * 60 };
  }

  /**
   * One builder at work. Called every frame while they stand at their stretch.
   * Returns false when they should head home (job done and nothing to do, out
   * of material, nightfall, the dead close by, or simply tired).
   */
  workAt(i, t, dt) {
    const c = t.comp, P = this.P;
    if (!c || c.abandoned || !c.g) return false;
    const st = c.g.home.sv;
    if (this.night() || this.time > t.until || P.nearZombie(i)) return false;
    let seg = t.seg;
    const done = seg.covered || seg.gap || (seg.stage >= c.target && !(seg.stage > 0 && seg.hp < seg.maxHp * 0.95));
    if (done) {
      const nx = this.nextJob(c);
      if (!nx) return false;
      const p = this.buildPoint(nx); t.seg = nx; t.x = p.x; t.z = p.z; nx.busy = this.time + 20;
      return true; // walk over to it
    }
    seg.busy = this.time + 5;
    const nd = this.need(c, seg), skill = (0.8 + P.skill[i] * 0.3) * (c.g.eff || 1) * (1 + 0.5 * this.soc.lvl(c.g, 'builder'));
    if (seg.stage > 0 && seg.hp < seg.maxHp) {
      // repairs
      const k = dt * skill * (1 + 0.4 * this.soc.lvl(c.g, 'mechanic')) / ((seg.kind === 'earth' ? EARTH.work : STAGE[seg.stage].work) * seg.len * 0.5);
      const m = nd.per * seg.len * k;
      if ((st[nd.mat] || 0) < m) return false;
      st[nd.mat] -= m; seg.hp = Math.min(seg.maxHp, seg.hp + seg.maxHp * k);
      if (seg.hp > seg.maxHp * 0.98) this.dirty = true;
    } else {
      const nS = seg.stage + 1;
      const work = nd.kind === 'earth' ? EARTH.work : STAGE[nS].work;
      const k = dt * skill / (work * seg.len);
      const m = nd.per * seg.len * k;
      if ((st[nd.mat] || 0) < m) return false;
      st[nd.mat] -= m;
      if (nS === 1) seg.kind1 = nd.kind; else if (nS === 3) seg.kind3 = nd.kind;
      const p0 = seg.prog;
      seg.prog += k;
      if (p0 === 0) this.clearLine(seg);
      if (Math.floor(p0 * 8) !== Math.floor(seg.prog * 8)) this.dirty = true;
      if (seg.prog >= 1) {
        seg.stage = nS; seg.prog = 0; seg.kind = nd.kind;
        seg.maxHp = seg.hp = STAGE[nS].hp * seg.len * (nd.kind === 'earth' ? 1.1 : 1);
        this.solidify(seg);
        this.dirty = true;
      }
    }
    // hammering, sawing, digging: it carries
    if (rand() < dt * 0.22) P.makeNoise(-1, P.x[i], P.z[i], 26, true);
    if (rand() < dt * 1.2 && this.game.isVisible(P.x[i], P.z[i])) {
      const col = nd.mat === 'timber' ? 0x9a7650 : nd.mat === 'stone' ? 0x9a948a : 0x8c7a66;
      this.game.fx.chips(_v.set(seg.mx, 0.6 + rand() * 1.2, seg.mz), col, 1, 2);
    }
    return true;
  }

  /** trees, bushes and lamps on the line get cut down when work starts there */
  clearLine(seg) {
    const G = this.game;
    G.props.query(seg.mx, seg.mz, seg.len / 2 + 0.8, (p) => {
      if (!p.alive) return;
      const ox = p.x - seg.mx, oz = p.z - seg.mz;
      if (Math.abs(ox * seg.nx + oz * seg.nz) < 1.2) { G.props.knock(p, { x: p.x - seg.nx, z: p.z - seg.nz }, 2); if (p.kind === 'tree' || p.kind === 'pine') G.stats.chopped++; }
    });
  }
  /** cars driving off-road go round a finished wall */
  solidify(seg) {
    const T = this.game.terrain; if (!T) return;
    for (let t = 0; t <= seg.len; t += 0.8) {
      const x = seg.ax + (seg.bx - seg.ax) * t / seg.len, z = seg.az + (seg.bz - seg.az) * t / seg.len;
      const i = Math.floor((x + T.half) / T.res), j = Math.floor((z + T.half) / T.res);
      if (i >= 0 && j >= 0 && i < T.n && j < T.n) T.solid[i + j * T.n] = 1;
    }
  }

  // ------------------------------------------------------------------ material
  /** send n people from the group's home to fetch material of one kind */
  salvage(g, kind, n) {
    const src = this.source(g, kind);
    if (!src) return false;
    const P = this.P;
    const sent = P.sendWork(g.home, T_SALV, () => ({ ...src, work: src.work * (0.85 + rand() * 0.3) }), Math.max(1, n));
    g.salv += sent;
    if (sent && src.far) this.say(g, 'far' + kind, `The ${g.name} group sends ${sent} out of town for ${kind === 'timber' ? 'timber' : kind}`);
    return sent > 0;
  }

  /** where to get it: town groups scavenge the city, country-minded ones go to the woods and barns */
  source(g, kind) {
    const G = this.game, P = this.P, b = g.home, d0 = b.sv.door, B = G.buildings.list;
    const rural = !this.inCity(d0.x, d0.z), country = g.pref === 'country';
    let best = null, bs = 0;
    const consider = (o, sc) => { if (sc > bs && !P.zombieNear(o.x, o.z, 20)) { bs = sc; best = o; } };
    if (kind === 'junk' || kind === 'stone' || kind === 'timber') {
      const R = kind === 'stone' ? 260 : rural ? 260 : 180;
      for (const o of B) {
        if (o === b) continue;
        const s = o.sv, dx = s.door.x - d0.x, dz = s.door.z - d0.z;
        if (Math.abs(dx) > R || Math.abs(dz) > R) continue;
        if (P.occZ[o.id] > 0 || (P.occH[o.id] > 0 && !s.overrun && !o.collapsed)) continue; // someone lives there
        if (kind === 'stone' && !s.stoneInit && (o.collapsed || o.intact < o.total * 0.65)) { s.stoneInit = true; s.stone = Math.min(150, 15 + o.nx * o.nz * o.ny * 0.12); }
        const have = s[kind] || 0;
        if (have < 2) continue;
        const d = Math.hypot(dx, dz);
        consider({ x: s.door.x, z: s.door.z, kind, b: o, work: kind === 'stone' ? 14 : 9 }, Math.min(have, 12) / (d + 30));
      }
    }
    if (kind === 'junk') {
      // wrecks and abandoned cars: doors, bonnets, seats, tyres
      const tr = G.traffic, R = 170;
      for (const c of tr.wrecks.concat(tr.parked)) {
        if ((c.salv || 0) >= 4) continue;
        const q = c.body ? c.body.pos : c; // a wreck lies where it landed
        const d = Math.hypot(q.x - d0.x, q.z - d0.z);
        if (d > R || !P.walkable(q.x, q.z) && this.inCity(q.x, q.z)) continue;
        consider({ x: q.x, z: q.z, kind, car: c, work: 10 }, 5 / (d + 30));
      }
    }
    if (kind === 'timber') {
      // the woods: farther for town folk, but that's where the wood is
      const R = rural ? 200 : country ? 480 : 260;
      G.props.query(d0.x, d0.z, R, (p, d) => {
        if ((p.kind !== 'tree' && p.kind !== 'pine') || (p.claimed && this.time - p.claimed < 90)) return;
        if (!P.walkable(p.x, p.z)) return;
        const out = !this.inCity(p.x, p.z);
        consider({ x: p.x, z: p.z, kind, tree: p, work: 14, far: !rural && out }, (country && out ? 9 : 5) / (d + 60));
      });
    }
    if (best && best.tree) best.tree.claimed = this.time;
    return best;
  }

  /** a material party member finishes the job: what they carry home */
  salvaged(i, t) {
    if (t.deal) return this.soc.finish(i, t);
    if (t.motor) return this.motor.fixed(i, t);
    if (t.evac) return this.game.outside.boarded(i, t);
    if (t.crate) return this.game.outside.unpack(i, t);
    if (t.refuge) return this.game.refuge.walkedIn(i);
    if (t.bus) return this.game.refuge.boarded(i, t);
    if (t.bodies) return this.game.hygiene.finished(i, t);
    if (t.hunt) return this.game.hunting.bagged(i, t);
    const P = this.P, G = this.game;
    const hg0 = P.home[i] >= 0 && G.buildings.list[P.home[i]].sv.grp;
    let amt = CARRY[t.kind] * (1 + 0.4 * this.soc.lvl(hg0, 'scrounger'));
    if (t.b) { const s = t.b.sv; amt = Math.min(amt, s[t.kind] || 0); s[t.kind] -= amt; }
    else if (t.car) { t.car.salv = (t.car.salv || 0) + 1; amt = 3; }
    else if (t.tree) {
      if (t.tree.alive) { G.props.knock(t.tree, { x: P.x[i], z: P.z[i] }, 2); G.stats.chopped++; }
      amt = 4; P.carryWd[i] = 1.5; // the branches make firewood
    }
    P.carryMt[i] = Math.max(0, amt); P.carryK[i] = MAT.indexOf(t.kind);
    const hg = P.home[i] >= 0 && G.buildings.list[P.home[i]].sv.grp;
    if (hg) { hg.hauls++; hg.success += 0.03; }
  }

  /** sounds of the work, called while the party member is at it */
  salvaging(i, t, dt) {
    if (t.bodies) return this.game.hygiene.working(i, t, dt);
    if (t.hunt) return this.game.hunting.stalking(i, t, dt);
    if (t.evac || t.crate || t.refuge || t.bus) return;
    const P = this.P, G = this.game;
    if (rand() < dt * (t.kind === 'junk' ? 0.12 : 0.3)) P.makeNoise(-1, P.x[i], P.z[i], t.tree ? 34 : 24, true);
    if (rand() < dt * 0.8 && G.isVisible(t.x, t.z)) G.fx.chips(_v.set(t.x, 0.8 + rand(), t.z), t.kind === 'timber' ? 0x9a7650 : t.kind === 'stone' ? 0x9a948a : 0x777777, 1, 2);
  }

  // ------------------------------------------------------------------ the dead against the wall
  /** a zombie moving from (px, pz) to (nx, nz): returns the wall segment that stops it, or null */
  blockZ(i, px, pz, nx, nz, dt) {
    for (const c of this.comps) {
      const r = c.r;
      if (!(nx > r.x0 && nx < r.x1 && nz > r.z0 && nz < r.z1)) continue;
      if (px > r.x0 && px < r.x1 && pz > r.z0 && pz < r.z1) continue; // already inside
      let side, along;
      if (pz <= r.z0) { side = 0; along = nx - r.x0; }
      else if (px >= r.x1) { side = 1; along = nz - r.z0; }
      else if (pz >= r.z1) { side = 2; along = r.x1 - nx; }
      else { side = 3; along = r.z1 - nz; }
      const S = c.sides[side], seg = S.list[Math.max(0, Math.min(S.n - 1, Math.floor(along / S.step)))];
      if (seg.gap) return null;
      if (seg.covered) {
        // a house wall: they shuffle along it towards the nearest stretch of real wall
        const o = this.nearestOpen(c, nx, nz);
        if (o) { const P = this.P; P.fx[i] = o.mx + o.nx * 0.8; P.fz[i] = o.mz + o.nz * 0.8; }
        return seg;
      }
      if (seg.stage === 0) return seg.prog > 0.75 ? seg : null;
      if (seg.stage === 1 && rand() < dt * 0.05) return null; // clambered over the junk
      return seg;
    }
    return null;
  }
  nearestOpen(c, x, z) {
    let best = null, bd = 1e9;
    for (const s of c.segs) { if (s.covered || s.gap) continue; const d = Math.hypot(s.mx - x, s.mz - z); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  /** a zombie pounds on segment seg */
  pound(seg, i, dt) {
    if (seg.covered) return;
    const c = seg.comp;
    seg.att = c.attT = this.time;
    if (seg.stage === 0) { seg.prog = Math.max(0, seg.prog - dt * 0.01); return; }
    seg.hp -= dt * 1.1 * (this.game.virus ? this.game.virus.m.pound : 1) * (this.P.spec[i] === 1 ? 4 : 1) * (this.P.buff[i] ? 1.5 : 1);
    if (rand() < dt * 0.08) this.P.makeNoise(-1, this.P.x[i], this.P.z[i], 24, true); // the racket draws more of them
    if (seg.hp < seg.maxHp * 0.5 && !seg.hurt) { seg.hurt = true; this.dirty = true; }
    if (seg.hp <= 0) this.breach(seg);
  }

  breach(seg, blast = false) {
    const c = seg.comp, G = this.game;
    const col = seg.kind === 'stone' ? 0x9a948a : seg.kind === 'junk' ? 0x7d6446 : 0x7a5c3c;
    G.fx.chips(_v.set(seg.mx, 1, seg.mz), col, 6, blast ? 10 : 3);
    G.fx.dust(_v.set(seg.mx, 0.8, seg.mz), 2.5, 2);
    seg.stage = 0; seg.prog = 0; seg.hp = 0; seg.maxHp = 0; seg.kind = null; seg.kind1 = null; seg.kind3 = null; seg.hurt = false;
    c.stage = Math.min(c.stage, 0);
    this.dirty = true;
    if (c.g) c.g.shock = Math.min(1, c.g.shock + 0.5);
    if (c.g && this.time - c.breachT > 30) {
      c.breachT = this.time;
      this.say(c.g, 'breach', blast ? `The wall around ${c.g.home.name} has been blown open` : `The dead have broken through the wall around ${c.g.home.name}`, true, 'bad');
    }
  }

  /** explosions tear holes in the wall */
  blast(center, radius, power) {
    // a blast nearby rattles everyone who hears it
    for (const g of this.list) {
      if (!g.mood) continue;
      const d = Math.hypot(g.home.sv.door.x - center.x, g.home.sv.door.z - center.z);
      if (d < 250) g.shock = Math.min(1, g.shock + 0.35 * (1 - d / 250) * Math.min(1, power / 10));
    }
    for (const c of this.comps) {
      if (!this.inRect(c.r, center.x, center.z, radius + 4)) continue;
      for (const s of c.segs) {
        if (s.covered || s.gap) continue;
        const d = Math.hypot(s.mx - center.x, s.mz - center.z);
        if (d > radius + s.len / 2) continue;
        const k = Math.max(0, 1 - d / (radius + 1));
        if (s.stage === 0) { s.prog *= 1 - k; this.dirty = true; continue; }
        s.hp -= s.maxHp * k * (power / 12) * (s.kind === 'stone' ? 0.6 : s.kind === 'earth' ? 0.5 : 1.4);
        this.dirty = true;
        if (s.hp <= 0) this.breach(s, true);
      }
    }
  }

  /** the people behind the wall fight back: poles and blades through the gaps, guns from the walkway */
  defend(c, step) {
    const g = c.g; if (!g) return;
    const b = g.home, s = b.sv, P = this.P, G = this.game, S = this.S;
    const helpers = this.soc.helpers(b), res = s.res + helpers.length;
    if (this.time - c.attT > 2 || res < 1) return;
    const towers = c.stage >= 2, mk = this.soc.lvl(g, 'marksman') * 0.2;
    let fired = 0;
    for (const seg of c.segs) {
      if (this.time - seg.att > 1.5 || seg.covered) continue;
      const ox = seg.mx + seg.nx * 1.2, oz = seg.mz + seg.nz * 1.2;
      const z = P.nearestZombie(ox, oz, 3.2);
      if (z < 0) continue;
      const n = P.countZombies(ox, oz, 14);
      // quiet work first: a spear through the palisade, a crowbar over the junk
      // frightened people hang back from the wall and fire too early, and wide
      const reach = seg.stage >= 2 ? 0.5 : seg.stage === 1 ? 0.3 : 0.15, fear = g.mood.fear, nerve = 1.2 - fear * 0.6;
      if (rand() < step * Math.min(0.6, res * 0.05) * reach * 2 * nerve) { if (P.hit(z)) { G.stats.melee++; g.kills++; if (G.virus) G.virus.splashIn(g.home); } continue; }
      // guns when the wall is about to go or there are too many
      if ((n >= (fear > 0.65 ? 2 : 5) || seg.hp < seg.maxHp * 0.35) && s.ammo > 0 && fired < 2) {
        const sk = Math.min(0.95, S.skill(b) + mk + (seg.stage >= 3 ? 0.15 : 0) + (towers ? 0.05 : 0)) * (1 - Math.max(0, fear - 0.5) * 0.6);
        S.fire(b, sk);
        const hit = rand() < 0.35 + 0.55 * sk;
        const from = { x: seg.mx - seg.nx * 0.8, z: seg.mz - seg.nz * 0.8 };
        G.onGunshot(b, from, P.x[z], P.z[z], hit);
        if (hit) { P.shoot(z, from.x, from.z); g.kills++; }
        P.makeNoise(b.id, from.x, from.z, 70, true);
        fired++;
      }
      // allies who came to help shoot with their own rounds
      for (const h of helpers) {
        if (P.gun[h.i] <= 0 || fired >= 2 + helpers.length || rand() > 0.5) continue;
        const z2 = P.nearestZombie(ox, oz, 6); if (z2 < 0) break;
        P.gun[h.i]--; fired++;
        const from = { x: seg.mx - seg.nx * 0.8, z: seg.mz - seg.nz * 0.8 }, hit = rand() < 0.35 + 0.55 * P.skill[h.i];
        G.onPersonShot(from.x, from.z, P.x[z2], P.z[z2], hit);
        if (hit) { P.shoot(z2, from.x, from.z); g.kills++; }
      }
    }
  }

  // ------------------------------------------------------------------ selection
  /** the group a building belongs to: its home, or a building inside its compound */
  groupOf(b) {
    if (!b || !b.sv) return null;
    if (b.sv.grp && b.sv.grp.home === b) return b.sv.grp;
    const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
    const c = this.comps.find((o) => o.g && this.inRect(o.r, x, z));
    return c ? c.g : null;
  }
  /** inspect click: select the group of building b (or clear the selection) */
  select(b) {
    const g = this.groupOf(b);
    this.sel = g ? { g, b } : null; this.selKey = '';
    return !!g;
  }
  /** the area a group holds: its compound, or the house and a little ground round it */
  areaOf(g) {
    if (g.comp) return g.comp.r;
    const b = g.home;
    return { x0: b.min.x - 2.5, x1: b.max.x + 2.5, z0: b.min.z - 2.5, z1: b.max.z + 2.5 };
  }
  drawSelection() {
    const sel = this.sel;
    if (sel && (!this.list.includes(sel.g))) this.sel = null;
    if (!this.sel) { this.hl.visible = false; return; }
    const g = sel.g, r = this.areaOf(g), b = g.home, rub = this.game.rubble;
    const relKey = this.relMarks(g).map((o) => o.g.id + o.col).join(',');
    const key = `${g.id}:${r.x0.toFixed(1)},${r.z0.toFixed(1)},${r.x1.toFixed(1)},${r.z1.toFixed(1)}:${b.id}:${relKey}`;
    if (key !== this.selKey) {
      this.selKey = key;
      // the area, draped over the ground
      const nx = Math.max(2, Math.ceil((r.x1 - r.x0) / 4)), nz = Math.max(2, Math.ceil((r.z1 - r.z0) / 4));
      const pos = [], idx = [];
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const x = r.x0 + (r.x1 - r.x0) * i / nx, z = r.z0 + (r.z1 - r.z0) * j / nz;
        pos.push(x, rub.get(x, z) + 0.12, z);
      }
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b2 = a + 1, c2 = a + nx + 1, d2 = c2 + 1;
        idx.push(a, c2, b2, b2, c2, d2);
      }
      const ga = new THREE.BufferGeometry();
      ga.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ga.setIndex(idx);
      this.hlArea.geometry.dispose(); this.hlArea.geometry = ga;
      // a glowing band along the edge
      const corners = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]], ep = [], ei = [], W = 0.8;
      for (let k = 0; k < 4; k++) {
        const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4];
        const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / 3));
        const ix = -(bz - az) / len, iz = (bx - ax) / len; // inward for a clockwise ring
        for (let q = 0; q < n; q++) {
          const t0 = q / n, t1 = (q + 1) / n;
          const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
          const base = ep.length / 3;
          ep.push(x0, rub.get(x0, z0) + 0.18, z0, x1, rub.get(x1, z1) + 0.18, z1,
            x0 + ix * W, rub.get(x0, z0) + 0.18, z0 + iz * W, x1 + ix * W, rub.get(x1, z1) + 0.18, z1 + iz * W);
          ei.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        }
      }
      const ge = new THREE.BufferGeometry();
      ge.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3)); ge.setIndex(ei);
      this.hlEdge.geometry.dispose(); this.hlEdge.geometry = ge;
      this.hlArea.material.side = this.hlEdge.material.side = THREE.DoubleSide;
      // allies in green, enemies in red
      const rp = [], rc = [], ri = [];
      for (const o of this.relMarks(g)) this.band(this.areaOf(o.g), 0.7, rp, ri, rc, o.col);
      const gr = new THREE.BufferGeometry();
      gr.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); gr.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3)); gr.setIndex(ri);
      this.hlRel.geometry.dispose(); this.hlRel.geometry = gr;
      this.hlBox.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
      this.hlBox.scale.set(b.max.x - b.min.x + 0.6, b.max.y - b.min.y + 0.4, b.max.z - b.min.z + 0.6);
    }
    // tint by mood: amber normally, red while they are under attack or panicking
    const m = g.mood, alarm = (this.time - (g.comp ? g.comp.attT : -99) < 4) || m.fear > 0.7;
    const col = alarm ? 0xff6a4a : 0xffb347;
    this.hlArea.material.color.setHex(col); this.hlEdge.material.color.setHex(alarm ? 0xff7a5a : 0xffc35a);
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * (alarm ? 0.008 : 0.003));
    this.hlArea.material.opacity = 0.16 + pulse * 0.12;
    this.hlEdge.material.opacity = 0.55 + pulse * 0.35;
    this.hlBox.visible = !b.collapsed;
    this.hl.visible = true;
  }

  /** the groups g is allied with or at odds with */
  relMarks(g) {
    const out = [];
    for (const r of this.soc.rels.values()) {
      if (r.a !== g && r.b !== g) continue;
      const o = r.a === g ? r.b : r.a;
      if (!this.list.includes(o)) continue;
      if (r.ally) out.push({ g: o, col: 0x4fc05a }); else if (r.enemy) out.push({ g: o, col: 0xe0402a });
    }
    return out;
  }
  /** a flat band along the inside of rect r, draped on the ground */
  band(r, W, pos, idx, col, hex) {
    const rub = this.game.rubble, c = _c.setHex(hex);
    const corners = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4];
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / 3));
      const ix = -(bz - az) / len, iz = (bx - ax) / len;
      for (let q = 0; q < n; q++) {
        const x0 = ax + (bx - ax) * q / n, z0 = az + (bz - az) * q / n, x1 = ax + (bx - ax) * (q + 1) / n, z1 = az + (bz - az) * (q + 1) / n;
        const base = pos.length / 3;
        pos.push(x0, rub.get(x0, z0) + 0.2, z0, x1, rub.get(x1, z1) + 0.2, z1, x0 + ix * W, rub.get(x0, z0) + 0.2, z0 + iz * W, x1 + ix * W, rub.get(x1, z1) + 0.2, z1 + iz * W);
        for (let v = 0; v < 4; v++) col.push(c.r, c.g, c.b);
        idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
  }

  /** everything the group panel shows */
  info() {
    if (!this.sel) return null;
    const { g, b: picked } = this.sel, b = g.home, s = b.sv, c = g.comp, m = g.mood, S = this.S, P = this.P;
    const n = this.size(g), dist = S.districts[s.district];
    const segs = c ? c.segs.filter((q) => !q.covered && !q.gap) : [];
    const hp = segs.reduce((a, q) => a + q.hp, 0), mhp = segs.reduce((a, q) => a + (q.maxHp || 0), 0);
    const r = this.areaOf(g), area = (r.x1 - r.x0) * (r.z1 - r.z0);
    const fmtD = (d) => d >= 99 ? 'unlimited' : d >= 30 ? 'weeks' : d >= 2 ? `${Math.floor(d)} days` : d >= 1 ? '1 day' : `${Math.round(d * 24)} h`;
    const age = (this.time - g.founded) / DAY;
    return {
      name: `${g.name} group`, home: b.name, picked: picked !== b ? picked.name : null, type: b.type,
      integ: b.total ? Math.round(b.intact / b.total * 100) : 0, pref: this.inCity(s.door.x, s.door.z) ? g.pref : 'here',
      line: moodLine(m), fear: m.fear, content: m.content, hope: m.hope,
      fearW: fearWord(m.fear), contentW: contentWord(m.content), hopeW: hopeWord(m.hope),
      grit: g.grit > 1.08 ? 'hardy' : g.grit < 0.92 ? 'fragile' : 'steady',
      reasons: g.reasons, eff: Math.round((g.eff || 1) * 100),
      people: n, inside: s.res, out: s.out, sick: s.sick, epi: !!s.epi, filter: !!s.filter,
      hyg: { filth: s.filth || 0, latrine: !!s.latrine, rats: s.rats || 0, bodies: s.bodies || 0, job: g.bodyJob ? g.bodyJob.method : '' }, peak: g.peak || n, cap: s.cap,
      age: age >= 1 ? `${age.toFixed(1)} days` : `${Math.max(1, Math.round(age * 24))} h`,
      losses: g.losses, joined: g.joined, left: g.left, kills: g.kills, saves: g.saves, hauls: g.hauls,
      crew: g.crew || 0, salv: g.salv || 0,
      food: fmtD(g.foodD), water: s.well ? 'own well' : dist.water ? 'mains' : fmtD(g.waterD), foodLow: g.foodD < 2, waterLow: !s.well && !dist.water && g.waterD < 2,
      meds: Math.round(s.meds), ammo: Math.round(s.ammo), fuel: Math.round(s.fuel), wood: Math.round(s.wood * 10) / 10,
      junk: Math.round(s.junk || 0), timber: Math.round(s.timber || 0), stone: Math.round(s.stone || 0),
      power: dist.on ? 'grid' : S.powered(b) ? `generator (${Math.round(s.diesel * 20)} L)` : s.gen ? 'generator dry' : 'none',
      wall: this.wallText(g), wallHp: mhp ? Math.round(hp / mhp * 100) : null, barricade: Math.round(s.barricade / Math.max(0.01, s.maxBar) * 100),
      area: Math.round(area), perim: c ? Math.round(segs.reduce((a, q) => a + q.len, 0)) : 0, towers: c ? c.towerN || 0 : 0,
      threat: P.countZombies(s.door.x, s.door.z, 45), garden: !!s.garden, collector: !!s.collector,
      soc: this.soc.panel(g), helpers: this.soc.helpers(b).length, cars: this.motor.list(g),
    };
  }

  // ------------------------------------------------------------------ drawing
  draw() {
    this.dirty = false;
    const M = this.mesh, cnt = {};
    for (const k in M) cnt[k] = 0;
    const put = (key, x, y, z, rot, sx, sy, sz, shade = 1) => {
      const m = M[key]; if (cnt[key] >= m.instanceMatrix.count) return;
      _q.setFromAxisAngle(Y, rot);
      _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
      m.setMatrixAt(cnt[key], _m); m.setColorAt(cnt[key], _c.setScalar(shade)); cnt[key]++;
    };
    const rub = this.game.rubble;
    for (const c of this.comps) {
      for (const s of c.segs) {
        if (s.covered || s.gap) continue;
        const rot = Math.atan2(s.nx, s.nz), sx = s.len / SEG, y = rub.get(s.mx, s.mz);
        if (s.stage > 0) {
          const hr = s.maxHp ? Math.max(0, s.hp / s.maxHp) : 1, sh = 0.55 + 0.45 * hr, sy = 0.6 + 0.4 * hr;
          const key = s.gate && s.stage >= 2 ? 'gate' : s.kind;
          put(key, s.mx, y, s.mz, rot, sx, key === 'gate' ? 1 : sy, 1, sh);
          if (s.gate && s.stage >= 2) put(s.kind, s.mx, y, s.mz, rot, sx, 0.25, 0.6, sh); // threshold
        }
        if (s.prog > 0.02) {
          // the next stage going up
          const nd = c.g ? this.need(c, { ...s, hp: s.maxHp }) : { kind: 'junk' };
          const key = s.stage === 0 ? (s.kind1 || nd.kind) : s.stage === 2 ? (s.kind3 || nd.kind) : 'palisade';
          const off = s.stage > 0 ? -0.9 : 0;
          put(key, s.mx + s.nx * off, y, s.mz + s.nz * off, rot, sx, Math.max(0.08, s.prog), 1, 0.92);
        }
      }
      // watchtowers on the corners once there is a palisade
      const open = c.segs.filter((s) => !s.covered && !s.gap).length;
      c.towerN = 0;
      if (c.stage >= 2 && open >= 6) [[c.r.x0, c.r.z0], [c.r.x1, c.r.z0], [c.r.x1, c.r.z1], [c.r.x0, c.r.z1]].forEach(([x, z], k) => {
        // only where two real stretches of wall meet
        const a = c.sides[k].list[0], p = c.sides[(k + 3) % 4].list[c.sides[(k + 3) % 4].n - 1];
        if (a.covered || a.gap || p.covered || p.gap || a.stage < 2 || p.stage < 2) return;
        const o = this.game.tileMap(x, z); if (o && !o.collapsed) return;
        c.towerN++;
        put('tower', x - Math.sign(x - (c.r.x0 + c.r.x1) / 2) * 1.6, rub.get(x, z), z - Math.sign(z - (c.r.z0 + c.r.z1) / 2) * 1.6, 0, 1, 1, 1, 1);
      });
      // the stockpile inside
      if (c.g && c.stockAt) {
        const st = c.g.home.sv, a = c.stockAt, y = rub.get(a.x, a.z);
        const sc = (v) => Math.min(1.3, 0.3 + v / 40);
        if ((st.junk || 0) > 1) put('sJunk', a.x, y, a.z, a.rot, sc(st.junk), sc(st.junk), sc(st.junk));
        if ((st.timber || 0) > 1) put('sTimber', a.x + Math.cos(a.rot) * 3.2, y, a.z - Math.sin(a.rot) * 3.2, a.rot, 1, sc(st.timber), sc(st.timber));
        if ((st.stone || 0) > 1) put('sStone', a.x - Math.cos(a.rot) * 3.4, y, a.z + Math.sin(a.rot) * 3.4, a.rot, sc(st.stone), sc(st.stone), sc(st.stone));
      }
    }
    for (const k in M) { M[k].count = cnt[k]; M[k].instanceMatrix.needsUpdate = true; if (M[k].instanceColor) M[k].instanceColor.needsUpdate = true; }
  }

  /** boards over the ground-floor windows of every building people are holding */
  drawPlanks() {
    const G = this.game, cam = G.rig.target, B = G.buildings.list, pieces = G.buildings.pieces, S = this.S;
    let n = 0, key = '';
    const max = this.planks.instanceMatrix.count;
    const plank = (x, y, z, rot, roll) => {
      if (n >= max) return;
      _q.setFromAxisAngle(Y, rot); _q2.setFromAxisAngle(Z, roll); _q.multiply(_q2);
      _m.compose(_v.set(x, y, z), _q, _s.set(1, 1, 1)); this.planks.setMatrixAt(n++, _m);
    };
    for (const b of B) {
      const s = b.sv;
      if (!s || s.res <= 0 || s.barricade < 0.25 || b.collapsed || !S.intact(b)) continue;
      if (Math.abs(b.min.x - cam.x) > 420 || Math.abs(b.min.z - cam.z) > 420) continue;
      key += b.id + ':' + s.reinf + (s.barricade > 0.6 ? 'b' : '') + ',';
      const k = s.reinf + (s.barricade > 0.6 ? 1 : 0); // planks per window
      const y0 = BLOCK_Y + FLOOR_H * 0.45;
      const cell = (ix, iz) => { const id = b.cells[ix + b.nx * iz]; return id >= 0 && pieces[id].state === 0; };
      for (let ix = 0; ix < b.nx; ix++) {
        if (cell(ix, 0)) for (let j = 0; j <= k; j++) plank(b.x0 + (ix + 0.5) * CELL, y0 + (j - k / 2) * 0.35, b.z0 - 0.06, 0, j % 2 ? 0.42 : -0.42);
        if (cell(ix, b.nz - 1)) for (let j = 0; j <= k; j++) plank(b.x0 + (ix + 0.5) * CELL, y0 + (j - k / 2) * 0.35, b.z0 + b.nz * CELL + 0.06, 0, j % 2 ? 0.42 : -0.42);
      }
      for (let iz = 0; iz < b.nz; iz++) {
        if (cell(0, iz)) for (let j = 0; j <= k; j++) plank(b.x0 - 0.06, y0 + (j - k / 2) * 0.35, b.z0 + (iz + 0.5) * CELL, Math.PI / 2, j % 2 ? 0.42 : -0.42);
        if (cell(b.nx - 1, iz)) for (let j = 0; j <= k; j++) plank(b.x0 + b.nx * CELL + 0.06, y0 + (j - k / 2) * 0.35, b.z0 + (iz + 0.5) * CELL, Math.PI / 2, j % 2 ? 0.42 : -0.42);
      }
    }
    if (key === this.plankKey && Math.abs(cam.x - (this.plankCam || { x: 1e9 }).x) < 60 && Math.abs(cam.z - this.plankCam.z) < 60) return;
    this.plankKey = key; this.plankCam = { x: cam.x, z: cam.z };
    this.planks.count = n; this.planks.instanceMatrix.needsUpdate = true;
  }

  updateLabels() {
    const G = this.game, cam = G.camera, W = innerWidth, H = innerHeight;
    for (const g of this.list) {
      const show = g.comp || this.size(g) >= 6;
      if (!show) { if (g.label) g.label.classList.add('hidden'); continue; }
      if (!g.label) {
        g.label = document.createElement('div');
        g.label.className = 'camp-label grp hidden';
        g.label.innerHTML = `<b></b><div class="cl-row"><span class="cl-pop"></span></div>
          <div class="cl-bars"><i class="f"><span></span></i><i class="w"><span></span></i><i class="d"><span></span></i></div>
          <div class="cl-cap"><span>Food</span><span>Water</span><span class="cl-wall">Wall</span></div>`;
        this.labels.appendChild(g.label);
      }
      const b = g.home, s = b.sv, el = g.label;
      if (s.camp) { el.classList.add('hidden'); continue; } // the camp label already says it all
      _v.set((b.min.x + b.max.x) / 2, b.max.y + 4, (b.min.z + b.max.z) / 2).project(cam);
      if (b.collapsed || _v.z > 1 || Math.abs(_v.x) > 1.05 || Math.abs(_v.y) > 1.05 || G.camDist({ x: s.door.x, z: s.door.z }) > 700) { el.classList.add('hidden'); continue; }
      el.classList.remove('hidden');
      el.style.transform = `translate(${((_v.x + 1) / 2) * W}px, ${((1 - _v.y) / 2) * H}px) translate(-50%, -100%)`;
      el.querySelector('b').textContent = `${g.name} group${g.raider ? ' · raiders' : ''}`;
      el.classList.toggle('raid', !!g.raider);
      el.querySelector('.cl-pop').textContent = `${this.size(g)} people${s.out ? ` · ${s.out} out` : ''} · ${this.wallText(g)}`;
      const days = (q) => Math.min(100, (q / Math.max(1, s.res)) * 25);
      el.querySelector('.f span').style.width = days(s.food) + '%';
      el.querySelector('.w span').style.width = (s.well ? 100 : days(s.water)) + '%';
      const c = g.comp;
      el.querySelector('.d span').style.width = (c ? this.ringPct(c) : (s.barricade / s.maxBar) * 100) + '%';
      el.querySelector('.cl-wall').textContent = c ? 'Wall' : 'Barricade';
    }
  }

  /** how far the current stage of the ring has come (0-100) */
  ringPct(c) {
    let tot = 0, have = 0;
    const want = Math.min(3, Math.max(1, c.stage + 1 > c.target ? c.stage : c.stage + 1));
    for (const s of c.segs) { if (s.covered || s.gap) continue; tot += want; have += Math.min(want, s.stage + (s.stage < want ? s.prog : 0)); }
    return tot ? (have / tot) * 100 : 100;
  }
  wallText(g) {
    const c = g.comp;
    if (!c) return g.home.sv.reinf ? 'boarded up' : 'barricading';
    const next = { 1: 'barricade', 2: 'palisade', 3: 'wall' };
    if (c.stage >= c.target) return `${next[c.stage]} closed`;
    return `${next[c.stage + 1]} ${Math.round(this.ringPct(c))}%`;
  }

  /** text for the building tooltip */
  describe(b) {
    let g = b.sv.grp;
    if (!g) { const c = this.comps.find((o) => this.inRect(o.r, (b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2)); if (c && c.g) return `Inside the ${c.g.name} group's compound`; return ''; }
    const s = b.sv, mats = MAT.filter((k) => (s[k] || 0) >= 1).map((k) => `${k} ${Math.round(s[k])}`).join(', ');
    return `${g.name} group · ${this.size(g)} people · ${moodLine(g.mood)} · ${this.wallText(g)}${g.pref === 'country' ? ' · would rather be out of town' : ''}${mats ? ' · ' + mats : ''}`;
  }
}
