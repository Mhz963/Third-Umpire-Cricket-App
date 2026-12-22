// The game's HUD over the 3D view: the game being played, the streak, this over's balls and the last ball's details,
// a top-down pitch map, the call prompt with its timer and the call buttons, and the DRS review panels laid out like
// the ICC broadcast graphic. No score, team names, reviews left, players' names or figures, and no HOWZAT! sign (the
// user's call, 22 December 2026).
import { Vector3 } from 'three';
import { flightAt, STUMP_HALF, type Plan } from '../lib/delivery';

const ICON = {
  pause: `<svg width="18" height="18" viewBox="0 0 18 18"><rect x="3" y="2" width="4.4" height="14" rx="1.6" fill="currentColor"/><rect x="10.6" y="2" width="4.4" height="14" rx="1.6" fill="currentColor"/></svg>`,
  signal: `<svg width="17" height="12" viewBox="0 0 17 12"><g fill="#fff"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="4.5" y="5.5" width="3" height="6.5" rx="1"/><rect x="9" y="3" width="3" height="9" rx="1"/><rect x="13.5" y="0" width="3" height="12" rx="1"/></g></svg>`,
  wifi: `<svg width="16" height="12" viewBox="0 0 16 12"><g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M1.5 4.2a9.5 9.5 0 0 1 13 0"/><path d="M4 7a6 6 0 0 1 8 0"/></g><circle cx="8" cy="10" r="1.6" fill="#fff"/></svg>`,
  battery: `<svg width="27" height="13" viewBox="0 0 27 13"><rect x="0.75" y="0.75" width="22.5" height="11.5" rx="3.2" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="1.5"/><rect x="2.6" y="2.6" width="15.5" height="7.8" rx="1.8" fill="#fff"/><rect x="24.4" y="4.2" width="2" height="4.6" rx="1" fill="#fff" fill-opacity="0.55"/></svg>`,
  shield: `<svg viewBox="0 0 46 50"><defs><linearGradient id="gs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a3"/><stop offset="0.5" stop-color="#f6be3b"/><stop offset="1" stop-color="#c98612"/></linearGradient><linearGradient id="gs2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6d2"/><stop offset="1" stop-color="#e7a92a"/></linearGradient></defs><path d="M23 1.5 43 8.5v15.5c0 12-8.6 20.8-20 24.5C11.6 44.8 3 36 3 24V8.5Z" fill="#6b4300"/><path d="M23 4 40.6 10.2v13.8c0 10.6-7.5 18.4-17.6 21.8C12.9 42.4 5.4 34.6 5.4 24V10.2Z" fill="url(#gs)"/><path d="M23 8 36.5 12.8v10.9c0 8.3-5.8 14.6-13.5 17.5V8Z" fill="url(#gs2)" opacity="0.45"/></svg>`,
  coin: `<svg width="24" height="24" viewBox="0 0 24 24"><defs><radialGradient id="gc" cx="0.38" cy="0.32" r="0.8"><stop offset="0" stop-color="#fff3b8"/><stop offset="0.55" stop-color="#f5c331"/><stop offset="1" stop-color="#b9780d"/></radialGradient></defs><circle cx="12" cy="12" r="11" fill="#8c5a06"/><circle cx="12" cy="11.3" r="10.2" fill="url(#gc)"/><circle cx="12" cy="11.3" r="6.6" fill="none" stroke="#a8690b" stroke-width="1.6" opacity="0.7"/><path d="M9 8.2v4.1a3 3 0 0 0 6 0V8.2" fill="none" stroke="#8c5a06" stroke-width="2" stroke-linecap="round"/></svg>`,
  flame: `<svg width="20" height="24" viewBox="0 0 20 24"><defs><linearGradient id="gf" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff4b1f"/><stop offset="0.6" stop-color="#ff9a1f"/><stop offset="1" stop-color="#ffd36a"/></linearGradient></defs><path d="M10 1c1 4.3 7.5 7 7.5 13.2A7.5 7.5 0 0 1 2.5 14.6c0-3.2 1.9-5.2 3.4-6.6-.2 2.2.6 3.7 2 4.4C8 8.7 8 4.8 10 1Z" fill="url(#gf)"/><path d="M10 12.5c.6 2 3.6 3 3.6 5.6a3.6 3.6 0 0 1-7.2.2c0-1.6 1-2.6 1.8-3.2 0 1.1.5 1.8 1.2 2 0-1.6-.1-3 .6-4.6Z" fill="#fff4c2"/></svg>`,
  replay: `<svg width="30" height="30" viewBox="0 0 30 30"><path d="M15 6a9 9 0 1 1-8.7 6.7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M15 1.5v9l-5.6-4.5Z" fill="currentColor"/><path d="M12.6 11.2v7.6l6.3-3.8Z" fill="currentColor"/></svg>`,
};

