// Bomen, struiken, graspollen en rotsblokken.
// Bomen zijn vooraf gerenderd uit gescande modellen (Poly Haven, CC0), gezien vanuit de vaste spelcamera, met kleur en normaal per punt.
// De kaartjesbomen hieronder werpen alleen nog de schaduw.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import colorUrl from '../assets/trees-color.webp';
import alphaUrl from '../assets/trees-alpha.webp';
import normalUrl from '../assets/trees-normal.webp';
import ROCKS from '../assets/rocks.json';
import { worldify } from './surface';

function rng(seed: number) {
  let s = seed;
  return () => ((s = (Math.imul(s, 1103515245) + 12345) | 0), ((s >>> 8) & 0xffff) / 65536);
}

let atlas: THREE.DataTexture | null = null;
/** Vier vakken: sparrentak, bladeren, gras, dorre struik. Grijs; de kleur komt uit het model. */
export function leafAtlas(): THREE.DataTexture {
  if (atlas) return atlas;
  const N = 512, h = N / 2;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const r = rng(11);
  const cell = (i: number, f: () => void) => {
    g.save();
    g.beginPath();
    g.rect((i % 2) * h, Math.floor(i / 2) * h, h, h);
    g.clip();
    g.translate((i % 2) * h, Math.floor(i / 2) * h);
    f();
    g.restore();
  };
  const grey = (v: number) => `rgb(${v},${v},${v})`;
  // 0: tak van links naar rechts, naalden schuin naar voren
  cell(0, () => {
    const spray = (x0: number, y0: number, x1: number, y1: number, len: number, w: number) => {
      const n = 46;
      const an = Math.atan2(y1 - y0, x1 - x0);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        const l = len * (1 - t * 0.7) * (0.75 + r() * 0.4);
        for (const s of [-1, 1]) {
          g.strokeStyle = grey(120 + r() * 100 + t * 30);
          g.lineWidth = w;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(an + s * 0.85) * l, y + Math.sin(an + s * 0.85) * l);
          g.stroke();
        }
      }
    };
    for (let i = 0; i < 9; i++) {
      const x = 6 + i * 23;
      const l = 92 * (1 - i / 11);
      for (const s of [-1, 1]) spray(x, 128, x + l * 0.75, 128 + s * l * 1.12, 20, 3.4);
    }
    spray(0, 128, 250, 128, 24, 3.6);
  });
  // 1: bladeren
  cell(1, () => {
    for (let i = 0; i < 210; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * 104;
      g.save();
      g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
      g.rotate(r() * 6.28);
      g.fillStyle = grey(95 + (i / 210) * 120 + r() * 35);
      g.beginPath();
      g.ellipse(0, 0, 15, 8, 0, 0, 6.3);
      g.fill();
      g.strokeStyle = 'rgba(60,60,60,.35)';
      g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(-14, 0); g.lineTo(14, 0); g.stroke();
      g.restore();
    }
  });
  // 2: gras
  cell(2, () => {
    for (let i = 0; i < 46; i++) {
      const x = 128 + (r() - 0.5) * 120, t = x + (x - 128) * 0.9 + (r() - 0.5) * 60, y = 250 - (0.55 + r() * 0.45) * 235;
      const v = 90 + r() * 80;
      const gr = g.createLinearGradient(0, 250, 0, y);
      gr.addColorStop(0, grey(v * 0.55));
      gr.addColorStop(1, grey(Math.min(255, v * 1.5)));
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(x - 5, 256); g.quadraticCurveTo(x, (256 + y) / 2, t, y); g.quadraticCurveTo(x + 6, (256 + y) / 2, x + 5, 256); g.fill();
    }
  });
  // 3: struikgewas
  cell(3, () => {
    const tw = (x: number, y: number, a: number, l: number, w: number) => {
      const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l;
      g.strokeStyle = grey(120); g.lineWidth = w;
      g.beginPath(); g.moveTo(x, y); g.lineTo(X, Y); g.stroke();
      if (w < 1.6) { for (let i = 0; i < 5; i++) { g.fillStyle = grey(130 + r() * 110); g.beginPath(); g.ellipse(X + (r() - 0.5) * 24, Y + (r() - 0.5) * 24, 8, 4.5, r() * 3, 0, 6.3); g.fill(); } return; }
      for (let i = 0; i < 3; i++) tw(X, Y, a + (r() - 0.5) * 1.5, l * 0.72, w * 0.62);
    };
    for (let i = 0; i < 4; i++) tw(128, 256, -Math.PI / 2 + (i - 1.5) * 0.42, 70, 6);
  });
  const d = g.getImageData(0, 0, N, N).data;
  // kleur doortrekken onder de doorzichtige delen, en één dekkend puntje voor stammen
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 30) d[i] = d[i + 1] = d[i + 2] = 120;
  for (let y = N - 6; y < N; y++) for (let x = N - 6; x < N; x++) d.set([200, 200, 200, 255], (y * N + x) * 4);
  atlas = new THREE.DataTexture(new Uint8Array(d.buffer), N, N);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.magFilter = THREE.LinearFilter;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.generateMipmaps = true;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  return atlas;
}

