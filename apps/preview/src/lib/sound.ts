// The game's sound, played with Web Audio. The crowd is recorded: a real stadium crowd (public/assets/audio, cut by
// tools/blender/build_sounds.py from Gregor Quendel's recordings, CC BY 4.0), its bed played from random points with
// long crossfades so it never loops audibly, sections of the ground cheering now and then, the whole ground roaring
// on a wicket. The groan at a turned-down appeal, the "oooh" at a near miss and the ball on the bat, the pad and the
// stumps are recordings too, the ones the user picked by ear (Freesound, CC0). The keeper's gloves make no sound (the
// user's call). Synthesised: the ball on the pitch, the fielders' appeal, the decision clock and the review's
// swishes; and, until the recordings have loaded (or if they can't), the crowd (a babble of voices rendered once,
// filtered noise, applause, whistles and groans made in code), the bat, the pad and the stumps. Nothing plays until
// the first tap unlocks audio (browsers require it).

export interface Sound {
  /** Resume audio after a user gesture; safe to call on every tap. */
  unlock(): void;
  /** Silence everything while the game is out of sight (true), and bring it back (false). */
  sleep(on: boolean): void;
  /** Master on/off and volume (0..1). */
  setVolume(v: number): void;
  readonly volume: number;
  /** The crowd's steady murmur (0 quiet .. 1 buzzing). */
  crowd(level: number): void;
  /** How lively the stands are between balls (0 a quiet Test morning .. 1 a full house at a T20): how often they
   *  clap, whistle and cheer. */
  atmosphere(level: number): void;
  /** A roar (a wicket, a big moment), 0..1. */
  cheer(strength?: number): void;
  /** The crowd's groan (a not out, a review lost). */
  groan(strength?: number): void;
  /** The crowd booing the umpire (a wrong call overturned, a streak thrown away), 0..1. */
  boo(strength?: number): void;
  /** A huge cheer for the umpire (a call upheld on review), 0..1. */
  bigCheer(strength?: number): void;
  /** The crowd's "oooh" at a near miss: the ball just past the bat's edge or the stumps (0..1). */
  ooh(strength?: number): void;
  /** The fielders' appeal. */
  appeal(strength?: number): void;
  /** (speed in m/s; `delay` schedules it that many seconds ahead on the audio clock, for millisecond gaps) */
  bounce(speed?: number, delay?: number): void;
  /** The ball on the pad, louder the faster it comes. */
  pad(speed?: number, delay?: number): void;
  /** The ball on the bat (a thin edge, `level` under 0.7: fainter, and only its click). */
  edge(delay?: number, level?: number): void;
  /** The bat's toe thudding into the turf. */
  thud(delay?: number): void;
  /** Bails off and stumps rattled. */
  stumps(): void;
  /** One second of the decision clock (higher on the last). */
  tick(last?: boolean): void;
  /** The review's camera moves. */
  swish(): void;
  /** The final decision's sting. */
  sting(out: boolean): void;
  tap(): void;
  /** (checking) The output's level now, in dB full scale (RMS over the last 85 ms), and whether audio runs. */
  meter(): { db: number; peak: number; running: boolean };
  /** (checking) Record what plays for `secs` seconds as a 16-bit stereo WAV. */
  capture(secs: number): Promise<Blob>;
}

/** Float channels to a 16-bit PCM WAV file. */
function wavBlob(L: Float32Array, R: Float32Array, sr: number) {
  const n = L.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  const str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true);
    v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

