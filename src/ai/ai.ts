// Computertegenstander. Geeft gewone opdrachten, net als een mens, en ziet alleen wat zijn team ziet.
// Staat bewust buiten de spelkern: alleen de host (of later de server) draait hem.

import { BUILDINGS, POWERS, TPS, UNITS } from '../sim/rules';
import type { BuildingType, UnitType } from '../sim/rules';
import type { Building, Cmd, Difficulty, Unit } from '../sim/state';
import { T } from '../sim/mapgen';
import type { Sim } from '../sim/sim';
import { sq } from '../sim/sim';

const LEVEL = {
  easy: { first: 360, every: 45, army: 1700, grow: 400, harv: 2, pause: 100, powers: false, second: 9e9, fields: 1 },
  normal: { first: 240, every: 14, army: 3000, grow: 900, harv: 4, pause: 45, powers: true, second: 4500, fields: 1 },
  hard: { first: 170, every: 5, army: 3600, grow: 1100, harv: 6, pause: 15, powers: true, second: 2500, fields: 2 },
} as const;

export class Ai {
  private wave = 0;
  private nextAttack: number;
  private target: { x: number; y: number } | null = null;

  constructor(readonly p: number, readonly level: Difficulty) {
    // eerste aanval pas na een opbouwfase
    this.nextAttack = LEVEL[level].first * TPS;
  }

