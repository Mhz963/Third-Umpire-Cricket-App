// The innings around the shouts you judge: the score, the overs, who is bowling and who is batting (right- or
// left-handed, swapping strike on odd runs and at the end of the over), the ordinary balls bowled in between (not
// shown, but they move the score on), the reviews each side has left, no-balls and free hits, and the moments
// that raise the stakes (a hat-trick ball, the last over of a chase, a batter in the nineties). A new match, on a
// new pitch, starts when an innings ends.
import { ATTACK, PITCHES, type Bowler, type Conditions, type Pitch, type PitchId } from './bowling';
import { VENUES, type VenueId } from './venues';
import type { Hand } from './delivery';

type Rnd = () => number;
export type Format = 'T20' | 'ODI' | 'Test';

export interface BatterState { name: string; number: number; hand: Hand; runs: number; balls: number }
export interface Figures { balls: number; runs: number; wkts: number; maidens: number; overRuns: number }

export interface Match {
  format: Format;
  /** Overs in the innings (Tests: the day's 90). */
  maxOvers: number;
  pitch: Pitch;
  /** The ground the match is played at. */
  venue: VenueId;
  runs: number;
  wkts: number;
  /** Legal balls bowled. */
  balls: number;
  /** Chasing: the target; batting first: null. */
  target: number | null;
  /** This over so far: '·', '1'..'6', 'W', 'wd', 'nb', '1lb'. */
  over: string[];
  bowler: Bowler;
  lastBowler: Bowler | null;
  /** The two at the crease: [0] is on strike. */
  batters: [BatterState, BatterState];
  /** Next in, down the batting order. */
  nextIn: number;
  partnership: { runs: number; balls: number };
  figures: Record<string, Figures>;
  /** Each bowler's last results (for a hat-trick ball). */
  lastBalls: Record<string, string[]>;
  /** Over or round the wicket to this striker. */
  round: boolean;
  /** Unsuccessful reviews each side has left this innings (Tests 3, ODIs and T20Is 2; umpire's call keeps one). */
  reviews: { batting: number; bowling: number };
  overcast: boolean;
  dew: boolean;
  /** Test matches: day 1-5. */
  day: number;
  /** Set when the innings is over (all out, overs done, or the target reached). */
  result: string | null;
}

/** The batting order, whichever team it is (fictional names; roughly a third left-handed). */
const ORDER: { name: string; number: number; hand: Hand }[] = [
  { name: 'Sharma', number: 45, hand: 1 }, { name: 'Verma', number: 18, hand: -1 }, { name: 'Khan', number: 7, hand: 1 },
  { name: 'Pereira', number: 33, hand: -1 }, { name: 'Mendis', number: 10, hand: 1 }, { name: 'Walsh', number: 22, hand: 1 },
  { name: 'Dlamini', number: 4, hand: -1 }, { name: 'Reid', number: 13, hand: 1 }, { name: 'Ito', number: 99, hand: 1 },
  { name: 'Nkosi', number: 1, hand: -1 }, { name: 'Brady', number: 6, hand: 1 },
];

const BALL_ODDS: Record<Format, [string, number][]> = {
  T20: [['·', 33], ['1', 37], ['2', 9], ['3', 1], ['4', 12], ['6', 6], ['wd', 2], ['nb', 0.6]],
  ODI: [['·', 45], ['1', 33], ['2', 8], ['3', 1], ['4', 9], ['6', 2], ['wd', 2], ['nb', 0.5]],
  Test: [['·', 64], ['1', 20], ['2', 5], ['3', 1], ['4', 9], ['6', 0.6], ['wd', 0.4], ['nb', 0.5]],
};
export const REVIEWS: Record<Format, number> = { T20: 2, ODI: 2, Test: 3 };

function pickW<T>(rnd: Rnd, items: [T, number][]): T {
  let x = rnd() * items.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of items) if ((x -= w) <= 0) return k;
  return items[items.length - 1][0];
}

/** The bowler for the next over: spin or pace as the pitch (and its wear) suits, never the one who bowled the
 *  last over. */
