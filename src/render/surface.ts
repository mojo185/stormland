// Materialen: gedeelde weerwaarden, oppervlak van modellen, grondtexturen en omgevingslicht.
import * as THREE from 'three';
import { MAP_SIZE } from '../sim/mapgen';
import { STORM_RADIUS } from '../sim/rules';
import colorUrl from '../assets/ground-color.webp';
import reliefUrl from '../assets/ground-relief.webp';
import mColorUrl from '../assets/model-color.webp';
import mReliefUrl from '../assets/model-relief.webp';

const blank = (v: number[]) => {
  const t = new THREE.DataTexture(new Uint8Array(v), 1, 1);
  t.needsUpdate = true;
  return t;
};
const blankArray = (v: number[]) => {
  const t = new THREE.DataArrayTexture(new Uint8Array(Array.from({ length: 6 }, () => v).flat()), 1, 1, 6);
  t.needsUpdate = true;
  return t;
};

/** Gedeelde waarden voor alle materialen: zicht, storm en bliksemflits. */
export const U = {
  fogTex: { value: null as THREE.DataTexture | null },
  mapSize: { value: MAP_SIZE },
  storm: { value: new THREE.Vector4(0, 0, STORM_RADIUS, 0) },
  flash: { value: new THREE.Vector4(0, 0, 0, 0) },
  time: { value: 0 },
  /** 0..1: hoe zwaar het weer overal op de kaart is */
  gloom: { value: 0 },
  /** 0..1: de cel bestaat uit zand in plaats van onweer */
  sand: { value: 0 },
  frost: { value: 0 },
  mist: { value: 0 },
  ice: { value: 0 },
  waterY: { value: -1.13 },
  sunDir: { value: new THREE.Vector3(-0.55, 0.78, 0.28).normalize() },
  sunCol: { value: new THREE.Color('#fff') },
  skyCol: { value: new THREE.Color('#9fb8c8') },
  /** stof van de streek, op de onderkant van voertuigen en gebouwen */
  dust: { value: new THREE.Color('#a08a64') },
  detail: { value: detailTexture() },
  /** rood: omgewoelde grond, groen: schroeiplekken */
  wearTex: { value: blank([0, 0, 0, 255]) as THREE.Texture },
  gCol: { value: blankArray([107, 107, 107, 255]) as THREE.DataArrayTexture },
  gRel: { value: blankArray([128, 128, 128, 255]) as THREE.DataArrayTexture },
  /** modellen: verf, staal, beton, golfplaat, doek, vloer */
  mCol: { value: blankArray([107, 107, 107, 255]) as THREE.DataArrayTexture },
  mRel: { value: blankArray([128, 128, 128, 255]) as THREE.DataArrayTexture },
};

export const FRAG_PARS = `
#ifdef WTEAM
  #define WMIST 0.45
#else
  #define WMIST 1.0
#endif
varying vec3 vW;
uniform sampler2D fogTex; uniform float mapSize; uniform vec4 storm; uniform vec4 flash;
uniform float sand, frost, mist, wTime;
vec3 worldLight(vec3 c) {
  float d = distance(vW.xz, storm.xy);
  float s = smoothstep(storm.z * 1.15, storm.z * 0.6, d) * storm.w;
  c = mix(c, mix(c * vec3(0.5, 0.62, 0.78), c * vec3(0.8, 0.62, 0.42) + vec3(0.17, 0.11, 0.05), sand), s * mix(1.0, WMIST, sand));
  #ifndef WTEAM
    // rijp op het land, in vlekken; eenheden en gebouwen houden hun kleur
    float rime = smoothstep(-0.9, 0.7, sin(vW.x * 0.9 + sin(vW.z * 0.7) * 1.4) * 0.6 + sin(vW.z * 1.3 + vW.x * 0.35) * 0.5);
    c = mix(c, dot(c, vec3(0.3, 0.5, 0.2)) * vec3(1.15, 1.3, 1.42) + vec3(0.13, 0.17, 0.2), frost * (0.14 + 0.24 * rime));
  #endif
  c += c * vec3(1.6, 2.2, 2.6) * flash.w * smoothstep(flash.z, 0.0, distance(vW.xz, flash.xy));
  float f = texture2D(fogTex, vW.xz / mapSize).r;
  // mistbanken die langzaam over het veld schuiven
  float bank = 0.5 + 0.28 * sin(vW.x * 0.21 + wTime * 0.16 + sin(vW.z * 0.17) * 1.8) + 0.22 * sin(vW.z * 0.33 - wTime * 0.11 + vW.x * 0.12);
  c = mix(c, vec3(0.42, 0.49, 0.5) / max(f, 0.35), mist * (0.16 + 0.44 * bank) * WMIST);
  float edge = smoothstep(-0.5, 1.5, min(min(vW.x, vW.z), min(mapSize - vW.x, mapSize - vW.z)));
  return c * f * edge;
}`;

