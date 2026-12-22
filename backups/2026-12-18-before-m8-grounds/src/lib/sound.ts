// The game's sound, all made in the browser with Web Audio (no recordings): the crowd's bed and its roars and
// groans, the ball on the pitch, the pad and the bat, the stumps and bails, the fielders' appeal, the decision
// clock and the review's swishes. Nothing plays until the first tap unlocks audio (browsers require it).

export interface Sound {
  /** Resume audio after a user gesture; safe to call on every tap. */
  unlock(): void;
  /** Master on/off and volume (0..1). */
  setVolume(v: number): void;
  readonly volume: number;
  /** The crowd's steady murmur (0 quiet .. 1 buzzing). */
  crowd(level: number): void;
  /** A roar (a wicket, a big moment), 0..1. */
  cheer(strength?: number): void;
  /** The crowd's groan (a not out, a review lost). */
  groan(strength?: number): void;
  /** The fielders' appeal. */
  appeal(strength?: number): void;
  /** (speed in m/s; `delay` schedules it that many seconds ahead on the audio clock, for millisecond gaps) */
  bounce(speed?: number, delay?: number): void;
  pad(speed?: number, delay?: number): void;
  /** The ball on the bat's edge: a sharp, high click (a thin edge: quieter). */
  edge(delay?: number, level?: number): void;
  /** The bat's toe thudding into the turf. */
  thud(delay?: number): void;
  /** The ball into the keeper's gloves. */
  gloves(delay?: number): void;
  /** Bails off and stumps rattled. */
  stumps(): void;
  /** One second of the decision clock (higher on the last). */
  tick(last?: boolean): void;
  /** The review's camera moves. */
  swish(): void;
  /** The final decision's sting. */
  sting(out: boolean): void;
  tap(): void;
}

