// Namen, teksten en kleuren. De spelregels verwijzen hier nooit naar: een andere wereld
// (modern, fantasy, sciencefiction) of taal is een ander bestand met dezelfde vorm.

import type { BuildingType, Faction, PowerType, Sky, Trait, UnitType } from './sim/rules';
import type { Lesson } from './sim/character';
import type { MapId } from './sim/mapgen';
import type { Plan } from './ai/advisor';
import type { Difficulty, OfficerMode, ReportKey } from './sim/state';

export const FACTIONS: Record<Faction, { name: string; line: string; traits: string[] }> = {
  keer: {
    name: 'Keerders', line: 'Bouwen dijken tegen de storm en geven geen meter prijs.',
    traits: ['Sterkere eenheden en gebouwen', 'Eigen: Kolos, Koepelwagen, Genist en Bastion', 'Traag en slecht zicht in de storm'],
  },
  rider: {
    name: 'Stormruiters', line: 'Leven in de storm en slaan toe waar hij trekt.',
    traits: ['Sneller, en nog sneller in de storm', 'Eigen: Stormjager, Stormglijder, Vonkwagen en Vonkspits', 'Bliksem deert ze niet, maar ze zijn lichter gebouwd'],
  },
};

export const UNIT_TEXT: Record<UnitType, { name: string; info: string }> = {
  harv: { name: 'Glasoogster', info: 'Haalt fulguriet op. Weerloos.' },
  rifle: { name: 'Schutter', info: 'Goedkoop. Goed tegen infanterie.' },
  rocket: { name: 'Raketschutter', info: 'Goed tegen voertuigen en gebouwen.' },
  mortar: { name: 'Mortier', info: 'Schiet over anderen heen. Raakt groepen infanterie.' },
  medic: { name: 'Genist', info: 'Herstelt troepen en gebouwen in de buurt. Ongewapend.' },
  buggy: { name: 'Verkenner', info: 'Snel, ziet ver. Jaagt op infanterie.' },
  bike: { name: 'Stormjager', info: 'Bliksemsnel met raketten. Goed tegen voertuigen, erg kwetsbaar.' },
  tank: { name: 'Tank', info: 'Stevige allrounder.' },
  arty: { name: 'Houwitser', info: 'Zeer groot bereik. Kwetsbaar dichtbij.' },
  dome: { name: 'Koepelwagen', info: 'Troepen eromheen krijgen 30% minder schade en herstellen.' },
  glider: { name: 'Stormglijder', info: 'Zweeft over water. Schiet met vonken.' },
  titan: { name: 'Kolos', info: 'Rijdende vesting. Traag, bijna niet te stoppen.' },
  tempest: { name: 'Vonkwagen', info: 'Bliksem die groepen raakt. In de storm de helft sterker.' },
  officer: { name: 'Officier', info: 'Leidt zijn troepen zelfstandig en maakt ze sterker.' },
};

export const BUILDING_TEXT: Record<BuildingType, { name: string; info: string }> = {
  hq: { name: 'Hoofdkwartier', info: 'Het hart van je basis.' },
  turbine: { name: 'Windturbine', info: 'Stroom. Dubbel zoveel in de storm.' },
  refinery: { name: 'Raffinaderij', info: 'Verwerkt fulguriet. Komt met een glasoogster.' },
  barracks: { name: 'Kazerne', info: 'Traint infanterie.' },
  factory: { name: 'Fabriek', info: 'Bouwt voertuigen.' },
  weather: { name: 'Weertoren', info: 'Laadt op voor weerkrachten. Sneller in de storm.' },
  turret: { name: 'Geschuttoren', info: 'Verdedigt je basis. Heeft stroom nodig.' },
  bastion: { name: 'Bastion', info: 'Zwaar geschut met groot bereik. Heeft veel stroom nodig.' },
  spire: { name: 'Vonkspits', info: 'Raakt groepen met bliksem. Sneller in de storm, ook zonder stroom.' },
  depot: { name: 'Herstelplaats', info: 'Herstelt al je troepen in de buurt als ze even niet vechten.' },
  rod: { name: 'Bliksemafleider', info: 'Vangt bliksem op en maakt er geld van.' },
};

export const POWER_TEXT: Record<PowerType, { name: string; info: string }> = {
  steer: { name: 'Stuur de storm', info: 'De storm of zandstorm trekt naar de plek die je kiest.' },
  bolt: { name: 'Blikseminslag', info: 'Zes inslagen op één plek. Laat fulguriet achter.' },
  river: { name: 'Keer het water', info: 'Rivier vol of juist droog, 28 seconden lang. Breekt ook het ijs.' },
};

