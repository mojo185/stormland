import type { BuildingType, Faction, PowerType, ShotKind, Sky, Trait, UnitType } from './rules';
import type { Lesson } from './character';
import type { MapId } from './mapgen';
import { PROTO } from './rules';

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface PlayerCfg {
  name: string;
  faction: Faction;
  team: number;
  ai?: Difficulty;
}
export interface MatchCfg {
  proto: number;
  seed: number;
  map: MapId;
  players: PlayerCfg[];
}
export function matchCfg(seed: number, players: PlayerCfg[], map: MapId = 'delta'): MatchCfg {
  return { proto: PROTO, seed: seed | 0, map, players };
}

export type Order = 'idle' | 'move' | 'amove' | 'attack' | 'harvest';

export interface Unit {
  id: number;
  owner: number;
  type: UnitType;
  x: number;
  y: number;
  /** kijkrichting romp (eenheidsvector) */
  fx: number;
  fy: number;
  /** kijkrichting wapen */
  ax: number;
  ay: number;
  hp: number;
  max: number;
  order: Order;
  gx: number;
  gy: number;
  target: number;
  cd: number;
  cargo: number;
  /** oogststap: 0 zoeken, 1 oogsten, 2 terug */
  hst: number;
  /** officier-index, of -1 */
  off: number;
  stuck: number;
  /** tick waarop de eenheid het laatst geraakt werd */
  hit: number;
  /** beschermd door een koepelwagen tot deze tick */
  shield: number;
  /** speler stuurde deze eenheid zelf; officier wacht tot deze tick */
  manual: number;
}

export interface Building {
  id: number;
  owner: number;
  type: BuildingType;
  tx: number;
  ty: number;
  size: number;
  hp: number;
  max: number;
  /** resterende bouwticks; 0 = klaar */
  build: number;
  queue: { u: UnitType; t: number; o?: number }[];
  rx: number;
  ry: number;
  cd: number;
  target: number;
  ax: number;
  ay: number;
  repair: boolean;
  hit: number;
  /** bitmasker van teams die dit gebouw gezien hebben */
  seen: number;
}

export type OfficerMode = 'free' | 'attack' | 'hold' | 'raid' | 'guard';

export interface Officer {
  name: number;
  trait: Trait;
  lvl: number;
  xp: number;
  /** eenheid-id van de commandowagen, 0 als die er niet is */
  unit: number;
  respawn: number;
  mode: OfficerMode;
  x: number;
  y: number;
  /** 0 onderweg/bezig, 1 verzamelen, 2 terugtrekken/herstellen, 3 wachten op storm, 4 ter plaatse */
  st: number;
  since: number;
  /** 0..100, begint op 50 */
  morale: number;
  lessons: Lesson[];
  prog: Partial<Record<Lesson, number>>;
  /** eigen vaardigheid: actief tot, en weer klaar vanaf */
  abUntil: number;
  abReady: number;
  /** vete met een vijandelijke officier (eigenaar * 8 + index), of -1 */
  grudge: number;
  kills: number;
  lost: number;
}

export interface Player {
  name: string;
  faction: Faction;
  team: number;
  credits: number;
  charge: number;
  power: number;
  drain: number;
  officers: Officer[];
  recruit: number;
  /** opbrengst per kristal; de computer op 'moeilijk' krijgt meer */
  income: number;
  dead: boolean;
  sx: number;
  sy: number;
  alert: number;
  ax: number;
  ay: number;
  stats: { made: number; lost: number; kills: number; mined: number };
}

export interface Shot {
  kind: ShotKind;
  owner: number;
  src: number;
  off: number;
  target: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  t0: number;
  t1: number;
  by: UnitType | BuildingType;
}

export interface Weather {
  /** Soort weer van deze ronde; tijdens de droogte is dit de voorspelling. */
  kind: Sky;
  /** 0..1: hoe zwaar vorst of mist op de hele kaart ligt */
  veil: number;
  /** 0..1: dikte van het ijs op de rivier */
  ice: number;
  phase: number;
  t: number;
  x: number;
  y: number;
  gx: number;
  gy: number;
  intensity: number;
  water: number;
  /** Rivier is diep water: niet te doorwaden. Bij draagkrachtig ijs is dit onwaar. */
  high: boolean;
  steerT: number;
  steerBy: number;
  riverT: number;
  riverHigh: boolean;
  strikes: { x: number; y: number; t: number; by: number }[];
}

