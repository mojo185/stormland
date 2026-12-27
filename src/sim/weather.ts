import {
  FLOOD_WARN, FROST_REGROW, MAP_CRYSTAL_CAP, MAX_CRYSTAL, PHASES, POWERS, REGROW, REGROW_MAX, REGROW_TICKS, SKIES, SPREAD_CAP, TPS,
} from './rules';
import type { PowerType, Sky } from './rules';
import { MAPS, T, rand } from './mapgen';
import type { Weather } from './state';
import type { Sim } from './sim';
import { sq } from './sim';
import { learn } from './character';

export function initWeather(w: number, h: number): Weather {
  return {
    kind: 'thunder', veil: 0, ice: 0, phase: 0, t: PHASES[0].ticks, x: w / 2, y: h / 2, gx: w / 2, gy: h / 2, intensity: PHASES[0].intensity, water: 0, high: false,
    steerT: 0, steerBy: -1, riverT: 0, riverHigh: false, strikes: [],
  };
}

/** Zijn vorst of mist aan de beurt? Dan is er geen grote storm, alleen een zwakke kern die je kunt sturen. */
const wide = (w: Weather) => w.kind === 'frost' || w.kind === 'fog';

/** Het weer van de volgende ronde: nooit twee keer hetzelfde na elkaar. */
function pickSky(sim: Sim, last: Sky): Sky {
  // Weer dat bij de kaart past komt twee keer zo vaak voor.
  const own = MAPS[sim.s.map].sky;
  const list = [...SKIES, ...(own ? [own] : [])].filter((k) => k !== last);
  return list[Math.floor(rand(sim.s) * list.length)];
}

