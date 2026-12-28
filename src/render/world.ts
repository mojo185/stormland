// Terrein, begroeiing, water en weer.
import * as THREE from 'three';
import { T, makeNoise, makeRiver } from '../sim/mapgen';
import type { State } from '../sim/state';
import { SAND_RADIUS, STORM_RADIUS } from '../sim/rules';
import { BIOME } from '../theme';
import type { Biome } from '../theme';
import { bridgeModel, crystalModel } from './models';
import { boulder, firModel, grassModel, leafAtlas, leafTree, loadTrees, scan, spriteMaterial, spriteModel } from './flora';
import { FRAG_PARS, GROUND, U, loadGround, solid, worldify } from './surface';

export { U, solid };

const SUB = 3;
/** punten per tegel in de slijtagekaart */
const WEAR = 4;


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
  private snow: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private dust: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
  waterY = -1.13;
  private bio: Biome;
  private wear: Uint8Array;
  private wearDirty = true;
  private wearT = 0;
  private known = new Set<number>();
  private w: number;
  /** graspollen; uit op trage toestellen */
  private tufts: THREE.InstancedMesh[] = [];

  constructor(s: State) {
    const w = (this.w = s.w);
    const bio = (this.bio = BIOME[s.map]);
    void loadGround();
    void loadTrees();
    U.dust.value.set(bio.mud[1]);
    this.n = w * SUB + 1;
    this.heights = new Float32Array(this.n * this.n);
    const river = makeRiver(s.seed, s.map);
    const r = { rng: s.seed ^ 0x99 };
    const bump = makeNoise(r, 40);
    const wide = makeNoise(r, 9);
    const crag = makeNoise(r, 130);
    const tile = (x: number, y: number) => s.tiles[Math.max(0, Math.min(w - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];

    for (let j = 0; j < this.n; j++)
      for (let i = 0; i < this.n; i++) {
        const x = i / SUB;
        const y = j / SUB;
        const off = river.edge(x, y) + (crag(y / w, x / w) - 0.5) * 0.7;
        let h = (bump(x / w, y / w) - 0.5) * 0.22 + (wide(x / w, y / w) - 0.5) * 0.25;
        // droog land blijft boven de hoogste waterstand
        h = Math.max(h, -0.05);
        let rock = 0;
        for (const [a, b] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) if (tile(Math.floor(x + a), Math.floor(y + b)) === T.ROCK) rock += 0.25;
        const ridge = 1 - Math.abs(crag(x / w, y / w) * 2 - 1);
        h += rock * (0.9 + bump(y / w, x / w) * 1.8 + ridge * 0.65);
        const bank = Math.max(0, Math.min(1, (0.55 - off) / 1.5));
        const e = bank * bank * (3 - 2 * bank);
        h = h * (1 - e) + (-1.05 + (bump(x / w, y / w) - 0.5) * 0.3) * e;
        this.heights[j * this.n + i] = h;
      }

    // Terrein: gladde vlakken met per hoekpunt de mengverhouding van zes grondsoorten
    const V = this.n * this.n;
    const pos = new Float32Array(V * 3);
    const wA = new Float32Array(V * 4);
    const wB = new Float32Array(V * 2);
    /** aandeel tegels dat aan f voldoet, zacht over de grenzen heen */
    const share = (x: number, y: number, f: (t: number) => boolean, rad: number) => {
      let n = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (f(tile(Math.floor(x + a * rad), Math.floor(y + b * rad)))) n += (2 - Math.abs(a)) * (2 - Math.abs(b));
      return n / 16;
    };
    for (let j = 0; j < this.n; j++)
      for (let i = 0; i < this.n; i++) {
        const k = j * this.n + i;
        const x = i / SUB;
        const y = j / SUB;
        pos.set([x, this.heights[k], y], k * 3);
        const off = river.edge(x, y) + (crag(y / w, x / w) - 0.5) * 0.9;
        // rafelige grenzen
        const jx = x + (crag(y / w, x / w) - 0.5) * 1.5 + (bump(x / w, 1 - y / w) - 0.5) * 2;
        const jy = y + (crag(1 - y / w, x / w) - 0.5) * 1.5 + (bump(1 - x / w, y / w) - 0.5) * 2;
        const bed = Math.max(0, Math.min(1, (0.35 - off) / 0.9));
        const rock = Math.min(1, share(x, y, (t) => t === T.ROCK, 0.45) * 1.7);
        const sand = share(jx, jy, (t) => t === T.SAND || t === T.RIVER || t === T.BRIDGE, 0.7);
        const wood = share(jx, jy, (t) => t === T.TREE, 0.8);
        const near = share(x, y, (t) => t === T.ROCK, 1.3) * (1 - rock);
        const n1 = wide(y / w, x / w);
        const land = (1 - bed) * (1 - rock);
        wA.set([land * (1 - sand), land * sand * (0.45 + n1 * 0.5), rock * (1 - bed * 0.5), bed], k * 4);
        wB.set([land * (sand * Math.max(0, 0.75 - n1) * 1.1 + wood * 0.45), land * Math.min(1, near * 1.3 + sand * 0.12)], k * 2);
      }
    const idx: number[] = [];
    for (let j = 0; j < this.n - 1; j++)
      for (let i = 0; i < this.n - 1; i++) {
        const k = j * this.n + i;
        if ((i + j) % 2) idx.push(k, k + this.n, k + 1, k + 1, k + this.n, k + this.n + 1);
        else idx.push(k, k + this.n, k + this.n + 1, k, k + this.n + 1, k + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('wA', new THREE.BufferAttribute(wA, 4));
    g.setAttribute('wB', new THREE.BufferAttribute(wB, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const land = new THREE.Mesh(g, this.ground());
    land.receiveShadow = land.castShadow = true;
    this.group.add(land);

    // Slijtage: rond gebouwen, onder rupsbanden en na inslagen
    this.wear = new Uint8Array(w * w * WEAR * WEAR * 4);
    const wt = new THREE.DataTexture(this.wear, w * WEAR, w * WEAR);
    wt.magFilter = wt.minFilter = THREE.LinearFilter;
    U.wearTex.value.dispose();
    U.wearTex.value = wt;

    this.scatter(s, r);

    for (const at of river.bridges) {
      // helling van de rivier ter plaatse, zodat de brug er haaks op staat
      const m = new THREE.Mesh(bridgeModel(at.half * 2 + 3.4), solid());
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

    // Water: diepte uit het terrein, golven, schuim langs de oever en spiegeling van zon en lucht
    const hd = new Uint16Array(V);
    for (let i = 0; i < V; i++) hd[i] = THREE.DataUtils.toHalfFloat(this.heights[i]);
    const ht = new THREE.DataTexture(hd, this.n, this.n, THREE.RedFormat, THREE.HalfFloatType);
    ht.magFilter = ht.minFilter = THREE.LinearFilter;
    ht.needsUpdate = true;
    this.water = new THREE.Mesh(
      new THREE.PlaneGeometry(w, w).rotateX(-Math.PI / 2).translate(w / 2, 0, w / 2),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { ...U, wTime: U.time, hTex: { value: ht }, shallow: { value: new THREE.Color(bio.water[0]) }, deep: { value: new THREE.Color(bio.water[1]) } },
        vertexShader: 'varying vec3 vW; void main(){ vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }',
        fragmentShader: `${FRAG_PARS}
          uniform float ice, gloom; uniform sampler2D hTex, detail; uniform vec3 shallow, deep, sunDir, sunCol, skyCol;
          float hgt(vec2 p){ return texture2D(detail, p).g; }
          float waves(vec2 p){
            return hgt(p*.05 + wTime*vec2(.012,.009)) + .55*hgt(p*.13 - wTime*vec2(.021,-.012)) + .28*hgt(p*.31 + wTime*vec2(-.03,.034)) + .13*hgt(p*.77 + wTime*vec2(.05,-.04)) + .06*hgt(p*1.7 - wTime*vec2(.06,.05));
          }
          void main(){
            vec2 p = vW.xz;
            float dep = vW.y - texture2D(hTex, (p*3. + .5) / (mapSize*3. + 1.)).r;
            if (dep < -.02) discard;
            float amp = mix(.8, 1.7, gloom);
            float e = .06, h0 = waves(p);
            vec3 n = normalize(vec3((h0 - waves(p+vec2(e,0.)))*amp, e*3.2, (h0 - waves(p+vec2(0.,e)))*amp));
            vec3 v = normalize(cameraPosition - vW);
            float fr = .03 + .97*pow(1. - max(dot(n, v), 0.), 5.);
            float k = 1. - exp(-dep*2.9);
            float silt = hgt(p*.018 + 3.1);
            vec3 c = mix(shallow * .62, deep * mix(.75, 1.35, silt), k) * (.35 + .5*sunCol);
            
            c = mix(c, skyCol*.8, clamp(fr*1.6, 0., .6));
            vec3 hv = normalize(sunDir + v);
            c += sunCol * pow(max(dot(n, hv), 0.), 700.) * 5. * (1. - gloom*.7);
            // schuim: een rand die ademt, plus koppen bij storm
            float lace = hgt(p*.42 + n.xz*.25 + wTime*.01);
            float rim = smoothstep(.2 + .08*sin(wTime*1.1 + h0*7.), .0, dep);
            float line = smoothstep(.055, .0, abs(dep - .2 - .07*sin(wTime*.9 + p.x*.4 + p.y*.5)));
            float full = smoothstep(-1.05, -.6, vW.y);
            float foam = smoothstep(.62, 1.05, rim*.7 + lace*.62)*.6 + line*smoothstep(.42,.75,lace)*.28 + gloom*smoothstep(1.28, 1.5, h0)*.6;
            foam *= full;
            c = mix(c, vec3(.6,.63,.6)*(.35 + .65*sunCol), clamp(foam, 0., .75));
            float al = clamp(smoothstep(0., .1, dep) * mix(.5, .97, k) + foam*.5, 0., 1.);
            // ijs: bleke schotsen met barsten, dat van de oevers naar het midden dichtgroeit
            if (ice > .001) {
              vec2 w = p + (vec2(hgt(p*.09), hgt(p*.09+.5)) - .5)*2.2;
              vec2 ip = floor(w*.55), f = fract(w*.55); float d1 = 9., d2 = 9.;
              for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++) { vec2 o = vec2(float(x),float(y)); vec2 s = fract(sin(vec2(dot(ip+o,vec2(127.1,311.7)), dot(ip+o,vec2(269.5,183.3))))*43758.5); float d = length(o + s - f); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
              float crack = smoothstep(.05, .0, d2 - d1);
              float grown = smoothstep(0., .25, ice*1.35 - k*.8 - lace*.25);
              vec3 q = mix(vec3(.36,.56,.68), vec3(.78,.88,.94), smoothstep(.25,.75,hgt(p*.17)))*(.3 + .7*sunCol);
              q = mix(q, vec3(.1,.28,.38), crack*.75);
              q = mix(q, skyCol*1.2, fr*1.4) + sunCol*pow(max(dot(normalize(n*vec3(.25,1.,.25)), hv), 0.), 90.)*.7;
              c = mix(c, q, grown); al = mix(al, .97*smoothstep(0.,.06,dep), grown);
            }
            gl_FragColor = vec4(worldLight(c), al);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.water.renderOrder = 1;
    this.group.add(this.water);

    this.crystals = new THREE.InstancedMesh(crystalModel(), solid(), 4000);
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
          fragmentShader: `varying vec2 vP; uniform float time, spin, sand; uniform vec4 storm, flash;
            float h(vec2 p){ return fract(sin(dot(p, vec2(41.3,289.1)))*43758.5); }
            float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
            float fbm(vec2 p){ return n(p)*.46+n(p*2.1+3.)*.27+n(p*4.3+7.)*.16+n(p*9.1+1.)*.11; }
            void main(){
              float r = length(vP)/10.; float a = time*.22*spin + (1.4-r)*1.15*spin;
              vec2 q = mat2(cos(a),-sin(a),sin(a),cos(a))*vP;
              float f = fbm(q*.42+spin*9.);
              float ring = smoothstep(1.38,.85,r) * mix(.35,1.,smoothstep(.1,.75,r));
              float al = smoothstep(.3,.66,f) * ring * storm.w * .62;
              float lit = clamp((f - fbm(q*.42+spin*9.+vec2(-.35,.25)))*3.2 + .45, 0., 1.);
              vec3 c = mix(vec3(.018,.026,.042), vec3(.2,.26,.32), lit*smoothstep(.35,.8,f));
              c += vec3(.12,.3,.36) * smoothstep(.45,.0,r) * smoothstep(.5,.75,f) * (.5+.5*sin(time*3.+f*20.)) * .5;
              c = mix(c, mix(vec3(.17,.08,.025), vec3(.62,.37,.14), lit), sand);
              al *= mix(1., .4, sand);
              c += flash.w * vec3(.2,.34,.44) * (.2 + f*f);
              gl_FragColor = vec4(c, al);
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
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
      fragmentShader: 'uniform vec4 storm; varying float vA; void main(){ gl_FragColor = vec4(.5,.66,.78, .3*storm.w*smoothstep(.3,.8,storm.w)); }',
    }));
    // Lichte regen over het hele beeld zolang het stormt, ook als de kern elders is.
    this.drizzle = new THREE.LineSegments(rg.clone().scale(3, 1, 3), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: U,
      vertexShader: this.rain.material.vertexShader,
      fragmentShader: 'uniform float gloom; void main(){ gl_FragColor = vec4(.5,.66,.78, .2*gloom); }',
    }));
    this.drizzle.frustumCulled = false;
    this.drizzle.renderOrder = 4;
    this.group.add(this.drizzle);
    // Sneeuw over het hele beeld en zand dat laag over de grond jaagt.
    this.snow = new THREE.LineSegments(rg.clone().scale(3, 0.2, 3), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: U,
      vertexShader: 'attribute float seed; uniform float time; void main(){ vec3 p = position; float y = fract(seed*17.3 - time*.14)*8.; p.x += sin(time*.8 + seed*40.)*.5 + y*.3; p.y += y; gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.); }',
      fragmentShader: 'uniform float frost; void main(){ gl_FragColor = vec4(1., 1., 1., .8*frost); }',
    }));
    const dg = rg.clone();
    const dp = dg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < dp.count; i += 2) dp.setXYZ(i + 1, dp.getX(i) + 0.9, 0, dp.getZ(i) + 0.12);
    this.dust = new THREE.LineSegments(dg.scale(SAND_RADIUS / STORM_RADIUS, 1, SAND_RADIUS / STORM_RADIUS), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: U,
      vertexShader: 'attribute float seed; uniform float time; varying float vA; void main(){ vec3 p = position; float m = fract(seed*13.7 + time*.9); p.x += (m - .5)*9.; p.y = .15 + fract(seed*91.3)*2.6; vA = sin(m*3.1416); gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.); }',
      fragmentShader: 'uniform vec4 storm; uniform float sand; varying float vA; void main(){ gl_FragColor = vec4(.85,.58,.28, .45*vA*sand*storm.w); }',
    }));
    for (const m of [this.snow, this.dust]) {
      m.frustumCulled = false;
      m.renderOrder = 4;
      this.group.add(m);
    }
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 4;
    this.group.add(this.rain);
  }

  /** Materiaal voor grond en losse rotsen, in de kleuren van deze kaart. */
  private ground(inst = false) {
    const m = worldify(new THREE.MeshStandardMaterial(), false, GROUND(inst));
    const b = this.bio;
    const own = { tints: { value: [b.grass, b.sand, b.rock, b.bed, b.mud, b.gravel].flat().map((c) => new THREE.Color(c)) }, snow: { value: b.snow } };
    const base = m.onBeforeCompile;
    m.onBeforeCompile = (sh, gl) => {
      base.call(m, sh, gl);
      Object.assign(sh.uniforms, own);
    };
    return m;
  }
  /** Bladeren en gras: wiegen in de wind, harder in de storm. */
  private leaves(tuft: boolean) {
    return worldify(new THREE.MeshStandardMaterial({ map: leafAtlas(), alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true, roughness: 0.85 }), false, {
      key: `leaf${tuft}`,
      pars: 'attribute float sway; uniform float wTime, gloom, mapSize; uniform sampler2D wearTex; uniform vec4 storm;',
      begin: `
        #ifdef USE_INSTANCING
          vec2 io = instanceMatrix[3].xz;
          float gust = .05 + .09*gloom + .1*storm.w*smoothstep(storm.z*1.3, storm.z*.5, distance(io, storm.xy));
          float ph = io.x*.35 + io.y*.22 + wTime*(1.1 + gloom);
          transformed.x += (sin(ph) + .45*sin(ph*2.7 + position.y*3.) + 6.*gloom*.12) * gust * sway;
          transformed.z += cos(ph*.8) * gust * .6 * sway;
          ${tuft ? 'transformed *= 1. - smoothstep(.2, .45, texture2D(wearTex, io / mapSize).r);' : ''}
        #endif`,
      // blad laat licht door en heeft geen donkere achterkant
      normal: 'normal = normalize((viewMatrix * vec4(normalize(vWN), 0.)).xyz);',
    });
  }

  private scatter(s: State, r: { rng: number }) {
    const rnd = () => {
      r.rng = (Math.imul(r.rng, 1103515245) + 12345) | 0;
      return ((r.rng >>> 8) & 0xffff) / 65536;
    };
    const b = this.bio;
    interface Put { m: THREE.Matrix4; c: THREE.Color }
    /** per vak in de boomatlas, per rotsmodel, en de onzichtbare schaduwbomen */
    const trees = new Map<number, Put[]>();
    const rocks: Put[][] = Array.from({ length: 7 }, () => []);
    const casters: Put[][] = [[], []];
    const q = new THREE.Quaternion();
    const eu = new THREE.Euler();
    const white = new THREE.Color('#fff');
    const tree = (cell: number, px: number, py: number, h: number, tint: string) => {
      const y = this.at(px, py) - 0.03;
      const m = new THREE.Matrix4().makeScale(rnd() < 0.5 ? -h : h, h * (0.92 + rnd() * 0.16), h).setPosition(px, y, py);
      const l = 1.05 + rnd() * 0.55;
      if (!trees.has(cell)) trees.set(cell, []);
      trees.get(cell)!.push({ m, c: new THREE.Color(tint).lerp(white, 0.25 + rnd() * 0.3).multiplyScalar(l * (h < 0.9 ? 1.5 : 1.45)) });
      const k = cell < 3 ? 0 : 1, sc = (h * [0.95, 0.95, 0.9, 0.95][cell] || h) / (k ? 1.9 : 2.5);
      const wide = k ? (cell > 6 ? 1.5 : 1.15) : 0.85;
      if (h > 0.35) casters[k].push({ m: new THREE.Matrix4().compose(new THREE.Vector3(px, y, py), q.setFromEuler(eu.set(0, rnd() * 6.28, 0)), new THREE.Vector3(sc * wide, sc, sc * wide)), c: white });
    };
    const pick = (a: number[]) => a[Math.floor(rnd() * a.length)];
    /** boom die bij de streek past */
    const grow = (px: number, py: number, k: number) => {
      if (rnd() < b.fir) return tree(pick([0, 1, 1, 0, 2]), px, py, (2.1 + rnd() * 1.1) * k, b.leaf[0]);
      const cell = pick(b.flat ? [5, 6, 9, 4] : [3, 3, 4, 7, 8]);
      tree(cell, px, py, (cell > 6 ? 1.35 + rnd() * 0.5 : 1.7 + rnd() * 0.8) * k, b.leaf[1]);
    };
    const bush = (px: number, py: number, k: number) => tree(pick(b.flat ? [9, 10, 6] : [7, 8, 10]), px, py, (0.5 + rnd() * 0.42) * k, b.leaf[2]);
    const stone = (px: number, py: number, sc: number, tilt = 0.5) => {
      const set = sc < 0.3 ? 6 : Math.floor(rnd() * 6);
      rocks[set].push({ m: new THREE.Matrix4().compose(new THREE.Vector3(px, this.at(px, py) - 0.06 * sc, py), q.setFromEuler(eu.set((rnd() - 0.5) * tilt, rnd() * 6.28, (rnd() - 0.5) * tilt)), new THREE.Vector3(sc, sc * (0.8 + rnd() * 0.4), sc)), c: white });
    };
    const tile = (x: number, y: number) => (x < 0 || y < 0 || x >= s.w || y >= s.w ? -1 : s.tiles[y * s.w + x]);
    const chunks = new Map<number, Put[]>();
    for (let i = 0; i < s.tiles.length; i++) {
      const t = s.tiles[i];
      const x = i % s.w;
      const y = Math.floor(i / s.w);
      const px = () => x + 0.1 + rnd() * 0.8;
      const py = () => y + 0.1 + rnd() * 0.8;
      if (t === T.TREE) {
        grow(px(), py(), 1);
        if (rnd() < 0.7) grow(px(), py(), 0.72);
        if (rnd() < 0.6) bush(px(), py(), 1.2);
      } else if (t === T.ROCK) {
        const rim = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, c]) => tile(x + a, y + c) !== T.ROCK);
        if (rnd() < (rim ? 0.85 : 0.4)) stone(px(), py(), 0.45 + rnd() * (rim ? 0.4 : 0.75));
        if (rim) for (let k = 0; k < 2; k++) stone(px(), py(), 0.12 + rnd() * 0.26, 1.4);
        if (b.snow < 0.5 && rnd() < 0.12) grow(px(), py(), 0.7);
        if (rnd() < 0.1) bush(px(), py(), 0.9);
      } else if (t === T.GRASS || t === T.SAND) {
        if (rnd() < 0.022) bush(px(), py(), 0.8);
        if (rnd() < 0.06) stone(px(), py(), 0.05 + rnd() * 0.1, 2);
        const want = t === T.GRASS ? b.tufts * 1.6 : b.tufts * 0.12;
        const clump = Math.sin(x * 0.7 + Math.sin(y * 0.5) * 2) + Math.sin(y * 0.8 + x * 0.3);
        const n = Math.floor(want * Math.max(0.1, 0.7 + clump * 0.8) * (0.5 + rnd()) + rnd());
        const ck = Math.floor(y / 11) * 16 + Math.floor(x / 11);
        for (let k = 0; k < n; k++) {
          const gx = px(), gy = py(), sc = 0.4 + rnd() * 0.45, l = 0.75 + rnd() * 0.5;
          const m = new THREE.Matrix4().compose(new THREE.Vector3(gx, this.at(gx, gy) - 0.02, gy), q.setFromEuler(eu.set(0, rnd() * 6.28, 0)), new THREE.Vector3(sc, sc, sc));
          if (!chunks.has(ck)) chunks.set(ck, []);
          chunks.get(ck)!.push({ m, c: new THREE.Color(b.tuft).lerp(new THREE.Color(b.sand[0]), t === T.SAND ? 0.6 : 0.12).multiplyScalar(l * 2.05) });
        }
      } else if (t === T.RIVER && rnd() < 0.16) stone(px(), py(), 0.06 + rnd() * 0.2, 1.5);
    }
    const make = (geo: THREE.BufferGeometry, mat: THREE.Material, ps: Put[], tint: boolean) => {
      const im = new THREE.InstancedMesh(geo, mat, ps.length);
      ps.forEach((p, k) => {
        im.setMatrixAt(k, p.m);
        if (tint) im.setColorAt(k, p.c);
      });
      this.group.add(im);
      return im;
    };
    /** per vak van 22 tegels, zodat alles buiten beeld wegvalt */
    const spread = (geo: THREE.BufferGeometry, mat: THREE.Material, all: Put[], tint: boolean, cast: boolean, receive: boolean) => {
      const parts = new Map<number, Put[]>();
      for (const p of all) {
        const k = Math.floor(p.m.elements[14] / 22) * 8 + Math.floor(p.m.elements[12] / 22);
        if (!parts.has(k)) parts.set(k, []);
        parts.get(k)!.push(p);
      }
      for (const ps of parts.values()) {
        const im = make(geo, mat, ps, tint);
        im.castShadow = cast;
        im.receiveShadow = receive;
        im.computeBoundingSphere();
      }
    };
    const rockM = this.ground(true);
    rocks.forEach((ps, i) => spread(i < 6 ? scan(i) : boulder(7, 1), rockM, ps, false, i < 6, true));
    const treeM = spriteMaterial();
    for (const [cell, ps] of trees) spread(spriteModel(cell), treeM, ps, true, false, false);
    const ghost = this.leaves(false);
    ghost.colorWrite = ghost.depthWrite = false;
    [firModel('#fff'), leafTree('#fff', b.flat)].forEach((g, i) => spread(g, ghost, casters[i], false, true, false));
    const tuftG = grassModel();
    const tuftM = this.leaves(true);
    for (const ps of chunks.values()) {
      const im = make(tuftG, tuftM, ps, true);
      im.receiveShadow = true;
      im.computeBoundingSphere();
      this.tufts.push(im);
    }
  }
  setDetail(on: boolean) {
    for (const t of this.tufts) t.visible = on;
  }

  /** Woelt de grond om (kanaal 0) of schroeit hem (kanaal 1), met zachte rand. */
  scar(x: number, y: number, r: number, amount: number, ch: 0 | 1, box = 0) {
    const n = this.w * WEAR;
    const R = (r + box) * WEAR;
    const cx = x * WEAR - 0.5, cy = y * WEAR - 0.5;
    for (let j = Math.max(0, Math.floor(cy - R)); j <= Math.min(n - 1, cy + R); j++)
      for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(n - 1, cx + R); i++) {
        const dx = Math.max(0, Math.abs(i - cx) - box * WEAR), dy = Math.max(0, Math.abs(j - cy) - box * WEAR);
        const f = 1 - Math.sqrt(dx * dx + dy * dy) / (r * WEAR);
        if (f <= 0) continue;
        const k = (j * n + i) * 4 + ch;
        const v = Math.min(1, f * 1.6) * amount * 255;
        this.wear[k] = ch === 0 && box ? Math.max(this.wear[k], v) : Math.min(255, this.wear[k] + v);
      }
    this.wearDirty = true;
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
      const x = (k % s.w) + 0.5 + (((k * 37) % 11) / 11 - 0.5) * 0.66;
      const y = Math.floor(k / s.w) + 0.5 + (((k * 53) % 13) / 13 - 0.5) * 0.66;
      const sc = (0.6 + Math.min(1, s.res[k] / 450) * 0.75) * (0.78 + ((k * 29) % 17) / 38);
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
    U.waterY.value = this.waterY;
    for (const b of s.buildings)
      if (!this.known.has(b.id)) {
        this.known.add(b.id);
        this.scar(b.tx + b.size / 2, b.ty + b.size / 2, 1.1, 0.95, 0, b.size / 2);
      }
    this.wearT -= dt;
    if (this.wearDirty && this.wearT <= 0) {
      this.wearT = 0.25;
      this.wearDirty = false;
      U.wearTex.value.needsUpdate = true;
    }
    const st = U.storm.value;
    if (st.x === 0) st.set(w.x, w.y, STORM_RADIUS, w.intensity);
    const k = Math.min(1, dt * 5);
    st.x += (w.x - st.x) * k;
    st.y += (w.y - st.y) * k;
    st.w = w.intensity;
    const sand = w.kind === 'sand' && w.phase > 0 ? 1 : 0;
    const slow = Math.min(1, dt * 1.2);
    U.sand.value += (sand - U.sand.value) * slow;
    U.frost.value += ((w.kind === 'frost' ? w.veil : 0) - U.frost.value) * slow;
    U.mist.value += ((w.kind === 'fog' ? w.veil : 0) - U.mist.value) * slow;
    U.ice.value += (w.ice - U.ice.value) * k;
    st.z = STORM_RADIUS + (SAND_RADIUS - STORM_RADIUS) * U.sand.value;
    U.gloom.value = Math.max(0, (w.intensity - 0.4) / 0.6) * (1 - U.sand.value);
    this.snow.position.set(cx, 0, cy);
    this.snow.visible = U.frost.value > 0.02;
    this.dust.position.set(st.x, 0, st.y);
    this.dust.visible = U.sand.value > 0.02 && w.intensity > 0.3;
    this.drizzle.position.set(cx, 0, cy);
    this.drizzle.visible = U.gloom.value > 0.02;
    for (const [i, c] of this.clouds.entries()) {
      c.scale.setScalar(st.z / STORM_RADIUS);
      // zand hangt lager dan onweerswolken
      c.position.y = (i ? 8.6 : 7) - U.sand.value * (i ? 4.4 : 4.6);
      c.position.x = st.x;
      c.position.z = st.y;
    }
    this.rain.position.set(st.x, 0, st.y);
    this.rain.visible = w.intensity > 0.3 && U.sand.value < 0.5;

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
    for (const u of [U.sand, U.frost, U.mist, U.ice]) u.value = 0;
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
  }
}