  think(sim: Sim): Cmd[] {
    const s = sim.s;
    const me = s.players[this.p];
    const late = s.tick > 12 * 60 * TPS && this.level !== 'easy';
    const L = LEVEL[this.level];
    if (me.dead || s.winner >= 0 || (s.tick + this.p * 3) % L.every) return [];
    const out: Cmd[] = [];
    const mine = s.buildings.filter((b) => b.owner === this.p);
    const count = (t: BuildingType) => mine.filter((b) => b.type === t).length;
    const busy = mine.some((b) => b.build > 0);
    const units = s.units.filter((u) => u.owner === this.p);
    const queued = (t: UnitType) => mine.reduce((n, b) => n + b.queue.filter((q) => q.u === t).length, 0);
    const harv = units.filter((u) => u.type === 'harv').length + queued('harv');
    const army = units.filter((u) => u.type !== 'harv');
    let credits = me.credits;

    // --- Bouwen ---
    const want = this.nextBuilding(sim, count, credits);
    let saving = 0;
    if (want && !busy) {
      if (credits >= BUILDINGS[want].cost) {
        const at = this.place(sim, want, mine);
        if (at) {
          out.push({ k: 'build', b: want, x: at.x, y: at.y });
          credits -= BUILDINGS[want].cost;
        }
      } else saving = BUILDINGS[want].cost;
    }
    for (const b of mine) if (b.build === 0 && !b.repair && b.hp < b.max * 0.7 && credits > 300) out.push({ k: 'repair', b: b.id });

    // --- Trainen ---
    const early = count('factory') === 0;
    if (harv < Math.min(L.harv, 2 + Math.floor(s.tick / (100 * TPS))) && sim.techOk(this.p, 'harv') && credits >= UNITS.harv.cost) {
      out.push({ k: 'train', u: 'harv' });
      credits -= UNITS.harv.cost;
    }
    if (credits > saving * (early ? 1 : 0.8)) {
      for (const from of ['factory', 'barracks'] as BuildingType[]) {
        const b = mine.filter((q) => q.type === from && q.build === 0);
        if (!b.length || b.every((q) => q.queue.length >= 2)) continue;
        if (from === 'barracks' && early && army.length > 9) continue;
        const u = this.pick(sim, from, army);
        if (u && credits >= UNITS[u].cost) {
          out.push({ k: 'train', u });
          credits -= UNITS[u].cost;
        } else if (u && army.length > 14) break; // sparen voor zwaarder spul in plaats van alles aan infanterie uitgeven
      }
    }

    // --- Officieren ---
    if (me.officers.length < 2 && credits > 900 && army.length > 8 && !early) out.push({ k: 'hire', trait: 'careful' });
    else if (me.officers.length < 3 && this.level === 'hard' && credits > 2500) out.push({ k: 'hire', trait: 'cunning' });

    const main = 0;
    const guard = me.officers.length > 1 ? 1 : -1;
    const raid = me.officers.length > 2 ? 2 : -1;
    const guards = army.filter((u) => u.off === guard).length;
    const raiders = army.filter((u) => u.off === raid).length;
    let slot = main;
    if (guard > 0 && guards < (late ? 9 : 4) && army.length > 9) slot = guard;
    else if (raid > 0 && raiders < 5 && army.length > 18) slot = raid;
    if (me.recruit !== slot) out.push({ k: 'recruit', o: slot });
    const loose = army.filter((u) => u.off < 0 && u.type !== 'officer').map((u) => u.id);
    if (loose.length) out.push({ k: 'assign', u: loose, o: slot });
    // Duurt het lang, dan gaat ook de wacht mee in de aanval.
    const joint = late && me.officers[main].mode === 'attack' && me.officers[main].st !== 2;
    if (guard > 0 && joint && me.officers[guard].mode !== 'attack') out.push({ k: 'officer', o: guard, m: 'attack', x: me.officers[main].x, y: me.officers[main].y });
    else if (guard > 0 && !joint && me.officers[guard].mode !== 'guard') out.push({ k: 'officer', o: guard, m: 'guard', x: me.sx, y: me.sy });
    if (raid > 0 && me.officers[raid].mode !== 'raid' && raiders >= 4) out.push({ k: 'officer', o: raid, m: 'raid', x: s.w - me.sx, y: s.h - me.sy });

    // --- Aanvallen ---
    const o = me.officers[main];
    const force = army.filter((u) => u.off === main);
    const worth = force.reduce((n, u) => n + UNITS[u.type].cost * (u.hp / u.max), 0);
    // Mist verbergt de opmars en ijs opent de hele rivier: dan wacht de computer niet langer dan nodig.
    const cover = this.level !== 'easy' && s.weather.phase === 2 && (s.weather.kind === 'fog' || s.weather.kind === 'frost');
    const need = L.army + this.wave * L.grow;
    if (o.mode !== 'attack') {
      if (o.mode !== 'guard') out.push({ k: 'officer', o: main, m: 'guard', x: me.sx, y: me.sy });
      if (o.unit && worth > Math.min(need, 6500) && (cover || s.tick > this.nextAttack)) {
        this.target = this.goal(sim);
        this.wave++;
        out.push({ k: 'officer', o: main, m: 'attack', ...this.target });
      }
    } else {
      const done = o.st === 4 && !this.known(sim).some((b) => sq(b.tx - o.x, b.ty - o.y) < 300);
      if (o.st === 2 || worth < need * 0.2) {
        out.push({ k: 'officer', o: main, m: 'guard', x: me.sx, y: me.sy });
        this.nextAttack = s.tick + (late ? 10 : L.pause) * TPS;
      } else if (done) {
        this.target = this.goal(sim);
        if (sq(this.target.x - o.x, this.target.y - o.y) > 9) out.push({ k: 'officer', o: main, m: 'attack', ...this.target });
      }
    }

    // Basis onder vuur en de hoofdmacht nog dichtbij? Terug om te verdedigen.
    if (o.mode === 'attack' && this.level !== 'easy' && s.tick - me.alert < 5 * TPS && sq(me.ax - me.sx, me.ay - me.sy) < 200) {
      const lead = sim.unit(o.unit);
      if (lead && sq(lead.x - me.sx, lead.y - me.sy) < 900) out.push({ k: 'officer', o: main, m: 'guard', x: me.sx, y: me.sy });
    }

    // --- Weerkrachten ---
    if (L.powers && sim.has(this.p, 'weather')) {
      const c = this.cluster(sim);
      // Vijanden op het ijs? Breek het onder hun voeten.
      const onIce = s.weather.ice > 0.8 && !s.weather.high && s.weather.water > 0.5
        ? s.units.filter((u) => s.tiles[Math.floor(u.y) * s.w + Math.floor(u.x)] === T.RIVER && !UNITS[u.type].hover && sim.sees(me.team, u.x, u.y))
          .reduce((n, u) => n + (sim.enemy(u.owner, this.p) ? 1 : -1), 0) : 0;
      if (onIce >= 4 && me.charge >= POWERS.river.cost) out.push({ k: 'power', p: 'river', x: s.w / 2, y: s.h / 2 });
      else if (c && me.charge >= POWERS.bolt.cost) out.push({ k: 'power', p: 'bolt', ...c });
      else if (me.charge >= 95) {
        const foe = this.known(sim)[0];
        if (foe) out.push({ k: 'power', p: 'steer', x: foe.tx + 1, y: foe.ty + 1 });
      }
    }
    return out;
  }