export function weatherStep(sim: Sim) {
  const s = sim.s;
  const w = s.weather;

  // Fasen
  if (--w.t <= 0) {
    w.phase = (w.phase + 1) % PHASES.length;
    w.t = PHASES[w.phase].ticks;
    if (w.phase === 0) w.kind = pickSky(sim, w.kind);
    sim.events.push({ e: 'phase', phase: w.phase });
    // Elke storm trekt eerst langs de ene en dan langs de andere kant, zodat niemand hem mist.
    if (w.phase === 1 && w.steerT === 0) aimAtBase(sim);
  }
  // Waarschuwing: het water komt op, of het ijs gaat smelten.
  const soon = (w.kind === 'thunder' && w.phase === 1) || (w.kind === 'frost' && w.phase === 2);
  if (soon && w.t === FLOOD_WARN && !w.high) sim.events.push({ e: 'flood', secs: FLOOD_WARN / TPS });
  const base = PHASES[wide(w) ? 0 : w.phase].intensity;
  const goal = w.steerT > 0 ? Math.max(0.8, base) : base;
  w.intensity += Math.max(-0.012, Math.min(0.012, goal - w.intensity));

  const veil = wide(w) ? [0, 0.4, 1, 0.3][w.phase] : 0;
  w.veil += Math.max(-0.02, Math.min(0.02, veil - w.veil));

  // Water en ijs. Wie het water keert, breekt daarmee ook het ijs.
  if (w.riverT > 0) w.riverT--;
  const high = w.riverT > 0 ? w.riverHigh : w.kind === 'thunder' ? PHASES[w.phase].high : w.kind === 'frost' && w.phase >= 2;
  const freeze = w.kind === 'frost' && (w.phase === 2 || (w.phase === 1 && w.t < 10 * TPS)) && !(w.riverT > 0 && w.riverHigh);
  w.ice = Math.max(0, Math.min(1, w.ice + (freeze ? 1 : -1) / (4 * TPS)));
  w.water = Math.max(0, Math.min(1, w.water + (high ? 1 : -1) / (4 * TPS)));
  const now = w.water > 0.5 && w.ice <= 0.5;
  if (now !== w.high) {
    w.high = now;
    sim.nav.rebuild(s);
    sim.events.push({ e: 'water', high: now });
  }

  // De storm trekt over de kaart, om de beurt langs beide kanten.
  if (w.steerT > 0) w.steerT--;
  const dx = w.gx - w.x;
  const dy = w.gy - w.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  const v = (w.steerT > 0 ? 3.6 : 1.5) / TPS;
  if (d > v) {
    w.x += (dx / d) * v;
    w.y += (dy / d) * v;
  } else if (w.steerT === 0) {
    if (w.phase === 1 || w.phase === 2 || rand(s) < 0.5) {
      w.gx = s.w - w.gx + (rand(s) - 0.5) * 10;
      w.gy = s.h - w.gy + (rand(s) - 0.5) * 10;
    } else {
      w.gx = 12 + rand(s) * (s.w - 24);
      w.gy = 12 + rand(s) * (s.h - 24);
    }
    w.gx = Math.max(8, Math.min(s.w - 8, w.gx));
    w.gy = Math.max(8, Math.min(s.h - 8, w.gy));
  }

  regrow(sim);

  // Bliksem, of zand dat fulguriet blootlegt
  const sand = sim.front() === 'sand';
  if (w.intensity > 0.45 && rand(s) < (sand ? 0.03 : 0.055) * w.intensity) {
    // gelijkmatig in de cirkel: trek tot het past
    for (let i = 0; i < 8; i++) {
      const ox = rand(s) * 2 - 1;
      const oy = rand(s) * 2 - 1;
      if (ox * ox + oy * oy > 1) continue;
      const x = w.x + ox * sim.cellRadius();
      const y = w.y + oy * sim.cellRadius();
      if (x > 1 && y > 1 && x < s.w - 1 && y < s.h - 1) {
        if (sand) crystallize(sim, x, y, 200, 1);
        else strike(sim, x, y, -1);
      }
      break;
    }
  }
  if (w.strikes.length) {
    const due = w.strikes.filter((q) => q.t <= s.tick);
    if (due.length) {
      w.strikes = w.strikes.filter((q) => q.t > s.tick);
      for (const q of due) strike(sim, q.x, q.y, q.by);
    }
  }

  // Lading voor weerkrachten
  for (const b of s.buildings)
    if (b.type === 'weather' && b.build === 0 && b.hp > 0 && !sim.lowPower(b.owner)) {
      const storm = sim.inStorm(b.tx + 1, b.ty + 1);
      sim.addCharge(s.players[b.owner], (storm ? 1.4 : 0.55) / TPS);
    }
}

/** Richt de storm op een plek aan de voorkant van een willekeurige basis. */
function aimAtBase(sim: Sim) {
  const s = sim.s;
  const w = s.weather;
  const alive = s.players.filter((p) => !p.dead);
  if (!alive.length) return;
  const p = alive[Math.floor(rand(s) * alive.length)];
  w.gx = p.sx + (s.w / 2 - p.sx) * 0.22 + (rand(s) - 0.5) * 8;
  w.gy = p.sy + (s.h / 2 - p.sy) * 0.22 + (rand(s) - 0.5) * 8;
}

function regrow(sim: Sim) {
  const s = sim.s;
  for (let k = s.tick % REGROW_TICKS; k < s.res.length; k += REGROW_TICKS) {
    const n = s.res[k];
    if (!n) continue;
    if (n < REGROW_MAX) s.res[k] = Math.min(REGROW_MAX, n + REGROW * (s.weather.kind === 'frost' && s.weather.veil > 0.5 ? FROST_REGROW : 1));
    if (n < 150 || rand(s) > 0.05) continue;
    const to = k + [1, -1, s.w, -s.w][Math.floor(rand(s) * 4)];
    if (to < 0 || to >= s.res.length || s.res[to] || s.tiles[to] > T.SAND || sim.nav.occ[to]) continue;
    let total = 0;
    for (let i = 0; i < s.res.length; i++) total += s.res[i];
    if (total < SPREAD_CAP) s.res[to] = 60;
  }
}

