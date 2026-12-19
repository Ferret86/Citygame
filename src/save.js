import * as THREE from 'three';

/**
 * Save and resume a run.
 *
 * The city itself is generated from a fixed seed, so it comes out the same every
 * time: buildings, pieces, roads, props and bridges are only referred to by their
 * index. Everything that moves or changes (the simulation modules, the people,
 * cars, soldiers, groups, the virus and the world outside) is written out as a
 * graph: plain data, typed arrays, small three.js value types, and references for
 * objects that appear more than once. Meshes, materials, the DOM and functions are
 * left out; loading merges the saved graph onto a freshly rebuilt game, so those
 * keep their live values, and then each system redraws itself from its data.
 */

const VERSION = 5; // 5: trees outside the city in their own lists
// keys of the modules that are fixed by the map, or rebuilt from scratch every frame
const SKIPKEYS = {
  rubble: ['base', 'h', 'h0'], peds: ['hash', 'nodes', 'cityNodes', 'lookN'], traffic: ['hash'], military: ['solid0'], fire: ['roofOf', 'near'], flood: ['data'],
};
const ROOTS = ['rubble', 'virus', 'outside', 'peds', 'groups', 'military', 'survival', 'services', 'armor', 'refuge', 'hygiene', 'hunting', 'climate', 'fire', 'flood', 'traffic', 'structs', 'stats'];
// heavy, never-changing parts of indexed world objects: not written, not touched
const STATIC = {
  b: new Set(['pieces', 'cells', 'min', 'max', 'heights', 'name', 'type', 'style', 'x0', 'z0', 'nx', 'nz', 'ny', 'total']),
  n: new Set(['x', 'z', 'id', 'out', 'in']),
  e: new Set(['from', 'to', 'rev', 'sx', 'sz', 'ex', 'ez', 'len', 'dx', 'dz', 'id', 'lanes', 'pts']),
  s: new Set(['node', 'x', 'z', 'id']),
  sg: new Set(['pieces', 'members', 'spans', 'id']),
};

// three.js objects are never written: they belong to the live scene (raycasters, rays, planes,
// clocks, as well as meshes and materials). Small value types are written by value instead.
// Matched by prototype, not by name: names are minified in a build.
const VALUE = new Set([THREE.Vector2, THREE.Vector3, THREE.Vector4, THREE.Color, THREE.Quaternion, THREE.Matrix3, THREE.Matrix4, THREE.Box3].map((C) => C.prototype));
const THREE_PROTOS = new Set(Object.values(THREE).filter((C) => typeof C === 'function' && C.prototype && !VALUE.has(C.prototype)).map((C) => C.prototype));
const isThree = (v) => v.isObject3D || v.isMaterial || v.isBufferGeometry || v.isTexture || v.isBufferAttribute || v.isInterleavedBufferAttribute || v.isInterleavedBuffer || v.isRenderTarget || v.isCamera || v.isLight
  || THREE_PROTOS.has(Object.getPrototypeOf(v));
const SKIP = Symbol('skip');

