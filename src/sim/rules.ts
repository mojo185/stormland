// Alle spelregels en balanswaarden. Alleen getallen, geen namen of uiterlijk:
// die staan in src/theme.ts, zodat het thema los van de regels kan veranderen.

/** Verhoog dit bij elke wijziging die de simulatie anders laat verlopen. */
export const PROTO = 5;
export const TPS = 10;

export type Faction = 'keer' | 'rider';
export type Armor = 'inf' | 'light' | 'heavy' | 'build';
export type UnitType =
  | 'harv' | 'rifle' | 'rocket' | 'mortar' | 'medic' | 'buggy' | 'bike' | 'tank' | 'arty' | 'dome' | 'glider' | 'titan' | 'tempest' | 'officer';
export type BuildingType =
  | 'hq' | 'turbine' | 'refinery' | 'barracks' | 'factory' | 'weather' | 'turret' | 'bastion' | 'spire' | 'depot' | 'rod';
export type ShotKind = 'bullet' | 'rocket' | 'shell' | 'arty' | 'arc';
export type Trait = 'bold' | 'careful' | 'cunning';
export type PowerType = 'steer' | 'bolt' | 'river';

export interface Weapon {
  kind: ShotKind;
  dmg: number;
  range: number;
  min?: number;
  /** ticks tussen schoten */
  cd: number;
  /** tegels per tick; 0 = direct raak */
  speed: number;
  splash?: number;
  vs: Record<Armor, number>;
}

export interface UnitDef {
  cost: number;
  hp: number;
  /** tegels per seconde */
  speed: number;
  sight: number;
  armor: Armor;
  radius: number;
  from: BuildingType;
  needs?: BuildingType;
  faction?: Faction;
  hover?: boolean;
  weapon?: Weapon;
}

export interface BuildingDef {
  cost: number;
  hp: number;
  size: number;
  /** positief levert stroom, negatief verbruikt */
  power: number;
  sight: number;
  needs?: BuildingType;
  faction?: Faction;
  buildable: boolean;
  weapon?: Weapon;
}

