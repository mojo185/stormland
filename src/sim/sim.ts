// De spelkern. Deterministisch: zelfde begin + zelfde opdrachten = exact dezelfde partij.
// Regels voor deze map: geen DOM, geen tijd, geen Math.random/sin/cos/atan2/pow.

import {
  BUILDINGS, BUILD_RADIUS, DEPOT_RANGE, MEDIC_RANGE, STORM_POWER, CHARGE_MAX, HARV_CAP, HARV_RATE, LEVEL_XP, MAX_LEVEL, MAX_OFFICERS, OFFICER_COST,
  OFFICER_RESPAWN, REPAIR_COST, SAND_RADIUS, SELL_REFUND, START_CREDITS, STORM_RADIUS, TPS, UNITS, buildTicks, buildingHp,
  trainTicks, unitCost, unitHp,
} from './rules';
import type { BuildingType, Faction, Trait, UnitType, Weapon } from './rules';
import { T, generateMap, rand } from './mapgen';
import { Nav } from './nav';
import type { Building, Cmd, MatchCfg, Officer, Player, PlayerCmd, Shot, SimEvent, State, Unit } from './state';
import { initWeather, usePower, weatherStep } from './weather';
import { attackBonus, defenceBonus, hidden, knows, learn, moral, officerKey, speedBonus, useAbility } from './character';
import { giveOrder, officersStep } from './officers';

const CELL = 4;

export class Sim {
  s: State;
  nav: Nav;
  events: SimEvent[] = [];
  private byU = new Map<number, Unit>();
  private byB = new Map<number, Building>();
  private grid: Unit[][] = [];
  private gw: number;

  constructor(s: State) {
    this.s = s;
    this.nav = new Nav(s);
    this.gw = Math.ceil(s.w / CELL);
    this.grid = Array.from({ length: this.gw * this.gw }, () => []);
    this.index();
  }

  static create(cfg: MatchCfg): Sim {
    const teams = [0, 1].map((t) => cfg.players.filter((p) => p.team === t).length);
    const map = generateMap(cfg.seed, Math.max(1, ...teams), cfg.map);
    const s: State = {
      proto: cfg.proto, map: cfg.map, tick: 0, seed: cfg.seed, rng: cfg.seed ^ 0x7a11, nextId: 1, w: map.w, h: map.h,
      tiles: map.tiles, res: map.res, players: [], units: [], buildings: [], shots: [],
      weather: initWeather(map.w, map.h), vis: [new Uint8Array(map.w * map.h), new Uint8Array(map.w * map.h)], winner: -1,
    };
    const used = [0, 0];
    for (const p of cfg.players) {
      const st = map.starts[p.team][used[p.team]++];
      s.players.push({
        name: p.name, faction: p.faction, team: p.team, credits: START_CREDITS, charge: 0, power: 0, drain: 0,
        officers: [], recruit: 0, income: p.ai === 'hard' ? 1.4 : p.ai === 'easy' ? 0.75 : 1, dead: false, sx: st.x, sy: st.y, alert: -999, ax: st.x, ay: st.y,
        stats: { made: 0, lost: 0, kills: 0, mined: 0 },
      });
    }
    const sim = new Sim(s);
    s.players.forEach((p, i) => {
      const dir = p.sy > s.h / 2 ? -1 : 1;
      const b = sim.addBuilding(i, 'hq', Math.floor(p.sx - 1.5), Math.floor(p.sy - 1.5));
      b.build = 0;
      b.hp = b.max;
      sim.addUnit(i, 'harv', p.sx - 3 * dir, p.sy + 1);
      for (let k = 0; k < 4; k++) sim.addUnit(i, 'rifle', p.sx - 2 + k, p.sy + dir * 3.2, 0);
      sim.addUnit(i, 'buggy', p.sx + 3 * dir * -1, p.sy + dir * 2.4, 0);
      sim.addOfficer(i, (['bold', 'careful', 'cunning'] as Trait[])[Math.floor(rand(s) * 3)]);
      sim.spawnOfficer(i, 0);
    });
    sim.nav.rebuild(s);
    sim.index();
    sim.powerStep();
    sim.vision();
    return sim;
  }

  // --- opzoeken ---

