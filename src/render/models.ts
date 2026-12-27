// Modellen uit eenvoudige vormen, gebouwd in code: geen losse bestanden, en per wereld te vervangen.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingType, Faction, UnitType } from '../sim/rules';
import { LOOK } from '../theme';

const TEAM = 'team';
type Opt = { rx?: number; ry?: number; rz?: number };
type V3 = [number, number, number];

class Kit {
  parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: string, p: V3, o: Opt = {}): this {
    const n = g.index ? g.toNonIndexed() : g;
    n.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)), new THREE.Vector3(1, 1, 1)));
    n.computeVertexNormals();
    n.deleteAttribute('uv');
    const c = new THREE.Color(color === TEAM ? '#ffffff' : color);
    const cnt = n.attributes.position.count;
    const col = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) c.toArray(col, i * 3);
    n.setAttribute('color', new THREE.BufferAttribute(col, 3));
    n.setAttribute('team', new THREE.BufferAttribute(new Float32Array(cnt).fill(color === TEAM ? 1 : 0), 1));
    this.parts.push(n);
    return this;
  }
  box(s: V3, c: string, p: V3, o?: Opt) {
    return this.add(new THREE.BoxGeometry(...s), c, p, o);
  }
  /** taps toelopend blok: onderkant s, bovenkant s*k */
  wedge(s: V3, k: number, c: string, p: V3, o?: Opt) {
    const g = new THREE.BoxGeometry(...s);
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) if (a.getY(i) > 0) a.setXYZ(i, a.getX(i) * k, a.getY(i), a.getZ(i) * k);
    return this.add(g, c, p, o);
  }
  cyl(rt: number, rb: number, h: number, c: string, p: V3, o?: Opt, seg = 10) {
    return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), c, p, o);
  }
  ball(r: number, c: string, p: V3, d = 1) {
    return this.add(new THREE.IcosahedronGeometry(r, d), c, p);
  }
  dome(r: number, c: string, p: V3) {
    return this.add(new THREE.SphereGeometry(r, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), c, p);
  }
  ring(r: number, t: number, c: string, p: V3, o?: Opt) {
    return this.add(new THREE.TorusGeometry(r, t, 6, 18), c, p, o);
  }
  done() {
    return mergeGeometries(this.parts)!;
  }
}
const H = Math.PI / 2;
const DARK = '#23282c';
const TIRE = '#1c1f22';
const GLOW = LOOK.crystal;

export type Motion = 'still' | 'aim' | 'spinX' | 'spinY';
export interface Part {
  geo: THREE.BufferGeometry;
  move: Motion;
  at: V3;
}
const still = (k: Kit): Part => ({ geo: k.done(), move: 'still', at: [0, 0, 0] });
const aim = (k: Kit, at: V3): Part => ({ geo: k.done(), move: 'aim', at });

