// The player's umpiring career, kept on the phone (localStorage): XP and rank, coins, accuracy by kind of
// decision, badges, best scores per mode, career progress, what they own, and their settings.

import type { VenueId } from './venues';

export interface Rank { name: string; xp: number }
/** The ladder: XP needed for each rank. */
export const RANKS: Rank[] = [
  // a 12-ball match played well is worth about 2,000 XP: League after two, Legend after about 70
  { name: 'Club umpire', xp: 0 },
  { name: 'League umpire', xp: 3000 },
  { name: 'Regional umpire', xp: 7500 },
  { name: 'Domestic umpire', xp: 15000 },
  { name: 'Senior umpire', xp: 25000 },
  { name: 'First-class umpire', xp: 40000 },
  { name: 'International umpire', xp: 62000 },
  { name: 'Elite panel', xp: 95000 },
  { name: 'Legend', xp: 140000 },
];

// ---------------------------------------------------------------------------------------------- points and levels
/** Everyone starts on 1,000 points at level 1; right calls add points, wrong ones take them away, and the level
 *  follows the points, down as well as up (the user's call). */
export const START_POINTS = 1000;
export const MAX_LEVEL = 100;
/** Points needed for a level: 1,000 for level 1, 1,052 for level 2 ... 30,452 for level 100. */
export const pointsFor = (level: number) => Math.round(START_POINTS + 50 * (level - 1) + 2.5 * (level - 1) ** 2);
/** The title that goes with a band of levels. */
const TITLES: [number, string][] = [
  [90, 'Legend'], [75, 'Elite panel umpire'], [60, 'International umpire'], [50, 'First-class umpire'],
  [40, 'Senior umpire'], [30, 'Domestic umpire'], [20, 'Regional umpire'], [10, 'League umpire'], [1, 'Club umpire'],
];
export const titleFor = (level: number) => TITLES.find(([l]) => level >= l)![1];
export function umpireLevel(points: number) {
  let level = 1;
  while (level < MAX_LEVEL && points >= pointsFor(level + 1)) level++;
  const at = pointsFor(level), next = level < MAX_LEVEL ? pointsFor(level + 1) : null;
  return { level, title: titleFor(level), next, frac: next ? Math.max(0, Math.min(1, (points - at) / (next - at))) : 1 };
}
/** Points for one call, by difficulty: more for a right call on the harder levels (and five more for a close
 *  one), and less taken off for a wrong one there. */
export const CALL_POINTS = {
  easy: { right: 10, wrong: 15 },
  medium: { right: 15, wrong: 12 },
  difficult: { right: 25, wrong: 10 },
} as const;

export type ModeId = 'quick' | 'career' | 'daily' | 'survival' | 'time' | 'test' | 'drill' | 'tutorial' | 'streak';

// ---------------------------------------------------------------------------------------------- boosts
export type BoostId = 'saver' | 'time' | 'double';
export interface BoostDef { id: BoostId; name: string; text: string; coins: number; balls?: number }
/** Boosts: bought with coins (or in packs, below), used when wanted. */
export const BOOSTS: BoostDef[] = [
  { id: 'saver', name: 'Streak Saver', text: 'A wrong call doesn\'t end your streak: play on from where you were', coins: 300 },
  { id: 'time', name: 'Extra Time', text: 'Two more seconds to make each call, for 10 balls', coins: 150, balls: 10 },
  { id: 'double', name: 'Double Points', text: 'Twice the points for right calls, for 10 balls', coins: 250, balls: 10 },
];
/** For real money: coins and boost bundles. This demo charges nothing (a purchase is marked as a demo); Google
 *  Play Billing goes in with the store listing. */
export interface Pack { id: string; name: string; text: string; price: string; coins?: number; boosts?: Partial<Record<BoostId, number>>; tag?: string }
export const PACKS: Pack[] = [
  { id: 'savers3', name: '3 Streak Savers', text: 'Keep a streak alive three times', price: '$0.99', boosts: { saver: 3 } },
  { id: 'starter', name: 'Starter bundle', text: '1 of each boost and 1,000 coins', price: '$1.99', coins: 1000, boosts: { saver: 1, time: 1, double: 1 }, tag: 'Popular' },
  { id: 'coins5000', name: '5,000 coins', text: 'Boosts and grounds', price: '$4.99', coins: 5000, tag: 'Best value' },
];

/** A decision's kind, for the accuracy table. */
export type Kind = string;