export function createSound(): Sound {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let crowdGain: GainNode | null = null;
  let crowdTarget = 0.25;
  let volume = Number(localStorage.getItem('uc.volume') ?? '0.8');
  let noise: AudioBuffer | null = null;
  let lively = 0.75;
  let claps: AudioBuffer | null = null;
  let snicks: AudioBuffer[] = [];
  let murmurGain: GainNode | null = null;
  let analyser: AnalyserNode | null = null;
  let limiter: DynamicsCompressorNode | null = null;
  // the recordings (sounds.json lists the clips): by id ('bed_calm') and by kind ('bed', 'swell', 'roar', 'groan',
  // 'ooh', 'edge', 'pad', 'stumps')
  const clipById: Record<string, AudioBuffer> = {};
  const clipsOf: Record<string, AudioBuffer[]> = {};
  let recorded = false;
  let recBus: GainNode | null = null;
  // the crowd's beds go through this (no commentary: the user, 22 December 2026, "remove voice overs entirely")
  let duck: GainNode | null = null;
  let busyGain: GainNode | null = null;
  let lastRoar = -1;
  // where each recorded hit's strike starts in its decoded buffer (MP3 decoders may put a few ms of silence first)
  const strikeAt = new Map<AudioBuffer, number>();
  const lastHit: Record<string, AudioBuffer> = {};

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
    duck = ctx.createGain();
    duck.connect(master);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    comp.connect(analyser);
    limiter = comp;
    // 2 s of white noise, looped wherever noise is needed
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    claps = renderClaps(ctx);
    snicks = [0, 1, 2, 3].map(() => renderSnick(ctx!));
    // the plain synthesised bed plays at once; the recordings take over when they have loaded (if they can't, the
    // synthesised babble joins the bed instead)
    startCrowd();
    scheduleLife();
    const c = ctx;
    void loadRecordings(c).then((ok) => { if (!ok) void startMurmur(c); });
    return ctx;
  }

  /** Fetch and decode the recordings listed in sounds.json; the recorded crowd starts once its bed is in. */
  async function loadRecordings(c: AudioContext) {
    try {
      const m = (await (await fetch('/assets/audio/sounds.json')).json()) as { clips: Record<string, { file: string; kind: string }> };
      const got = await Promise.all(Object.entries(m.clips).map(async ([id, info]) => {
        const data = await (await fetch(`/assets/audio/${info.file}`)).arrayBuffer();
        return [id, info.kind, await c.decodeAudioData(data)] as const;
      }));
      for (const [id, kind, buf] of got) {
        clipById[id] = buf;
        (clipsOf[kind] ??= []).push(buf);
        if (buf.duration < 1.5) {
          const d = buf.getChannelData(0);
          let pk = 0;
          for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
          let i = 0;
          while (i < d.length && Math.abs(d[i]) < pk / 3) i++;
          strikeAt.set(buf, Math.max(0, i / buf.sampleRate - 0.002));
        }
      }
    } catch (e) {
      console.warn('[sound] no recordings, the synthesised crowd plays', e);
      return false;
    }
    if (!clipById.bed_calm) return false;
    startRecordedCrowd(c);
    return true;
  }

  const FADE_IN = Float32Array.from({ length: 32 }, (_, i) => Math.sin((i / 31) * Math.PI / 2));
  const FADE_OUT = Float32Array.from({ length: 32 }, (_, i) => Math.cos((i / 31) * Math.PI / 2));
  /** A recording played from random points, each stretch crossfading (equal power) into the next: a bed with no
   *  loop to hear. Two of these a layer, panned apart, make a wide crowd from a mono file. */
  function bedStream(buf: AudioBuffer, out: AudioNode, pan: number) {
    const c = ctx!;
    const XF = 2;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    p.connect(out);
    let t = c.currentTime + 0.05;
    const ahead = () => {
      // (after the page was asleep: start again from now, not with a burst of stretches due in the past)
      if (t < c.currentTime) t = c.currentTime + 0.05;
      while (t < c.currentTime + 8) {
        const hold = 3 + Math.random() * 5;
        const off = Math.random() * Math.max(0, buf.duration - hold - 2 * XF);
        const s = c.createBufferSource();
        s.buffer = buf;
        const g = c.createGain();
        g.gain.value = 0;
        g.gain.setValueCurveAtTime(FADE_IN, t, XF);
        g.gain.setValueCurveAtTime(FADE_OUT, t + XF + hold, XF);
        s.connect(g).connect(p);
        s.start(t, off, hold + 2 * XF);
        t += XF + hold;
      }
    };
    ahead();
    setInterval(ahead, 2000);
  }
  /** The recorded crowd: a calm murmur always, a busier ground on top rising with the moment; the synthesised bed
   *  hands over to it. */
  function startRecordedCrowd(c: AudioContext) {
    recBus = c.createGain();
    recBus.gain.value = 0;
    recBus.connect(duck!);
    bedStream(clipById.bed_calm, recBus, -0.8);
    bedStream(clipById.bed_calm, recBus, 0.8);
    if (clipById.bed_busy) {
      busyGain = c.createGain();
      busyGain.gain.value = 0;
      busyGain.connect(recBus);
      bedStream(clipById.bed_busy, busyGain, -0.6);
      bedStream(clipById.bed_busy, busyGain, 0.6);
    }
    recorded = true;
    crowdGain?.gain.setTargetAtTime(0, c.currentTime, 1.2);
    recLevels(1.5);
  }
  /** The recorded crowd's level: quieter for a Test, and the busy layer rising with the moment (an appeal). */
  function recLevels(tc = 0.8) {
    if (!recBus || !ctx) return;
    const t = ctx.currentTime;
    recBus.gain.setTargetAtTime((0.15 + crowdTarget * 0.26) * (0.5 + 0.5 * lively), t, tc);
    busyGain?.gain.setTargetAtTime(Math.min(1, Math.max(0.15, (crowdTarget - 0.1) * 1.6)) * (0.35 + 0.65 * lively), t, tc);
  }
  /** One recorded clip, once. */
  function playClip(buf: AudioBuffer, gain: number, pan = 0, delay = 0, rate = 1) {
    const c = ctx!;
    const s = c.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    const g = c.createGain();
    g.gain.value = gain;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    s.connect(g).connect(p).connect(master!);
    s.start(c.currentTime + delay);
  }
  const pick = (list: AudioBuffer[]) => list[Math.floor(Math.random() * list.length)];
  /** A recorded impact of this kind (a different one from last time), struck at `t` on the audio clock, a touch higher
   *  or lower each time; nothing if none loaded (the synthesised sound plays on its own). */
  function hit(kind: string, gain: number, t: number, highpass = 0) {
    const list = clipsOf[kind];
    if (!list?.length || !ctx) return;
    let b = pick(list);
    if (b === lastHit[kind] && list.length > 1) b = list[(list.indexOf(b) + 1) % list.length];
    lastHit[kind] = b;
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = 0.96 + Math.random() * 0.08;
    const g = ctx.createGain();
    g.gain.value = gain;
    let node: AudioNode = s;
    if (highpass) node = node.connect(filter('highpass', highpass, 0.7));
    node.connect(g).connect(master!);
    s.start(Math.max(ctx.currentTime, t), strikeAt.get(b) ?? 0);
  }

  /** Six seconds of a crowd clapping (stereo): hundreds of short, bright claps a second, each its own pitch, level
   *  and place in the stands. Looped under applause and cheers. */
  function renderClaps(c: AudioContext) {
    const sr = c.sampleRate, secs = 6, n = sr * secs;
    const b = c.createBuffer(2, n, sr);
    const L = b.getChannelData(0), R = b.getChannelData(1);
    const count = secs * 260;
    for (let k = 0; k < count; k++) {
      const t0 = Math.floor(Math.random() * n);
      const len = Math.floor(sr * (0.006 + Math.random() * 0.01));
      const tau = sr * (0.0015 + Math.random() * 0.003);
      const amp = 0.04 + Math.random() * 0.08;
      const pan = Math.random();
      // a clap: a burst of noise, differenced (bright) and smoothed a little (not harsh), dying in a few ms
      let prev = 0, lp = 0;
      const k1 = 0.35 + Math.random() * 0.4;
      for (let i = 0; i < len; i++) {
        const x = Math.random() * 2 - 1;
        const hp = x - prev;
        prev = x;
        lp += (hp - lp) * k1;
        const v = lp * amp * Math.exp(-i / tau);
        const j = (t0 + i) % n;
        L[j] += v * (1 - pan);
        R[j] += v * pan;
      }
    }
    return b;
  }

  /** The edge: a willow blade struck near its edge rings at a few inharmonic modes for a few hundredths of a second,
   *  the high ones dying first, over the crack of the contact itself and the leather's dull knock. */
  function renderSnick(c: AudioContext) {
    const sr = c.sampleRate, n = Math.round(sr * 0.11);
    const b = c.createBuffer(1, n, sr);
    const d = b.getChannelData(0);
    const j = () => 0.94 + Math.random() * 0.12;
    const modes = [[1520 * j(), 0.024, 0.55], [2710 * j(), 0.013, 0.42], [3960 * j(), 0.0075, 0.32], [5480 * j(), 0.004, 0.26], [860 * j(), 0.03, 0.16]];
    const ph = modes.map(() => Math.random() * Math.PI * 2);
    let peak = 0, lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let v = 0;
      modes.forEach(([f, tau, a], k) => { v += a * Math.exp(-t / tau) * Math.sin(2 * Math.PI * f * t + ph[k]); });
      // the crack: a few samples of bright noise
      v += (Math.random() * 2 - 1) * Math.exp(-t / 0.0005) * 0.9;
      // the leather: a soft low knock
      lp += ((Math.random() * 2 - 1) - lp) * 0.08;
      v += lp * Math.exp(-t / 0.006) * 0.8 + Math.sin(2 * Math.PI * 520 * t) * Math.exp(-t / 0.007) * 0.2;
      // a hair of attack so it doesn't click digitally
      v *= Math.min(1, i / (sr * 0.00015));
      d[i] = v;
      peak = Math.max(peak, Math.abs(v));
    }
    for (let i = 0; i < n; i++) d[i] /= peak;
    return b;
  }

  /** A big crowd talking among itself, rendered once: two dozen voices, each a rough buzz through two vowel formants
   *  that hop syllable by syllable, in phrases with pauses, spread across the stands and blurred by the bowl's
   *  echo. Looped, with the seam crossfaded. */
  async function startMurmur(c: AudioContext) {
    const sr = c.sampleRate, secs = 12;
    const oc = new OfflineAudioContext(2, sr * (secs + 1), sr);
    const ir = oc.createBuffer(2, Math.floor(sr * 1.4), sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    }
    const conv = oc.createConvolver();
    conv.buffer = ir;
    const bus = oc.createGain();
    const lp = oc.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    const dry = oc.createGain();
    dry.gain.value = 0.3;
    const wet = oc.createGain();
    wet.gain.value = 0.22;
    bus.connect(lp);
    lp.connect(dry).connect(oc.destination);
    lp.connect(conv).connect(wet).connect(oc.destination);
    const VOWELS = [[730, 1090], [530, 1840], [270, 2290], [570, 840], [300, 870], [660, 1720], [490, 1350], [400, 2000]];
    for (let v = 0; v < 26; v++) {
      const o = oc.createOscillator();
      o.type = 'sawtooth';
      const f0 = Math.random() < 0.65 ? 95 + Math.random() * 60 : 175 + Math.random() * 80;
      o.frequency.value = f0;
      const f1 = oc.createBiquadFilter();
      f1.type = 'bandpass';
      f1.Q.value = 5;
      const f2 = oc.createBiquadFilter();
      f2.type = 'bandpass';
      f2.Q.value = 8;
      const g = oc.createGain();
      g.gain.value = 0;
      const pan = oc.createStereoPanner();
      pan.pan.value = Math.random() * 1.6 - 0.8;
      o.connect(f1).connect(g);
      o.connect(f2).connect(g);
      g.connect(pan).connect(bus);
      let t = Math.random() * 0.6;
      while (t < secs + 1) {
        const end = t + 0.8 + Math.random() * 2.6;
        while (t < end) {
          const syl = 0.09 + Math.random() * 0.17;
          const [a, b] = VOWELS[Math.floor(Math.random() * VOWELS.length)];
          f1.frequency.setTargetAtTime(a, t, 0.02);
          f2.frequency.setTargetAtTime(b, t, 0.02);
          o.frequency.setTargetAtTime(f0 * (0.88 + Math.random() * 0.3), t, 0.05);
          const lvl = 0.018 + Math.random() * 0.03;
          g.gain.setTargetAtTime(lvl, t, 0.015);
          g.gain.setTargetAtTime(lvl * 0.12, t + syl * 0.7, 0.02);
          t += syl;
        }
        g.gain.setTargetAtTime(0, t, 0.05);
        t += 0.25 + Math.random() * 1.3;
      }
      o.start(0);
      o.stop(secs + 1);
    }
    const r = await oc.startRendering();
    // fold the extra second onto the start: a seamless loop of `secs`
    const X = sr, N = sr * secs;
    const loop = c.createBuffer(2, N, sr);
    for (let ch = 0; ch < 2; ch++) {
      const src = r.getChannelData(ch), dst = loop.getChannelData(ch);
      for (let i = 0; i < N; i++) dst[i] = src[i];
      for (let i = 0; i < X; i++) {
        const k = i / X;
        dst[i] = src[i] * k + src[N + i] * (1 - k);
      }
    }
    const s = c.createBufferSource();
    s.buffer = loop;
    s.loop = true;
    murmurGain = c.createGain();
    murmurGain.gain.value = 0;
    murmurGain.gain.setTargetAtTime(murmurLevel(), c.currentTime, 1.5);
    s.connect(murmurGain).connect(crowdGain!);
    s.start();
  }
  const murmurLevel = () => 1.4 + crowdTarget * 1.2;

  /** A ripple of applause from part of the ground (or the whole of it): the clap texture swelling and fading. */
  function applause(strength: number, secs: number, delay = 0) {
    const c = ctx!;
    if (!claps) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = claps;
    s.loop = true;
    s.playbackRate.value = 0.92 + Math.random() * 0.16;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, strength), t + Math.min(0.6, secs * 0.25));
    g.gain.setTargetAtTime(0.0001, t + secs * 0.45, secs * 0.22);
    const pan = c.createStereoPanner();
    pan.pan.value = (Math.random() * 2 - 1) * 0.5 * (1 - Math.min(1, strength));
    s.connect(g).connect(pan).connect(master!);
    s.start(t, Math.random() * 5);
    s.stop(t + secs * 1.6 + 0.5);
  }
  /** Somebody in the stands whistling: a two-finger blast, or the rise and fall of a wolf whistle. */
  function whistle(level = 0.03, delay = 0) {
    const c = ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const f = 2300 + Math.random() * 1100;
    const wolf = Math.random() < 0.4;
    const dur = wolf ? 0.9 : 0.35 + Math.random() * 0.6;
    o.frequency.setValueAtTime(f * (wolf ? 0.7 : 0.97), t);
    if (wolf) {
      o.frequency.exponentialRampToValueAtTime(f * 1.15, t + 0.22);
      o.frequency.setValueAtTime(f * 0.8, t + 0.42);
      o.frequency.exponentialRampToValueAtTime(f * 1.05, t + 0.6);
      o.frequency.exponentialRampToValueAtTime(f * 0.62, t + dur);
    } else {
      o.frequency.linearRampToValueAtTime(f, t + 0.06);
      o.frequency.linearRampToValueAtTime(f * 0.96, t + dur);
    }
    const vib = c.createOscillator();
    vib.frequency.value = 5 + Math.random() * 3;
    const vg = c.createGain();
    vg.gain.value = f * 0.012;
    vib.connect(vg).connect(o.frequency);
    // breathy: a little noise around the tone
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.04);
    g.gain.setValueAtTime(level, t + dur - 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const pan = c.createStereoPanner();
    pan.pan.value = Math.random() * 1.8 - 0.9;
    o.connect(g).connect(pan).connect(master!);
    o.start(t);
    vib.start(t);
    o.stop(t + dur + 0.05);
    vib.stop(t + dur + 0.05);
  }
  /** The stands between balls: every few seconds a ripple of applause, a whistle, or a section cheering something
   *  (a boundary on the big screen, a catch in the crowd); more often the livelier the crowd. */
  function scheduleLife() {
    const c = ctx!;
    const next = () => {
      const wait = (6 + Math.random() * 10) / (0.35 + lively);
      setTimeout(() => {
        if (c.state === 'running' && volume > 0 && recorded && clipsOf.swell?.length) {
          // a section of the real crowd cheering something, somewhere round the ground; now and then a ripple of
          // applause
          if (Math.random() < 0.75) {
            playClip(pick(clipsOf.swell), (0.1 + Math.random() * 0.2) * (0.4 + 0.6 * lively), Math.random() * 1.6 - 0.8, 0, 0.95 + Math.random() * 0.1);
          } else applause(0.03 + Math.random() * 0.06 * lively, 2 + Math.random() * 3);
        } else if (c.state === 'running' && volume > 0) {
          const r = Math.random();
          if (r < 0.4) applause(0.05 + Math.random() * 0.1 * lively, 2 + Math.random() * 3);
          else if (r < 0.65) {
            whistle(0.012 + Math.random() * 0.02);
            if (Math.random() < 0.4) whistle(0.01 + Math.random() * 0.015, 0.3 + Math.random() * 0.6);
          } else {
            // a section of the ground cheering: a swell of voices with claps under it
            roar(0.12 + Math.random() * 0.22 * lively, false, 0.5);
            applause(0.06 + 0.08 * lively, 3);
            if (Math.random() < 0.5) whistle(0.02, 0.5 + Math.random());
          }
        }
        next();
      }, wait * 1000);
    };
    next();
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
    crowdGain.connect(duck!);
    for (const [f, q, lvl, rate] of [[220, 0.6, 0.7, 0.07], [700, 1.2, 0.4, 0.11], [1600, 1.5, 0.14, 0.17]] as const) {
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

  /** A roar (rising, held, dying away) or a groan (falling). `attack` slows the swell for a distant section. */
  function roar(strength: number, fall: boolean, attack = 0) {
    const c = init();
    if (!c) return;
    const t = c.currentTime;
    for (const [f, q, lvl] of [[350, 0.7, 1], [900, 1, 0.7], [2200, 1.4, 0.35]] as const) {
      const src = noiseSrc(true);
      const bp = filter('bandpass', f, q);
      if (fall) {
        bp.frequency.setValueAtTime(f * 1.25, t);
        bp.frequency.exponentialRampToValueAtTime(f * 0.6, t + 1.6);
      } else {
        // voices rise in pitch as a cheer builds
        bp.frequency.setValueAtTime(f * 0.85, t);
        bp.frequency.exponentialRampToValueAtTime(f * 1.1, t + 0.5 + attack);
      }
      const g = c.createGain();
      env(g, t, lvl * strength * (fall ? 0.55 : 0.9), fall ? 0.25 : 0.12 + attack, fall ? 1.6 : 2.8);
      const pan = c.createStereoPanner();
      pan.pan.value = attack ? Math.random() * 1.4 - 0.7 : 0;
      src.connect(bp).connect(g).connect(pan).connect(master!);
      src.start(t, Math.random() * 1.5);
      src.stop(t + 4.5);
    }
  }

  return {
    unlock() {
      const c = init();
      if (c && c.state !== 'running') void c.resume();
    },
    sleep(on) {
      if (!ctx) return;
      if (on) void ctx.suspend();
      else if (ctx.state !== 'running') void ctx.resume();
    },
    setVolume(v) {
      volume = Math.max(0, Math.min(1, v));
      localStorage.setItem('uc.volume', String(volume));
      if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
    },
    get volume() { return volume; },
    crowd(level) {
      crowdTarget = level;
      if (recorded) { recLevels(); return; }
      if (crowdGain && ctx) crowdGain.gain.setTargetAtTime(0.08 + level * 0.5, ctx.currentTime, 0.8);
      if (murmurGain && ctx) murmurGain.gain.setTargetAtTime(murmurLevel(), ctx.currentTime, 0.8);
    },
    atmosphere(level) { lively = Math.max(0, Math.min(1, level)); recLevels(); },
    cheer(strength = 1) {
      const c = init();
      if (!c) return;
      const roars = clipsOf.roar;
      if (recorded && roars?.length) {
        // the whole ground: one of the recorded roars (never the same twice running), and a stand off to one side
        // carrying on a moment longer
        let k = Math.floor(Math.random() * roars.length);
        if (k === lastRoar && roars.length > 1) k = (k + 1) % roars.length;
        lastRoar = k;
        playClip(roars[k], 0.5 * strength, 0, 0, 0.98 + Math.random() * 0.04);
        if (strength > 0.7 && clipsOf.swell?.length) playClip(pick(clipsOf.swell), 0.16 * strength, Math.random() < 0.5 ? -0.6 : 0.6, 1.4);
        return;
      }
      roar(strength, false);
      // the whole ground on its feet: applause under the roar, whistles over it
      applause(0.35 * strength, 4.5, 0.15);
      for (let i = 0; i < Math.round(2 + 3 * strength); i++) whistle(0.025 + Math.random() * 0.03, 0.3 + Math.random() * 1.8);
    },
    boo(strength = 1) {
      if (!init()) return;
      // the recorded boos (kind 'boo') once they are in; until then the groan, lower and longer, under a rumble
      if (recorded && clipsOf.boo?.length) {
        playClip(pick(clipsOf.boo), 0.62 * strength, Math.random() * 0.3 - 0.15, 0, 0.97 + Math.random() * 0.06);
        return;
      }
      if (recorded && clipsOf.groan?.length) playClip(pick(clipsOf.groan), 0.7 * strength, 0, 0, 0.82);
      roar(0.8 * strength, true);
    },
    bigCheer(strength = 1) {
      if (!init()) return;
      if (recorded && clipsOf.cheer?.length) {
        playClip(pick(clipsOf.cheer), 0.6 * strength, Math.random() * 0.3 - 0.15, 0, 0.98 + Math.random() * 0.04);
        return;
      }
      this.cheer(strength);
    },
    groan(strength = 0.8) {
      if (!init()) return;
      if (recorded && clipsOf.groan?.length) playClip(pick(clipsOf.groan), 0.6 * strength, Math.random() * 0.3 - 0.15, 0, 0.97 + Math.random() * 0.06);
      else roar(strength, true);
    },
    ooh(strength = 0.8) {
      // (no synthesised one: the recording or nothing)
      if (!init() || !recorded || !clipsOf.ooh?.length) return;
      playClip(pick(clipsOf.ooh), 0.42 * strength, Math.random() * 0.3 - 0.15, 0, 0.97 + Math.random() * 0.06);
    },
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
      const t = c.currentTime + delay;
      if (clipsOf.pad?.length) {
        // (most of it is a low thump a phone barely plays: this level keeps its knock 10 dB over the crowd there)
        hit('pad', 0.42 + speed / 143, t);
        return;
      }
      // (until it has loaded) a dull thud: a falling low tone and a puff of muffled noise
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
      const t = c.currentTime + delay;
      // a feathered edge is thinner, the wood's low knock filtered out of it, but no quieter: it is what the umpire
      // listens for (measured over the crowd on a phone's band: a thin edge +14 dB, the bat into the pad +13)
      if (clipsOf.edge?.length) {
        hit('edge', level < 0.7 ? 0.65 : 0.6 * level, t, level < 0.7 ? 700 : 0);
        return;
      }
      if (!snicks.length) return;
      // (until it has loaded) the struck willow: one of a few rendered strikes, a touch faster or slower each time
      const s = c.createBufferSource();
      s.buffer = snicks[Math.floor(Math.random() * snicks.length)];
      s.playbackRate.value = 0.96 + Math.random() * 0.08;
      const hp = filter('highpass', level < 0.7 ? 1100 : 380, 0.7);
      const g = c.createGain();
      g.gain.value = 0.62 * level;
      s.connect(hp).connect(g).connect(master!);
      s.start(t);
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
    stumps() {
      const c = init();
      if (!c) return;
      const t = c.currentTime;
      if (clipsOf.stumps?.length) {
        hit('stumps', 0.6, t);
        return;
      }
      // (until it has loaded) wood knocks at a few pitches, then the bails' lighter clatter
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
    capture(secs) {
      const c = init();
      if (!c || !limiter) return Promise.reject(new Error('no audio'));
      const comp = limiter;
      return new Promise((resolve) => {
        const sp = c.createScriptProcessor(4096, 2, 2);
        const want = Math.ceil(secs * c.sampleRate);
        const L = new Float32Array(want), R = new Float32Array(want);
        let n = 0;
        sp.onaudioprocess = (e) => {
          if (n >= want) return;
          const k = Math.min(e.inputBuffer.length, want - n);
          L.set(e.inputBuffer.getChannelData(0).subarray(0, k), n);
          R.set(e.inputBuffer.getChannelData(1).subarray(0, k), n);
          n += k;
          if (n >= want) {
            comp.disconnect(sp);
            sp.disconnect();
            resolve(wavBlob(L, R, c.sampleRate));
          }
        };
        comp.connect(sp);
        sp.connect(c.destination);
      });
    },
    meter() {
      if (!analyser || !ctx) return { db: -Infinity, peak: 0, running: false };
      const buf = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(buf);
      let sum = 0, peak = 0;
      for (const v of buf) { sum += v * v; peak = Math.max(peak, Math.abs(v)); }
      return { db: 10 * Math.log10(sum / buf.length + 1e-12), peak, running: ctx.state === 'running' };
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