/** DRS panel colours as on the broadcast graphic: red where it points to OUT, green where it points to NOT OUT,
 *  amber for umpire's call. */
export type Tone = 'out' | 'notout' | 'umpire' | 'neutral';
export type PanelKey = 'original' | 'wickets' | 'impact' | 'pitching' | 'foot' | 'edge' | 'x1' | 'x2';

/** The edge-detection trace: a window of sound (seconds from the first contact), the replay's place in it, and when
 *  the ball met the bat, met the pad, or passed the bat without touching it. */
export interface EdgeTrace {
  t0: number; t1: number; cursor: number; bat: number | null; pad: number | null; pass: number | null;
  /** The bat thudding into the turf (a low, broad bump, not an edge's sharp spike). */
  ground?: number | null;
  /** A thin edge: a smaller spike. */
  faint?: boolean;
}
export interface FinalView {
  decision: 'out' | 'notout';
  /** What happened to the on-field call ('unreviewed': nobody reviewed it, so it stands whatever ball tracking says). */
  how: 'stands' | 'overturned' | 'umpire' | 'unreviewed';
  /** Who reviewed, and what it cost them (kept: overturned, or umpire's call); null: nobody could or did. */
  review?: { team: string; kept: boolean } | null;
  /** Not reviewed: what ball tracking says the decision should have been. */
  truth?: 'out' | 'notout';
  /** A pressure ball got right (hat-trick ball, ...): the XP includes half as much again. */
  bonus?: string;
  /** The player's call (null: the timer ran out, so no finger went up). */
  given: 'out' | 'notout' | null;
  correct: boolean;
  xp: number;
  streak: number;
  /** Why the decision went the way it did, when it isn't the usual umpire's call (shown instead of the how line). */
  note?: string;
  /** Taken out of the umpire's hands (a front-foot no-ball is the TV umpire's call): no XP, the streak kept. */
  void?: boolean;
  /** The decision's words when they aren't OUT / NOT OUT (a wide: WIDE / NOT WIDE). */
  words?: [string, string];
  /** What the evidence is called in "Not reviewed · ... said" (default: ball tracking). */
  source?: string;
}

export interface Hud {
  el: HTMLElement;
  setVisible(v: boolean): void;
  /** The ball just bowled, beside this over's balls once it has reached the batter: what it was ('Googly') and who
   *  bowled it ('Right-arm leg-break'); null hides it until the next one. */
  setBall(details: [string, string] | null): void;
  setOver(balls: string[]): void;
  setStreak(n: number): void;
  setXp(level: number, title: string, frac: number, total?: number): void;
  setCoins(n: number): void;
  /** Under the original decision: who reviewed it ('IND REVIEW'), or that nobody did; null hides the line. */
  reviewBy(text: string | null, taken?: boolean): void;
  /** The game being played (the mode, lives, the clock), in place of the rank's name on the XP chip; null: the rank. */
  setMode(text: string | null): void;
  /** The rank badge opens the pause menu. */
  onMenu(fn: () => void): void;
  /** Accessibility: colour-blind panels, call buttons swapped for the left hand. */
  setPrefs(p: { colourBlind: boolean; leftHanded: boolean }): void;
  setPrompt(live: boolean, secondsLeft?: number, frac?: number): void;
  /** 'delivery': the decision panel tucks away and a bowler strip shows; 'decide': the panel comes up;
   *  'review': the DRS ball-tracking layout. */
  setPhase(p: 'delivery' | 'decide' | 'review'): void;
  /** DRS review: light one panel of the stack (top to bottom: original decision, wickets, impact, pitching);
   *  `title` renames it (the spare panels x1 and x2 always need one). */
  panel(key: PanelKey, value: string, tone: Tone, title?: string): void;
  /** The call buttons' words for this ball (WIDE / NOT WIDE); null: OUT / NOT OUT. */
  setCallWords(words: [string, string] | null): void;
  /** DRS review: the final decision, with what it means for the player; null hides it. */
  final(r: FinalView | null): void;
  /** DRS review: hide every panel. */
  /** Hide the review panels (all but `keep`) and the final decision. */
  clearReview(keep?: PanelKey): void;
  /** DRS review: Hawk-Eye's numbers for the ball (swing, deviation, speed); null hides them. */
  setTracking(text: string | null): void;
  /** The caption in the middle of the picture ('low': down at the foot of the picture, clear of the action). */
  setBadge(text: string | null, where?: 'mid' | 'low', hold?: number): void;
  /** The edge-detection trace under the replay; null hides it. */
  edgeTrace(v: EdgeTrace | null): void;
  /** The next ball's status under this over's balls (a pressure ball, in gold); null hides it. */
  setTag(text: string | null, gold?: boolean): void;
  /** DRS review: the pitch map, where the ball pitched against the line of the stumps (outside leg shaded red);
   *  null hides it. */
  pitchMap(plan: Plan | null): void;
  /** Top-down path so far; `predict` adds where it was going (shown with the result, never before the call). */
  drawMap(plan: Plan | null, progress?: number, predict?: boolean): void;
  onCall(fn: (c: 'out' | 'notout') => void): void;
  onReplay(fn: () => void): void;
}