export interface Profile {
  /** Umpire points (start 1,000; never below 0): the level follows them. */
  points: number;
  /** The most points ever held. */
  peak: number;
  /** Boosts owned, and the balls left on the ones running. */
  boosts: Record<BoostId, number>;
  active: { time: number; double: number };
  xp: number;
  coins: number;
  /** Right and total decisions by kind (the shout's case, 'edge', 'noball', 'freehit', 'runout'). */
  stats: Record<Kind, { right: number; total: number }>;
  badges: string[];
  best: { survival: number; time: number; streak: number; hot: number; daily: Record<string, number> };
  counts: { decisions: number; daily: number; matches: number; leftHanders: number; spin: number; umpiresCall: number };
  /** Career: the tier reached (0 club .. 3 final), matches passed in it, and whether the final is won. */
  career: { tier: number; passed: number; champion: boolean };
  owned: string[];
  ground: string;
  /** This week's XP (the weekly ladder), keyed by ISO week. */
  week: { id: string; xp: number; best: number };
  settings: {
    volume: number; vibrate: boolean; colourBlind: boolean; leftHanded: boolean; difficulty: 'easy' | 'medium' | 'difficult';
    /** Quick matches: T20 or ODI at random ('mixed'), or always one format (a Test: whites and the red ball). */
    format: 'mixed' | 'T20' | 'ODI' | 'Test';
    /** The ground games are played at: one at random ('auto'), or always one (its pitch comes with it). */
    venue: 'auto' | VenueId;
    /** The app's colours: light, dark, or 'auto' (follows the phone's light or dark mode). */
    theme: 'auto' | 'light' | 'dark';
    /** The two sides (team ids): picked before the first game of each visit, or in Settings. Their kits dress the
     *  players and their colours the app. */
    batting: string;
    bowling: string;
  };
  tutorialDone: boolean;
}

const KEY = 'uc.profile.v1';

function fresh(): Profile {
  return {
    points: START_POINTS, peak: START_POINTS, xp: 0, coins: 250, stats: {}, badges: [],
    boosts: { saver: 1, time: 1, double: 1 }, active: { time: 0, double: 0 },
    best: { survival: 0, time: 0, streak: 0, hot: 0, daily: {} },
    counts: { decisions: 0, daily: 0, matches: 0, leftHanders: 0, spin: 0, umpiresCall: 0 },
    career: { tier: 0, passed: 0, champion: false },
    owned: ['day'], ground: 'day',
    week: { id: isoWeek(new Date()), xp: 0, best: 0 },
    settings: {
      volume: 0.8, vibrate: true, colourBlind: false, leftHanded: false, difficulty: 'easy', format: 'mixed', venue: 'auto', theme: 'auto',
      batting: 'PAK', bowling: 'IND',
    },
    tutorialDone: false,
  };
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = { ...fresh(), ...JSON.parse(raw) } as Profile;
      p.settings = { ...fresh().settings, ...p.settings };
      p.best = { ...fresh().best, ...p.best };
      p.counts = { ...fresh().counts, ...p.counts };
      p.career = { ...fresh().career, ...p.career };
      p.boosts = { ...fresh().boosts, ...p.boosts };
      p.active = { ...fresh().active, ...p.active };
      const wk = isoWeek(new Date());
      if (p.week.id !== wk) p.week = { id: wk, xp: 0, best: Math.max(p.week.best, p.week.xp) };
      return p;
    }
  } catch { /* a broken save starts over */ }
  return fresh();
}
export function saveProfile(p: Profile) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage full or blocked: play on */ }
}
export function resetProfile() {
  localStorage.removeItem(KEY);
  return fresh();
}

export function rankOf(xp: number) {
  let i = 0;
  while (i + 1 < RANKS.length && xp >= RANKS[i + 1].xp) i++;
  const next = RANKS[i + 1];
  const frac = next ? (xp - RANKS[i].xp) / (next.xp - RANKS[i].xp) : 1;
  return { index: i, level: i + 1, name: RANKS[i].name, next, frac };
}

