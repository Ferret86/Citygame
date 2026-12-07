/**
 * Uniform grid with linked lists in typed arrays: O(1) insert, rebuilt every
 * frame. Used for neighbour queries of cars and pedestrians.
 */
export class SpatialHash {
  constructor(half, cell, maxItems) {
    this.half = half; this.cell = cell;
    this.n = Math.ceil((half * 2) / cell);
    this.head = new Int32Array(this.n * this.n).fill(-1);
    this.next = new Int32Array(maxItems);
    this.used = [];
  }
  ensure(n) { if (n > this.next.length) this.next = new Int32Array(n * 2); }
  clear() {
    const h = this.head;
    for (let k = 0; k < this.used.length; k++) h[this.used[k]] = -1;
    this.used.length = 0;
  }
  cellOf(x, z) {
    const i = Math.floor((x + this.half) / this.cell), j = Math.floor((z + this.half) / this.cell);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return -1;
    return i + j * this.n;
  }
  insert(id, x, z) {
    const c = this.cellOf(x, z); if (c < 0) return;
    if (this.head[c] === -1) this.used.push(c);
    this.next[id] = this.head[c]; this.head[c] = id;
  }
  /** calls fn(id) for items in cells overlapping the square of radius r; return true from fn to stop */
  query(x, z, r, fn) {
    const cs = this.cell, n = this.n;
    const i0 = Math.max(0, Math.floor((x - r + this.half) / cs)), i1 = Math.min(n - 1, Math.floor((x + r + this.half) / cs));
    const j0 = Math.max(0, Math.floor((z - r + this.half) / cs)), j1 = Math.min(n - 1, Math.floor((z + r + this.half) / cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      for (let id = this.head[i + j * n]; id !== -1; id = this.next[id]) if (fn(id)) return true;
    }
    return false;
  }
}