  private index() {
    this.byU.clear();
    this.byB.clear();
    for (const u of this.s.units) this.byU.set(u.id, u);
    for (const b of this.s.buildings) this.byB.set(b.id, b);
    this.regrid();
  }
  private regrid() {
    for (const c of this.grid) c.length = 0;
    for (const u of this.s.units) this.grid[this.cell(u.x, u.y)].push(u);
  }
  private cell(x: number, y: number) {
    return Math.floor(y / CELL) * this.gw + Math.floor(x / CELL);
  }
  unit(id: number) {
    return this.byU.get(id);
  }
  building(id: number) {
    return this.byB.get(id);
  }
  team(owner: number) {
    return this.s.players[owner].team;
  }
  enemy(a: number, b: number) {
    return this.team(a) !== this.team(b);
  }
  /** Zijn er eenheden binnen straal r? Volgorde is vast, dus deterministisch. */
  near(x: number, y: number, r: number, f: (u: Unit, d: number) => void) {
    const x0 = Math.max(0, Math.floor((x - r) / CELL));
    const x1 = Math.min(this.gw - 1, Math.floor((x + r) / CELL));
    const y0 = Math.max(0, Math.floor((y - r) / CELL));
    const y1 = Math.min(this.gw - 1, Math.floor((y + r) / CELL));
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const c = this.grid[cy * this.gw + cx];
        for (let i = 0; i < c.length; i++) {
          const u = c[i];
          if (u.hp <= 0) continue;
          const dx = u.x - x;
          const dy = u.y - y;
          const d = dx * dx + dy * dy;
          if (d <= r * r) f(u, Math.sqrt(d));
        }
      }
  }
  sees(team: number, x: number, y: number): boolean {
    const s = this.s;
    return s.vis[team][Math.floor(y) * s.w + Math.floor(x)] === 2;
  }
  has(owner: number, t: BuildingType): boolean {
    return this.s.buildings.some((b) => b.owner === owner && b.type === t && b.build === 0);
  }
  inStorm(x: number, y: number): boolean {
    const w = this.s.weather;
    if (w.intensity < 0.45) return false;
    const dx = x - w.x;
    const dy = y - w.y;
    const r = this.cellRadius();
    return dx * dx + dy * dy < r * r;
  }
  /** Waaruit de rondtrekkende cel nu bestaat. */
  front(): 'thunder' | 'sand' {
    const w = this.s.weather;
    return w.kind === 'sand' && w.phase > 0 ? 'sand' : 'thunder';
  }
  cellRadius(): number {
    return this.front() === 'sand' ? SAND_RADIUS : STORM_RADIUS;
  }
  /** Hoeveel van het normale zicht er op een plek overblijft. */
  clarity(x: number, y: number, faction: Faction, building = false): number {
    const w = this.s.weather;
    let m = w.kind === 'fog' ? 1 - (building ? 0.3 : 0.45) * w.veil : 1;
    if (this.inStorm(x, y)) {
      if (this.front() === 'sand') m *= building ? 0.7 : faction === 'rider' ? 0.7 : 0.5;
      else if (!building && faction === 'keer') m *= 0.65;
    }
    return m;
  }
  distB(b: Building, x: number, y: number): number {
    const dx = Math.max(b.tx - x, 0, x - b.tx - b.size);
    const dy = Math.max(b.ty - y, 0, y - b.ty - b.size);
    return Math.sqrt(dx * dx + dy * dy);
  }

  // --- toevoegen ---

  addUnit(owner: number, type: UnitType, x: number, y: number, off = -1): Unit {
    const p = this.s.players[owner];
    const max = unitHp(type, p.faction);
    const fy = y > this.s.h / 2 ? -1 : 1;
    const u: Unit = {
      id: this.s.nextId++, owner, type, x, y, fx: 0, fy, ax: 0, ay: fy, hp: max, max, order: type === 'harv' ? 'harvest' : 'idle',
      gx: x, gy: y, target: 0, cd: 0, cargo: 0, hst: 0, off, stuck: 0, hit: -999, shield: 0, manual: 0,
    };
    this.s.units.push(u);
    this.byU.set(u.id, u);
    this.grid[this.cell(x, y)].push(u);
    return u;
  }
  addBuilding(owner: number, type: BuildingType, tx: number, ty: number): Building {
    const size = BUILDINGS[type].size;
    const max = buildingHp(type, this.s.players[owner].faction);
    const down = this.s.players[owner].sy < this.s.h / 2;
    const b: Building = {
      id: this.s.nextId++, owner, type, tx, ty, size, hp: Math.round(max * 0.15), max, build: buildTicks(type), queue: [],
      rx: tx + size / 2, ry: down ? ty + size + 1.5 : ty - 1.5, cd: 0, target: 0, ax: 0, ay: down ? 1 : -1, repair: false, hit: -999,
      seen: 1 << this.team(owner),
    };
    this.s.buildings.push(b);
    this.byB.set(b.id, b);
    return b;
  }
  addOfficer(owner: number, trait: Trait) {
    const p = this.s.players[owner];
    // Geen twee officieren met dezelfde naam (vijf namen per karakter).
    let name = Math.floor(rand(this.s) * 1000);
    while (p.officers.some((o) => o.trait === trait && o.name % 5 === name % 5)) name++;
    p.officers.push({
      morale: 50, lessons: [], prog: {}, abUntil: 0, abReady: 0, grudge: -1, kills: 0, lost: 0,
      name, trait, lvl: 1, xp: 0, unit: 0, respawn: 0, mode: 'free', x: p.sx, y: p.sy, st: 4, since: this.s.tick,
    });
  }
  spawnOfficer(owner: number, o: number): boolean {
    const hq = this.s.buildings.find((b) => b.owner === owner && b.type === 'hq' && b.hp > 0);
    if (!hq) return false;
    const k = this.nav.nearest(hq.rx, hq.ry, false);
    const u = this.addUnit(owner, 'officer', (k % this.s.w) + 0.5, Math.floor(k / this.s.w) + 0.5, o);
    this.s.players[owner].officers[o].unit = u.id;
    return true;
  }

  canPlace(owner: number, type: BuildingType, tx: number, ty: number): boolean {
    const s = this.s;
    const n = BUILDINGS[type].size;
    if (tx < 1 || ty < 1 || tx + n > s.w - 1 || ty + n > s.h - 1) return false;
    for (let y = ty; y < ty + n; y++)
      for (let x = tx; x < tx + n; x++) {
        const k = y * s.w + x;
        if (s.tiles[k] > T.SAND || this.nav.occ[k] || s.res[k] > 0) return false;
      }
    const cx = tx + n / 2;
    const cy = ty + n / 2;
    if (!s.buildings.some((b) => b.owner === owner && b.build === 0 && this.distB(b, cx, cy) < BUILD_RADIUS)) return false;
    let free = true;
    this.near(cx, cy, n, (u) => {
      if (this.enemy(u.owner, owner) && u.x > tx - 0.3 && u.x < tx + n + 0.3 && u.y > ty - 0.3 && u.y < ty + n + 0.3) free = false;
    });
    return free;
  }
  techOk(owner: number, t: BuildingType | UnitType): boolean {
    const d = t in BUILDINGS ? BUILDINGS[t as BuildingType] : UNITS[t as UnitType];
    const f = t in UNITS ? UNITS[t as UnitType] : undefined;
    if (d.faction && d.faction !== this.s.players[owner].faction) return false;
    if (f && !this.has(owner, f.from)) return false;
    return !d.needs || this.has(owner, d.needs);
  }

  // --- opdrachten ---

  private own(p: number, ids: unknown): Unit[] {
    if (!Array.isArray(ids)) return [];
    const out: Unit[] = [];
    for (const id of ids.slice(0, 200)) {
      const u = this.byU.get(id);
      if (u && u.owner === p && u.hp > 0 && !out.includes(u)) out.push(u);
    }
    return out;
  }

  command(p: number, c: Cmd) {
    const s = this.s;
    const pl = s.players[p];
    if (!pl || pl.dead || s.winner >= 0 || !c) return;
    if ('x' in c) {
      if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) return;
      c = { ...c, x: Math.max(0.5, Math.min(s.w - 0.5, c.x)), y: Math.max(0.5, Math.min(s.h - 0.5, c.y)) };
    }
    switch (c.k) {
      case 'move': {
        const us = this.own(p, c.u);
        for (const u of us) u.manual = s.tick + 25 * TPS;
        this.sendGroup(us, c.x, c.y, !!c.a);
        break;
      }
      case 'attack': {
        const t = this.byU.get(c.t) ?? this.byB.get(c.t);
        if (!t || !this.enemy(p, t.owner)) break;
        for (const u of this.own(p, c.u))
          if (UNITS[u.type].weapon) {
            u.order = 'attack';
            u.target = t.id;
            u.gx = u.x;
            u.gy = u.y;
            u.manual = s.tick + 25 * TPS;
          }
        break;
      }
      case 'stop':
        for (const u of this.own(p, c.u)) {
          this.idle(u);
          u.manual = s.tick + 25 * TPS;
        }
        break;
      case 'harvest':
        for (const u of this.own(p, c.u))
          if (u.type === 'harv') {
            u.order = 'harvest';
            u.hst = u.cargo >= HARV_CAP ? 2 : 0;
            u.gx = c.x;
            u.gy = c.y;
            u.target = 0;
            u.stuck = 0;
          }
        break;
      case 'build': {
        const d = Object.hasOwn(BUILDINGS, c.b) ? BUILDINGS[c.b] : undefined;
        if (!d?.buildable || !this.techOk(p, c.b)) break;
        const tx = Math.floor(c.x);
        const ty = Math.floor(c.y);
        if (!this.canPlace(p, c.b, tx, ty)) {
          this.events.push({ e: 'deny', owner: p, why: 'place' });
          break;
        }
        if (!this.pay(p, d.cost)) break;
        this.addBuilding(p, c.b, tx, ty);
        this.nav.rebuild(s);
        this.pushOut(tx, ty, d.size);
        this.events.push({ e: 'placed', owner: p, b: c.b });
        break;
      }
      case 'train': {
        if (!Object.hasOwn(UNITS, c.u) || c.u === 'officer' || !this.techOk(p, c.u)) break;
        let best: Building | undefined;
        for (const b of s.buildings)
          if (b.owner === p && b.type === UNITS[c.u].from && b.build === 0 && (!best || b.queue.length < best.queue.length)) best = b;
        if (!best || best.queue.length >= 12) {
          this.events.push({ e: 'deny', owner: p, why: 'queue' });
          break;
        }
        if (this.pay(p, unitCost(c.u))) best.queue.push({ u: c.u, t: trainTicks(c.u) });
        break;
      }
      case 'cancel':
        for (let i = s.buildings.length - 1; i >= 0; i--) {
          const b = s.buildings[i];
          if (b.owner !== p) continue;
          let q = b.queue.length - 1;
          while (q >= 0 && b.queue[q].u !== c.u) q--;
          if (q < 0) continue;
          b.queue.splice(q, 1);
          pl.credits += unitCost(c.u);
          break;
        }
        break;
      case 'sell': {
        const b = this.byB.get(c.b);
        if (!b || b.owner !== p || b.type === 'hq') break;
        pl.credits += Math.round(BUILDINGS[b.type].cost * SELL_REFUND * (b.hp / b.max));
        for (const q of b.queue) pl.credits += unitCost(q.u);
        b.queue = [];
        b.hp = -1;
        this.events.push({ e: 'die', x: b.tx + b.size / 2, y: b.ty + b.size / 2, big: 0, owner: p, what: b.type });
        break;
      }
      case 'repair': {
        const b = this.byB.get(c.b);
        if (b && b.owner === p && b.build === 0) b.repair = !b.repair;
        break;
      }
      case 'rally': {
        const b = this.byB.get(c.b);
        if (b && b.owner === p) {
          b.rx = c.x;
          b.ry = c.y;
        }
        break;
      }
      case 'assign':
        if (c.o !== -1 && !pl.officers[c.o]) break;
        for (const u of this.own(p, c.u))
          if (u.type !== 'harv' && u.type !== 'officer') {
            u.off = c.o;
            u.manual = 0;
          }
        break;
      case 'officer':
        if (pl.officers[c.o] && ['free', 'attack', 'hold', 'raid', 'guard'].includes(c.m)) giveOrder(this, p, c.o, c.m, c.x, c.y);
        break;
      case 'ability':
        if (!useAbility(this, p, c.o)) this.events.push({ e: 'deny', owner: p, why: 'ability' });
        break;
      case 'recruit':
        if (c.o === -1 || pl.officers[c.o]) pl.recruit = c.o;
        break;
      case 'hire': {
        const n = pl.officers.length;
        if (n >= MAX_OFFICERS || !['bold', 'careful', 'cunning'].includes(c.trait) || !this.has(p, 'hq')) break;
        if (!this.pay(p, OFFICER_COST[n])) break;
        this.addOfficer(p, c.trait);
        this.spawnOfficer(p, n);
        this.report(p, n, 'hello');
        break;
      }
      case 'power':
        usePower(this, p, c.p, c.x, c.y);
        break;
      case 'resign':
        this.eliminate(p);
        break;
    }
  }

  private pay(p: number, cost: number): boolean {
    const pl = this.s.players[p];
    if (pl.credits < cost) {
      this.events.push({ e: 'deny', owner: p, why: 'credits' });
      return false;
    }
    pl.credits -= cost;
    return true;
  }
  report(owner: number, o: number, key: import('./state').ReportKey) {
    this.events.push({ e: 'report', owner, o, key });
  }

  /** Stuurt een groep in losse formatie naar een punt. */
  sendGroup(us: Unit[], x: number, y: number, attack: boolean) {
    // Wie vooraan loopt krijgt een plek vooraan: sorteer op afstand.
    const list = us.slice().sort((a, b) => sq(a.x - x, a.y - y) - sq(b.x - x, b.y - y) || a.id - b.id);
    let i = 0;
    for (const u of list) {
      const hover = !!UNITS[u.type].hover;
      let px = x;
      let py = y;
      for (let tries = 0; tries < 40; tries++) {
        const [ox, oy] = SPIRAL[Math.min(SPIRAL.length - 1, i++)];
        px = x + ox * 1.25;
        py = y + oy * 1.25;
        if (!this.nav.blocked(px, py, hover)) break;
      }
      if (this.nav.blocked(px, py, hover)) {
        const k = this.nav.nearest(x, y, hover);
        px = (k % this.s.w) + 0.5;
        py = Math.floor(k / this.s.w) + 0.5;
      }
      u.order = attack && UNITS[u.type].weapon ? 'amove' : 'move';
      u.gx = px;
      u.gy = py;
      u.target = 0;
      u.stuck = 0;
    }
  }
  idle(u: Unit) {
    u.order = 'idle';
    u.gx = u.x;
    u.gy = u.y;
    u.target = 0;
    u.stuck = 0;
  }
  private pushOut(tx: number, ty: number, n: number) {
    for (const u of this.s.units)
      if (u.x > tx - 0.2 && u.x < tx + n + 0.2 && u.y > ty - 0.2 && u.y < ty + n + 0.2) {
        const k = this.nav.nearest(u.x, u.y, !!UNITS[u.type].hover);
        u.x = (k % this.s.w) + 0.5;
        u.y = Math.floor(k / this.s.w) + 0.5;
        if (u.order === 'idle') this.idle(u);
      }
  }

  // --- één tick ---

  step(cmds: PlayerCmd[]) {
    const s = this.s;
    this.events = [];
    s.tick++;
    for (const c of cmds) this.command(c.p, c.c);
    this.regrid();
    weatherStep(this);
    this.powerStep();
    for (const b of s.buildings) if (b.hp > 0) this.stepBuilding(b);
    if (s.tick % 10 === 0) officersStep(this);
    for (const u of s.units) if (u.hp > 0) this.stepUnit(u);
    this.separate();
    this.stepShots();
    this.cleanup();
    if (s.tick % 5 === 0) this.vision();
    if (s.tick % 10 === 0) this.checkEnd();
  }

  private powerStep() {
    for (const p of this.s.players) p.power = p.drain = 0;
    for (const b of this.s.buildings) {
      if (b.build > 0 || b.hp <= 0) continue;
      const p = this.s.players[b.owner];
      const w = BUILDINGS[b.type].power;
      if (w > 0) p.power += b.type === 'turbine' && this.inStorm(b.tx + 1, b.ty + 1) ? w * 2 : w;
      else p.drain -= w;
    }
  }
  lowPower(owner: number) {
    const p = this.s.players[owner];
    return p.drain > p.power;
  }

  private stepBuilding(b: Building) {
    const s = this.s;
    const p = s.players[b.owner];
    const d = BUILDINGS[b.type];
    if (b.build > 0) {
      b.build--;
      b.hp = Math.min(b.max, b.hp + (b.max * 0.85) / buildTicks(b.type));
      if (b.build === 0) {
        this.events.push({ e: 'built', owner: b.owner, b: b.type });
        if (b.type === 'refinery') {
          const k = this.nav.nearest(b.rx, b.ry, false);
          this.addUnit(b.owner, 'harv', (k % s.w) + 0.5, Math.floor(k / s.w) + 0.5);
        }
      }
      return;
    }
    if (b.repair) {
      if (b.hp >= b.max) b.repair = false;
      else if (s.tick % 5 === 0) {
        const amount = Math.min(b.max - b.hp, b.max * 0.012);
        const cost = (d.cost || 1500) * REPAIR_COST * (amount / b.max);
        if (p.credits >= cost) {
          p.credits -= cost;
          b.hp += amount;
        }
      }
    }
    const low = this.lowPower(b.owner);
    if (b.queue.length && (!low || s.tick % 2 === 0)) {
      const q = b.queue[0];
      if (q.t > 0) q.t--;
      if (q.t === 0) {
        b.queue.shift();
        const type = q.u;
        const hover = !!UNITS[type].hover;
        const cx = b.tx + b.size / 2;
        const cy = b.ty + b.size / 2;
        const dx = b.rx - cx;
        const dy = b.ry - cy;
        const l = Math.sqrt(dx * dx + dy * dy) || 1;
        const k = this.nav.nearest(cx + (dx / l) * (b.size / 2 + 1), cy + (dy / l) * (b.size / 2 + 1), hover);
        const u = this.addUnit(b.owner, type, (k % s.w) + 0.5, Math.floor(k / s.w) + 0.5);
        p.stats.made++;
        if (type !== 'harv') {
          u.off = p.officers[p.recruit] ? p.recruit : -1;
          this.sendGroup([u], b.rx, b.ry, true);
        }
        this.events.push({ e: 'made', owner: b.owner, u: type, id: u.id });
      }
    }
    if (b.type === 'depot' && !low && s.tick % 10 === 0)
      this.near(b.tx + b.size / 2, b.ty + b.size / 2, DEPOT_RANGE, (u) => {
        if (!this.enemy(u.owner, b.owner) && s.tick - u.hit > 2 * TPS) u.hp = Math.min(u.max, u.hp + u.max * 0.04);
      });
    if (d.weapon) {
      // De vonkspits heeft in de storm geen stroom nodig en laadt sneller.
      const wild = b.type === 'spire' && this.inStorm(b.tx + 0.5, b.ty + 0.5);
      if (b.cd > 0 && (wild || !low || s.tick % 2 === 0)) b.cd = Math.max(0, b.cd - (wild ? STORM_POWER : 1));
      const x = b.tx + b.size / 2;
      const y = b.ty + b.size / 2;
      let t = this.byU.get(b.target) as Unit | undefined;
      if (!t || t.hp <= 0 || sq(t.x - x, t.y - y) > d.weapon.range * d.weapon.range) {
        t = undefined;
        if ((s.tick + b.id) % 3 === 0) {
          let bd = 1e9;
          let id = 0;
          this.near(x, y, d.weapon.range, (u, dist) => {
            if (this.enemy(u.owner, b.owner) && dist < bd && this.sees(p.team, u.x, u.y) && !hidden(this, u, dist)) {
              bd = dist;
              id = u.id;
            }
          });
          t = this.byU.get(id);
        }
        b.target = t ? t.id : 0;
      }
      if (t) {
        const l = Math.sqrt(sq(t.x - x, t.y - y)) || 1;
        b.ax = (t.x - x) / l;
        b.ay = (t.y - y) / l;
        if (b.cd === 0 && (!d.weapon.min || l >= d.weapon.min)) {
          b.cd = d.weapon.cd;
          this.fire(d.weapon, b.type, b.owner, b.id, -1, x, y, t.id, t.x, t.y);
        }
      }
    }
  }

  // --- eenheden ---

  private stepUnit(u: Unit) {
    const s = this.s;
    const d = UNITS[u.type];
    const p = s.players[u.owner];
    if (u.cd > 0) u.cd--;
    const hover = !!d.hover;

    // Overstroming: wie in de bedding staat moet eruit en raakt beschadigd.
    if (!hover && s.tiles[Math.floor(u.y) * s.w + Math.floor(u.x)] === T.RIVER && s.weather.high) {
      const wet = this.officerOf(u);
      if (wet) learn(this, u.owner, u.off, 'river', 1);
      this.hurt(u, u.max * (wet && knows(wet, 'river') ? 0.003 : 0.012), -1, 0, -1);
      if (u.hp <= 0) return;
      const k = this.nav.nearest(u.x, u.y, false);
      this.drive(u, (k % s.w) + 0.5, Math.floor(k / s.w) + 0.5, 0.6, true);
      return;
    }

    // Herstel bij de eigen basis; koepelwagens herstellen ook in het veld.
    if (u.hp < u.max && s.tick % 10 === 0 && s.tick - u.hit > 5 * TPS) {
      const k = p.sx - u.x;
      const l = p.sy - u.y;
      if (k * k + l * l < 81 && !p.dead) u.hp = Math.min(u.max, u.hp + u.max * 0.03);
      else if (u.shield > s.tick || (p.faction === 'rider' && this.inStorm(u.x, u.y))) u.hp = Math.min(u.max, u.hp + u.max * 0.015);
    }

    if (u.type === 'dome' && s.tick % 5 === 0)
      this.near(u.x, u.y, 4.2, (o) => {
        if (!this.enemy(o.owner, u.owner)) o.shield = s.tick + 6;
      });

    // Een genist lapt iedereen in de buurt op, en herstelt langzaam gebouwen.
    if (u.type === 'medic' && s.tick % 10 === 0) {
      this.near(u.x, u.y, MEDIC_RANGE, (o) => {
        if (o !== u && !this.enemy(o.owner, u.owner)) o.hp = Math.min(o.max, o.hp + (s.tick - o.hit > 2 * TPS ? 4 + o.max * 0.01 : 1));
      });
      for (const b of s.buildings)
        if (b.hp > 0 && b.build === 0 && b.hp < b.max && !this.enemy(b.owner, u.owner) && this.distB(b, u.x, u.y) < MEDIC_RANGE) b.hp = Math.min(b.max, b.hp + 7);
    }

    if (u.type === 'harv' && u.order === 'harvest') {
      this.harvest(u);
      return;
    }

    const wp = d.weapon;
    if (!wp) {
      if (u.order === 'move' || u.order === 'amove') this.travel(u);
      else if (u.order !== 'idle') this.idle(u);
      return;
    }

    let t = u.target ? this.target(u.target) : undefined;
    if (t && (!this.enemy(t.o.owner, u.owner) || t.o.hp <= 0 || (!t.b && hidden(this, t.o as Unit, this.dist(u, t))))) t = undefined;
    if (!t) {
      u.target = 0;
      if (u.order === 'attack') {
        u.order = 'amove';
        u.gx = u.x;
        u.gy = u.y;
      }
    }

    if (u.order === 'move') {
      // Onderweg schieten mag, maar niet omkeren.
      if ((s.tick + u.id) % 4 === 0 || !t) t = (s.tick + u.id) % 4 === 0 ? this.acquire(u, wp, wp.range) : t;
      u.target = t ? t.o.id : 0;
      const arrived = this.travel(u);
      if (t && wp.kind !== 'arty') this.shootAt(u, wp, t);
      if (arrived) this.idle(u);
      return;
    }

    if (u.order === 'attack' && t) {
      this.engage(u, wp, t);
      return;
    }

    // idle / amove
    const leash = u.order === 'idle' ? Math.min(d.sight, wp.range + 2.5) : Math.min(d.sight + 1, wp.range + 4);
    if ((s.tick + u.id) % 4 === 0) {
      const n = this.acquire(u, wp, leash);
      if (n) t = n;
      else if (t && t.dist > leash + 1.5) t = undefined;
      u.target = t ? t.o.id : 0;
    }
    const strayed = u.order === 'idle' && sq(u.x - u.gx, u.y - u.gy) > 36;
    if (t && !strayed) {
      this.engage(u, wp, t);
      return;
    }
    if (u.order === 'amove') {
      if (this.travel(u)) this.idle(u);
    } else if (sq(u.x - u.gx, u.y - u.gy) > 1.2) this.travel(u);
  }

  target(id: number): { o: Unit | Building; x: number; y: number; dist: number; b: boolean } | undefined {
    const u = this.byU.get(id);
    if (u) return { o: u, x: u.x, y: u.y, dist: 0, b: false };
    const b = this.byB.get(id);
    if (b) return { o: b, x: b.tx + b.size / 2, y: b.ty + b.size / 2, dist: 0, b: true };
    return undefined;
  }
  private dist(u: Unit, t: { o: Unit | Building; b: boolean }): number {
    if (t.b) return this.distB(t.o as Building, u.x, u.y);
    const o = t.o as Unit;
    return Math.max(0, Math.sqrt(sq(o.x - u.x, o.y - u.y)) - UNITS[o.type].radius * 0.5);
  }

  private acquire(u: Unit, wp: Weapon, r: number) {
    const team = this.team(u.owner);
    let best = 0;
    let bs = -1e9;
    this.near(u.x, u.y, r + 0.5, (o, d) => {
      if (!this.enemy(o.owner, u.owner) || !this.sees(team, o.x, o.y)) return;
      if ((wp.min && d < wp.min) || hidden(this, o, d)) return;
      const sc = wp.vs[UNITS[o.type].armor] * 5 - d + (o.id === u.target ? 1.5 : 0) + (1 - o.hp / o.max) * 1.5 - (o.type === 'harv' ? 1.5 : 0);
      if (sc > bs) {
        bs = sc;
        best = o.id;
      }
    });
    if (bs < -4 || !best)
      for (const b of this.s.buildings) {
        if (b.hp <= 0 || !this.enemy(b.owner, u.owner)) continue;
        const d = this.distB(b, u.x, u.y);
        if (d > r || (wp.min && d < wp.min)) continue;
        const sc = wp.vs.build * 5 - d - 6 + (BUILDINGS[b.type].weapon ? 6 : 0) + (b.id === u.target ? 1 : 0);
        if (sc > bs) {
          bs = sc;
          best = b.id;
        }
      }
    if (!best) return undefined;
    const t = this.target(best)!;
    t.dist = this.dist(u, t);
    return t;
  }

  private engage(u: Unit, wp: Weapon, t: { o: Unit | Building; x: number; y: number; dist: number; b: boolean }) {
    t.dist = this.dist(u, t);
    if (t.dist > wp.range * 0.96) {
      this.drive(u, t.x, t.y, 1, false);
      this.aim(u, t.x, t.y);
      return;
    }
    if (wp.min && t.dist < wp.min) {
      // te dichtbij: afstand nemen
      this.drive(u, u.x * 2 - t.x, u.y * 2 - t.y, 1, false);
      return;
    }
    this.face(u, t.x - u.x, t.y - u.y);
    this.shootAt(u, wp, t);
  }

  private aim(u: Unit, x: number, y: number) {
    const dx = x - u.x;
    const dy = y - u.y;
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    [u.ax, u.ay] = turn(u.ax, u.ay, dx / l, dy / l, 0.45);
    return u.ax * (dx / l) + u.ay * (dy / l);
  }
  private shootAt(u: Unit, wp: Weapon, t: { o: Unit | Building; x: number; y: number; dist: number; b: boolean }) {
    const ok = this.aim(u, t.x, t.y) > 0.9;
    t.dist = this.dist(u, t);
    if (u.cd > 0 || !ok || t.dist > wp.range || (wp.min && t.dist < wp.min)) return;
    u.cd = wp.cd;
    this.fire(wp, u.type, u.owner, u.id, u.off, u.x, u.y, t.o.id, t.x, t.y);
  }

  private fire(wp: Weapon, by: UnitType | BuildingType, owner: number, src: number, off: number, x: number, y: number, target: number, tx: number, ty: number) {
    const s = this.s;
    const l = Math.sqrt(sq(tx - x, ty - y));
    const dt = wp.speed ? Math.max(1, Math.round(l / wp.speed)) : 0;
    if (wp.kind === 'arty') {
      tx += (rand(s) - 0.5) * 1.2;
      ty += (rand(s) - 0.5) * 1.2;
    }
    const shot: Shot = { kind: wp.kind, owner, src, off, target, x, y, tx, ty, t0: s.tick, t1: s.tick + dt, by };
    this.events.push({ e: 'shot', kind: wp.kind, x, y, tx, ty, t: dt, by });
    if (dt === 0) this.land(shot);
    else s.shots.push(shot);
  }
  private stepShots() {
    const s = this.s;
    if (!s.shots.length) return;
    const now = s.shots.filter((x) => x.t1 <= s.tick);
    if (!now.length) return;
    s.shots = s.shots.filter((x) => x.t1 > s.tick);
    for (const x of now) this.land(x);
  }
  private land(shot: Shot) {
    const wp = (shot.by in UNITS ? UNITS[shot.by as UnitType].weapon : BUILDINGS[shot.by as BuildingType].weapon)!;
    const boost = shot.by === 'tempest' && this.inStorm(shot.x, shot.y) ? STORM_POWER : 1;
    if (wp.splash) {
      this.events.push({ e: 'hit', kind: shot.kind, x: shot.tx, y: shot.ty, r: wp.splash });
      this.blast(shot.tx, shot.ty, wp.splash, wp.dmg * boost, shot.owner, shot.src, shot.off, wp.vs);
      return;
    }
    const t = this.target(shot.target);
    if (!t || t.o.hp <= 0) return;
    this.events.push({ e: 'hit', kind: shot.kind, x: t.x, y: t.y, r: 0 });
    const armor = t.b ? 'build' : UNITS[(t.o as Unit).type].armor;
    this.hurt(t.o, wp.dmg * wp.vs[armor], shot.owner, shot.src, shot.off);
  }
  /** Explosie die alleen vijanden van de eigenaar raakt (owner −1: iedereen). */
  blast(x: number, y: number, r: number, dmg: number, owner: number, src: number, off: number, vs?: Weapon['vs']) {
    const hits: [Unit | Building, number][] = [];
    this.near(x, y, r + 0.4, (u, d) => {
      if (owner >= 0 && !this.enemy(u.owner, owner)) return;
      hits.push([u, dmg * (vs ? vs[UNITS[u.type].armor] : 1) * (1 - 0.5 * Math.min(1, d / r))]);
    });
    for (const b of this.s.buildings) {
      if (b.hp <= 0 || (owner >= 0 && !this.enemy(b.owner, owner))) continue;
      if (this.distB(b, x, y) < r) hits.push([b, dmg * (vs ? vs.build : 1)]);
    }
    for (const [o, a] of hits) this.hurt(o, a, owner, src, off);
  }

  /** Bonus van een levende officier voor zijn troepen. */
  officerOf(u: Unit): Officer | undefined {
    if (u.off < 0) return undefined;
    const o = this.s.players[u.owner].officers[u.off];
    return o && o.unit ? o : undefined;
  }

  hurt(o: Unit | Building, amount: number, owner: number, src: number, off: number) {
    const s = this.s;
    if (o.hp <= 0) return;
    const isB = 'build' in o;
    if (owner >= 0 && off >= 0) {
      const of = s.players[owner].officers[off];
      if (of?.unit) amount *= attackBonus(this, of, o);
    }
    if (!isB) {
      const u = o as Unit;
      const of = this.officerOf(u);
      if (of) {
        amount *= defenceBonus(this, of, owner < 0);
        if (owner >= 0 && (of.mode === 'hold' || of.mode === 'guard')) learn(this, u.owner, u.off, 'wall', amount);
      }
      if (u.shield > s.tick) amount *= 0.7;
      // Terugvechten als je stilstaat
      if (src && u.order === 'idle' && !u.target && UNITS[u.type].weapon) u.target = src;
    }
    o.hp -= amount;
    o.hit = s.tick;
    const p = s.players[o.owner];
    const x = isB ? (o as Building).tx + 1 : (o as Unit).x;
    const y = isB ? (o as Building).ty + 1 : (o as Unit).y;
    if (owner >= 0 && (isB || (o as Unit).type === 'harv')) {
      if (s.tick - p.alert > 12 * TPS) this.events.push({ e: 'alert', owner: o.owner, x, y });
      p.alert = s.tick;
      p.ax = x;
      p.ay = y;
    }
    if (o.hp > 0) return;
    const type = o.type;
    this.events.push({ e: 'die', x: isB ? (o as Building).tx + (o as Building).size / 2 : x, y: isB ? (o as Building).ty + (o as Building).size / 2 : y, big: isB ? (o as Building).size : UNITS[type as UnitType].radius, owner: o.owner, what: type });
    p.stats.lost++;
    if (owner >= 0) {
      s.players[owner].stats.kills++;
      const of = off >= 0 ? s.players[owner].officers[off] : undefined;
      if (of && of.unit) {
        const v = isB ? undefined : (o as Unit);
        of.kills++;
        learn(this, owner, off, isB ? 'siege' : v!.type === 'harv' ? 'thief' : UNITS[v!.type].armor === 'inf' ? 'crowd' : 'armor', 1);
        moral(this, owner, off, isB ? 5 : UNITS[v!.type].cost / 280);
        if (v?.type === 'officer') {
          if (of.grudge === officerKey(v.owner, v.off)) {
            of.grudge = -1;
            moral(this, owner, off, 25);
            this.report(owner, off, 'revenge');
          }
          const foe = p.officers[v.off];
          if (foe) foe.grudge = officerKey(owner, off);
        }
        of.xp += isB ? BUILDINGS[type as BuildingType].cost * 0.5 + 200 : UNITS[type as UnitType].cost;
        while (of.lvl < MAX_LEVEL && of.xp >= LEVEL_XP[of.lvl + 1]) {
          of.lvl++;
          this.report(owner, off, 'level');
        }
      }
    }
    if (!isB && (o as Unit).off >= 0 && type !== 'officer') {
      const own = p.officers[(o as Unit).off];
      if (own) own.lost++;
      moral(this, o.owner, (o as Unit).off, -1.2 - UNITS[type as UnitType].cost / 220);
    }
    if (type === 'officer') {
      const u = o as Unit;
      const of = p.officers[u.off];
      if (of) {
        of.unit = 0;
        of.respawn = s.tick + OFFICER_RESPAWN;
        of.morale = Math.max(15, of.morale - 15);
        this.report(u.owner, u.off, 'down');
      }
    }
  }

  // --- bewegen ---

  private travel(u: Unit): boolean {
    const d2 = sq(u.x - u.gx, u.y - u.gy);
    if (d2 < 0.12) return true;
    const ox = u.x;
    const oy = u.y;
    this.drive(u, u.gx, u.gy, 1, false);
    if (sq(u.x - ox, u.y - oy) < 0.0009) u.stuck++;
    else if (u.stuck > 0) u.stuck--;
    // Vastgelopen vlak bij het doel (druk op de plek): goed genoeg.
    if (u.stuck > 12 && d2 < 9) return true;
    if (u.stuck > 60) return true;
    return false;
  }

  /** Beweeg één tick richting (x,y), om obstakels heen. */
  drive(u: Unit, x: number, y: number, mult: number, wade: boolean) {
    const s = this.s;
    const d = UNITS[u.type];
    const hover = !!d.hover;
    let tx = x;
    let ty = y;
    const here = Math.floor(u.y) * s.w + Math.floor(u.x);
    if (!wade) {
      const d2 = sq(x - u.x, y - u.y);
      if (d2 > 64 || !this.nav.clear(u.x, u.y, x, y, hover)) {
        const goal = this.nav.nearest(x, y, hover);
        if (goal === here) {
          tx = (goal % s.w) + 0.5;
          ty = Math.floor(goal / s.w) + 0.5;
        } else {
          const f = this.nav.flow(goal, hover);
          let k = this.nav.next(f, here, hover);
          if (k < 0) {
            u.stuck++;
            return;
          }
          // Kijk een paar tegels vooruit voor een vloeiende route.
          for (let i = 0; i < 4; i++) {
            const n = this.nav.next(f, k, hover);
            if (n < 0 || !this.nav.clear(u.x, u.y, (n % s.w) + 0.5, Math.floor(n / s.w) + 0.5, hover)) break;
            k = n;
          }
          tx = (k % s.w) + 0.5;
          ty = Math.floor(k / s.w) + 0.5;
        }
      }
    }
    const dx = tx - u.x;
    const dy = ty - u.y;
    const l = Math.sqrt(dx * dx + dy * dy);
    if (l < 0.02) return;
    let v = (d.speed / TPS) * mult;
    const p = s.players[u.owner];
    const storm = this.inStorm(u.x, u.y);
    if (p.faction === 'rider') v *= storm ? 1.3 : 1.07;
    const of = this.officerOf(u);
    if (storm && p.faction !== 'rider' && u.shield <= s.tick && !(of && knows(of, 'storm'))) v *= 0.85;
    // Vorst: iedereen op de grond glijdt en ploetert.
    if (s.weather.kind === 'frost' && !d.hover) v *= 1 - 0.15 * s.weather.veil;
    if (of) v *= speedBonus(this, of);
    this.face(u, dx, dy);
    if (!u.target) [u.ax, u.ay] = turn(u.ax, u.ay, u.fx, u.fy, 0.3);
    const dot = (u.fx * dx + u.fy * dy) / l;
    if (d.armor !== 'inf') v *= dot > 0.7 ? 1 : dot > 0 ? 0.5 : 0.1;
    v = Math.min(v, l);
    this.shift(u, (dx / l) * v, (dy / l) * v, wade);
  }
  private face(u: Unit, dx: number, dy: number) {
    const l = Math.sqrt(dx * dx + dy * dy);
    if (l < 0.001) return;
    [u.fx, u.fy] = turn(u.fx, u.fy, dx / l, dy / l, UNITS[u.type].armor === 'inf' ? 0.6 : 0.32);
  }
  private shift(u: Unit, dx: number, dy: number, force = false) {
    const hover = !!UNITS[u.type].hover;
    const s = this.s;
    const cl = (v: number, m: number) => Math.max(0.4, Math.min(m - 0.4, v));
    const nx = cl(u.x + dx, s.w);
    const ny = cl(u.y + dy, s.h);
    if (force || !this.nav.blocked(nx, ny, hover)) {
      u.x = nx;
      u.y = ny;
    } else if (!this.nav.blocked(nx, u.y, hover)) u.x = nx;
    else if (!this.nav.blocked(u.x, ny, hover)) u.y = ny;
  }

  private separate() {
    for (const u of this.s.units) {
      if (u.hp <= 0) continue;
      const ru = UNITS[u.type].radius;
      const digging = u.type === 'harv' && u.order === 'harvest';
      let px = 0;
      let py = 0;
      this.near(u.x, u.y, ru + 0.62, (o, d) => {
        if (o === u) return;
        const m = ru + UNITS[o.type].radius;
        if (d >= m) return;
        // Oogsters mogen elkaar passeren, anders ontstaan files bij de raffinaderij.
        if (digging && o.type === 'harv') return;
        const push = (m - d) * 0.32;
        if (d < 0.001) {
          px += u.id < o.id ? push : -push;
          return;
        }
        px += ((u.x - o.x) / d) * push;
        py += ((u.y - o.y) / d) * push;
      });
      if (px || py) this.shift(u, Math.max(-0.2, Math.min(0.2, px)), Math.max(-0.2, Math.min(0.2, py)));
    }
  }

  // --- oogsten ---

  private harvest(u: Unit) {
    const s = this.s;
    const k = Math.floor(u.y) * s.w + Math.floor(u.x);
    if (u.hst === 1) {
      const take = Math.min(HARV_RATE, s.res[k], HARV_CAP - u.cargo);
      s.res[k] -= take;
      u.cargo += take;
      if (u.cargo >= HARV_CAP) u.hst = 2;
      else if (s.res[k] === 0) {
        u.hst = 0;
        u.gx = u.x;
        u.gy = u.y;
        u.target = 0;
      }
      return;
    }
    if (u.hst === 0) {
      // target = tegelindex + 1 van het gekozen kristal
      if (!u.target || s.res[u.target - 1] === 0 || (s.tick + u.id) % 80 === 0) u.target = this.findCrystal(u) + 1;
      if (!u.target) {
        if (u.cargo > 0) u.hst = 2;
        return;
      }
      const f = u.target - 1;
      if (f === k) {
        u.hst = 1;
        return;
      }
      this.drive(u, (f % s.w) + 0.5, Math.floor(f / s.w) + 0.5, 1, false);
      return;
    }
    // Terug naar de dichtstbijzijnde raffinaderij (of het hoofdkwartier).
    let best: Building | undefined;
    let bd = 1e9;
    for (const b of s.buildings) {
      if (b.owner !== u.owner || b.build > 0 || b.hp <= 0 || (b.type !== 'refinery' && b.type !== 'hq')) continue;
      const d = this.distB(b, u.x, u.y) + (b.type === 'hq' ? 4 : 0);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    if (!best) return;
    if (this.distB(best, u.x, u.y) < 1.3) {
      const p = s.players[u.owner];
      const give = Math.min(u.cargo, 25);
      u.cargo -= give;
      p.credits += give * p.income;
      p.stats.mined += give;
      if (u.cargo <= 0) {
        u.hst = 0;
        u.target = 0;
      }
      return;
    }
    this.drive(u, best.tx + best.size / 2, best.ty + best.size / 2, 1, false);
  }
  /** Beste kristaltegel: dicht bij de oogster én bij de opgegeven plek, liefst niet midden in de storm. */
  private findCrystal(u: Unit): number {
    const s = this.s;
    const taken = new Set<number>();
    for (const o of s.units) if (o !== u && o.type === 'harv' && o.order === 'harvest' && o.hst < 2 && o.target) taken.add(o.target - 1);
    const p = s.players[u.owner];
    const flow = this.nav.flow(this.nav.nearest(p.sx, p.sy, false), false);
    const team = p.team;
    const avoid = p.faction === 'keer';
    let best = -1;
    let bs = 1e9;
    for (let k = 0; k < s.res.length; k++) {
      if (!s.res[k] || taken.has(k) || s.vis[team][k] === 0 || this.nav.block[k] & 1 || flow[k] === 65535) continue;
      const x = (k % s.w) + 0.5;
      const y = Math.floor(k / s.w) + 0.5;
      let c = Math.sqrt(sq(x - u.x, y - u.y)) + Math.sqrt(sq(x - u.gx, y - u.gy)) + flow[k] * 0.05 - s.res[k] * 0.004;
      if (avoid && this.inStorm(x, y)) c += 25;
      if (c < bs) {
        bs = c;
        best = k;
      }
    }
    return best;
  }

  // --- opruimen, zicht, einde ---

  private cleanup() {
    const s = this.s;
    if (s.units.some((u) => u.hp <= 0)) {
      for (const u of s.units) if (u.hp <= 0) this.byU.delete(u.id);
      s.units = s.units.filter((u) => u.hp > 0);
    }
    if (s.buildings.some((b) => b.hp <= 0)) {
      for (const b of s.buildings) if (b.hp <= 0) this.byB.delete(b.id);
      s.buildings = s.buildings.filter((b) => b.hp > 0);
      this.nav.rebuild(s);
    }
  }

  vision() {
    const s = this.s;
    for (const v of s.vis) for (let i = 0; i < v.length; i++) if (v[i] === 2) v[i] = 1;
    const mark = (team: number, x: number, y: number, r: number) => {
      const v = s.vis[team];
      const y0 = Math.max(0, Math.floor(y - r));
      const y1 = Math.min(s.h - 1, Math.floor(y + r));
      const x0 = Math.max(0, Math.floor(x - r));
      const x1 = Math.min(s.w - 1, Math.floor(x + r));
      for (let ty = y0; ty <= y1; ty++)
        for (let tx = x0; tx <= x1; tx++) if (sq(tx + 0.5 - x, ty + 0.5 - y) <= r * r) v[ty * s.w + tx] = 2;
    };
    for (const u of s.units) {
      const p = s.players[u.owner];
      mark(p.team, u.x, u.y, UNITS[u.type].sight * this.clarity(u.x, u.y, p.faction));
    }
    for (const b of s.buildings) {
      const x = b.tx + b.size / 2;
      const y = b.ty + b.size / 2;
      mark(this.team(b.owner), x, y, b.build > 0 ? 2.5 : BUILDINGS[b.type].sight * this.clarity(x, y, s.players[b.owner].faction, true));
    }
    for (const b of s.buildings)
      for (let t = 0; t < s.vis.length; t++)
        if (!(b.seen & (1 << t)))
          for (let y = b.ty; y < b.ty + b.size; y++) for (let x = b.tx; x < b.tx + b.size; x++) if (s.vis[t][y * s.w + x] === 2) b.seen |= 1 << t;
  }

  private eliminate(p: number) {
    const pl = this.s.players[p];
    if (pl.dead) return;
    pl.dead = true;
    this.events.push({ e: 'out', owner: p });
    for (const u of this.s.units) if (u.owner === p) u.hp = 0;
    for (const b of this.s.buildings)
      if (b.owner === p) {
        b.hp = 0;
        this.events.push({ e: 'die', x: b.tx + b.size / 2, y: b.ty + b.size / 2, big: b.size, owner: p, what: b.type });
      }
    this.cleanup();
  }
  private checkEnd() {
    const s = this.s;
    if (s.winner >= 0) return;
    s.players.forEach((p: Player, i) => {
      if (!p.dead && !s.buildings.some((b) => b.owner === i && b.type !== 'turret' && b.type !== 'rod')) this.eliminate(i);
    });
    const alive = [0, 1].filter((t) => s.players.some((p) => p.team === t && !p.dead));
    if (alive.length === 1) {
      s.winner = alive[0];
      this.events.push({ e: 'win', team: s.winner });
    }
  }

  addCharge(p: Player, n: number) {
    p.charge = Math.max(0, Math.min(CHARGE_MAX, p.charge + n));
  }
}

export function sq(x: number, y: number): number {
  return x * x + y * y;
}
/** Draait een eenheidsvector een stukje naar een andere toe. */
function turn(x: number, y: number, tx: number, ty: number, k: number): [number, number] {
  let nx = x + (tx - x) * k;
  let ny = y + (ty - y) * k;
  if (x * tx + y * ty < -0.8) {
    nx += -y * k;
    ny += x * k;
  }
  const l = Math.sqrt(nx * nx + ny * ny);
  return l < 0.0001 ? [tx, ty] : [nx / l, ny / l];
}

const SPIRAL: [number, number][] = [];
for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) SPIRAL.push([x + (y & 1 ? 0.5 : 0), y * 0.9]);
SPIRAL.sort((a, b) => sq(a[0], a[1]) - sq(b[0], b[1]) || a[1] - b[1] || a[0] - b[0]);
