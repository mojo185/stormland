export function el(tag: string, cls = '', html = ''): HTMLElement {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html) n.innerHTML = html;
  return n;
}
/** Element met kinderen; tekst die met < begint is eigen opmaak (iconen), de rest is gewone tekst. */
export function h(tag: string, cls: string, ...kids: (Node | string)[]): HTMLElement {
  const n = el(tag, cls);
  for (const k of kids)
    if (typeof k === 'string' && k.startsWith('<svg')) n.insertAdjacentHTML('beforeend', k);
    else if (typeof k === 'string' && k.startsWith('<span class="face">')) n.insertAdjacentHTML('beforeend', k);
    else n.append(k);
  return n;
}
const svg = (d: string, extra = '') => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/>${extra}</svg>`;
export const ICON: Record<string, string> = {
  glass: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l4 7-4 13-4-13z" fill="#7ff5dc"/><path d="M12 2l4 7-4 13z" fill="#3fc9b0"/><path d="M5 9l2.4 4L6 20l-3-7zM19 10l2 4-3 7-1.4-6z" fill="#b9fff0"/></svg>',
  power: svg('M13 2L5 13h6l-1 9 9-12h-6z'),
  menu: svg('M4 6h16M4 12h16M4 18h16'),
  box: svg('M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z'),
  army: svg('M5 18l3-9 4 5 4-5 3 9z', '<circle cx="8" cy="6" r="1.6"/><circle cx="16" cy="6" r="1.6"/>'),
  home: svg('M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6'),
  attack: svg('M5 19L17 7M14 4h6v6M5 13l6 6M4 20l3-3'),
  hold: svg('M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z'),
  raid: svg('M4 14c4-8 12-8 16 0M7 14l-2 5M12 9v10M17 14l2 5'),
  guard: svg('M4 20V9l4 3V7l4 4 4-4v5l4-3v11z'),
  free: svg('M6 12V6.5a1.5 1.5 0 013 0V11m0-6a1.5 1.5 0 013 0v6m0-5a1.5 1.5 0 013 0v6m0-3a1.5 1.5 0 013 0v5c0 4-2.500 6-6 6s-5-1.500-7-5l-2-3.500c1-1.500 2.500-.5 4 1.500'),
  bold: svg('M4 6l6 6-6 6M12 6l6 6-6 6'),
  careful: svg('M3 19h18M5 19v-5h4v5M10 19v-8h4v8M15 19v-5h4v5M12 8V4'),
  cunning: svg('M7 18h10a4 4 0 000-8 5 5 0 00-9.500-1.500A4.800 4.800 0 007 18zM3 21h12'),
  walk: svg('M5 12h13M13 6l6 6-6 6'),
  stop: svg('M7 7h10v10H7z'),
  close: svg('M6 6l12 12M18 6L6 18'),
  repair: svg('M14 6a4 4 0 015 5l-9 9-3-3 9-9zM5 7l3 3'),
  sell: svg('M12 4v16M16 7.500C15 6 9 5.500 9 9s7 2.500 7 6-6 3-7.500 1'),
  steer: '<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke-linecap="round" stroke-width="3.500"><path d="M8 18c0-14 28-14 28 0 0 10-16 10-16 2 0-5 8-5 8-1" stroke="#cfe6ee"/><path d="M12 32h22M18 40h12" stroke="#7fa9b8"/><path d="M34 26l7 6-7 6" stroke="#ffb14d"/></svg>',
  gust: '<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="#ffd79a" stroke-width="3.500" stroke-linecap="round"><path d="M7 18h22a5 5 0 10-5-5M7 26h30a5 5 0 11-5 5M7 34h15a4 4 0 11-4 4"/></svg>',
  bolt: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 20a9 9 0 0114-9 10 10 0 0115 8 6 6 0 01-1 11H14a6 6 0 01-4-10z" fill="#5f7a88"/><path d="M27 18L16 32h8l-4 13 13-17h-8z" fill="#bffcf0"/></svg>',
  river: '<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke-linecap="round" stroke-width="3.500"><path d="M6 22q6-6 12 0t12 0 12 0M6 32q6-6 12 0t12 0 12 0M6 42q6-6 12 0t12 0 12 0" stroke="#4fa8bd"/><path d="M24 15V4m-5 5l5-5 5 5" stroke="#ffb14d"/></svg>',
};