/** ISO week id, e.g. 2026-W51 (the weekly ladder resets on Monday). */
export function isoWeek(d: Date) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
export const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------------------------------------- badges
export interface Badge { id: string; name: string; text: string; test(p: Profile, last?: Outcome): boolean }
/** One settled decision, as the badges see it. */
export interface Outcome {
  kind: Kind; correct: boolean; void?: boolean; umpiresCall: boolean; leftHander: boolean; spin: boolean;
  noShot: boolean; distance: boolean; edgeBat: boolean; pressure: boolean; streak: number; mode: ModeId;
}
const right = (p: Profile, k: Kind) => p.stats[k]?.right ?? 0;
export const BADGES: Badge[] = [
  { id: 'first', name: 'First call', text: 'Make your first decision', test: (p) => p.counts.decisions >= 1 },
  { id: 'streak10', name: 'In the zone', text: '10 right in a row', test: (p) => p.best.streak >= 10 },
  { id: 'streak25', name: 'Unflappable', text: '25 right in a row', test: (p) => p.best.streak >= 25 },
  { id: 'uc10', name: "Umpire's call", text: "10 umpire's-call decisions upheld", test: (p) => p.counts.umpiresCall >= 10 },
  { id: 'ears', name: 'Sharp ears', text: 'Not out to 5 inside edges, bat first', test: (p) => right(p, 'edge') >= 5 },
  { id: 'freehit', name: 'Read the rules', text: 'Not out on 3 free hits', test: (p) => right(p, 'freehit') >= 3 },
  { id: 'runout10', name: 'Square on', text: '10 run-outs called right', test: (p) => right(p, 'runout') >= 10 },
  { id: 'feather', name: 'Feather', text: '10 caught-behind calls right', test: (p) => right(p, 'caught') >= 10 },
  { id: 'quickhands', name: 'Quick hands', text: '5 stumpings called right', test: (p) => right(p, 'stumping') >= 5 },
  { id: 'tramlines', name: 'Tramlines', text: '10 wides called right', test: (p) => right(p, 'wide') >= 10 },
  { id: 'lefty', name: 'Both sides', text: 'Right 20 times to left-handers', test: (p) => p.counts.leftHanders >= 20 },
  { id: 'spin', name: 'Spin reader', text: 'Right 30 times against spin', test: (p) => p.counts.spin >= 30 },
  { id: 'noshot', name: 'No shot, no mercy', text: 'Give one out padding up outside off', test: (_p, o) => !!o && o.noShot && o.correct },
  { id: 'threem', name: 'Three metres', text: 'Get a 3 m-rule decision right', test: (_p, o) => !!o && o.distance && o.correct },
  { id: 'pressure', name: 'Nerves of steel', text: 'Right on a pressure ball', test: (_p, o) => !!o && o.pressure && o.correct },
  { id: 'daily5', name: 'Regular', text: 'Play 5 daily challenges', test: (p) => p.counts.daily >= 5 },
  { id: 'survive20', name: 'Survivor', text: 'Last 20 balls in survival', test: (p) => p.best.survival >= 20 },
  { id: 'time15', name: 'Quick finger', text: '15 right in a time attack', test: (p) => p.best.time >= 15 },
  { id: 'domestic', name: 'Domestic circuit', text: 'Reach domestic cricket in the career', test: (p) => p.career.tier >= 1 },
  { id: 'intl', name: 'International', text: 'Reach international cricket', test: (p) => p.career.tier >= 2 },
  { id: 'final', name: 'The final', text: 'Stand in the final', test: (p) => p.career.tier >= 3 },
  { id: 'champion', name: 'Umpire of the year', text: 'Win the career', test: (p) => p.career.champion },
];

/** Book one decision: stats, counts, streak, points (`xp`: + or -) and coins; returns any badges newly earned. */
export function record(p: Profile, o: Outcome, xp: number, coins: number): Badge[] {
  if (!o.void) {
    const s = (p.stats[o.kind] ??= { right: 0, total: 0 });
    s.total++;
    if (o.correct) s.right++;
    p.counts.decisions++;
    if (o.correct && o.leftHander) p.counts.leftHanders++;
    if (o.correct && o.spin) p.counts.spin++;
    if (o.correct && o.umpiresCall) p.counts.umpiresCall++;
    p.best.streak = Math.max(p.best.streak, o.streak);
  }
  p.points = Math.max(0, p.points + xp);
  p.peak = Math.max(p.peak, p.points);
  if (xp > 0) p.xp += xp;
  p.coins += coins;
  p.week.xp += xp;
  return checkBadges(p, o);
}
export function checkBadges(p: Profile, o?: Outcome) {
  const got: Badge[] = [];
  for (const b of BADGES) {
    if (p.badges.includes(b.id)) continue;
    if (b.test(p, o)) {
      p.badges.push(b.id);
      p.coins += 50;
      got.push(b);
    }
  }
  return got;
}

/** Labels for the accuracy table. */
export const KIND_NAME: Record<string, string> = {
  plumb: 'Plumb', hittingEdge: 'Just hitting', ucWickets: "Umpire's call (wickets)", ucImpact: "Umpire's call (impact)",
  pitchedOffOut: 'Pitched outside off', outsideLeg: 'Pitched outside leg', impactOutside: 'Struck outside off',
  missingLeg: 'Missing leg', missingOff: 'Missing off', overTop: 'Over the top', fullToss: 'Full toss',
  yorker: 'Yorker', longWay: '3 m rule', padUp: 'No shot offered', edge: 'Inside edge', noball: 'No ball', frontfoot: 'Front foot', boundary: 'Boundary catch', backup: 'Backing up',
  freehit: 'Free hit', runout: 'Run-out', caught: 'Caught behind', stumping: 'Stumping', wide: 'Wide', other: 'Other',
};

// ---------------------------------------------------------------------------------------------- shop
export interface Item { id: string; name: string; text: string; price: number }
/** Grounds and conditions the coins buy (the day stadium comes free). */
export const SHOP: Item[] = [
  { id: 'day', name: 'Day stadium', text: 'Sunny afternoon, full house', price: 0 },
  { id: 'overcast', name: 'Overcast', text: 'Grey skies: the ball swings more', price: 400 },
  { id: 'dusk', name: 'Golden hour', text: 'Long shadows, low sun', price: 600 },
  { id: 'night', name: 'Under lights', text: 'Day-night: floodlights and dew', price: 900 },
  // (a club ground — village green, trees, a pavilion — waits on modelled trees and a pavilion: not sold until then)
];