  private nextBuilding(sim: Sim, count: (t: BuildingType) => number, credits: number): BuildingType | null {
    const me = sim.s.players[this.p];
    const L = LEVEL[this.level];
    if (!count('hq')) return null;
    if (!count('turbine')) return 'turbine';
    if (!count('refinery')) return 'refinery';
    if (!count('barracks')) return 'barracks';
    if (me.power - me.drain < 45 && count('turbine') < 9) return 'turbine';
    if (!count('factory')) return 'factory';
    if (!count('turret')) return 'turret';
    if (count('refinery') < 2 && this.level !== 'easy') return 'refinery';
    if (!count('weather')) return 'weather';
    if (!count('rod')) return 'rod';
    if (count('turret') < (this.level === 'easy' ? 2 : 3)) return 'turret';
    const own = me.faction === 'keer' ? 'bastion' : 'spire';
    if (this.level !== 'easy' && !count(own)) return own;
    if (this.level !== 'easy' && !count('depot')) return 'depot';
    if (credits > L.second && count(own) < 2) return own;
    if (credits > L.second && count('factory') < L.fields + 1) return 'factory';
    if (credits > L.second && count('rod') < 3) return 'rod';
    if (credits > L.second * 1.3 && count('refinery') < 3) return 'refinery';
    return null;
  }

  private place(sim: Sim, t: BuildingType, mine: Building[]): { x: number; y: number } | null {
    const s = sim.s;
    const me = s.players[this.p];
    const n = BUILDINGS[t].size;
    // Waar wil dit gebouw staan?
    let gx = me.sx;
    let gy = me.sy;
    const fx = s.w / 2 - me.sx;
    const fy = s.h / 2 - me.sy;
    const fl = Math.sqrt(fx * fx + fy * fy) || 1;
    if (BUILDINGS[t].weapon) {
      const i = mine.filter((b) => BUILDINGS[b.type].weapon).length;
      const side = [0, 5, -5, 9, -9][i % 5];
      gx += (fx / fl) * 9 - (fy / fl) * side;
      gy += (fy / fl) * 9 + (fx / fl) * side;
    } else if (t === 'refinery') {
      let bd = 1e9;
      for (let k = 0; k < s.res.length; k++) {
        if (!s.res[k]) continue;
        const x = k % s.w;
        const y = Math.floor(k / s.w);
        const d = sq(x - me.sx, y - me.sy);
        if (d < bd) {
          bd = d;
          gx = x;
          gy = y;
        }
      }
    } else if (t === 'depot') {
      gx += (fx / fl) * 6;
      gy += (fy / fl) * 6;
    } else if (t !== 'rod') {
      gx -= (fx / fl) * 5;
      gy -= (fy / fl) * 5;
    }
    let best: { x: number; y: number } | null = null;
    let bd = 1e9;
    for (let y = 1; y < s.h - n; y++)
      for (let x = 1; x < s.w - n; x++) {
        const d = sq(x + n / 2 - gx, y + n / 2 - gy);
        if (d >= bd || sq(x - me.sx, y - me.sy) > 500) continue;
        if (!sim.canPlace(this.p, t, x, y) || !this.roomy(sim, x, y, n)) continue;
        bd = d;
        best = { x, y };
      }
    return best;
  }
  /** Eén tegel vrij rondom, zodat de basis niet dichtslibt. */
  private roomy(sim: Sim, x: number, y: number, n: number): boolean {
    for (let j = y - 1; j <= y + n; j++) for (let i = x - 1; i <= x + n; i++) if (sim.nav.occ[j * sim.s.w + i]) return false;
    return true;
  }