class Leaves {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = []; s: number[] = [];
  /** kaart met hoeken; vak in de atlas; normaal per hoek vanaf het hart van de kroon */
  card(q: THREE.Vector3[], cell: number, col: THREE.Color, heart: THREE.Vector3, up: number, sway: (v: THREE.Vector3) => number) {
    const x = (cell % 2) * 0.5, y = Math.floor(cell / 2) * 0.5;
    const uv = [[x + 0.004, y + 0.004], [x + 0.496, y + 0.004], [x + 0.496, y + 0.496], [x + 0.004, y + 0.496]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const v = q[i];
      this.p.push(v.x, v.y, v.z);
      const n = v.clone().sub(heart).normalize().add(new THREE.Vector3(0, up, 0)).normalize();
      this.n.push(n.x, n.y, n.z);
      this.u.push(uv[i][0], uv[i][1]);
      const k = 0.62 + 0.38 * Math.min(1, v.distanceTo(heart) * 1.3);
      this.c.push(col.r * k, col.g * k, col.b * k);
      this.s.push(sway(v));
    }
  }
  trunk(r0: number, r1: number, h: number, col: THREE.Color, lean = 0) {
    const g = new THREE.CylinderGeometry(r1, r0, h, 7, 2, true).translate(0, h / 2, 0).toNonIndexed();
    const a = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < a.count; i++) {
      this.p.push(a.getX(i) + lean * (a.getY(i) / h) ** 2, a.getY(i), a.getZ(i));
      this.n.push(n.getX(i), n.getY(i), n.getZ(i));
      this.u.push(0.996, 0.996);
      this.c.push(col.r, col.g, col.b);
      this.s.push(0);
    }
  }
  done() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(this.s, 1));
    return g;
  }
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function firModel(color: string): THREE.BufferGeometry {
  const l = new Leaves();
  const r = rng(5);
  const H = 2.5;
  l.trunk(0.085, 0.02, H * 0.95, new THREE.Color('#5a4433'));
  const base = new THREE.Color(color);
  for (let t = 0; t < 8; t++) {
    const k = t / 7;
    const y = 0.42 + k * (H - 0.62);
    const R = 0.86 * (1 - k * 0.82);
    const n = Math.round(8 - k * 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + t * 0.7 + r() * 0.3;
      const d = V(Math.cos(a), 0, Math.sin(a)), s = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(R * 0.46);
      const len = R * (0.9 + r() * 0.2);
      const top = y + 0.12, end = y - R * 0.3;
      const c = base.clone().offsetHSL((r() - 0.5) * 0.02, 0, (r() - 0.5) * 0.05 + k * 0.05);
      l.card([V(0, top, 0).sub(s), d.clone().multiplyScalar(len).setY(end).sub(s), d.clone().multiplyScalar(len).setY(end).add(s), V(0, top, 0).add(s)], 0, c, V(0, y - 0.35, 0), 0.7, (v) => (v.y / H) ** 2 * 0.5 + Math.hypot(v.x, v.z) * 0.25);
    }
  }
  return l.done();
}

