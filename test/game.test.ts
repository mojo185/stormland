import { describe, expect, it } from 'vitest';
import { Sim } from '../src/sim/sim';
import { hash, matchCfg, restore, snapshot } from '../src/sim/state';
import type { PlayerCmd } from '../src/sim/state';
import { T, generateMap } from '../src/sim/mapgen';
import { Nav } from '../src/sim/nav';
import { PHASES, UNITS } from '../src/sim/rules';
import { Ai } from '../src/ai/ai';
import { MemoryHub } from '../src/net/transport';
import { Lobby } from '../src/net/lobby';
import { cleanCmd } from '../src/net/match';
import type { Match } from '../src/net/match';
import { play } from './play';

const cfg = (seed: number) => matchCfg(seed, [
  { name: 'A', faction: 'keer', team: 0 }, { name: 'B', faction: 'rider', team: 1 },
]);
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('kaart', () => {
  it('is symmetrisch en altijd bereikbaar bij hoog water', () => {
    for (let seed = 1; seed <= 60; seed++)
      for (const side of [1, 2]) {
        const m = generateMap(seed * 7919, side);
        for (let i = 0; i < m.tiles.length; i++) {
          expect(m.res[i]).toBe(m.res[m.res.length - 1 - i]);
        }
        const s = Sim.create(cfg(seed)).s;
        s.tiles = m.tiles;
        s.buildings = [];
        s.weather.high = true;
        const nav = new Nav(s);
        const f = nav.flow(nav.nearest(m.starts[0][0].x, m.starts[0][0].y, false), false);
        for (const p of m.starts.flat()) expect(f[nav.nearest(p.x, p.y, false)]).toBeLessThan(65535);
        expect(m.tiles.includes(T.BRIDGE)).toBe(true);
      }
  });
});

describe('spelkern', () => {
  it('zelfde opdrachten geven exact dezelfde partij', () => {
    const a = play(5, 'hard', 'normal', 4000).sim;
    const b = play(5, 'hard', 'normal', 4000).sim;
    expect(hash(a.s)).toBe(hash(b.s));
    expect(snapshot(a.s)).toBe(snapshot(b.s));
  });

  it('gaat na een momentopname identiek verder', () => {
    const { sim } = play(9, 'normal', 'normal', 3000);
    const copy = new Sim(restore(snapshot(sim.s)));
    const ai = [new Ai(0, 'normal'), new Ai(1, 'normal')];
    for (let i = 0; i < 1500; i++) {
      const c: PlayerCmd[] = ai.flatMap((x) => x.think(sim).map((q) => ({ p: x.p, c: q })));
      sim.step(c);
      copy.step(c);
    }
    expect(snapshot(copy.s)).toBe(snapshot(sim.s));
  });

  it('bouwt, oogst en traint', () => {
    const { sim, ev } = play(3, 'normal', 'normal', 2500);
    expect(ev.built).toBeGreaterThan(5);
    expect(ev.made).toBeGreaterThan(5);
    expect(sim.s.players[0].stats.mined).toBeGreaterThan(1000);
  });

  it('rivier is droog begaanbaar en loopt vol met de storm', () => {
    const sim = Sim.create(cfg(4));
    const k = sim.s.tiles.indexOf(T.RIVER);
    const x = k % sim.s.w;
    const y = Math.floor(k / sim.s.w);
    expect(sim.nav.blocked(x, y, false)).toBe(false);
    const until = PHASES[0].ticks + PHASES[1].ticks + 60;
    const u = sim.addUnit(0, 'tank', x + 0.5, y + 0.5);
    for (let i = 0; i < until; i++) sim.step([]);
    expect(sim.nav.blocked(x, y, false)).toBe(true);
    expect(sim.nav.blocked(x, y, true)).toBe(false);
    expect(u.hp).toBeLessThan(u.max);
  });

  it('elke storm trekt langs beide bases', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const sim = Sim.create(cfg(seed * 31));
      const w = sim.s.weather;
      const near = [99, 99];
      while (sim.s.tick < 1950) {
        sim.step([]);
        if (w.intensity > 0.45) sim.s.players.forEach((p, i) => (near[i] = Math.min(near[i], Math.hypot(w.x - p.sx, w.y - p.sy))));
      }
      expect(Math.max(...near)).toBeLessThan(24);
    }
  });

  it('kristalvelden groeien aan en een inslag is overal bekend', () => {
    const sim = Sim.create(cfg(8));
    sim.s.units = [];
    const before = sim.s.res.reduce((a, b) => a + b, 0);
    for (let i = 0; i < 1900; i++) sim.step([]);
    expect(sim.s.res.reduce((a, b) => a + b, 0)).toBeGreaterThan(before + 2000);
  });

  it('officier valt zelfstandig aan', () => {
    const sim = Sim.create(cfg(6));
    const foe = sim.s.players[1];
    for (let i = 0; i < 12; i++) sim.addUnit(0, 'tank', 14 + (i % 4), 66 + Math.floor(i / 4), 0);
    sim.step([{ p: 0, c: { k: 'officer', o: 0, m: 'attack', x: foe.sx, y: foe.sy } }]);
    const seen = new Set<string>();
    for (let i = 0; i < 6000 && sim.s.winner < 0; i++) {
      sim.step([]);
      for (const e of sim.events) if (e.e === 'report') seen.add(e.key);
    }
    expect(seen.has('advance')).toBe(true);
    expect(seen.has('arrived')).toBe(true);
    expect(sim.s.winner).toBe(0);
  });

  it('weigert opdrachten voor andermans spullen en onzin', () => {
    const sim = Sim.create(cfg(7));
    const foe = sim.s.units.find((u) => u.owner === 1 && u.type === 'buggy')!;
    const own = sim.s.units.find((u) => u.owner === 0 && u.type === 'buggy')!;
    const before = [foe.gx, foe.gy];
    sim.step([
      { p: 0, c: { k: 'move', u: [foe.id], x: 1, y: 1 } },
      { p: 0, c: { k: 'train', u: 'constructor' as never } },
      { p: 0, c: { k: 'build', b: 'hq', x: 20, y: 60 } },
      { p: 0, c: { k: 'power', p: 'toString' as never, x: 1, y: 1 } },
      { p: 7, c: { k: 'resign' } },
      { p: 0, c: { k: 'move', u: [own.id], x: NaN, y: 1 } },
    ]);
    expect([foe.gx, foe.gy]).toEqual(before);
    expect(own.order).toBe('idle');
    expect(cleanCmd({ k: 'move', u: [1, 'x', {}], x: 1, y: 2 })).toEqual({ k: 'move', u: [1], x: 1, y: 2 });
    expect(cleanCmd({ k: 'move', u: [1], x: { a: 1 } })).toBeNull();
    expect(cleanCmd({ k: 'recruit', o: 0.5 })).toBeNull();
    expect(Object.values(UNITS).every((u) => u.cost > 0)).toBe(true);
  });
});