function nextBowler(m: Pick<Match, 'pitch' | 'lastBowler' | 'day'>, rnd: Rnd, kind?: 'pace' | 'spin'): Bowler {
  const share = Math.min(0.85, m.pitch.spinShare + 0.08 * (m.day - 1));
  const k = kind ?? (rnd() < share ? 'spin' : 'pace');
  const pool = ATTACK.filter((b) => b.kind === k && b !== m.lastBowler);
  return pool[Math.floor(rnd() * pool.length)] ?? ATTACK[0];
}

/** Over or round the wicket: off-spinners and right-arm quicks go round to left-handers more often than not,
 *  left-armers sometimes go round to right-handers. */
export function chooseSide(m: Match, rnd: Rnd = Math.random) {
  const hand = m.batters[0].hand, b = m.bowler;
  const across = (b.arm === 'R') === (hand === -1); // the bowler's arm and the batter's hand on opposite sides
  const p = b.kind === 'spin'
    ? (across ? (b.style.includes('off-break') || b.style.includes('orthodox') ? 0.75 : 0.3) : 0.07)
    : (across ? 0.45 : 0.08);
  m.round = rnd() < p;
}

export interface NewMatchOpts {
  pitch?: PitchId; format?: Format; kind?: 'pace' | 'spin'; day?: number; night?: boolean;
  /** The ground: it decides the pitch (unless one is given) and how often the day is overcast. */
  venue?: VenueId;
}

export function newMatch(rnd: Rnd = Math.random, opts: NewMatchOpts = {}): Match {
  const format = opts.format ?? (rnd() < 0.55 ? 'T20' : 'ODI');
  const maxOvers = format === 'T20' ? 20 : format === 'ODI' ? 50 : 90;
  const venue = VENUES[opts.venue ?? 'home'];
  const pitch = PITCHES[opts.pitch ?? pickW(rnd, Object.entries(venue.pitches) as [PitchId, number][])];
  // join somewhere in the middle of an innings
  const balls = Math.floor(maxOvers * 6 * (0.12 + 0.68 * rnd()));
  const rr = format === 'T20' ? 6.8 + 2.6 * rnd() : format === 'ODI' ? 4.6 + 1.8 * rnd() : 2.8 + 1.0 * rnd();
  const done = balls / (maxOvers * 6);
  const wkts = Math.min(7, Math.floor(done * (1.5 + 6 * rnd())));
  const runs = Math.round((balls / 6) * rr * (1 - 0.04 * wkts));
  const chasing = format !== 'Test' && rnd() < 0.5;
  const left = maxOvers * 6 - balls;
  const target = chasing ? runs + Math.max(12, Math.round((left / 6) * rr * (0.85 + 0.45 * rnd()))) : null;
  const bat = (i: number, r: number): BatterState => ({ ...ORDER[i], runs: r, balls: Math.round(r * (0.8 + 0.6 * rnd())) + 2 });
  // sometimes a batter is in the nineties, to raise the stakes
  const nineties = rnd() < 0.08;
  const m: Match = {
    format, maxOvers, pitch, venue: venue.id, runs, wkts, balls, target, over: [], lastBowler: null, result: null,
    bowler: ATTACK[0],
    batters: [bat(wkts, nineties ? 90 + Math.floor(rnd() * 10) : Math.floor(rnd() * Math.min(70, runs * 0.5))), bat(wkts + 1, Math.floor(rnd() * 25))],
    nextIn: wkts + 2,
    partnership: { runs: Math.floor(rnd() * 40), balls: 0 },
    figures: {}, lastBalls: {}, round: false,
    reviews: { batting: REVIEWS[format], bowling: REVIEWS[format] },
    overcast: rnd() < (venue.overcast ?? (format === 'Test' ? 0.35 : 0.22)),
    dew: !!opts.night && chasing && rnd() < 0.7,
    day: format === 'Test' ? (opts.day ?? 1) : 1,
  };
  m.partnership.balls = Math.round(m.partnership.runs * 1.1) + 3;
  // reviews already used by this stage of the innings
  if (rnd() < done) m.reviews.batting = Math.max(0, m.reviews.batting - 1);
  if (rnd() < done) m.reviews.bowling = Math.max(0, m.reviews.bowling - 1);
  m.bowler = nextBowler(m, rnd, opts.kind);
  // the bowlers' figures so far: about even shares of the overs bowled
  const overs = Math.floor(balls / 6);
  for (const b of ATTACK) m.figures[b.name] = { balls: 0, runs: 0, wkts: 0, maidens: 0, overRuns: 0 };
  for (let o = 0; o < overs; o++) {
    const f = m.figures[ATTACK[Math.floor(rnd() * ATTACK.length)].name];
    f.balls += 6;
    f.runs += Math.round(rr * (0.5 + rnd()));
  }
  for (let w = 0; w < wkts; w++) m.figures[ATTACK[Math.floor(rnd() * ATTACK.length)].name].wkts++;
  // the balls of this over already bowled
  m.balls -= balls % 6;
  for (let i = 0; i < balls % 6; i++) record(m, ordinary(m.format, rnd), rnd, true);
  chooseSide(m, rnd);
  return m;
}