  private pick(sim: Sim, from: BuildingType, army: Unit[]): UnitType | null {
    const me = sim.s.players[this.p];
    const foes = sim.s.units.filter((u) => sim.enemy(u.owner, this.p) && sim.sees(me.team, u.x, u.y));
    const heavy = foes.filter((u) => UNITS[u.type].armor !== 'inf').length;
    const inf = foes.length - heavy;
    const n = (t: UnitType) => army.filter((u) => u.type === t).length;
    if (from === 'barracks') {
      if (army.length > 45) return null;
      if (sim.techOk(this.p, 'medic') && army.length > 9 && n('medic') < army.length / 14) return 'medic';
      if (sim.techOk(this.p, 'mortar') && n('mortar') < (inf > heavy ? 0.5 : 0.25) * n('rifle')) return 'mortar';
      return n('rocket') < n('rifle') * (heavy > inf ? 1.6 : 0.8) ? 'rocket' : 'rifle';
    }
    const opts: [UnitType, number][] = [['tank', 5], ['buggy', inf > heavy ? 4 : 1.5], ['arty', 1.6], ['dome', 0.9], ['glider', 3], ['bike', heavy >= inf ? 2 : 1], ['titan', 1.3], ['tempest', 2]];
    let best: UnitType | null = null;
    let bs = -1;
    for (const [t, w] of opts) {
      if (!sim.techOk(this.p, t)) continue;
      const sc = w / (n(t) + 1);
      if (sc > bs) {
        bs = sc;
        best = t;
      }
    }
    return best;
  }

  private known(sim: Sim): Building[] {
    const me = sim.s.players[this.p];
    return sim.s.buildings
      .filter((b) => sim.enemy(b.owner, this.p) && b.seen & (1 << me.team))
      .sort((a, b) => sq(a.tx - me.sx, a.ty - me.sy) - sq(b.tx - me.sx, b.ty - me.sy) || a.id - b.id);
  }
  private goal(sim: Sim): { x: number; y: number } {
    const k = this.known(sim).filter((b) => !BUILDINGS[b.type].weapon && b.type !== 'rod');
    if (k.length) {
      const b = k[Math.min(k.length - 1, this.wave % 3)];
      return { x: b.tx + b.size / 2, y: b.ty + b.size / 2 };
    }
    // Nog niets gezien: startplekken zijn bekend, net als bij klassieke RTS'en.
    const foes = sim.s.players.filter((q) => q.team !== sim.s.players[this.p].team && !q.dead);
    const f = foes[this.wave % Math.max(1, foes.length)];
    const spread = Math.floor(sim.s.tick / 200) % 5;
    return f ? { x: f.sx + (spread - 2) * (this.wave > 4 ? 4 : 0), y: f.sy } : { x: sim.s.w / 2, y: sim.s.h / 2 };
  }
  /** Zichtbare opeenhoping van vijanden die een bliksem waard is. */
  private cluster(sim: Sim): { x: number; y: number } | null {
    const me = sim.s.players[this.p];
    let best: { x: number; y: number } | null = null;
    let bw = 1400;
    for (const u of sim.s.units) {
      if (!sim.enemy(u.owner, this.p) || !sim.sees(me.team, u.x, u.y)) continue;
      let w = 0;
      sim.near(u.x, u.y, 2.6, (o) => {
        if (sim.enemy(o.owner, this.p)) w += UNITS[o.type].cost;
      });
      if (w > bw) {
        bw = w;
        best = { x: u.x, y: u.y };
      }
    }
    return best;
  }
}