export function createHud(screen: HTMLElement): Hud {
  const el = document.createElement('div');
  el.className = 'hud';
  el.innerHTML = `
    <div class="scrim-top"></div><div class="scrim-bottom"></div>
    <div class="status"><span class="clock">9:41</span><span class="icons">${ICON.signal}${ICON.wifi}${ICON.battery}</span></div>
    <div class="top">
      <button class="pausebtn chip" aria-label="Pause">${ICON.pause}</button>
      <div class="modechip chip"><span class="title"></span></div>
      <div class="streak chip">${ICON.flame}<span class="n">0</span><small>STREAK</small></div>
    </div>
    <div class="row2">
      <div class="over chip"></div>
      <div class="ball chip"><b></b><small></small></div>
    </div>
    <div class="badge"><span></span></div>
    <div class="tag"><span></span></div>
    <div class="edgebox"><div class="hd">EDGE DETECTION</div><canvas></canvas><div class="ax"></div></div>
    <div class="review">
      <div class="dp" data-k="original"><div class="hd">ORIGINAL DECISION</div><div class="val"></div><div class="by"></div></div>
      <div class="dp x" data-k="x1"><div class="hd"></div><div class="val"></div></div>
      <div class="dp x" data-k="x2"><div class="hd"></div><div class="val"></div></div>
      <div class="dp" data-k="foot"><div class="hd">FRONT FOOT</div><div class="val"></div></div>
      <div class="dp" data-k="edge"><div class="hd">EDGE</div><div class="val"></div></div>
      <div class="dp" data-k="wickets"><div class="hd">WICKETS</div><div class="val"></div></div>
      <div class="dp" data-k="impact"><div class="hd">IMPACT</div><div class="val"></div></div>
      <div class="dp" data-k="pitching"><div class="hd">PITCHING</div><div class="val"></div></div>
      <div class="trk"></div>
    </div>
    <div class="pmap"><div class="hd">PITCH MAP</div><canvas width="208" height="330"></canvas></div>
    <div class="final"><div class="dp big"><div class="val"></div></div></div>
    <div class="bottom">
      <div class="cards">
        <div class="map chip"><canvas width="164" height="244"></canvas></div>
      </div>
      <div class="prompt"><div class="ring"><svg viewBox="0 0 34 34"><circle cx="17" cy="17" r="14.5" fill="rgba(8,12,20,0.55)" stroke="rgba(255,255,255,0.18)" stroke-width="3"/><circle class="arc" cx="17" cy="17" r="14.5" fill="none" stroke="#ffd04a" stroke-width="3" stroke-linecap="round" stroke-dasharray="91.1" stroke-dashoffset="0"/></svg><b class="secs">8</b></div></div>
      <div class="calls off">
        <button class="call-btn notout"><span>NOT OUT</span></button>
        <button class="replay" title="Replay">${ICON.replay}</button>
        <button class="call-btn out"><span>OUT</span></button>
      </div>
    </div>`;
  screen.appendChild(el);
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => el.querySelector(s) as T;
  const callFns: ((c: 'out' | 'notout') => void)[] = [];
  const replayFns: (() => void)[] = [];
  $('.call-btn.out').addEventListener('click', () => callFns.forEach((f) => f('out')));
  $('.call-btn.notout').addEventListener('click', () => callFns.forEach((f) => f('notout')));
  $('.replay').addEventListener('click', () => replayFns.forEach((f) => f()));
  const map = $<HTMLCanvasElement>('.map canvas');
  const pmap = $<HTMLCanvasElement>('.pmap canvas');
  /** The review's pitch map: the batter's half from above as the bowler sees it (their stumps at the top), the line
   *  of the stumps, outside leg shaded; the path down to the pad, and where it pitched in the PITCHING panel's colours
   *  (red: pitched where it can be out; green: outside leg, it can't). */
  function drawPitchMap(plan: Plan) {
    const g = pmap.getContext('2d')!;
    const W = pmap.width, H = pmap.height;
    const z0 = -10.75, z1 = 0.6, xw = 0.95;
    const sx = (x: number) => W / 2 + (x / xw) * (W / 2);
    const sy = (z: number) => ((z - z0) / (z1 - z0)) * H;
    const h = plan.hand;
    g.clearRect(0, 0, W, H);
    const soil = g.createLinearGradient(0, 0, 0, H);
    soil.addColorStop(0, '#c7b27f');
    soil.addColorStop(1, '#b49f6c');
    g.fillStyle = soil;
    g.fillRect(0, 0, W, H);
    // outside leg (no lbw if it pitches there), the line of the stumps
    g.fillStyle = 'rgba(20,28,44,0.32)';
    if (h > 0) g.fillRect(sx(STUMP_HALF), 0, W - sx(STUMP_HALF), H);
    else g.fillRect(0, 0, sx(-STUMP_HALF), H);
    g.fillStyle = 'rgba(60,130,255,0.30)';
    g.fillRect(sx(-STUMP_HALF), 0, sx(STUMP_HALF) - sx(-STUMP_HALF), H);
    g.font = '800 19px "UCKit", "Arial Narrow", sans-serif';
    g.textBaseline = 'bottom';
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.textAlign = 'left';
    g.fillText(h > 0 ? 'OFF' : 'LEG', 8, H - 6);
    g.textAlign = 'right';
    g.fillText(h > 0 ? 'LEG' : 'OFF', W - 8, H - 6);
    g.strokeStyle = 'rgba(255,255,255,0.92)';
    g.lineWidth = 2.5;
    for (const z of [-10.06, -8.84]) { g.beginPath(); g.moveTo(0, sy(z)); g.lineTo(W, sy(z)); g.stroke(); }
    g.fillStyle = '#ffffff';
    for (const x of [-0.0953, 0, 0.0953]) g.fillRect(sx(x) - 3, sy(-10.06) - 5, 6, 10);
    // the ground track: in the air (dashed) to the bounce, then on to the pad
    const fp = new Vector3();
    const T = plan.t1 + plan.t2;
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255,90,80,0.95)';
    g.lineWidth = 4;
    g.beginPath();
    let started = false;
    for (let i = 0; i <= 48; i++) {
      flightAt(plan, (i / 48) * T, fp);
      if (fp.z > z1) continue;
      if (!started) { g.moveTo(sx(fp.x), sy(fp.z)); started = true; } else g.lineTo(sx(fp.x), sy(fp.z));
    }
    g.stroke();
    const leg = plan.bounce.x * h > STUMP_HALF;
    const cb = el.classList.contains('cb');
    g.fillStyle = leg ? (cb ? '#2f7fe0' : '#33a02f') : (cb ? '#f07c12' : '#ea2a20');
    g.beginPath(); g.arc(sx(plan.bounce.x), sy(plan.bounce.z), 9, 0, Math.PI * 2); g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#ffffff';
    g.stroke();
    g.fillStyle = '#ffd04a';
    g.beginPath(); g.arc(sx(plan.impact.x), sy(plan.impact.z), 6, 0, Math.PI * 2); g.fill();
  }
  let badgeTimer = 0;
  const fp = new Vector3();

  function drawMap(plan: Plan | null, progress = 1, predict = false) {
    const g = map.getContext('2d')!;
    const W = map.width, H = map.height;
    g.clearRect(0, 0, W, H);
    // the strip from the batter's stumps (top) to ~2 m past the bowler's popping crease (bottom), 3.05 m wide
    const z0 = -10.9, z1 = 9.6, xw = 1.7;
    const sx = (x: number) => W / 2 + (x / xw) * (W / 2);
    const sy = (z: number) => ((z - z0) / (z1 - z0)) * H;
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#c9b78a');
    grd.addColorStop(1, '#b9a575');
    g.fillStyle = '#2f6b37';
    g.fillRect(0, 0, W, H);
    g.fillStyle = grd;
    g.fillRect(sx(-1.525), 0, sx(1.525) - sx(-1.525), H);
    // stump-line band and creases
    g.fillStyle = 'rgba(70,140,255,0.28)';
    g.fillRect(sx(-0.1143), 0, sx(0.1143) - sx(-0.1143), H);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 2;
    for (const z of [-8.84, 8.84]) {
      g.beginPath(); g.moveTo(sx(-1.6), sy(z)); g.lineTo(sx(1.6), sy(z)); g.stroke();
    }
    g.lineWidth = 1.5;
    for (const z of [-10.06, 10.06]) {
      g.beginPath(); g.moveTo(sx(-1.32), sy(z)); g.lineTo(sx(1.32), sy(z)); g.stroke();
    }
    g.fillStyle = '#ffffff';
    for (const z of [-10.06, 10.06]) for (const x of [-0.0953, 0, 0.0953]) g.fillRect(sx(x) - 1.5, sy(z) - 2, 3, 4);
    if (!plan) return;
    // the path, sampled along the flight (it swings in the air and turns off the pitch), up to `progress` of the
    // time from the hand to the pad
    const T = plan.t1 + plan.t2;
    const upTo = Math.min(1, progress) * T;
    g.strokeStyle = '#ff4d4d';
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i <= 32; i++) {
      flightAt(plan, (i / 32) * upTo, fp);
      if (i) g.lineTo(sx(fp.x), sy(fp.z));
      else g.moveTo(sx(fp.x), sy(fp.z));
    }
    g.stroke();
    if (progress >= 1 && predict) {
      g.setLineDash([4, 4]);
      g.strokeStyle = '#b78cff';
      g.beginPath();
      g.moveTo(sx(plan.impact.x), sy(plan.impact.z));
      const e = plan.predicted[plan.predicted.length - 1];
      g.lineTo(sx(e.x), sy(e.z));
      g.stroke();
      g.setLineDash([]);
    }
    const dot = (x: number, z: number, c: string) => {
      g.fillStyle = c; g.beginPath(); g.arc(sx(x), sy(z), 5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1.5; g.stroke();
    };
    if (upTo >= plan.t1) dot(plan.bounce.x, plan.bounce.z, '#ffffff');
    if (progress >= 1) dot(plan.impact.x, plan.impact.z, '#ffd04a');
  }

  const hud: Hud = {
    el,
    setVisible(v) { el.classList.toggle('hidden', !v); },
    setTracking(text) {
      const e = $('.review .trk');
      e.textContent = text ?? '';
      e.classList.toggle('on', !!text);
    },
    setBall(details) {
      const b = $('.ball');
      b.classList.toggle('show', !!details);
      if (!details) return;
      $('.ball b').textContent = details[0];
      $('.ball small').textContent = details[1];
    },
    setPhase(p) {
      el.classList.toggle('quiet', p !== 'decide');
      el.classList.toggle('reviewing', p === 'review');
    },
    setOver(balls) {
      $('.over').innerHTML = balls.map((b) => {
        const cls = b === 'W' ? 'w' : b === '4' || b === '6' ? 'four' : b === '?' ? 'now' : '';
        return `<i class="${cls}">${b === '?' ? '' : b}</i>`;
      }).join('');
    },
    setStreak(n) {
      const s = $('.streak');
      const up = n > Number($('.streak .n').textContent || 0);
      $('.streak .n').textContent = String(n);
      if (up) {
        s.classList.remove('bump');
        void s.offsetWidth;
        s.classList.add('bump');
      }
    },
    // the level and coins are off the game screen (the user's call): they show in the menus
    setXp() {},
    setCoins() {},
    reviewBy(text, taken = true) {
      const b = $('.dp[data-k="original"] .by');
      b.textContent = text ?? '';
      b.className = `by${text ? ' on' : ''}${taken ? ' taken' : ''}`;
    },
    setMode(text) {
      $('.modechip .title').textContent = text ?? '';
      $('.modechip').classList.toggle('none', !text);
    },
    onMenu(fn) { $('.pausebtn').addEventListener('click', fn); },
    setPrefs(p) {
      el.classList.toggle('cb', p.colourBlind);
      el.classList.toggle('lefty', p.leftHanded);
    },
    setPrompt(live, secondsLeft = 8, frac = 1) {
      $('.prompt').classList.toggle('live', live);
      $('.calls').classList.toggle('off', !live);
      $('.secs').textContent = String(Math.max(0, Math.ceil(secondsLeft)));
      ($('.arc') as unknown as SVGCircleElement).style.strokeDashoffset = String(91.1 * (1 - frac));
    },
    panel(key, value, tone, title) {
      const p = $(`.review .dp[data-k="${key}"]`);
      const hd = p.querySelector('.hd') as HTMLElement;
      hd.dataset.def ??= hd.textContent ?? '';
      hd.textContent = title ?? hd.dataset.def;
      const v = p.querySelector('.val') as HTMLElement;
      v.textContent = value;
      v.className = `val ${tone}`;
      p.classList.add('on');
      // a long verdict ('GROUNDED BEHIND', 'OUT OF HIS GROUND') shrinks to fit the panel rather than spill out of it
      v.style.fontSize = '';
      for (let fs = parseFloat(getComputedStyle(v).fontSize); fs > 11 && v.scrollWidth > v.clientWidth + 1; fs -= 1) {
        v.style.fontSize = `${fs - 1}px`;
      }
    },
    final(r) {
      // just the decision in its box (the user, 22 December 2026: "on the bottom just show the box not out, nothing
      // else")
      const f = $('.final');
      el.classList.toggle('finalon', !!r);
      if (!r) { f.classList.remove('on'); return; }
      const v = $('.final .val');
      const [wOut, wNot] = r.words ?? ['OUT', 'NOT OUT'];
      v.textContent = r.decision === 'out' ? wOut : wNot;
      v.className = `val ${r.decision}`;
      f.classList.add('on');
    },
    pitchMap(plan) {
      const p = $('.pmap');
      if (plan && !plan.full) drawPitchMap(plan);
      p.classList.toggle('on', !!plan && !plan.full);
    },
    clearReview(keep?: PanelKey) {
      el.querySelectorAll('.review .dp').forEach((p) => { if ((p as HTMLElement).dataset.k !== keep) p.classList.remove('on'); });
      $('.final').classList.remove('on');
      el.classList.remove('finalon');
    },
    edgeTrace(v) {
      const box = $('.edgebox');
      box.classList.toggle('on', !!v);
      if (v) drawTrace($('.edgebox canvas') as HTMLCanvasElement, $('.edgebox .ax'), v);
    },
    setTag(text, gold = false) {
      const t = $('.tag');
      t.classList.toggle('show', !!text);
      el.classList.toggle('tagged', !!text);
      t.classList.toggle('gold', gold);
      if (text) $('.tag span').textContent = text;
    },
    setBadge(text, where = 'mid', hold = 2.4) {
      // captions pop up and go (the user: "should just pop up briefly then disappear"); hold 0 keeps one up
      const b = $('.badge');
      clearTimeout(badgeTimer);
      b.classList.toggle('show', !!text);
      b.classList.toggle('low', where === 'low');
      $('.badge span').textContent = text ?? '';
      if (text && hold > 0) badgeTimer = window.setTimeout(() => b.classList.remove('show'), hold * 1000);
    },
    drawMap,
    onCall(fn) { callFns.push(fn); },
    setCallWords(words) {
      const [a, b] = words ?? ['OUT', 'NOT OUT'];
      $('.call-btn.out span').textContent = a;
      $('.call-btn.notout span').textContent = b;
      el.classList.toggle('words', !!words);
    },
    onReplay(fn) { replayFns.push(fn); },
  };
  drawMap(null);
  return hud;
}