function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function unb64(s) { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; }
/** a typed array, written sparse when it is mostly zero (most of the big grids are) */
function packTA(v) {
  const C = v.constructor.name, n = v.length;
  if (n > 2048) {
    let nz = 0; for (let i = 0; i < n; i++) if (v[i] !== 0 && ++nz > n / 10) break;
    if (nz <= n / 10) {
      const idx = new Uint32Array(nz), val = new v.constructor(nz); let k = 0;
      for (let i = 0; i < n; i++) if (v[i] !== 0) { idx[k] = i; val[k++] = v[i]; }
      return { $ta: C, n, i: b64(new Uint8Array(idx.buffer)), v: b64(new Uint8Array(val.buffer)) };
    }
  }
  return { $ta: C, d: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
}
function unpackTA(s, live) {
  const C = TA[s.$ta];
  if (s.n !== undefined) {
    const a = live && live.constructor === C && live.length === s.n ? live : new C(s.n);
    a.fill(0);
    const iu = unb64(s.i), vu = unb64(s.v), idx = new Uint32Array(iu.buffer, 0, iu.byteLength / 4), val = new C(vu.buffer, 0, vu.byteLength / C.BYTES_PER_ELEMENT);
    for (let k = 0; k < idx.length; k++) a[idx[k]] = val[k];
    return a;
  }
  const u = unb64(s.d), arr = new C(u.buffer, 0, u.byteLength / C.BYTES_PER_ELEMENT);
  if (live && live.constructor === C && live.length === arr.length) { live.set(arr); return live; }
  return arr.slice();
}
/** where a grid differs from its base: indices and values */
function diff(a, base) {
  const idx = [], val = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== base[i]) { idx.push(i); val.push(a[i]); }
  return { i: b64(new Uint8Array(Uint32Array.from(idx).buffer)), v: b64(new Uint8Array(new a.constructor(val).buffer)) };
}
function undiff(a, base, d) {
  a.set(base);
  if (!d) return;
  const iu = unb64(d.i), vu = unb64(d.v), idx = new Uint32Array(iu.buffer, 0, iu.byteLength / 4), val = new a.constructor(vu.buffer, 0, vu.byteLength / a.BYTES_PER_ELEMENT);
  for (let k = 0; k < idx.length; k++) a[idx[k]] = val[k];
}
const TA = { Float32Array, Float64Array, Int8Array, Int16Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Uint8ClampedArray };

export class SaveGame {
  constructor(game) { this.game = game; }

  /** class names as this build of the game spells them: a save from another build cannot be read */
  fingerprint() { const G = this.game; return ROOTS.map((k) => (G[k] && G[k].constructor ? G[k].constructor.name : '-')).join(',') + '|' + VERSION; }
  /** every object that exists in a fresh game and is referred to by name or index */
  registry() {
    const G = this.game, reg = new Map(), add = (o, tag) => { if (o && typeof o === 'object' && !reg.has(o)) reg.set(o, tag); };
    add(G, 'game');
    for (const k of Object.keys(G)) { const v = G[k]; if (v && typeof v === 'object' && !Array.isArray(v) && v.constructor && v.constructor !== Object && !(TA[v.constructor.name])) add(v, 'm:' + k); }
    if (G.groups) { add(G.groups.soc, 'm:soc'); add(G.groups.motor, 'm:motor'); }
    G.buildings.list.forEach((b, i) => add(b, 'b:' + i));
    G.buildings.pieces.forEach((p, i) => add(p, 'p:' + i));
    const T = G.traffic;
    T.nodes.forEach((n, i) => add(n, 'n:' + i));
    T.edges.forEach((e, i) => add(e, 'e:' + i));
    (T.signals || []).forEach((s, i) => add(s, 's:' + i));
    for (const [k, t] of Object.entries(G.props.types)) { add(t, 'pt:' + k); t.list.forEach((p, i) => add(p, `pr:${k}:${i}`)); }
    G.structs.pieces.forEach((p, i) => add(p, 'sp:' + i));
    G.structs.groups.forEach((g, i) => add(g, 'sg:' + i));
    // little objects of the modules that hold meshes (car types, pools of lights): fixed parts, referred to by where they are
    const walk = (o, path, d) => {
      for (const k of Object.keys(o)) {
        const v = o[k];
        if (!v || typeof v !== 'object' || isThree(v) || ArrayBuffer.isView(v) || (typeof Node !== 'undefined' && v instanceof Node) || reg.has(v)) continue;
        if (Array.isArray(v)) { if (v.length <= 64 && d < 3) v.forEach((x, i) => { if (x && typeof x === 'object' && !Array.isArray(x) && !reg.has(x)) { if (Object.values(x).some((y) => y && typeof y === 'object' && isThree(y))) add(x, `x:${path}.${k}.${i}`); } }); continue; }
        if (v instanceof Map || v instanceof Set) continue;
        if (Object.values(v).some((y) => y && typeof y === 'object' && isThree(y)) && !(v.constructor && v.constructor !== Object && d === 0 && false)) add(v, `x:${path}.${k}`);
        else if (d < 2) walk(v, `${path}.${k}`, d + 1);
      }
    };
    for (const k of ROOTS) if (G[k]) walk(G[k], k, 0);
    return reg;
  }

