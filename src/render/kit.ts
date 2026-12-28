// Gereedschap voor modellen: afgeschuinde vormen met een materiaal per vlak en ingebakken schaduw in hoeken.
// Alles wordt in code gemaakt; er zijn geen losse modelbestanden.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type V3 = [number, number, number];
/** kleur, ruwheid, metaal, textuurlaag, plaatnaden (0..1), gloed, aandeel teamkleur, slijtage; flat: zonder textuur, camo: camouflagevlekken */
export interface Mat { c: string; r: number; m: number; t: number; p?: number; g?: number; team?: number; wear?: number; flat?: boolean; camo?: boolean }
export interface Opt { rx?: number; ry?: number; rz?: number; b?: number; k?: number; kx?: number; kz?: number; seg?: number }

const H = Math.PI / 2;

export class Kit {
  parts: THREE.BufferGeometry[] = [];
  /** verf voor velgen van loopwielen */
  hull?: Mat;
  /** maxE: langste ribbe; kleiner geeft fijnere schaduw in hoeken */
  constructor(readonly maxE = 0.3) {}

  add(g0: THREE.BufferGeometry, m: Mat, p: V3, o: Opt = {}, crease = 0.62): this {
    let g = g0.index ? g0.toNonIndexed() : g0;
    g.deleteAttribute('uv');
    if (o.k !== undefined || o.kx !== undefined || o.kz !== undefined) {
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      const a = g.attributes.position;
      for (let i = 0; i < a.count; i++) {
        const t = (a.getY(i) - min.y) / (max.y - min.y || 1);
        a.setX(i, a.getX(i) * (1 + ((o.kx ?? o.k ?? 1) - 1) * t));
        a.setZ(i, a.getZ(i) * (1 + ((o.kz ?? o.k ?? 1) - 1) * t));
      }
    }
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)), new THREE.Vector3(1, 1, 1)));
    g = split(g, this.maxE);
    g = toCreasedNormals(g, crease);
    const n = g.attributes.position.count;
    const c = new THREE.Color(m.c);
    const col = new Float32Array(n * 3);
    const surf = new Float32Array(n * 4);
    const ex = new Float32Array(n * 4);
    const edge = g.attributes.edge;
    for (let i = 0; i < n; i++) {
      c.toArray(col, i * 3);
      surf.set([m.r, m.m, m.g ?? 0, 1], i * 4);
      ex.set([m.camo ? -1 : m.team ?? 0, (edge ? edge.getX(i) : 0) * (m.wear ?? 1), (m.flat ? 6 : m.t) + (m.p ?? 0) * 0.9, 0], i * 4);
    }
    if (edge) g.deleteAttribute('edge');
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('surf', new THREE.BufferAttribute(surf, 4));
    g.setAttribute('extra', new THREE.BufferAttribute(ex, 4));
    this.parts.push(g);
    return this;
  }

  /** blok met afgeschuinde randen; k laat het naar boven toelopen */
  box(s: V3, m: Mat, p: V3, o: Opt = {}): this {
    const [x, y, z] = s.map((v) => v / 2);
    const b = Math.min(o.b ?? Math.min(0.03, Math.min(...s) * 0.22), Math.min(x, y, z) * 0.9);
    if (b < 0.004) return this.add(new THREE.BoxGeometry(...s), m, p, o);
    const v: number[] = [];
    const e: number[] = [];
    const h = [x, y, z];
    const tri = (a: number[], c: number[], d: number[], n: number[], f: number) => {
      const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      const q = (u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2];
      v.push(...a, ...(q > 0 ? [...c, ...d] : [...d, ...c]));
      e.push(f, f, f);
    };
    const quad = (a: number[], c: number[], d: number[], f: number[], n: number[], k: number) => (tri(a, c, d, n, k), tri(a, d, f, n, k));
    /** punt op vlak `ax`, met tekens s, ingesprongen langs de andere twee assen */
    const pt = (ax: number, sg: number[]) => [0, 1, 2].map((i) => sg[i] * (h[i] - (i === ax ? 0 : b)));
    for (let ax = 0; ax < 3; ax++) {
      const i = (ax + 1) % 3;
      const j = (ax + 2) % 3;
      const sg = (a: number, bb: number, c: number) => {
        const r = [0, 0, 0];
        r[ax] = a; r[i] = bb; r[j] = c;
        return r;
      };
      for (const a of [-1, 1]) {
        quad(pt(ax, sg(a, -1, -1)), pt(ax, sg(a, 1, -1)), pt(ax, sg(a, 1, 1)), pt(ax, sg(a, -1, 1)), sg(a, 0, 0), 0);
        for (const c of [-1, 1]) quad(pt(i, sg(-1, a, c)), pt(i, sg(1, a, c)), pt(j, sg(1, a, c)), pt(j, sg(-1, a, c)), sg(0, a, c), 1);
      }
    }
    for (const a of [-1, 1]) for (const c of [-1, 1]) for (const d of [-1, 1]) tri(pt(0, [a, c, d]), pt(1, [a, c, d]), pt(2, [a, c, d]), [a, c, d], 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('edge', new THREE.Float32BufferAttribute(e, 1));
    return this.add(g, m, p, o);
  }

  /** zijaanzicht (x, y) uitgerekt over de breedte z */
  prism(pts: [number, number][], w: number, m: Mat, p: V3 = [0, 0, 0], o: Opt = {}): this {
    const b = o.b ?? 0.025;
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: Math.max(0.001, w - 2 * b), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 1, curveSegments: 4 }).translate(0, 0, -w / 2 + b);
    g.clearGroups();
    g.computeVertexNormals();
    const n = g.attributes.normal;
    const e = new Float32Array(n.count);
    for (let i = 0; i < e.length; i++) e[i] = Math.abs(n.getZ(i)) > 0.1 && Math.abs(n.getZ(i)) < 0.95 ? 1 : 0;
    g.setAttribute('edge', new THREE.BufferAttribute(e, 1));
    return this.add(g, m, p, o);
  }

  lathe(pts: [number, number][], m: Mat, p: V3, o: Opt = {}): this {
    const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), o.seg ?? 14).toNonIndexed();
    return this.add(clean(g), m, p, o, 0.85);
  }
  cyl(rt: number, rb: number, h: number, m: Mat, p: V3, o: Opt = {}): this {
    const r = Math.max(rt, rb);
    const seg = o.seg ?? (r > 0.3 ? 20 : r > 0.12 ? 14 : r > 0.05 ? 9 : 6);
    if (r < 0.05) return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), m, p, o, 1.2);
    const b = Math.min(0.025, r * 0.18, h * 0.3);
    return this.lathe([[0, -h / 2], [rb - b, -h / 2], [rb, -h / 2 + b], [rt, h / 2 - b], [Math.max(0, rt - b), h / 2], [0, h / 2]], m, p, { ...o, seg });
  }
  /** staaf tussen twee punten */
  rod(a: V3, b: V3, r: number, m: Mat, r2 = r): this {
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    const d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r2, r, d.length(), r > 0.05 ? 10 : r > 0.02 ? 8 : 5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    return this.add(g, m, A.add(B).multiplyScalar(0.5).toArray() as V3, {}, 1.2);
  }
  ball(r: number, m: Mat, p: V3, d = 2): this {
    return this.add(new THREE.IcosahedronGeometry(r, d), m, p, {}, 1.2);
  }
  dome(r: number, m: Mat, p: V3, o: Opt & { a?: number } = {}): this {
    return this.add(clean(new THREE.SphereGeometry(r, o.seg ?? 18, 7, 0, Math.PI * 2, 0, o.a ?? H).toNonIndexed()), m, p, o, 1.2);
  }
  ring(r: number, t: number, m: Mat, p: V3, o: Opt = {}): this {
    return this.add(new THREE.TorusGeometry(r, t, 6, o.seg ?? 20), m, p, o, 1.2);
  }
  /** half vat, as langs x */
  vault(r: number, len: number, m: Mat, p: V3, o: Opt = {}): this {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 12; i++) pts.push([Math.cos((i / 12) * Math.PI) * r, Math.sin((i / 12) * Math.PI) * r]);
    return this.prism(pts, len, m, p, { ry: H, b: 0.03, ...o });
  }
  /** links en rechts */
  both(z: number, f: (z: number, s: number) => void): this {
    f(z, 1);
    f(-z, -1);
    return this;
  }
  /** x- en z-hoeken */
  four(x: number, z: number, f: (x: number, z: number) => void): this {
    for (const a of [-x, x]) for (const b of [-z, z]) f(a, b);
    return this;
  }
  done(): THREE.BufferGeometry {
    return mergeGeometries(this.parts)!;
  }
}