export const UNITS: Record<UnitType, UnitDef> = {
  harv: { cost: 700, hp: 520, speed: 2.1, sight: 5, armor: 'heavy', radius: 0.6, from: 'factory', needs: 'refinery' },
  rifle: {
    cost: 100, hp: 62, speed: 1.9, sight: 7, armor: 'inf', radius: 0.28, from: 'barracks',
    weapon: { kind: 'bullet', dmg: 6, range: 4.6, cd: 5, speed: 0, vs: { inf: 1, light: 0.6, heavy: 0.25, build: 0.3 } },
  },
  rocket: {
    cost: 200, hp: 56, speed: 1.65, sight: 7, armor: 'inf', radius: 0.28, from: 'barracks',
    weapon: { kind: 'rocket', dmg: 34, range: 6, cd: 20, speed: 1.1, vs: { inf: 0.3, light: 1, heavy: 1.1, build: 0.8 } },
  },
  mortar: {
    cost: 250, hp: 54, speed: 1.55, sight: 7, armor: 'inf', radius: 0.28, from: 'barracks', needs: 'factory',
    weapon: { kind: 'arty', dmg: 26, range: 7.6, min: 2, cd: 26, speed: 0.7, splash: 1.3, vs: { inf: 1.2, light: 0.6, heavy: 0.35, build: 0.9 } },
  },
  medic: { cost: 250, hp: 80, speed: 1.9, sight: 6, armor: 'inf', radius: 0.28, from: 'barracks', needs: 'factory', faction: 'keer' },
  buggy: {
    cost: 350, hp: 140, speed: 4.2, sight: 9, armor: 'light', radius: 0.45, from: 'factory',
    weapon: { kind: 'bullet', dmg: 8, range: 5, cd: 4, speed: 0, vs: { inf: 1.2, light: 0.8, heavy: 0.3, build: 0.3 } },
  },
  bike: {
    cost: 350, hp: 170, speed: 5, sight: 8, armor: 'light', radius: 0.42, from: 'factory', faction: 'rider',
    weapon: { kind: 'rocket', dmg: 30, range: 5.2, cd: 17, speed: 1.2, vs: { inf: 0.3, light: 1.1, heavy: 1, build: 0.6 } },
  },
  tank: {
    cost: 700, hp: 390, speed: 2.5, sight: 7, armor: 'heavy', radius: 0.55, from: 'factory',
    weapon: { kind: 'shell', dmg: 42, range: 5.6, cd: 18, speed: 1.6, vs: { inf: 0.5, light: 1, heavy: 1, build: 0.9 } },
  },
  arty: {
    cost: 900, hp: 150, speed: 1.8, sight: 6, armor: 'light', radius: 0.55, from: 'factory', needs: 'weather',
    weapon: { kind: 'arty', dmg: 75, range: 11, min: 3.5, cd: 45, speed: 0.6, splash: 1.7, vs: { inf: 1, light: 0.7, heavy: 0.6, build: 1.5 } },
  },
  dome: { cost: 700, hp: 340, speed: 2.4, sight: 7, armor: 'heavy', radius: 0.55, from: 'factory', needs: 'weather', faction: 'keer' },
  glider: {
    cost: 750, hp: 230, speed: 3.6, sight: 8, armor: 'light', radius: 0.55, from: 'factory', needs: 'weather', faction: 'rider', hover: true,
    weapon: { kind: 'arc', dmg: 24, range: 4.6, cd: 10, speed: 0, vs: { inf: 1, light: 1, heavy: 0.8, build: 0.7 } },
  },
  titan: {
    cost: 1600, hp: 1150, speed: 1.5, sight: 7, armor: 'heavy', radius: 0.75, from: 'factory', needs: 'weather', faction: 'keer',
    weapon: { kind: 'shell', dmg: 95, range: 6.2, cd: 26, speed: 1.4, splash: 1, vs: { inf: 0.8, light: 1, heavy: 1, build: 1.1 } },
  },
  tempest: {
    cost: 1100, hp: 440, speed: 2.7, sight: 8, armor: 'heavy', radius: 0.6, from: 'factory', needs: 'weather', faction: 'rider',
    weapon: { kind: 'arc', dmg: 62, range: 6.4, cd: 21, speed: 0, splash: 1.5, vs: { inf: 1.1, light: 1, heavy: 0.8, build: 0.8 } },
  },
  officer: {
    cost: 500, hp: 460, speed: 2.8, sight: 9, armor: 'heavy', radius: 0.5, from: 'hq',
    weapon: { kind: 'bullet', dmg: 16, range: 5.4, cd: 8, speed: 0, vs: { inf: 1, light: 0.9, heavy: 0.7, build: 0.6 } },
  },
};

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  hq: { cost: 0, hp: 4500, size: 3, power: 40, sight: 10, buildable: false },
  turbine: { cost: 400, hp: 1000, size: 2, power: 100, sight: 5, buildable: true },
  refinery: { cost: 1400, hp: 2000, size: 3, power: -30, sight: 6, needs: 'turbine', buildable: true },
  barracks: { cost: 400, hp: 1400, size: 2, power: -20, sight: 6, needs: 'turbine', buildable: true },
  factory: { cost: 1200, hp: 2200, size: 3, power: -40, sight: 6, needs: 'refinery', buildable: true },
  weather: { cost: 1000, hp: 1300, size: 2, power: -60, sight: 8, needs: 'factory', buildable: true },
  turret: {
    cost: 500, hp: 950, size: 1, power: -20, sight: 8, needs: 'barracks', buildable: true,
    weapon: { kind: 'shell', dmg: 40, range: 7.4, cd: 12, speed: 1.6, vs: { inf: 0.8, light: 1, heavy: 0.9, build: 0.5 } },
  },
  bastion: {
    cost: 1200, hp: 2400, size: 2, power: -50, sight: 9, needs: 'factory', faction: 'keer', buildable: true,
    weapon: { kind: 'shell', dmg: 105, range: 9, cd: 26, speed: 1.6, splash: 1, vs: { inf: 0.8, light: 1, heavy: 1, build: 0.5 } },
  },
  spire: {
    cost: 700, hp: 800, size: 1, power: -30, sight: 8, needs: 'factory', faction: 'rider', buildable: true,
    weapon: { kind: 'arc', dmg: 46, range: 6.6, cd: 14, speed: 0, splash: 1.3, vs: { inf: 1, light: 1, heavy: 0.8, build: 0.5 } },
  },
  depot: { cost: 800, hp: 1200, size: 2, power: -20, sight: 5, needs: 'factory', buildable: true },
  rod: { cost: 300, hp: 550, size: 1, power: 0, sight: 4, needs: 'turbine', buildable: true },
};