  // ------------------------------------------------------------ writing
  snapshot() {
    const G = this.game, reg = this.registry(), seen = new Map();
    let next = 0;
    const enc = (v, top) => {
      if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
      if (v === undefined) return { $u: 1 };
      if (typeof v === 'number') return Number.isFinite(v) ? v : { $n: String(v) };
      if (typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') return SKIP;
      if (!top && reg.has(v)) return { $r: reg.get(v) };
      if (typeof Node !== 'undefined' && v instanceof Node) return SKIP;
      if (ArrayBuffer.isView(v)) return packTA(v);
      if (v.isVector3) return { $v3: [v.x, v.y, v.z] };
      if (v.isVector2) return { $v2: [v.x, v.y] };
      if (v.isColor) return { $col: [v.r, v.g, v.b] };
      if (v.isQuaternion) return { $q: [v.x, v.y, v.z, v.w] };
      if (v.isMatrix4) return { $m4: Array.from(v.elements) };
      if (v.isBox3) return { $b3: [v.min.x, v.min.y, v.min.z, v.max.x, v.max.y, v.max.z] };
      if (isThree(v) || v instanceof WeakMap || v instanceof Promise) return SKIP;
      if (seen.has(v)) return { $ref: seen.get(v) };
      const id = next++; seen.set(v, id);
      if (Array.isArray(v)) return { $id: id, $a: v.map((x) => { const e = enc(x); return e === SKIP ? { $k: 1 } : e; }) };
      if (v instanceof Set) return { $id: id, $set: [...v].map((x) => enc(x)).filter((x) => x !== SKIP) };
      if (v instanceof Map) return { $id: id, $map: [...v].map(([a, b]) => [enc(a), enc(b)]).filter(([a, b]) => a !== SKIP && b !== SKIP) };
      const o = { $id: id };
      const cn = v.constructor && v.constructor.name;
      if (cn && cn !== 'Object') o.$c = cn;
      const skip = top && (STATIC[top] || top.skip);
      for (const k of Object.keys(v)) {
        if (skip && skip.has(k)) continue;
        const e = enc(v[k]);
        if (e !== SKIP) o[k] = e;
      }
      return o;
    };
    const data = { v: VERSION, fp: this.fingerprint(), t: Date.now(), city: G.city.seed, nb: G.city.nb, roots: {}, world: {}, reg: {} };
    for (const k of ROOTS) if (G[k]) data.roots[k] = enc(G[k], { skip: new Set(SKIPKEYS[k] || []) });
    // the ground: walls and fences the army put up, rubble piled in the streets; only what differs
    data.world.solid = G.terrain ? diff(G.terrain.solid, G.military.solid0) : null;
    data.world.rubble = diff(G.rubble.h, G.rubble.ground);
    // the changing parts of indexed world objects
    for (const [o, tag] of reg) {
      const kind = tag.split(':')[0];
      if (STATIC[kind]) data.reg[tag] = enc(o, kind);
    }
    // the fabric of the city: compact
    const P = G.buildings.pieces, st = new Uint8Array(P.length), dm = new Uint8Array(P.length);
    P.forEach((p, i) => { st[i] = p.state; dm[i] = Math.round(p.dmg * 255); });
    data.world.pieces = { st: packTA(st), dm: packTA(dm) };
    const pix = new Map(P.map((p, i) => [p, i]));
    data.world.burn = G.fire.pieces.filter((p) => p.fire).map((p) => [pix.get(p), p.fire]);
    data.world.props = {};
    for (const [k, t] of Object.entries(G.props.types)) data.world.props[k] = b64(Uint8Array.from(t.list, (p) => (p.alive ? 1 : 0)));
    data.world.structs = b64(Uint8Array.from(G.structs.pieces, (p) => (p.alive ? 1 : 0) | (Math.min(127, Math.round((p.burnt || 0) * 127)) << 1)));
    data.world.hour = G.env.hour;
    data.world.scars = packTA(G.scars.data);
    data.world.dust = packTA(G.scars.dust);
    data.world.camera = { x: G.rig.goal.x, z: G.rig.goal.z, dist: G.rig.goal.dist, yaw: G.rig.goal.yaw };
    data.world.ui = { vdone: [...(G.ui.vdone || [])], done: [...(G.ui.done || [])] };
    return data;
  }

  // ------------------------------------------------------------ reading
  restore(data) {
    const G = this.game;
    if (!data || data.v !== VERSION || data.fp !== this.fingerprint()) throw new Error('save from another version');
    G.rebuild(true);
    const M0 = G.military;
    const reg = this.registry(), byTag = new Map([...reg].map(([o, t]) => [t, o]));
    // classes that live objects of the fresh game are made of, for objects that do not exist yet
    const protos = new Map(); const seenP = new Set();
    const scan = (v, d) => {
      if (!v || typeof v !== 'object' || seenP.has(v) || d > 6 || isThree(v) || ArrayBuffer.isView(v)) return; seenP.add(v);
      const cn = v.constructor && v.constructor.name; if (cn && cn !== 'Object' && cn !== 'Array' && !protos.has(cn)) protos.set(cn, Object.getPrototypeOf(v));
      if (Array.isArray(v)) { for (let i = 0; i < Math.min(v.length, 40); i++) scan(v[i], d + 1); } else if (!(v instanceof Map) && !(v instanceof Set)) for (const k of Object.keys(v)) scan(v[k], d + 1);
    };
    for (const k of ROOTS) scan(G[k], 0);
    const ids = new Map(), fixes = [];
    const keep = (x) => x === undefined || typeof x === 'function' || (x && typeof x === 'object' && (isThree(x) || (typeof Node !== 'undefined' && x instanceof Node)));
    const dec = (s, live) => {
      if (s === null || typeof s !== 'object') return s;
      if (s.$u) return undefined;
      if (s.$n !== undefined) return Number(s.$n);
      if (s.$r !== undefined) { const o = byTag.get(s.$r); if (!o && s.$r[0] !== 'x') console.warn('save: missing', s.$r); return o || live; }
      if (s.$ref !== undefined) { if (ids.has(s.$ref)) return ids.get(s.$ref); const ph = {}; fixes.push(ph); return ph; }
      if (s.$ta) return unpackTA(s, live);
      if (s.$v3) { const o = live && live.isVector3 ? live : new THREE.Vector3(); return o.set(...s.$v3); }
      if (s.$v2) { const o = live && live.isVector2 ? live : new THREE.Vector2(); return o.set(...s.$v2); }
      if (s.$col) { const o = live && live.isColor ? live : new THREE.Color(); return o.setRGB(...s.$col); }
      if (s.$q) { const o = live && live.isQuaternion ? live : new THREE.Quaternion(); return o.set(...s.$q); }
      if (s.$m4) { const o = live && live.isMatrix4 ? live : new THREE.Matrix4(); return o.fromArray(s.$m4); }
      if (s.$b3) { const o = live && live.isBox3 ? live : new THREE.Box3(); o.min.set(s.$b3[0], s.$b3[1], s.$b3[2]); o.max.set(s.$b3[3], s.$b3[4], s.$b3[5]); return o; }
      if (s.$a) {
        const a = Array.isArray(live) ? live : []; ids.set(s.$id, a);
        const old = a.slice();
        for (let i = 0; i < s.$a.length; i++) { const e = s.$a[i]; a[i] = e && e.$k ? old[i] : dec(e, old[i]); }
        a.length = s.$a.length; return a;
      }
      if (s.$set) { const o = live instanceof Set ? live : new Set(); ids.set(s.$id, o); o.clear(); for (const e of s.$set) o.add(dec(e)); return o; }
      if (s.$map) { const o = live instanceof Map ? live : new Map(); ids.set(s.$id, o); o.clear(); for (const [a, b] of s.$map) o.set(dec(a), dec(b)); return o; }
      const cn = s.$c || 'Object';
      let o = live && typeof live === 'object' && !Array.isArray(live) && ((live.constructor && live.constructor.name) || 'Object') === cn ? live : null;
      if (!o) o = cn === 'Object' ? {} : Object.create(protos.get(cn) || Object.prototype);
      if (s.$id !== undefined) ids.set(s.$id, o);
      mergeInto(o, s);
      return o;
    };
    const mergeInto = (o, s, skip) => {
      for (const k of Object.keys(s)) {
        if (k[0] === '$') continue;
        if (skip && skip.has(k)) continue;
        o[k] = dec(s[k], o[k]);
      }
      // anything the save did not have, and could have written, was not there
      for (const k of Object.keys(o)) if (!(k in s) && !(skip && skip.has(k)) && !keep(o[k]) && !reg.has(o[k])) delete o[k];
    };
    for (const k of ROOTS) if (data.roots[k] && G[k]) { ids.set(data.roots[k].$id, G[k]); mergeInto(G[k], data.roots[k], new Set(SKIPKEYS[k] || [])); }
    for (const [tag, s] of Object.entries(data.reg)) { const o = byTag.get(tag); if (o) { ids.set(s.$id, o); mergeInto(o, s, STATIC[tag.split(':')[0]]); } }
    if (data.world.solid && G.terrain) undiff(G.terrain.solid, G.military.solid0, data.world.solid);
    undiff(G.rubble.h, G.rubble.ground, data.world.rubble);
    if (fixes.length) console.warn('save: unresolved forward refs', fixes.length);
    this.redraw(data);
  }

  /** every system draws itself again from what was loaded */
  redraw(data) {
    const G = this.game, B = G.buildings, W = data.world;
    // the city fabric
    const st = unpackTA(W.pieces.st), dm = unpackTA(W.pieces.dm);
    B.pieces.forEach((p, i) => {
      p.state = st[i]; if (dm[i]) B.setDamage(p, dm[i] / 255);
      if (p.state !== 0) B.hidePiece(p);
    });
    if (G.sky) G.sky.full();
    for (const b of B.list) b.fireN = 0;
    if (W.burn) for (const [i, f] of W.burn) { const p = B.pieces[i]; if (p && f) { p.fire = f; p.b.fireN++; } }
    if (G.fire) G.fire.pieces = G.fire.pieces.filter((p) => p.fire && typeof p.fire === 'object');
    for (const b of B.list) { b.intact = b.pieces.reduce((n, p) => n + (p.state === 0 ? 1 : 0), 0); b.dirty = false; b.inQueue = false; }
    B.stats.destroyed = B.pieces.reduce((n, p) => n + (p.state !== 0 ? 1 : 0), 0);
    B.markAttrs && B.markAttrs();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const [k, t] of Object.entries(G.props.types)) {
      const al = unb64(W.props[k] || '');
      t.list.forEach((p, i) => { if (al[i] === 0) { p.alive = false; t.mesh.setMatrixAt(p.idx, zero); } });
      t.mesh.instanceMatrix.needsUpdate = true;
    }
    const sa = unb64(W.structs);
    G.structs.pieces.forEach((p, i) => { p.alive = !!(sa[i] & 1); p.burnt = (sa[i] >> 1) / 127; if (!p.alive) G.structs.mesh.setMatrixAt(p.id, zero); });
    G.structs.mesh.instanceMatrix.needsUpdate = true;
    G.env.hour = W.hour;
    // army camp and roadblocks, refugee camp
    const M = G.military, keepL = [M.floods, M.searchlights, M.genAt].map((a) => (Array.isArray(a) ? a.slice() : a));
    for (let s = 1; s <= M.camp.stage; s++) M.buildCamp(s);
    for (const b of M.blocks || []) { const st2 = b.stage; for (let s = 1; s <= st2; s++) { b.stage = s; M.buildBlock(b); } b.stage = st2; }
    // building the camp again registered its lights and floods a second time: the saved lists stand
    if (Array.isArray(keepL[0])) { M.floods.length = 0; M.floods.push(...keepL[0]); }
    if (Array.isArray(keepL[1])) { M.searchlights.length = 0; M.searchlights.push(...keepL[1]); }
    M.genAt = keepL[2];
    unpackTA(W.scars, G.scars.data); G.scars.tex.needsUpdate = true;
    if (W.dust) { unpackTA(W.dust, G.scars.dust); G.scars.dustTex.needsUpdate = true; }
    G.rubble.markAll && G.rubble.markAll();
    if (G.refuge.open) G.refuge.group.visible = true;
    // cars that were on their way somewhere lost the errand they were on: give them one back
    for (const c of G.traffic.cars) {
      if (!c) continue;
      if (c.dest && !c.dest.fn) c.dest.fn = c.mil ? (cc) => M.assign(cc) : null;
      if (c.hold && !c.holdFn && c.mil) c.holdFn = (cc) => M.assign(cc);
    }
    if (W.camera) { Object.assign(G.rig.goal, W.camera); }
    if (G.ui.vdone) { G.ui.vdone.clear(); for (const id of W.ui.vdone) G.ui.vdone.add(id); }
    if (G.ui.done && W.ui.done) { G.ui.done.clear(); for (const id of W.ui.done) G.ui.done.add(id); }
    if (G.renderer.shadowMap) G.renderer.shadowMap.needsUpdate = true;
  }

