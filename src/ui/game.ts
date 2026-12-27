// Eén lopende partij op het scherm: bediening, paneel, meldingen.
import { BUILDINGS, LEVEL_XP, MAX_LEVEL, MAX_OFFICERS, OFFICER_COST, PHASES, POWERS, TPS, UNITS } from '../sim/rules';
import type { BuildingType, PowerType, Trait, UnitType } from '../sim/rules';
import type { Building, Cmd, OfficerMode, SimEvent, Unit } from '../sim/state';
import { ABILITY, active, officerKey } from '../sim/character';
import { propose } from '../ai/advisor';
import type { Proposal } from '../ai/advisor';
import type { Match } from '../net/match';
import type { View } from '../render/view';
import { playerColor } from '../render/view';
import { T } from '../sim/mapgen';
import * as THREE from 'three';
import {
  ABILITY_TEXT, BUILDING_TEXT, LESSON_TEXT, MODE_TEXT, PLAN_TEXT, POWER_TEXT, REPORTS, SKY_TEXT, STATE_TEXT, TRAIT_TEXT, UNIT_TEXT, officerName,
} from '../theme';
import type { Audio } from './audio';
import { ICON, el, h } from './dom';

type Tab = 'build' | 'inf' | 'veh' | 'sky';
type Mode =
  | { m: 'normal' }
  | { m: 'place'; b: BuildingType; x: number; y: number; set: boolean }
  | { m: 'order'; o: number; order: OfficerMode }
  | { m: 'power'; p: PowerType }
  | { m: 'amove' | 'walk' | 'box' | 'rally' };

const TABS: { id: Tab; name: string }[] = [
  { id: 'build', name: 'Gebouwen' }, { id: 'inf', name: 'Infanterie' }, { id: 'veh', name: 'Voertuigen' }, { id: 'sky', name: 'Weer' },
];
const ORDERS: OfficerMode[] = ['attack', 'hold', 'raid', 'guard', 'free'];
const isTouch = () => matchMedia('(pointer: coarse)').matches;

