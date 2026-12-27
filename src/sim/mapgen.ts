// Kaartgenerator. Puntsymmetrisch, dus eerlijk voor beide kanten.
// Gebruikt alleen + - * / en Math.floor/sqrt: die geven op elk toestel exact hetzelfde.

export const T = { GRASS: 0, SAND: 1, ROCK: 2, TREE: 3, RIVER: 4, BRIDGE: 5 } as const;

export function rand(s: { rng: number }): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Gladde ruis op een rooster van willekeurige getallen. */
export function makeNoise(r: { rng: number }, cells: number): (x: number, y: number) => number {
  const n = cells + 2;
  const g = new Float64Array(n * n);
  for (let i = 0; i < g.length; i++) g[i] = rand(r);
  return (x, y) => {
    const cx = Math.max(0, Math.min(cells - 0.0001, x * cells));
    const cy = Math.max(0, Math.min(cells - 0.0001, y * cells));
    const ix = Math.floor(cx);
    const iy = Math.floor(cy);
    let fx = cx - ix;
    let fy = cy - iy;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const a = g[iy * n + ix] * (1 - fx) + g[iy * n + ix + 1] * fx;
    const b = g[(iy + 1) * n + ix] * (1 - fx) + g[(iy + 1) * n + ix + 1] * fx;
    return a * (1 - fy) + b * fy;
  };
}

export interface MapInfo {
  w: number;
  h: number;
  tiles: Uint8Array;
  res: Uint16Array;
  /** startplekken per kant; kant 1 is het spiegelbeeld van kant 0 */
  starts: { x: number; y: number }[][];
}

export const MAP_SIZE = 88;
/** plek van de bruggen langs de rivier (−1..1) */
export const BRIDGES = [-0.42, 0.42];
export const RIVER_HALF = 2.7;

export interface River {
  /** afstand langs (−1..1) en dwars op de rivier (in tegels) */
  uv(x: number, y: number): [number, number];
  mid(u: number): number;
  at(u: number): { x: number; y: number };
}

export function makeRiver(seed: number): River {
  const r = { rng: seed ^ 0x51f15e };
  const a = (rand(r) * 2 - 1) * 9;
  const b = (rand(r) * 2 - 1) * 14;
  const c = MAP_SIZE / 2;
  const S = 0.7071067811865476;
  // Oneven veelterm: symmetrisch onder een halve draai.
  const mid = (u: number) => a * u * (1 - u * u) * 2.2 + b * u * (u * u - 0.25) * (1 - u * u) * 3;
  return {
    mid,
    uv(x, y) {
      const dx = x - c;
      const dy = y - c;
      return [((dx + dy) * S) / (c / S), (dx - dy) * S];
    },
    at(u) {
      const l = u * (c / S);
      const v = mid(u);
      return { x: c + (l + v) * S, y: c + (l - v) * S };
    },
  };
}

