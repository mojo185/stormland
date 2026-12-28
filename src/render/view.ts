// Tekent de toestand van de spelkern. Leest alleen; verandert nooit iets aan het spel.
import * as THREE from 'three';
import { BUILDINGS, UNITS } from '../sim/rules';
import type { BuildingType, Faction, UnitType } from '../sim/rules';
import type { Building, SimEvent, State, Unit } from '../sim/state';
import type { Sim } from '../sim/sim';
import { BIOME, LOOK, TEAM_COLORS } from '../theme';
import { buildingModel, unitModel } from './models';
import type { Part } from './models';
import { Fx } from './fx';
import { U, World, solid } from './world';
import { loadGround, skyEnv } from './surface';
import { loadTrees } from './flora';
import { Post } from './post';

const CAP = 260;
interface Batch { mesh: THREE.InstancedMesh; part: Part; team: THREE.InstancedBufferAttribute; n: number }
interface Ghost { x: number; y: number; px: number; py: number; a: number; pa: number; t: number; pt: number; walk: number }

const mat4 = new THREE.Matrix4();
const loc = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const eul = new THREE.Euler();
const v3 = new THREE.Vector3();
const one = new THREE.Vector3(1, 1, 1);

function lerpAngle(a: number, b: number, k: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

export function playerColor(s: State, p: number): string {
  const team = s.players[p].team;
  return TEAM_COLORS[team][s.players.slice(0, p).filter((q) => q.team === team).length] ?? '#ffffff';
}

export class View {
  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(34, 1, 1, 220);
  world: World | null = null;
  fx: Fx | null = null;
  /** camera: middelpunt en afstand */
  tx = 44;
  ty = 44;
  dist = 30;
  team = -1;
  selected = new Set<number>();
  private sun = new THREE.DirectionalLight('#fff', 3);
  private sky = new THREE.HemisphereLight('#fff', '#555', 1);
  private batches = new Map<string, Batch[]>();
  private ghosts = new Map<number, Ghost>();
  private rings: THREE.InstancedMesh;
  private place: THREE.Group | null = null;
  private placeKey = '';
  private colors: THREE.Color[] = [];
  private crystalTick = -1;
  /** zachte schaduw vlak onder eenheden en gebouwen */
  private blobs: THREE.InstancedMesh;
  private post: Post | null = null;
  private glow = [0, 1].map(() => new THREE.PointLight('#ff9a40', 0, 7, 1.6));
  private low = false;
  private slow = 0;
  private spin = 0;
  width = 1;
  height = 1;

  constructor(canvas: HTMLCanvasElement) {
    // alvast laden, dan zijn de portretten in het menu ook compleet
    void loadGround();
    void loadTrees();
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.toneMapping = THREE.AgXToneMapping;
    this.gl.toneMappingExposure = 1.42;
    this.scene.environment = skyEnv(this.gl);
    try {
      this.post = new Post();
    } catch {
      this.post = null;
      this.plain();
    }
    this.scene.background = new THREE.Color('#0c1215');
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target, this.sky);
    this.rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.9, 1, 30).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#d8fff4', transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }), 400);
    this.blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: 'varying vec2 q; void main(){ q = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec2 q; void main(){ vec2 a = abs(q); float d = length(max(a - .35, 0.)) / .65; gl_FragColor = vec4(0.,0.,0., .62*pow(clamp(1.-d,0.,1.),1.5)); }',
    }), 700);
    this.blobs.frustumCulled = false;
    this.blobs.renderOrder = 1;
    this.scene.add(this.blobs, ...this.glow);
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 2;
    this.scene.add(this.rings);
    this.resize();
  }

  resize() {
    this.width = innerWidth;
    this.height = innerHeight;
    this.gl.setPixelRatio(Math.min(devicePixelRatio, this.low ? 1 : 2));
    this.gl.setSize(this.width, this.height, false);
    this.cam.aspect = this.width / this.height;
    this.cam.updateProjectionMatrix();
    this.post?.resize(this.width * this.gl.getPixelRatio(), this.height * this.gl.getPixelRatio());
    this.fx?.setScale(this.height * this.gl.getPixelRatio());
  }

  load(sim: Sim, team: number) {
    if (this.world) {
      this.scene.remove(this.world.group, this.fx!.group);
      this.world.dispose();
    }
    this.team = team;
    this.ghosts.clear();
    this.selected.clear();
    this.world = new World(sim.s);
    this.fx = new Fx(this.world);
    this.scene.add(this.world.group, this.fx.group);
    this.world.setDetail(!this.low);
    this.colors = sim.s.players.map((_, i) => new THREE.Color(playerColor(sim.s, i)));
    this.crystalTick = -1;
    this.resize();
    this.onTick(sim, []);
    this.onTick(sim, []);
  }

  /** Na elke tick: onthoud oude en nieuwe stand, zodat beweging vloeiend getekend kan worden. */
  onTick(sim: Sim, events: SimEvent[]) {
    for (const u of sim.s.units) {
      const a = Math.atan2(-u.fy, u.fx);
      const t = Math.atan2(-u.ay, u.ax);
      const g = this.ghosts.get(u.id);
      if (!g) this.ghosts.set(u.id, { x: u.x, y: u.y, px: u.x, py: u.y, a, pa: a, t, pt: t, walk: Math.random() * 6 });
      else {
        g.px = g.x;
        g.py = g.y;
        g.pa = g.a;
        g.pt = g.t;
        g.x = u.x;
        g.y = u.y;
        g.a = a;
        g.t = t;
      }
    }
    if (sim.s.tick % 20 === 0) for (const id of this.ghosts.keys()) if (!sim.unit(id)) this.ghosts.delete(id);
    for (const e of events) this.fx?.event(e, (x, y) => this.sees(sim, x, y));
  }
  sees(sim: Sim, x: number, y: number) {
    return this.team < 0 || sim.sees(this.team, Math.max(0, Math.min(sim.s.w - 0.01, x)), Math.max(0, Math.min(sim.s.h - 0.01, y)));
  }
  shows(sim: Sim, u: Unit) {
    return this.team < 0 || sim.team(u.owner) === this.team || sim.sees(this.team, u.x, u.y);
  }
  showsB(sim: Sim, b: Building) {
    return this.team < 0 || sim.team(b.owner) === this.team || (b.seen & (1 << this.team)) !== 0;
  }

  private batch(key: string, make: () => Part[]): Batch[] {
    let b = this.batches.get(key);
    if (!b) {
      b = make().map((part) => {
        const geo = part.geo.clone();
        const team = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
        geo.setAttribute('iTeam', team);
        const mesh = new THREE.InstancedMesh(geo, solid(true), CAP);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        return { mesh, part, team, n: 0 };
      });
      this.batches.set(key, b);
    }
    return b;
  }
  private put(bs: Batch[], base: THREE.Matrix4, yaw: number, aim: number, spin: number, color: THREE.Color, step = 0) {
    for (const b of bs) {
      if (b.n >= CAP) continue;
      const { move, at } = b.part;
      if (move === 'still') b.mesh.setMatrixAt(b.n, base);
      else {
        eul.set(move === 'spinX' ? spin : 0, move === 'aim' ? aim - yaw : move === 'spinY' ? spin * 0.4 : 0, move === 'legA' ? step : move === 'legB' ? -step : 0);
        loc.compose(v3.set(...at), quat.setFromEuler(eul), one);
        b.mesh.setMatrixAt(b.n, loc.premultiply(base));
      }
      b.team.setXYZ(b.n, color.r, color.g, color.b);
      b.n++;
    }
  }

  /** Getekende plek van een eenheid (tussen twee ticks in). */
  posOf(u: Unit, alpha: number): THREE.Vector3 {
    const g = this.ghosts.get(u.id);
    const x = g ? g.px + (g.x - g.px) * alpha : u.x;
    const y = g ? g.py + (g.y - g.py) * alpha : u.y;
    let h = this.world!.at(x, y);
    if (UNITS[u.type].hover) h = Math.max(h, this.world!.waterY) + 0.06;
    else if (this.world && h < -0.15 && this.onBridge(x, y)) h = 0.17;
    else if (U.ice.value > 0.5) h = Math.max(h, this.world!.waterY);
    return new THREE.Vector3(x, h, y);
  }
  private tiles: Uint8Array | null = null;
  private onBridge(x: number, y: number) {
    return this.tiles![Math.floor(y) * U.mapSize.value + Math.floor(x)] === 5;
  }

  render(sim: Sim, alpha: number, dt: number) {
    const s = sim.s;
    const world = this.world!;
    const fx = this.fx!;
    this.tiles = s.tiles;
    this.spin += dt * (1.6 + s.weather.intensity * 2.5);
    world.update(s, this.team, dt, this.tx, this.ty);
    if (Math.floor(s.tick / 5) !== this.crystalTick) {
      this.crystalTick = Math.floor(s.tick / 5);
      world.syncCrystals(s);
    }

    for (const bs of this.batches.values()) for (const b of bs) b.n = 0;
    let rings = 0;
    let blobs = 0;
    const blob = (x: number, y: number, z: number, r: number, yaw: number, len = r) => {
      if (blobs < 700) this.blobs.setMatrixAt(blobs++, mat4.makeRotationY(yaw).scale(v3.set(len, 1, r)).setPosition(x, y, z));
    };
    const ring = (x: number, y: number, z: number, r: number) => {
      if (rings < 400) this.rings.setMatrixAt(rings++, mat4.makeScale(r, 1, r).setPosition(x, y, z));
    };

    for (const u of s.units) {
      if (!this.shows(sim, u)) continue;
      const g = this.ghosts.get(u.id);
      if (!g) continue;
      const p = this.posOf(u, alpha);
      const f = s.players[u.owner].faction;
      const yaw = lerpAngle(g.pa, g.a, alpha);
      const aim = lerpAngle(g.pt, g.t, alpha);
      const moved = Math.abs(g.x - g.px) + Math.abs(g.y - g.py);
      let sc = 1;
      let step = 0;
      if (UNITS[u.type].armor === 'inf') {
        sc = 1.02;
        if (moved > 0.02) {
          g.walk += dt * 13;
          step = Math.sin(g.walk) * 0.62;
          p.y += Math.abs(Math.cos(g.walk)) * 0.035;
        }
      } else if (UNITS[u.type].hover) p.y += Math.sin(U.time.value * 2.4 + u.id) * 0.05;
      else if (moved > 0.1 && Math.random() < dt * 3 && p.y > -0.4) fx.spawn(p.x - Math.cos(yaw) * 0.5, p.y + 0.1, p.z + Math.sin(yaw) * 0.5, 1, { color: '#b7a684', spread: 0.3, up: 0.3, size: 0.3, grow: 0.7, max: 0.8, a: 0.22 });
      const wide = UNITS[u.type].radius;
      blob(p.x, world.at(p.x, p.z) < p.y - 0.4 ? p.y - 0.02 : world.at(p.x, p.z) + 0.02, p.z, wide * 1.35, yaw, wide * (sc > 1 ? 1.35 : 1.9));
      if (moved > 0.05 && sc === 1 && !UNITS[u.type].hover && Math.random() < dt * 6) world.scar(p.x, p.z, wide * 0.9, UNITS[u.type].armor === 'heavy' ? 0.05 : 0.025, 0);
      // helling volgen
      const ahead = world.at(p.x + Math.cos(yaw) * 0.5, p.z - Math.sin(yaw) * 0.5);
      const back = world.at(p.x - Math.cos(yaw) * 0.5, p.z + Math.sin(yaw) * 0.5);
      const pitch = UNITS[u.type].hover || p.y === 0.17 || UNITS[u.type].armor === 'inf' ? 0 : Math.atan2(ahead - back, 1);
      eul.set(0, yaw, pitch, 'YXZ');
      mat4.compose(p, quat.setFromEuler(eul), v3.set(sc, sc, sc));
      eul.order = 'XYZ';
      const d = UNITS[u.type].weapon && this.unitAims(u.type) ? aim : yaw;
      this.put(this.batch(`${u.type}/${f}`, () => unitModel(u.type, f)), mat4.clone(), yaw, d, 0, this.colors[u.owner], step);
      if (u.hp < u.max * 0.45 && UNITS[u.type].armor !== 'inf' && Math.random() < dt * 5) fx.spawn(p.x, p.y + 0.6, p.z, 1, { color: '#2e2c2b', spread: 0.2, up: 0.9, size: 0.3, grow: 0.7, max: 1.1, a: 0.5 });
      if (u.type === 'harv' && u.hst === 1 && Math.random() < dt * 9) fx.spawn(p.x + Math.cos(yaw) * 0.7, p.y + 0.25, p.z - Math.sin(yaw) * 0.7, 1, { color: LOOK.crystal, spread: 0.8, up: 1.4, size: 0.12, max: 0.5, grav: 4 });
      const of = u.off >= 0 ? s.players[u.owner].officers[u.off] : undefined;
      if (of && of.abUntil > s.tick) {
        if (of.trait === 'bold') {
          if (Math.random() < dt * 16) fx.spawn(p.x - Math.cos(yaw) * 0.4, p.y + 0.25, p.z + Math.sin(yaw) * 0.4, 1, { color: '#ff8a2b', spread: 0.5, up: 0.5, size: 0.34, max: 0.35 });
        } else if (of.trait === 'careful') {
          if (Math.random() < dt * 9) fx.spawn(p.x, p.y + 0.12, p.z, 1, { color: '#8fd0ff', spread: 1.1, up: 0.5, size: 0.2, max: 0.5 });
        } else if (Math.random() < dt * 6) fx.spawn(p.x, p.y + 0.3, p.z, 1, { color: '#c9d3d3', spread: 1, up: 0.35, size: 0.9, grow: 0.7, max: 1.6, a: 0.42 });
      }
      if (this.selected.has(u.id)) ring(p.x, p.y + 0.06, p.z, UNITS[u.type].radius + 0.25);
    }

    for (const b of s.buildings) {
      if (!this.showsB(sim, b)) continue;
      const f = s.players[b.owner].faction;
      const x = b.tx + b.size / 2;
      const z = b.ty + b.size / 2;
      const y = world.at(x, z);
      blob(x, y + 0.03, z, b.size * 0.78, 0);
      const done = b.build === 0 ? 1 : Math.max(0.12, b.hp / b.max);
      mat4.makeScale(1, done, 1).setPosition(x, y, z);
      const low = b.build > 0 || (BUILDINGS[b.type].power < 0 && s.players[b.owner].drain > s.players[b.owner].power);
      const spin = b.build > 0 ? 0 : low ? 0.4 : this.spin * (b.type === 'turbine' && sim.inStorm(x, z) ? 2.2 : 1) + b.id;
      this.put(this.batch(`${b.type}/${f}`, () => buildingModel(b.type, f)), mat4.clone(), 0, Math.atan2(-b.ay, b.ax), spin, this.colors[b.owner]);
      const vis = this.sees(sim, x, z);
      if (vis && b.build > 0 && Math.random() < dt * 10) fx.spawn(b.tx + Math.random() * b.size, y + done, b.ty + Math.random() * b.size, 1, { color: '#d9c9a4', spread: 0.6, up: 0.7, size: 0.3, grow: 0.5, max: 0.7, a: 0.4 });
      if (vis && b.build === 0 && b.hp < b.max * 0.5 && Math.random() < dt * 7) fx.spawn(b.tx + 0.3 + Math.random() * (b.size - 0.6), y + 1, b.ty + 0.3 + Math.random() * (b.size - 0.6), 1, { color: Math.random() < 0.3 ? '#ff9a3d' : '#2b2928', spread: 0.3, up: 1.4, size: 0.5, grow: 0.9, max: 1.4, a: 0.6 });
      if (vis && b.build === 0 && (b.type === 'factory' ? b.queue.length > 0 : b.type === 'refinery') && Math.random() < dt * 4) fx.spawn(b.type === 'factory' ? x + 1.05 : x - 0.95, y + 2.55, b.type === 'factory' ? z - 0.95 : z - 0.6, 1, { color: '#a8a59c', spread: 0.15, up: 0.8, size: 0.3, grow: 0.7, max: 1.8, a: 0.3 });
      if (this.selected.has(b.id)) ring(x, y + 0.12, z, b.size * 0.72);
    }
    for (const bs of this.batches.values())
      for (const b of bs) {
        b.mesh.count = b.n;
        b.mesh.visible = b.n > 0;
        if (b.n) {
          b.mesh.instanceMatrix.needsUpdate = true;
          b.team.needsUpdate = true;
        }
      }
    this.blobs.count = blobs;
    this.blobs.instanceMatrix.needsUpdate = true;
    this.rings.count = rings;
    this.rings.instanceMatrix.needsUpdate = true;

    fx.update(dt);
    this.glow.forEach((g, i) => {
      const l = fx.lights[fx.lights.length - 1 - i];
      g.intensity = l ? 26 * l.k * (1 - l.t / 0.35) : 0;
      if (l) g.position.set(l.x, l.y, l.z);
    });
    this.light(s, dt);
    this.camera(fx.shake);
    if (this.post) this.post.render(this.gl, this.scene, this.cam);
    else this.gl.render(this.scene, this.cam);
    this.adapt(dt);
  }
  private unitAims(t: UnitType) {
    return UNITS[t].armor !== 'inf';
  }

  private light(s: State, dt: number) {
    const w = s.weather;
    const L = w.phase === 2 && w.kind !== 'thunder' ? LOOK.sky[w.kind] : LOOK.light[w.phase === 3 && w.kind !== 'thunder' ? 1 : w.phase];
    const k = Math.min(1, dt * 0.8);
    const c = new THREE.Color();
    const tmp = new THREE.Color();
    const bio = BIOME[s.map];
    this.sun.color.lerp(c.set(L.sun).multiply(tmp.set(bio.sun)).lerp(tmp.set('#fff'), 0.4), k);
    this.sun.intensity += (L.power * 1.6 - this.sun.intensity) * k;
    this.sky.color.lerp(c.set(L.sky), k);
    this.sky.groundColor.lerp(c.set(L.ground), k);
    this.sky.intensity += (L.amb * 0.5 - this.sky.intensity) * k;
    this.scene.environmentIntensity = this.sky.intensity * 0.42;
    U.sunCol.value.copy(this.sun.color).multiplyScalar(this.sun.intensity / 4);
    U.skyCol.value.copy(this.sky.color).multiplyScalar(0.5 + this.sun.intensity * 0.08);
    const r = Math.min(46, this.dist * 0.72 * Math.max(1, this.cam.aspect * 0.8) + 4);
    // op hele stappen, anders trillen schaduwen bij het schuiven
    const sx = Math.round(this.tx);
    const sy = Math.round(this.ty);
    this.sun.target.position.set(sx, 0, sy - 2);
    this.sun.position.set(sx - 26, 33, sy + 9);
    U.sunDir.value.set(-26, 33, 11).normalize();
    const o = this.sun.shadow.camera;
    if (Math.abs(o.right - r) > 0.5) {
      o.left = o.bottom = -r;
      o.right = o.top = r;
      o.near = 5;
      o.far = 95;
      o.updateProjectionMatrix();
    }
  }

  camera(shake = 0) {
    const pitch = 0.94 + Math.min(0.12, Math.max(0, (this.dist - 25) * 0.004));
    const s = shake ? (Math.random() - 0.5) * shake : 0;
    this.cam.position.set(this.tx + s, Math.sin(pitch) * this.dist, this.ty + Math.cos(pitch) * this.dist + s);
    this.cam.lookAt(this.tx + s, 0, this.ty + s);
    this.cam.updateMatrixWorld();
  }
  /** Zonder nabewerking komt het contrast uit de filmcurve zelf. */
  private plain() {
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 0.72;
  }
  /** Traag toestel? Dan eerst lagere resolutie, daarna geen schaduw. */
  private adapt(dt: number) {
    if (document.hidden || dt > 0.5) return;
    this.slow = this.slow * 0.98 + dt * 0.02;
    if (this.slow > 0.036 && !this.low) {
      this.low = true;
      this.slow = 0.01;
      this.sun.shadow.mapSize.set(1024, 1024);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.post?.dispose();
      this.post = null;
      this.plain();
      this.world?.setDetail(false);
      this.resize();
    } else if (this.slow > 0.045 && this.low && this.sun.castShadow) {
      this.sun.castShadow = false;
      this.slow = 0;
    }
  }

  // --- omrekenen tussen scherm en wereld ---
  toWorld(px: number, py: number, h = 0): { x: number; y: number } {
    const n = new THREE.Vector3((px / this.width) * 2 - 1, -(py / this.height) * 2 + 1, 0.5).unproject(this.cam);
    const d = n.sub(this.cam.position);
    const t = (h - this.cam.position.y) / Math.min(-0.001, d.y);
    return { x: this.cam.position.x + d.x * t, y: this.cam.position.z + d.z * t };
  }
  toScreen(p: THREE.Vector3): { x: number; y: number; ok: boolean } {
    const v = p.clone().project(this.cam);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height, ok: v.z < 1 };
  }

  // --- voorbeeld bij plaatsen ---
  showPlace(t: BuildingType | null, f: Faction, x: number, y: number, ok: boolean) {
    const key = t ? `${t}/${f}` : '';
    if (key !== this.placeKey) {
      if (this.place) this.scene.remove(this.place);
      this.place = null;
      this.placeKey = key;
      if (t) {
        const m = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false });
        this.place = new THREE.Group();
        for (const p of buildingModel(t, f)) {
          const me = new THREE.Mesh(p.geo, m);
          me.position.set(...p.at);
          this.place.add(me);
        }
        const n = BUILDINGS[t].size;
        const pad = new THREE.Mesh(new THREE.PlaneGeometry(n, n).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthTest: false }));
        pad.position.y = 0.05;
        this.place.add(pad);
        this.scene.add(this.place);
      }
    }
    if (this.place && t) {
      const n = BUILDINGS[t].size;
      this.place.position.set(x + n / 2, 0.02, y + n / 2);
      const c = ok ? '#7dffb8' : '#ff5b45';
      this.place.traverse((o) => ((o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined)?.color.set(c));
    }
  }

  /** Kleine portretten van alle eenheden en gebouwen, gerenderd met de echte modellen. */
  thumbs(f: Faction, color: string): Record<string, string> {
    const size = 144;
    const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    gl.setSize(size, size);
    const st = studio(gl);
    const out: Record<string, string> = {};
    const shot = (key: string, parts: Part[], yaw: number) => {
      const g = st.group(parts, color);
      g.rotation.y = yaw;
      st.scene.add(g);
      st.frame(g, 0.55, 0.88);
      gl.render(st.scene, st.cam);
      out[key] = gl.domElement.toDataURL('image/webp', 0.9);
      st.scene.remove(g);
      g.children.forEach((m) => (m as THREE.Mesh).geometry.dispose());
    };
    for (const t of Object.keys(UNITS) as UnitType[]) shot(t, unitModel(t, f), -0.6);
    for (const t of Object.keys(BUILDINGS) as BuildingType[]) shot(t, buildingModel(t, f), -0.5);
    gl.dispose();
    gl.forceContextLoss();
    return out;
  }
}