export class GameUi {
  root = el('div', 'game');
  onMenu: () => void = () => {};
  onEnd: (won: boolean) => void = () => {};
  private mode: Mode = { m: 'normal' };
  private sel = new Set<number>();
  private groups = new Map<string, number[]>();
  private openOfficer = -1;
  private thumbs: Record<string, string>;
  private overlay = el('canvas', 'overlay') as HTMLCanvasElement;
  private map = el('canvas', 'map') as HTMLCanvasElement;
  private mapBase: ImageData | null = null;
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number; btn: number; moved: boolean }>();
  private box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private pinch = 0;
  private mouse = { x: -1, y: -1, inside: false };
  private keys = new Set<string>();
  private lastTap = { t: 0, id: 0 };
  private lastAlert: { x: number; y: number } | null = null;
  private pings: { x: number; y: number; t: number; c: string }[] = [];
  private orders = new Map<number, { x: number; y: number }>();
  private fly: { x: number; y: number } | null = null;
  private r: Record<string, HTMLElement> = {};
  private cards = new Map<string, HTMLElement>();
  private offs: HTMLElement[] = [];
  /** Voorstel van een officier dat op antwoord wacht. */
  private plan: (Proposal & { until: number }) | null = null;
  private planAt = 40 * TPS;
  private quiet = new Map<string, number>();
  private uiAt = 0;
  private mapAt = 0;
  private goal = 0;
  private ended = false;
  private tab: Tab = 'build';
  /** Oefenmissie: geen eigen doelenlijst, geen voorstellen en geen extra officieren. */
  coached = false;
  private off: (() => void)[] = [];

  constructor(private match: Match, private view: View, private audio: Audio) {
    const p = this.me;
    this.thumbs = view.thumbs(p.faction, playerColor(this.s, match.me));
    this.build();
    this.bind();
    view.team = p.team;
    view.load(match.sim, p.team);
    view.tx = p.sx;
    view.ty = p.sy - 1;
    view.dist = innerWidth < innerHeight ? 34 : 29;
    this.keep();
    this.drawMapBase();
    this.refresh();
    this.say(0, 'hello');
  }
  private get sim() {
    return this.match.sim;
  }
  private get s() {
    return this.match.sim.s;
  }
  private get me() {
    return this.s.players[this.match.me];
  }
  private issue(c: Cmd) {
    this.match.issue(c);
  }

  // --- opbouw ---

  private build() {
    const r = this.r;
    const btn = (cls: string, html: string, title: string, f: () => void) => {
      const b = el('button', cls, html);
      b.title = title;
      b.setAttribute('aria-label', title);
      b.onclick = () => {
        this.audio.play('click');
        f();
      };
      return b;
    };
    r.credits = el('b');
    r.power = el('b');
    r.powerBox = h('div', 'stat', ICON.power, r.power);
    r.charge = el('i');
    r.phase = el('b');
    r.phaseInfo = el('span');
    r.clock = el('i');
    r.dial = el('div', 'dial', '<i></i>');
    r.weather = h('div', 'weather', r.dial, h('div', 'wtext', h('div', '', r.phase, r.clock), r.phaseInfo));
    r.weather.onclick = () => this.jump(this.s.weather.x, this.s.weather.y);
    r.creditBox = h('div', 'stat glass', ICON.glass, r.credits);
    const top = h('header', 'top', h('div', 'stats', r.creditBox, r.powerBox), r.weather, btn('icon', ICON.menu, 'Menu', () => this.onMenu()));

    r.officers = el('div', 'officers');
    r.pointer = btn('storm-at', ICON.bolt, 'Naar de storm', () => this.jump(this.s.weather.x, this.s.weather.y));
    r.feed = el('div', 'feed');
    r.feed.setAttribute('aria-live', 'polite');
    r.goal = el('div', 'goal');
    r.hint = el('div', 'hint');
    r.sel = el('div', 'sel');

    const tabs = el('nav', 'tabs');
    for (const t of TABS) {
      const b = btn('tab', t.name, t.name, () => this.setTab(t.id));
      r[`tab_${t.id}`] = b;
      tabs.append(b);
    }
    r.cards = el('div', 'cards');
    const quick = h('div', 'quick',
      btn('icon', ICON.box, 'Selecteer met een kader', () => this.setMode({ m: 'box' })),
      btn('icon', ICON.army, 'Selecteer het hele leger', () => this.selectArmy()),
      btn('icon', ICON.home, 'Naar je basis', () => this.jump(this.me.sx, this.me.sy)));
    const mapWrap = h('div', 'mapwrap', this.map);
    const side = h('aside', 'side', mapWrap, quick, h('div', 'panel', tabs, r.cards));
    this.root.append(this.overlay, r.pointer, top, r.officers, r.goal, r.feed, r.hint, r.sel, side);
    this.map.width = this.map.height = this.s.w * 2;
    this.setTab('build');
    this.layoutOfficers();
  }

  /** Wat de speler nu gekozen of open heeft; voor de begeleider. */
  look() {
    const m = this.mode;
    return { sel: this.sel, tab: this.tab as string, open: this.openOfficer, placing: m.m === 'place' ? m.b : null, ordering: m.m === 'order' && m.order === 'attack' };
  }
  /** Schermdeel bij een naam, zodat de begeleider het kan laten oplichten. */
  find(key: string): HTMLElement | null {
    const [kind, id] = key.split(':');
    if (kind === 'tab') return this.r[`tab_${id}`] ?? null;
    if (kind === 'card') return this.cards.get(id) ?? null;
    if (kind === 'ok') return this.r.hint.querySelector('.ok');
    if (kind === 'weather') return this.r.weather;
    const o = this.offs[0];
    return !o ? null : o.querySelector(kind === 'ability' ? '.ability' : kind === 'order' ? `.ord[data-m="${id}"]` : '.offmain');
  }
  closeOfficer() {
    this.setMode({ m: 'normal' });
    this.refresh();
  }
  click() {
    this.audio.play('click');
  }

  private setTab(t: Tab) {
    this.tab = t;
    for (const q of TABS) this.r[`tab_${q.id}`].classList.toggle('on', q.id === t);
    this.cards.clear();
    const box = this.r.cards;
    box.replaceChildren();
    const add = (key: string, name: string, info: string, cost: string, img: string, tap: () => void, right?: () => void) => {
      const c = h('button', 'card', el('span', 'pic', img), el('span', 'name', name), el('span', 'cost', cost), el('span', 'badge'), el('span', 'why'));
      c.title = `${name}: ${info}`;
      let long = 0;
      c.onclick = () => {
        if (long < 0) {
          long = 0;
          return;
        }
        if (c.classList.contains('locked')) {
          this.audio.play('deny');
          this.toast(c.dataset.why || 'Nog niet beschikbaar');
          return;
        }
        this.audio.play('click');
        tap();
      };
      if (right) {
        c.oncontextmenu = (e) => {
          e.preventDefault();
          right();
          long = e.button === 2 ? 0 : -1;
        };
        c.append(h('span', 'minus', '−'));
        (c.lastChild as HTMLElement).onclick = (e) => {
          e.stopPropagation();
          right();
        };
      }
      box.append(c);
      this.cards.set(key, c);
    };
    const img = (k: string) => `<img alt="" draggable="false" src="${this.thumbs[k]}">`;
    if (t === 'build')
      for (const b of Object.keys(BUILDINGS) as BuildingType[]) {
        if (!BUILDINGS[b].buildable || (BUILDINGS[b].faction ?? this.me.faction) !== this.me.faction) continue;
        add(b, BUILDING_TEXT[b].name, BUILDING_TEXT[b].info, String(BUILDINGS[b].cost), img(b), () => {
          const c = this.view.toWorld(innerWidth / 2, innerHeight / 2);
          const n = BUILDINGS[b].size;
          this.setMode({ m: 'place', b, ...this.freeSpot(b, Math.floor(c.x - n / 2), Math.floor(c.y - n / 2)), set: isTouch() });
        });
      }
    else if (t === 'sky')
      for (const p of Object.keys(POWERS) as PowerType[])
        add(p, POWER_TEXT[p].name, POWER_TEXT[p].info, `${POWERS[p].cost} lading`, ICON[p], () => {
          if (p === 'river') this.issue({ k: 'power', p, x: 1, y: 1 });
          else this.setMode({ m: 'power', p });
        });
    else
      for (const u of Object.keys(UNITS) as UnitType[]) {
        const d = UNITS[u];
        if (u === 'officer' || (d.from === 'barracks') !== (t === 'inf') || (d.faction && d.faction !== this.me.faction)) continue;
        add(u, UNIT_TEXT[u].name, UNIT_TEXT[u].info, String(d.cost), img(u), () => this.issue({ k: 'train', u }), () => this.issue({ k: 'cancel', u }));
      }
    box.scrollLeft = 0;
    this.refresh();
  }

  /** Dichtstbijzijnde plek waar dit gebouw mag staan, als beginpunt op een touchscreen. */
  private freeSpot(b: BuildingType, x: number, y: number) {
    for (let r = 0; r < 14; r++)
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (Math.max(Math.abs(i), Math.abs(j)) === r && this.sim.canPlace(this.match.me, b, x + i, y + j)) return { x: x + i, y: y + j };
    return { x, y };
  }

  private layoutOfficers() {
    const box = this.r.officers;
    box.replaceChildren();
    this.offs = this.me.officers.map((o, i) => {
      const c = el('div', 'off');
      c.style.setProperty('--i', String(i));
      const name = officerName(o);
      const main = h('button', 'offmain', el('span', 'face', face(o.trait, o.name)), h('span', 'offtext', el('b', '', name.split(' ').slice(1).join(' ')), el('span', 'st'), el('span', 'bar', '<i></i>')));
      main.firstElementChild!.append(el('span', 'lvl'));
      main.title = `${name}, ${TRAIT_TEXT[o.trait].name.toLowerCase()}: ${TRAIT_TEXT[o.trait].info}`;
      main.onclick = () => {
        this.audio.play('click');
        if (this.openOfficer === i) this.openOfficer = -1;
        else {
          this.openOfficer = i;
          this.selectOfficer(i);
        }
        this.refresh();
      };
      const menu = el('div', 'orders');
      for (const m of ORDERS) {
        const b = h('button', 'ord', ICON[m], h('span', '', el('b', '', MODE_TEXT[m].name), el('small', '', MODE_TEXT[m].info)));
        b.dataset.m = m;
        b.onclick = () => {
          this.audio.play('click');
          this.openOfficer = -1;
          if (m === 'attack' || m === 'hold' || m === 'raid') this.setMode({ m: 'order', o: i, order: m });
          else this.officerOrder(i, m, this.me.sx, this.me.sy);
          this.refresh();
        };
        menu.append(b);
      }
      const rec = h('button', 'rec', el('span', 'check'), 'Nieuwe troepen hierheen');
      rec.onclick = () => {
        this.audio.play('click');
        this.issue({ k: 'recruit', o: this.me.recruit === i ? -1 : i });
      };
      menu.append(
        h('div', 'mind', el('p', 'trait', `<b>${TRAIT_TEXT[o.trait].name}</b> ${TRAIT_TEXT[o.trait].info}`),
          h('div', 'gauge', el('span', '', 'Moreel'), el('span', 'bar mood', '<i></i>'), el('span', 'moodtext')),
          h('div', 'gauge', el('span', '', 'Ervaring'), el('span', 'bar xp', '<i></i>'), el('span', 'xptext')),
          el('div', 'lessons')),
        rec);
      const ab = h('button', 'ability', ICON[o.trait]);
      ab.title = `${ABILITY_TEXT[o.trait].name}: ${ABILITY_TEXT[o.trait].info}${isTouch() ? '' : ' (E bij geselecteerde officier)'}`;
      ab.setAttribute('aria-label', ab.title);
      ab.onclick = () => {
        // Nog niet klaar? Dan leggen we uit wat de knop doet.
        const now = this.me.officers[i];
        if (now.unit && now.abReady <= this.s.tick) this.issue({ k: 'ability', o: i });
        else this.toast(`${ABILITY_TEXT[o.trait].name}: ${ABILITY_TEXT[o.trait].info}. ${now.unit ? `Klaar over ${Math.ceil((now.abReady - this.s.tick) / TPS)} s` : 'Officier is er niet'}`);
      };
      const yes = el('button', 'yes', 'Doe maar');
      const no = el('button', 'no', 'Nee');
      yes.onclick = () => this.answer(true);
      no.onclick = () => this.answer(false);
      c.append(h('div', 'offrow', main, ab), h('div', 'plan', el('p'), h('div', '', yes, no)), menu);
      box.append(c);
      return c;
    });
    if (this.me.officers.length < MAX_OFFICERS) {
      const c = el('div', 'off hire');
      const b = h('button', 'offmain', el('span', 'face plus', '+'), h('span', 'offtext', el('b', '', 'Officier'), el('span', 'st', `${OFFICER_COST[this.me.officers.length]}`)));
      const menu = el('div', 'orders');
      for (const t of Object.keys(TRAIT_TEXT) as Trait[]) {
        const q = h('button', 'ord', el('span', 'face', face(t, 1)), h('span', '', el('b', '', TRAIT_TEXT[t].name), el('small', '', TRAIT_TEXT[t].info)));
        q.onclick = () => {
          this.issue({ k: 'hire', trait: t });
          this.openOfficer = -1;
          this.refresh();
        };
        menu.append(q);
      }
      b.onclick = () => {
        this.audio.play('click');
        this.openOfficer = this.openOfficer === 9 ? -1 : 9;
        this.refresh();
      };
      c.append(b, menu);
      box.append(c);
      this.r.hire = c;
    } else delete this.r.hire;
  }

  // --- bediening ---

  private bind() {
    const c = this.overlay;
    const on = <K extends keyof WindowEventMap>(t: EventTarget, k: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k, f as EventListener, o);
      this.off.push(() => t.removeEventListener(k, f as EventListener, o));
    };
    on(c, 'contextmenu', (e) => e.preventDefault());
    on(c, 'pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), btn: e.button, moved: false });
      this.openOfficer = -1;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = Math.hypot(a.x - b.x, a.y - b.y);
        a.moved = b.moved = true;
        this.box = null;
      }
    });
    on(c, 'pointermove', (e) => {
      this.mouse = { x: e.clientX, y: e.clientY, inside: e.pointerType === 'mouse' };
      const p = this.pointers.get(e.pointerId);
      if (!p) {
        if (this.mode.m === 'place' && e.pointerType === 'mouse') this.movePlace(e.clientX, e.clientY);
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (!p.moved && Math.hypot(p.x - p.sx, p.y - p.sy) > (e.pointerType === 'mouse' ? 5 : 11)) p.moved = true;
      if (!p.moved) return;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch > 0 && d > 0) this.zoom(this.pinch / d, (a.x + b.x) / 2, (a.y + b.y) / 2);
        this.pinch = d;
        this.pan(dx / 2, dy / 2);
        return;
      }
      const mouse = e.pointerType === 'mouse';
      if ((mouse && p.btn === 0 && this.mode.m !== 'place') || this.mode.m === 'box') this.box = { x0: p.sx, y0: p.sy, x1: p.x, y1: p.y };
      else if (this.mode.m === 'place' && !mouse) this.movePlace(e.clientX, e.clientY - 40);
      else if (!mouse || p.btn === 1) this.pan(dx, dy);
    });
    const up = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      this.pointers.delete(e.pointerId);
      this.pinch = 0;
      if (this.box) {
        this.selectBox(this.box, e.shiftKey);
        this.box = null;
        if (this.mode.m === 'box') this.setMode({ m: 'normal' });
        return;
      }
      if (p.moved || e.type === 'pointercancel') return;
      const mouse = e.pointerType === 'mouse';
      if (!mouse && performance.now() - p.t > 480 && this.mode.m === 'normal') return this.setSel([]);
      if (mouse && p.btn === 2) {
        if (this.mode.m !== 'normal') this.setMode({ m: 'normal' });
        else this.act(p.x, p.y, e.ctrlKey);
      } else if (p.btn === 0) this.tap(p.x, p.y, mouse, e.shiftKey);
    };
    on(c, 'pointerup', up);
    on(c, 'pointercancel', up);
    on(c, 'wheel', (e) => {
      e.preventDefault();
      this.zoom(Math.exp(Math.sign(e.deltaY) * 0.12), e.clientX, e.clientY);
    }, { passive: false });
    on(document.documentElement, 'pointerleave' as 'pointermove', () => (this.mouse.inside = false));
    on(window, 'resize', () => {
      this.view.resize();
      this.keep();
    });
    on(window, 'blur', () => this.keys.clear());
    on(window, 'keyup', (e) => this.keys.delete(e.key));
    on(window, 'keydown', (e) => this.key(e));

    const toMap = (e: PointerEvent) => {
      const b = this.map.getBoundingClientRect();
      return { x: ((e.clientX - b.left) / b.width) * this.s.w, y: ((e.clientY - b.top) / b.height) * this.s.h };
    };
    on(this.map, 'contextmenu', (e) => e.preventDefault());
    on(this.map, 'pointerdown', (e) => {
      const q = toMap(e);
      if (this.mode.m !== 'normal' && this.mode.m !== 'place' && this.mode.m !== 'box') return this.target(q.x, q.y);
      if (e.button === 2) return this.commandAt(q.x, q.y, null, false);
      this.map.setPointerCapture(e.pointerId);
      this.jump(q.x, q.y, true);
    });
    on(this.map, 'pointermove', (e) => {
      if (this.map.hasPointerCapture(e.pointerId)) {
        const q = toMap(e);
        this.jump(q.x, q.y, true);
      }
    });
  }

  private key(e: KeyboardEvent) {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    this.keys.add(e.key);
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      if (this.mode.m !== 'normal') this.setMode({ m: 'normal' });
      else if (this.sel.size) this.setSel([]);
      else this.onMenu();
    } else if (k === 'a' && !e.ctrlKey && this.soldiers().length) this.setMode({ m: 'amove' });
    else if (k === 's' && !e.ctrlKey) this.issue({ k: 'stop', u: this.mine() });
    else if (k === 'h') this.jump(this.me.sx, this.me.sy);
    else if (k === 'q') this.selectArmy();
    else if (k === ' ' && this.lastAlert) {
      e.preventDefault();
      this.jump(this.lastAlert.x, this.lastAlert.y);
    } else if (k === 'e' && !e.ctrlKey) {
      this.me.officers.forEach((of, i) => {
        if (this.sel.has(of.unit) && of.abReady <= this.s.tick) this.issue({ k: 'ability', o: i });
      });
    } else if (/^[1-3]$/.test(k) && this.me.officers[+k - 1]) {
      this.selectOfficer(+k - 1);
      this.openOfficer = +k - 1;
    } else if (/^[4-9]$/.test(k)) {
      if (e.ctrlKey) {
        e.preventDefault();
        this.groups.set(k, [...this.sel]);
      } else if (this.groups.has(k)) this.setSel(this.groups.get(k)!.filter((id) => this.sim.unit(id)));
    } else if (/^f[1-4]$/.test(k)) {
      e.preventDefault();
      this.setTab(TABS[+k[1] - 1].id);
    }
  }

  private pan(dx: number, dy: number) {
    const k = (this.view.dist * 2 * Math.tan((17 * Math.PI) / 180)) / innerHeight;
    this.view.tx -= dx * k;
    this.view.ty -= dy * k * 1.22;
    this.fly = null;
    this.keep();
  }
  private zoom(f: number, x: number, y: number) {
    const a = this.view.toWorld(x, y);
    this.view.dist = Math.max(13, Math.min(62, this.view.dist * f));
    this.view.camera();
    const b = this.view.toWorld(x, y);
    this.view.tx += a.x - b.x;
    this.view.ty += a.y - b.y;
    this.keep();
  }
  private keep() {
    this.view.tx = Math.max(2, Math.min(this.s.w - 2, this.view.tx));
    this.view.ty = Math.max(2, Math.min(this.s.h + 2, this.view.ty));
    this.view.camera();
  }
  jump(x: number, y: number, now = false) {
    // het paneel dekt een deel van het beeld af: mik op het midden van wat zichtbaar is
    const p = this.free();
    const c = this.view.toWorld(innerWidth / 2, innerHeight / 2);
    const d = this.view.toWorld(p.x, p.y);
    const to = { x: x + c.x - d.x, y: y + c.y - d.y };
    if (now) {
      this.view.tx = to.x;
      this.view.ty = to.y;
      this.fly = null;
      this.keep();
    } else this.fly = to;
  }
  private free() {
    const b = (this.root.querySelector('.panel') as HTMLElement).getBoundingClientRect();
    return b.width > innerWidth * 0.8 ? { x: innerWidth / 2, y: b.top / 2 + 20 } : { x: b.left / 2, y: innerHeight / 2 };
  }

  private pick(px: number, py: number): Unit | Building | null {
    const reach = isTouch() ? 30 : 17;
    let best: Unit | null = null;
    let bd = reach;
    for (const u of this.s.units) {
      if (!this.view.shows(this.sim, u)) continue;
      const p = this.view.posOf(u, this.match.alpha);
      p.y += 0.35;
      const q = this.view.toScreen(p);
      const own = u.owner === this.match.me ? 0 : -4;
      const size = (UNITS[u.type].radius * innerHeight) / (this.view.dist * 0.62);
      const d = Math.hypot(q.x - px, q.y - py) - size * 0.5 + own;
      if (d < bd) {
        bd = d;
        best = u;
      }
    }
    if (best && bd < 8) return best;
    for (const hgt of [0.9, 0.2]) {
      const w = this.view.toWorld(px, py, hgt);
      for (const b of this.s.buildings) if (this.view.showsB(this.sim, b) && w.x >= b.tx && w.y >= b.ty && w.x < b.tx + b.size && w.y < b.ty + b.size) return b;
    }
    return best;
  }
  private tap(x: number, y: number, mouse: boolean, add: boolean) {
    const m = this.mode;
    if (m.m === 'place') {
      this.movePlace(x, y);
      const cur = this.mode as Extract<Mode, { m: 'place' }>;
      if (mouse || (m.set && m.x === cur.x && m.y === cur.y)) this.confirmPlace(add);
      return;
    }
    if (m.m !== 'normal' && m.m !== 'box') {
      const w = this.view.toWorld(x, y);
      return this.target(w.x, w.y, this.pick(x, y));
    }
    const o = this.pick(x, y);
    const own = o && o.owner === this.match.me;
    if (own) {
      const now = performance.now();
      const dbl = now - this.lastTap.t < 380 && this.lastTap.id === o.id;
      this.lastTap = { t: now, id: o.id };
      if ('order' in o && dbl) {
        // dubbeltik: alle zichtbare eenheden van dit type
        const all = this.s.units.filter((u) => u.owner === o.owner && u.type === o.type && this.onScreen(u));
        return this.setSel(all.map((u) => u.id));
      }
      this.audio.play('click');
      if (add && 'order' in o) {
        const s = new Set(this.sel);
        if (s.has(o.id)) s.delete(o.id);
        else s.add(o.id);
        return this.setSel([...s]);
      }
      return this.setSel([o.id]);
    }
    if (mouse) return this.setSel([]);
    this.act(x, y, false);
  }
  private onScreen(u: Unit) {
    const q = this.view.toScreen(this.view.posOf(u, 1));
    return q.ok && q.x > 0 && q.y > 0 && q.x < innerWidth && q.y < innerHeight;
  }
  private act(x: number, y: number, attack: boolean) {
    const w = this.view.toWorld(x, y);
    this.commandAt(w.x, w.y, this.pick(x, y), attack || isTouch());
  }
  private mine(): number[] {
    return [...this.sel].filter((id) => this.sim.unit(id)?.owner === this.match.me);
  }
  private soldiers(): number[] {
    return this.mine().filter((id) => this.sim.unit(id)!.type !== 'harv');
  }
  private commandAt(x: number, y: number, o: Unit | Building | null, attack: boolean) {
    const ids = this.mine();
    if (!ids.length) {
      const b = this.selBuilding();
      if (b && (b.type === 'barracks' || b.type === 'factory' || b.type === 'hq')) {
        this.issue({ k: 'rally', b: b.id, x, y });
        this.ping(x, y, '#8ff5de');
      }
      return;
    }
    if (o && this.sim.enemy(o.owner, this.match.me)) {
      this.issue({ k: 'attack', u: ids, t: o.id });
      this.ping('tx' in o ? o.tx + o.size / 2 : o.x, 'ty' in o ? o.ty + o.size / 2 : o.y, '#ff6a4d', 'tx' in o ? o.size * 0.7 : 0.8);
      return;
    }
    const harv = ids.filter((id) => this.sim.unit(id)!.type === 'harv');
    const rest = ids.filter((id) => !harv.includes(id));
    const field = this.crystalNear(x, y);
    if (harv.length) this.issue(field ? { k: 'harvest', u: harv, x, y } : { k: 'move', u: harv, x, y });
    if (rest.length) this.issue({ k: 'move', u: rest, x, y, ...(attack ? { a: 1 as const } : {}) });
    this.ping(x, y, attack && rest.length ? '#ffb14d' : '#8ff5de');
  }
  private crystalNear(x: number, y: number) {
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (this.s.res[Math.floor(y + j) * this.s.w + Math.floor(x + i)] > 0) return true;
    return false;
  }
  private ping(x: number, y: number, c: string, r = 0.8) {
    this.audio.play('order');
    this.view.fx!.mark(x, y, c, r);
  }

  /** Een plek gekozen terwijl een opdracht daarop wachtte. */
  private target(x: number, y: number, o: Unit | Building | null = null) {
    const m = this.mode;
    if (m.m === 'order') this.officerOrder(m.o, m.order, x, y);
    else if (m.m === 'power') {
      this.issue({ k: 'power', p: m.p, x, y });
      this.view.fx!.mark(x, y, '#bffcf0', m.p === 'bolt' ? 2.6 : 6, 1.4);
    } else if (m.m === 'amove') this.commandAt(x, y, o, true);
    else if (m.m === 'walk') this.commandAt(x, y, null, false);
    this.setMode({ m: 'normal' });
  }
  private officerOrder(o: number, m: OfficerMode, x: number, y: number) {
    this.issue({ k: 'officer', o, m, x, y });
    if (m === 'attack' || m === 'hold' || m === 'raid') this.ping(x, y, m === 'attack' ? '#ff6a4d' : '#8ff5de', 1.6);
  }
  /** Antwoord op het voorstel van een officier. */
  private answer(ok: boolean) {
    const q = this.plan;
    if (!q) return;
    this.plan = null;
    this.planAt = this.s.tick + 45 * TPS;
    this.quiet.set(`${q.o}${q.plan}`, this.s.tick + (ok ? 60 : 120) * TPS);
    this.audio.play('click');
    if (ok) this.officerOrder(q.o, q.mode, q.x, q.y);
    this.refresh();
  }
  private think() {
    const t = this.s.tick;
    if (this.plan && (t > this.plan.until || !this.me.officers[this.plan.o]?.unit)) {
      this.quiet.set(`${this.plan.o}${this.plan.plan}`, t + 90 * TPS);
      this.plan = null;
      this.planAt = t + 30 * TPS;
    }
    if (this.plan || t < this.planAt || this.ended || this.coached) return;
    this.planAt = t + 2 * TPS;
    const q = propose(this.sim, this.match.me, (o, p) => (this.quiet.get(`${o}${p}`) ?? 0) > t);
    if (!q) return;
    this.plan = { ...q, until: t + 14 * TPS };
    this.audio.play('radio');
    this.ping(q.x, q.y, '#f0c75a', 1.6);
  }
  private movePlace(px: number, py: number) {
    if (this.mode.m !== 'place') return;
    const w = this.view.toWorld(px, py);
    const n = BUILDINGS[this.mode.b].size;
    this.mode = { ...this.mode, x: Math.round(w.x - n / 2), y: Math.round(w.y - n / 2), set: true };
  }
  private confirmPlace(again = false) {
    const m = this.mode;
    if (m.m !== 'place') return;
    if (!this.sim.canPlace(this.match.me, m.b, m.x, m.y)) {
      this.audio.play('deny');
      return this.toast('Hier past het niet. Bouw op vrije grond, dicht bij je basis.');
    }
    if (this.me.credits < BUILDINGS[m.b].cost) {
      this.audio.play('deny');
      return this.toast('Te weinig fulguriet');
    }
    this.issue({ k: 'build', b: m.b, x: m.x, y: m.y });
    this.audio.play('order');
    if (!again) this.setMode({ m: 'normal' });
  }

  private setMode(m: Mode) {
    this.mode = m;
    this.openOfficer = -1;
    const t = isTouch() ? 'Tik' : 'Klik';
    const text =
      m.m === 'place' ? `${BUILDING_TEXT[m.b].name}: kies een plek`
      : m.m === 'order' ? `${t} waar ${officerName(this.me.officers[m.o])} ${m.order === 'attack' ? 'moet aanvallen' : m.order === 'hold' ? 'stand moet houden' : 'moet gaan plunderen'}`
      : m.m === 'power' ? `${POWER_TEXT[m.p].name}: ${t.toLowerCase()} op de plek`
      : m.m === 'amove' ? `${t} waar je wilt aanvallen`
      : m.m === 'walk' ? `${t} waar ze heen moeten, zonder te stoppen voor gevechten`
      : m.m === 'box' ? 'Sleep een kader om je troepen' : '';
    const box = this.r.hint;
    box.replaceChildren();
    box.classList.toggle('on', !!text);
    if (text) {
      box.append(el('span', '', text));
      if (m.m === 'place' && isTouch()) {
        const ok = el('button', 'ok', 'Bouw hier');
        ok.onclick = () => this.confirmPlace();
        box.append(ok);
      }
      const no = el('button', 'no', 'Annuleer');
      no.onclick = () => this.setMode({ m: 'normal' });
      box.append(no);
    }
    this.root.dataset.mode = m.m;
  }

  // --- selectie ---

  private setSel(ids: number[]) {
    this.sel = new Set(ids);
    this.view.selected = this.sel;
    this.drawSel();
  }
  private selBuilding(): Building | undefined {
    if (this.sel.size !== 1) return undefined;
    const b = this.sim.building([...this.sel][0]);
    return b?.owner === this.match.me ? b : undefined;
  }
  private selectBox(b: { x0: number; y0: number; x1: number; y1: number }, add: boolean) {
    const [x0, x1] = [Math.min(b.x0, b.x1), Math.max(b.x0, b.x1)];
    const [y0, y1] = [Math.min(b.y0, b.y1), Math.max(b.y0, b.y1)];
    const hit = this.s.units.filter((u) => {
      if (u.owner !== this.match.me) return false;
      const q = this.view.toScreen(this.view.posOf(u, 1));
      return q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1;
    });
    // soldaten gaan voor oogsters
    const army = hit.filter((u) => u.type !== 'harv');
    const ids = (army.length ? army : hit).map((u) => u.id);
    this.setSel(add ? [...new Set([...this.sel, ...ids])] : ids);
    if (ids.length) this.audio.play('click');
  }
  private selectArmy() {
    this.setSel(this.s.units.filter((u) => u.owner === this.match.me && u.type !== 'harv').map((u) => u.id));
  }
  private selectOfficer(o: number) {
    this.setSel(this.s.units.filter((u) => u.owner === this.match.me && u.off === o).map((u) => u.id));
    const lead = this.sim.unit(this.me.officers[o].unit);
    if (lead && !this.onScreen(lead)) this.jump(lead.x, lead.y);
  }
  private drawSel() {
    const box = this.r.sel;
    box.replaceChildren();
    const units = this.mine().map((id) => this.sim.unit(id)!);
    const b = this.selBuilding();
    box.classList.toggle('on', units.length > 0 || !!b);
    const act = (icon: string, name: string, f: () => void, cls = '') => {
      const q = h('button', `act ${cls}`, icon, el('span', '', name));
      q.onclick = () => {
        this.audio.play('click');
        f();
      };
      return q;
    };
    if (b) {
      const refund = Math.round(BUILDINGS[b.type].cost * 0.5 * (b.hp / b.max));
      box.append(h('div', 'who', el('b', '', BUILDING_TEXT[b.type].name), el('small', 'selinfo')));
      const row = el('div', 'acts');
      row.append(act(ICON.repair, 'Repareer', () => this.issue({ k: 'repair', b: b.id })));
      if (b.type !== 'hq') row.append(act(ICON.sell, `Verkoop (${refund})`, () => {
        this.issue({ k: 'sell', b: b.id });
        this.setSel([]);
      }));
      row.append(act(ICON.close, 'Sluit', () => this.setSel([])));
      box.append(row);
    } else if (units.length) {
      const n = new Map<UnitType, number>();
      for (const u of units) n.set(u.type, (n.get(u.type) ?? 0) + 1);
      const who = el('div', 'who');
      for (const [t, c] of n) {
        const q = h('button', 'chip', el('span', 'pic', `<img alt="" src="${this.thumbs[t]}">`), String(c));
        q.title = `${UNIT_TEXT[t].name}: alleen deze selecteren`;
        q.onclick = () => this.setSel(units.filter((u) => u.type === t).map((u) => u.id));
        who.append(q);
      }
      box.append(who);
      const row = el('div', 'acts');
      const army = units.some((u) => u.type !== 'harv');
      if (army) {
        if (!isTouch()) row.append(act(ICON.attack, 'Val aan', () => this.setMode({ m: 'amove' })));
        else row.append(act(ICON.walk, 'Loop', () => this.setMode({ m: 'walk' })));
      }
      row.append(act(ICON.stop, 'Stop', () => this.issue({ k: 'stop', u: this.mine() })));
      if (army)
        this.me.officers.forEach((o, i) => {
          if (units.every((u) => u.off === i || u.type === 'officer' || u.type === 'harv')) return;
          row.append(act(`<span class="face">${face(o.trait, o.name)}</span>`, `Naar ${officerName(o).split(' ')[1]}`, () => {
            this.issue({ k: 'assign', u: this.mine(), o: i });
            this.toast(`Toegewezen aan ${officerName(o)}`);
            setTimeout(() => this.drawSel(), 250);
          }));
        });
      row.append(act(ICON.close, 'Sluit', () => this.setSel([])));
      box.append(row);
    }
  }

  // --- meldingen ---

  onEvents(ev: SimEvent[]) {
    const me = this.match.me;
    const vol = (x: number, y: number) => Math.max(0, 1 - Math.hypot(x - this.view.tx, y - this.view.ty) / (this.view.dist * 1.1));
    for (const e of ev) {
      switch (e.e) {
        case 'shot':
          if (this.view.sees(this.sim, e.x, e.y)) this.audio.play(e.kind, vol(e.x, e.y));
          break;
        case 'die':
          if (e.big >= 0.4 && this.view.sees(this.sim, e.x, e.y)) this.audio.play('boom', vol(e.x, e.y) * (e.big > 1 ? 1 : 0.6));
          break;
        case 'strike':
          this.audio.play('thunder', Math.max(0.12, vol(e.x, e.y)));
          break;
        case 'built':
          if (e.owner === me) {
            this.audio.play('done');
            this.toast(`${BUILDING_TEXT[e.b].name} klaar`);
          }
          break;
        case 'alert':
          if (e.owner === me) {
            this.lastAlert = { x: e.x, y: e.y };
            this.pings.push({ x: e.x, y: e.y, t: performance.now(), c: '#ff5b45' });
            this.audio.play('alarm');
            this.toast('Je basis of oogster wordt aangevallen', () => this.jump(e.x, e.y), 'warn');
          }
          break;
        case 'report':
          if (e.owner === me) this.say(e.o, e.key);
          break;
        case 'lesson':
          if (e.owner === me) {
            const of = this.me.officers[e.o];
            this.audio.play('done');
            this.speak(e.o, `${officerName(of)} leert: ${LESSON_TEXT[e.l].name}`, LESSON_TEXT[e.l].line[of.trait], 6500);
          }
          break;
        case 'ability':
          if (e.owner === me) {
            const of = this.me.officers[e.o];
            this.audio.play('radio');
            this.speak(e.o, ABILITY_TEXT[of.trait].name, ABILITY_TEXT[of.trait].line, 2600);
          }
          break;
        case 'phase':
          if (e.phase === 2) {
            const w = this.s.weather;
            const local = w.kind === 'thunder' || w.kind === 'sand';
            this.toast(SKY_TEXT[w.kind].start, local ? () => this.jump(w.x, w.y) : undefined, local ? 'sky go' : 'sky');
            // Eén officier zegt er iets van.
            const n = this.me.officers.findIndex((o) => o.unit > 0);
            if (n >= 0) this.speak(n, officerName(this.me.officers[n]), SKY_TEXT[w.kind].line[this.me.officers[n].trait], 5200);
          } else if (e.phase === 0) this.toast(`Het klaart op. Straks: ${SKY_TEXT[this.s.weather.kind].name}`, undefined, 'sky');
          break;
        case 'flood':
          this.audio.play('alarm', 0.6);
          this.toast(this.s.weather.ice > 0.5 ? `Het ijs breekt over ${e.secs} seconden: haal je troepen eraf` : `De rivier loopt vol over ${e.secs} seconden: haal je troepen eruit`, undefined, 'sky');
          break;
        case 'power':
          if (e.owner !== me) {
            const foe = this.sim.enemy(e.owner, me);
            if (foe) this.toast(e.p === 'bolt' ? 'De vijand roept bliksem op' : e.p === 'steer' ? 'De vijand stuurt de storm' : 'De vijand keert het water', e.p === 'river' ? undefined : () => this.jump(e.x, e.y), 'warn');
            if (e.p === 'bolt' && this.view.sees(this.sim, e.x, e.y)) this.view.fx!.mark(e.x, e.y, '#ff6a4d', 2.6, 1.6);
          }
          break;
        case 'deny':
          if (e.owner === me) {
            this.audio.play('deny');
            this.toast({ credits: 'Te weinig fulguriet', place: 'Hier past het niet', charge: 'Weertoren is nog niet vol genoeg', queue: 'De wachtrij is vol', ability: 'Vaardigheid is nog niet klaar' }[e.why]);
          }
          break;
        case 'out':
          if (e.owner !== me) this.toast(`${this.nameOf(e.owner)} is verslagen`);
          break;
        case 'win':
          this.finish(e.team === this.me.team);
          break;
      }
    }
    if (this.me.dead && !this.ended && this.s.winner < 0) this.view.team = -1;
  }
  nameOf(p: number) {
    return this.s.players[p].name || 'De computer';
  }
  private finish(won: boolean) {
    if (this.ended) return;
    this.ended = true;
    this.audio.play(won ? 'win' : 'lose');
    if (won) this.say(0, 'victory');
    this.view.team = -1;
    setTimeout(() => this.onEnd(won), 1800);
  }
  private feedItem(node: HTMLElement, ms: number) {
    const f = this.r.feed;
    f.append(node);
    while (f.children.length > 3) f.firstChild!.remove();
    setTimeout(() => {
      node.classList.add('gone');
      setTimeout(() => node.remove(), 300);
    }, ms);
  }
  toast(text: string, go?: () => void, cls = '') {
    for (const n of this.r.feed.children) if ((n as HTMLElement).dataset.t === text) return;
    const n = el(go ? 'button' : 'div', `note ${cls}`, '');
    n.textContent = text;
    n.dataset.t = text;
    if (go) n.onclick = go;
    this.feedItem(n, 3800);
  }
  private say(o: number, key: keyof (typeof REPORTS)['bold']) {
    const of = this.me.officers[o];
    if (!of) return;
    this.audio.play('radio');
    this.speak(o, officerName(of), REPORTS[of.trait][key], 5200);
  }
  private speak(o: number, title: string, text: string, ms: number) {
    const of = this.me.officers[o];
    const n = h('button', 'note report', el('span', 'face', face(of.trait, of.name)), h('span', '', el('b', '', title), el('span', '', text)));
    n.onclick = () => {
      const u = this.sim.unit(of.unit);
      if (u) this.jump(u.x, u.y);
    };
    this.feedItem(n, ms);
  }

  // --- elke beeldverversing ---

  frame(now: number, dt: number) {
    const v = this.view;
    let kx = 0;
    let ky = 0;
    if (this.keys.has('ArrowLeft')) kx--;
    if (this.keys.has('ArrowRight')) kx++;
    if (this.keys.has('ArrowUp')) ky--;
    if (this.keys.has('ArrowDown')) ky++;
    if (this.mouse.inside && !this.pointers.size && document.hasFocus()) {
      if (this.mouse.x < 6) kx--;
      if (this.mouse.x > innerWidth - 6) kx++;
      if (this.mouse.y < 6) ky--;
      if (this.mouse.y > innerHeight - 6) ky++;
    }
    if (kx || ky) {
      v.tx += kx * dt * v.dist * 0.75;
      v.ty += ky * dt * v.dist * 0.75;
      this.fly = null;
      this.keep();
    }
    if (this.fly) {
      const k = Math.min(1, dt * 9);
      v.tx += (this.fly.x - v.tx) * k;
      v.ty += (this.fly.y - v.ty) * k;
      if (Math.hypot(this.fly.x - v.tx, this.fly.y - v.ty) < 0.05) this.fly = null;
      this.keep();
    }
    const m = this.mode;
    if (m.m === 'place') v.showPlace(m.set || !isTouch() ? m.b : null, this.me.faction, m.x, m.y, this.sim.canPlace(this.match.me, m.b, m.x, m.y));
    else v.showPlace(null, 'keer', 0, 0, true);
    if (now - this.uiAt > 150) {
      this.uiAt = now;
      this.refresh();
    }
    if (now - this.mapAt > 200) {
      this.mapAt = now;
      this.drawMap(now);
    }
  }

  private refresh() {
    const { r, s } = this;
    const p = this.me;
    const set = (n: Element | null, t: string) => {
      if (n && n.textContent !== t) n.textContent = t;
    };
    set(r.credits, String(Math.floor(p.credits)));
    set(r.power, `${p.power - p.drain}`);
    r.powerBox.classList.toggle('bad', p.drain > p.power);
    r.powerBox.title = `Stroom: ${p.power} beschikbaar, ${p.drain} in gebruik`;
    const w = s.weather;
    const sky = SKY_TEXT[w.kind];
    const [title, info] = w.phase ? sky.phases[w.phase - 1] : ['Droogte', `Rivier droog. Straks ${sky.name}`];
    set(r.phase, title);
    set(r.clock, `${Math.ceil(w.t / TPS)} s`);
    set(r.phaseInfo, w.riverT > 0 ? (w.riverHigh ? 'Rivier kunstmatig vol' : 'Rivier kunstmatig droog') : info + (w.phase % 2 ? ` ${Math.ceil(w.t / TPS)} s` : ''));
    r.weather.dataset.phase = String(w.phase);
    r.weather.dataset.sky = w.kind;
    r.dial.style.setProperty('--p', String(1 - w.t / PHASES[w.phase].ticks));

    // Bouwkaarten
    const mine = s.buildings.filter((b) => b.owner === this.match.me);
    for (const [key, c] of this.cards) {
      let why = '';
      let prog = -1;
      let count = 0;
      let poor = false;
      if (key in POWERS) {
        const cost = POWERS[key as PowerType].cost;
        if (!this.sim.has(this.match.me, 'weather')) why = 'Bouw eerst een weertoren';
        else {
          prog = Math.min(1, p.charge / cost);
          if (p.charge < cost) why = `Laadt op: ${Math.floor(p.charge)}/${cost}`;
        }
      } else if (key in BUILDINGS) {
        const d = BUILDINGS[key as BuildingType];
        if (!this.sim.techOk(this.match.me, key as BuildingType)) why = `Bouw eerst: ${BUILDING_TEXT[d.needs!].name.toLowerCase()}`;
        poor = p.credits < d.cost;
        const b = mine.find((q) => q.type === key && q.build > 0);
        if (b) prog = Math.min(1, b.hp / b.max);
      } else {
        const d = UNITS[key as UnitType];
        if (!this.sim.has(this.match.me, d.from)) why = `Bouw eerst: ${BUILDING_TEXT[d.from].name.toLowerCase()}`;
        else if (d.needs && !this.sim.has(this.match.me, d.needs)) why = `Bouw eerst: ${BUILDING_TEXT[d.needs].name.toLowerCase()}`;
        poor = p.credits < d.cost;
        for (const b of mine)
          b.queue.forEach((q, i) => {
            if (q.u !== key) return;
            count++;
            if (i === 0) prog = Math.max(prog, 1 - q.t / (20 + d.cost * 0.13));
          });
      }
      c.classList.toggle('locked', !!why);
      c.classList.toggle('poor', poor && !why);
      c.classList.toggle('busy', count > 0);
      c.dataset.why = why;
      set(c.querySelector('.why'), why);
      set(c.querySelector('.badge'), count ? String(count) : '');
      c.style.setProperty('--p', String(Math.max(0, prog)));
    }

    // Officieren
    if (this.offs.length !== p.officers.length) this.layoutOfficers();
    this.think();
    p.officers.forEach((o, i) => {
      const c = this.offs[i];
      const lead = this.sim.unit(o.unit);
      const n = s.units.filter((u) => u.owner === this.match.me && u.off === i && u.type !== 'officer');
      let hp = 0;
      let max = 0;
      for (const u of n) {
        hp += u.hp;
        max += u.max;
      }
      if (lead) {
        hp += lead.hp;
        max += lead.max;
      }
      const st = !o.unit ? `Terug over ${Math.max(0, Math.ceil((o.respawn - s.tick) / TPS))} s` : o.mode !== 'free' && STATE_TEXT[o.st] ? STATE_TEXT[o.st] : MODE_TEXT[o.mode].status;
      set(c.querySelector('.st'), `${st} · ${n.length}`);
      set(c.querySelector('.lvl'), String(o.lvl));
      (c.querySelector('.bar i') as HTMLElement).style.width = `${max ? (hp / max) * 100 : 0}%`;
      const wait = Math.max(0, o.abReady - s.tick);
      const ab = c.querySelector('.ability') as HTMLElement;
      const on = active(this.sim, o);
      ab.style.setProperty('--p', String(on ? (o.abUntil - s.tick) / ABILITY[o.trait].ticks : 1 - wait / ABILITY[o.trait].cool));
      ab.classList.toggle('ready', !!o.unit && !wait);
      ab.classList.toggle('active', on);
      const asks = this.plan?.o === i && this.openOfficer < 0;
      c.classList.toggle('asks', asks);
      if (asks) set(c.querySelector('.plan p'), PLAN_TEXT[this.plan!.plan][o.trait]);
      (c.querySelector('.mood i') as HTMLElement).style.width = `${o.morale}%`;
      c.dataset.mood = o.morale >= 65 ? 'high' : o.morale <= 35 ? 'low' : '';
      set(c.querySelector('.moodtext'), o.morale >= 75 ? 'strijdlustig' : o.morale >= 60 ? 'goed' : o.morale > 40 ? 'rustig' : o.morale > 25 ? 'onzeker' : 'geschokt');
      const from = LEVEL_XP[o.lvl];
      const top = o.lvl >= MAX_LEVEL;
      (c.querySelector('.xp i') as HTMLElement).style.width = `${top ? 100 : Math.min(100, ((o.xp - from) / (LEVEL_XP[o.lvl + 1] - from)) * 100)}%`;
      set(c.querySelector('.xptext'), `niveau ${o.lvl}`);
      const foe = o.grudge >= 0 ? s.players[Math.floor(o.grudge / 8)]?.officers[o.grudge % 8] : undefined;
      const known = o.lessons.map((l) => `<p><b>${LESSON_TEXT[l].name}</b> ${LESSON_TEXT[l].info}</p>`).join('')
        || '<p>Nog niets geleerd. Lessen komen vanzelf, door wat deze officier meemaakt.</p>';
      const mind = known + (foe ? `<p class="feud"><b>Vete met ${officerName(foe)}</b> 15% meer schade tegen diens troepen</p>` : '');
      const box = c.querySelector('.lessons') as HTMLElement;
      if (box.dataset.v !== mind) {
        box.dataset.v = mind;
        box.innerHTML = mind;
      }
      c.classList.toggle('open', this.openOfficer === i);
      c.classList.toggle('down', !o.unit);
      c.querySelector('.rec')!.classList.toggle('on', p.recruit === i);
      c.querySelectorAll<HTMLElement>('.ord').forEach((b) => b.classList.toggle('on', b.dataset.m === o.mode));
      if (o.mode === 'attack' || o.mode === 'hold') this.orders.set(i, { x: o.x, y: o.y });
      else this.orders.delete(i);
    });
    this.r.hire?.classList.toggle('open', this.openOfficer === 9);

    // Selectie bijhouden
    if (this.sel.size) {
      const alive = [...this.sel].filter((id) => this.sim.unit(id) || this.sim.building(id));
      if (alive.length !== this.sel.size) this.setSel(alive);
      const b = this.selBuilding();
      const info = r.sel.querySelector('.selinfo');
      if (b && info) set(info, `${Math.ceil(b.hp)}/${b.max}${b.repair ? ', wordt gerepareerd' : ''}${b.queue.length ? `, ${b.queue.length} in de rij` : ''}`);
    }
    this.goals();
    const near = w.intensity * Math.max(0.25, 1 - Math.hypot(w.x - this.view.tx, w.y - this.view.ty) / 40);
    this.audio.storm(Math.max(near, w.kind === 'frost' ? w.veil * 0.35 : 0), this.sim.front() === 'sand' ? near : 0);
  }

  /** Korte begeleiding voor een eerste partij. */
  private goals() {
    const has = (b: BuildingType) => this.s.buildings.some((q) => q.owner === this.match.me && q.type === b);
    const steps: [string, () => boolean][] = [
      ['Bouw een windturbine voor stroom', () => has('turbine')],
      ['Bouw een raffinaderij bij het fulguriet', () => has('refinery')],
      ['Bouw een kazerne en train schutters', () => has('barracks') && this.me.stats.made > 0],
      ['Bouw een fabriek voor tanks', () => has('factory')],
      ['Tik op je officier en laat die aanvallen', () => this.me.officers.some((o) => o.mode === 'attack')],
    ];
    while (this.goal < steps.length && steps[this.goal][1]()) this.goal++;
    const t = this.goal < steps.length && !this.coached ? steps[this.goal][0] : '';
    if (this.r.goal.textContent !== t) {
      this.r.goal.textContent = t;
      this.r.goal.classList.toggle('on', !!t);
    }
  }

  // --- kaart en levensbalken ---

  private drawMapBase() {
    const s = this.s;
    const c = this.map.getContext('2d')!;
    const img = c.createImageData(s.w * 2, s.h * 2);
    const col: Record<number, number[]> = { [T.GRASS]: [88, 112, 72], [T.SAND]: [176, 148, 100], [T.ROCK]: [92, 90, 92], [T.TREE]: [48, 74, 54], [T.RIVER]: [0, 0, 0], [T.BRIDGE]: [150, 142, 128] };
    for (let y = 0; y < s.h * 2; y++)
      for (let x = 0; x < s.w * 2; x++) {
        const t = s.tiles[(y >> 1) * s.w + (x >> 1)];
        img.data.set([...col[t], 255], (y * s.w * 2 + x) * 4);
      }
    this.mapBase = img;
  }
  private drawMap(now: number) {
    const s = this.s;
    const c = this.map.getContext('2d')!;
    const W = s.w * 2;
    const out = c.createImageData(W, W);
    const vis = this.view.team >= 0 ? s.vis[this.view.team] : null;
    const wet = s.weather.water;
    const ice = s.weather.ice;
    const river = [[120, 38, 165], [100, 114, 198], [70, 138, 212]].map(([dry, full, froze]) => (dry + (full - dry) * wet) * (1 - ice) + froze * ice);
    for (let i = 0; i < s.tiles.length; i++) {
      const v = !vis ? 1 : vis[i] === 2 ? 1 : vis[i] === 1 ? 0.55 : 0.09;
      const x = (i % s.w) * 2;
      const y = Math.floor(i / s.w) * 2;
      const k0 = (y * W + x) * 4;
      let [r, g, b] = s.tiles[i] === T.RIVER ? river : [this.mapBase!.data[k0], this.mapBase!.data[k0 + 1], this.mapBase!.data[k0 + 2]];
      if (s.res[i] && v > 0.1) [r, g, b] = [110, 240, 215];
      for (const k of [k0, k0 + 4, k0 + W * 4, k0 + W * 4 + 4]) {
        out.data[k] = r * v;
        out.data[k + 1] = g * v;
        out.data[k + 2] = b * v;
        out.data[k + 3] = 255;
      }
    }
    c.putImageData(out, 0, 0);
    for (const b of s.buildings) {
      if (!this.view.showsB(this.sim, b)) continue;
      c.fillStyle = playerColor(s, b.owner);
      c.fillRect(b.tx * 2, b.ty * 2, b.size * 2, b.size * 2);
    }
    for (const u of s.units) {
      if (!this.view.shows(this.sim, u)) continue;
      c.fillStyle = playerColor(s, u.owner);
      c.fillRect(u.x * 2 - 1.5, u.y * 2 - 1.5, 3, 3);
    }
    // storm met trekrichting
    const w = s.weather;
    c.strokeStyle = `rgba(${this.sim.front() === 'sand' ? '255,205,130' : '215,240,250'},${0.35 + w.intensity * 0.6})`;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(w.x * 2, w.y * 2, this.sim.cellRadius() * 2, 0, 7);
    c.stroke();
    c.setLineDash([3, 3]);
    c.beginPath();
    c.moveTo(w.x * 2, w.y * 2);
    c.lineTo(w.gx * 2, w.gy * 2);
    c.stroke();
    c.setLineDash([]);
    // beeldrand
    const q = [[0, 0], [innerWidth, 0], [innerWidth, innerHeight], [0, innerHeight]].map(([x, y]) => this.view.toWorld(x, y));
    c.strokeStyle = '#fff';
    c.lineWidth = 1.5;
    c.beginPath();
    q.forEach((p, i) => (i ? c.lineTo(p.x * 2, p.y * 2) : c.moveTo(p.x * 2, p.y * 2)));
    c.closePath();
    c.stroke();
    this.pings = this.pings.filter((p) => now - p.t < 4000);
    for (const p of this.pings) {
      c.strokeStyle = p.c;
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(p.x * 2, p.y * 2, 6 + ((now - p.t) % 800) / 40, 0, 7);
      c.stroke();
    }
  }

  /** Levensbalken, namen van officieren en het selectiekader. Na het 3D-beeld. */
  drawOverlay(alpha: number) {
    const dpr = Math.min(2, devicePixelRatio);
    const c = this.overlay;
    if (c.width !== Math.round(innerWidth * dpr) || c.height !== Math.round(innerHeight * dpr)) {
      c.width = Math.round(innerWidth * dpr);
      c.height = Math.round(innerHeight * dpr);
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, innerWidth, innerHeight);
    const px = innerHeight / (this.view.dist * 0.62);
    const bar = (x: number, y: number, w: number, f: number, col: string) => {
      g.fillStyle = 'rgba(8,14,17,.75)';
      g.fillRect(x - w / 2 - 1, y - 1, w + 2, 5);
      g.fillStyle = col;
      g.fillRect(x - w / 2, y, w * Math.max(0, f), 3);
    };
    const tint = (f: number, own: boolean) => (own ? (f > 0.6 ? '#7be08b' : f > 0.3 ? '#ffc14d' : '#ff5b45') : '#ff7a5c');
    const v = new THREE.Vector3();
    for (const b of this.s.buildings) {
      if (!this.view.showsB(this.sim, b)) continue;
      const own = b.owner === this.match.me;
      if (b.hp >= b.max && !this.sel.has(b.id)) continue;
      const q = this.view.toScreen(v.set(b.tx + b.size / 2, 1.2 + b.size * 0.45, b.ty + b.size / 2));
      if (!q.ok) continue;
      if (b.build > 0) bar(q.x, q.y, b.size * px * 0.7, b.hp / b.max, '#e9e2cf');
      else bar(q.x, q.y, b.size * px * 0.7, b.hp / b.max, tint(b.hp / b.max, own));
      if (b.repair) {
        g.fillStyle = '#7be08b';
        g.font = '600 13px "Saira Condensed"';
        g.textAlign = 'center';
        g.fillText('Reparatie', q.x, q.y - 5);
      }
      if (own && this.sel.has(b.id) && (b.type === 'barracks' || b.type === 'factory')) this.line(g, q, this.view.toScreen(v.set(b.rx, 0.1, b.ry)), '#8ff5de');
    }
    for (const u of this.s.units) {
      if (!this.view.shows(this.sim, u)) continue;
      const own = u.owner === this.match.me;
      const lead = u.type === 'officer';
      if (!lead && u.hp >= u.max && !this.sel.has(u.id)) continue;
      const p = this.view.posOf(u, alpha);
      p.y += lead ? 1.95 : UNITS[u.type].armor === 'inf' ? 1 : 1.15;
      const q = this.view.toScreen(p);
      if (!q.ok || q.x < -50 || q.y < -50 || q.x > innerWidth + 50 || q.y > innerHeight + 50) continue;
      bar(q.x, q.y, Math.max(16, UNITS[u.type].radius * 1.7 * px), u.hp / u.max, tint(u.hp / u.max, own));
      if (lead) {
        const o = this.s.players[u.owner].officers[u.off];
        if (!o) continue;
        g.font = '600 14px "Saira Condensed"';
        g.textAlign = 'center';
        g.lineWidth = 3;
        g.strokeStyle = 'rgba(8,14,17,.8)';
        const feud = !own && this.me.officers.some((q) => q.grudge === officerKey(u.owner, u.off));
        const t = `${officerName(o).split(' ')[1]} ${o.lvl}${feud ? ' (vete)' : ''}`;
        g.strokeText(t, q.x, q.y - 6);
        g.fillStyle = own ? '#ffe7a8' : feud ? '#ff6a4d' : '#ffb9a8';
        g.fillText(t, q.x, q.y - 6);
      }
    }
    this.pointStorm();
    for (const [i, t] of this.orders) {
      const u = this.sim.unit(this.me.officers[i]?.unit ?? 0);
      if (!u) continue;
      const a = this.view.toScreen(this.view.posOf(u, alpha));
      const b = this.view.toScreen(v.set(t.x, 0.1, t.y));
      this.line(g, a, b, this.me.officers[i].mode === 'attack' ? '#ff8a66' : '#8ff5de');
    }
    if (this.box) {
      const b = this.box;
      g.strokeStyle = '#d8fff4';
      g.fillStyle = 'rgba(143,245,222,.14)';
      g.lineWidth = 1.5;
      g.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      g.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    }
  }
  /** Wijzer aan de beeldrand zolang de storm buiten beeld is. */
  private pointStorm() {
    const w = this.s.weather;
    const n = this.r.pointer;
    const c = this.free();
    const v = this.view.toWorld(c.x, c.y);
    // richting in de wereld is ook richting op het scherm: de camera draait nooit
    const dx = w.x - v.x;
    const dy = w.y - v.y;
    const q = this.view.toScreen(new THREE.Vector3(w.x, 0, w.y));
    const right = c.x * 2;
    const low = Math.min(innerHeight, c.y * 2 - (c.x === innerWidth / 2 ? 40 : 0));
    const inside = q.ok && q.x > 0 && q.x < right && q.y > 0 && q.y < low;
    const on = w.intensity > 0.4 && !inside;
    n.classList.toggle('on', on);
    if (!on) return;
    const kind = this.sim.front();
    if (n.dataset.kind !== kind) {
      n.dataset.kind = kind;
      n.innerHTML = kind === 'sand' ? ICON.gust : ICON.bolt;
    }
    const l = Math.hypot(dx, dy) || 1;
    const rx = right / 2 - 34;
    const ry = low / 2 - 74;
    const k = Math.min(rx / Math.max(0.01, Math.abs(dx / l)), ry / Math.max(0.01, Math.abs(dy / l)));
    let x = c.x + (dx / l) * k - 24;
    const y = low / 2 + 34 + (dy / l) * k - 24;
    // niet achter de officieren of de kaart
    const cards = this.r.officers.getBoundingClientRect();
    if (y < cards.bottom && x < cards.right + 16) x = cards.right + 16;
    const map = this.map.getBoundingClientRect();
    if (y < map.bottom + 60 && x + 60 > map.left && map.left < right) x = map.left - 66;
    n.style.transform = `translate(${x}px, ${y}px)`;
    n.style.setProperty('--a', `${Math.atan2(dy, dx)}rad`);
  }
  private line(g: CanvasRenderingContext2D, a: { x: number; y: number; ok: boolean }, b: { x: number; y: number; ok: boolean }, c: string) {
    if (!a.ok || !b.ok) return;
    g.strokeStyle = c;
    g.globalAlpha = 0.65;
    g.lineWidth = 2;
    g.setLineDash([7, 7]);
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.ellipse(b.x, b.y, 9, 6, 0, 0, 7);
    g.stroke();
    g.globalAlpha = 1;
  }

  dispose() {
    for (const f of this.off) f();
    this.root.remove();
    this.view.showPlace(null, 'keer', 0, 0, true);
    this.view.selected = new Set();
  }
}