/** Nieuw fulguriet op zand of gras. Iedereen ziet waar het ontstaat. */
function crystallize(sim: Sim, x: number, y: number, base: number, chance: number): boolean {
  const s = sim.s;
  const k = Math.floor(y) * s.w + Math.floor(x);
  if (s.tiles[k] > T.SAND || sim.nav.occ[k] || (chance < 1 && rand(s) >= chance)) return false;
  let total = 0;
  for (let i = 0; i < s.res.length; i++) total += s.res[i];
  if (total >= MAP_CRYSTAL_CAP) return false;
  const add = (i: number, n: number) => {
    if (s.tiles[i] > T.SAND || sim.nav.occ[i]) return;
    s.res[i] = Math.min(MAX_CRYSTAL, s.res[i] + n);
    for (const v of s.vis) if (v[i] === 0) v[i] = 1;
  };
  add(k, base);
  for (const o of [1, -1, s.w, -s.w]) add(k + o, base * 0.5);
  for (const o of [s.w + 1, s.w - 1, 1 - s.w, -1 - s.w]) if (rand(s) < 0.5) add(k + o, base * 0.35);
  return true;
}

const ROD_RANGE = 6.5;

function strike(sim: Sim, x: number, y: number, by: number) {
  const s = sim.s;
  // Bliksemafleiders vangen de inslag op en zetten die om in lading en geld.
  for (const b of s.buildings) {
    if (b.type !== 'rod' || b.build > 0 || b.hp <= 0) continue;
    if (sq(b.tx + 0.5 - x, b.ty + 0.5 - y) > ROD_RANGE * ROD_RANGE) continue;
    if (by >= 0 && !sim.enemy(by, b.owner)) continue;
    const p = s.players[b.owner];
    p.credits += 60;
    if (sim.has(b.owner, 'weather')) sim.addCharge(p, 4);
    sim.events.push({ e: 'strike', x: b.tx + 0.5, y: b.ty + 0.5, rod: true, crystal: false, by });
    return;
  }
  const natural = by < 0;
  const crystal = crystallize(sim, x, y, natural ? 260 : 120, natural ? 0.5 : 1);
  sim.events.push({ e: 'strike', x, y, rod: false, crystal, by });
  if (natural) {
    sim.near(x, y, 1.5, (u) => {
      if (s.players[u.owner].faction === 'rider') return;
      if (u.off >= 0) learn(sim, u.owner, u.off, 'storm', 8);
      sim.hurt(u, u.shield > s.tick ? 15 : 45, -1, 0, -1);
    });
    for (const b of s.buildings) if (b.hp > 0 && sim.distB(b, x, y) < 0.3) sim.hurt(b, s.players[b.owner].faction === 'rider' ? 25 : 60, -1, 0, -1);
  } else sim.blast(x, y, 1.8, 130, by, 0, -1);
}

export function usePower(sim: Sim, p: number, kind: PowerType, x: number, y: number) {
  const s = sim.s;
  const pl = s.players[p];
  if (!Object.hasOwn(POWERS, kind)) return;
  if (!sim.has(p, 'weather') || pl.charge < POWERS[kind].cost) {
    sim.events.push({ e: 'deny', owner: p, why: 'charge' });
    return;
  }
  pl.charge -= POWERS[kind].cost;
  const w = s.weather;
  if (kind === 'steer') {
    w.gx = x;
    w.gy = y;
    w.steerT = 30 * TPS;
    w.steerBy = p;
  } else if (kind === 'bolt') {
    for (let i = 0; i < 6; i++)
      w.strikes.push({
        x: Math.max(1, Math.min(s.w - 1.01, x + (rand(s) - 0.5) * 4)), y: Math.max(1, Math.min(s.h - 1.01, y + (rand(s) - 0.5) * 4)),
        t: s.tick + 18 + i * 4, by: p,
      });
  } else {
    w.riverHigh = !w.high;
    w.riverT = 28 * TPS;
    if (w.riverHigh) sim.events.push({ e: 'flood', secs: 2 });
  }
  sim.events.push({ e: 'power', owner: p, p: kind, x, y });
}

