// Ways to play: what each mode bowls, how long it lasts, how much time the umpire gets, and how it is scored.
import { ATTACK, type CaseId } from '../lib/bowling';
import type { ModeId } from '../lib/profile';

/** The decisions a ball can bring: an lbw shout, a run-out, a catch behind, a stumping, a wide, and the front
 *  foot (no ball or fair: its own decision, never mixed into an lbw). */
export type Incident = 'lbw' | 'runout' | 'caught' | 'wide' | 'stumping' | 'noball' | 'backup';
/** A match's mix of them, from a random number (0..1): mostly lbw shouts; no wides in a Test (no guideline). (The
 *  boundary catch was taken out of the game at the user's request, 22 December 2026.) */
export function pickIncident(r: number, test = false): Incident {
  if (r < 0.11) return 'runout';
  if (r < 0.16) return 'backup';
  if (r < 0.25) return 'caught';
  if (r < 0.30) return 'stumping';
  if (r < 0.36) return test ? 'lbw' : 'wide';
  if (r < 0.44) return 'noball';
  return 'lbw';
}

/** Per-ball overrides a mode can ask for (the same knobs the debug panel has). */
export interface ModeBall {
  incident?: Incident;
  kind?: 'pace' | 'spin';
  case?: CaseId;
  hand?: 1 | -1;
  edge?: 'bat' | 'pad' | 'miss' | null;
  /** A wide: past the off-side guideline, or down the leg side (otherwise either). */
  wideSide?: 'off' | 'leg';
  noBall?: boolean;
  shot?: 'defence' | 'leave' | 'back' | 'lunge';
  /** Round the wicket (true) or over (false). */
  round?: boolean;
  /** Who bowls it, by name (the daily challenge fixes everything that makes a ball). */
  bowler?: string;
}

export interface ModeDef {
  id: ModeId;
  name: string;
  /** Fixed number of balls (else endless, or until lives or time run out). */
  balls?: number;
  lives?: number;
  seconds?: number;
  /** Seconds to make the call (else from the difficulty). */
  decide?: number;
  /** The half-speed replay inside the call window. */
  replay?: boolean;
  /** Skip the long ball-tracking show: straight to the decision (time attack). */
  quick?: boolean;
  /** Seeded, so everyone gets the same balls (the daily challenge). */
  seed?: number;
  /** Run-outs now and then (1 in 6), as in a real match. */
  runouts?: boolean;
  /** Share of decisions to get right to pass (career matches). */
  pass?: number;
  /** How marginal the shouts are: 0 easy .. 1 hardest (else from the rank). */
  difficulty?: number;
  /** Test match: the day each ball is bowled on (the pitch wears). */
  day?(i: number): number;
  ball?(i: number): ModeBall;
  /** Words before a ball (the tutorial). */
  tip?(i: number): string | null;
  /** Career tier, for the summary. */
  tier?: number;
  /** Team reviews (false: club cricket, no DRS: every call stands). */
  reviews?: boolean;
  /** Umpire's call in ball tracking (else on, except on difficult): the umpire's-call drill and the tutorial. */
  umpiresCall?: boolean;
}

export interface Tier { name: string; text: string; matches: number; balls: number; pass: number; decide: number; replay: boolean; difficulty: number; reviews: boolean }
export const TIERS: Tier[] = [
  { name: 'Club cricket', text: 'Saturday league: no replays, no player reviews. One look.', matches: 2, balls: 12, pass: 0.65, decide: 3.5, replay: false, difficulty: 0.1, reviews: false },
  { name: 'Domestic', text: 'First-class cricket with replays and DRS.', matches: 3, balls: 12, pass: 0.7, decide: 3, replay: true, difficulty: 0.4, reviews: true },
  { name: 'International', text: 'Tighter calls, less time, the world watching.', matches: 3, balls: 12, pass: 0.75, decide: 2.5, replay: true, difficulty: 0.7, reviews: true },
  { name: 'The final', text: 'One match. Every ball on the big screen.', matches: 1, balls: 18, pass: 0.8, decide: 2.2, replay: true, difficulty: 1, reviews: true },
];

export function careerMode(tier: number): ModeDef {
  const t = TIERS[Math.min(tier, TIERS.length - 1)];
  return {
    id: 'career', name: `${t.name}`, balls: t.balls, decide: t.decide, replay: t.replay, pass: t.pass,
    difficulty: t.difficulty, runouts: true, tier, reviews: t.reviews,
  };
}

