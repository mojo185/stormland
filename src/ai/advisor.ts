// Officieren die zelf een plan voorstellen. Kijkt alleen naar wat de speler ook kan zien, en doet
// niets zonder toestemming: het voorstel wordt pas een gewone opdracht als de speler ja zegt.

import { BUILDINGS, TPS, UNITS } from '../sim/rules';
import type { Trait } from '../sim/rules';
import { makeRiver } from '../sim/mapgen';
import type { OfficerMode } from '../sim/state';
import type { Sim } from '../sim/sim';
import { sq } from '../sim/sim';

export type Plan = 'ambush' | 'raid' | 'attack' | 'guard' | 'hold';
export interface Proposal {
  o: number;
  plan: Plan;
  mode: OfficerMode;
  x: number;
  y: number;
}
/** Waar elk karakter het eerst aan denkt. */
const TASTE: Record<Trait, Plan[]> = {
  bold: ['guard', 'ambush', 'attack', 'raid'],
  careful: ['guard', 'hold', 'attack'],
  cunning: ['ambush', 'raid', 'guard', 'hold', 'attack'],
};

export function propose(sim: Sim, me: number, skip: (o: number, p: Plan) => boolean): Proposal | null {
  const s = sim.s;
  const p = s.players[me];
  if (p.dead || s.winner >= 0) return null;
  for (let o = 0; o < p.officers.length; o++) {
    const of = p.officers[o];
    const lead = sim.unit(of.unit);
    // Wie al een opdracht uitvoert, laat je met rust.
    if (!lead || (of.mode !== 'free' && of.mode !== 'guard')) continue;
    const men = s.units.filter((u) => u.owner === me && u.off === o && UNITS[u.type].weapon);
    if (men.length < 4) continue;
    const worth = men.reduce((n, u) => n + UNITS[u.type].cost * (u.hp / u.max), 0);
    const foes = (x: number, y: number, r: number) => {
      let n = 0;
      sim.near(x, y, r, (u) => {
        if (sim.enemy(u.owner, me) && UNITS[u.type].weapon && sim.sees(p.team, u.x, u.y)) n += UNITS[u.type].cost;
      });
      for (const b of s.buildings) if (BUILDINGS[b.type].weapon && sim.enemy(b.owner, me) && b.seen & (1 << p.team) && sim.distB(b, x, y) < r) n += BUILDINGS[b.type].cost * 1.4;
      return n;
    };
    for (const plan of TASTE[of.trait]) {
      if (skip(o, plan)) continue;
      if (plan === 'guard' && of.mode !== 'guard' && s.tick - p.alert < 6 * TPS && sq(p.ax - lead.x, p.ay - lead.y) > 200) return { o, plan, mode: 'guard', x: p.sx, y: p.sy };
      if (plan === 'raid') {
        const h = s.units.find((u) => u.type === 'harv' && sim.enemy(u.owner, me) && sim.sees(p.team, u.x, u.y) && foes(u.x, u.y, 8) < worth * 0.4);
        if (h) return { o, plan, mode: 'raid', x: h.x, y: h.y };
      }
      if (plan === 'hold' && s.weather.kind === 'thunder' && s.weather.phase === 1 && worth > 900) {
        const river = makeRiver(s.seed, s.map);
        const at = river.bridges.sort((a, b) => sq(a.x - p.sx, a.y - p.sy) - sq(b.x - p.sx, b.y - p.sy))[0];
        // net aan onze kant van de brug
        const dx = p.sx - at.x;
        const dy = p.sy - at.y;
        const l = Math.sqrt(dx * dx + dy * dy) || 1;
        return { o, plan, mode: 'hold', x: at.x + (dx / l) * 6, y: at.y + (dy / l) * 6 };
      }
      // In de mist kun je een sterkere vijand verrassen, als er nog tijd genoeg is.
      const mist = s.weather.kind === 'fog' && s.weather.phase === 2 && s.weather.t > 35 * TPS;
      if ((plan === 'ambush' && mist && worth > 1500) || (plan === 'attack' && worth > (of.trait === 'bold' ? 2200 : 3200))) {
        let best: { x: number; y: number } | null = null;
        let bw = worth * (plan === 'ambush' ? 1.1 : of.trait === 'bold' ? 0.9 : 0.6);
        for (const b of s.buildings) {
          if (!sim.enemy(b.owner, me) || !(b.seen & (1 << p.team)) || BUILDINGS[b.type].weapon || b.type === 'rod') continue;
          const w = foes(b.tx + 1, b.ty + 1, 9);
          if (w < bw) {
            bw = w;
            best = { x: b.tx + b.size / 2, y: b.ty + b.size / 2 };
          }
        }
        if (best) return { o, plan, mode: 'attack', ...best };
      }
    }
  }
  return null;
}