export const MAP_TEXT: Record<MapId | 'any', { name: string; info: string }> = {
  any: { name: 'Willekeurig', info: 'Elke partij een verrassing' },
  delta: { name: 'Rivierland', info: 'Eén brede rivier, twee bruggen' },
  lake: { name: 'Glasmeer', info: 'Eiland met fulguriet midden in een meer' },
  twin: { name: 'Tweestroom', info: 'Rijk land tussen twee rivieren' },
  ridge: { name: 'Hoogland', info: 'Rotsen, smalle passen en vaak vorst' },
  dunes: { name: 'Duinen', info: 'Open zand, vier bruggen, vaak zandstorm' },
};

/** Weerbericht. phases: opbouw, hoogtepunt en nasleep; bij de eerste en laatste zet het scherm de tijd erachter. */
export const SKY_TEXT: Record<Sky, { name: string; start: string; phases: [string, string][]; line: Record<Trait, string> }> = {
  thunder: {
    name: 'onweer', start: 'De storm barst los. Bekijk hem',
    phases: [['Opbouw', 'Rivier loopt vol over'], ['Onweer', 'Rivier vol: alleen via de bruggen'], ['Nasleep', 'Rivier vol, valt droog over']],
    line: { bold: 'Bliksem? Ik noem dat verlichting.', careful: 'Blijf uit de bedding. Alleen over de bruggen.', cunning: 'Bliksem maakt glas. Glas maakt ons rijk.' },
  },
  sand: {
    name: 'zandstorm', start: 'De zandstorm rolt binnen. Bekijk hem',
    phases: [['Zand op komst', 'Zandstorm steekt op over'], ['Zandstorm', 'In het zand zie je half zo ver'], ['Zand gaat liggen', 'Lucht is helder over']],
    line: { bold: 'Ik zie niets. Zij ook niet. Vooruit!', careful: 'Hou elkaar in het oog in dat zand.', cunning: 'In het zand hoort niemand ons aankomen.' },
  },
  frost: {
    name: 'vorst', start: 'De rivier is dichtgevroren: je kunt overal oversteken',
    phases: [['Het koelt af', 'Rivier bevriest over'], ['Vorst', 'Overal over het ijs, maar trager'], ['Dooi', 'Rivier vol, valt droog over']],
    line: { bold: 'IJs! Een brug zo breed als de rivier.', careful: 'Het ijs houdt, maar niet eeuwig.', cunning: 'Nu bewaakt niemand de goede oever.' },
  },
  fog: {
    name: 'mist', start: 'Dichte mist: iedereen ziet veel minder ver',
    phases: [['Mist op komst', 'Dichte mist over'], ['Mist', 'Je ziet veel minder ver'], ['Mist lost op', 'Lucht is helder over']],
    line: { bold: 'Dan vechten we van dichtbij.', careful: 'Ik zie niets. Zet wachten uit.', cunning: 'Mist. Mijn lievelingsweer.' },
  },
};

export const TRAIT_TEXT: Record<Trait, { name: string; info: string }> = {
  bold: { name: 'Dapper', info: 'Meer schade, trekt zich laat terug' },
  careful: { name: 'Bedachtzaam', info: 'Spaart troepen en wacht stormen af' },
  cunning: { name: 'Sluw', info: 'Sneller, ideaal om te plunderen' },
};
const NAMES: Record<Trait, string[]> = {
  bold: ['Kapitein Vos', 'Majoor Brandt', 'Kapitein Roek', 'Majoor Stael', 'Kapitein Hagel'],
  careful: ['Kolonel Dijkstra', 'Majoor Linde', 'Kolonel Maas', 'Kapitein Terp', 'Majoor Veen'],
  cunning: ['Luitenant Ekster', 'Kapitein Wezel', 'Luitenant Mist', 'Kapitein Schim', 'Luitenant Raaf'],
};
export function officerName(o: { trait: Trait; name: number }): string {
  return NAMES[o.trait][o.name % 5];
}

