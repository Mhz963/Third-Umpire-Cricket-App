// The innings around the shouts you judge: the score, the overs, who is bowling, and the ordinary balls bowled in
// between (not shown, but they move the score on). A new match, on a new pitch, starts when an innings ends.
import { ATTACK, PITCHES, type Bowler, type Pitch, type PitchId } from './bowling';

type Rnd = () => number;
export type Format = 'T20' | 'ODI';

export interface Match {
  format: Format;
  maxOvers: number;
  pitch: Pitch;
  runs: number;
  wkts: number;
  /** Legal balls bowled. */
  balls: number;
  /** Chasing: the target; batting first: null. */
  target: number | null;
  /** This over so far: '·', '1'..'6', 'W', 'wd', '1lb'. */
  over: string[];
  bowler: Bowler;
  lastBowler: Bowler | null;
  /** Set when the innings is over (all out, overs done, or the target reached). */
  result: string | null;
}

const PITCH_ODDS: Record<PitchId, number> = { flat: 3, bouncy: 2.5, green: 2, turning: 2.5 };
const BALL_ODDS: Record<Format, [string, number][]> = {
  T20: [['·', 33], ['1', 37], ['2', 9], ['3', 1], ['4', 12], ['6', 6], ['wd', 2]],
  ODI: [['·', 45], ['1', 33], ['2', 8], ['3', 1], ['4', 9], ['6', 2], ['wd', 2]],
};

function pickW<T>(rnd: Rnd, items: [T, number][]): T {
  let x = rnd() * items.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of items) if ((x -= w) <= 0) return k;
  return items[items.length - 1][0];
}

/** The bowler for the next over: spin or pace as the pitch suits, never the one who bowled the last over. */
function nextBowler(m: Pick<Match, 'pitch' | 'lastBowler'>, rnd: Rnd, kind?: 'pace' | 'spin'): Bowler {
  const k = kind ?? (rnd() < m.pitch.spinShare ? 'spin' : 'pace');
  const pool = ATTACK.filter((b) => b.kind === k && b !== m.lastBowler);
  return pool[Math.floor(rnd() * pool.length)] ?? ATTACK[0];
}

export function newMatch(rnd: Rnd = Math.random, opts: { pitch?: PitchId; format?: Format; kind?: 'pace' | 'spin' } = {}): Match {
  const format = opts.format ?? (rnd() < 0.55 ? 'T20' : 'ODI');
  const maxOvers = format === 'T20' ? 20 : 50;
  const pitch = PITCHES[opts.pitch ?? pickW(rnd, Object.entries(PITCH_ODDS) as [PitchId, number][])];
  // join somewhere in the middle of an innings
  const balls = Math.floor(maxOvers * 6 * (0.12 + 0.68 * rnd()));
  const rr = format === 'T20' ? 6.8 + 2.6 * rnd() : 4.6 + 1.8 * rnd();
  const done = balls / (maxOvers * 6);
  const wkts = Math.min(7, Math.floor(done * (1.5 + 6 * rnd())));
  const runs = Math.round((balls / 6) * rr * (1 - 0.04 * wkts));
  const chasing = rnd() < 0.5;
  const left = maxOvers * 6 - balls;
  const target = chasing ? runs + Math.max(12, Math.round((left / 6) * rr * (0.85 + 0.45 * rnd()))) : null;
  const m: Match = {
    format, maxOvers, pitch, runs, wkts, balls, target, over: [], lastBowler: null, result: null,
    bowler: ATTACK[0],
  };
  m.bowler = nextBowler(m, rnd, opts.kind);
  // the balls of this over already bowled
  for (let i = 0; i < balls % 6; i++) m.over.push(ordinary(m.format, rnd));
  return m;
}

function ordinary(format: Format, rnd: Rnd) {
  return pickW(rnd, BALL_ODDS[format]);
}

/** Record one ball. Returns true when it ended the over. */
function record(m: Match, r: string, rnd: Rnd) {
  m.over.push(r);
  if (r === 'wd') {
    m.runs += 1;
    return false;
  }
  if (r === 'W') m.wkts++;
  else if (r.endsWith('lb')) m.runs += parseInt(r, 10);
  else if (r !== '·') m.runs += parseInt(r, 10);
  m.balls++;
  if (m.wkts >= 10) m.result = `All out for ${m.runs}`;
  else if (m.target !== null && m.runs >= m.target) m.result = `Target reached with ${10 - m.wkts} wickets left`;
  else if (m.balls >= m.maxOvers * 6) {
    m.result = m.target !== null ? `Fell ${m.target - m.runs - 1 > 0 ? m.target - m.runs - 1 : 0} short` : `Innings closed on ${m.runs}/${m.wkts}`;
  }
  if (m.balls % 6 === 0) {
    m.lastBowler = m.bowler;
    m.bowler = nextBowler(m, rnd);
    return true;
  }
  return false;
}

/** The ordinary balls before the next shout (0-3 of them). Returns whether a new over (and bowler) started. */
export function playOn(m: Match, rnd: Rnd = Math.random) {
  let newOver = false;
  const n = pickW(rnd, [[0, 25], [1, 35], [2, 25], [3, 15]] as [number, number][]);
  for (let i = 0; i < n && !m.result; i++) {
    if (record(m, ordinary(m.format, rnd), rnd)) {
      newOver = true;
      m.over = [];
    }
  }
  return newOver;
}

/** The shout itself: out, or not out (a dot ball, or the batters scamper a leg bye off the pad). Returns whether
 *  it ended the over; the finished over stays on show until the next ball is staged (`startOver`). */
export function settleShout(m: Match, out: boolean, rnd: Rnd = Math.random) {
  const r = out ? 'W' : pickW(rnd, [['·', 78], ['1lb', 17], ['2lb', 5]] as [string, number][]);
  return record(m, r, rnd);
}

/** Clear a finished over off the board (call when the next ball is staged). */
export function startOver(m: Match) {
  if (m.balls % 6 === 0 && m.over.some((b) => b !== 'wd')) m.over = [];
}

export const oversText = (m: Match) => `${Math.floor(m.balls / 6)}.${m.balls % 6}`;

/** The over as the HUD shows it: the balls so far and the one about to be bowled ('?'), six slots or more. */
export function overDots(m: Match, live = true) {
  const shown = m.over.map((b) => (b.endsWith('lb') ? `${parseInt(b, 10)}` : b));
  const out = live ? [...shown, '?'] : shown;
  while (out.length < 6) out.push('');
  return out.slice(-8);
}

/** The second line under the overs: who they're playing, or what the chase needs. */
export function scoreNote(m: Match, versus: string) {
  if (m.target === null) return `v ${versus}`;
  const need = m.target - m.runs;
  const left = m.maxOvers * 6 - m.balls;
  return need > 0 ? `need ${need} off ${left}` : 'won';
}
