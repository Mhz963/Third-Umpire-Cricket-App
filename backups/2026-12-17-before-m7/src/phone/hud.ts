// The game's HUD over the 3D view (placeholder values): rank and XP, coins, reviews, the score, this over, the
// streak, the bowler card with speed, a top-down pitch map, the call prompt with its timer and the call buttons,
// and the DRS review panels laid out like the ICC broadcast graphic.
import { Vector3 } from 'three';
import { flightAt, type Plan } from '../lib/delivery';
import type { Team } from '../lib/teams';

const ICON = {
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
export type Tone = 'out' | 'notout' | 'umpire';
export type PanelKey = 'original' | 'wickets' | 'impact' | 'pitching';
export interface FinalView {
  decision: 'out' | 'notout';
  /** What happened to the on-field call. */
  how: 'stands' | 'overturned' | 'umpire';
  /** The player's call (null: the timer ran out, so no finger went up). */
  given: 'out' | 'notout' | null;
  correct: boolean;
  xp: number;
  streak: number;
}

export interface Hud {
  el: HTMLElement;
  setVisible(v: boolean): void;
  setTeams(batting: Team, bowling: Team): void;
  setBowler(name: string, kind: string, speedKmh: number | null): void;
  setOver(balls: string[]): void;
  setStreak(n: number): void;
  setXp(level: number, title: string, frac: number): void;
  setPrompt(live: boolean, secondsLeft?: number, frac?: number): void;
  /** 'delivery': the decision panel tucks away and a bowler strip shows; 'decide': the panel comes up;
   *  'review': the DRS ball-tracking layout. */
  setPhase(p: 'delivery' | 'decide' | 'review'): void;
  appeal(): void;
  /** DRS review: light one panel of the stack (top to bottom: original decision, wickets, impact, pitching). */
  panel(key: PanelKey, value: string, tone: Tone): void;
  /** DRS review: the final decision, with what it means for the player; null hides it. */
  final(r: FinalView | null): void;
  /** DRS review: hide every panel. */
  clearReview(): void;
  /** Score line: runs/wickets, overs bowled as "17.4", and the line under it (who they play, or what the chase
   *  needs). */
  setScore(runs: number, wkts: number, overs: string, note?: string): void;
  /** DRS review: Hawk-Eye's numbers for the ball (swing, deviation, speed); null hides them. */
  setTracking(text: string | null): void;
  setBadge(text: string | null): void;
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
      <div class="rank">${ICON.shield}<b class="lvl">14</b></div>
      <div class="xp chip"><div class="lbl"><span class="title">Senior umpire</span><b class="pct">6,420 XP</b></div><div class="bar"><i></i></div></div>
      <div class="money chip">${ICON.coin}<span class="coins">2,450</span></div>
      <div class="drs chip">DRS<div class="toks"><i class="on"></i><i class="on"></i><i></i></div></div>
    </div>
    <div class="row2">
      <div class="score chip"><span class="flag"></span><span class="runs"></span><span class="ov"></span></div>
      <div class="over chip"></div>
      <div class="streak chip">${ICON.flame}<span class="n">7</span><small>STREAK</small></div>
    </div>
    <div class="strip"><div class="in chip"><span class="nm"></span><span class="ty"></span><span class="sp"><b>—</b><small>KM/H</small></span></div></div>
    <div class="appeal"><span>HOWZAT!</span></div>
    <div class="badge"><span></span></div>
    <div class="review">
      <div class="dp" data-k="original"><div class="hd">ORIGINAL DECISION</div><div class="val"></div></div>
      <div class="dp" data-k="wickets"><div class="hd">WICKETS</div><div class="val"></div></div>
      <div class="dp" data-k="impact"><div class="hd">IMPACT</div><div class="val"></div></div>
      <div class="dp" data-k="pitching"><div class="hd">PITCHING</div><div class="val"></div></div>
      <div class="trk"></div>
    </div>
    <div class="final">
      <div class="dp big"><div class="hd">FINAL DECISION</div><div class="val"></div></div>
      <div class="how"></div>
      <div class="me"><span class="verdict"></span><span class="xpgain"></span></div>
    </div>
    <div class="bottom">
      <div class="cards">
        <div class="bowler chip"><div class="nm"></div><div class="ty"></div><div class="sp"><b>—</b><span>km/h</span></div></div>
        <div class="map chip"><canvas width="164" height="244"></canvas></div>
      </div>
      <div class="prompt"><div class="ring"><svg viewBox="0 0 34 34"><circle cx="17" cy="17" r="14.5" fill="rgba(8,12,20,0.55)" stroke="rgba(255,255,255,0.18)" stroke-width="3"/><circle class="arc" cx="17" cy="17" r="14.5" fill="none" stroke="#ffd04a" stroke-width="3" stroke-linecap="round" stroke-dasharray="91.1" stroke-dashoffset="0"/></svg><b class="secs">8</b></div><span>Make your call</span></div>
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
  $('.appeal').addEventListener('animationend', (e) => (e.currentTarget as HTMLElement).classList.remove('show'));
  const score = { runs: 142, wkts: 3, overs: '17.4', note: '' };
  let vsShort = '';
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
    setTeams(bat, bowl) {
      const f = $('.score .flag');
      f.textContent = bat.short;
      f.style.background = `linear-gradient(135deg, ${bat.shirt} 0 58%, ${bat.accent} 58% 100%)`;
      f.style.color = bat.text;
      vsShort = bowl.short;
      hud.setScore(score.runs, score.wkts, score.overs, score.note || undefined);
    },
    setScore(runs, wkts, overs, note) {
      Object.assign(score, { runs, wkts, overs, note: note ?? '' });
      $('.score .runs').textContent = `${runs}/${wkts}`;
      $('.score .ov').innerHTML = `${overs} ov<br>${note ?? `v ${vsShort}`}`;
    },
    setTracking(text) {
      const e = $('.review .trk');
      e.textContent = text ?? '';
      e.classList.toggle('on', !!text);
    },
    setBowler(name, kind, speed) {
      $('.bowler .nm').textContent = name;
      $('.bowler .ty').textContent = kind;
      $('.bowler .sp b').textContent = speed == null ? '—' : speed.toFixed(1);
      $('.strip .nm').textContent = name;
      $('.strip .ty').textContent = kind;
      $('.strip .sp b').textContent = speed == null ? '—' : speed.toFixed(1);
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
    setStreak(n) { $('.streak .n').textContent = String(n); },
    setXp(level, title, frac) {
      $('.lvl').textContent = String(level);
      $('.xp .title').textContent = title;
      ($('.xp .bar i') as HTMLElement).style.width = `${Math.round(frac * 100)}%`;
    },
    setPrompt(live, secondsLeft = 8, frac = 1) {
      $('.prompt').classList.toggle('live', live);
      $('.calls').classList.toggle('off', !live);
      $('.secs').textContent = String(Math.max(0, Math.ceil(secondsLeft)));
      ($('.arc') as unknown as SVGCircleElement).style.strokeDashoffset = String(91.1 * (1 - frac));
    },
    appeal() {
      const a = $('.appeal');
      a.classList.remove('show');
      void a.offsetWidth;
      a.classList.add('show');
    },
    panel(key, value, tone) {
      const p = $(`.review .dp[data-k="${key}"]`);
      const v = p.querySelector('.val') as HTMLElement;
      v.textContent = value;
      v.className = `val ${tone}`;
      p.classList.add('on');
    },
    final(r) {
      const f = $('.final');
      el.classList.toggle('finalon', !!r);
      if (!r) { f.classList.remove('on'); return; }
      const v = $('.final .val');
      v.textContent = r.decision === 'out' ? 'OUT' : 'NOT OUT';
      v.className = `val ${r.decision}`;
      $('.final .how').textContent = r.how === 'stands' ? 'Decision stands'
        : r.how === 'overturned' ? 'Decision overturned' : "Umpire's call · decision stands";
      const verdict = $('.final .verdict');
      verdict.className = `verdict ${r.correct ? 'good' : 'bad'}`;
      verdict.textContent = r.correct ? 'Correct call' : r.given ? 'Wrong call' : 'Time up · ball wasted';
      const x = $('.final .xpgain');
      x.textContent = r.correct ? `+${r.xp} XP · streak ${r.streak}` : 'Streak lost';
      x.classList.toggle('lost', !r.correct);
      f.classList.add('on');
    },
    clearReview() {
      el.querySelectorAll('.review .dp').forEach((p) => p.classList.remove('on'));
      $('.final').classList.remove('on');
      el.classList.remove('finalon');
    },
    setBadge(text) {
      const b = $('.badge');
      b.classList.toggle('show', !!text);
      $('.badge span').textContent = text ?? '';
    },
    drawMap,
    onCall(fn) { callFns.push(fn); },
    onReplay(fn) { replayFns.push(fn); },
  };
  drawMap(null);
  return hud;
}
