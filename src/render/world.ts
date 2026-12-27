// Materialen, terrein, water en storm.
import * as THREE from 'three';
import { BRIDGES, MAP_SIZE, RIVER_HALF, T, makeNoise, makeRiver } from '../sim/mapgen';
import type { State } from '../sim/state';
import { STORM_RADIUS } from '../sim/rules';
import { LOOK } from '../theme';
import { bridgeModel, crystalModel, rockModel, treeModel } from './models';

/** Gedeelde waarden voor alle materialen: zicht, storm en bliksemflits. */
export const U = {
  fogTex: { value: null as THREE.DataTexture | null },
  mapSize: { value: MAP_SIZE },
  storm: { value: new THREE.Vector4(0, 0, STORM_RADIUS, 0) },
  flash: { value: new THREE.Vector4(0, 0, 0, 0) },
  time: { value: 0 },
  /** 0..1: hoe zwaar het weer overal op de kaart is */
  gloom: { value: 0 },
};

const FRAG_PARS = `
varying vec3 vW;
uniform sampler2D fogTex; uniform float mapSize; uniform vec4 storm; uniform vec4 flash;
vec3 worldLight(vec3 c) {
  float d = distance(vW.xz, storm.xy);
  float s = smoothstep(storm.z * 1.15, storm.z * 0.6, d) * storm.w;
  c = mix(c, c * vec3(0.5, 0.62, 0.78), s);
  c += c * vec3(1.6, 2.2, 2.6) * flash.w * smoothstep(flash.z, 0.0, distance(vW.xz, flash.xy));
  float f = texture2D(fogTex, vW.xz / mapSize).r;
  float edge = smoothstep(-0.5, 1.5, min(min(vW.x, vW.z), min(mapSize - vW.x, mapSize - vW.z)));
  return c * f * edge;
}`;