export const MODE_TEXT: Record<OfficerMode, { name: string; info: string; status: string }> = {
  attack: { name: 'Val aan', info: 'Verzamelt, rukt op en ruimt gebouwen op', status: 'Valt aan' },
  hold: { name: 'Houd stand', info: 'Verdedigt een plek', status: 'Houdt stand' },
  raid: { name: 'Plunder', info: 'Jaagt op vijandelijke oogsters', status: 'Plundert' },
  guard: { name: 'Bewaak basis', info: 'Beschermt basis en oogsters', status: 'Bewaakt basis' },
  free: { name: 'Vrij', info: 'Jij stuurt de troepen zelf', status: 'Vrij' },
};
export const STATE_TEXT = ['', 'Verzamelt', 'Trekt terug', 'Wacht storm af', 'Ter plaatse'];

type Lines = Record<ReportKey, string>;
export const REPORTS: Record<Trait, Lines> = {
  bold: {
    hello: 'Eindelijk actie. Wijs maar aan.', gather: 'Verzamelen! We gaan erop af.', advance: 'Voorwaarts, niemand houdt ons tegen!',
    arrived: 'We zijn er. Kom maar op.', hold: 'Hier komt niemand langs.', raid: 'Hun oogsters zijn van mij.', guard: 'Ik pas op de basis. Saai, maar goed.',
    retreat: 'Dit is te veel, zelfs voor mij. Terug!', ready: 'Opgelapt en klaar voor meer.', storm: 'Beetje regen, meer niet.', contact: 'Ze durven! Erop af!',
    level: 'We worden hier steeds beter in.', down: 'Wagen kwijt! Ik kom terug.', back: 'Nieuwe wagen, zelfde humeur.', victory: 'Zo doe je dat.', troops: 'Geef me eerst troepen, dan ga ik.',
    eager: 'Ze zijn niet te stoppen! Laat ons los!', shaken: 'Dit breekt ze. Mij niet, maar hen wel.', grudge: 'Nieuwe wagen. En ik weet wie de vorige nam.', revenge: 'Dat was voor mijn oude wagen!',
  },
  careful: {
    hello: 'Ik waak over je mensen. Waar begin ik?', gather: 'Eerst verzamelen. We gaan samen of niet.', advance: 'De groep is compleet, we rukken op.',
    arrived: 'Positie bereikt, linie staat.', hold: 'We graven ons in.', raid: 'Goed, snel erin en weer eruit.', guard: 'De basis is in goede handen.',
    retreat: 'Ik offer ze niet op. We trekken terug.', ready: 'Iedereen is hersteld. We gaan weer.', storm: 'We wachten tot de storm voorbij is.', contact: 'Aanval op de basis, we komen eraan.',
    level: 'Ervaring betaalt zich uit.', down: 'Wagen uitgeschakeld, ik leef nog.', back: 'Ik ben terug. Verslag graag.', victory: 'Goed werk, allemaal.', troops: 'Zonder troepen begin ik hier niet aan.',
    eager: 'De troepen geloven erin. Mooi moment om door te pakken.', shaken: 'We verliezen te veel mensen. Ik word voorzichtig.', grudge: 'Ik ben terug, en ik onthoud wie dit deed.', revenge: 'Rekening vereffend. Verder nu.',
  },
  cunning: {
    hello: 'Niemand zag me binnenkomen. Mooi.', gather: 'Kom dichterbij, en stil.', advance: 'We gaan. Ze weten van niets.',
    arrived: 'We zitten precies waar ik wil.', hold: 'Een hinderlaag dus. Heerlijk.', raid: 'Tijd om hun glas te stelen.', guard: 'Ik hou de achterdeur in het oog.',
    retreat: 'Tijd om te verdwijnen.', ready: 'Weer fris. Waar waren we?', storm: 'In dit weer ziet niemand ons.', contact: 'Bezoek bij de basis. Ik regel het.',
    level: 'Nieuwe trucjes geleerd.', down: 'Ze hebben mijn wagen. Niet mij.', back: 'Gemist?', victory: 'Ze hebben het nooit zien aankomen.', troops: 'Alleen? Zo sluw ben ik ook weer niet.',
    eager: 'Alles lukt vandaag. Verdacht, maar fijn.', shaken: 'Dit loopt niet zoals ik had bedacht.', grudge: 'Terug. Ik heb een naam op mijn lijstje.', revenge: 'Ook jij keek de verkeerde kant op.',
  },
};

export const LEVEL_TEXT: Record<Difficulty, { name: string; info: string }> = {
  easy: { name: 'Makkelijk', info: 'Bouwt traag en verdient minder' },
  normal: { name: 'Normaal', info: 'Speelt met dezelfde regels als jij' },
  hard: { name: 'Moeilijk', info: 'Reageert snel en verdient 40% meer' },
};

