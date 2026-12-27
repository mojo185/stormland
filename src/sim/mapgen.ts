// Kaartgenerator. Puntsymmetrisch, dus eerlijk voor beide kanten.
// Gebruikt alleen + - * / en Math.floor/sqrt: die geven op elk toestel exact hetzelfde.

import type { Sky } from './rules';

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
const C = MAP_SIZE / 2;
const S = 0.7071067811865476;

export const MAP_IDS = ['delta', 'lake', 'twin', 'ridge', 'dunes'] as const;
export type MapId = (typeof MAP_IDS)[number];
export const mapId = (m: unknown): MapId => (MAP_IDS.includes(m as MapId) ? (m as MapId) : 'delta');

/** Alles waarin kaarten verschillen. Plekken zijn [langs de rivier −1..1, dwars in tegels]. */
interface MapDef {
  /** halve breedte van een rivierarm */
  half: number;
  /** afstand van elke arm tot het midden */
  arms: number[];
  /** straal van een meer in het midden, met een eiland erin */
  lake?: { r: number; isle: number };
  /** bruggen: plek langs de rivier, per arm */
  bridges: number[];
  /** drempels: lager is meer rotsen, bomen of zand */
  rock: number;
  tree: number;
  sand: number;
  /** kronkeling van de rivier, 0..1 */
  bend: number;
  /** velden fulguriet: langs, dwars, straal, hoeveelheid; het spiegelbeeld komt erbij */
  fields: [number, number, number, number][];
  /** weer dat hier vaker voorkomt */
  sky?: Sky;
}
export const MAPS: Record<MapId, MapDef> = {
  delta: { half: 2.7, arms: [0], bridges: [-0.42, 0.42], rock: 0.655, tree: 0.645, sand: 0.56, bend: 1, fields: [[0.05, -9.2, 2.4, 450], [-0.72, -7.8, 2.3, 400], [0.72, -7.8, 2.3, 400]] },
  lake: { half: 2.5, arms: [0], lake: { r: 12, isle: 5.6 }, bridges: [-0.62, 0.62], rock: 0.665, tree: 0.62, sand: 0.57, bend: 0.5, fields: [[0, 0, 3.2, 600], [-0.4, -9, 2.2, 400], [0.4, -9, 2.2, 400]], sky: 'frost' },
  twin: { half: 2, arms: [-9.5, 9.5], bridges: [-0.5, 0, 0.5], rock: 0.66, tree: 0.64, sand: 0.56, bend: 0.35, fields: [[0.25, 0, 3, 600], [0.75, 0, 2.4, 450]], sky: 'fog' },
  ridge: { half: 1.9, arms: [0], bridges: [-0.6, 0, 0.6], rock: 0.5, tree: 0.66, sand: 0.6, bend: 0.8, fields: [[0.3, -8, 2.6, 550], [-0.3, -8, 2.6, 550]], sky: 'frost' },
  dunes: { half: 2.4, arms: [0], bridges: [-0.7, -0.24, 0.24, 0.7], rock: 0.7, tree: 0.73, sand: 0.3, bend: 1, fields: [[0, -9, 2.8, 550], [-0.5, -8, 2.6, 500], [0.5, -8, 2.6, 500]], sky: 'sand' },
};

export interface Bridge {
  /** midden van de brug, langs en dwars op de rivier */
  u: number;
  v: number;
  x: number;
  y: number;
  /** halve breedte van het water eronder */
  half: number;
}
export interface River {
  /** afstand langs (−1..1) en dwars op de rivier (in tegels) */
  uv(x: number, y: number): [number, number];
  mid(u: number): number;
  at(u: number, v?: number): { x: number; y: number };
  /** afstand tot de waterkant in tegels; negatief is in de bedding */
  edge(x: number, y: number): number;
  bridges: Bridge[];
}

