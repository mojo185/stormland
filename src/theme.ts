// Namen, teksten en kleuren. De spelregels verwijzen hier nooit naar: een andere wereld
// (modern, fantasy, sciencefiction) of taal is een ander bestand met dezelfde vorm.

import type { BuildingType, Faction, PowerType, Trait, UnitType } from './sim/rules';
import type { Lesson } from './sim/character';
import type { Plan } from './ai/advisor';
import type { Difficulty, OfficerMode, ReportKey } from './sim/state';

export const FACTIONS: Record<Faction, { name: string; line: string; traits: string[] }> = {
  keer: {
    name: 'Keerders', line: 'Bouwen dijken tegen de storm en geven geen meter prijs.',
    traits: ['Sterkere eenheden en gebouwen', 'Koepelwagen beschermt en herstelt troepen', 'Traag en slecht zicht in de storm'],
  },
  rider: {
    name: 'Stormruiters', line: 'Leven in de storm en slaan toe waar hij trekt.',
    traits: ['Sneller, en nog sneller in de storm', 'Stormglijder zweeft over water', 'Bliksem deert ze niet, maar ze zijn lichter gebouwd'],
  },
};

export const UNIT_TEXT: Record<UnitType, { name: string; info: string }> = {
  harv: { name: 'Glasoogster', info: 'Haalt fulguriet op. Weerloos.' },
  rifle: { name: 'Schutter', info: 'Goedkoop. Goed tegen infanterie.' },
  rocket: { name: 'Raketschutter', info: 'Goed tegen voertuigen en gebouwen.' },
  buggy: { name: 'Verkenner', info: 'Snel, ziet ver. Jaagt op infanterie.' },
  tank: { name: 'Tank', info: 'Stevige allrounder.' },
  arty: { name: 'Houwitser', info: 'Zeer groot bereik. Kwetsbaar dichtbij.' },
  dome: { name: 'Koepelwagen', info: 'Troepen eromheen krijgen 30% minder schade en herstellen.' },
  glider: { name: 'Stormglijder', info: 'Zweeft over water. Schiet met vonken.' },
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
  rod: { name: 'Bliksemafleider', info: 'Vangt bliksem op en maakt er geld van.' },
};

export const POWER_TEXT: Record<PowerType, { name: string; info: string }> = {
  steer: { name: 'Stuur de storm', info: 'De storm trekt naar de plek die je kiest.' },
  bolt: { name: 'Blikseminslag', info: 'Zes inslagen op één plek. Laat fulguriet achter.' },
  river: { name: 'Keer het water', info: 'Rivier vol of juist droog, 28 seconden lang.' },
};

export const PHASE_TEXT = [
  { name: 'Droogte', info: 'Rivier droog: overal oversteken' },
  { name: 'Opbouw', info: 'Rivier loopt vol over' },
  { name: 'Storm', info: 'Rivier vol: alleen via de bruggen' },
  { name: 'Nasleep', info: 'Rivier vol, valt droog over' },
];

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
  grass: ['#5d7a4a', '#6b8850', '#52704a'],
  sand: ['#c2a26b', '#b8955f', '#cfb27c'],
  rock: ['#6d6a68', '#7f7a75', '#5b5a5c'],
  bed: ['#6e5a44', '#5f4d3b', '#7d6850'],
  crystal: '#7ff5dc',
  hull: { keer: ['#5d6970', '#414b52', '#8b979b'], rider: ['#cbb893', '#7d6547', '#eadfc4'] } as Record<Faction, string[]>,
  /** zon, lucht en mist per weerfase */
  light: [
    { sun: '#ffe2b0', power: 3.1, sky: '#a9c3cf', ground: '#7a6a50', amb: 1.15, back: '#26343a' },
    { sun: '#e8cfae', power: 2.3, sky: '#8fa3b0', ground: '#5f5a4c', amb: 1.1, back: '#202b31' },
    { sun: '#a9bccd', power: 1.6, sky: '#7189a0', ground: '#3f4a4c', amb: 1.2, back: '#141d24' },
    { sun: '#d9e2dc', power: 2.4, sky: '#9fc0c4', ground: '#5c6650', amb: 1.15, back: '#1f2d32' },
  ],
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
  raid: { bold: 'Hun oogster staat voor het grijpen. Zal ik?', careful: 'Hun oogster is onbewaakt. Een korte uitval kan.', cunning: 'Ik zie een oogster zonder oppas. Zal ik?' },
  attack: { bold: 'We zijn sterk genoeg. Laat me aanvallen!', careful: 'We hebben nu het overwicht. Ik kan oprukken.', cunning: 'Ik weet een zwakke plek in hun basis. Zal ik?' },
  guard: { bold: 'Ze zitten bij de basis! Mag ik erop af?', careful: 'De basis ligt open. Ik wil terug om te bewaken.', cunning: 'Ze sluipen rond onze basis. Zal ik ze verrassen?' },
  hold: { bold: 'Geef me de brug, dan komt er niemand over.', careful: 'Het water stijgt. Ik wil de brug bezetten.', cunning: 'Straks moeten ze over de brug. Hinderlaag?' },
};