/** Spelerskleuren: eerst kant 0, dan kant 1. */
export const TEAM_COLORS = [['#2f9bff', '#27c7a4'], ['#ff4a35', '#ffa11f']];

export const LOOK = {
  crystal: '#7ff5dc',
  /** zon, lucht en mist per weerfase */
  /** Licht op het hoogtepunt van ander weer dan onweer. */
  sky: {
    sand: { sun: '#ffc27a', power: 2.4, sky: '#c9a878', ground: '#7d6238', amb: 1.25, back: '#33291c' },
    frost: { sun: '#dcebff', power: 2.7, sky: '#b9d4e8', ground: '#7f8f9c', amb: 1.4, back: '#28353f' },
    fog: { sun: '#d5dcda', power: 1.3, sky: '#a9b8b8', ground: '#66706a', amb: 1.7, back: '#2b3537' },
  },
  light: [
    { sun: '#ffe2b0', power: 3.1, sky: '#a9c3cf', ground: '#7a6a50', amb: 1.15, back: '#26343a' },
    { sun: '#e8cfae', power: 2.3, sky: '#8fa3b0', ground: '#5f5a4c', amb: 1.1, back: '#202b31' },
    { sun: '#a9bccd', power: 1.6, sky: '#7189a0', ground: '#3f4a4c', amb: 1.2, back: '#141d24' },
    { sun: '#d9e2dc', power: 2.4, sky: '#9fc0c4', ground: '#5c6650', amb: 1.15, back: '#1f2d32' },
  ],
};

/** Uiterlijk per kaart. Kleuren zijn paren: de grond wisselt er in grote vlekken tussen. */
export interface Biome {
  grass: [string, string]; sand: [string, string]; rock: [string, string]; bed: [string, string]; mud: [string, string]; gravel: [string, string];
  /** ondiep en diep water */
  water: [string, string];
  /** naaldboom, loofboom, struik */
  leaf: [string, string, string];
  /** aandeel naaldbomen, en of loofbomen platte kronen hebben */
  fir: number; flat?: boolean;
  /** graspollen per tegel */
  tufts: number; tuft: string;
  /** sneeuw op hoge delen */
  snow: number;
  /** kleurzweem van de zon */
  sun: string;
}
export const BIOME: Record<MapId, Biome> = {
  delta: { grass: ['#495b35', '#676e44'], sand: ['#907e61', '#796953'], rock: ['#7f7972', '#66625e'], bed: ['#7b7061', '#625b52'], mud: ['#6a5c4a', '#7b6b54'], gravel: ['#7d7667', '#685f4f'], water: ['#467a77', '#13313a'], leaf: ['#3e5b39', '#627a3f', '#6d7743'], fir: 0.45, tufts: 2.6, tuft: '#647145', snow: 0, sun: '#fff1da' },
  lake: { grass: ['#3e533a', '#556549'], sand: ['#9b9484', '#837f75'], rock: ['#767b80', '#5a5f63'], bed: ['#777d7d', '#5c6264'], mud: ['#5f5a50', '#6f6b60'], gravel: ['#7d807d', '#656866'], water: ['#53919d', '#15344a'], leaf: ['#324f3d', '#587452', '#687957'], fir: 0.85, tufts: 2.2, tuft: '#5d6f4e', snow: 0.12, sun: '#f4f3ea' },
  twin: { grass: ['#77713c', '#8c7241'], sand: ['#937e5f', '#7b674d'], rock: ['#79726b', '#5e5854'], bed: ['#6f6556', '#595248'], mud: ['#5e4e3c', '#6c5c48'], gravel: ['#766d5e', '#61584a'], water: ['#55756e', '#193032'], leaf: ['#485b38', '#a56f3d', '#91543a'], fir: 0.22, tufts: 2.6, tuft: '#a68f53', snow: 0, sun: '#ffe4bd' },
  ridge: { grass: ['#616a50', '#737660'], sand: ['#968f82', '#7f7a72'], rock: ['#808287', '#62656a'], bed: ['#75797b', '#5d6164'], mud: ['#656058', '#757169'], gravel: ['#818281', '#686a68'], water: ['#60989f', '#183643'], leaf: ['#354c3c', '#616e4f', '#6e7259'], fir: 0.95, tufts: 1.4, tuft: '#8b916e', snow: 1, sun: '#f2f4f6' },
  dunes: { grass: ['#8d8655', '#a2915c'], sand: ['#b28c60', '#967253'], rock: ['#96674e', '#784f3e'], bed: ['#968063', '#786450'], mud: ['#9b7b5b', '#84664c'], gravel: ['#a3815f', '#86694f'], water: ['#498d84', '#173b41'], leaf: ['#626d41', '#767e4f', '#90855a'], fir: 0, flat: true, tufts: 1.1, tuft: '#b7a369', snow: 0, sun: '#ffe9c4' },
};