export function createSound(): Sound {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let crowdGain: GainNode | null = null;
  let crowdTarget = 0.25;
  let volume = Number(localStorage.getItem('uc.volume') ?? '0.8');
  let noise: AudioBuffer | null = null;

  function init() {
    if (ctx) return ctx;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume;
    // a gentle limiter so roars and clicks on top of the bed never clip
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 6;
    master.connect(comp).connect(ctx.destination);
    // 2 s of white noise, looped wherever noise is needed
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    startCrowd();
    return ctx;
  }

  function noiseSrc(loop = false) {
    const s = ctx!.createBufferSource();
    s.buffer = noise;
    s.loop = loop;
    if (!loop) s.loopStart = 0;
    return s;
  }
  function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }
  function filter(type: BiquadFilterType, f: number, q = 1) {
    const b = ctx!.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }

  // the crowd's bed: low rumble plus a band of chatter, each slowly breathing
  function startCrowd() {
    const c = ctx!;
    crowdGain = c.createGain();
    crowdGain.gain.value = crowdTarget * 0.35;
    crowdGain.connect(master!);
    for (const [f, q, lvl, rate] of [[220, 0.6, 0.9, 0.07], [700, 1.2, 0.55, 0.11], [1600, 1.5, 0.22, 0.17]] as const) {
      const src = noiseSrc(true);
      src.playbackRate.value = 0.5 + Math.random() * 0.1;
      const bp = filter('bandpass', f, q);
      const g = c.createGain();
      g.gain.value = lvl;
      // slow swells
      const lfo = c.createOscillator();
      lfo.frequency.value = rate;
      const lg = c.createGain();
      lg.gain.value = lvl * 0.35;
      lfo.connect(lg).connect(g.gain);
      src.connect(bp).connect(g).connect(crowdGain);
      src.start(c.currentTime + Math.random() * 1.5);
      lfo.start();
    }
  }

  function roar(strength: number, fall: boolean) {
    const c = init();
    if (!c) return;
    const t = c.currentTime;
    for (const [f, q, lvl] of [[350, 0.7, 1], [900, 1, 0.7], [2200, 1.4, 0.35]] as const) {
      const src = noiseSrc(true);
      const bp = filter('bandpass', f, q);
      if (fall) {
        bp.frequency.setValueAtTime(f * 1.25, t);
        bp.frequency.exponentialRampToValueAtTime(f * 0.6, t + 1.6);
      }
      const g = c.createGain();
      env(g, t, lvl * strength * (fall ? 0.55 : 0.9), fall ? 0.25 : 0.12, fall ? 1.6 : 2.8);
      src.connect(bp).connect(g).connect(master!);
      src.start(t, Math.random() * 1.5);
      src.stop(t + 4);
    }
  }

  return {
    unlock() {
      const c = init();
      if (c && c.state !== 'running') void c.resume();
    },
    setVolume(v) {
      volume = Math.max(0, Math.min(1, v));
      localStorage.setItem('uc.volume', String(volume));
      if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
    },
    get volume() { return volume; },
    crowd(level) {
      crowdTarget = level;
      if (crowdGain && ctx) crowdGain.gain.setTargetAtTime(0.08 + level * 0.5, ctx.currentTime, 0.8);
    },
    cheer(strength = 1) { roar(strength, false); },
    groan(strength = 0.8) { roar(strength, true); },
    appeal(strength = 1) {
      const c = init();
      if (!c) return;
      // a ragged chorus of rough voices on "aaah" sliding up, then "zat": detuned saws through vowel formants
      const t = c.currentTime;
      const out = c.createGain();
      env(out, t, 0.22 * strength, 0.06, 0.75);
      const f1 = filter('bandpass', 750, 4), f2 = filter('bandpass', 1200, 5);
      const mix = c.createGain();
      mix.gain.value = 1;
      mix.connect(f1).connect(out);
      mix.connect(f2).connect(out);
      out.connect(master!);
      for (let i = 0; i < 6; i++) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        const base = 150 + Math.random() * 110;
        o.frequency.setValueAtTime(base, t);
        o.frequency.linearRampToValueAtTime(base * 1.35, t + 0.35);
        o.frequency.linearRampToValueAtTime(base * 1.1, t + 0.7);
        const g = c.createGain();
        g.gain.value = 0.16;
        o.connect(g).connect(mix);
        o.start(t + Math.random() * 0.06);
        o.stop(t + 0.85);
      }
      // breath on top
      const n = noiseSrc();
      const nb = filter('bandpass', 1800, 0.8);
      const ng = c.createGain();
      env(ng, t, 0.05 * strength, 0.05, 0.6);
      n.connect(nb).connect(ng).connect(master!);
      n.start(t);
      n.stop(t + 0.8);
    },
    bounce(speed = 35, delay = 0) {
      const c = init();
      if (!c) return;
      const t = c.currentTime + delay;
      const n = noiseSrc();
      const lp = filter('lowpass', 900, 0.7);
      const g = c.createGain();
      env(g, t, 0.12 + speed / 600, 0.003, 0.07);
      n.connect(lp).connect(g).connect(master!);
      n.start(t, Math.random());
      n.stop(t + 0.12);
    },
    pad(speed = 35, delay = 0) {
      const c = init();
      if (!c) return;
      // a dull thud: a falling low tone and a puff of muffled noise
      const t = c.currentTime + delay;
      const o = c.createOscillator();
      o.frequency.setValueAtTime(170, t);
      o.frequency.exponentialRampToValueAtTime(70, t + 0.09);
      const g = c.createGain();
      env(g, t, 0.35 + speed / 200, 0.004, 0.11);
      o.connect(g).connect(master!);
      o.start(t);
      o.stop(t + 0.16);
      const n = noiseSrc();
      const lp = filter('lowpass', 600, 0.8);
      const ng = c.createGain();
      env(ng, t, 0.25, 0.002, 0.06);
      n.connect(lp).connect(ng).connect(master!);
      n.start(t, Math.random());
      n.stop(t + 0.1);
    },
    edge(delay = 0, level = 1) {
      const c = init();
      if (!c) return;
      // willow: a sharp click and a short ring
      const t = c.currentTime + delay;
      const n = noiseSrc();
      const hp = filter('bandpass', 4200, 1.5);
      const g = c.createGain();
      env(g, t, 0.5 * level, 0.0008, 0.025);
      n.connect(hp).connect(g).connect(master!);
      n.start(t, Math.random());
      n.stop(t + 0.05);
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = 2300;
      const og = c.createGain();
      env(og, t, 0.12 * level, 0.001, 0.05);
      o.connect(og).connect(master!);
      o.start(t);
      o.stop(t + 0.08);
    },
    thud(delay = 0) {
      const c = init();
      if (!c) return;
      // wood on hard turf: a short low knock and a scuff of grit
      const t = c.currentTime + delay;
      const o = c.createOscillator();
      o.frequency.setValueAtTime(240, t);
      o.frequency.exponentialRampToValueAtTime(110, t + 0.05);
      const g = c.createGain();
      env(g, t, 0.22, 0.002, 0.05);
      o.connect(g).connect(master!);
      o.start(t);
      o.stop(t + 0.09);
      const n = noiseSrc();
      const bp = filter('bandpass', 1400, 0.9);
      const ng = c.createGain();
      env(ng, t, 0.16, 0.002, 0.04);
      n.connect(bp).connect(ng).connect(master!);
      n.start(t, Math.random());
      n.stop(t + 0.07);
    },
    gloves(delay = 0) {
      const c = init();
      if (!c) return;
      // leather into padded leather: a soft, deep pop
      const t = c.currentTime + delay;
      const o = c.createOscillator();
      o.frequency.setValueAtTime(140, t);
      o.frequency.exponentialRampToValueAtTime(60, t + 0.07);
      const g = c.createGain();
      env(g, t, 0.4, 0.003, 0.08);
      o.connect(g).connect(master!);
      o.start(t);
      o.stop(t + 0.12);
      const n = noiseSrc();
      const lp = filter('lowpass', 1100, 0.7);
      const ng = c.createGain();
      env(ng, t, 0.3, 0.001, 0.035);
      n.connect(lp).connect(ng).connect(master!);
      n.start(t, Math.random());
      n.stop(t + 0.06);
    },
    stumps() {
      const c = init();
      if (!c) return;
      // wood knocks at a few pitches, then the bails' lighter clatter
      const t = c.currentTime;
      [[620, 0, 0.3], [880, 0.012, 0.22], [1350, 0.05, 0.14], [1900, 0.11, 0.1], [1600, 0.19, 0.07]].forEach(([f, dt, a]) => {
        const o = c.createOscillator();
        o.type = 'triangle';
        o.frequency.value = f * (0.95 + Math.random() * 0.1);
        const g = c.createGain();
        env(g, t + dt, a, 0.002, 0.09);
        o.connect(g).connect(master!);
        o.start(t + dt);
        o.stop(t + dt + 0.15);
        const n = noiseSrc();
        const bp = filter('bandpass', f * 2, 2);
        const ng = c.createGain();
        env(ng, t + dt, a * 0.6, 0.001, 0.03);
        n.connect(bp).connect(ng).connect(master!);
        n.start(t + dt, Math.random());
        n.stop(t + dt + 0.05);
      });
    },
    tick(last = false) {
      const c = init();
      if (!c) return;
      const t = c.currentTime;
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = last ? 1320 : 990;
      const g = c.createGain();
      env(g, t, last ? 0.12 : 0.07, 0.002, 0.07);
      o.connect(g).connect(master!);
      o.start(t);
      o.stop(t + 0.1);
    },
    swish() {
      const c = init();
      if (!c) return;
      const t = c.currentTime;
      const n = noiseSrc();
      const bp = filter('bandpass', 500, 1.2);
      bp.frequency.setValueAtTime(400, t);
      bp.frequency.exponentialRampToValueAtTime(2600, t + 0.28);
      const g = c.createGain();
      env(g, t, 0.09, 0.12, 0.2);
      n.connect(bp).connect(g).connect(master!);
      n.start(t, Math.random());
      n.stop(t + 0.4);
    },
    sting(out) {
      const c = init();
      if (!c) return;
      // two brass-ish notes: rising for out, falling for not out
      const t = c.currentTime;
      const notes = out ? [392, 587] : [523, 392];
      notes.forEach((f, i) => {
        for (const det of [-4, 4]) {
          const o = c.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = f;
          o.detune.value = det;
          const lp = filter('lowpass', 1800, 0.7);
          const g = c.createGain();
          env(g, t + i * 0.16, 0.07, 0.02, i ? 0.5 : 0.18);
          o.connect(lp).connect(g).connect(master!);
          o.start(t + i * 0.16);
          o.stop(t + i * 0.16 + 0.7);
        }
      });
    },
    tap() {
      const c = init();
      if (!c) return;
      const t = c.currentTime;
      const o = c.createOscillator();
      o.frequency.value = 660;
      const g = c.createGain();
      env(g, t, 0.05, 0.002, 0.04);
      o.connect(g).connect(master!);
      o.start(t);
      o.stop(t + 0.06);
    },
  };
}