/** Haalt driehoeken zonder oppervlak weg. */
function clean(g: THREE.BufferGeometry) {
  const p = g.attributes.position.array;
  const out: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.length; i += 9) {
    a.fromArray(p, i); b.fromArray(p, i + 3); c.fromArray(p, i + 6);
    if (b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() > 1e-12) for (let k = 0; k < 9; k++) out.push(p[i + k]);
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return r;
}

/** Deelt grote driehoeken op, zodat de ingebakken schaduw genoeg punten heeft. */
function split(g: THREE.BufferGeometry, max: number) {
  const p = g.attributes.position.array;
  const e = g.attributes.edge?.array;
  const P: number[] = [];
  const E: number[] = [];
  const go = (t: number[], k: number, d: number) => {
    let L = 0, s = 0;
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      const l = (t[i * 3] - t[j * 3]) ** 2 + (t[i * 3 + 1] - t[j * 3 + 1]) ** 2 + (t[i * 3 + 2] - t[j * 3 + 2]) ** 2;
      if (l > L + 1e-9) { L = l; s = i; }
    }
    // afgeschuinde randen zijn smal: die hoeven niet verder opgedeeld
    if (d > 6 || L <= max * max || k > 0) return void (P.push(...t), E.push(k, k, k));
    const j = (s + 1) % 3, o = (s + 2) % 3;
    const v = (i: number) => t.slice(i * 3, i * 3 + 3);
    const m = [0, 1, 2].map((i) => (t[s * 3 + i] + t[j * 3 + i]) / 2);
    go([...v(s), ...m, ...v(o)], k, d + 1);
    go([...m, ...v(j), ...v(o)], k, d + 1);
  };
  for (let i = 0; i < p.length; i += 9) go(Array.from(p.slice(i, i + 9)), e ? e[i / 3] : 0, 0);
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  r.setAttribute('edge', new THREE.Float32BufferAttribute(E, 1));
  return r;
}