export const QUICK: ModeDef = { id: 'quick', name: 'Quick match', replay: true, runouts: true };
export const SURVIVAL: ModeDef = { id: 'survival', name: 'Survival', lives: 3, replay: true, runouts: true };
/** Hot Streak: how many right in a row? One wrong call ends it, unless a Streak Saver keeps it going. */
export const HOT_STREAK: ModeDef = { id: 'streak', name: 'Hot Streak', lives: 1, replay: true, runouts: true };
export const TIME_ATTACK: ModeDef = { id: 'time', name: 'Time attack', seconds: 90, replay: false, quick: true, runouts: true };

/** Same ten balls for everyone today: who bowls each over, who faces, which side, run-out or shout, all from the
 *  date; the rest of each ball comes from its own seeded stream (and the conditions are frozen at the start). */
export function dailyMode(date: string): ModeDef {
  let h = 2166136261;
  for (const c of date) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const seed = h >>> 0;
  return {
    id: 'daily', name: `Daily challenge`, balls: 10, seed, replay: true, difficulty: 0.6,
    ball: (i) => {
      const over = seeded(seed ^ (0x9e3779b9 * (Math.floor(i / 6) + 1)));
      const bw = ATTACK[Math.floor(over() * ATTACK.length)];
      const r = seeded(seed + 104729 * (i + 1));
      const incident = pickIncident(r());
      return { incident, bowler: bw.name, hand: r() < 0.3 ? -1 : 1, round: r() < (bw.kind === 'spin' ? 0.3 : 0.15) };
    },
  };
}

/** Five days, six shouts a day: the pitch cracks and turns more each day. */
export const TEST_MATCH: ModeDef = {
  id: 'test', name: 'Test match', balls: 30, replay: true, runouts: true,
  day: (i) => 1 + Math.floor(i / 6),
  ball: (i) => ({ kind: Math.random() < 0.25 + 0.12 * Math.floor(i / 6) ? 'spin' : 'pace' }),
};

export interface Drill { id: string; name: string; text: string; ball(i: number): ModeBall }
const any = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];
export const DRILLS: Drill[] = [
  { id: 'spin', name: 'Spin only', text: 'Off-spin, leg-spin, the doosra, the carrom ball', ball: () => ({ kind: 'spin', edge: null }) },
  { id: 'pace', name: 'Pace and swing', text: 'In-swing, out-swing, reverse, the wobble seam', ball: () => ({ kind: 'pace', edge: null }) },
  { id: 'edges', name: 'Inside edges', text: 'Bat first, pad first, or not at all: listen', ball: () => ({ edge: any(['bat', 'bat', 'pad', 'miss'] as const) }) },
  { id: 'noballs', name: 'Front foot', text: 'No ball or fair? Watch the heel come down on the line', ball: () => ({ incident: 'noball' }) },
  { id: 'uc', name: "Umpire's call", text: 'Clipping the stumps, half in line', ball: () => ({ case: any(['ucWickets', 'ucImpact', 'hittingEdge'] as const), edge: null }) },
  { id: 'lefties', name: 'Left-handers', text: 'Everything mirrored: off is the other side', ball: () => ({ hand: -1, edge: null }) },
  { id: 'runouts', name: 'Run-outs', text: 'Bat grounded before the bails?', ball: () => ({ incident: 'runout' }) },
  { id: 'caught', name: 'Caught behind', text: 'Thin edge or nothing? Listen as it goes past', ball: () => ({ incident: 'caught' }) },
  { id: 'stumpings', name: 'Stumpings', text: 'Back foot in the air, on the line, or back in time?', ball: () => ({ incident: 'stumping' }) },
  { id: 'backup', name: 'Backing up', text: "Off the bowler's fingers onto the stumps: a touch, and was he in?", ball: () => ({ incident: 'backup' }) },
  { id: 'wides', name: 'Wides', text: 'Past the off-side guideline, or down the leg side?', ball: () => ({ incident: 'wide' }) },
  { id: 'legwides', name: 'Down the leg side', text: 'Behind the legs: inside the leg-side line, or a wide?', ball: () => ({ incident: 'wide', wideSide: 'leg' }) },
  { id: 'bounce', name: 'Over the top', text: 'Bouncing over the stumps, or clipping the bails?', ball: () => ({ incident: 'lbw', case: any(['overTop', 'overTop', 'hittingEdge'] as const), kind: 'pace', edge: null }) },
  { id: 'full', name: 'Full tosses and yorkers', text: 'Struck on the full, on the toe', ball: () => ({ case: any(['fullToss', 'yorker'] as const), edge: null }) },
  { id: 'padup', name: 'Padding up', text: 'No shot offered: outside off can be out', ball: () => ({ shot: 'leave', edge: null }) },
  { id: 'back', name: 'Back foot', text: 'Back and across, the one that keeps low', ball: () => ({ shot: 'back', edge: null }) },
];
export function drillMode(d: Drill): ModeDef {
  return { id: 'drill', name: d.name, balls: 10, replay: true, ball: d.ball, ...(d.id === 'uc' ? { umpiresCall: true } : {}) };
}

