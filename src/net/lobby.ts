import { PROTO } from '../sim/rules';
import type { Faction } from '../sim/rules';
import { matchCfg } from '../sim/state';
import type { Difficulty, MatchCfg } from '../sim/state';
import { MAP_IDS, mapId } from '../sim/mapgen';
import type { MapId } from '../sim/mapgen';
import { Match } from './match';
import type { Msg, Slot, Transport } from './transport';

const slot = (team: number, kind: Slot['kind'], level: Difficulty = 'normal'): Slot => ({ kind, team, name: '', faction: 'rider', level, peer: '' });
const name = (n: unknown) => String(n ?? '').replace(/[<>&"]/g, '').trim().slice(0, 16) || 'Speler';
const faction = (f: unknown): Faction => (f === 'rider' ? 'rider' : 'keer');

/** Loot een kaart als er geen gekozen is. */
export const drawMap = (m: MapId | 'any', seed: number): MapId => (m === 'any' ? MAP_IDS[(seed >>> 3) % MAP_IDS.length] : m);

/** Wachtkamer: vier plaatsen, twee per kant. De host beslist; gasten vragen. */
export class Lobby {
  slots: Slot[] = [];
  you = 0;
  /** gekozen kaart; 'any' wordt pas bij de start geloot */
  map: MapId | 'any' = 'any';
  match: Match | null = null;
  onChange: () => void = () => {};
  onStart: (m: Match) => void = () => {};
  onRefused: (why: string) => void = () => {};
  private host = '';
  private peers = new Set<string>();

  constructor(readonly net: Transport, readonly isHost: boolean, private me: { name: string; faction: Faction }) {
    if (isHost) {
      this.slots = [{ ...slot(0, 'human'), name: name(me.name), faction: me.faction }, slot(0, 'closed'), slot(1, 'open'), slot(1, 'closed')];
    }
    net.onJoin = (p) => {
      this.peers.add(p);
      if (!isHost) this.hello(p);
    };
    net.onLeave = (p) => this.left(p);
    net.onMessage = (m, from) => this.receive(m, from);
  }
  private hello(p: string) {
    this.net.send({ t: 'hi', proto: PROTO, name: this.me.name, faction: this.me.faction }, p);
  }

  private left(p: string) {
    this.peers.delete(p);
    if (this.match) return this.match.peerLeft(p);
    if (this.isHost) {
      for (const s of this.slots) if (s.peer === p) Object.assign(s, slot(s.team, 'open'));
      this.publish();
    } else if (p === this.host) this.onRefused('hostleft');
  }

  private receive(m: Msg, from: string) {
    if (this.match) {
      if (this.isHost && m.t === 'hi') this.net.send({ t: 'no', why: 'started' }, from);
      else this.match.receive(m, from);
      return;
    }
    if (this.isHost) {
      if (m.t === 'hi') {
        if (this.slots.some((s) => s.peer === from)) return this.publish();
        if (m.proto !== PROTO) return this.net.send({ t: 'no', why: 'proto' }, from);
        const free = this.slots.find((s) => s.kind === 'open');
        if (!free) return this.net.send({ t: 'no', why: 'full' }, from);
        Object.assign(free, { kind: 'human', name: name(m.name), faction: faction(m.faction), peer: from });
        this.publish();
      } else if (m.t === 'set') {
        const i = this.slots.findIndex((s) => s.peer === from);
        if (i < 0) return;
        if (m.faction) this.slots[i].faction = faction(m.faction);
        if (m.swap) this.swap(i);
        this.publish();
      }
    } else if (m.t === 'lobby' && Array.isArray(m.slots)) {
      if (this.host && this.host !== from) return;
      this.host = from;
      this.slots = m.slots.slice(0, 4).map((s) => ({ ...s, name: s.name ? name(s.name) : '', faction: faction(s.faction) }));
      this.you = m.you;
      this.map = m.map === 'any' ? 'any' : mapId(m.map);
      this.onChange();
    } else if (m.t === 'no' && !this.host) this.onRefused(m.why);
    else if (m.t === 'start' && from === this.host) this.begin(new Match({ ...m.cfg, map: mapId(m.cfg.map) }, m.you, { role: 'guest', net: this.net, host: from }));
  }

  private swap(i: number) {
    const s = this.slots[i];
    const j = this.slots.findIndex((q) => q.team !== s.team && q.kind !== 'human');
    if (j < 0) return;
    const t = this.slots[j];
    this.slots[j] = { ...s, team: t.team };
    this.slots[i] = { ...t, team: s.team, kind: t.kind === 'closed' ? 'open' : t.kind };
  }

  private publish() {
    this.you = this.slots.findIndex((s) => s.kind === 'human' && !s.peer);
    const pub = this.slots.map((s) => ({ ...s, peer: '' }));
    this.slots.forEach((s, i) => s.peer && this.net.send({ t: 'lobby', slots: pub, you: i, map: this.map }, s.peer));
    this.onChange();
  }

  // --- knoppen ---
  setFaction(f: Faction) {
    this.me.faction = f;
    if (this.isHost) {
      this.slots[this.you].faction = f;
      this.publish();
    } else this.net.send({ t: 'set', faction: f }, this.host);
  }
  setMap(m: MapId | 'any') {
    if (!this.isHost) return;
    this.map = m;
    this.publish();
  }
  swapSide() {
    if (this.isHost) {
      this.swap(this.you);
      this.publish();
    } else this.net.send({ t: 'set', swap: 1 }, this.host);
  }
  /** Host: vrije plaats → computer (makkelijk/normaal/moeilijk) → dicht → vrij. */
  cycle(i: number) {
    const s = this.slots[i];
    if (!this.isHost || s.kind === 'human') return;
    if (s.kind === 'open') Object.assign(s, { kind: 'ai', level: 'easy' });
    else if (s.kind === 'ai' && s.level !== 'hard') s.level = s.level === 'easy' ? 'normal' : 'hard';
    else s.kind = s.kind === 'ai' ? 'closed' : 'open';
    this.publish();
  }
  preset(coop: boolean) {
    const humans = this.slots.filter((s) => s.kind === 'human');
    const next = coop
      ? [slot(0, 'open'), slot(0, 'open'), slot(1, 'ai'), slot(1, 'ai')]
      : [slot(0, 'open'), slot(0, 'closed'), slot(1, 'open'), slot(1, 'closed')];
    if (coop) next[3].faction = 'keer';
    const order = coop ? [0, 1, 2, 3] : [0, 2, 1, 3];
    humans.forEach((h, i) => (next[order[i]] = { ...h, team: next[order[i]].team }));
    this.slots = next;
    this.publish();
  }
  get canStart() {
    const on = (t: number) => this.slots.some((s) => s.team === t && (s.kind === 'human' || s.kind === 'ai'));
    return this.isHost && on(0) && on(1);
  }
  start(seed: number) {
    if (!this.canStart) return;
    const used = this.slots.filter((s) => s.kind === 'human' || s.kind === 'ai');
    const cfg: MatchCfg = matchCfg(seed, used.map((s) => ({ name: s.kind === 'ai' ? '' : s.name, faction: s.faction, team: s.team, ...(s.kind === 'ai' ? { ai: s.level } : {}) })), drawMap(this.map, seed));
    const peers = new Map<string, number>();
    used.forEach((s, i) => {
      if (!s.peer) return;
      peers.set(s.peer, i);
      this.net.send({ t: 'start', cfg, you: i }, s.peer);
    });
    this.begin(new Match(cfg, used.findIndex((s) => s.kind === 'human' && !s.peer), { role: 'host', net: this.net, peers }));
  }
  private begin(m: Match) {
    this.match = m;
    this.onStart(m);
  }
  close() {
    this.net.close();
  }
}
