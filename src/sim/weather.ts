import {
  FLOOD_WARN, MAP_CRYSTAL_CAP, MAX_CRYSTAL, PHASES, POWERS, REGROW, REGROW_MAX, REGROW_TICKS, SPREAD_CAP, STORM_RADIUS, TPS,
} from './rules';
import type { PowerType } from './rules';
import { T, rand } from './mapgen';
import type { Weather } from './state';
import type { Sim } from './sim';
import { sq } from './sim';
import { learn } from './character';

export function initWeather(w: number, h: number): Weather {
  return {
    phase: 0, t: PHASES[0].ticks, x: w / 2, y: h / 2, gx: w / 2, gy: h / 2, intensity: PHASES[0].intensity, water: 0, high: false,
    steerT: 0, steerBy: -1, riverT: 0, riverHigh: false, strikes: [],
  };
}

export function weatherStep(sim: Sim) {
  const s = sim.s;
  const w = s.weather;

  // Fasen
  if (--w.t <= 0) {
    w.phase = (w.phase + 1) % PHASES.length;
    w.t = PHASES[w.phase].ticks;
    sim.events.push({ e: 'phase', phase: w.phase });
    // Elke storm trekt eerst langs de ene en dan langs de andere kant, zodat niemand hem mist.
    if (w.phase === 1 && w.steerT === 0) aimAtBase(sim);
  }
  if (w.phase === 1 && w.t === FLOOD_WARN && !w.high) sim.events.push({ e: 'flood', secs: FLOOD_WARN / TPS });
  const goal = w.steerT > 0 ? Math.max(0.8, PHASES[w.phase].intensity) : PHASES[w.phase].intensity;
  w.intensity += Math.max(-0.012, Math.min(0.012, goal - w.intensity));

  // Water
  if (w.riverT > 0) w.riverT--;
  const high = w.riverT > 0 ? w.riverHigh : PHASES[w.phase].high;
  w.water = Math.max(0, Math.min(1, w.water + (high ? 1 : -1) / (4 * TPS)));
  const now = w.water > 0.5;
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

  // Bliksem
  if (w.intensity > 0.45 && rand(s) < 0.055 * w.intensity) {
    // gelijkmatig in de cirkel: trek tot het past
    for (let i = 0; i < 8; i++) {
      const ox = rand(s) * 2 - 1;
      const oy = rand(s) * 2 - 1;
      if (ox * ox + oy * oy > 1) continue;
      const x = w.x + ox * STORM_RADIUS;
      const y = w.y + oy * STORM_RADIUS;
      if (x > 1 && y > 1 && x < s.w - 1 && y < s.h - 1) strike(sim, x, y, -1);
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
    if (n < REGROW_MAX) s.res[k] = Math.min(REGROW_MAX, n + REGROW);
    if (n < 150 || rand(s) > 0.05) continue;
    const to = k + [1, -1, s.w, -s.w][Math.floor(rand(s) * 4)];
    if (to < 0 || to >= s.res.length || s.res[to] || s.tiles[to] > T.SAND || sim.nav.occ[to]) continue;
    let total = 0;
    for (let i = 0; i < s.res.length; i++) total += s.res[i];
    if (total < SPREAD_CAP) s.res[to] = 60;
  }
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
  const k = Math.floor(y) * s.w + Math.floor(x);
  let crystal = false;
  const natural = by < 0;
  if (s.tiles[k] <= T.SAND && !sim.nav.occ[k] && (!natural || rand(s) < 0.5)) {
    let total = 0;
    for (let i = 0; i < s.res.length; i++) total += s.res[i];
    if (total < MAP_CRYSTAL_CAP) {
      crystal = true;
      const add = (i: number, n: number) => {
        if (s.tiles[i] > T.SAND || sim.nav.occ[i]) return;
        s.res[i] = Math.min(MAX_CRYSTAL, s.res[i] + n);
        // Een inslag zie je van ver: iedereen weet waar het nieuwe veld ligt.
        for (const v of s.vis) if (v[i] === 0) v[i] = 1;
      };
      const base = natural ? 260 : 120;
      add(k, base);
      for (const o of [1, -1, s.w, -s.w]) add(k + o, base * 0.5);
      for (const o of [s.w + 1, s.w - 1, 1 - s.w, -1 - s.w]) if (rand(s) < 0.5) add(k + o, base * 0.35);
    }
  }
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