export function makeRiver(seed: number, map: MapId): River {
  const d = MAPS[map];
  const r = { rng: seed ^ 0x51f15e };
  const a = (rand(r) * 2 - 1) * 9 * d.bend;
  const b = (rand(r) * 2 - 1) * 14 * d.bend;
  // Oneven veelterm: symmetrisch onder een halve draai.
  const mid = (u: number) => a * u * (1 - u * u) * 2.2 + b * u * (u * u - 0.25) * (1 - u * u) * 3;
  const uv = (x: number, y: number): [number, number] => [((x - C + y - C) * S) / (C / S), (x - y) * S];
  /** punt op `v` tegels naast het hart van de rivier */
  const at = (u: number, v = 0) => {
    const l = u * (C / S);
    const q = mid(u) + v;
    return { x: C + (l + q) * S, y: C + (l - q) * S };
  };
  const bridges: Bridge[] = d.bridges.flatMap((u) => d.arms.map((arm) => ({ u, v: mid(u) + arm, ...at(u, arm), half: d.half })));
  if (d.lake) {
    // twee bruggen naar het eiland
    const half = (d.lake.r - d.lake.isle) / 2;
    for (const side of [-1, 1]) bridges.push({ u: 0, v: side * (d.lake.isle + half), ...at(0, side * (d.lake.isle + half)), half });
  }
  return {
    mid, uv, at, bridges,
    edge(x, y) {
      const [u, v] = uv(x, y);
      let e = 1e9;
      for (const arm of d.arms) e = Math.min(e, Math.abs(v - mid(u) - arm) - d.half);
      if (d.lake) {
        const c = Math.sqrt((x - C) * (x - C) + (y - C) * (y - C));
        e = Math.max(Math.min(e, c - d.lake.r), d.lake.isle - c);
      }
      return e;
    },
  };
}

export function generateMap(seed: number, perSide: number, map: MapId): MapInfo {
  const w = MAP_SIZE;
  const h = MAP_SIZE;
  const def = MAPS[map];
  const tiles = new Uint8Array(w * h);
  const res = new Uint16Array(w * h);
  const river = makeRiver(seed, map);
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

  for (let i = 0; i < w * h; i++) {
    const mirror = w * h - 1 - i;
    if (mirror < i) {
      tiles[i] = tiles[mirror];
      continue;
    }
    const x = (i % w) + 0.5;
    const y = Math.floor(i / w) + 0.5;
    const off = river.edge(x, y);
    let t: number = sand(x / w, y / h) > def.sand ? T.SAND : T.GRASS;
    if (off < 0) t = T.RIVER;
    else if (off < 1.6) t = T.SAND;
    else {
      const ds = nearStart(x, y);
      let db = 1e9;
      for (const b of river.bridges) db = Math.min(db, Math.sqrt((x - b.x) * (x - b.x) + (y - b.y) * (y - b.y)));
      if (ds > 11 && db > 7.5 && !(def.lake && Math.abs(x - C) + Math.abs(y - C) < def.lake.r)) {
        if (rock(x / w, y / h) * 0.72 + rock2(x / w, y / h) * 0.28 > def.rock) t = T.ROCK;
        else if (tree(x / w, y / h) * 0.7 + rock2(y / h, x / w) * 0.3 > def.tree) t = T.TREE;
      }
    }
    tiles[i] = t;
  }

  // Bruggen haaks over de rivier.
  for (const b of river.bridges) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const [u, v] = river.uv(x + 0.5, y + 0.5);
        const along = Math.abs(u - b.u) * (C / S);
        if (along < 1.7 && Math.abs(v - b.v) < b.half + 2.6 && tiles[y * w + x] === T.RIVER) tiles[y * w + x] = T.BRIDGE;
      }
  }

  // Vrije corridors van elke basis naar de bruggen, zodat er altijd een weg is.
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
  // punt vlak voor of achter een brug, gezien vanaf kant 0
  const foot = (b: Bridge, side: number) => ({ x: b.x + side * S * (b.half + 2), y: b.y - side * S * (b.half + 2) });
  const near = river.bridges.filter((b) => b.v - river.mid(b.u) < 0.01);
  for (const s of mine) for (const b of near) carve(s.x, s.y, foot(b, -1).x, foot(b, -1).y);
  // Tussen twee rivierarmen: van elke brug naar elke volgende.
  if (def.arms.length > 1)
    for (const b of near) for (const q of river.bridges) if (!near.includes(q)) carve(foot(b, 1).x, foot(b, 1).y, foot(q, -1).x, foot(q, -1).y);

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
  for (const [u, v, rad, amount] of def.fields) {
    const q = river.at(u, v);
    field(q.x, q.y, rad, amount);
  }

  return { w, h, tiles, res, starts };
}