/** Extra vertexcode die `transformed` mag aanpassen, en fragmentcode per plek in het three-materiaal. */
export interface Hook { key: string; pars?: string; begin?: string; fpars?: string; color?: string; rough?: string; normal?: string; emissive?: string; ao?: string }

export function worldify<M extends THREE.Material>(mat: M, team = false, h: Hook = { key: '' }, world = true): M {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { wTime: U.time });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vWN;\n${h.pars ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${h.begin ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 w4 = vec4(transformed, 1.0);
        vWN = objectNormal;
        #ifdef USE_INSTANCING
          w4 = instanceMatrix * w4;
          vWN = mat3(instanceMatrix) * vWN;
        #endif
        vW = (modelMatrix * w4).xyz;
        vWN = normalize(mat3(modelMatrix) * vWN);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${team ? '#define WTEAM' : ''}\n${FRAG_PARS}\nvarying vec3 vWN;\n${h.fpars ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${h.color ?? ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${h.rough ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${h.normal ?? ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${h.rough ? 'metalnessFactor = sMetal;' : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${h.emissive ?? ''}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${h.ao ?? ''}`)
      .replace('#include <opaque_fragment>', world ? '#include <opaque_fragment>\ngl_FragColor.rgb = worldLight(gl_FragColor.rgb);' : '#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => `w${team}${h.key}${world}`;
  return mat;
}

/** Vlakverdeling (R), vuil (G), krassen (B) en toon per plaat (A), naadloos herhaalbaar. */
function detailTexture() {
  const N = 256;
  const d = new Uint8Array(N * N * 4);
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) | 0), ((seed >>> 8) & 0xffff) / 65536);
  const noise = (cells: number) => {
    const g = Array.from({ length: cells * cells }, rnd);
    return (x: number, y: number) => {
      const fx = (x / N) * cells, fy = (y / N) * cells;
      const i = Math.floor(fx), j = Math.floor(fy);
      const u = (fx - i) ** 2 * (3 - 2 * (fx - i)), v = (fy - j) ** 2 * (3 - 2 * (fy - j));
      const q = (a: number, b: number) => g[(b % cells) * cells + (a % cells)];
      return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v;
    };
  };
  const ns = [4, 9, 21, 50].map(noise);
  const fine = [64, 128].map(noise);
  const line = new Float32Array(N * N);
  const tone = new Float32Array(N * N);
  const cut = (x0: number, y0: number, x1: number, y1: number, k: number) => {
    const w = x1 - x0, h = y1 - y0;
    if (k > 4 || Math.min(w, h) < 26 || (k > 2 && rnd() < 0.35)) {
      const t = rnd();
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const e = Math.min(x - x0, y - y0, x1 - 1 - x, y1 - 1 - y);
          line[y * N + x] = e < 1 ? 1 : e < 2 ? 0.35 : 0;
          tone[y * N + x] = t;
          // klinknagels langs de rand
          if (e >= 4 && e <= 5 && (x + y) % 13 < 2 && w > 30 && h > 30 && t > 0.5) line[y * N + x] = 0.55;
        }
      return;
    }
    const r = 0.32 + rnd() * 0.36;
    if (w > h) { const m = Math.round(x0 + w * r); cut(x0, y0, m, y1, k + 1); cut(m, y0, x1, y1, k + 1); }
    else { const m = Math.round(y0 + h * r); cut(x0, y0, x1, m, k + 1); cut(x0, m, x1, y1, k + 1); }
  };
  cut(0, 0, N, N, 0);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const k = y * N + x;
      const g = ns[0](x, y) * 0.4 + ns[1](x, y) * 0.3 + ns[2](x, y) * 0.2 + ns[3](x, y) * 0.1;
      d[k * 4] = line[k] * 255;
      d[k * 4 + 1] = Math.max(0, Math.min(1, (g - 0.5) * 2.2 + 0.5)) * 255;
      d[k * 4 + 2] = (fine[0](x, y) * 0.55 + fine[1](x, y) * 0.45) * 255;
      d[k * 4 + 3] = tone[k] * 255;
    }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const MODEL = (team: boolean): Hook => ({
  key: 'model',
  pars: `attribute vec4 surf; attribute vec4 extra; varying vec4 vS; varying vec4 vX; varying vec3 vO, vON, vTx, vTz; ${team ? 'attribute vec3 iTeam; varying vec3 vT;' : ''}`,
  begin: `vS = surf; vX = extra; vO = position; vON = normal; ${team ? 'vT = iTeam;' : ''}
    mat3 tv = mat3(modelViewMatrix);
    #ifdef USE_INSTANCING
      tv = tv * mat3(instanceMatrix);
    #endif
    vTx = tv * vec3(1., 0., 0.); vTz = tv * vec3(0., 0., 1.);`,
  fpars: `varying vec4 vS; varying vec4 vX; varying vec3 vO, vON, vTx, vTz; ${team ? 'varying vec3 vT;' : ''}
    uniform mediump sampler2DArray mCol, mRel;
    uniform sampler2D detail; uniform vec3 dust; float sRough, sMetal; vec3 sGlow, oN;`,
  color: `
    float lay = floor(vX.z + .02), pan = (vX.z - lay) / .9, tex = step(lay, 5.5);
    vec3 bw = pow(abs(vON), vec3(6.)); bw /= bw.x + bw.y + bw.z;
    vec3 dp = vO * 0.72 + 0.37;
    vec4 dt = texture2D(detail, dp.zy) * bw.x + texture2D(detail, dp.xz) * bw.y + texture2D(detail, dp.xy) * bw.z;
    vec4 d2 = texture2D(detail, dp.zy * .31 + .2) * bw.x + texture2D(detail, dp.xz * .31 + .2) * bw.y + texture2D(detail, dp.xy * .31 + .2) * bw.z;
    vec3 q = vO * (lay < .5 ? .85 : lay < 1.5 ? 1.1 : lay < 2.5 ? .62 : lay < 3.5 ? .7 : lay < 4.5 ? 2.6 : .55) + .13;
    vec3 tc = texture(mCol, vec3(q.zy, lay)).rgb * bw.x + texture(mCol, vec3(q.xz, lay)).rgb * bw.y + texture(mCol, vec3(q.xy, lay)).rgb * bw.z;
    vec3 r1 = texture(mRel, vec3(q.zy, lay)).xyz, r2 = texture(mRel, vec3(q.xz, lay)).xyz, r3 = texture(mRel, vec3(q.xy, lay)).xyz;
    float hgt = mix(.5, r1.z * bw.x + r2.z * bw.y + r3.z * bw.z, tex);
    oN = (vec3(0., r1.y - .5, r1.x - .5) * bw.x + vec3(r2.x - .5, 0., r2.y - .5) * bw.y + vec3(r3.x - .5, r3.y - .5, 0.) * bw.z) * tex * (lay == 3. ? 2.6 : 2.3);
    vec3 base = diffuseColor.rgb;
    // camouflage: twee grillige vlekken
    if (vX.x < -.5) {
      vec4 k1 = texture2D(detail, vO.xz * .23 + vO.y * .11 + .31), k2 = texture2D(detail, vO.zx * .29 + vO.y * .17 + .7);
      base = mix(base, base * vec3(.5, .52, .5), smoothstep(.55, .59, k1.g + (dt.b - .5) * .12));
      base = mix(base, base * vec3(1.3, 1.16, .9), smoothstep(.62, .66, k2.g + (dt.b - .5) * .12));
    }
    ${team ? 'float tm = clamp(vX.x, 0., 1.); tm *= tm > .9 ? 1. : 1. - .8 * smoothstep(.5, .66, d2.g * .55 + dt.g * .3 + dt.b * .15); vec3 tp = mix(vec3(dot(vT, vec3(.3, .59, .11))), vT, .88) * .36; base = mix(base, tp, tm);' : ''}
    base *= mix(vec3(1.), min(pow(tc, vec3(2.2)) * 6.6, vec3(2.6)), tex);
    base *= mix(1., .84 + .32 * dt.a, pan);
    base *= mix(1., .3, dt.r * pan);
    float soft = 1. - step(.01, vS.z);
    // verschoten verf, regenstrepen en roet
    base *= mix(1., .62 + .76 * d2.g, soft * tex * .7);
    float up = clamp(vON.y, 0., 1.);
    float streak = texture2D(detail, vec2((vO.x + vO.z) * 1.7, vO.y * .09)).g;
    base *= 1. - smoothstep(.5, .85, streak) * (1. - abs(vON.y)) * .42 * tex * soft;
    sRough = clamp(vS.x + (dt.g - .5) * .2 * soft + (hgt - .5) * .25, .05, 1.); sMetal = vS.y;
    // afgesleten randen en roest in de hoeken
    float worn = smoothstep(.55, .75, vX.y * (.3 + dt.b * .7) * (.5 + d2.g * .85)) * soft;
    base = mix(base, vec3(.17, .165, .16), worn * .75); sRough = mix(sRough, .42, worn); sMetal = mix(sMetal, .7, worn * step(lay, 1.5));
    float vao = vS.w;
    float rust = smoothstep(.62, .82, d2.g * .6 + dt.g * .35 + (1. - vao) * .3) * tex * step(lay, 3.5) * step(abs(lay - 2.), 9.) * (lay == 2. ? .25 : .7) * soft;
    base = mix(base, vec3(.13, .062, .033) * (.6 + dt.b), rust * .6); sRough = mix(sRough, .92, rust); sMetal *= 1. - rust * .8;
    // stof op vlakke delen, modder onderaan
    float low = smoothstep(.36, .0, vX.w + (dt.g - .5) * .34) * soft;
    float dirt = max(low * .46, up * soft * tex * smoothstep(.35, .8, d2.g * .6 + dt.g * .4) * .34);
    base = mix(base, dust * (.4 + .5 * dt.g), dirt); sRough = mix(sRough, .97, dirt); sMetal *= 1. - dirt;
    base *= mix(1., .3 + .7 * vao, soft) * mix(1., .75 + .5 * hgt, tex);
    sGlow = pow(base, vec3(1.7)) * vS.z * 1.9; base *= mix(.35, 1., soft);
    diffuseColor.rgb = base;`,
  rough: 'roughnessFactor = sRough;',
  normal: 'normal = normalize(normal + normalize(vTx) * oN.x + normalize(cross(vTz, vTx)) * oN.y + normalize(vTz) * oN.z);',
  emissive: 'totalEmissiveRadiance += sGlow;',
  ao: 'reflectedLight.indirectDiffuse *= vao; reflectedLight.indirectSpecular *= vao; reflectedLight.directSpecular *= .3 + .7 * vao;',
});

/** Oppervlak voor alle modellen uit de Kit. */
export const solid = (team = false, world = true) => worldify(new THREE.MeshStandardMaterial({ vertexColors: true }), team, MODEL(team), world);

/** Grond en rotsen: zes lagen die op reliëf in elkaar grijpen. Gewichten: wA = gras, zand, rots, bedding; wB = modder, grind. */
export const GROUND = (inst = false): Hook => ({
  key: `ground${inst}`,
  pars: 'attribute vec4 wA; attribute vec2 wB; varying vec4 vA; varying vec2 vB;',
  begin: 'vA = wA; vB = wB;',
  fpars: `varying vec4 vA; varying vec2 vB; uniform mediump sampler2DArray gCol, gRel; uniform sampler2D detail, wearTex;
    uniform vec3 tints[12]; uniform float snow, waterY, gloom, ice; float sRough, sMetal; vec3 gN; float gAO;
    void lay(int i, vec2 uv, vec2 dx, vec2 dy, float w, float mac, inout vec3 c, inout vec3 r, inout float s){
      if (w < .004) return;
      vec3 rel = textureGrad(gRel, vec3(uv, float(i)), dx, dy).xyz;
      float k = w * w * (.12 + rel.z) + w * .02;
      k = pow(k, 1.6);
      c += pow(textureGrad(gCol, vec3(uv, float(i)), dx, dy).rgb, vec3(2.2)) * 6.6 * mix(tints[i*2], tints[i*2+1], mac) * k; r += rel * k; s += k;
    }`,
  color: `
    vec2 P = vW.xz;
    vec4 m1 = texture2D(detail, P * .021), m2 = texture2D(detail, P * .083 + .4);
    float mac = smoothstep(.25, .75, m1.g * .65 + m2.g * .35);
    vec4 A = vA; vec2 B = vB;
    vec2 wr = texture2D(wearTex, P / mapSize).rg;
    float trod = smoothstep(.12, .75, wr.r + (m2.g - .5) * .5);
    A.x *= 1. - trod * .96; A.y *= 1. - trod * .5; B.y += trod * .55 * (1. - A.z); B.x += trod * .4 * (1. - A.z);
    float steep = smoothstep(.84, .62, normalize(vWN).y); A.z = max(A.z, steep * (1. - A.w)); A.xy *= 1. - steep;
    vec3 gc = vec3(0.), rl = vec3(0.); float sw = 0.;
    vec2 q = P * .3, qx = dFdx(q), qy = dFdy(q);
    lay(0, q * 1.35, qx * 1.35, qy * 1.35, A.x, mac, gc, rl, sw);
    lay(1, q, qx, qy, A.y, mac, gc, rl, sw);
    lay(3, q * 1.2, qx * 1.2, qy * 1.2, A.w, mac, gc, rl, sw);
    lay(4, q * .8, qx * .8, qy * .8, B.x, mac, gc, rl, sw);
    lay(5, q * 1.1, qx * 1.1, qy * 1.1, B.y, mac, gc, rl, sw);
    vec3 wn = normalize(vWN);
    vec3 side = vec3(0.);
    if (A.z > .004) {
      vec3 aw = pow(abs(normalize(cross(dFdx(vW), dFdy(vW)))) * .6 + abs(wn) * .4, vec3(5.)); aw /= aw.x + aw.y + aw.z;
      vec3 v = vW * .3;
      vec2 u1 = v.zy, u2 = v.xy;
      vec3 s1 = vec3(0.), s2 = vec3(0.), r1 = vec3(0.), r2 = vec3(0.), c3 = vec3(0.), r3 = vec3(0.); float k1 = 0., k2 = 0., k3 = 0.;
      lay(2, u1, dFdx(u1), dFdy(u1), 1., mac, s1, r1, k1);
      lay(2, u2, dFdx(u2), dFdy(u2), 1., mac, s2, r2, k2);
      lay(2, q, qx, qy, 1., mac, c3, r3, k3);
      vec3 rc = s1 / k1 * aw.x + s2 / k2 * aw.z + c3 / k3 * aw.y, rr = r1 / k1 * aw.x + r2 / k2 * aw.z + r3 / k3 * aw.y;
      float k = A.z * A.z * (.12 + rr.z) + A.z * .02; k *= k * 1.6;
      gc += rc * k; rl += vec3(.5, .5, rr.z) * k; sw += k;
      vec2 n1 = r1.xy / k1 - .5, n2 = r2.xy / k2 - .5, n3 = r3.xy / k3 - .5;
      side = (vec3(0., n1.y, n1.x) * aw.x + vec3(n2.x, n2.y, 0.) * aw.z + vec3(n3.x, 0., n3.y) * aw.y) * 2. * clamp(k / sw, 0., 1.);
    }
    gc /= sw; rl /= sw;
    gN = normalize(wn + vec3(rl.x - .5, 0., rl.y - .5) * 2.2 + side * 1.3);
    sRough = .96 - rl.z * .12; sMetal = 0.;
    gAO = .55 + .45 * smoothstep(0., .5, rl.z);
    gc *= .86 + .28 * m2.b;
    // schroeiplekken, sneeuwkappen, natte oevers en regen
    gc = mix(gc, gc * .16 + .006, smoothstep(.1, .8, wr.g * (.7 + .6 * rl.z)) * .9);
    float cap = snow * smoothstep(1.0, 1.9, vW.y + (m2.g - .5) * 2.4 + (m1.b - .5) * .8 - rl.z * .5) * smoothstep(.7, .93, gN.y);
    cap = max(cap, frost * smoothstep(.42, .62, m2.g * .55 + m1.b * .2 + rl.z * .32) * smoothstep(.35, .7, gN.y) * smoothstep(waterY - .1, waterY + .5, vW.y) * .85);
    gc = mix(gc, vec3(.44, .5, .58) * (.7 + .5 * rl.z), cap); sRough = mix(sRough, .75, cap);
    float wet = max(smoothstep(waterY + .32 + rl.z * .12, waterY + .06, vW.y), gloom * .55 * (1. - rl.z * .5));
    gc *= 1. - wet * .45; sRough = mix(sRough, .32, wet * .8);
    diffuseColor.rgb = gc;`,
  rough: 'roughnessFactor = sRough;',
  normal: 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);',
  ao: 'reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO;',
});

let loading: Promise<void> | null = null;
/** Laadt alle texturen één keer. Tot die tijd zijn grond en modellen effen. */
export function loadGround(): Promise<void> {
  loading ??= Promise.all([[colorUrl, 'gCol'], [reliefUrl, 'gRel'], [mColorUrl, 'mCol'], [mReliefUrl, 'mRel']].map(async ([url, k]) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    const S = (c.width = img.width);
    c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(img, 0, 0);
    const t = new THREE.DataArrayTexture(new Uint8Array(x.getImageData(0, 0, S, S * 6).data.buffer), S, S, 6);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    U[k as 'gCol'].value = t;
  })).then(() => undefined, (e) => console.warn('Grondtexturen niet geladen', e));
  return loading;
}

/** Lucht om in te spiegelen: zacht wolkendek met een lichte horizon en een zon. */
export function skyEnv(gl: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; void main(){ vec3 n = normalize(d); float y = n.y;
      vec3 c = mix(vec3(1.05,1.08,1.1), vec3(.3,.5,.85), smoothstep(0.,.7,y));
      c = mix(c, vec3(1.35), .5*smoothstep(.1,.8, sin(n.x*7.+n.z*3.)*sin(n.z*6.-n.x*2.))*smoothstep(.05,.3,y));
      c = mix(c, vec3(.2,.17,.13), smoothstep(.04,-.08,y));
      c += vec3(14.,12.,9.)*smoothstep(.95,.985, dot(n, normalize(vec3(-.55,.6,.3))));
      gl_FragColor = vec4(c,1.); }`,
  })));
  const p = new THREE.PMREMGenerator(gl);
  const t = p.fromScene(s, 0.01).texture;
  p.dispose();
  return t;
}