function ordinary(format: Format, rnd: Rnd) {
  return pickW(rnd, BALL_ODDS[format]);
}

/** Record one ball. Returns true when it ended the over. `replay`: rebuilding the over at the start of a match (its
 *  runs are already in the score). */
function record(m: Match, r: string, rnd: Rnd, replay = false) {
  m.over.push(r);
  const fig = (m.figures[m.bowler.name] ??= { balls: 0, runs: 0, wkts: 0, maidens: 0, overRuns: 0 });
  const last = (m.lastBalls[m.bowler.name] ??= []);
  const striker = m.batters[0];
  if (r === 'wd' || r === 'nb') {
    // one run and the ball again (no free hit after a no-ball: the user's call, 22 December 2026)
    if (!replay) {
      m.runs += 1;
      fig.runs += 1;
      fig.overRuns += 1;
      m.partnership.runs += 1;
    }
    if (r === 'nb') striker.balls += 1;
    return false;
  }
  const legBye = r.endsWith('lb');
  const n = r === '·' || r === 'W' ? 0 : parseInt(r, 10);
  if (!replay) {
    m.runs += n;
    m.partnership.runs += n;
    if (!legBye) {
      fig.runs += n;
      fig.overRuns += n;
      striker.runs += n;
    }
  }
  striker.balls += 1;
  m.partnership.balls += 1;
  m.balls++;
  fig.balls++;
  last.push(r === 'W' ? 'W' : '·');
  if (last.length > 2) last.shift();
  if (r === 'W') {
    m.wkts++;
    fig.wkts++;
    // the new batter takes strike
    const next = ORDER[Math.min(m.nextIn, ORDER.length - 1)];
    m.nextIn++;
    m.batters[0] = { ...next, runs: 0, balls: 0 };
    m.partnership = { runs: 0, balls: 0 };
    chooseSide(m, rnd);
  } else if (n % 2 === 1) swapStrike(m, rnd);
  if (m.wkts >= 10) m.result = `All out for ${m.runs}`;
  else if (m.target !== null && m.runs >= m.target) m.result = `Target reached with ${10 - m.wkts} wickets left`;
  else if (m.balls >= m.maxOvers * 6) {
    m.result = m.format === 'Test' ? `Stumps on day ${m.day}: ${m.runs}/${m.wkts}`
      : m.target !== null ? `Fell ${m.target - m.runs - 1 > 0 ? m.target - m.runs - 1 : 0} short` : `Innings closed on ${m.runs}/${m.wkts}`;
  }
  if (m.balls % 6 === 0) {
    if (fig.overRuns === 0) fig.maidens++;
    fig.overRuns = 0;
    m.lastBowler = m.bowler;
    m.bowler = nextBowler(m, rnd);
    swapStrike(m, rnd);
    return true;
  }
  return false;
}

function swapStrike(m: Match, rnd: Rnd) {
  m.batters = [m.batters[1], m.batters[0]];
  chooseSide(m, rnd);
}

/** The ordinary balls before the next shout (0-3 of them; none after a wicket now and then, so a hat-trick ball
 *  can come up, and none after a no-ball, so the free hit is the next shout). Returns whether a new over (and
 *  bowler) started. */