/** Five balls that teach the law, one point each. */
const TUTORIAL: { tip: string; ball: ModeBall }[] = [
  { tip: 'Pitched in line, hit in line, going on to hit the stumps: OUT. Watch, then tap OUT before the clock runs out.',
    ball: { case: 'plumb', kind: 'pace', hand: 1, edge: null, noBall: false, shot: 'defence' } },
  { tip: 'Pitched outside leg stump? NOT OUT, however straight it goes on. Watch where it lands.',
    ball: { case: 'outsideLeg', kind: 'pace', hand: 1, edge: null, noBall: false, shot: 'defence' } },
  { tip: 'Hit outside the line of off stump while playing a shot: NOT OUT, even if it would hit.',
    ball: { case: 'impactOutside', kind: 'spin', hand: 1, edge: null, noBall: false, shot: 'defence' } },
  { tip: "Only clipping the stumps is umpire's call: your decision stands either way. Trust your eyes.",
    ball: { case: 'ucWickets', kind: 'pace', hand: 1, edge: null, noBall: false, shot: 'defence' } },
  { tip: 'Listen for the bat. Bat before pad is NOT OUT, whatever ball tracking says.',
    ball: { case: 'plumb', kind: 'spin', hand: 1, edge: 'bat', noBall: false, shot: 'defence' } },
];
export const TUTORIAL_MODE: ModeDef = {
  id: 'tutorial', name: 'Tutorial', balls: TUTORIAL.length, decide: 4, replay: true, umpiresCall: true,
  ball: (i) => ({ round: false, ...(TUTORIAL[i]?.ball ?? {}) }), tip: (i) => TUTORIAL[i]?.tip ?? null,
};

/** A seeded random stream (mulberry32). */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The player's difficulty (settings): easy is ordinary cricket, medium mostly close calls, difficult the very
 *  closest calls, the quicks at 155 km/h and more, and no umpire's call (the user's call, 22 December 2026). */
export type Level = 'easy' | 'medium' | 'difficult';
export const LEVELS: Record<Level, { name: string; text: string; k: number; decide: number }> = {
  easy: { name: 'Easy', text: 'Everyday cricket: the plumb ones and the odd close call', k: 0.1, decide: 3.5 },
  medium: { name: 'Medium', text: 'Close calls: clipping, just missing, umpire\'s call', k: 0.6, decide: 3 },
  difficult: { name: 'Difficult', text: "Millimetres in it, and no umpire's call", k: 1, decide: 2.6 },
};
/** Very close: the generator keeps only the tightest balls of each kind, and the quicks bowl 155+. */
export const veryClose = (k: number) => k >= 0.95;

/** How marginal the generator's shouts are, 0 (clear-cut) .. 1 (fine margins): weights by kind of shout. */
export function difficultyWeights(k: number): Partial<Record<CaseId, number>> {
  const v = veryClose(k);
  const fine = 0.6 + 1.6 * k + (v ? 0.8 : 0), clear = v ? 0.05 : 1.4 - 1.4 * k;
  // (difficult: no umpire's call, so none of its shouts, nor the 3 m rule's)
  return {
    ucWickets: v ? 0 : fine, ucImpact: v ? 0 : fine, longWay: v ? 0 : fine,
    hittingEdge: fine, missingLeg: fine, missingOff: fine, overTop: fine,
    plumb: clear, outsideLeg: v ? 1.5 : clear, impactOutside: v ? 1.5 : clear, pitchedOffOut: 1,
    // (difficult: these have no fine margin to them)
    fullToss: v ? 0.05 : 1, yorker: v ? 0.3 : 1, padUp: v ? 0.4 : 1,
  };
}
