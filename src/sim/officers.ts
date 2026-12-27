// "Levend Front": officieren die een opdracht zelfstandig uitvoeren.
// Karakter bepaalt hoe: dapper drukt door, bedachtzaam spaart troepen en mijdt storm, sluw is snel en ontwijkt.

import { BUILDINGS, TPS, UNITS } from './rules';
import type { Trait } from './rules';
import type { Building, Officer, OfficerMode, Unit } from './state';
import type { Sim } from './sim';
import { sq } from './sim';
import { ABILITY_LEVEL, hidden, learn, moral, useAbility } from './character';

const STYLE: Record<Trait, { retreat: number; leash: number; odds: number }> = {
  bold: { retreat: 0.2, leash: 13, odds: 0.45 },
  careful: { retreat: 0.5, leash: 8, odds: 1.0 },
  cunning: { retreat: 0.38, leash: 10, odds: 0.75 },
};
const BUSY = 0;
const GATHER = 1;
const RETREAT = 2;
const WAIT = 3;
const THERE = 4;

export function giveOrder(sim: Sim, p: number, o: number, m: OfficerMode, x: number, y: number) {
  const of = sim.s.players[p].officers[o];
  of.mode = m;
  of.x = x;
  of.y = y;
  of.since = sim.s.tick;
  of.st = m === 'attack' ? GATHER : BUSY;
  for (const u of sim.s.units) if (u.owner === p && u.off === o) {
    u.manual = 0;
    if (m === 'free') sim.idle(u);
  }
  if (!of.unit || m === 'free') return;
  if (m === 'attack' && !sim.s.units.some((u) => u.owner === p && u.off === o && u.type !== 'officer')) {
    sim.report(p, o, 'troops');
    return;
  }
  sim.report(p, o, m === 'attack' ? 'gather' : m);
}

export function officersStep(sim: Sim) {
  const s = sim.s;
  s.players.forEach((p, pi) => {
    if (p.dead) return;
    p.officers.forEach((of, oi) => {
      if (!of.unit) {
        if (s.tick >= of.respawn && sim.spawnOfficer(pi, oi)) {
          if (of.st === RETREAT) of.st = BUSY;
          sim.report(pi, oi, of.grudge >= 0 ? 'grudge' : 'back');
        }
        return;
      }
      // Moreel zakt of stijgt langzaam terug naar het midden.
      of.morale += (50 - of.morale) * 0.004;
      if (of.mode !== 'free') think(sim, pi, oi, of);
    });
  });
}

/** Gevechtswaarde rond een punt, voor de afweging "kan ik dit aan?" */
function strength(sim: Sim, team: number, x: number, y: number, r: number): { foe: number; harv: number } {
  let foe = 0;
  let harv = 0;
  sim.near(x, y, r, (u) => {
    if (sim.team(u.owner) === team || !sim.sees(team, u.x, u.y)) return;
    if (hidden(sim, u, 9)) return;
    if (UNITS[u.type].weapon) foe += UNITS[u.type].cost * (u.hp / u.max);
    else if (u.type === 'harv') harv++;
  });
  for (const b of sim.s.buildings) if (BUILDINGS[b.type].weapon && b.build === 0 && sim.team(b.owner) !== team && b.seen & (1 << team) && sim.distB(b, x, y) < r) foe += BUILDINGS[b.type].cost * 1.4 * (b.hp / b.max);
  return { foe, harv };
}