export function playOn(m: Match, rnd: Rnd = Math.random) {
  let newOver = false;
  const last = m.over[m.over.length - 1];
  const n = last === 'W' && rnd() < 0.5 ? 0 : pickW(rnd, [[0, 25], [1, 35], [2, 25], [3, 15]] as [number, number][]);
  for (let i = 0; i < n && !m.result; i++) {
    if (record(m, ordinary(m.format, rnd), rnd)) {
      newOver = true;
      m.over = [];
    }
  }
  return newOver;
}

/** How the shout ended: out; a no-ball (the batter is never out LBW off one); or not out (a dot ball, or the
 *  batters scamper a leg bye off the pad). Returns whether it ended the over; the finished over stays on show until
 *  the next ball is staged (`startOver`). */
/** The ball's result in the book: a wicket, a no-ball, a wide, a dot ball (taken by the keeper), or not out to a pad
 *  shout (a dot or the leg byes run). */
export function settleShout(m: Match, out: boolean | 'noball' | 'wide' | 'dot' | 'six', rnd: Rnd = Math.random) {
  const r = out === 'noball' ? 'nb' : out === 'wide' ? 'wd' : out === 'dot' ? '·' : out === 'six' ? '6' : out ? 'W'
    : pickW(rnd, [['·', 78], ['1lb', 17], ['2lb', 5]] as [string, number][]);
  return record(m, r, rnd);
}

/** Clear a finished over off the board (call when the next ball is staged). */
export function startOver(m: Match) {
  if (m.balls % 6 === 0 && m.over.some((b) => b !== 'wd' && b !== 'nb')) m.over = [];
}

export const oversText = (m: Match) => `${Math.floor(m.balls / 6)}.${m.balls % 6}`;

/** The over as the HUD shows it: the balls so far and the one about to be bowled ('?'), six slots or more. */
export function overDots(m: Match, live = true) {
  const shown = m.over.map((b) => (b.endsWith('lb') ? `${parseInt(b, 10)}` : b));
  const out = live ? [...shown, '?'] : shown;
  while (out.length < 6) out.push('');
  return out.slice(-8);
}

/** The second line under the overs: who they're playing, what the chase needs, or the day of a Test. */
export function scoreNote(m: Match, versus: string) {
  if (m.format === 'Test') return `Day ${m.day} v ${versus}`;
  if (m.target === null) return `v ${versus}`;
  const need = m.target - m.runs;
  const left = m.maxOvers * 6 - m.balls;
  return need > 0 ? `need ${need} off ${left}` : 'won';
}

/** What's riding on the next ball, if anything special: a hat-trick ball, the last over of a chase, a batter in
 *  the nineties. Pressure balls are worth double. */
export function pressure(m: Match): string | null {
  const last = m.lastBalls[m.bowler.name] ?? [];
  if (last.length >= 2 && last.every((r) => r === 'W')) return 'Hat-trick ball';
  const s = m.batters[0];
  if (s.runs >= 90 && s.runs < 100) return `${s.name} on ${s.runs}`;
  if (m.target !== null && m.maxOvers * 6 - m.balls <= 6 && m.target - m.runs > 0) return 'Last over of the chase';
  return null;
}

/** The ball's age and the day's conditions, for the generator. */
export function conditions(m: Match): Conditions {
  const overs = m.balls / 6;
  const oldBall = m.format === 'Test' ? overs % 80 >= 40 : m.format === 'ODI' ? overs >= 34 : overs >= 15;
  return { pitch: m.pitch, oldBall, overcast: m.overcast, dew: m.dew, wear: m.format === 'Test' ? (m.day - 1) / 4 : 0 };
}

/** Bowling figures as a scorecard shows them: 3.2-0-24-2. */
export function figuresText(f: Figures | undefined) {
  if (!f) return '0-0-0-0';
  return `${Math.floor(f.balls / 6)}${f.balls % 6 ? `.${f.balls % 6}` : ''}-${f.maidens}-${f.runs}-${f.wkts}`;
}

/** The required run rate in a chase (null when not chasing or done). */
export function requiredRate(m: Match) {
  if (m.target === null || m.format === 'Test') return null;
  const left = m.maxOvers * 6 - m.balls, need = m.target - m.runs;
  return left > 0 && need > 0 ? (need * 6) / left : null;
}
