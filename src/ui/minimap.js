import * as THREE from 'three';
import { CITY_HALF, WORLD_HALF } from '../config.js';
import { K } from '../world/ground.js';
import { SITES } from '../world/outskirts.js';

/*
 * The map in the corner: the ground as built (roads, water, fields), the
 * buildings by how much of them still stands and who holds them, the dead,
 * the living, the army, and the patch of ground the camera looks at. Two
 * scales: the town, or the whole region with the army's camp and the villages.
 * A click or a drag on the map moves the camera there.
 *
 * The ground is drawn once into its own canvas; buildings every second; people
 * four times a second. Nothing is drawn while the map is folded away.
 */
const COL = {
  [K.GRASS]: '#7e9a5c', [K.ASPHALT]: '#55575c', [K.SIDEWALK]: '#9d998f', [K.PLAZA]: '#a8a091', [K.MARK]: '#55575c',
  [K.WATER]: '#3f6f93', [K.SOIL]: '#6e5a40', [K.PARKING]: '#5f6064', [K.CURB]: '#8f8c84', [K.FIELD]: '#a59a5c',
  [K.HEDGE]: '#4f6f3c', [K.PATH]: '#a39a80', [K.YMARK]: '#55575c', [K.COURT]: '#8a5a44', [K.SAND]: '#b3a67e',
};
const RES = 4; // metres to a pixel of the ground canvas