export function worldify<M extends THREE.Material>(mat: M, team = false): M {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW;${team ? 'attribute float team; attribute vec3 iTeam;' : ''}`)
      .replace('#include <color_vertex>', team ? '#include <color_vertex>\nvColor.rgb = mix(color.rgb, iTeam, team);' : '#include <color_vertex>')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 w4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          w4 = instanceMatrix * w4;
        #endif
        vW = (modelMatrix * w4).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = worldLight(gl_FragColor.rgb);');
  };
  mat.customProgramCacheKey = () => `w${team}`;
  return mat;
}

export const solid = (team = false) =>
  worldify(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.82, metalness: 0.05 }), team);

const SUB = 2;

export class World {
  group = new THREE.Group();
  private heights: Float32Array;
  private n: number;
  private water: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private crystals: THREE.InstancedMesh;
  private fogNow: Float32Array;
  private fogData: Uint8Array;
  private clouds: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];
  private rain: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private drizzle: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
  waterY = -1.13;

  constructor(s: State) {
    const w = s.w;
    this.n = w * SUB + 1;
    this.heights = new Float32Array(this.n * this.n);
    const river = makeRiver(s.seed);
    const r = { rng: s.seed ^ 0x99 };
    const bump = makeNoise(r, 40);
    const wide = makeNoise(r, 9);
    const tile = (x: number, y: number) => s.tiles[Math.max(0, Math.min(w - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];

    for (let j = 0; j < this.n; j++)
      for (let i = 0; i < this.n; i++) {
        const x = i / SUB;
        const y = j / SUB;
        const [u, v] = river.uv(x, y);
        const off = Math.abs(v - river.mid(u));
        let h = (bump(x / w, y / w) - 0.5) * 0.22 + (wide(x / w, y / w) - 0.5) * 0.25;
        let rock = 0;
        for (const [a, b] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) if (tile(Math.floor(x + a), Math.floor(y + b)) === T.ROCK) rock += 0.25;
        h += rock * (1.1 + bump(y / w, x / w) * 1.7);
        const bank = Math.max(0, Math.min(1, (RIVER_HALF + 0.55 - off) / 1.5));
        const e = bank * bank * (3 - 2 * bank);
        h = h * (1 - e) + (-1.05 + (bump(x / w, y / w) - 0.5) * 0.3) * e;
        this.heights[j * this.n + i] = h;
      }

    // Terrein met één kleur per vlak
    const cells = w * SUB;
    const pos = new Float32Array(cells * cells * 18);
    const col = new Float32Array(cells * cells * 18);
    const cols = Object.fromEntries((['grass', 'sand', 'rock', 'bed'] as const).map((k) => [k, LOOK[k].map((c) => new THREE.Color(c))]));
    let p = 0;
    const c = new THREE.Color();
    for (let j = 0; j < cells; j++)
      for (let i = 0; i < cells; i++) {
        const q = [[i, j], [i, j + 1], [i + 1, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]];
        const cx = (i + 0.5) / SUB;
        const cy = (j + 0.5) / SUB;
        const [u, v] = river.uv(cx, cy);
        const off = Math.abs(v - river.mid(u));
        const t = tile(Math.floor(cx), Math.floor(cy));
        for (let tri = 0; tri < 2; tri++) {
          // grens tussen zand en gras rafelig maken in plaats van langs de tegels
          const jx = cx + (bump(cy / w, cx / w) - 0.5) * 3.2 + (tri ? 0.12 : -0.12);
          const jy = cy + (bump(1 - cx / w, cy / w) - 0.5) * 3.2;
          const soft = tile(Math.floor(jx), Math.floor(jy));
          const kind = off < RIVER_HALF + 0.2 ? 'bed' : t === T.ROCK ? 'rock' : t === T.BRIDGE || soft === T.SAND || soft === T.RIVER ? 'sand' : 'grass';
          const m = wide(cx / w, cy / w) * 1.6 + bump(((cx * 7) % w) / w, ((cy * 5 + tri * 3) % w) / w) * 1.6 - 0.1;
          c.copy(cols[kind][Math.max(0, Math.min(2, Math.floor(m)))]);
          c.lerp(cols[kind][0], 0.6);
          c.offsetHSL(0, 0, (bump(((cy * 3) % w) / w, ((cx * 3) % w) / w) - 0.5) * 0.05);
          for (let k = 0; k < 3; k++) {
            const [a, b] = q[tri * 3 + k];
            pos[p] = a / SUB;
            pos[p + 1] = this.heights[b * this.n + a];
            pos[p + 2] = b / SUB;
            c.toArray(col, p);
            p += 3;
          }
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const land = new THREE.Mesh(g, worldify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));
    land.receiveShadow = true;
    this.group.add(land);

    this.scatter(s, r);

    for (const u0 of BRIDGES) {
      const at = river.at(u0);
      // helling van de rivier ter plaatse, zodat de brug er haaks op staat
      const m = new THREE.Mesh(bridgeModel(RIVER_HALF * 2 + 3.4), solid());
      m.position.set(at.x, 0.08, at.y);
      m.rotation.y = Math.PI / 4;
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }

    // Zicht
    this.fogNow = new Float32Array(w * w);
    this.fogData = new Uint8Array(w * w);
    U.fogTex.value?.dispose();
    U.fogTex.value = new THREE.DataTexture(this.fogData, w, w, THREE.RedFormat);
    U.fogTex.value.magFilter = U.fogTex.value.minFilter = THREE.LinearFilter;
    U.fogTex.value.unpackAlignment = 1;
    U.mapSize.value = w;

    // Water
    this.water = new THREE.Mesh(
      new THREE.PlaneGeometry(w, w).rotateX(-Math.PI / 2).translate(w / 2, 0, w / 2),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: U,
        vertexShader: 'varying vec3 vW; void main(){ vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }',
        fragmentShader: `${FRAG_PARS}
          uniform float time;
          void main(){
            vec2 p = vW.xz; float a = dot(p, vec2(.707,.707)), b = dot(p, vec2(.707,-.707));
            float n = sin(a*.9 - time*1.6 + sin(b*2.6+time*.5)*1.1) * .5 + sin(a*1.9 - time*2.5 + b*4.1) * .3 + sin(b*7.3 + sin(a*.7-time)*1.5) * .2;
            vec3 c = mix(vec3(.035,.16,.21), vec3(.1,.31,.36), n*.5+.5);
            c += (smoothstep(.5,.56,n) - smoothstep(.6,.68,n)) * vec3(.07,.11,.12);
            gl_FragColor = vec4(worldLight(c), .84);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.water.renderOrder = 1;
    this.group.add(this.water);

    this.crystals = new THREE.InstancedMesh(crystalModel(), worldify(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.25, emissive: '#1f9d8a', emissiveIntensity: 0.55 })), 4000);
    this.crystals.castShadow = true;
    this.crystals.frustumCulled = false;
    this.group.add(this.crystals);

    // Storm: twee draaiende wolkenlagen en regen
    for (const [y, sp] of [[7, 1], [8.6, -0.6]]) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(STORM_RADIUS * 2.9, STORM_RADIUS * 2.9).rotateX(-Math.PI / 2),
        new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, uniforms: { ...U, spin: { value: sp } },
          vertexShader: 'varying vec2 vP; void main(){ vP=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
          fragmentShader: `varying vec2 vP; uniform float time, spin; uniform vec4 storm, flash;
            float h(vec2 p){ return fract(sin(dot(p, vec2(41.3,289.1)))*43758.5); }
            float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
            float fbm(vec2 p){ return n(p)*.5+n(p*2.1+3.)*.3+n(p*4.3+7.)*.2; }
            void main(){
              float r = length(vP)/storm.z; float a = time*.22*spin + (1.4-r)*2.4*spin;
              vec2 q = mat2(cos(a),-sin(a),sin(a),cos(a))*vP;
              float f = fbm(q*.34+spin*9.);
              float ring = smoothstep(1.38,.85,r) * mix(.35,1.,smoothstep(.1,.75,r));
              float al = smoothstep(.3,.66,f) * ring * storm.w * .85;
              vec3 c = mix(vec3(.12,.16,.21), vec3(.5,.58,.64), smoothstep(.45,.85,f));
              c += flash.w * vec3(.5,.7,.8);
              gl_FragColor = vec4(c, al);
            }`,
        }),
      );
      m.position.y = y;
      m.renderOrder = 5;
      m.frustumCulled = false;
      this.clouds.push(m);
      this.group.add(m);
    }
    const drops = 900;
    const rp = new Float32Array(drops * 6);
    const rs = new Float32Array(drops * 2);
    for (let i = 0; i < drops; i++) {
      const an = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * STORM_RADIUS;
      const seed = Math.random();
      for (let k = 0; k < 2; k++) {
        rp.set([Math.cos(an) * rad, k * 0.75, Math.sin(an) * rad], i * 6 + k * 3);
        rs[i * 2 + k] = seed;
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    rg.setAttribute('seed', new THREE.BufferAttribute(rs, 1));
    this.rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: U,
      vertexShader: `attribute float seed; uniform float time; varying float vA; void main(){ float y = fract(seed*17.3 - time*1.9)*7.5; vA = position.y; vec3 p = position; p.x += (p.y + y)*.12; p.y += y; gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
      fragmentShader: 'uniform vec4 storm; varying float vA; void main(){ gl_FragColor = vec4(.72,.85,.92, .34*storm.w*smoothstep(.3,.8,storm.w)); }',
    }));
    // Lichte regen over het hele beeld zolang het stormt, ook als de kern elders is.
    this.drizzle = new THREE.LineSegments(rg.clone().scale(3, 1, 3), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: U,
      vertexShader: this.rain.material.vertexShader,
      fragmentShader: 'uniform float gloom; void main(){ gl_FragColor = vec4(.72,.85,.92, .24*gloom); }',
    }));
    this.drizzle.frustumCulled = false;
    this.drizzle.renderOrder = 4;
    this.group.add(this.drizzle);
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 4;
    this.group.add(this.rain);
  }

  private scatter(s: State, r: { rng: number }) {
    const rnd = () => {
      r.rng = (Math.imul(r.rng, 1103515245) + 12345) | 0;
      return ((r.rng >>> 8) & 0xffff) / 65536;
    };
    const sets: THREE.Matrix4[][] = [[], [], []];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < s.tiles.length; i++) {
      const t = s.tiles[i];
      const x = i % s.w;
      const y = Math.floor(i / s.w);
      const put = (set: number, sc: number) => {
        const px = x + 0.15 + rnd() * 0.7;
        const py = y + 0.15 + rnd() * 0.7;
        m.compose(new THREE.Vector3(px, this.at(px, py) - 0.05, py), q.setFromAxisAngle(up, rnd() * 6.28), new THREE.Vector3(sc, sc * (0.85 + rnd() * 0.4), sc));
        sets[set].push(m.clone());
      };
      if (t === T.TREE) {
        put(rnd() < 0.72 ? 0 : 1, 0.8 + rnd() * 0.5);
        if (rnd() < 0.6) put(rnd() < 0.8 ? 0 : 1, 0.6 + rnd() * 0.5);
      } else if (t === T.ROCK && rnd() < 0.35) put(2, 0.7 + rnd() * 0.7);
    }
    [treeModel(0), treeModel(1), rockModel()].forEach((g, i) => {
      if (!sets[i].length) return;
      const im = new THREE.InstancedMesh(g, solid(), sets[i].length);
      sets[i].forEach((mm, k) => im.setMatrixAt(k, mm));
      im.castShadow = im.receiveShadow = true;
      im.frustumCulled = false;
      this.group.add(im);
    });
  }

  /** Hoogte van het terrein (alleen beeld). */
  at(x: number, y: number): number {
    const fx = Math.max(0, Math.min(this.n - 1.001, x * SUB));
    const fy = Math.max(0, Math.min(this.n - 1.001, y * SUB));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const a = fx - i;
    const b = fy - j;
    const h = this.heights;
    const n = this.n;
    return (h[j * n + i] * (1 - a) + h[j * n + i + 1] * a) * (1 - b) + (h[(j + 1) * n + i] * (1 - a) + h[(j + 1) * n + i + 1] * a) * b;
  }

  syncCrystals(s: State) {
    const m = new THREE.Matrix4();
    let n = 0;
    for (let k = 0; k < s.res.length && n < 4000; k++) {
      if (!s.res[k]) continue;
      const x = (k % s.w) + 0.5 + (((k * 37) % 11) / 11 - 0.5) * 0.4;
      const y = Math.floor(k / s.w) + 0.5 + (((k * 53) % 13) / 13 - 0.5) * 0.4;
      const sc = 0.55 + Math.min(1, s.res[k] / 450) * 0.75;
      m.makeRotationY(k * 1.7).scale(new THREE.Vector3(sc, sc, sc)).setPosition(x, this.at(x, y) - 0.04, y);
      this.crystals.setMatrixAt(n++, m);
    }
    this.crystals.count = n;
    this.crystals.instanceMatrix.needsUpdate = true;
  }

  update(s: State, team: number, dt: number, cx: number, cy: number) {
    const w = s.weather;
    U.time.value += dt;
    const target = -1.13 + w.water * 0.98;
    this.waterY += (target - this.waterY) * Math.min(1, dt * 2);
    this.water.position.y = this.waterY;
    const st = U.storm.value;
    if (st.x === 0) st.set(w.x, w.y, STORM_RADIUS, w.intensity);
    const k = Math.min(1, dt * 5);
    st.x += (w.x - st.x) * k;
    st.y += (w.y - st.y) * k;
    st.w = w.intensity;
    U.gloom.value = Math.max(0, (w.intensity - 0.4) / 0.6);
    this.drizzle.position.set(cx, 0, cy);
    this.drizzle.visible = U.gloom.value > 0.02;
    for (const c of this.clouds) {
      c.position.x = st.x;
      c.position.z = st.y;
    }
    this.rain.position.set(st.x, 0, st.y);
    this.rain.visible = w.intensity > 0.3;

    // Zicht vloeiend laten verlopen
    const v = team >= 0 ? s.vis[team] : null;
    const f = Math.min(1, dt * 6);
    for (let i = 0; i < this.fogNow.length; i++) {
      const t = !v ? 1 : v[i] === 2 ? 1 : v[i] === 1 ? 0.48 : 0.07;
      this.fogNow[i] += (t - this.fogNow[i]) * f;
      this.fogData[i] = this.fogNow[i] * 255;
    }
    U.fogTex.value!.needsUpdate = true;
  }

  dispose() {
    U.storm.value.x = 0;
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
  }
}