// ---- edge detection: a sound trace, silent but for the ball on the bat (a sharp, high crack) and on the pad (a
// broad, low thud)
let traceKey = '';
let traceCols: Float32Array | null = null;
function hash(i: number) {
  let x = (i * 374761393) ^ 0x5bd1e995;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296 * 2 - 1;
}
function sound(t: number, v: EdgeTrace, i: number) {
  let s = 0.05 * hash(i);
  if (v.bat !== null && t >= v.bat) {
    const a = t - v.bat;
    s += (v.faint ? 0.42 : 0.95) * Math.exp(-a / 0.0007) * (0.75 * Math.sin(2 * Math.PI * 4200 * a) + 0.25 * hash(i + 7));
  }
  if (v.ground != null && t >= v.ground) {
    // the bat into the turf: a dull thud that builds and dies away over several milliseconds
    const a = t - v.ground;
    s += 0.5 * (1 - Math.exp(-a / 0.0012)) * Math.exp(-a / 0.006) * (0.65 * Math.sin(2 * Math.PI * 180 * a) + 0.35 * hash(i + 11));
  }
  if (v.pad !== null && t >= v.pad) {
    const a = t - v.pad;
    s += 0.6 * (1 - Math.exp(-a / 0.0006)) * Math.exp(-a / 0.0045) * (0.7 * Math.sin(2 * Math.PI * 350 * a) + 0.3 * hash(i + 3));
  }
  return s;
}
function drawTrace(cv: HTMLCanvasElement, ax: HTMLElement, v: EdgeTrace) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
  if (!W || !H) return;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; traceKey = ''; }
  const key = `${W}:${v.t0}:${v.t1}:${v.bat}:${v.pad}:${v.ground}:${v.faint}`;
  if (key !== traceKey) {
    // each column: the min and max of the sound over its slice of time (20 microsecond samples)
    traceKey = key;
    traceCols = new Float32Array(W * 2);
    const dt = 2e-5;
    for (let x = 0; x < W; x++) {
      const ta = v.t0 + ((v.t1 - v.t0) * x) / W, tb = v.t0 + ((v.t1 - v.t0) * (x + 1)) / W;
      let lo = Infinity, hi = -Infinity;
      for (let t = ta, i = Math.round(ta / dt); t < tb; t += dt, i++) {
        const y = sound(t, v, i);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
      traceCols[x * 2] = lo;
      traceCols[x * 2 + 1] = hi;
    }
    ax.innerHTML = '';
    for (let ms = Math.ceil(v.t0 * 200) * 5; ms <= v.t1 * 1000; ms += 5) {
      const sp = document.createElement('span');
      sp.style.left = `${((ms / 1000 - v.t0) / (v.t1 - v.t0)) * 100}%`;
      sp.textContent = ms === 0 ? '0 ms' : `${ms > 0 ? '+' : ''}${ms}`;
      ax.appendChild(sp);
    }
  }
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  const mid = H / 2, amp = H * 0.46;
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(0, Math.round(mid), W, Math.max(1, dpr * 0.5));
  for (let ms = Math.ceil(v.t0 * 200) * 5; ms <= v.t1 * 1000; ms += 5) {
    g.fillRect(Math.round(((ms / 1000 - v.t0) / (v.t1 - v.t0)) * W), 0, Math.max(1, dpr * 0.5), H);
  }
  // where the ball passed the bat without touching it
  if (v.pass !== null) {
    const x = ((v.pass - v.t0) / (v.t1 - v.t0)) * W;
    if (v.cursor >= v.pass) {
      g.fillStyle = 'rgba(255, 210, 90, 0.85)';
      for (let y = 0; y < H; y += 6 * dpr) g.fillRect(Math.round(x), y, Math.max(1, dpr), 3 * dpr);
    }
  }
  const upto = Math.min(W, Math.round(((v.cursor - v.t0) / (v.t1 - v.t0)) * W));
  g.fillStyle = '#9fe8ff';
  for (let x = 0; x < upto; x++) {
    const lo = traceCols![x * 2], hi = traceCols![x * 2 + 1];
    g.fillRect(x, mid - hi * amp, 1, Math.max(dpr * 0.75, (hi - lo) * amp));
  }
  if (upto >= 0 && upto < W) {
    g.fillStyle = '#ffffff';
    g.fillRect(upto, 0, Math.max(1, dpr), H);
  }
}