/** Eenheden kijken langs +X. */
export function unitModel(t: UnitType, f: Faction): Part[] {
  const [a, b, c] = LOOK.hull[f];
  const k = new Kit();
  const tracks = (len: number, w: number) => {
    for (const z of [-w, w]) {
      k.box([len, 0.2, 0.2], TIRE, [0, 0.13, z]);
      k.box([len * 0.82, 0.08, 0.21], DARK, [0, 0.26, z]);
    }
  };
  const wheels = (x: number, z: number, r: number) => {
    for (const sx of [-x, x]) for (const sz of [-z, z]) k.cyl(r, r, 0.14, TIRE, [sx, r, sz], { rx: H }, 9);
  };
  switch (t) {
    case 'rifle':
    case 'mortar':
    case 'medic':
    case 'rocket': {
      k.box([0.12, 0.26, 0.09], b, [0.02, 0.13, -0.07]).box([0.12, 0.26, 0.09], b, [-0.03, 0.13, 0.07]);
      k.wedge([0.2, 0.27, 0.28], 0.85, TEAM, [0, 0.38, 0]);
      k.box([0.1, 0.2, 0.18], a, [-0.13, 0.4, 0]);
      k.ball(0.095, '#d6a884', [0.01, 0.58, 0]);
      k.dome(0.115, c, [0, 0.59, 0]);
      if (t === 'rifle') k.box([0.42, 0.05, 0.05], DARK, [0.16, 0.41, 0.09]);
      else if (t === 'mortar') k.cyl(0.075, 0.09, 0.5, DARK, [0.22, 0.4, 0.02], { rz: -0.6 }, 8).box([0.04, 0.34, 0.04], b, [0.34, 0.17, 0.09]).box([0.04, 0.34, 0.04], b, [0.34, 0.17, -0.07]);
      else if (t === 'medic') k.box([0.2, 0.32, 0.3], '#e6ebe8', [-0.2, 0.42, 0]).box([0.02, 0.2, 0.07], GLOW, [-0.31, 0.42, 0]).box([0.02, 0.07, 0.2], GLOW, [-0.31, 0.42, 0]).cyl(0.02, 0.02, 0.34, DARK, [0.2, 0.36, 0.12], { rz: H }, 5).ball(0.05, GLOW, [0.38, 0.36, 0.12]);
      else k.cyl(0.06, 0.06, 0.62, DARK, [0.06, 0.54, 0.16], { rz: H }, 8).cyl(0.03, 0.065, 0.12, '#d9822b', [0.42, 0.54, 0.16], { rz: -H }, 8);
      return [still(k)];
    }
    case 'buggy': {
      wheels(0.32, 0.27, 0.15);
      k.wedge([0.9, 0.17, 0.42], 0.85, a, [0, 0.27, 0]);
      k.box([0.3, 0.05, 0.43], TEAM, [0.27, 0.37, 0]);
      k.box([0.05, 0.22, 0.4], b, [-0.15, 0.45, 0]).box([0.3, 0.04, 0.4], b, [-0.02, 0.56, 0]);
      if (f === 'rider') k.box([0.26, 0.24, 0.02], TEAM, [-0.4, 0.55, 0], { rz: 0.4 });
      else k.box([0.12, 0.2, 0.46], c, [0.45, 0.24, 0]);
      const g = new Kit().cyl(0.07, 0.09, 0.1, DARK, [0, 0, 0]).box([0.42, 0.06, 0.06], DARK, [0.18, 0.05, 0.04]).box([0.42, 0.06, 0.06], DARK, [0.18, 0.05, -0.04]);
      return [still(k), aim(g, [-0.02, 0.62, 0])];
    }
    case 'bike': {
      for (const x of [-0.36, 0.38]) k.cyl(0.19, 0.19, 0.11, TIRE, [x, 0.19, 0], { rx: H }, 10);
      k.wedge([0.72, 0.18, 0.2], 0.7, a, [0, 0.36, 0]).box([0.26, 0.16, 0.24], TEAM, [0.28, 0.46, 0], { rz: -0.4 }).wedge([0.17, 0.26, 0.22], 0.8, b, [-0.12, 0.56, 0], { rz: -0.35 }).ball(0.1, DARK, [-0.02, 0.76, 0]);
      const g = new Kit();
      for (const z of [-0.2, 0.2]) g.box([0.44, 0.12, 0.12], DARK, [0, 0, z]).box([0.06, 0.08, 0.08], '#d9822b', [0.24, 0, z]);
      return [still(k), aim(g, [-0.06, 0.42, 0])];
    }
    case 'titan': {
      for (const z of [-0.5, 0.5]) k.box([1.6, 0.34, 0.3], TIRE, [0, 0.2, z]).box([1.35, 0.1, 0.34], b, [0, 0.42, z]);
      k.wedge([1.45, 0.36, 0.8], 0.86, a, [0, 0.5, 0]).box([0.5, 0.05, 1.1], TEAM, [0.4, 0.5, 0]).box([0.3, 0.2, 0.7], c, [-0.6, 0.66, 0]);
      const g = new Kit().wedge([0.85, 0.34, 0.72], 0.78, TEAM, [0, 0.14, 0]).cyl(0.13, 0.15, 0.12, c, [-0.15, 0.36, 0.14]);
      for (const z of [-0.14, 0.14]) g.box([0.95, 0.11, 0.11], DARK, [0.75, 0.14, z]).box([0.18, 0.16, 0.16], b, [1.2, 0.14, z]);
      return [still(k), aim(g, [-0.05, 0.7, 0])];
    }
    case 'tempest': {
      wheels(0.42, 0.36, 0.19);
      k.cyl(0.19, 0.19, 0.14, TIRE, [0, 0.19, 0.36], { rx: H }, 9).cyl(0.19, 0.19, 0.14, TIRE, [0, 0.19, -0.36], { rx: H }, 9);
      k.wedge([1.2, 0.24, 0.6], 0.8, a, [0, 0.4, 0]).box([0.3, 0.18, 0.46], TEAM, [0.42, 0.56, 0]).box([0.4, 0.34, 0.03], TEAM, [-0.55, 0.72, 0], { rz: 0.45 });
      const g = new Kit().cyl(0.07, 0.16, 0.6, DARK, [0, 0.25, 0], {}, 8);
      for (let i = 0; i < 3; i++) g.ring(0.2 - i * 0.035, 0.03, c, [0, 0.12 + i * 0.16, 0], { rx: H });
      g.ball(0.14, GLOW, [0, 0.62, 0]).box([0.4, 0.05, 0.05], DARK, [0.2, 0.62, 0]);
      return [still(k), aim(g, [-0.12, 0.52, 0])];
    }
    case 'tank': {
      tracks(1.12, 0.33);
      k.wedge([1.05, 0.24, 0.56], 0.86, a, [0, 0.33, 0]);
      k.box([0.24, 0.06, 0.5], b, [-0.36, 0.47, 0]);
      k.box([0.34, 0.03, 0.78], TEAM, [0.24, 0.35, 0]);
      const g = new Kit();
      if (f === 'keer') g.wedge([0.52, 0.22, 0.44], 0.78, TEAM, [0, 0.08, 0]).box([0.66, 0.08, 0.08], DARK, [0.52, 0.08, 0]).box([0.13, 0.13, 0.13], b, [0.86, 0.08, 0]).cyl(0.08, 0.09, 0.07, c, [-0.08, 0.22, 0.08]);
      else g.cyl(0.2, 0.29, 0.2, TEAM, [0, 0.07, 0], {}, 7).box([0.74, 0.06, 0.06], DARK, [0.5, 0.08, 0]).box([0.3, 0.2, 0.02], c, [-0.3, 0.22, 0], { rz: 0.5 });
      return [still(k), aim(g, [-0.04, 0.48, 0])];
    }
    case 'arty': {
      tracks(1.15, 0.31);
      k.wedge([1.1, 0.2, 0.5], 0.92, a, [0, 0.32, 0]).box([0.3, 0.24, 0.48], TEAM, [0.4, 0.5, 0]).box([0.02, 0.1, 0.36], '#9fd6e0', [0.555, 0.54, 0]);
      const g = new Kit().box([0.3, 0.24, 0.3], b, [0, 0.05, 0]).cyl(0.06, 0.08, 1.25, DARK, [0.44, 0.42, 0], { rz: -H + 0.62 }).cyl(0.09, 0.09, 0.16, c, [0.9, 0.75, 0], { rz: -H + 0.62 });
      return [still(k), aim(g, [-0.26, 0.5, 0])];
    }
    case 'dome': {
      tracks(1.05, 0.33);
      k.wedge([1, 0.24, 0.58], 0.86, a, [0, 0.33, 0]).box([0.3, 0.04, 0.8], TEAM, [-0.3, 0.37, 0]);
      k.dome(0.33, c, [0, 0.45, 0]).ring(0.35, 0.035, GLOW, [0, 0.47, 0], { rx: H }).cyl(0.02, 0.03, 0.36, DARK, [0, 0.9, 0]).ball(0.07, GLOW, [0, 1.1, 0]);
      return [still(k)];
    }
    case 'glider': {
      k.wedge([1.05, 0.16, 0.42], 0.7, a, [0, 0.3, 0]).box([0.36, 0.06, 0.2], '#9fd6e0', [0.14, 0.4, 0]);
      for (const z of [-0.42, 0.42]) k.ring(0.23, 0.045, b, [-0.12, 0.24, z], { rx: H }).cyl(0.18, 0.18, 0.03, GLOW, [-0.12, 0.23, z]);
      k.box([0.4, 0.42, 0.03], TEAM, [-0.4, 0.56, 0], { rz: 0.45 }).box([0.2, 0.05, 0.9], TEAM, [-0.34, 0.33, 0]);
      const g = new Kit().ball(0.08, GLOW, [0.1, 0, 0]).box([0.3, 0.04, 0.04], DARK, [0.1, 0, 0]);
      return [still(k), aim(g, [0.3, 0.46, 0])];
    }
    case 'harv': {
      wheels(0.45, 0.4, 0.2);
      k.cyl(0.2, 0.2, 0.14, TIRE, [0, 0.2, 0.4], { rx: H }, 9).cyl(0.2, 0.2, 0.14, TIRE, [0, 0.2, -0.4], { rx: H }, 9);
      k.box([1.25, 0.18, 0.62], b, [0, 0.36, 0]).wedge([0.72, 0.42, 0.72], 1.12, a, [-0.22, 0.62, 0]).box([0.6, 0.06, 0.62], GLOW, [-0.22, 0.85, 0]);
      k.box([0.32, 0.36, 0.52], TEAM, [0.42, 0.62, 0]).box([0.02, 0.16, 0.42], '#9fd6e0', [0.59, 0.68, 0]);
      k.cyl(0.14, 0.14, 0.7, c, [0.76, 0.18, 0], { rx: H }, 8);
      return [still(k)];
    }
    case 'officer': {
      wheels(0.38, 0.31, 0.17);
      k.wedge([1.05, 0.26, 0.54], 0.82, a, [0, 0.36, 0]).box([0.46, 0.2, 0.44], TEAM, [-0.08, 0.58, 0]).box([0.02, 0.12, 0.36], '#9fd6e0', [0.155, 0.6, 0]);
      k.box([0.16, 0.05, 0.56], '#f0c75a', [0.4, 0.45, 0]);
      k.cyl(0.018, 0.018, 1.15, DARK, [-0.42, 1, 0.18], {}, 5).box([0.46, 0.28, 0.02], TEAM, [-0.66, 1.4, 0.18]).box([0.46, 0.06, 0.03], '#f0c75a', [-0.66, 1.4, 0.18]);
      const g = new Kit().cyl(0.09, 0.11, 0.1, DARK, [0, 0, 0]).box([0.44, 0.07, 0.07], DARK, [0.2, 0.04, 0]);
      return [still(k), aim(g, [-0.06, 0.72, 0])];
    }
  }
}