/** flat: schermkroon zoals een acacia */
export function leafTree(color: string, flat = false): THREE.BufferGeometry {
  const l = new Leaves();
  const r = rng(flat ? 3 : 9);
  l.trunk(0.1, 0.05, flat ? 1.35 : 1.0, new THREE.Color(flat ? '#7a5a40' : '#5b4938'), flat ? 0.12 : 0);
  const base = new THREE.Color(color);
  const blobs = flat ? [[0.1, 1.45, 0, 0.62], [0.55, 1.36, 0.2, 0.42], [-0.35, 1.38, -0.3, 0.45], [0.05, 1.36, 0.48, 0.4]] : [[0, 1.25, 0, 0.56], [0.36, 1.02, 0.16, 0.42], [-0.3, 1.05, 0.26, 0.42], [-0.08, 1.0, -0.38, 0.42], [0.08, 1.62, 0.04, 0.38]];
  for (const [bx, by, bz, R] of blobs) {
    const n = Math.round(R * 30);
    for (let i = 0; i < n; i++) {
      const y = 1 - ((i + 0.5) / n) * 1.55, q = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.4 + r();
      const d = V(Math.cos(a) * q, y * (flat ? 0.4 : 0.9), Math.sin(a) * q);
      const o = V(bx, by, bz).add(d.clone().multiplyScalar(R * 0.78));
      const nrm = d.clone().add(V((r() - 0.5) * 0.9, (r() - 0.2) * 0.6, (r() - 0.5) * 0.9)).normalize();
      const s = V(0.3, 1, 0.2).cross(nrm).normalize();
      const u = nrm.clone().cross(s);
      const sz = R * (0.62 + r() * 0.25);
      const c = base.clone().offsetHSL((r() - 0.5) * 0.03, 0, (r() - 0.5) * 0.07 + (by - 1.2) * 0.07);
      l.card([[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([p, w]) => o.clone().addScaledVector(s, p * sz).addScaledVector(u, w * sz)), 1, c, V(bx * 0.6, by - 0.25, bz * 0.6), 0.45, (v) => (v.y / 1.8) ** 2 * 0.55);
    }
  }
  return l.done();
}

/** graspol: vier kaarten die naar buiten waaieren, zodat hij ook van boven vol is */
export function grassModel(): THREE.BufferGeometry {
  const l = new Leaves();
  const c = new THREE.Color('#ffffff');
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + 0.4;
    const o = V(Math.cos(a), 0, Math.sin(a)), s = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.19);
    const top = o.clone().multiplyScalar(0.23).setY(0.21), low = o.clone().multiplyScalar(-0.02);
    l.card([top.clone().sub(s), top.clone().add(s), low.clone().add(s), low.clone().sub(s)], 2, c, V(0, -4, 0), 3, (v) => (v.y > 0.05 ? 0.4 : 0));
  }
  return l.done();
}

/** Rotsblok: bol met willekeurig afgesneden vlakken. */
export function boulder(seed: number, detail = 4): THREE.BufferGeometry {
  const r = rng(seed);
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const cuts = Array.from({ length: 15 }, () => {
    const y = r() * 1.7 - 0.7, a = r() * 6.283, q = Math.sqrt(Math.max(0, 1 - y * y));
    return { n: V(Math.cos(a) * q, y, Math.sin(a) * q).normalize(), d: 0.52 + r() * 0.3 };
  });
  const p = g.attributes.position;
  const v = V(0, 0, 0);
  const sx = 0.75 + r() * 0.5, sz = 0.75 + r() * 0.5;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const c of cuts) { const o = v.dot(c.n) - c.d; if (o > 0) v.addScaledVector(c.n, -o * 0.96); }
    v.multiplyScalar(1 + Math.sin(v.x * 9 + v.y * 7) * 0.012 + Math.sin(v.z * 13 - v.y * 11) * 0.01);
    p.setXYZ(i, v.x * sx, v.y * 0.92, v.z * sz);
  }
  g.computeVertexNormals();
  const n = p.count;
  g.setAttribute('wA', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [0, 0, 1, 0]).flat(), 4));
  g.setAttribute('wB', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

/** Rotsblok uit een scan; onderkant steekt in de grond. */
export function scan(i: number): THREE.BufferGeometry {
  const d = ROCKS[i];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.v.map((x) => x / 500), 3));
  g.setIndex(d.t);
  g.computeBoundingBox();
  g.translate(0, -g.boundingBox!.max.y * 0.3, 0);
  g.computeVertexNormals();
  const n = g.attributes.position.count;
  g.setAttribute('wA', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [0, 0, 1, 0]).flat(), 4));
  g.setAttribute('wB', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

/** Per vak in de atlas: breedte en midden van het beeld ten opzichte van de boomhoogte. Hoek van de camera bij het renderen: 0.96. */
const CELLS = [[0.7011, 0.0027, 0.3037], [0.7237, 0.0075, 0.309], [0.7397, 0.0074, 0.3129], [0.8975, 0.033, 0.2671], [1.0169, 0.1073, 0.4158], [1.0621, 0.0066, 0.3948], [1.0231, -0.0726, 0.2988], [1.3394, -0.0368, 0.3388], [1.2538, -0.0282, 0.319], [1.412, 0.0952, 0.2343], [1.2779, 0.0803, 0.3053], [1.2471, 0.008, 0.2804]];
const PITCH = 0.96;
/** Eén boom als rechtop beeld. Wat onder de voet valt ligt vlak op de grond, zodat takken naar de kijker toe niet verdwijnen. */
export function spriteModel(cell: number): THREE.BufferGeometry {
  const [s, cu, cv] = CELLS[cell];
  // sparren: kluit onder de grond
  const foot = cell < 3 ? 0.055 : 0;
  const u0 = (cell % 4) / 4, v0 = Math.floor(cell / 4) / 3;
  const p: number[] = [], uv: number[] = [], sw: number[] = [];
  const top = cv + s / 2, low = cell < 3 ? foot : cv - s / 2;
  const rows = low < foot ? [low, foot, foot + (top - foot) * 0.5, top] : [foot, foot + (top - foot) * 0.5, top];
  for (const y of rows) for (const x of [cu - s / 2, cu + s / 2]) {
    const h = y - foot;
    p.push(x, h > 0 ? h / Math.cos(PITCH) : 0.03, h > 0 ? 0 : -h / Math.sin(PITCH));
    uv.push(u0 + (0.004 + ((x - cu) / s + 0.5) * 0.992) / 4, v0 + (0.004 + (0.5 - (y - cv) / s) * 0.992) / 3);
    sw.push(Math.max(0, h));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('sway', new THREE.Float32BufferAttribute(sw, 1));
  const ix: number[] = [];
  for (let r = 0; r < rows.length - 1; r++) { const k = r * 2; ix.push(k, k + 1, k + 3, k, k + 3, k + 2); }
  g.setIndex(ix);
  return g;
}

const clear = () => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; };
const TREES = { map: { value: clear() as THREE.Texture }, nor: { value: clear() as THREE.Texture } };
let busy: Promise<void> | null = null;
export function loadTrees(): Promise<void> {
  busy ??= Promise.all([colorUrl, alphaUrl, normalUrl].map(async (url) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(img, 0, 0);
    return x.getImageData(0, 0, c.width, c.height);
  })).then(([col, al, nor]) => {
    for (let i = 0; i < al.data.length; i += 4) col.data[i + 3] = al.data[i];
    for (const [k, d] of [['map', col], ['nor', nor]] as const) {
      const t = new THREE.DataTexture(new Uint8Array(d.data.buffer), d.width, d.height);
      if (k === 'map') t.colorSpace = THREE.SRGBColorSpace;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 4;
      t.needsUpdate = true;
      TREES[k].value = t;
    }
  }, (e) => console.warn('Bomen niet geladen', e));
  return busy;
}

