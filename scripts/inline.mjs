// Maakt van dist-single één zelfstandig HTML-bestand: dist-single/stormland.html
import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'dist-single/';
let html = readFileSync(dir + 'index.html', 'utf8');
const read = (p) => readFileSync(dir + p.replace(/^\.\//, ''), 'utf8');
let js = '';
html = html
  .replace(/<link rel="(manifest|icon)"[^>]*>\s*/g, '')
  .replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_, p) => `<style>${read(p)}</style>`)
  .replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g, (_, p) => ((js = read(p).replace(/<\/script/g, '<\\/script')), ''))
  .replace('</title>', '</title>\n    <meta name="claude:search" content="Stormland, a browser real-time strategy game in Dutch, in the spirit of Command & Conquer, Warcraft and Age of Empires. Build a base, harvest crystal, command officers and steer the storm in low-poly 3D against the computer.">');
html = html.replace('</body>', () => `<script type="module">${js}</script></body>`);
writeFileSync(dir + 'stormland.html', html);
console.log('dist-single/stormland.html', Math.round(html.length / 1024), 'kB');