/** Gebouwen staan met hun midden op 0,0. */
export function buildingModel(t: BuildingType, f: Faction): Part[] {
  const [a, b, c] = LOOK.hull[f];
  const K = f === 'keer';
  const k = new Kit();
  const slab = (s: number) => k.wedge([s - 0.12, 0.14, s - 0.12], 0.96, '#77736a', [0, 0.05, 0]);
  switch (t) {
    case 'hq': {
      slab(3);
      k.wedge([2.5, 0.95, 2.3], 0.84, a, [0, 0.55, 0]).wedge([1.5, 0.7, 1.4], 0.82, b, [-0.25, 1.35, -0.1]).box([1.3, 0.1, 1.2], TEAM, [-0.25, 1.73, -0.1]);
      k.box([2.56, 0.14, 0.5], TEAM, [0, 0.72, 0.86]);
      for (const x of [-1.05, 1.05]) for (const z of [-0.95, 0.95]) k.wedge([0.42, 1.25, 0.42], 0.7, c, [x, 0.65, z]);
      k.box([0.6, 0.55, 0.1], DARK, [0.2, 0.36, 1.14]);
      for (let i = 0; i < 4; i++) k.box([0.18, 0.12, 0.04], '#ffd98a', [-0.7 + i * 0.3, 1.35, 0.58], { rx: -0.13 });
      const d = new Kit().cyl(0.05, 0.05, 0.4, DARK, [0, 0, 0]).add(new THREE.SphereGeometry(0.42, 12, 4, 0, Math.PI * 2, 0, 1), c, [0.1, 0.12, 0], { rz: -1.1 });
      return [still(k), { geo: d.done(), move: 'spinY', at: [0.72, 1.35, -0.55] }];
    }
    case 'turbine': {
      slab(2);
      k.wedge([0.9, 0.5, 0.9], 0.7, a, [0, 0.36, 0]).cyl(0.09, 0.17, 2.7, c, [0, 1.8, 0]).box([0.62, 0.24, 0.24], TEAM, [-0.05, 3.15, 0]).box([0.5, 0.3, 0.3], b, [0.65, 0.25, 0.55]);
      const r = new Kit().ball(0.14, DARK, [0, 0, 0]);
      for (let i = 0; i < 3; i++) {
        const an = (i * Math.PI * 2) / 3;
        r.box([0.05, 1.35, 0.2], '#e9ece8', [0, Math.cos(an) * 0.72, Math.sin(an) * 0.72], { rx: an });
      }
      return [still(k), { geo: r.done(), move: 'spinX', at: [0.32, 3.15, 0] }];
    }
    case 'refinery': {
      slab(3);
      k.wedge([1.5, 1.1, 2.2], 0.88, a, [-0.55, 0.65, 0]).box([1.36, 0.1, 1.96], TEAM, [-0.55, 1.24, 0]);
      for (const z of [-0.65, 0.55]) k.cyl(0.42, 0.42, 1.3, c, [0.72, 0.75, z], {}, 12).cyl(0.44, 0.44, 0.14, GLOW, [0.72, 1.0, z], {}, 12).dome(0.42, b, [0.72, 1.4, z]);
      k.cyl(0.13, 0.18, 1.5, b, [-0.95, 1.9, -0.6]).cyl(0.15, 0.15, 0.16, TEAM, [-0.95, 2.5, -0.6]);
      k.box([0.9, 0.3, 0.7], DARK, [-0.4, 0.3, 1.05]).box([1.1, 0.06, 0.1], '#e8b23a', [-0.4, 0.5, 1.38]);
      return [still(k)];
    }
    case 'barracks': {
      slab(2);
      if (K) k.wedge([1.6, 0.7, 1.35], 0.86, a, [0, 0.45, -0.1]).box([1.3, 0.1, 1.1], TEAM, [0, 0.84, -0.1]);
      else k.add(new THREE.CylinderGeometry(0.72, 0.72, 1.6, 12, 1, false, 0, Math.PI), c, [0, 0.12, -0.1], { rz: H, ry: 0 }).box([0.3, 0.06, 1.5], TEAM, [0, 0.82, -0.1]);
      k.box([0.4, 0.45, 0.1], DARK, [0, 0.32, 0.6]).box([0.5, 0.36, 0.36], b, [0.6, 0.28, 0.65]).cyl(0.02, 0.02, 1.4, DARK, [-0.75, 0.9, 0.7], {}, 5).box([0.5, 0.3, 0.02], TEAM, [-0.5, 1.42, 0.7]);
      return [still(k)];
    }
    case 'factory': {
      slab(3);
      k.box([2.5, 1.05, 2.1], a, [0, 0.62, -0.2]);
      for (let i = 0; i < 3; i++) k.wedge([0.8, 0.45, 2.06], 0.35, i === 1 ? TEAM : c, [-0.83 + i * 0.83, 1.36, -0.2]);
      k.box([1.3, 0.85, 0.12], DARK, [0, 0.55, 0.86]).box([1.5, 0.1, 0.2], '#e8b23a', [0, 1.02, 0.88]);
      for (let i = 0; i < 4; i++) k.box([1.26, 0.03, 0.14], '#3b4449', [0, 0.28 + i * 0.2, 0.86]);
      k.cyl(0.12, 0.16, 1.5, b, [1.05, 1.7, -0.95]).cyl(0.12, 0.16, 1.2, b, [0.65, 1.6, -0.95]);
      return [still(k)];
    }
    case 'weather': {
      slab(2);
      k.wedge([1.35, 0.55, 1.35], 0.7, a, [0, 0.38, 0]).cyl(0.16, 0.42, 2.2, b, [0, 1.6, 0], {}, 6).cyl(0.36, 0.2, 0.3, TEAM, [0, 2.75, 0], {}, 6).ball(0.27, GLOW, [0, 3.15, 0]);
      for (let i = 0; i < 3; i++) {
        const an = (i * Math.PI * 2) / 3;
        k.box([0.08, 1.5, 0.08], c, [Math.cos(an) * 0.55, 1.15, Math.sin(an) * 0.55], { rz: Math.cos(an) * 0.32, rx: -Math.sin(an) * 0.32 });
      }
      const r = new Kit().ring(0.62, 0.045, c, [0, 0, 0], { rx: H + 0.35 }).ring(0.78, 0.035, TEAM, [0, 0, 0], { rx: H - 0.4 });
      return [still(k), { geo: r.done(), move: 'spinY', at: [0, 3.15, 0] }];
    }
    case 'turret': {
      k.wedge([0.94, 0.4, 0.94], 0.78, '#77736a', [0, 0.18, 0]).cyl(0.3, 0.36, 0.3, a, [0, 0.5, 0], {}, 8);
      const g = new Kit().wedge([0.6, 0.32, 0.5], 0.8, TEAM, [0, 0.1, 0]).box([0.75, 0.09, 0.09], DARK, [0.5, 0.12, 0.12]).box([0.75, 0.09, 0.09], DARK, [0.5, 0.12, -0.12]);
      return [still(k), aim(g, [0, 0.72, 0])];
    }
    case 'bastion': {
      slab(2);
      k.wedge([1.8, 0.75, 1.8], 0.82, a, [0, 0.45, 0]).box([1.5, 0.08, 1.5], b, [0, 0.86, 0]);
      for (const x of [-0.8, 0.8]) for (const z of [-0.8, 0.8]) k.wedge([0.36, 0.95, 0.36], 0.75, c, [x, 0.5, z]);
      const g = new Kit().wedge([1.05, 0.46, 0.95], 0.76, TEAM, [0, 0.2, 0]).box([0.3, 0.3, 0.5], b, [-0.5, 0.2, 0]);
      for (const z of [-0.2, 0.2]) g.cyl(0.075, 0.09, 1.2, DARK, [0.9, 0.24, z], { rz: -H }, 8).cyl(0.11, 0.11, 0.2, c, [1.45, 0.24, z], { rz: -H }, 8);
      return [still(k), aim(g, [0, 0.9, 0])];
    }
    case 'spire': {
      k.wedge([0.94, 0.36, 0.94], 0.7, a, [0, 0.16, 0]).cyl(0.09, 0.24, 1.7, b, [0, 1.1, 0], {}, 6);
      for (let i = 0; i < 4; i++) k.ring(0.32 - i * 0.045, 0.035, i % 2 ? TEAM : c, [0, 0.7 + i * 0.32, 0], { rx: H });
      const r = new Kit().ball(0.2, GLOW, [0, 0, 0]).ring(0.3, 0.025, TEAM, [0, 0, 0], { rx: H + 0.3 });
      return [still(k), { geo: r.done(), move: 'spinY', at: [0, 2.15, 0] }];
    }
    case 'depot': {
      slab(2);
      k.box([1.5, 0.05, 1.2], '#3b4449', [0, 0.14, 0.15]).box([1.3, 0.03, 0.1], '#e8b23a', [0, 0.18, 0.68]).box([1.3, 0.03, 0.1], '#e8b23a', [0, 0.18, -0.38]);
      k.wedge([1.7, 0.75, 0.5], 0.9, a, [0, 0.5, -0.68]).box([1.5, 0.08, 0.44], TEAM, [0, 0.92, -0.68]);
      k.box([0.12, 1.5, 0.12], b, [0.78, 0.85, 0.5]).box([0.12, 0.12, 1.3], b, [0.78, 1.6, 0]).box([0.8, 0.09, 0.09], c, [0.4, 1.6, 0.4]).box([0.03, 0.5, 0.03], DARK, [0.08, 1.32, 0.4]).ball(0.09, GLOW, [0.08, 1.05, 0.4]);
      return [still(k)];
    }
    case 'rod': {
      k.wedge([0.8, 0.3, 0.8], 0.7, a, [0, 0.14, 0]).cyl(0.03, 0.09, 2.6, c, [0, 1.5, 0], {}, 6);
      for (let i = 0; i < 4; i++) k.cyl(0.16 - i * 0.02, 0.16 - i * 0.02, 0.06, i % 2 ? TEAM : '#b5653a', [0, 0.5 + i * 0.2, 0]);
      k.ball(0.09, GLOW, [0, 2.85, 0]);
      return [still(k)];
    }
  }
}