/** Materiaal voor de boombeelden: licht per punt uit de meegerenderde normaal, wiegend in de wind. */
export function spriteMaterial(): THREE.MeshStandardMaterial {
  const m = worldify(new THREE.MeshStandardMaterial({ roughness: 0.9, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide }), false, {
    key: 'sprite',
    pars: 'attribute float sway; varying vec2 tUv; varying float tFlip; uniform float wTime, gloom; uniform vec4 storm;',
    begin: `tUv = uv; tFlip = 1.;
      #ifdef USE_INSTANCING
        tFlip = sign(instanceMatrix[0][0]);
        vec2 io = instanceMatrix[3].xz;
        float gust = .012 + .03*gloom + .035*storm.w*smoothstep(storm.z*1.3, storm.z*.5, distance(io, storm.xy));
        transformed.x += (sin(io.x*.35 + io.y*.22 + wTime*(1.1 + gloom)) + .4*sin(wTime*2.9 + io.x + position.y*4.) + gloom) * gust * sway;
      #endif`,
    fpars: 'varying vec2 tUv; varying float tFlip; uniform sampler2D map, nor; float sRough, sMetal; vec3 tN;',
    color: `
      vec4 tx = texture2D(map, tUv);
      // kleiner in beeld: dekking op peil houden
      vec2 sz = fwidth(tUv) * vec2(1536., 1152.);
      tx.a *= 1. + .22 * clamp(log2(max(sz.x, sz.y)), 0., 3.);
      tN = texture2D(nor, tUv).xyz * 2. - 1.; tN.x *= tFlip; tN = normalize(tN + vec3(0., .35, .1));
      float lum = dot(tx.rgb, vec3(.3, .6, .1));
      diffuseColor.rgb = mix(vec3(lum), tx.rgb, .9) * diffuseColor.rgb; diffuseColor.a = tx.a;
      sRough = .85; sMetal = 0.;`,
    rough: 'roughnessFactor = sRough;',
    normal: 'normal = normalize((viewMatrix * vec4(tN, 0.)).xyz);',
  });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, gl) => {
    base.call(m, sh, gl);
    Object.assign(sh.uniforms, TREES);
  };
  return m;
}
