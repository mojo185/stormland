// Verloop van één partij. De relay verdeelt per tick een "frame" met alle opdrachten; iedereen
// (ook de host) voert exact die frames uit. Zo gaan er alleen opdrachten over de lijn, geen legers.
// De relay weet niets van beeld of browser en kan later ongewijzigd op een server draaien.

import { Sim } from '../sim/sim';
import { hash, restore, snapshot } from '../sim/state';
import type { Cmd, MatchCfg, PlayerCmd, SimEvent } from '../sim/state';
import { TPS } from '../sim/rules';
import { Ai } from '../ai/ai';
import type { Transport } from './transport';

export const TICK_MS = 1000 / TPS;
const HASH_EVERY = 50;

export class Relay {
  n = 0;
  private pending: PlayerCmd[] = [];
  submit(p: number, cmds: unknown) {
    if (!Array.isArray(cmds)) return;
    for (const raw of cmds.slice(0, 50)) {
      const c = cleanCmd(raw);
      if (c && this.pending.length < 400) this.pending.push({ p, c });
    }
  }
  next(): { n: number; c: PlayerCmd[] } {
    const c = this.pending;
    this.pending = [];
    return { n: ++this.n, c };
  }
}

const STR = new Set(['k', 'b', 'm', 'p', 'trait', 'u']);
/** Laat alleen eenvoudige, eindige waarden door: een tegenspeler kan van alles sturen. */
export function cleanCmd(raw: unknown): Cmd | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw).slice(0, 8)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'string' && STR.has(k) && v.length < 16) out[k] = v;
    else if (k === 'u' && Array.isArray(v)) out[k] = v.filter((x) => Number.isInteger(x)).slice(0, 200);
    else return null;
  }
  if ('o' in out && !Number.isInteger(out.o)) return null;
  return typeof out.k === 'string' ? (out as unknown as Cmd) : null;
}

export interface MatchLink {
  role: 'local' | 'host' | 'guest';
  net?: Transport;
  /** host: verbinding per spelersnummer */
  peers?: Map<string, number>;
  /** gast: verbinding van de host */
  host?: string;
}

export class Match {
  sim: Sim;
  paused = false;
  speed = 1;
  onEvents: (e: SimEvent[]) => void = () => {};
  onNotice: (kind: 'left' | 'hostleft' | 'resync', p?: number) => void = () => {};
  /** ms sinds de laatste tick, voor vloeiend beeld tussen ticks */
  private acc = 0;
  private relayAcc = 0;
  private last = 0;
  private relay: Relay | null;
  private ais: Ai[] = [];
  private frames = new Map<number, PlayerCmd[]>();
  private outbox: Cmd[] = [];
  private hashes = new Map<number, number>();
  private lastSnap = -9999;

  constructor(readonly cfg: MatchCfg, readonly me: number, readonly link: MatchLink) {
    this.sim = Sim.create(cfg);
    this.relay = link.role === 'guest' ? null : new Relay();
    if (this.relay) cfg.players.forEach((p, i) => p.ai && this.ais.push(new Ai(i, p.ai)));
  }

  get online() {
    return this.link.role !== 'local';
  }
  /** 0..1 tussen de vorige en de huidige tick */
  get alpha() {
    return Math.min(1, this.acc / TICK_MS);
  }

  issue(c: Cmd) {
    if (this.relay) this.relay.submit(this.me, [c]);
    else this.outbox.push(c);
  }

