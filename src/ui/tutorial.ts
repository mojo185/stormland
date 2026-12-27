// Oefenmissie: een echte partij met een kleine, passieve vijand en een begeleider die stap voor stap vertelt wat te doen.
// De spelregels weten hier niets van. Alleen voor één speler, want de missie grijpt in de toestand in.

import { BUILDINGS, TPS } from '../sim/rules';
import type { BuildingType } from '../sim/rules';
import { T, makeRiver } from '../sim/mapgen';
import { matchCfg } from '../sim/state';
import type { State } from '../sim/state';
import { Match } from '../net/match';
import type { View } from '../render/view';
import type { GameUi } from './game';
import { el, h } from './dom';

const SEED = 11;

/** De brug die het dichtst bij de basis van de speler ligt. */
function crossing(s: State) {
  const me = s.players[0];
  const near = (b: { x: number; y: number }) => (b.x - me.sx) ** 2 + (b.y - me.sy) ** 2;
  return makeRiver(s.seed, s.map).bridges.slice().sort((a, b) => near(a) - near(b))[0];
}

/** Zet de oefenpartij klaar: jouw basis, en aan de overkant een kleine buitenpost. */
export function trainingMatch(): Match {
  const m = new Match(matchCfg(SEED, [{ name: 'Jij', faction: 'keer', team: 0 }, { name: 'De buitenpost', faction: 'rider', team: 1 }], 'delta'), 0, { role: 'local' });
  const sim = m.sim;
  const s = sim.s;
  s.units = s.units.filter((u) => u.owner === 0);
  s.buildings = s.buildings.filter((b) => b.owner === 0);
  const me = s.players[0];
  me.credits = 4000;
  me.officers[0].trait = 'bold';
  const foe = s.players[1];
  foe.officers = [];
  foe.credits = 0;

  // Een open plek achter de brug.
  const bridge = crossing(s);
  const cx = bridge.x + 7;
  const cy = bridge.y - 7;
  const open = (x: number, y: number, n: number) => {
    for (let j = y - 1; j <= y + n; j++)
      for (let i = x - 1; i <= x + n; i++) {
        const k = j * s.w + i;
        if (i < 1 || j < 1 || i >= s.w - 1 || j >= s.h - 1 || s.tiles[k] > T.SAND || s.res[k] || s.buildings.some((b) => i >= b.tx && i < b.tx + b.size && j >= b.ty && j < b.ty + b.size)) return false;
      }
    return true;
  };
  for (const type of ['barracks', 'turbine'] as BuildingType[]) {
    let best = { x: 0, y: 0, d: 1e9 };
    for (let y = 1; y < s.h - 3; y++)
      for (let x = 1; x < s.w - 3; x++) {
        const d = (x + 1 - cx) ** 2 + (y + 1 - cy) ** 2;
        if (d < best.d && open(x, y, BUILDINGS[type].size)) best = { x, y, d };
      }
    const b = sim.addBuilding(1, type, best.x, best.y);
    b.build = 0;
    b.hp = b.max = Math.round(b.max * 0.45);
  }
  const post = s.buildings.find((b) => b.owner === 1)!;
  foe.sx = foe.ax = post.tx + 1;
  foe.sy = foe.ay = post.ty + 1;
  sim.nav.rebuild(s);
  for (let i = 0; i < 5; i++) {
    const k = sim.nav.nearest(post.tx - 2 + i, post.ty + 3.5, false);
    sim.addUnit(1, 'rifle', (k % s.w) + 0.5, Math.floor(k / s.w) + 0.5);
  }
  // Een wachtpost aan onze kant van de brug, zodat je de rivier straks ziet vollopen.
  const g = sim.nav.nearest(bridge.x - 4, bridge.y + 4, false);
  sim.addUnit(0, 'rifle', (g % s.w) + 0.5, Math.floor(g / s.w) + 0.5);
  sim.vision();
  return m;
}

interface Step {
  title: string;
  text: () => string;
  /** wat er op het scherm oplicht, zie GameUi.find */
  light?: () => string | null;
  /** plek op het slagveld die oplicht */
  at?: () => { x: number; y: number } | null;
  start?: () => void;
  done?: () => boolean;
  /** knop om zelf verder te gaan, voor stappen zonder opdracht */
  next?: string;
}

export class Tutorial {
  private steps: Step[];
  private n = -1;
  private box = el('div', 'coach');
  private lit: HTMLElement | null = null;
  private okAt = 0;
  private ringAt = 0;
  private spot = { x: 0, y: 0 };
  private aimed = false;
  private storm = false;
  private told = '';
  private read = el('p');
  private bar = el('div', 'steps');

  constructor(private match: Match, private view: View, private game: GameUi) {
    this.steps = this.script(matchMedia('(pointer: coarse)').matches);
    this.box.setAttribute('aria-live', 'polite');
    game.root.classList.add('coached');
    game.root.append(this.box);
    this.go(0);
  }

