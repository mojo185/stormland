// Deeltjes, lichtsporen, projectielen en bliksem.
import * as THREE from 'three';
import { U } from './world';
import type { World } from './world';
import type { SimEvent } from '../sim/state';
import { TPS, UNITS } from '../sim/rules';
import type { BuildingType, UnitType } from '../sim/rules';

const MAX = 1600;
/** Hoogte waarop een schot vertrekt. */
const MUZZLE: Partial<Record<UnitType | BuildingType, number>> = { rifle: 0.42, rocket: 0.42, mortar: 0.4, turret: 0.85, bastion: 1.35, spire: 2.2, titan: 0.85, tempest: 1.15 };
interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; grow: number; r: number; g: number; b: number; a: number; grav: number; seed: number; add: number }
interface Flyer { kind: string; x: number; y: number; z: number; tx: number; ty: number; tz: number; t: number; d: number; arc: number }

export class Fx {
  group = new THREE.Group();
  private ps: P[] = [];
  private pts: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 4);
  private size = new Float32Array(MAX);
  private aux = new Float32Array(MAX * 3);
  private rods: THREE.InstancedMesh;
  private traces: { a: THREE.Vector3; b: THREE.Vector3; t: number; d: number; w: number; c: THREE.Color }[] = [];
  private fly: Flyer[] = [];
  private bolts: { m: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; t: number }[] = [];
  private marks: { m: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; t: number; d: number; r: number }[] = [];
  shake = 0;
  /** verse explosies; View laat ze de omgeving verlichten */
  lights: { x: number; y: number; z: number; k: number; t: number }[] = [];

  constructor(private world: World) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('col', new THREE.BufferAttribute(this.col, 4));
    g.setAttribute('aux', new THREE.BufferAttribute(this.aux, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({
      // voorvermenigvuldigd: rook dekt af, vuur en vonken lichten op (aux.y)
      transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { scale: { value: 1 }, detail: U.detail, sunCol: U.sunCol },
      vertexShader: 'attribute vec4 col; attribute float size; attribute vec3 aux; uniform float scale; varying vec4 c; varying vec3 x; void main(){ c=col; x=aux; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=size*scale/-p.z; }',
      fragmentShader: `varying vec4 c; varying vec3 x; uniform sampler2D detail; uniform vec3 sunCol;
        void main(){
          vec2 q = gl_PointCoord - .5; float d = length(q)*2.; if (d > 1.) discard;
          float s = sin(x.x*6.28 + x.z*.5), k = cos(x.x*6.28 + x.z*.5);
          vec2 r = mat2(k,-s,s,k)*q;
          float n = texture2D(detail, r*.34 + x.x*vec2(3.7,1.9)).g*.65 + texture2D(detail, r*.9 + x.x*vec2(1.3,4.1)).g*.35;
          // kleine deeltjes zijn vonken: zacht en rond; grote zijn wolken
          float puff = smoothstep(0., .45, (1. - d) * (.35 + n*1.3) - .06 - .18*x.z);
          float a = c.a * mix(puff, 1. - d*d, step(.98, x.y)*.65);
          float lit = .55 + .75*clamp(.5 - q.y*1.1 - q.x*.6 + (n - .5)*.9, 0., 1.);
          vec3 smoke = c.rgb * lit * (.35 + .65*sunCol);
          vec3 fire = c.rgb * mix(3.4, 1.2, d) * (.6 + n*.8);
          gl_FragColor = vec4(mix(smoke, fire, x.y) * a, a * (1. - x.y*.85));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.pts.frustumCulled = false;
    this.pts.renderOrder = 3;
    this.rods = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), 300);
    this.rods.setColorAt(0, new THREE.Color());
    this.rods.frustumCulled = false;
    this.group.add(this.pts, this.rods);
  }
  setScale(h: number) {
    this.pts.material.uniforms.scale.value = h * 1.5;
  }

  spawn(x: number, y: number, z: number, n: number, o: Partial<P> & { spread?: number; up?: number; color?: string }) {
    const c = new THREE.Color(o.color ?? '#ffffff');
    const s = o.spread ?? 1;
    for (let i = 0; i < n && this.ps.length < MAX; i++) {
      const an = Math.random() * 6.283;
      const v = Math.random() * s;
      const max = (o.max ?? 0.6) * (0.6 + Math.random() * 0.8);
      this.ps.push({
        x: x + Math.cos(an) * 0.08 * s, y, z: z + Math.sin(an) * 0.08 * s, vx: Math.cos(an) * v, vy: (o.up ?? 1) * (0.4 + Math.random()), vz: Math.sin(an) * v,
        life: max, max, size: (o.size ?? 0.3) * (0.7 + Math.random() * 0.6), grow: o.grow ?? 0, r: c.r, g: c.g, b: c.b, a: o.a ?? 0.9, grav: o.grav ?? 0,
        seed: Math.random(), add: o.add ?? (c.r + c.g * 0.5 > 0.95 || c.g > 0.75 ? 1 : 0),
      });
    }
  }
  boom(x: number, z: number, k: number) {
    const y = this.world.at(x, z) + 0.25;
    this.spawn(x, y + 0.1, z, 2, { color: '#fff3cf', spread: 0.2, up: 0.2, size: 1.5 * k, max: 0.12, add: 1 });
    this.spawn(x, y, z, Math.ceil(12 * k), { color: '#ff9a35', spread: 2.1 * k, up: 2.4 * k, size: 0.62 * k, grow: 0.9, max: 0.42, add: 1 });
    this.spawn(x, y, z, Math.ceil(6 * k), { color: '#d8481a', spread: 1.3 * k, up: 1.6 * k, size: 0.8 * k, grow: 0.8, max: 0.62, add: 0.8 });
    this.spawn(x, y + 0.1, z, Math.ceil(8 * k), { color: '#4a4541', spread: 1.1 * k, up: 1.5, size: 0.8 * k, grow: 1.1, max: 1.7, a: 0.7 });
    this.spawn(x, y - 0.1, z, Math.ceil(7 * k), { color: '#a8957a', spread: 3.6 * k, up: 0.35, size: 0.6 * k, grow: 1.2, max: 0.8, a: 0.4 });
    this.spawn(x, y, z, Math.ceil(10 * k), { color: '#ffcf70', spread: 4.6 * k, up: 4, size: 0.09, max: 0.7, grav: 9, a: 1, add: 1 });
    this.spawn(x, y, z, Math.ceil(6 * k), { color: '#241f1c', spread: 3.4 * k, up: 3.8, size: 0.16, max: 0.9, grav: 9, a: 1 });
    this.world.scar(x, z, 0.75 * k, 0.4, 1);
    this.lights.push({ x, y: y + 0.7, z, k, t: 0 });
  }
  mark(x: number, z: number, color: string, r = 0.8, d = 0.6) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, toneMapped: false }));
    m.position.set(x, Math.max(this.world.at(x, z), this.world.waterY) + 0.08, z);
    m.renderOrder = 6;
    this.group.add(m);
    this.marks.push({ m, t: 0, d, r });
  }

  bolt(x: number, z: number, big: boolean) {
    const y0 = this.world.at(x, z);
    const v: number[] = [];
    const branch = (px: number, py: number, pz: number, ex: number, ey: number, ez: number, w: number, depth: number) => {
      const n = 7;
      let [ax, ay, az] = [px, py, pz];
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const j = i === n ? 0 : 0.75 * (1 - t * 0.5);
        const bx = px + (ex - px) * t + (Math.random() - 0.5) * j * 1.6;
        const by = py + (ey - py) * t;
        const bz = pz + (ez - pz) * t + (Math.random() - 0.5) * j;
        const ww = w * (1 - t * 0.45);
        v.push(ax - ww, ay, az, ax + ww, ay, az, bx - ww, by, bz, bx - ww, by, bz, ax + ww, ay, az, bx + ww, by, bz);
        if (depth && Math.random() < 0.4) branch(bx, by, bz, bx + (Math.random() - 0.5) * 4, by - 2.2, bz + (Math.random() - 0.5) * 3, ww * 0.5, 0);
        [ax, ay, az] = [bx, by, bz];
      }
    };
    branch(x + (Math.random() - 0.5) * 4, 11, z - 2, x, y0, z, big ? 0.09 : 0.065, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 8, 9), transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    m.renderOrder = 7;
    m.frustumCulled = false;
    this.group.add(m);
    this.bolts.push({ m, t: 0 });
    U.flash.value.set(x, z, big ? 9 : 7, 1);
    this.world.scar(x, z, 0.8, 0.8, 1);
    this.spawn(x, y0 + 0.2, z, 12, { color: '#bffcf0', spread: 3, up: 3, size: 0.16, max: 0.5, grav: 7 });
    this.spawn(x, y0 + 0.2, z, 5, { color: '#8d8a84', spread: 0.8, up: 0.8, size: 0.6, grow: 1.2, max: 1.2, a: 0.4 });
  }

  /** Verwerkt een gebeurtenis; seen zegt of de speler die plek ziet. */
  event(e: SimEvent, seen: (x: number, y: number) => boolean) {
    if (e.e === 'shot') {
      if (!seen(e.x, e.y) && !seen(e.tx, e.ty)) return;
      const y = this.world.at(e.x, e.y) + (MUZZLE[e.by] ?? 0.55);
      const ty = this.world.at(e.tx, e.ty) + 0.35;
      const l = Math.hypot(e.tx - e.x, e.ty - e.y) || 1;
      const mx = e.x + ((e.tx - e.x) / l) * 0.5;
      const mz = e.y + ((e.ty - e.y) / l) * 0.5;
      if (e.kind === 'bullet') {
        this.traces.push({ a: new THREE.Vector3(mx, y, mz), b: new THREE.Vector3(e.tx + (Math.random() - 0.5) * 0.3, ty, e.ty + (Math.random() - 0.5) * 0.3), t: 0, d: 0.09, w: 0.03, c: new THREE.Color('#ffe08a').multiplyScalar(4) });
        this.spawn(mx, y, mz, 1, { color: '#ffd987', spread: 0.2, up: 0.1, size: 0.28, max: 0.07 });
      } else if (e.kind === 'arc') {
        let a = new THREE.Vector3(mx, y, mz);
        for (let i = 1; i <= 5; i++) {
          const b = new THREE.Vector3(mx + ((e.tx - mx) * i) / 5, y + ((ty - y) * i) / 5, mz + ((e.ty - mz) * i) / 5);
          if (i < 5) b.add(new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.6));
          this.traces.push({ a, b, t: 0, d: 0.16, w: 0.05, c: new THREE.Color('#6ff5e0').multiplyScalar(4) });
          a = b;
        }
      } else {
        this.fly.push({ kind: e.kind, x: mx, y, z: mz, tx: e.tx, ty, tz: e.ty, t: 0, d: Math.max(0.06, e.t / TPS), arc: e.kind === 'arty' ? 3.4 : e.kind === 'rocket' ? 0.35 : 0.05 });
        this.spawn(mx, y, mz, e.kind === 'arty' ? 8 : 4, { color: '#ffce80', spread: 0.8, up: 0.4, size: 0.4, max: 0.12 });
        this.spawn(mx, y, mz, 3, { color: '#9a958c', spread: 0.6, up: 0.5, size: 0.4, grow: 0.9, max: 0.7, a: 0.35 });
      }
    } else if (e.e === 'hit') {
      if (!seen(e.x, e.y)) return;
      const y = this.world.at(e.x, e.y) + 0.35;
      if (e.kind === 'arc' && e.r) {
        this.spawn(e.x, y, e.y, 16, { color: '#a5fff0', spread: 4.5 * e.r, up: 1.2, size: 0.17, max: 0.35 });
        this.mark(e.x, e.y, '#9ffff0', e.r, 0.25);
      } else if (e.kind === 'arty' && e.r < 1.5) this.boom(e.x, e.y, 0.7);
      else if (e.kind === 'shell' && e.r) this.boom(e.x, e.y, 0.95);
      else if (e.kind === 'arty') {
        this.boom(e.x, e.y, 1.15);
        this.shake = Math.max(this.shake, 0.12);
      } else if (e.kind === 'bullet') this.spawn(e.x, y, e.y, 2, { color: '#ffe3a0', spread: 1.4, up: 1, size: 0.1, max: 0.2, grav: 5 });
      else if (e.kind === 'arc') this.spawn(e.x, y, e.y, 5, { color: '#a5fff0', spread: 2, up: 1.4, size: 0.13, max: 0.3 });
      else this.spawn(e.x, y, e.y, 7, { color: '#ffb14d', spread: 1.8, up: 1.6, size: 0.3, max: 0.28 });
    } else if (e.e === 'die') {
      if (!seen(e.x, e.y)) return;
      if (e.what in UNITS && UNITS[e.what as UnitType].armor === 'inf') this.spawn(e.x, this.world.at(e.x, e.y) + 0.3, e.y, 7, { color: '#8a7d6c', spread: 0.9, up: 1, size: 0.3, max: 0.5, a: 0.6 });
      else if (e.big >= 1) {
        for (let i = 0; i < e.big * 2; i++) this.boom(e.x + (Math.random() - 0.5) * e.big, e.y + (Math.random() - 0.5) * e.big, 1 + e.big * 0.2);
        this.shake = Math.max(this.shake, 0.15 * e.big);
      } else if (e.big > 0) this.boom(e.x, e.y, 1);
      else this.spawn(e.x, 0.6, e.y, 24, { color: '#a49c8c', spread: 2, up: 1.4, size: 0.8, grow: 0.8, max: 1, a: 0.5 });
    } else if (e.e === 'ability') {
      if (seen(e.x, e.y)) this.mark(e.x, e.y, '#f0c75a', 5, 0.9);
    } else if (e.e === 'strike') {
      if (seen(e.x, e.y)) this.bolt(e.x, e.y, e.by >= 0);
      else U.flash.value.w = Math.max(U.flash.value.w, 0.25);
    }
  }

  update(dt: number) {
    U.flash.value.w = Math.max(0, U.flash.value.w - dt * 4.5);
    this.shake = Math.max(0, this.shake - dt * 0.6);
    this.lights = this.lights.filter((l) => (l.t += dt) < 0.35);
    let n = 0;
    for (const p of this.ps) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 1 - dt * 2;
      p.vz *= 1 - dt * 2;
      p.size += p.grow * dt;
      const i = n++;
      this.ps[i] = p;
      this.pos.set([p.x, p.y, p.z], i * 3);
      this.col.set([p.r, p.g, p.b, p.a * Math.min(1, (p.life / p.max) * 1.6)], i * 4);
      this.size[i] = p.size;
      this.aux.set([p.seed, p.add, 1 - p.life / p.max], i * 3);
    }
    this.ps.length = n;
    const g = this.pts.geometry;
    g.setDrawRange(0, n);
    g.attributes.position.needsUpdate = g.attributes.aux.needsUpdate = g.attributes.col.needsUpdate = g.attributes.size.needsUpdate = true;

    let r = 0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const X = new THREE.Vector3(1, 0, 0);
    const rod = (a: THREE.Vector3, b: THREE.Vector3, w: number, c: THREE.Color) => {
      if (r >= 300) return;
      const d = b.clone().sub(a);
      const l = d.length() || 0.01;
      q.setFromUnitVectors(X, d.divideScalar(l));
      m.compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(l, w, w));
      this.rods.setMatrixAt(r, m);
      this.rods.setColorAt(r++, c);
    };
    this.traces = this.traces.filter((t) => (t.t += dt) < t.d + dt);
    for (const t of this.traces) rod(t.a, t.b, t.w, t.c);
    const hot = new THREE.Color('#ffcf70');
    const dark = new THREE.Color('#2c2f31');
    this.fly = this.fly.filter((f) => (f.t += dt) < f.d);
    for (const f of this.fly) {
      const at = (k: number) => new THREE.Vector3(f.x + (f.tx - f.x) * k, f.y + (f.ty - f.y) * k + f.arc * 4 * k * (1 - k), f.z + (f.tz - f.z) * k);
      const k = f.t / f.d;
      const p = at(k);
      rod(at(Math.max(0, k - 0.03)), p, f.kind === 'shell' ? 0.05 : 0.05, f.kind === 'shell' ? hot : dark);
      if (f.kind === 'rocket') this.spawn(p.x, p.y, p.z, 1, { color: '#cfcac0', spread: 0.15, up: 0.1, size: 0.2, grow: 0.7, max: 0.5, a: 0.4 });
    }
    this.rods.count = r;
    this.rods.instanceMatrix.needsUpdate = true;
    if (this.rods.instanceColor) this.rods.instanceColor.needsUpdate = true;

    this.bolts = this.bolts.filter((b) => {
      b.t += dt;
      b.m.material.opacity = b.t < 0.09 ? 1 : b.t < 0.13 ? 0.3 : Math.max(0, 1 - (b.t - 0.13) * 5);
      if (b.t < 0.36) return true;
      this.group.remove(b.m);
      b.m.geometry.dispose();
      b.m.material.dispose();
      return false;
    });
    this.marks = this.marks.filter((k) => {
      k.t += dt;
      const f = k.t / k.d;
      k.m.scale.setScalar(k.r * (1.25 - f * 0.6));
      k.m.material.opacity = Math.max(0, 1 - f);
      if (f < 1) return true;
      this.group.remove(k.m);
      k.m.geometry.dispose();
      k.m.material.dispose();
      return false;
    });
  }
}
