// Berichtenkanaal tussen spelers. Het spel kent alleen deze interface:
// nu WebRTC (rechtstreeks), later bijvoorbeeld een WebSocket naar een spelserver.

export interface Transport {
  send(msg: Msg, to?: string): void;
  onMessage: (msg: Msg, from: string) => void;
  onJoin: (peer: string) => void;
  onLeave: (peer: string) => void;
  onProblem: (why: string) => void;
  close(): void;
}

import type { MapId } from '../sim/mapgen';
import type { Difficulty, MatchCfg, PlayerCmd, Cmd } from '../sim/state';
import type { Faction } from '../sim/rules';

export interface Slot {
  kind: 'human' | 'ai' | 'open' | 'closed';
  team: number;
  name: string;
  faction: Faction;
  level: Difficulty;
  peer: string;
}

export type Msg =
  | { t: 'hi'; proto: number; name: string; faction: Faction }
  | { t: 'set'; faction?: Faction; swap?: 1 }
  | { t: 'lobby'; slots: Slot[]; you: number; map: MapId | 'any' }
  | { t: 'no'; why: 'full' | 'proto' | 'started' }
  | { t: 'start'; cfg: MatchCfg; you: number }
  | { t: 'f'; n: number; c: PlayerCmd[] }
  | { t: 'cmd'; c: Cmd[] }
  | { t: 'hash'; n: number; h: number }
  | { t: 'snap'; s: string }
  | { t: 'left'; p: number };

/** Koppelt twee of meer eindpunten binnen één proces. Voor tests. */
export class MemoryHub {
  private ends = new Map<string, Transport>();
  join(id: string): Transport {
    const hub = this;
    const t: Transport = {
      onMessage: () => {}, onJoin: () => {}, onLeave: () => {}, onProblem: () => {},
      send(msg, to) {
        const text = JSON.stringify(msg);
        for (const [k, e] of hub.ends) if (k !== id && (!to || to === k)) queueMicrotask(() => e.onMessage(JSON.parse(text), id));
      },
      close() {
        hub.ends.delete(id);
        for (const e of hub.ends.values()) e.onLeave(id);
      },
    };
    const others = [...this.ends];
    this.ends.set(id, t);
    queueMicrotask(() => {
      for (const [k, e] of others) {
        e.onJoin(id);
        t.onJoin(k);
      }
    });
    return t;
  }
}