function think(sim: Sim, pi: number, oi: number, of: Officer) {
  const s = sim.s;
  const p = s.players[pi];
  const style = STYLE[of.trait];
  const lead = sim.unit(of.unit);
  if (!lead) return;
  const men: Unit[] = [];
  let hp = 0;
  let max = 0;
  let worth = 0;
  let cx = 0;
  let cy = 0;
  for (const u of s.units) {
    if (u.owner !== pi || u.off !== oi || u.manual > s.tick) continue;
    men.push(u);
    hp += u.hp;
    max += u.max;
    worth += UNITS[u.type].cost * (u.hp / u.max);
    cx += u.x;
    cy += u.y;
  }
  if (!men.length) return;
  cx /= men.length;
  cy /= men.length;
  const ratio = hp / max;
  const go = (x: number, y: number, attack: boolean, slack = 3) => {
    // Alleen wie nog niet onderweg is krijgt een nieuw bevel: rustig lopen, geen gezenuwpees.
    const list = men.filter((u) => sq(u.gx - x, u.gy - y) > slack * slack * 4 || (u.order === 'idle' && sq(u.x - x, u.y - y) > slack * slack * 4));
    if (list.length) sim.sendGroup(list, x, y, attack);
  };
  const set = (st: number) => {
    of.st = st;
    of.since = s.tick;
  };

  const threat = strength(sim, p.team, cx, cy, 9);

  if (sim.inStorm(cx, cy)) learn(sim, pi, oi, 'storm', 1);
  if (of.lvl >= ABILITY_LEVEL && s.tick >= of.abReady && threat.foe > 0 && men.length > 3) {
    // Elk karakter kiest een eigen moment.
    const close = strength(sim, p.team, cx, cy, 7).foe;
    const go =
      of.trait === 'bold' ? of.st !== RETREAT && close > worth * 0.12
      : of.trait === 'careful' ? close > worth * 0.2 && ratio < 0.97
      : of.st === RETREAT || (threat.foe > worth * 0.25 && ratio < 0.92);
    if (go) useAbility(sim, pi, oi);
  }

  // Terugtrekken en herstellen
  if (of.st === RETREAT) {
    go(p.sx, p.sy, false, 3);
    const home = sq(cx - p.sx, cy - p.sy) < 100;
    if ((home && ratio > 0.85) || (home && s.tick - of.since > 60 * TPS)) {
      set(of.mode === 'attack' ? GATHER : BUSY);
      learn(sim, pi, oi, 'ghost', 1);
      moral(sim, pi, oi, 48 - Math.min(48, of.morale));
      sim.report(pi, oi, 'ready');
    }
    return;
  }
  const atHome = sq(cx - p.sx, cy - p.sy) < 196;
  if (!atHome && threat.foe > 0 && ratio < style.retreat + (50 - of.morale) / 300 && worth * (1 / style.odds) < threat.foe * 1.6) {
    set(RETREAT);
    sim.report(pi, oi, 'retreat');
    go(p.sx, p.sy, false, 0);
    return;
  }

  if (of.mode === 'attack') {
    const d2 = sq(cx - of.x, cy - of.y);
    if (of.st === GATHER) {
      // Verzamel rond de officier, zodat de groep niet in losse druppels aankomt.
      const loose = men.filter((u) => sq(u.x - lead.x, u.y - lead.y) > 49).length;
      if (loose > men.length * 0.25 && s.tick - of.since < 20 * TPS) {
        for (const u of men) if (u !== lead && sq(u.x - lead.x, u.y - lead.y) > 30 && u.order === 'idle') sim.sendGroup([u], lead.x, lead.y, true);
        return;
      }
      set(BUSY);
      sim.report(pi, oi, 'advance');
    }
    const w = s.weather;
    const stormAhead = p.faction === 'keer' && w.intensity > 0.7 && sq(of.x - w.x, of.y - w.y) < 100 && d2 > 200;
    if (of.trait === 'careful' && stormAhead && threat.foe === 0) {
      if (of.st !== WAIT) {
        set(WAIT);
        sim.report(pi, oi, 'storm');
        for (const u of men) sim.idle(u);
      }
      if (s.tick - of.since < 40 * TPS) return;
    } else if (of.st === WAIT) set(BUSY);

    if (d2 > 36) {
      if (of.st === THERE) set(BUSY);
      if (of.st === WAIT) return;
      // Tempo van de traagste: wie ver vooruit is wacht even.
      for (const u of men)
        if (u.order === 'amove' && !u.target && sq(u.x - cx, u.y - cy) > 80 && sq(u.x - of.x, u.y - of.y) < d2 && s.tick - of.since < 90 * TPS) sim.idle(u);
        else if (u.order === 'idle' && !u.target && sq(u.x - cx, u.y - cy) < 50) sim.sendGroup([u], of.x + ((u.id % 5) - 2), of.y + ((u.id % 7) - 3) * 0.7, true);
      go(of.x, of.y, true, 4);
      return;
    }
    if (of.st !== THERE) {
      set(THERE);
      sim.report(pi, oi, 'arrived');
    }
    // Ter plaatse: ruim gebouwen in de buurt op.
    const b = nearestSeen(sim, p.team, of.x, of.y, 15);
    if (b) {
      const bx = b.tx + b.size / 2;
      const by = b.ty + b.size / 2;
      for (const u of men)
        if (UNITS[u.type].weapon && u.order === 'idle' && !u.target) {
          u.order = 'attack';
          u.target = b.id;
        } else if (!UNITS[u.type].weapon && u.order === 'idle' && sq(u.x - bx, u.y - by) > 36) sim.sendGroup([u], cx, cy, false);
    } else go(of.x, of.y, true, 4);
    return;
  }

  if (of.mode === 'hold') {
    const d2 = sq(cx - of.x, cy - of.y);
    if (d2 < 16 && of.st !== THERE) {
      set(THERE);
      sim.report(pi, oi, 'arrived');
    }
    // Vijand binnen het bereik van de stelling? Samen erop af, maar niet verder dan de lijn.
    const foe = nearestFoe(sim, p.team, of.x, of.y, style.leash);
    if (foe) {
      for (const u of men) if (!u.target && UNITS[u.type].weapon) {
        u.order = 'amove';
        u.gx = foe.x;
        u.gy = foe.y;
      }
    } else go(of.x, of.y, sq(cx - of.x, cy - of.y) < 400, 3);
    return;
  }

  if (of.mode === 'guard') {
    let gx = p.sx;
    let gy = p.sy;
    if (s.tick - p.alert < 12 * TPS && sq(p.ax - p.sx, p.ay - p.sy) < 1600) {
      gx = p.ax;
      gy = p.ay;
      if (of.st !== THERE) {
        set(THERE);
        sim.report(pi, oi, 'contact');
      }
      const foe = nearestFoe(sim, p.team, gx, gy, 11);
      if (foe) {
        gx = foe.x;
        gy = foe.y;
      }
      go(gx, gy, true, 2);
      return;
    }
    if (of.st === THERE) set(BUSY);
    // Rustig: tussen basis en oogsters in.
    let n = 0;
    let hx = 0;
    let hy = 0;
    for (const u of s.units) if (u.owner === pi && u.type === 'harv') {
      n++;
      hx += u.x;
      hy += u.y;
    }
    if (n) {
      gx = p.sx * 0.4 + (hx / n) * 0.6;
      gy = p.sy * 0.4 + (hy / n) * 0.6;
    }
    // naar de voorkant van de basis
    const mx = s.w / 2 - p.sx;
    const my = s.h / 2 - p.sy;
    const l = Math.sqrt(mx * mx + my * my) || 1;
    go(gx + (mx / l) * 4, gy + (my / l) * 4, true, 4);
    return;
  }

  if (of.mode === 'raid') {
    // Jaag op oogsters; ontwijk een overmacht.
    if (!atHome && threat.foe > worth * (1.4 / style.odds) && s.tick - of.since > 8 * TPS) {
      set(RETREAT);
      sim.report(pi, oi, 'retreat');
      go(p.sx, p.sy, false, 0);
      return;
    }
    let best: Unit | undefined;
    let bd = 1e9;
    for (const u of s.units) {
      if (u.type !== 'harv' || sim.team(u.owner) === p.team || !sim.sees(p.team, u.x, u.y)) continue;
      const d = sq(u.x - cx, u.y - cy);
      if (d < bd) {
        bd = d;
        best = u;
      }
    }
    if (best) {
      for (const u of men)
        if (UNITS[u.type].weapon) {
          u.order = 'attack';
          u.target = best.id;
        } else if (sq(u.x - best.x, u.y - best.y) > 20) sim.sendGroup([u], best.x, best.y, false);
      return;
    }
    if (of.st !== THERE && sq(cx - of.x, cy - of.y) < 25) set(THERE);
    if (of.st === THERE) {
      // Zoekpatroon langs kristalvelden op de vijandelijke helft.
      const k = richest(sim, pi, Math.floor(s.tick / (12 * TPS)));
      if (k >= 0) {
        of.x = (k % s.w) + 0.5;
        of.y = Math.floor(k / s.w) + 0.5;
        set(BUSY);
      }
    }
    go(of.x, of.y, true, 3);
  }
}

