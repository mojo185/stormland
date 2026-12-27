import '@fontsource/saira-condensed/500.css';
import '@fontsource/saira-condensed/600.css';
import '@fontsource/saira-condensed/800.css';
import './style.css';
import { View, playerColor } from './render/view';
import { Match } from './net/match';
import { Lobby, drawMap } from './net/lobby';
import { cleanCode, makeCode, openRoom } from './net/p2p';
import { matchCfg } from './sim/state';
import { MAP_IDS, T, generateMap, mapId } from './sim/mapgen';
import type { MapId } from './sim/mapgen';
import type { Difficulty } from './sim/state';
import type { BuildingType, Faction, Trait, UnitType } from './sim/rules';
import { BUILDINGS, UNITS } from './sim/rules';
import { GameUi, face } from './ui/game';
import { Tutorial, trainingMatch } from './ui/tutorial';
import { Audio } from './ui/audio';
import { el, h } from './ui/dom';
import { FACTIONS, ABILITY_TEXT, BUILDING_TEXT, LESSON_TEXT, LEVEL_TEXT, MAP_TEXT, TEAM_COLORS, TRAIT_TEXT, UNIT_TEXT, officerName } from './theme';

const ui = document.getElementById('ui')!;
const audio = new Audio();
/** Los voorbeeldbestand zonder netwerktoegang; zie `npm run build:preview`. */
const PREVIEW = import.meta.env.MODE === 'preview';
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0] | 0;

let view: View;
try {
  view = new View(document.getElementById('view') as HTMLCanvasElement);
} catch (e) {
  ui.append(h('div', 'screen', h('div', 'sheet', el('h2', '', 'Geen 3D-beeld'), el('p', '', 'Stormland heeft WebGL nodig. Zet hardwareversnelling aan in je browser, of probeer een andere browser.'))));
  throw e;
}

let match: Match;
let game: GameUi | null = null;
let lobby: Lobby | null = null;
let screen: HTMLElement | null = null;
let coach: Tutorial | null = null;
let last: { faction: Faction; level: Difficulty; map: MapId | 'any' } = { faction: 'keer', level: 'easy', map: 'delta' };
let playerName = '';
try {
  const s = JSON.parse(localStorage.getItem('stormland.me') ?? '{}');
  if (s.faction === 'rider') last.faction = 'rider';
  if (['easy', 'normal', 'hard'].includes(s.level)) last.level = s.level;
  if (s.map) last.map = s.map === 'any' ? 'any' : mapId(s.map);
  playerName = String(s.name ?? '').slice(0, 16);
} catch { /* geen opslag */ }
const remember = () => {
  try {
    localStorage.setItem('stormland.me', JSON.stringify({ ...last, name: playerName }));
  } catch { /* geen opslag */ }
};

// --- schermen ---

function show(node: HTMLElement | null) {
  screen?.remove();
  screen = node;
  if (node) ui.append(node);
}
function button(text: string, f: () => void, cls = 'big') {
  const b = el('button', cls);
  b.textContent = text;
  b.onclick = () => {
    audio.unlock();
    audio.play('click');
    f();
  };
  return b;
}
function sheet(title: string, back: (() => void) | null, ...kids: (Node | string)[]) {
  const head = h('div', 'head', el('h2', '', title));
  if (back) head.prepend(button('Terug', back, 'back'));
  return h('div', 'screen', h('div', 'sheet', head, ...kids));
}

/** Plek waar nu het meest gebeurt, voor de camera achter het menu. */
function action(): [number, number] {
  const s = match.sim.s;
  let x = 0;
  let y = 0;
  let n = 0;
  for (const u of s.units) {
    const k = s.tick - u.hit < 60 ? 12 : u.type === 'officer' ? 1 : 0;
    x += u.x * k;
    y += u.y * k;
    n += k;
  }
  return n ? [x / n, y / n + 2] : [44, 44];
}

/** Achter het menu speelt de computer een echte partij tegen zichzelf. */
function attract() {
  game?.dispose();
  game = null;
  coach = null;
  match?.close();
  const n = seed();
  match = new Match(matchCfg(n, [
    { name: '', faction: 'keer', team: 0, ai: 'hard' }, { name: '', faction: 'rider', team: 1, ai: 'hard' },
  ], drawMap('any', n)), 0, { role: 'local' });
  // een stuk vooruitspoelen, zodat er meteen iets te zien is
  for (let i = 0; i < 80; i++) match.update(1 + i * 1999);
  match.onEvents = (e) => view.onTick(match.sim, e);
  view.load(match.sim, -1);
  view.dist = 27;
  const [x, y] = action();
  view.tx = x;
  view.ty = y;
}