const DIRS: V3[] = Array.from({ length: 22 }, (_, i) => {
  const y = 1 - ((i + 0.5) / 22) * 2;
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r];
});

/** Bakt omgevingsschaduw in de hoekpunten (surf.w), via een grof blokjesrooster van alle onderdelen samen. */
export function bakeAO(parts: { geo: THREE.BufferGeometry; at: V3 }[], ground = true) {
  const box = new THREE.Box3();
  for (const p of parts) {
    p.geo.computeBoundingBox();
    box.union(p.geo.boundingBox!.clone().translate(new THREE.Vector3(...p.at)));
  }
  const s = box.getSize(new THREE.Vector3());
  const cell = Math.max(s.x, s.y, s.z) / 44;
  const [nx, ny, nz] = [s.x, s.y, s.z].map((v) => Math.ceil(v / cell) + 2);
  const o = box.min.clone().subScalar(cell);
  const grid = new Uint8Array(nx * ny * nz);
  const at = (x: number, y: number, z: number) => {
    const i = Math.floor((x - o.x) / cell), j = Math.floor((y - o.y) / cell), k = Math.floor((z - o.z) / cell);
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : (k * ny + j) * nx + i;
  };
  for (const p of parts) {
    const a = p.geo.attributes.position.array;
    for (let t = 0; t < a.length; t += 9) {
      const l = Math.max(Math.hypot(a[t + 3] - a[t], a[t + 4] - a[t + 1], a[t + 5] - a[t + 2]), Math.hypot(a[t + 6] - a[t], a[t + 7] - a[t + 1], a[t + 8] - a[t + 2]));
      const n = Math.max(1, Math.ceil((l / cell) * 1.3));
      for (let u = 0; u <= n; u++)
        for (let v = 0; v <= n - u; v++) {
          const w0 = 1 - (u + v) / n, w1 = u / n, w2 = v / n;
          const g = at(a[t] * w0 + a[t + 3] * w1 + a[t + 6] * w2 + p.at[0], a[t + 1] * w0 + a[t + 4] * w1 + a[t + 7] * w2 + p.at[1], a[t + 2] * w0 + a[t + 5] * w1 + a[t + 8] * w2 + p.at[2]);
          if (g >= 0) grid[g] = 1;
        }
    }
  }
  const memo = new Map<string, number>();
  for (const p of parts) {
    const a = p.geo.attributes.position.array;
    const n = p.geo.attributes.normal.array;
    const f = p.geo.attributes.surf.array as Float32Array;
    const e = p.geo.attributes.extra.array as Float32Array;
    for (let i = 0; i < a.length / 3; i++) {
      const N = [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]];
      const P = [a[i * 3] + p.at[0], a[i * 3 + 1] + p.at[1], a[i * 3 + 2] + p.at[2]];
      e[i * 4 + 3] = P[1];
      const key = [...P, ...N].map((v) => Math.round(v * 200)).join();
      let ao = memo.get(key);
      if (ao === undefined) {
        let hit = 0, sum = 0;
        for (const d of DIRS) {
          const c = d[0] * N[0] + d[1] * N[1] + d[2] * N[2];
          if (c < 0.12) continue;
          sum += c;
          for (let k = 0; k < 9; k++) {
            const r = cell * (1 + k * 1.15);
            const y = P[1] + N[1] * cell * 1.3 + d[1] * r;
            if (ground && y < -0.05) { hit += c * 0.7; break; }
            const g = at(P[0] + N[0] * cell * 1.3 + d[0] * r, y, P[2] + N[2] * cell * 1.3 + d[2] * r);
            if (g >= 0 && grid[g]) { hit += c * (1 - k * 0.07); break; }
          }
        }
        ao = Math.max(0.12, 1 - (hit / sum) * 1.05);
        memo.set(key, ao);
      }
      f[i * 4 + 3] = ao;
    }
  }
}
