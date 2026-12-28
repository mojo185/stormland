// Nabewerking: gloed om lichte plekken, kleurcorrectie en een lichte vignet. Uit op trage toestellen.
import * as THREE from 'three';

const VERT = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const pass = (frag: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: `varying vec2 u;\n${frag}`, uniforms, depthTest: false, depthWrite: false });

export class Post {
  private rt: THREE.WebGLRenderTarget;
  private mips: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget][];
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>(new THREE.PlaneGeometry(2, 2));
  private bright = pass('uniform sampler2D t; uniform vec2 px; void main(){ vec3 c = vec3(0.); for (int i=0;i<4;i++){ vec2 o = vec2(i<2?-1.:1., i%2==0?-1.:1.); c += min(texture2D(t, u+o*px).rgb, vec3(12.)); } c *= .25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(.95, 2.2, l), 1.); }', { t: { value: null }, px: { value: new THREE.Vector2() } });
  private blur = pass('uniform sampler2D t; uniform vec2 d; void main(){ vec3 c = texture2D(t,u).rgb*.227; c += (texture2D(t,u+d*1.385).rgb + texture2D(t,u-d*1.385).rgb)*.316; c += (texture2D(t,u+d*3.231).rgb + texture2D(t,u-d*3.231).rgb)*.0703; gl_FragColor = vec4(c,1.); }', { t: { value: null }, d: { value: new THREE.Vector2() } });
  private out = pass(`uniform sampler2D t, b0, b1, b2; uniform vec3 grade;
    void main(){
      vec3 c = texture2D(t, u).rgb + texture2D(b0, u).rgb*.14 + texture2D(b1, u).rgb*.14 + texture2D(b2, u).rgb*.16;
      vec2 q = u - .5; c *= 1. - dot(q, q) * .55;
      gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
      // koele schaduwen, warme lichten, meer contrast
      vec3 k = gl_FragColor.rgb; float l = dot(k, vec3(.3,.58,.12));
      k = mix(vec3(l), k, 1.12);
      k = pow(max(k, 0.) / .2, vec3(1.34)) * .21;
      k *= mix(vec3(.95,.99,1.06), vec3(1.03,1.,.96), smoothstep(.02,.4,l)) * grade;
      gl_FragColor.rgb = max(k, 0.);
      #include <colorspace_fragment>
    }`, { t: { value: null }, b0: { value: null }, b1: { value: null }, b2: { value: null }, grade: { value: new THREE.Color(1, 1, 1) } });

  constructor() {
    const o = { type: THREE.HalfFloatType, depthBuffer: false } as const;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.mips = [0, 1, 2].map(() => [new THREE.WebGLRenderTarget(4, 4, o), new THREE.WebGLRenderTarget(4, 4, o)]);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }
  resize(w: number, h: number) {
    this.rt.setSize(w, h);
    this.mips.forEach((m, i) => m.forEach((t) => t.setSize(Math.max(2, w >> (i + 2)), Math.max(2, h >> (i + 2)))));
  }
  private draw(gl: THREE.WebGLRenderer, m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    gl.setRenderTarget(to);
    gl.render(this.scene, this.cam);
  }
  render(gl: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera) {
    gl.setRenderTarget(this.rt);
    gl.render(scene, cam);
    const shadows = gl.shadowMap.autoUpdate;
    gl.shadowMap.autoUpdate = false;
    let src = this.rt;
    this.mips.forEach(([a, b], i) => {
      if (i === 0) {
        this.bright.uniforms.t.value = src.texture;
        this.bright.uniforms.px.value.set(1 / src.width, 1 / src.height);
        this.draw(gl, this.bright, a);
        src = a;
      }
      for (const [to, x, y] of [[b, 1, 0], [a, 0, 1]] as const) {
        this.blur.uniforms.t.value = src.texture;
        this.blur.uniforms.d.value.set(x / to.width, y / to.height);
        this.draw(gl, this.blur, to);
        src = to;
      }
    });
    const o = this.out.uniforms;
    o.t.value = this.rt.texture;
    this.mips.forEach((m, i) => (o[`b${i}`].value = m[0].texture));
    this.draw(gl, this.out, null);
    gl.shadowMap.autoUpdate = shadows;
  }
  dispose() {
    this.rt.dispose();
    for (const t of this.mips.flat()) t.dispose();
  }
}