export interface State {
  proto: number;
  map: MapId;
  tick: number;
  seed: number;
  rng: number;
  nextId: number;
  w: number;
  h: number;
  tiles: Uint8Array;
  res: Uint16Array;
  players: Player[];
  units: Unit[];
  buildings: Building[];
  shots: Shot[];
  weather: Weather;
  /** per team: 0 onbekend, 1 verkend, 2 zichtbaar */
  vis: Uint8Array[];
  /** winnend team, of -1 */
  winner: number;
}

export type Cmd =
  | { k: 'move'; u: number[]; x: number; y: number; a?: 1 }
  | { k: 'attack'; u: number[]; t: number }
  | { k: 'stop'; u: number[] }
  | { k: 'harvest'; u: number[]; x: number; y: number }
  | { k: 'build'; b: BuildingType; x: number; y: number }
  | { k: 'train'; u: UnitType }
  | { k: 'cancel'; u: UnitType }
  | { k: 'sell'; b: number }
  | { k: 'repair'; b: number }
  | { k: 'rally'; b: number; x: number; y: number }
  | { k: 'assign'; u: number[]; o: number }
  | { k: 'officer'; o: number; m: OfficerMode; x: number; y: number }
  | { k: 'ability'; o: number }
  | { k: 'recruit'; o: number }
  | { k: 'hire'; trait: Trait }
  | { k: 'power'; p: PowerType; x: number; y: number }
  | { k: 'resign' };

export interface PlayerCmd {
  p: number;
  c: Cmd;
}

/** Gebeurtenissen van één tick: alleen voor beeld, geluid en meldingen. */
export type SimEvent =
  | { e: 'shot'; kind: ShotKind; x: number; y: number; tx: number; ty: number; t: number; by: UnitType | BuildingType }
  | { e: 'hit'; kind: ShotKind; x: number; y: number; r: number }
  | { e: 'die'; x: number; y: number; big: number; owner: number; what: UnitType | BuildingType }
  | { e: 'strike'; x: number; y: number; rod: boolean; crystal: boolean; by: number }
  | { e: 'made'; owner: number; u: UnitType; id: number }
  | { e: 'built'; owner: number; b: BuildingType }
  | { e: 'placed'; owner: number; b: BuildingType }
  | { e: 'alert'; owner: number; x: number; y: number }
  | { e: 'report'; owner: number; o: number; key: ReportKey }
  | { e: 'lesson'; owner: number; o: number; l: Lesson }
  | { e: 'ability'; owner: number; o: number; x: number; y: number }
  | { e: 'phase'; phase: number }
  | { e: 'flood'; secs: number }
  | { e: 'water'; high: boolean }
  | { e: 'power'; owner: number; p: PowerType; x: number; y: number }
  | { e: 'deny'; owner: number; why: 'credits' | 'place' | 'charge' | 'queue' | 'ability' }
  | { e: 'out'; owner: number }
  | { e: 'win'; team: number };

export type ReportKey =
  | 'hello' | 'gather' | 'advance' | 'arrived' | 'hold' | 'raid' | 'guard' | 'retreat'
  | 'ready' | 'storm' | 'contact' | 'level' | 'down' | 'back' | 'victory' | 'troops'
  | 'eager' | 'shaken' | 'grudge' | 'revenge';

// --- Momentopname: volledige toestand als tekst, voor hersynchroniseren (en later bewaren) ---

export function snapshot(s: State): string {
  return JSON.stringify(s, (_k, v) => {
    if (v instanceof Uint8Array) return { $u8: Array.from(v) };
    if (v instanceof Uint16Array) return { $u16: Array.from(v) };
    return v;
  });
}
export function restore(text: string): State {
  return JSON.parse(text, (_k, v) => {
    if (v && typeof v === 'object') {
      if (v.$u8) return Uint8Array.from(v.$u8);
      if (v.$u16) return Uint16Array.from(v.$u16);
    }
    return v;
  });
}

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
/** Controlegetal over de toestand; verschilt dit tussen spelers, dan lopen ze uiteen. */
export function hash(s: State): number {
  let h = 2166136261 | 0;
  const add = (v: number) => {
    f64[0] = v;
    h = Math.imul(h ^ u32[0], 16777619);
    h = Math.imul(h ^ u32[1], 16777619);
  };
  add(s.tick);
  add(s.rng);
  add(s.nextId);
  add(s.weather.x);
  add(s.weather.y);
  add(s.weather.ice);
  add(s.weather.veil);
  for (const p of s.players) {
    add(p.credits);
    for (const o of p.officers) add(o.morale);
  }
  for (const u of s.units) {
    add(u.id);
    add(u.x);
    add(u.y);
    add(u.hp);
  }
  for (const b of s.buildings) {
    add(b.id);
    add(b.hp);
  }
  return h >>> 0;
}