export const UNIT_TYPES = Object.keys(UNITS) as UnitType[];
export const BUILDING_TYPES = Object.keys(BUILDINGS) as BuildingType[];

export const DEPOT_RANGE = 6;
export const MEDIC_RANGE = 2.8;
/** Vonkwagen en vonkspits putten kracht uit onweer en zandstorm. */
export const STORM_POWER = 1.5;

export const START_CREDITS = 3000;
export const HARV_CAP = 300;
/** opbrengst per tick tijdens oogsten */
export const HARV_RATE = 4;
export const BUILD_RADIUS = 7;
export const REPAIR_COST = 0.4;
export const SELL_REFUND = 0.5;

export const MAX_OFFICERS = 3;
export const OFFICER_COST = [0, 500, 1000];
export const OFFICER_RESPAWN = 45 * TPS;
export const MAX_LEVEL = 5;
export const LEVEL_XP = [0, 0, 700, 2300, 5000, 8500];

export const POWERS: Record<PowerType, { cost: number }> = {
  steer: { cost: 35 },
  bolt: { cost: 60 },
  river: { cost: 50 },
};
export const CHARGE_MAX = 100;

/** Soorten weer. Onweer en zand trekken als een cel over de kaart, vorst en mist liggen overal. */
export const SKIES = ['thunder', 'sand', 'frost', 'fog'] as const;
export type Sky = (typeof SKIES)[number];

/** Weerfasen: droogte, opbouw, storm, nasleep. `high` geldt voor onweer; bij vorst staat het water in fase 2 onder ijs. */
export const PHASES = [
  { ticks: 70 * TPS, intensity: 0.12, high: false },
  { ticks: 25 * TPS, intensity: 0.5, high: false },
  { ticks: 70 * TPS, intensity: 1, high: true },
  { ticks: 30 * TPS, intensity: 0.35, high: true },
] as const;
export const STORM_RADIUS = 10;
export const SAND_RADIUS = 15;
/** In vorst groeit fulguriet zo veel keer sneller. */
export const FROST_REGROW = 3;
export const FLOOD_WARN = 10 * TPS;
export const MAX_CRYSTAL = 600;
export const MAP_CRYSTAL_CAP = 40000;
/** Velden groeien vanzelf aan: per tegel om de 10 seconden, en ze breiden zich langzaam uit. */
export const REGROW_TICKS = 100;
export const REGROW = 5;
export const REGROW_MAX = 450;
export const SPREAD_CAP = 20000;

export function unitCost(t: UnitType): number {
  return UNITS[t].cost;
}
export function trainTicks(t: UnitType): number {
  return Math.round((20 + UNITS[t].cost * 0.13) * 1);
}
export function buildTicks(t: BuildingType): number {
  return Math.round(30 + BUILDINGS[t].cost * 0.12);
}
export function unitHp(t: UnitType, f: Faction): number {
  return Math.round(UNITS[t].hp * (f === 'keer' ? 1.04 : 1.02));
}
export function buildingHp(t: BuildingType, f: Faction): number {
  return Math.round(BUILDINGS[t].hp * (f === 'keer' ? 1.15 : 1));
}