function menu() {
  if (game || !match) attract();
  show(h('div', 'screen title', h('div', 'titlebox',
    el('h1', '', 'Stormland'),
    el('p', 'tag', 'Het weer verandert het slagveld. Je officieren vechten zelf.'),
    ...(trained() ? [] : [button('Oefenmissie: leer het in vijf minuten', training)]),
    button('Tegen de computer', skirmish),
    ...(PREVIEW ? [el('p', 'fine', 'Samen online spelen werkt alleen in de versie op GitHub Pages.')] : [button('Samen online', () => online())]),
    ...(trained() ? [button('Oefenmissie', training, 'big quiet')] : []),
    button('Uitleg', () => help(), 'big quiet'),
  )));
}

function factionPick(now: Faction, f: (q: Faction) => void) {
  const box = el('div', 'factions');
  const draw = (cur: Faction) => {
    box.replaceChildren(...(Object.keys(FACTIONS) as Faction[]).map((k) => {
      const d = FACTIONS[k];
      const b = h('button', `faction ${k}${k === cur ? ' on' : ''}`, el('b', '', d.name), el('p', '', d.line), h('ul', '', ...d.traits.map((t) => el('li', '', t))));
      b.setAttribute('aria-pressed', String(k === cur));
      b.onclick = () => {
        audio.unlock();
        audio.play('click');
        f(k);
        draw(k);
      };
      return b;
    }));
  };
  draw(now);
  return box;
}

/** Kaartvoorbeeld, getekend met de echte kaartgenerator. */
const previews = new Map<string, HTMLCanvasElement>();
function preview(m: MapId | 'any'): HTMLElement {
  if (m === 'any') return el('span', 'mappic any', '?');
  let c = previews.get(m);
  if (!c) {
    const g = generateMap(11, 1, m);
    c = document.createElement('canvas');
    c.width = g.w;
    c.height = g.h;
    const x = c.getContext('2d')!;
    const img = x.createImageData(g.w, g.h);
    const col: Record<number, number[]> = { [T.GRASS]: [88, 112, 72], [T.SAND]: [176, 148, 100], [T.ROCK]: [92, 90, 92], [T.TREE]: [48, 74, 54], [T.RIVER]: [62, 164, 204], [T.BRIDGE]: [240, 232, 214] };
    g.tiles.forEach((t, i) => img.data.set([...(g.res[i] ? [110, 240, 215] : col[t]), 255], i * 4));
    x.putImageData(img, 0, 0);
    previews.set(m, c);
  }
  // een kopie, want het scherm kan opnieuw opgebouwd worden
  const n = document.createElement('canvas');
  n.width = c.width;
  n.height = c.height;
  n.className = 'mappic';
  n.getContext('2d')!.drawImage(c, 0, 0);
  return n;
}
function mapPick(now: MapId | 'any', f: ((m: MapId | 'any') => void) | null) {
  const box = el('div', 'maps');
  const draw = (cur: MapId | 'any') => {
    box.replaceChildren(...(['any', ...MAP_IDS] as const).filter((m) => f || m === cur).map((m) => {
      const b = h(f ? 'button' : 'div', `mapcard${m === cur ? ' on' : ''}`, preview(m), h('span', '', el('b', '', MAP_TEXT[m].name), el('small', '', MAP_TEXT[m].info)));
      if (f) {
        b.setAttribute('aria-pressed', String(m === cur));
        b.onclick = () => {
          audio.unlock();
          audio.play('click');
          f(m);
          draw(m);
        };
      }
      return b;
    }));
  };
  draw(now);
  return box;
}

