// Alle geluid wordt ter plekke opgewekt; er zijn geen geluidsbestanden.
export class Audio {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private wind!: GainNode;
  private tint!: BiquadFilterNode;
  private last = new Map<string, number>();
  on = true;

  constructor() {
    try {
      this.on = localStorage.getItem('stormland.sound') !== '0';
    } catch { /* geen opslag */ }
  }
  toggle() {
    this.on = !this.on;
    try {
      localStorage.setItem('stormland.sound', this.on ? '1' : '0');
    } catch { /* geen opslag */ }
    if (this.ctx) this.out.gain.value = this.on ? 0.5 : 0;
  }
  /** Mag pas na een klik of tik. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const c = this.ctx;
    this.out = c.createGain();
    this.out.gain.value = this.on ? 0.5 : 0;
    const comp = c.createDynamicsCompressor();
    this.out.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const w = c.createBufferSource();
    w.buffer = this.noise;
    w.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 420;
    this.tint = f;
    this.wind = c.createGain();
    this.wind.gain.value = 0.02;
    w.connect(f).connect(this.wind).connect(this.out);
    w.start();
  }
  storm(level: number, hiss = 0) {
    if (!this.ctx) return;
    this.tint.frequency.setTargetAtTime(420 + hiss * 900, this.ctx.currentTime, 0.6);
    this.wind.gain.setTargetAtTime(0.015 + level * 0.16, this.ctx.currentTime, 0.6);
  }
  private burst(freq: number, dur: number, vol: number, type: BiquadFilterType = 'lowpass', sweep = 0.3) {
    const c = this.ctx!;
    const t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random());
    s.stop(t + dur);
  }
  private tone(freq: number, dur: number, vol: number, to = freq, type: OscillatorType = 'triangle', delay = 0) {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  play(name: Sound, vol = 1) {
    if (!this.ctx || !this.on || vol < 0.04 || document.hidden) return;
    const now = performance.now();
    const gap = GAP[name] ?? 40;
    if (now - (this.last.get(name) ?? -999) < gap) return;
    this.last.set(name, now);
    const v = vol;
    switch (name) {
      case 'bullet': return this.burst(2400, 0.06, 0.13 * v, 'bandpass');
      case 'shell': this.burst(700, 0.22, 0.4 * v); return this.tone(130, 0.16, 0.25 * v, 45, 'sine');
      case 'rocket': return this.burst(1500, 0.4, 0.2 * v, 'bandpass', 0.4);
      case 'arc': this.burst(5000, 0.12, 0.14 * v, 'highpass', 0.7); return this.tone(900, 0.1, 0.05 * v, 200, 'sawtooth');
      case 'arty': this.burst(420, 0.5, 0.55 * v); return this.tone(90, 0.4, 0.4 * v, 32, 'sine');
      case 'boom': this.burst(900, 0.7, 0.55 * v, 'lowpass', 0.08); return this.tone(80, 0.5, 0.4 * v, 28, 'sine');
      case 'thunder': this.burst(4200, 0.16, 0.4 * v, 'lowpass', 0.3); return this.burst(320, 1.9, 0.75 * v, 'lowpass', 0.25);
      case 'click': return this.tone(620, 0.05, 0.12 * v, 480);
      case 'order': this.tone(420, 0.07, 0.12 * v, 520); return this.tone(640, 0.08, 0.1 * v, 700, 'triangle', 0.06);
      case 'done': this.tone(520, 0.12, 0.14 * v); return this.tone(780, 0.2, 0.14 * v, 780, 'triangle', 0.1);
      case 'deny': return this.tone(190, 0.18, 0.18 * v, 140, 'square');
      case 'radio': this.burst(2600, 0.05, 0.08 * v, 'bandpass'); return this.tone(980, 0.06, 0.06 * v, 980, 'square', 0.05);
      case 'alarm': this.tone(560, 0.18, 0.18 * v, 420, 'sawtooth'); return this.tone(560, 0.18, 0.18 * v, 420, 'sawtooth', 0.24);
      case 'win': [392, 494, 587, 784].forEach((f, i) => this.tone(f, 0.5, 0.16, f, 'triangle', i * 0.16)); return;
      case 'lose': [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.55, 0.16, f * 0.98, 'triangle', i * 0.2)); return;
    }
  }
}
export type Sound = 'bullet' | 'shell' | 'rocket' | 'arc' | 'arty' | 'boom' | 'thunder' | 'click' | 'order' | 'done' | 'deny' | 'radio' | 'alarm' | 'win' | 'lose';
const GAP: Partial<Record<Sound, number>> = { bullet: 55, shell: 60, boom: 90, thunder: 250, arc: 70, deny: 200, alarm: 3000, radio: 100 };