/** Fotostudio voor losse modellen: portretten in het paneel en overzichten. */
export function studio(gl: THREE.WebGLRenderer) {
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  gl.toneMappingExposure = 0.72;
  const scene = new THREE.Scene();
  scene.environment = skyEnv(gl);
  scene.environmentIntensity = 0.75;
  const sun = new THREE.DirectionalLight('#fff0d8', 3.6);
  sun.position.set(-1.5, 2.6, 2.2);
  const rim = new THREE.DirectionalLight('#c8dbe6', 1.1);
  rim.position.set(2, 1.4, -2.4);
  scene.add(sun, rim);
  const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 80);
  const mat = solid(true, false);
  return {
    scene, cam, sun,
    group(parts: Part[], color: string) {
      const c = new THREE.Color(color);
      const g = new THREE.Group();
      for (const p of parts) {
        const geo = p.geo.clone();
        const n = geo.attributes.position.count;
        const t = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) c.toArray(t, i * 3);
        geo.setAttribute('iTeam', new THREE.BufferAttribute(t, 3));
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = m.receiveShadow = true;
        m.position.set(...p.at);
        g.add(m);
      }
      return g;
    },
    frame(o: THREE.Object3D, up: number, zoom: number) {
      const box = new THREE.Box3().setFromObject(o);
      const mid = box.getCenter(new THREE.Vector3());
      const r = box.getSize(new THREE.Vector3()).length() / 2;
      cam.position.copy(mid).add(new THREE.Vector3(0, up, 1).normalize().multiplyScalar((r / Math.sin((24 * Math.PI) / 360)) * zoom));
      cam.lookAt(mid);
    },
  };
}