function skirmish() {
  const levels = el('div', 'levels');
  const draw = () =>
    levels.replaceChildren(...(Object.keys(LEVEL_TEXT) as Difficulty[]).map((k) => {
      const b = h('button', `level${k === last.level ? ' on' : ''}`, el('b', '', LEVEL_TEXT[k].name), el('span', '', LEVEL_TEXT[k].info));
      b.onclick = () => {
        audio.unlock();
        audio.play('click');
        last.level = k;
        draw();
      };
      return b;
    }));
  draw();
  show(sheet('Tegen de computer', menu, el('h3', '', 'Jouw kant'), factionPick(last.faction, (f) => (last.faction = f)), el('h3', '', 'Kaart'), mapPick(last.map, (m) => (last.map = m)), el('h3', '', 'Tegenstander'), levels, button('Start', startLocal, 'big go')));
}
function startLocal() {
  remember();
  match.close();
  const n = seed();
  begin(new Match(matchCfg(n, [
    { name: 'Jij', faction: last.faction, team: 0 },
    { name: '', faction: last.faction === 'keer' ? 'rider' : 'keer', team: 1, ai: last.level },
  ], drawMap(last.map, n)), 0, { role: 'local' }));
}

// --- uitleg ---

const looks = new Map<Faction, Record<string, string>>();
/** Naslagwerk in hoofdstukken; ook te openen tijdens het spelen. */
function help(back: () => void = menu) {
  const p = (t: string, d: string) => h('div', 'tip', el('b', '', t), el('p', '', d));
  const touch = matchMedia('(pointer: coarse)').matches;
  const list = (keys: (UnitType | BuildingType)[]) =>
    h('div', 'entries', ...keys.map((k) => {
      const d = k in UNITS ? UNITS[k as UnitType] : BUILDINGS[k as BuildingType];
      const text = k in UNITS ? UNIT_TEXT[k as UnitType] : BUILDING_TEXT[k as BuildingType];
      const f = d.faction ?? last.faction;
      if (!looks.has(f)) looks.set(f, view.thumbs(f, TEAM_COLORS[0][0]));
      const need = d.needs ? `Nodig: ${BUILDING_TEXT[d.needs].name.toLowerCase()}` : '';
      return h('div', 'entry', el('span', '', `<img alt="" src="${looks.get(f)![k]}">`), h('span', '',
        el('b', '', `${text.name}${d.cost ? `<i>${d.cost}</i>` : ''}`), el('small', '', text.info),
        ...(d.faction ? [el('small', 'own', `Alleen ${FACTIONS[d.faction].name}`)] : []), ...(need ? [el('small', '', need)] : [])));
    }));
  const chapters: [string, () => Node[]][] = [
    ['Basis', () => [
      p('Win', 'Vernietig alle gebouwen van je tegenstander. Torens en bliksemafleiders tellen niet mee.'),
      p('Fulguriet is je geld', 'Je oogsters halen de groene kristallen op en brengen ze naar de raffinaderij. Bliksem en zandstormen leggen nieuwe velden aan, dus je inkomen volgt het weer.'),
      p('Houd stroom over', 'Staat het getal naast de bliksemschicht in het rood, dan bouw en schiet je half zo snel. Bouw dan een windturbine bij.'),
      p('Goede start', 'Windturbine, raffinaderij, kazerne, fabriek. Zet daarna een geschuttoren aan de kant van de rivier.'),
      p('Troepen herstellen', 'Beschadigde troepen knappen vanzelf op bij je hoofdkwartier. Een herstelplaats doet dat ook elders in je basis.'),
    ]],
    ['Bediening', () => (touch
      ? [p('Kijken', 'Schuif met één vinger, zoom met twee. Tik op het kaartje om ergens heen te springen.'), p('Kiezen', 'Tik op een eenheid. Dubbeltik kiest alle eenheden van dat type. Met de knop met het kader sleep je een vak om je troepen. Lang drukken laat je selectie los.'), p('Sturen', 'Tik op de grond om erheen te gaan, of op een vijand om die aan te vallen.'), p('Bouwen', 'Tik op een kaartje onderaan, tik op de plek en dan op Bouw hier. Veeg opzij voor meer kaartjes.')]
      : [p('Kijken', 'Pijltjestoetsen of de schermrand om te schuiven, het wieltje om te zoomen.'), p('Kiezen', 'Klik op een eenheid of sleep een kader. Dubbelklik kiest alle eenheden van dat type.'), p('Sturen', 'Rechtsklik op de grond of op een vijand.'), p('Toetsen', 'A: aanvallen, S: stop, Q: hele leger, H: basis, 1 tot 3: officieren, E: vaardigheid van de gekozen officier, Ctrl+4 tot 9: groep maken, spatie: laatste alarm.')])],
    ['Officieren', () => [
      p('Ze vechten zelf', 'Tik op een officier links in beeld en geef een opdracht: val aan, houd stand, plunder of bewaak. Nieuwe troepen sluiten aan bij de officier met het vinkje.'),
      ...(Object.keys(TRAIT_TEXT) as Trait[]).map((t) => p(`${TRAIT_TEXT[t].name}: ${ABILITY_TEXT[t].name}`, `${TRAIT_TEXT[t].info}. Vaardigheid: ${ABILITY_TEXT[t].info}.`)),
      p('Ze leren', 'Wie veel tanks uitschakelt, wordt beter tegen voertuigen. Wie stormen overleeft, heeft er minder last van. Elke officier leert hoogstens drie lessen per partij.'),
      p('Moreel en vetes', 'Winst maakt ze dapperder, verlies voorzichtiger. Ze onthouden wie hen versloeg en doen die troepen meer schade.'),
      p('Voorstellen', 'Een officier zonder opdracht stelt soms zelf iets voor. Kies Doe maar of Nee.'),
    ]],
    ['Weer', () => [
      p('Kijk vooruit', 'Tijdens de droogte zie je bovenaan welk weer eraan komt. De rivier is dan droog en je steekt overal over.'),
      p('Onweer', 'De rivier loopt vol. Alleen de bruggen blijven over, en wie in de bedding staat, verdrinkt. Bliksem raakt troepen en gebouwen; een bliksemafleider maakt er geld van.'),
      p('Zandstorm', 'In het zand zie je ongeveer half zo ver. Het zand legt fulguriet bloot.'),
      p('Vorst', 'Je kunt overal over het ijs, maar iedereen is trager en fulguriet groeit sneller. Ga van het ijs af voor de dooi komt.'),
      p('Mist', 'Iedereen ziet veel minder ver. Goed voor een verrassingsaanval.'),
      p('Weer als wapen', 'Met een weertoren stuur je de storm, roep je bliksem op of keer je het water. Dat laatste breekt ook het ijs.'),
    ]],
    ['Troepen', () => [p('Wat is waar goed tegen?', 'Schutters en verkenners tegen infanterie, raketten en tanks tegen voertuigen, houwitsers tegen gebouwen.'), list((Object.keys(UNITS) as UnitType[]).filter((u) => u !== 'officer'))]],
    ['Gebouwen', () => [list(Object.keys(BUILDINGS) as BuildingType[])]],
  ];
  const nav = el('nav', 'book');
  const page = el('div', 'chapter');
  const open = (i: number) => {
    nav.replaceChildren(...chapters.map(([name], k) => {
      const b = el('button', k === i ? 'on' : '', name);
      b.setAttribute('aria-pressed', String(k === i));
      b.onclick = () => {
        audio.unlock();
        audio.play('click');
        open(k);
      };
      return b;
    }));
    page.replaceChildren(...chapters[i][1]());
  };
  open(0);
  show(sheet('Uitleg', back, nav, page));
}