  // ------------------------------------------------------------ storage: IndexedDB, compressed
  db() {
    if (this._db) return this._db;
    this._db = new Promise((res, rej) => {
      const r = indexedDB.open('crumbleton-runs', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('runs');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return this._db;
  }
  async put(key, val) { const d = await this.db(); return new Promise((res, rej) => { const t = d.transaction('runs', 'readwrite'); t.objectStore('runs').put(val, key); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
  async get(key) { const d = await this.db(); return new Promise((res, rej) => { const r = d.transaction('runs').objectStore('runs').get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  async del(key) { const d = await this.db(); return new Promise((res) => { const t = d.transaction('runs', 'readwrite'); t.objectStore('runs').delete(key); t.oncomplete = res; t.onerror = res; }); }

  async pack(obj) {
    const json = JSON.stringify(obj);
    if (typeof CompressionStream === 'undefined') return json;
    const s = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async unpack(v) {
    if (typeof v === 'string') return JSON.parse(v);
    const s = new Blob([v]).stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(s).text());
  }

  /** the run in progress, for the title screen: day, infections, when */
  async info() {
    try {
      const m = await this.get('meta');
      // a run saved by another version of the game cannot be read back: drop it rather than offer it
      if (m && m.fp !== this.fingerprint()) { await this.clear(); return null; }
      return m || null;
    } catch { return null; }
  }
  async save() {
    const G = this.game, V = G.virus;
    if (!V.on || V.result || !G.started || this.busy) return false;
    this.busy = true;
    try {
      const data = this.snapshot();
      const blob = await this.pack(data);
      await this.put('run', blob);
      await this.put('meta', { t: Date.now(), day: Math.floor(V.t / 480) + 1, inf: V.infections, gen: G.meta.d.n + 1, fp: this.fingerprint(), city: G.city.seed, nb: G.city.nb, cityName: G.city.name, size: blob.length || blob.byteLength });
      return true;
    } catch (e) { console.warn('save failed', e); return false; } finally { this.busy = false; }
  }
  async load() {
    const t0 = performance.now(), v = await this.get('run');
    if (!v) return false;
    const t1 = performance.now(), data = await this.unpack(v), t2 = performance.now();
    // a run is tied to the city it was played in
    if ((data.city || 11) !== this.game.city.seed || (data.nb || 8) !== this.game.city.nb) throw new Error('saved in another city');
    this.restore(data);
    this.timing = { read: t1 - t0, unpack: t2 - t1, restore: performance.now() - t2 };
    return true;
  }
  async clear() { try { await this.del('run'); await this.del('meta'); } catch { /* no storage */ } }
}