export function treeModel(kind: number): THREE.BufferGeometry {
  const k = new Kit();
  k.cyl(0.06, 0.09, 0.4, '#5a4632', [0, 0.2, 0], {}, 5);
  const g = kind ? ['#3f5f3f', '#4b6d45'] : ['#35543f', '#41654a'];
  if (kind) k.ball(0.45, g[0], [0, 0.75, 0], 0).ball(0.32, g[1], [0.16, 1.05, 0.08], 0);
  else k.cyl(0, 0.5, 0.8, g[0], [0, 0.7, 0], {}, 6).cyl(0, 0.38, 0.7, g[1], [0, 1.15, 0], {}, 6).cyl(0, 0.24, 0.5, g[1], [0, 1.55, 0], {}, 6);
  return k.done();
}
export function rockModel(): THREE.BufferGeometry {
  return new Kit().ball(0.55, LOOK.rock[0], [0, 0.2, 0], 0).ball(0.35, LOOK.rock[1], [0.35, 0.15, 0.25], 0).done();
}
export function crystalModel(): THREE.BufferGeometry {
  const k = new Kit();
  const c = LOOK.crystal;
  k.cyl(0, 0.13, 0.75, c, [0, 0.33, 0], { rz: 0.1 }, 5).cyl(0, 0.1, 0.5, '#b9fff0', [0.2, 0.2, 0.08], { rz: -0.45 }, 5).cyl(0, 0.1, 0.46, c, [-0.18, 0.18, -0.1], { rz: 0.5, rx: -0.2 }, 5).cyl(0, 0.08, 0.36, '#4fd8c0', [0.02, 0.14, 0.22], { rx: 0.55 }, 5);
  return k.done();
}
export function bridgeModel(len: number): THREE.BufferGeometry {
  const k = new Kit();
  k.box([len, 0.16, 3.3], '#8d8578', [0, 0, 0]);
  const n = Math.round(len / 0.7);
  for (let i = 0; i < n; i++) k.box([0.08, 0.04, 3.1], '#6f685d', [-len / 2 + (i + 0.5) * (len / n), 0.09, 0]);
  for (const z of [-1.6, 1.6]) {
    k.box([len, 0.12, 0.16], '#5b656b', [0, 0.3, z]);
    for (let i = 0; i <= 6; i++) k.box([0.14, 0.42, 0.18], '#5b656b', [-len / 2 + (i * len) / 6, 0.15, z]);
  }
  for (const x of [-len / 5, len / 5]) k.box([0.5, 1.4, 2.8], '#6f6a61', [x, -0.75, 0]);
  return k.done();
}