// --- oefenmissie ---

const TRAINED = 'stormland.geoefend';
const trained = () => {
  try {
    return localStorage.getItem(TRAINED) === '1';
  } catch {
    return false;
  }
};
function training() {
  match.close();
  begin(trainingMatch());
  game!.coached = true;
  coach = new Tutorial(match, view, game!);
  game!.onEnd = (won) => {
    coach = null;
    if (won) {
      try {
        localStorage.setItem(TRAINED, '1');
      } catch { /* geen opslag */ }
    }
    show(sheet(won ? 'Oefenmissie geslaagd' : 'Oefenmissie gestopt', null,
      el('p', '', won ? 'De buitenpost is gevallen. Je weet nu genoeg voor een echte partij. Begin met een makkelijke tegenstander: die laat je rustig opbouwen.' : 'Geen probleem. Je kunt de missie zo vaak spelen als je wilt.'),
      h('div', 'stack', won ? button('Tegen de computer', skirmish, 'big go') : button('Opnieuw proberen', training, 'big go'), button('Lees de uitleg', () => help()), button('Naar het hoofdmenu', menu))));
  };
}

// --- samen online ---

function nameField() {
  const i = el('input') as HTMLInputElement;
  i.maxLength = 16;
  i.placeholder = 'Je naam';
  i.value = playerName;
  i.setAttribute('aria-label', 'Je naam');
  i.oninput = () => (playerName = i.value);
  return i;
}
function online(prefill = '') {
  const code = el('input', 'code') as HTMLInputElement;
  code.maxLength = 7;
  code.placeholder = 'CODE';
  code.value = typeof prefill === 'string' ? prefill : '';
  code.setAttribute('aria-label', 'Uitnodigingscode');
  code.autocapitalize = 'characters';
  code.autocomplete = 'off';
  const go = () => {
    const c = cleanCode(code.value);
    if (c.length === 6) void enter(c, false);
    else code.focus();
  };
  code.onkeydown = (e) => e.key === 'Enter' && go();
  show(sheet('Samen online', menu,
    h('label', 'field', el('span', '', 'Je naam'), nameField()),
    h('div', 'two',
      h('div', 'opt', el('h3', '', 'Nieuwe partij'), el('p', '', 'Je krijgt een code om te delen. Tegen elkaar of samen tegen de computer, met maximaal vier spelers.'), button('Maak een partij', () => void enter(makeCode(), true), 'big go')),
      h('div', 'opt', el('h3', '', 'Meedoen'), el('p', '', 'Vul de code in die je hebt gekregen.'), h('div', 'join', code, button('Doe mee', go, 'big')))),
    el('p', 'fine', 'Jullie toestellen maken rechtstreeks verbinding. Op sommige mobiele of bedrijfsnetwerken lukt dat niet; probeer dan wifi.'),
  ));
}

