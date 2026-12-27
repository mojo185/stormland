import { Sim } from '../src/sim/sim';
import { matchCfg } from '../src/sim/state';
import type { Difficulty } from '../src/sim/state';
import { Ai } from '../src/ai/ai';
export function play(seed: number, a: Difficulty, b: Difficulty, max = 24000, fa: any = 'keer', fb: any = 'rider') {
  const sim = Sim.create(matchCfg(seed, [
    { name: 'A', faction: fa, team: 0, ai: a }, { name: 'B', faction: fb, team: 1, ai: b },
  ]));
  const ais = [new Ai(0, a), new Ai(1, b)];
  const ev: Record<string, number> = {};
  while (sim.s.winner < 0 && sim.s.tick < max) {
    sim.step(ais.flatMap((x) => x.think(sim).map((c) => ({ p: x.p, c }))));
    for (const e of sim.events) { const k = e.e === 'report' ? 'r:' + e.key : e.e; ev[k] = (ev[k] || 0) + 1; }
  }
  return { sim, ev };
}