  private script(touch: boolean): Step[] {
    const sim = this.match.sim;
    const s = sim.s;
    const me = s.players[0];
    const g = this.game;
    const tap = touch ? 'Tik' : 'Klik';
    const mine = (t: BuildingType) => s.buildings.find((b) => b.owner === 0 && b.type === t);
    const ready = (t: BuildingType) => mine(t)?.build === 0;
    const post = () => s.buildings.find((b) => b.owner === 1);
    const lead = () => sim.unit(me.officers[0].unit);
    const buggy = () => s.units.find((u) => u.owner === 0 && u.type === 'buggy');
    const gap = () => {
      const l = lead();
      const p = post();
      return l && p ? Math.hypot(l.x - p.tx - 1, l.y - p.ty - 1) : 99;
    };
    const card = (tab: string, key: string) => () => (g.look().tab !== tab ? `tab:${tab}` : `card:${key}`);
    const build = (t: BuildingType, title: string, why: string, where: string): Step => ({
      title,
      text: () => (mine(t) ? `Mooi. Nog even wachten tot het af is.` : g.look().placing === t ? `${where} ${touch ? 'Tik op het veld om te verplaatsen, en dan op Bouw hier.' : 'Klik om te bouwen.'}` : why),
      light: () => (mine(t) ? null : g.look().placing === t ? 'ok' : card('build', t)()),
      start: () => {
        me.credits = Math.max(me.credits, BUILDINGS[t].cost + 400);
        g.jump(me.sx, me.sy + 1);
      },
      done: () => ready(t),
    });
    let from = { x: 0, y: 0 };
    return [
      {
        title: 'Welkom, commandant', next: 'Begin',
        text: () => 'Dit is je basis. In deze missie leer je bouwen, troepen sturen en je officier gebruiken. Aan de overkant van de rivier staat een vijandelijke buitenpost. Die gaan we uitschakelen.',
      },
      {
        title: 'Kijk rond',
        text: () => (touch ? 'Sleep met één vinger om over het veld te schuiven. Met twee vingers zoom je.' : 'Schuif met de pijltjestoetsen, of met je muis tegen de rand van het scherm. Zoom met het wieltje.'),
        start: () => (from = { x: this.view.tx, y: this.view.ty }),
        done: () => Math.hypot(this.view.tx - from.x, this.view.ty - from.y) > 5,
      },
      {
        title: 'Stuur een eenheid',
        text: () => {
          const b = buggy();
          return b && g.look().sel.has(b.id) ? `Goed gekozen. ${touch ? 'Tik nu' : 'Klik nu met rechts'} op de gouden kring.` : `${tap} op de verkenner in de gouden kring om hem te kiezen.`;
        },
        start: () => {
          g.jump(me.sx, me.sy + 1);
          const k = sim.nav.nearest(me.sx + 3, me.sy + 3, false);
          this.spot = { x: (k % s.w) + 0.5, y: Math.floor(k / s.w) + 0.5 };
        },
        at: () => {
          const b = buggy();
          return b && !g.look().sel.has(b.id) ? b : this.spot;
        },
        done: () => {
          const b = buggy();
          return !b || Math.hypot(b.x - this.spot.x, b.y - this.spot.y) < 2.2;
        },
      },
      build('turbine', 'Stroom', `Bijna elk gebouw heeft stroom nodig. ${tap} op de windturbine.`, 'Kies een plek naast je hoofdkwartier.'),
      build('refinery', 'Geld verdienen', `De groene kristallen zijn fulguriet: je geld. ${tap} op de raffinaderij. Je krijgt er een oogster bij, en die rijdt vanzelf heen en weer.`, 'Hoe dichter bij de kristallen, hoe sneller je verdient.'),
      build('barracks', 'Kazerne', `Nu troepen. ${tap} op de kazerne.`, 'Kies een open plek, zodat je troepen eruit kunnen.'),
      {
        title: 'Train schutters',
        text: () => {
          const wait = s.buildings.reduce((n, b) => n + (b.owner ? 0 : b.queue.length), 0);
          const left = 3 - me.stats.made - wait;
          return left > 0 ? `Open Infanterie en ${tap.toLowerCase()} op de schutter. Nog ${left} te gaan.` : 'Ze zijn onderweg. Nieuwe troepen sluiten vanzelf aan bij je officier.';
        },
        light: () => (me.stats.made + s.buildings.reduce((n, b) => n + (b.owner ? 0 : b.queue.length), 0) < 3 ? card('inf', 'rifle')() : null),
        start: () => (me.credits = Math.max(me.credits, 600)),
        done: () => me.stats.made >= 3,
      },
      {
        title: 'Je officier',
        text: () => `Dit is het bijzondere aan Stormland: officieren leiden hun troepen zelf. ${tap} op de kaart van je officier.`,
        light: () => 'officer',
        done: () => g.look().open === 0,
      },
      {
        title: 'Orders geven', next: 'Begrepen',
        text: () => 'Hier kies je een opdracht: aanvallen, standhouden, plunderen of je basis bewaken. Daaronder zie je het moreel van je officier en wat die geleerd heeft.',
      },
      {
        title: 'Het weer verandert het veld',
        text: () => 'Bovenaan zie je het weerbericht. Er komt onweer aan, en over enkele seconden loopt de droge rivier vol. Wie dan in de bedding staat, verdrinkt. Alleen de bruggen blijven over.',
        light: () => 'weather',
        start: () => {
          this.storm = true;
          g.closeOfficer();
          s.weather.phase = 1;
          s.weather.t = 14 * TPS;
          const b = crossing(s);
          g.jump(b.x, b.y);
        },
        done: () => s.weather.high,
      },
      {
        title: 'Val aan',
        text: () => (g.look().ordering ? `${tap} op de gouden kring: daar staat de buitenpost.` : g.look().open === 0 ? 'Kies Val aan.' : `Het water staat hoog. Je officier vindt zelf de weg over de brug. ${tap} op de kaart van je officier.`),
        light: () => (g.look().ordering ? null : g.look().open === 0 ? 'order:attack' : 'officer'),
        at: () => {
          const p = post();
          return p && g.look().ordering ? { x: p.tx + 1, y: p.ty + 1 } : null;
        },
        done: () => {
          const o = me.officers[0];
          const p = post();
          return !p || (o.mode === 'attack' && Math.hypot(o.x - p.tx - 1, o.y - p.ty - 1) < 9);
        },
      },
      {
        title: 'Vaardigheid',
        text: () => (gap() < 11 ? `Nu! ${tap} op de gele knop naast je officier voor een stormloop.` : 'Je troepen rukken op. Volg ze maar. Zo meteen gebruik je de vaardigheid van je officier.'),
        light: () => (gap() < 11 ? 'ability' : null),
        done: () => me.officers[0].abReady > s.tick || !post(),
      },
      {
        title: 'Maak het af',
        text: () => {
          const st = me.officers[0];
          if (!st.unit) return 'Je officier is uitgeschakeld, maar komt vanzelf terug bij je hoofdkwartier. Train intussen meer schutters.';
          if (st.st === 2) return 'Je officier trekt zich terug om te herstellen. Train intussen meer schutters, dan gaat de aanval daarna verder.';
          return st.mode === 'attack' ? 'Vernietig alle gebouwen van de buitenpost. Je officier doet het vechten, jij kunt troepen blijven sturen.' : `Geef je officier opnieuw de opdracht Val aan.`;
        },
        done: () => s.winner >= 0,
      },
    ];
  }