function problem(text: string) {
  lobby?.close();
  lobby = null;
  show(sheet('Dat lukte niet', menu, el('p', '', text), button('Probeer opnieuw', () => online())));
}

async function enter(code: string, host: boolean) {
  remember();
  const wait = el('p', 'waiting', host ? 'Partij wordt klaargezet' : 'Zoeken naar de partij');
  show(sheet(host ? 'Nieuwe partij' : 'Meedoen', () => {
    lobby?.close();
    lobby = null;
    online();
  }, wait));
  const mine = screen;
  let net;
  try {
    net = await openRoom(code);
  } catch {
    if (screen === mine) problem('De verbinding kon niet worden opgezet. Controleer je internet.');
    return;
  }
  if (screen !== mine) return net.close();
  const l = (lobby = new Lobby(net, host, { name: playerName || (host ? 'Gastheer' : 'Gast'), faction: last.faction }));
  l.map = last.map;
  let found = host;
  l.onChange = () => {
    found = true;
    if (lobby === l && !l.match) room(l, code);
  };
  l.onRefused = (why) => {
    if (lobby !== l) return;
    problem({ full: 'Deze partij zit vol.', proto: 'Jullie hebben niet dezelfde versie van het spel. Ververs allebei de pagina.', started: 'Deze partij is al begonnen.', hostleft: 'De gastheer heeft de partij verlaten.' }[why] ?? 'De verbinding is verbroken.');
  };
  l.onStart = (m) => {
    lobby = null;
    begin(m);
  };
  net.onProblem = (why) => {
    if (lobby !== l || l.match) return;
    if (why === 'peer-connect-failed') {
      const t = 'Jullie toestellen vonden elkaar, maar kregen geen rechtstreekse verbinding. Probeer het op wifi of een ander netwerk.';
      if (host) warn = t;
      else return problem(t);
      room(l, code);
    } else if (why === 'relay-failed') problem('De openbare kennismakingsservers zijn niet bereikbaar. Probeer het straks opnieuw.');
  };
  warn = '';
  if (host) room(l, code);
  else setTimeout(() => {
    if (!found && lobby === l) wait.textContent = 'Nog niets gevonden. Klopt de code, en staat de partij bij de ander nog open?';
  }, 15000);
}
let warn = '';