export function generateMap(seed: number, perSide: number): MapInfo {
  const w = MAP_SIZE;
  const h = MAP_SIZE;
  const tiles = new Uint8Array(w * h);
  const res = new Uint16Array(w * h);
  const river = makeRiver(seed);
  const r = { rng: seed ^ 0x2c1b3c6d };

  // Kant 0 ligt linksonder (kleine x, grote y).
  const mine = perSide === 1 ? [{ x: 15, y: h - 15 }] : [{ x: 12, y: 46 }, { x: 40, y: h - 13 }];
  const starts = [mine, mine.map((p) => ({ x: w - p.x, y: h - p.y }))];

  const rock = makeNoise(r, 11);
  const rock2 = makeNoise(r, 26);
  const tree = makeNoise(r, 14);
  const sand = makeNoise(r, 6);

  const nearStart = (x: number, y: number) => {
    let d = 1e9;
    for (const side of starts)
      for (const s of side) {
        const dx = x - s.x;
        const dy = y - s.y;
        d = Math.min(d, Math.sqrt(dx * dx + dy * dy));
      }
    return d;
  };
  const bridgeAt = BRIDGES.map((u) => river.at(u));

  for (let i = 0; i < w * h; i++) {
    const mirror = w * h - 1 - i;
    if (mirror < i) {
      tiles[i] = tiles[mirror];
      continue;
    }
    const x = (i % w) + 0.5;
    const y = Math.floor(i / w) + 0.5;
    const [u, v] = river.uv(x, y);
    const off = Math.abs(v - river.mid(u));
    let t: number = sand(x / w, y / h) > 0.56 ? T.SAND : T.GRASS;
    if (off < RIVER_HALF) t = T.RIVER;
    else if (off < RIVER_HALF + 1.6) t = T.SAND;
    else {
      const ds = nearStart(x, y);
      let db = 1e9;
      for (const b of bridgeAt) db = Math.min(db, Math.sqrt((x - b.x) * (x - b.x) + (y - b.y) * (y - b.y)));
      if (ds > 11 && db > 7.5) {
        if (rock(x / w, y / h) * 0.72 + rock2(x / w, y / h) * 0.28 > 0.655) t = T.ROCK;
        else if (tree(x / w, y / h) * 0.7 + rock2(y / h, x / w) * 0.3 > 0.645) t = T.TREE;
      }
    }
    tiles[i] = t;
  }

  // Bruggen haaks over de rivier.
  for (const u0 of BRIDGES) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const [u, v] = river.uv(x + 0.5, y + 0.5);
        const along = Math.abs(u - u0) * (w / 2) * 1.4142135623730951;
        if (along < 1.7 && Math.abs(v - river.mid(u0)) < RIVER_HALF + 2.6 && tiles[y * w + x] === T.RIVER) tiles[y * w + x] = T.BRIDGE;
      }
  }

  // Vrije corridors van elke basis naar beide bruggen, zodat er altijd een weg is.
  const carve = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2);
    for (let i = 0; i <= n; i++) {
      const cx = x0 + ((x1 - x0) * i) / n;
      const cy = y0 + ((y1 - y0) * i) / n;
      for (let y = Math.floor(cy - 1.5); y <= cy + 1.5; y++)
        for (let x = Math.floor(cx - 1.5); x <= cx + 1.5; x++) {
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const k = y * w + x;
          if (tiles[k] === T.ROCK || tiles[k] === T.TREE) {
            tiles[k] = T.SAND;
            tiles[w * h - 1 - k] = T.SAND;
          }
        }
    }
  };
  for (const s of mine)
    for (const b of bridgeAt) {
      // eindig aan onze kant van de brug
      const S = 0.7071067811865476;
      carve(s.x, s.y, b.x - S * (RIVER_HALF + 2), b.y + S * (RIVER_HALF + 2));
    }

  // Ingesloten plekken dichtmaken: alles moet bereikbaar zijn als het water hoog staat.
  const seen = new Uint8Array(w * h);
  const stack = [Math.floor(mine[0].y) * w + Math.floor(mine[0].x)];
  seen[stack[0]] = 1;
  while (stack.length) {
    const k = stack.pop()!;
    const x = k % w;
    const y = (k - x) / w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (seen[n]) continue;
      const t = tiles[n];
      if (t === T.ROCK || t === T.TREE || t === T.RIVER) continue;
      seen[n] = 1;
      stack.push(n);
    }
  }
  for (let i = 0; i < w * h; i++) if (!seen[i] && (tiles[i] === T.GRASS || tiles[i] === T.SAND)) tiles[i] = T.TREE;

  // Beginvelden met fulguriet.
  const field = (cx: number, cy: number, rad: number, amount: number) => {
    for (let y = Math.floor(cy - rad); y <= cy + rad; y++)
      for (let x = Math.floor(cx - rad); x <= cx + rad; x++) {
        if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const d = Math.sqrt(dx * dx + dy * dy);
        const k = y * w + x;
        if (d < rad && tiles[k] <= T.SAND) {
          const a = Math.round(amount * (1 - (d / rad) * 0.6));
          res[k] = Math.max(res[k], a);
          res[w * h - 1 - k] = res[k];
        }
      }
  };
  for (const s of mine) {
    const side = perSide === 1 ? (rand(r) < 0.5 ? 1 : -1) : 1;
    // dichtbij, richting het midden maar opzij
    const ang = side === 1 ? [0.35, -0.94] : [0.94, -0.35];
    field(s.x + ang[0] * 10, s.y + ang[1] * 10, 3.6, 600);
    // tweede veld aan de andere kant van de basis
    field(s.x + ang[1] * -10.5, s.y + ang[0] * -10.5, 2.7, 500);
  }
  const a = river.at(0.05);
  field(a.x - 6.5, a.y + 6.5, 2.4, 450);
  field(river.at(-0.72).x - 5, river.at(-0.72).y + 6, 2.3, 400);
  field(river.at(0.72).x - 6, river.at(0.72).y + 5, 2.3, 400);

  return { w, h, tiles, res, starts };
}