  /** Aanroepen zo vaak als mogelijk; tijd in ms. Draait ook door als het tabblad op de achtergrond staat. */
  update(now: number) {
    const dt = this.last ? Math.min(2000, now - this.last) : 0;
    this.last = now;
    if (this.paused && !this.online) return;
    const run = dt * (this.online ? 1 : this.speed);

    if (this.relay) {
      this.relayAcc += run;
      while (this.relayAcc >= TICK_MS) {
        this.relayAcc -= TICK_MS;
        const f = this.relay.next();
        this.frames.set(f.n, f.c);
        this.link.net?.send({ t: 'f', n: f.n, c: f.c });
      }
    } else if (this.outbox.length) {
      this.link.net!.send({ t: 'cmd', c: this.outbox }, this.link.host);
      this.outbox = [];
    }

    this.acc += run;
    let budget = 40;
    while (budget-- > 0) {
      const behind = this.behind();
      if (!behind) {
        // Niets binnen: wacht (en laat de klok niet oplopen).
        this.acc = Math.min(this.acc, TICK_MS);
        break;
      }
      // Gasten houden één frame achter de hand; bij achterstand versneld inhalen.
      if (this.acc < TICK_MS && behind <= 4) break;
      this.acc = Math.max(0, this.acc - TICK_MS);
      this.tick();
    }
  }
  private behind(): number {
    let n = 0;
    while (this.frames.has(this.sim.s.tick + 1 + n) && n < 50) n++;
    return n;
  }

  private tick() {
    const n = this.sim.s.tick + 1;
    const cmds = this.frames.get(n)!;
    // Even bewaren: na een hersynchronisatie kan de toestand iets ouder zijn dan waar wij waren.
    this.frames.delete(n - 200);
    this.sim.step(cmds);
    if (this.relay) for (const ai of this.ais) this.relay.submit(ai.p, ai.think(this.sim));
    if (this.online && n % HASH_EVERY === 0) {
      const h = hash(this.sim.s);
      if (this.relay) {
        this.hashes.set(n, h);
        this.hashes.delete(n - HASH_EVERY * 20);
      } else this.link.net!.send({ t: 'hash', n, h }, this.link.host);
    }
    this.onEvents(this.sim.events);
  }

  /** Netwerkbericht tijdens de partij. */
  receive(msg: import('./transport').Msg, from: string) {
    if (this.link.role === 'host') {
      const p = this.link.peers!.get(from);
      if (p === undefined) return;
      if (msg.t === 'cmd') this.relay!.submit(p, msg.c);
      else if (msg.t === 'hash') {
        const mine = this.hashes.get(msg.n);
        // Loopt iemand uit de pas? Stuur de volledige toestand, hooguit eens per 5 seconden.
        if (mine !== undefined && mine !== msg.h && this.sim.s.tick - this.lastSnap > HASH_EVERY) {
          this.lastSnap = this.sim.s.tick;
          this.link.net!.send({ t: 'snap', s: snapshot(this.sim.s) }, from);
          this.onNotice('resync', p);
        }
      }
    } else if (this.link.role === 'guest' && from === this.link.host) {
      if (msg.t === 'f') {
        if (msg.n > this.sim.s.tick) this.frames.set(msg.n, msg.c);
      } else if (msg.t === 'snap') {
        const s = restore(msg.s);
        this.sim = new Sim(s);
        this.onNotice('resync');
      } else if (msg.t === 'left') this.onNotice('left', msg.p);
    }
  }

  /** Iemand is weg: de computer neemt over, zodat de partij doorgaat. */
  peerLeft(peer: string) {
    if (this.link.role === 'host') {
      const p = this.link.peers!.get(peer);
      if (p === undefined) return;
      this.link.peers!.delete(peer);
      this.ais.push(new Ai(p, 'normal'));
      this.link.net!.send({ t: 'left', p });
      this.onNotice('left', p);
    } else if (this.link.role === 'guest' && peer === this.link.host) {
      this.link.role = 'local';
      this.relay = new Relay();
      this.relay.n = this.sim.s.tick;
      this.frames.clear();
      this.cfg.players.forEach((q, i) => i !== this.me && this.ais.push(new Ai(i, q.ai ?? 'normal')));
      this.link.net?.close();
      this.link.net = undefined;
      this.onNotice('hostleft');
    }
  }
  close() {
    this.link.net?.close();
  }
}
