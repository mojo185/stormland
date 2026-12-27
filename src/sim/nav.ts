import { T } from './mapgen';
import type { State } from './state';

/** Begaanbaarheid en looproutes. Volledig afgeleid van de toestand; wordt nooit meegestuurd. */
export class Nav {
  readonly w: number;
  readonly h: number;
  /** bit 0: geblokkeerd voor grondeenheden, bit 1: geblokkeerd voor zwevers */
  readonly block: Uint8Array;
  /** gebouw-id per tegel */
  readonly occ: Int32Array;
  private flows = new Map<number, Uint16Array>();

  constructor(s: State) {
    this.w = s.w;
    this.h = s.h;
    this.block = new Uint8Array(s.w * s.h);
    this.occ = new Int32Array(s.w * s.h);
    this.rebuild(s);
  }

  rebuild(s: State) {
    this.flows.clear();
    this.occ.fill(0);
    for (let i = 0; i < this.block.length; i++) {
      const t = s.tiles[i];
      this.block[i] = t === T.ROCK || t === T.TREE ? 3 : t === T.RIVER && s.weather.high ? 1 : 0;
    }
    for (const b of s.buildings)
      for (let y = b.ty; y < b.ty + b.size; y++)
        for (let x = b.tx; x < b.tx + b.size; x++) {
          const k = y * this.w + x;
          this.occ[k] = b.id;
          this.block[k] = 3;
        }
  }

  blocked(x: number, y: number, hover: boolean): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return true;
    return (this.block[Math.floor(y) * this.w + Math.floor(x)] & (hover ? 2 : 1)) !== 0;
  }

  /** Dichtstbijzijnde begaanbare tegel, als tegelindex. */
  nearest(x: number, y: number, hover: boolean): number {
    const tx = Math.max(0, Math.min(this.w - 1, Math.floor(x)));
    const ty = Math.max(0, Math.min(this.h - 1, Math.floor(y)));
    const bit = hover ? 2 : 1;
    if (!(this.block[ty * this.w + tx] & bit)) return ty * this.w + tx;
    for (let r = 1; r < 24; r++) {
      let best = -1;
      let bd = 1e9;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const nx = tx + dx;
          const ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
          if (this.block[ny * this.w + nx] & bit) continue;
          const ex = nx + 0.5 - x;
          const ey = ny + 0.5 - y;
          const d = ex * ex + ey * ey;
          if (d < bd) {
            bd = d;
            best = ny * this.w + nx;
          }
        }
      if (best >= 0) return best;
    }
    return ty * this.w + tx;
  }

  /** Afstandsveld naar een doeltegel (Dial's algoritme, kosten 10/14). */
  flow(goal: number, hover: boolean): Uint16Array {
    const key = goal * 2 + (hover ? 1 : 0);
    const hit = this.flows.get(key);
    if (hit) return hit;
    if (this.flows.size > 160) this.flows.delete(this.flows.keys().next().value!);
    const { w, h, block } = this;
    const bit = hover ? 2 : 1;
    const dist = new Uint16Array(w * h).fill(65535);
    const buckets: number[][] = Array.from({ length: 15 }, () => []);
    dist[goal] = 0;
    buckets[0].push(goal);
    let left = 1;
    for (let d = 0; left > 0; d++) {
      const b = buckets[d % 15];
      for (let i = 0; i < b.length; i++) {
        const k = b[i];
        left--;
        if (dist[k] !== d) continue;
        const x = k % w;
        const y = (k - x) / w;
        for (let n = 0; n < 8; n++) {
          const nx = x + DX[n];
          const ny = y + DY[n];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nk = ny * w + nx;
          if (block[nk] & bit) continue;
          if (n > 3 && (block[y * w + nx] & bit || block[ny * w + x] & bit)) continue;
          const nd = d + (n > 3 ? 14 : 10);
          if (nd < dist[nk]) {
            dist[nk] = nd;
            buckets[nd % 15].push(nk);
            left++;
          }
        }
      }
      b.length = 0;
    }
    this.flows.set(key, dist);
    return dist;
  }

  /** Volgende tegel richting doel, of -1. */
  next(field: Uint16Array, k: number, hover: boolean): number {
    const { w, h, block } = this;
    const bit = hover ? 2 : 1;
    const x = k % w;
    const y = (k - x) / w;
    let best = -1;
    let bd = field[k];
    for (let n = 0; n < 8; n++) {
      const nx = x + DX[n];
      const ny = y + DY[n];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nk = ny * w + nx;
      if (n > 3 && (block[y * w + nx] & bit || block[ny * w + x] & bit)) continue;
      if (field[nk] < bd) {
        bd = field[nk];
        best = nk;
      }
    }
    return best;
  }

  /** Vrije rechte lijn, met wat marge voor de breedte van de eenheid. */
  clear(x0: number, y0: number, x1: number, y1: number, hover: boolean): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 0.01) return true;
    const n = Math.ceil(d * 2.5);
    const ox = (-dy / d) * 0.32;
    const oy = (dx / d) * 0.32;
    for (let i = 1; i <= n; i++) {
      const x = x0 + (dx * i) / n;
      const y = y0 + (dy * i) / n;
      if (this.blocked(x + ox, y + oy, hover) || this.blocked(x - ox, y - oy, hover)) return false;
    }
    return true;
  }
}

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];
