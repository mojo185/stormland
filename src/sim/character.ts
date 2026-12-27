// Karakter van officieren: wat ze leren, hun moreel, hun vetes en hun eigen vaardigheid.
// Een officier wordt gevormd door hoe je hem inzet, niet door een keuzemenu.

import { TPS, UNITS } from './rules';
import type { Trait } from './rules';
import type { Building, Officer, Unit } from './state';
import type { Sim } from './sim';

export type Lesson = 'storm' | 'river' | 'armor' | 'crowd' | 'siege' | 'wall' | 'ghost' | 'thief';
/** Hoeveel ervaring nodig is voor elke les. */
export const LESSONS: Record<Lesson, number> = {
  storm: 45, // seconden in de storm; een inslag telt voor 8
  river: 20, // ticks in de vloed
  armor: 7, // uitgeschakelde voertuigen
  crowd: 14, // uitgeschakelde infanterie
  siege: 3, // vernietigde gebouwen
  wall: 1400, // opgevangen schade tijdens verdedigen
  ghost: 1, // geslaagde terugtochten
  thief: 3, // uitgeschakelde oogsters
};
export const MAX_LESSONS = 3;

export const ABILITY: Record<Trait, { ticks: number; cool: number }> = {
  bold: { ticks: 8 * TPS, cool: 70 * TPS }, // stormloop: sneller en harder
  careful: { ticks: 12 * TPS, cool: 75 * TPS }, // ingraven: veel minder schade
  cunning: { ticks: 9 * TPS, cool: 75 * TPS }, // rookgordijn: niet te raken van afstand
};
export const ABILITY_LEVEL = 1;

export const officerKey = (owner: number, off: number) => owner * 8 + off;
export const knows = (o: Officer, l: Lesson) => o.lessons.includes(l);
export const active = (sim: Sim, o: Officer) => o.unit > 0 && o.abUntil > sim.s.tick;

export function learn(sim: Sim, owner: number, off: number, l: Lesson, n: number) {
  const o = sim.s.players[owner].officers[off];
  if (!o?.unit || knows(o, l) || o.lessons.length >= MAX_LESSONS) return;
  const v = (o.prog[l] ?? 0) + n;
  o.prog[l] = v;
  if (v < LESSONS[l]) return;
  o.lessons.push(l);
  sim.events.push({ e: 'lesson', owner, o: off, l });
}

export function moral(sim: Sim, owner: number, off: number, n: number) {
  const o = sim.s.players[owner].officers[off];
  if (!o) return;
  const was = o.morale;
  o.morale = Math.max(0, Math.min(100, was + n));
  if (was < 75 && o.morale >= 75) sim.report(owner, off, 'eager');
  else if (was > 25 && o.morale <= 25 && o.unit) sim.report(owner, off, 'shaken');
}

/** Vermenigvuldiger op schade die troepen van deze officier uitdelen. */
export function attackBonus(sim: Sim, o: Officer, target: Unit | Building): number {
  let m = 1 + 0.04 * o.lvl + (o.trait === 'bold' ? 0.12 : 0) + (o.morale - 50) * 0.0018;
  if (o.trait === 'bold' && active(sim, o)) m += 0.3;
  if ('build' in target) return knows(o, 'siege') ? m + 0.2 : m;
  const inf = UNITS[target.type].armor === 'inf';
  if (knows(o, inf ? 'crowd' : 'armor')) m += 0.15;
  if (o.grudge >= 0 && target.off >= 0 && o.grudge === officerKey(target.owner, target.off)) m += 0.15;
  return m;
}
/** Vermenigvuldiger op schade die troepen van deze officier oplopen. */
export function defenceBonus(sim: Sim, o: Officer, natural: boolean): number {
  let m = 1 - 0.03 * o.lvl - (o.trait === 'careful' ? 0.12 : 0);
  if (o.trait === 'careful' && active(sim, o)) m *= 0.55;
  if (knows(o, 'wall') && (o.mode === 'hold' || o.mode === 'guard')) m *= 0.86;
  if (natural && knows(o, 'storm')) m *= 0.4;
  return m;
}
export function speedBonus(sim: Sim, o: Officer): number {
  let m = o.trait === 'cunning' ? 1.12 : 1;
  if (o.trait === 'bold' && active(sim, o)) m *= 1.4;
  if (o.st === 2 && knows(o, 'ghost')) m *= 1.2;
  if (o.mode === 'raid' && knows(o, 'thief')) m *= 1.15;
  return m;
}
/** In een rookgordijn ziet de vijand je pas van heel dichtbij. */
export function hidden(sim: Sim, u: Unit, dist: number): boolean {
  if (u.off < 0 || dist < 2.6) return false;
  const o = sim.s.players[u.owner].officers[u.off];
  return !!o && o.trait === 'cunning' && active(sim, o);
}

export function useAbility(sim: Sim, owner: number, off: number): boolean {
  const o = sim.s.players[owner].officers[off];
  if (!o?.unit || o.lvl < ABILITY_LEVEL || sim.s.tick < o.abReady) return false;
  const lead = sim.unit(o.unit);
  if (!lead) return false;
  o.abUntil = sim.s.tick + ABILITY[o.trait].ticks;
  o.abReady = sim.s.tick + ABILITY[o.trait].cool;
  sim.events.push({ e: 'ability', owner, o: off, x: lead.x, y: lead.y });
  return true;
}