export class MiniMap {
  constructor(ui) {
    this.ui = ui; this.g = ui.g;
    this.region = false; this.t = 0; this.bt = 0;
    this.folded = typeof innerWidth === 'number' && (innerWidth < 760 || innerHeight < 520);
    const el = this.el = document.createElement('div');
    el.className = 'mm hidden' + (this.folded ? ' folded' : '');
    el.innerHTML = `<div class="mm-bar"><b>Map</b><button class="mm-scale" title="Town or the whole region">Region</button><button class="mm-fold" title="Fold the map away">${this.folded ? '+' : '–'}</button></div>
      <div class="mm-box"><canvas></canvas><span class="mm-n">N</span></div>
      <div class="mm-key"><span><i class="z"></i>infected</span><span><i class="h"></i>people</span><span><i class="s"></i>army</span><span><i class="sh"></i>held</span></div>`;
    document.body.appendChild(el);
    this.cv = el.querySelector('canvas'); this.ctx = this.cv.getContext('2d');
    el.querySelector('.mm-scale').onclick = () => { this.region = !this.region; el.querySelector('.mm-scale').textContent = this.region ? 'Town' : 'Region'; this.bt = 0; this.draw(true); };
    el.querySelector('.mm-fold').onclick = () => { this.folded = !this.folded; el.classList.toggle('folded', this.folded); el.querySelector('.mm-fold').textContent = this.folded ? '+' : '–'; this.bt = 0; };
    el.querySelector('.mm-bar b').onclick = () => { if (this.folded) el.querySelector('.mm-fold').click(); };
    // steer the camera: click or drag on the map
    const go = (e) => {
      const r = this.cv.getBoundingClientRect(), E = this.extent();
      const x = ((e.clientX - r.left) / r.width * 2 - 1) * E, z = ((e.clientY - r.top) / r.height * 2 - 1) * E;
      const rig = this.g.rig, lim = WORLD_HALF - 60;
      rig.goal.x = Math.max(-lim, Math.min(lim, x)); rig.goal.z = Math.max(-lim, Math.min(lim, z));
    };
    this.cv.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.drag = true; this.cv.setPointerCapture(e.pointerId); go(e); });
    this.cv.addEventListener('pointermove', (e) => { if (this.drag) { e.stopPropagation(); go(e); } });
    this.cv.addEventListener('pointerup', (e) => { this.drag = false; e.stopPropagation(); });
    this.cv.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    this.size();
    addEventListener('resize', () => this.size());
  }

  size() {
    const d = Math.min(2, devicePixelRatio || 1), css = this.cv.clientWidth || 196;
    this.px = Math.round(css * d);
    this.cv.width = this.cv.height = this.px;
    this.bt = 0;
  }
  extent() { return this.region ? WORLD_HALF : CITY_HALF + 70; }

  /** the ground, drawn once from the terrain raster */
  ground() {
    if (this.groundCv) return this.groundCv;
    const T = this.g.terrain, n = Math.ceil((T.half * 2) / RES), cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const c = cv.getContext('2d'), img = c.createImageData(n, n), step = RES / T.res;
    const rgb = {}; for (const k in COL) { const v = parseInt(COL[k].slice(1), 16); rgb[k] = [v >> 16, (v >> 8) & 255, v & 255]; }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      // the most telling kind in the cell: water and road win over grass
      let best = K.GRASS, rank = -1;
      for (let b = 0; b < step; b++) for (let a = 0; a < step; a++) {
        const ti = Math.min(T.n - 1, i * step + a), tj = Math.min(T.n - 1, j * step + b), k = T.kind[ti + tj * T.n];
        const r = k === K.WATER ? 4 : k === K.ASPHALT || k === K.MARK || k === K.YMARK ? 3 : k === K.GRASS ? 0 : k === K.FIELD ? 1 : 2;
        if (r > rank) { rank = r; best = k; }
      }
      const o = (i + j * n) * 4, v = rgb[best] || rgb[K.GRASS];
      img.data[o] = v[0]; img.data[o + 1] = v[1]; img.data[o + 2] = v[2]; img.data[o + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    this.groundHalf = T.half;
    return (this.groundCv = cv);
  }

  update(dt) {
    const G = this.g, show = !!G.started;
    this.el.classList.toggle('hidden', !show);
    if (this.on !== (show && !this.folded)) { this.on = show && !this.folded; document.body.classList.toggle('mm-on', this.on); } // the side panels make room
    if (!show || this.folded) return;
    this.t -= dt; this.bt -= dt;
    if (this.t > 0) return;
    this.t = 0.25;
    this.draw(this.bt <= 0);
  }

  draw(full) {
    const G = this.g, c = this.ctx, W = this.px, E = this.extent(), s = W / (2 * E);
    const X = (x) => (x + E) * s, Z = (z) => (z + E) * s;
    // the ground and the buildings are kept in a layer redrawn once a second
    if (full || !this.layer) {
      this.bt = 1;
      if (!this.layer || this.layer.width !== W) { this.layer = document.createElement('canvas'); this.layer.width = this.layer.height = W; }
      const l = this.layer.getContext('2d'), gc = this.ground(), gh = this.groundHalf;
      l.imageSmoothingEnabled = true;
      l.drawImage(gc, (gh - E) / RES, (gh - E) / RES, (2 * E) / RES, (2 * E) / RES, 0, 0, W, W);
      const P = G.peds, B = G.buildings.list;
      for (const b of B) {
        if (!b.total) continue;
        const f = b.intact / b.total, x0 = X(b.x0), z0 = Z(b.z0), w = Math.max(1, b.nx * 3 * s), h = Math.max(1, b.nz * 3 * s);
        if (x0 > W || z0 > W || x0 + w < 0 || z0 + h < 0) continue;
        const sv = b.sv, held = P && P.occH && P.occH[b.id] > 0 && !(sv && sv.overrun), lost = (sv && sv.overrun) || (P && P.occZ && P.occZ[b.id] > 0);
        l.fillStyle = f < 0.35 ? '#4a3b33' : lost ? '#b8473b' : held ? '#86c25e' : f < 0.8 ? '#a08b74' : '#bfb6a5';
        l.fillRect(x0, z0, w, h);
      }
      // the army's camp and the refugee camp, once they stand
      const M = G.military;
      if (M && M.camp && M.camp.stage > 0) this.site(l, SITES.camp, X, Z, '#5b8fd6');
      if (G.refuge && G.refuge.open) this.site(l, SITES.refuge, X, Z, '#d6b35b');
    }
    c.drawImage(this.layer, 0, 0);
    // people: the living faint, the dead bright
    const P = G.peds, dot = Math.max(1.2, W / 170), big = Math.max(2.6, W / 72);
    if (P && P.count) {
      c.fillStyle = 'rgba(255,255,255,.6)';
      for (let i = 0; i < P.count; i++) if (P.zom[i] === 0 && P.x[i] < 9e4) c.fillRect(X(P.x[i]) - dot / 2, Z(P.z[i]) - dot / 2, dot, dot);
      // the dead: a dark rim so they show on any ground
      c.fillStyle = '#2a0b08';
      for (let i = 0; i < P.count; i++) if (P.zom[i] === 2 && P.x[i] < 9e4) c.fillRect(X(P.x[i]) - big / 2 - 0.6, Z(P.z[i]) - big / 2 - 0.6, big + 1.2, big + 1.2);
      c.fillStyle = '#ff3b2b';
      for (let i = 0; i < P.count; i++) if (P.zom[i] === 2 && P.x[i] < 9e4) c.fillRect(X(P.x[i]) - big / 2, Z(P.z[i]) - big / 2, big, big);
    }
    const M = G.military;
    if (M && M.soldiers) { c.fillStyle = '#6fa8ff'; for (const q of M.soldiers) if (q && q.alive) c.fillRect(X(q.x) - big / 2, Z(q.z) - big / 2, big, big); }
    // what the camera sees: the four corners of the screen on the ground
    const cam = G.camera, pts = [];
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      _v.set(u, v, 0.5).unproject(cam).sub(cam.position).normalize();
      const t = _v.y < -0.02 ? -cam.position.y / _v.y : 3000;
      pts.push([cam.position.x + _v.x * Math.min(t, 3000), cam.position.z + _v.z * Math.min(t, 3000)]);
    }
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = Math.max(1, W / 160);
    c.beginPath(); pts.forEach(([x, z], k) => (k ? c.lineTo(X(x), Z(z)) : c.moveTo(X(x), Z(z)))); c.closePath(); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.08)'; c.fill();
  }
  site(l, S, X, Z, col) {
    l.strokeStyle = col; l.lineWidth = Math.max(1.5, this.px / 120);
    l.strokeRect(X(S.x0), Z(S.z0), X(S.x1) - X(S.x0), Z(S.z1) - Z(S.z0));
  }
}
const _v = new THREE.Vector3();