function room(l: Lobby, code: string) {
  const link = `${location.origin}${location.pathname}?join=${code}${location.search.includes('relay=') ? `&relay=${encodeURIComponent(new URLSearchParams(location.search).get('relay')!)}` : ''}`;
  const share = button('Deel uitnodiging', async () => {
    const data = { title: 'Stormland', text: `Speel mee met Stormland, code ${code}`, url: link };
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share(data);
      else {
        await navigator.clipboard.writeText(link);
        share.textContent = 'Link gekopieerd';
        setTimeout(() => (share.textContent = 'Deel uitnodiging'), 1800);
      }
    } catch { /* geannuleerd */ }
  }, 'big');
  const seat = (i: number) => {
    const s = l.slots[i];
    const color = TEAM_COLORS[s.team][l.slots.slice(0, i).filter((q) => q.team === s.team && (q.kind === 'human' || q.kind === 'ai')).length];
    const label = s.kind === 'human' ? s.name + (i === l.you ? ' (jij)' : '') : s.kind === 'ai' ? 'Computer' : s.kind === 'open' ? 'Vrije plaats' : 'Dicht';
    const sub = s.kind === 'human' ? FACTIONS[s.faction].name : s.kind === 'ai' ? `${LEVEL_TEXT[s.level].name}, ${FACTIONS[s.faction].name}` : l.isHost ? 'Tik om te wijzigen' : s.kind === 'open' ? 'Wacht op een speler' : '';
    const n = el(l.isHost && s.kind !== 'human' ? 'button' : 'div', `seat ${s.kind}`);
    const dot = el('i');
    dot.style.background = s.kind === 'human' || s.kind === 'ai' ? color : 'transparent';
    const b = el('b');
    b.textContent = label;
    n.append(dot, h('span', '', b, el('small', '', sub)));
    if (n.tagName === 'BUTTON') n.onclick = () => {
      audio.play('click');
      l.cycle(i);
    };
    return n;
  };
  const side = (t: number) => h('div', 'team', el('h3', '', t ? 'Oostkant' : 'Westkant'), ...l.slots.map((s, i) => (s.team === t ? seat(i) : '')).filter(Boolean));
  const kids: (Node | string)[] = [
    h('div', 'invite', h('div', '', el('span', '', 'Uitnodigingscode'), el('strong', '', code)), share),
    h('div', 'two', side(0), side(1)),
  ];
  if (l.isHost) kids.push(h('div', 'row', button('Tegen elkaar', () => l.preset(false), 'small'), button('Samen tegen de computer', () => l.preset(true), 'small'), button('Wissel van kant', () => l.swapSide(), 'small')));
  else kids.push(h('div', 'row', button('Wissel van kant', () => l.swapSide(), 'small')));
  kids.push(factionPick(l.slots[l.you]?.faction ?? last.faction, (f) => {
    last.faction = f;
    l.setFaction(f);
  }));
  kids.push(el('h3', '', 'Kaart'), mapPick(l.map, l.isHost ? (m) => {
    last.map = m;
    l.setMap(m);
  } : null));
  if (warn) kids.push(el('p', 'fine bad', warn));
  if (l.isHost) {
    const b = button(l.canStart ? 'Start de partij' : 'Wacht op een tegenstander', () => l.start(seed()), 'big go') as HTMLButtonElement;
    b.disabled = !l.canStart;
    kids.push(b);
  } else kids.push(el('p', 'waiting', 'Wachten tot de gastheer start'));
  const top = screen?.querySelector('.sheet')?.scrollTop ?? 0;
  show(sheet('Wachtkamer', () => {
    l.close();
    lobby = null;
    online();
  }, ...kids));
  screen!.querySelector('.sheet')!.scrollTop = top;
}

// --- partij ---

function begin(m: Match) {
  audio.unlock();
  show(null);
  game?.dispose();
  coach = null;
  match = m;
  const g = (game = new GameUi(m, view, audio));
  ui.append(g.root);
  m.onEvents = (e) => {
    view.onTick(m.sim, e);
    g.onEvents(e);
  };
  m.onNotice = (k, p) => {
    if (k === 'left') g.toast(`${g.nameOf(p!)} is weg. De computer neemt het over.`, undefined, 'warn');
    else if (k === 'hostleft') g.toast('De gastheer is weg. Je speelt verder tegen de computer.', undefined, 'warn');
    else if (m.link.role === 'guest') g.toast('Partij opnieuw gelijkgezet');
  };
  g.onMenu = pause;
  g.onEnd = (won) => end(won);
}