/** Vaardigheid per karakter. */
export const ABILITY_TEXT: Record<Trait, { name: string; info: string; line: string }> = {
  bold: { name: 'Stormloop', info: '8 s veel sneller en harder', line: 'Volle kracht vooruit!' },
  careful: { name: 'Ingraven', info: '12 s bijna half zoveel schade', line: 'Dekking zoeken, nu!' },
  cunning: { name: 'Rookgordijn', info: '9 s niet te raken van afstand', line: 'Rook! Ze zien ons niet meer.' },
};

/** Lessen die officieren in het veld leren. */
export const LESSON_TEXT: Record<Lesson, { name: string; info: string; line: Record<Trait, string> }> = {
  storm: { name: 'Stormvast', info: 'Weinig last van bliksem, geen vertraging in de storm', line: { bold: 'Bliksem? Daar ben ik nu wel aan gewend.', careful: 'We weten nu hoe je een storm overleeft.', cunning: 'Ik begin dit weer te waarderen.' } },
  river: { name: 'Waterwijs', info: 'Overleeft de vloed veel langer', line: { bold: 'Nat geworden. Leeft nog.', careful: 'Nooit meer zonder reddingslijnen.', cunning: 'We kunnen nu zwemmen. Handig.' } },
  armor: { name: 'Tankjager', info: '15% meer schade tegen voertuigen', line: { bold: 'Tanks gaan ook gewoon stuk.', careful: 'We kennen hun zwakke plekken nu.', cunning: 'Altijd van achteren. Werkt elke keer.' } },
  crowd: { name: 'Liniebreker', info: '15% meer schade tegen infanterie', line: { bold: 'Laat ze maar met velen komen.', careful: 'We weten hoe hun linies werken.', cunning: 'Een menigte is maar een groot doelwit.' } },
  siege: { name: 'Sloper', info: '20% meer schade tegen gebouwen', line: { bold: 'Muren? Welke muren?', careful: 'We weten waar we moeten mikken.', cunning: 'Elk gebouw heeft een achterdeur.' } },
  wall: { name: 'Rotsvast', info: '14% minder schade bij standhouden en bewaken', line: { bold: 'Ze komen er niet langs. Nooit meer.', careful: 'Deze linie kennen we van buiten.', cunning: 'Verdedigen kan ik blijkbaar ook.' } },
  ghost: { name: 'Overlever', info: 'Trekt 20% sneller terug', line: { bold: 'Goed, soms is terug ook een richting.', careful: 'Op tijd weg is ook een overwinning.', cunning: 'Niemand verdwijnt zo mooi als wij.' } },
  thief: { name: 'Glasdief', info: '15% sneller bij het plunderen', line: { bold: 'Hun oogsters rijden te langzaam.', careful: 'Hun voorraad raakt op. Goed plan.', cunning: 'Hun glas is nu ons glas.' } },
};

export const PLAN_TEXT: Record<Plan, Record<Trait, string>> = {
  ambush: { bold: 'In deze mist zien ze ons nooit komen. Zal ik?', careful: 'De mist dekt ons. Ik kan ze verrassen.', cunning: 'Mist! Ik sta voor hun deur voor ze het weten. Zal ik?' },
  raid: { bold: 'Hun oogster staat voor het grijpen. Zal ik?', careful: 'Hun oogster is onbewaakt. Een korte uitval kan.', cunning: 'Ik zie een oogster zonder oppas. Zal ik?' },
  attack: { bold: 'We zijn sterk genoeg. Laat me aanvallen!', careful: 'We hebben nu het overwicht. Ik kan oprukken.', cunning: 'Ik weet een zwakke plek in hun basis. Zal ik?' },
  guard: { bold: 'Ze zitten bij de basis! Mag ik erop af?', careful: 'De basis ligt open. Ik wil terug om te bewaken.', cunning: 'Ze sluipen rond onze basis. Zal ik ze verrassen?' },
  hold: { bold: 'Geef me de brug, dan komt er niemand over.', careful: 'Het water stijgt. Ik wil de brug bezetten.', cunning: 'Straks moeten ze over de brug. Hinderlaag?' },
};