function nearestSeen(sim: Sim, team: number, x: number, y: number, r: number): Building | undefined {
  let best: Building | undefined;
  let bd = r;
  for (const b of sim.s.buildings) {
    if (sim.team(b.owner) === team || !(b.seen & (1 << team))) continue;
    const d = sim.distB(b, x, y) - (BUILDINGS[b.type].weapon ? 5 : 0);
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return best;
}
function nearestFoe(sim: Sim, team: number, x: number, y: number, r: number): Unit | undefined {
  let best: Unit | undefined;
  let bd = 1e9;
  sim.near(x, y, r, (u, d) => {
    if (sim.team(u.owner) !== team && d < bd && sim.sees(team, u.x, u.y) && !hidden(sim, u, 9)) {
      bd = d;
      best = u;
    }
  });
  return best;
}
function richest(sim: Sim, pi: number, turn: number): number {
  const s = sim.s;
  const p = s.players[pi];
  const spots: number[] = [];
  for (let k = 0; k < s.res.length; k++) {
    if (s.res[k] < 150) continue;
    const x = k % s.w;
    const y = Math.floor(k / s.w);
    if (sq(x - p.sx, y - p.sy) < 1400) continue;
    if (spots.every((q) => sq((q % s.w) - x, Math.floor(q / s.w) - y) > 64)) spots.push(k);
  }
  return spots.length ? spots[turn % spots.length] : -1;
}