describe('multiplayer', () => {
  async function pair() {
    const hub = new MemoryHub();
    const host = new Lobby(hub.join('h'), true, { name: 'Host', faction: 'keer' });
    const guest = new Lobby(hub.join('g'), false, { name: 'Gast', faction: 'rider' });
    await flush();
    return { host, guest };
  }
  async function run(a: Match, b: Match, ms: number, t0 = 1) {
    for (let t = t0; t < t0 + ms; t += 50) {
      a.update(t);
      await flush();
      b.update(t);
      await flush();
    }
  }

  it('host en gast blijven gelijk, met opdrachten van beide kanten', async () => {
    const { host, guest } = await pair();
    expect(guest.slots.map((s) => s.kind)).toEqual(['human', 'closed', 'human', 'closed']);
    host.start(42);
    await flush();
    const a = host.match!;
    const b = guest.match!;
    a.issue({ k: 'build', b: 'turbine', x: 10, y: 70 });
    b.issue({ k: 'move', u: b.sim.s.units.filter((u) => u.owner === 1).map((u) => u.id), x: 44, y: 44, a: 1 });
    await run(a, b, 20000);
    expect(a.sim.s.tick).toBeGreaterThan(190);
    expect(Math.abs(a.sim.s.tick - b.sim.s.tick)).toBeLessThan(3);
    while (b.sim.s.tick < a.sim.s.tick) await run(a, b, 50, 1e6);
    expect(a.sim.s.units.find((u) => u.owner === 1 && u.type === 'rifle')!.y).toBeGreaterThan(20);
    expect(a.sim.s.buildings.length).toBe(b.sim.s.buildings.length);
  });

  it('herstelt een afwijking met een momentopname', async () => {
    const { host, guest } = await pair();
    host.start(43);
    await flush();
    const a = host.match!;
    const b = guest.match!;
    let fixed = 0;
    b.onNotice = (k) => { if (k === 'resync') fixed++; };
    await run(a, b, 3000);
    b.sim.s.players[0].credits += 1;
    await run(a, b, 12000, 3001);
    expect(fixed).toBe(1);
    expect(b.sim.s.players[0].credits).toBe(a.sim.s.players[0].credits);
  });

  it('speelt door als iemand wegvalt', async () => {
    const { host, guest } = await pair();
    host.start(44);
    await flush();
    const a = host.match!;
    const b = guest.match!;
    await run(a, b, 2000);
    host.close();
    await flush();
    expect(b.link.role).toBe('local');
    const t = b.sim.s.tick;
    for (let i = 0; i < 100; i++) b.update(3000 + i * 100);
    expect(b.sim.s.tick).toBeGreaterThan(t + 90);
    expect(b.sim.s.buildings.filter((q) => q.owner === 0).length).toBeGreaterThan(1);
  });

  it('samen tegen de computer', async () => {
    const { host, guest } = await pair();
    host.preset(true);
    await flush();
    expect(guest.slots.filter((s) => s.team === 0 && s.kind === 'human').length).toBe(2);
    host.start(45);
    await flush();
    await run(host.match!, guest.match!, 5000);
    expect(host.match!.sim.s.players.length).toBe(4);
    expect(host.match!.sim.s.players.filter((p) => p.team === 1).length).toBe(2);
  });
});