function pause() {
  match.paused = true;
  const online = match.online;
  const sound = button(audio.on ? 'Geluid uit' : 'Geluid aan', () => {
    audio.toggle();
    sound.textContent = audio.on ? 'Geluid uit' : 'Geluid aan';
  });
  const back = () => {
    match.paused = false;
    show(null);
  };
  const kids: Node[] = [];
  if (online) kids.push(el('p', '', 'Online loopt de partij gewoon door.'));
  kids.push(button('Verder spelen', back, 'big go'), sound);
  if (!online) {
    const sp = button(`Speelsnelheid: ${speedName()}`, () => {
      match.speed = match.speed === 1 ? 1.5 : match.speed === 1.5 ? 2 : match.speed === 2 ? 0.7 : 1;
      sp.textContent = `Speelsnelheid: ${speedName()}`;
    });
    kids.push(sp);
  }
  kids.push(button('Uitleg', () => help(pause)));
  kids.push(button(coach ? 'Stop de oefenmissie' : 'Geef op', () => {
    back();
    match.issue({ k: 'resign' });
  }), button('Naar het hoofdmenu', () => {
    match.paused = false;
    menu();
  }, 'big quiet'));
  show(sheet('Pauze', null, h('div', 'stack', ...kids)));
}
const speedName = () => ({ 0.7: 'rustig', 1: 'normaal', 1.5: 'vlot', 2: 'dubbel' })[match.speed] ?? '';

function end(won: boolean) {
  const s = match.sim.s;
  const t = Math.floor(s.tick / 10);
  const table = el('table', 'stats', '<thead><tr><th>Speler</th><th>Getraind</th><th>Verslagen</th><th>Verloren</th><th>Fulguriet</th></tr></thead>');
  const body = el('tbody');
  s.players.forEach((p, i) => {
    const r = el('tr');
    const n = el('td');
    n.textContent = p.name || 'Computer';
    n.style.color = playerColor(s, i);
    r.append(n, ...[p.stats.made, p.stats.kills, p.stats.lost, Math.round(p.stats.mined)].map((v) => el('td', '', String(v))));
    body.append(r);
  });
  table.append(body);
  const local = !match.online;
  const crew = h('div', 'crew', ...s.players[match.me].officers.map((o) => h('div', '',
    el('span', 'face', face(o.trait, o.name)),
    h('p', '', el('b', '', officerName(o)),
      el('span', '', `niveau ${o.lvl}, ${o.kills} verslagen, ${o.lost} verloren`),
      el('span', '', o.lessons.length ? `Geleerd: ${o.lessons.map((l) => LESSON_TEXT[l].name).join(', ')}` : 'Nog geen lessen geleerd')))));
  show(sheet(won ? 'Gewonnen' : 'Verloren', null,
    el('p', '', `${won ? 'Het stormland is van jou' : 'De vijand houdt het stormland'} na ${Math.floor(t / 60)} minuten en ${t % 60} seconden.`),
    table, crew,
    h('div', 'stack', ...(local ? [button('Nog een keer', skirmish, 'big go')] : []), button('Naar het hoofdmenu', menu, local ? 'big' : 'big go')),
  ));
}

// --- hoofdlus ---

let prev = performance.now();
function loop(now: number) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - prev) / 1000);
  prev = now;
  match.update(now);
  if (!game) {
    // rustige camera langs de actie
    const [x, y] = action();
    view.tx += (x - view.tx) * dt * 0.25;
    view.ty += (y - view.ty) * dt * 0.25;
    if (match.sim.s.winner >= 0) attract();
  }
  game?.frame(now, dt);
  if (!match.paused) coach?.frame(now);
  view.render(match.sim, match.alpha, dt);
  game?.drawOverlay(match.alpha);
}

// Browsers knijpen timers op de achtergrond af; een worker tikt door, zodat een host zijn gasten niet ophoudt.
try {
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),100)'], { type: 'text/javascript' })));
  w.onmessage = () => document.hidden && match?.online && match.update(performance.now());
} catch { /* dan alleen als het tabblad zichtbaar is */ }
document.addEventListener('visibilitychange', () => {
  if (document.hidden && match && !match.online && game && !match.paused && match.sim.s.winner < 0) pause();
});
addEventListener('resize', () => !game && view.resize());
addEventListener('pointerdown', () => audio.unlock(), { capture: true });
for (const t of ['gesturestart', 'dblclick']) document.addEventListener(t, (e) => e.preventDefault());

menu();
const join = new URLSearchParams(location.search).get('join');
if (join) online(cleanCode(join));
document.fonts?.load('600 14px "Saira Condensed"').catch(() => {});
requestAnimationFrame(loop);
// Voor automatische tests en foutzoeken in de console.
(window as unknown as { stormland: object }).stormland = { get match() { return match; }, get view() { return view; }, get game() { return game; }, get coach() { return coach; } };