/** Portret van een officier: vorm en houding volgen uit karakter en naam. */
export function face(t: Trait, n: number): string {
  const skin = ['#e3b48f', '#c98f66', '#8d5b3e', '#f0c9a8', '#a87350'][n % 5];
  const hair = ['#2a211d', '#6b4a2f', '#a8a29a', '#3b2a24', '#c08a4a'][(n >> 2) % 5];
  const coat = { bold: '#b4452f', careful: '#33607a', cunning: '#4c5a3a' }[t];
  const hat = {
    bold: `<path d="M12 17q12-9 24 0l1 4H11z" fill="${coat}"/><path d="M10 21h28v3H10z" fill="#23282c"/><circle cx="24" cy="16" r="2" fill="#f0c75a"/>`,
    careful: `<path d="M11 21q1-11 13-11t13 11z" fill="#6f7c83"/><path d="M9 20h30v3H9z" fill="#4c575d"/>`,
    cunning: `<path d="M10 27Q9 9 24 9t14 18l-4-7q-10-5-20 0z" fill="${coat}"/>`,
  }[t];
  const brow = { bold: 'M17 25l5 2M31 25l-5 2', careful: 'M17 26h5M31 26h-5', cunning: 'M17 25l5 1M31 26l-5-1' }[t];
  const extra = n % 3 === 0 ? `<path d="M18 34q6 5 12 0v4q-6 4-12 0z" fill="${hair}"/>` : n % 3 === 1 ? '<path d="M30 28l2 6" stroke="#9c4f3c" stroke-width="1.2"/>' : '';
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 48q2-11 18-11t18 11z" fill="${coat}"/><path d="M20 34h8v6h-8z" fill="${skin}"/><path d="M15 22h18v8q-2 8-9 8t-9-8z" fill="${skin}"/><path d="M14 20h20v4H14z" fill="${hair}"/>${hat}<path d="${brow}" stroke="#23282c" stroke-width="1.6" fill="none"/><circle cx="20" cy="29" r="1.3"/><circle cx="28" cy="29" r="1.3"/><path d="M21 34q3 ${t === 'bold' ? 2 : 0.6} 6 0" stroke="#5a2f24" stroke-width="1.3" fill="none"/>${extra}</svg>`;
}
