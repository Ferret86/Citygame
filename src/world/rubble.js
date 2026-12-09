import { WORLD_HALF } from '../config.js';

/** Height field used for rubble piles, ground support and traffic blocking. */
export class Rubble {
  constructor(half = WORLD_HALF, res = 1) {
    this.half = half; this.res = res;
    this.n = Math.ceil((half * 2) / res);
    this.base = new Float32Array(this.n * this.n);
    this.h = new Float32Array(this.n * this.n);
  }
  idx(x, z) {
    const i = Math.floor((x + this.half) / this.res), j = Math.floor((z + this.half) / this.res);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return -1;
    return i + j * this.n;
  }
  setBaseRect(x0, z0, x1, z1, y) {
    for (let z = z0; z < z1; z += this.res) for (let x = x0; x < x1; x += this.res) {
      const k = this.idx(x + 0.01, z + 0.01); if (k >= 0) { this.base[k] = y; this.h[k] = Math.max(this.h[k], y); }
    }
  }
  get(x, z) { const k = this.idx(x, z); return k < 0 ? 0 : this.h[k]; }
  /** amount of rubble above the base ground */
  pile(x, z) { const k = this.idx(x, z); return k < 0 ? 0 : this.h[k] - this.base[k]; }
  raise(x, z, r, top) {
    const rr = Math.max(0.5, r);
    for (let dz = -rr; dz <= rr; dz += this.res) for (let dx = -rr; dx <= rr; dx += this.res) {
      if (dx * dx + dz * dz > rr * rr) continue;
      const k = this.idx(x + dx, z + dz); if (k < 0) continue;
      const fall = 1 - Math.sqrt(dx * dx + dz * dz) / (rr + 1.2) * 0.5;
      const t = this.base[k] + (top - this.base[k]) * fall;
      if (t > this.h[k]) this.h[k] = t;
    }
  }
  /** the ground as the city was built: where layers overlap the higher one stands, which base alone does not keep */
  get ground() { if (!this.h0) this.h0 = this.h.slice(); return this.h0; }
  reset() { this.h.set(this.ground); }
}