  private go(n: number) {
    this.n = n;
    this.okAt = 0;
    const st = this.steps[n];
    this.box.replaceChildren();
    if (!st) return this.box.remove();
    st.start?.();
    this.aimed = !!st.start;
    this.told = st.text();
    this.read = el('p', '', this.told);
    this.bar = el('div', 'steps', `<i style="width:${((n + 1) / this.steps.length) * 100}%"></i>`);
    const kids: Node[] = [h('b', '', st.title), this.read];
    if (st.next) {
      const b = el('button', 'go', st.next);
      b.onclick = () => {
        this.game.click();
        this.go(this.n + 1);
      };
      kids.push(b);
    }
    this.box.append(...kids, this.bar);
    this.box.classList.remove('ok');
  }

  /** Elke beeldverversing. */
  frame(now: number) {
    const s = this.match.sim.s;
    // Tot de stap over het weer blijft het droog; daarna blijft het onweer hangen tot de buitenpost valt.
    const w = s.weather;
    if (!this.storm) w.t = 70 * TPS;
    else if (w.phase === 2 && w.t < 20 * TPS) w.t = 20 * TPS;

    const st = this.steps[this.n];
    if (!st) return;
    if (this.okAt) {
      if (now > this.okAt) this.go(this.n + 1);
      return;
    }
    if (st.done?.()) {
      this.light(null);
      this.box.classList.add('ok');
      this.okAt = now + 700;
      return;
    }
    const text = st.text();
    if (text !== this.told) {
      this.told = text;
      this.read.textContent = text;
    }
    this.light(st.light?.() ?? null);
    const at = st.at?.();
    // Een plek die net aan de beurt is en buiten beeld ligt, komt vanzelf in beeld.
    if (at && !this.aimed && Math.hypot(at.x - this.view.tx, at.y - this.view.ty) > 6) this.game.jump(at.x, at.y);
    this.aimed = !!at;
    if (at && now > this.ringAt) {
      this.ringAt = now + 700;
      this.view.fx!.mark(at.x, at.y, '#ffd35c', 1.5, 1);
    }
  }
  private light(key: string | null) {
    const n = key ? this.game.find(key) : null;
    if (n === this.lit) return;
    this.lit?.classList.remove('lit');
    this.lit = n;
    n?.classList.add('lit');
    n?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
}
