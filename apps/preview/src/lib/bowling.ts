// Bowling: the pitches, the bowling attack, what each kind of delivery does, and a generator that stages LBW shouts
// of every kind (plumb, umpire's call, pitched outside leg, missing leg ...) out of those ingredients.
//
// The generator works backwards from the outcome, the way a scenario designer would: pick the kind of shout, then
// try deliveries (pace, swing or turn, where the bowler is on the crease, where the batter's pad is) until ball
// tracking reads that outcome. Every try is a full flight solve, so what it stages is exactly what will be bowled.
import * as THREE from 'three';
import { solveFlight, BAIL_TOP, STUMP_HALF, type FlightSpec, type DrsRead, type RigGeometry, type Flight, type Hand } from './delivery';
import { BALL_R } from './ball';
import { FIELD } from './field';

// ---------------------------------------------------------------------------------------------- pitches
export type PitchId = 'flat' | 'bouncy' | 'green' | 'turning' | 'slow';
export interface PitchLook {
  /** Multiplies the soil's colour. */
  tint: [number, number, number];
  /** Live grass left on the strip (0..1), dry dusty patches, cracks, and the surface's roughness. */
  grass: number;
  dry: number;
  cracks: number;
  rough: number;
}
export interface Pitch {
  id: PitchId;
  name: string;
  /** Vertical restitution (bounce) and the horizontal speed a ball keeps off the surface (pace). */
  e: number;
  keep: number;
  /** How much the conditions help swing, seam movement and turn (1 = average). */
  swing: number;
  seam: number;
  turn: number;
  /** Variable bounce: the chance a ball keeps low. */
  lowChance: number;
  /** Share of overs bowled by spinners. */
  spinShare: number;
  /** How often shouts are balls bouncing over the stumps, against an average pitch (1). */
  overTop: number;
  look: PitchLook;
}
export const PITCHES: Record<PitchId, Pitch> = {
  flat: {
    id: 'flat', name: 'Flat deck', e: 0.52, keep: 0.86, swing: 0.8, seam: 0.5, turn: 1.0, lowChance: 0, spinShare: 0.35, overTop: 1,
    look: { tint: [1, 1, 1], grass: 0.05, dry: 0.15, cracks: 0.05, rough: 0.72 },
  },
  bouncy: {
    id: 'bouncy', name: 'Fast & bouncy', e: 0.61, keep: 0.9, swing: 1.0, seam: 0.8, turn: 0.55, lowChance: 0, spinShare: 0.15, overTop: 1.7,
    look: { tint: [1.12, 1.05, 0.9], grass: 0.12, dry: 0.05, cracks: 0.75, rough: 0.6 },
  },
  green: {
    id: 'green', name: 'Green seamer', e: 0.55, keep: 0.87, swing: 1.35, seam: 1.5, turn: 0.6, lowChance: 0, spinShare: 0.1, overTop: 1.2,
    look: { tint: [0.96, 1.0, 0.88], grass: 0.8, dry: 0, cracks: 0, rough: 0.7 },
  },
  turning: {
    id: 'turning', name: 'Dry turner', e: 0.45, keep: 0.8, swing: 0.7, seam: 0.5, turn: 1.75, lowChance: 0.22, spinShare: 0.65, overTop: 0.3,
    look: { tint: [1.14, 1.05, 0.86], grass: 0, dry: 1, cracks: 0.4, rough: 0.88 },
  },
  // a baked, slow desert surface (Sharjah): the ball dies off it, keeps low more often than not and grips for spin
  slow: {
    id: 'slow', name: 'Slow & low', e: 0.42, keep: 0.78, swing: 0.6, seam: 0.4, turn: 1.35, lowChance: 0.3, spinShare: 0.5, overTop: 0.15,
    look: { tint: [1.17, 1.09, 0.9], grass: 0, dry: 0.75, cracks: 0.18, rough: 0.9 },
  },
};

// ---------------------------------------------------------------------------------------------- the attack
export type BowlerKind = 'pace' | 'spin';
export type Arm = 'R' | 'L';
export type Variation =
  | 'inswing' | 'outswing' | 'seam' | 'slower' | 'reverse' | 'wobble'
  | 'offbreak' | 'legbreak' | 'googly' | 'armball' | 'doosra' | 'carrom' | 'topspin' | 'flipper' | 'slider';
export const VARIATION_NAME: Record<Variation, string> = {
  inswing: 'Inswinger', outswing: 'Outswinger', seam: 'Seam up', slower: 'Slower ball', reverse: 'Reverse swing',
  wobble: 'Wobble seam',
  offbreak: 'Off-break', legbreak: 'Leg-break', googly: 'Googly', armball: 'Arm ball', doosra: 'Doosra',
  carrom: 'Carrom ball', topspin: 'Top-spinner', flipper: 'Flipper', slider: 'Slider',
};
/** What a delivery is called from this bowler: a left-armer's finger spin is slow left-arm; from a left-arm
 *  wrist-spinner the leg-break is wrist-spin and the googly the wrong'un. */
export function variationName(v: Variation, b: Pick<Bowler, 'arm'>) {
  if (b.arm === 'L') {
    if (v === 'offbreak') return 'Slow left-arm';
    if (v === 'legbreak') return 'Wrist-spin';
    if (v === 'googly') return "Wrong'un";
  }
  return VARIATION_NAME[v];
}
export interface Bowler {
  name: string;
  number: number;
  kind: BowlerKind;
  arm: Arm;
  style: string;
  /** Pace range of the stock ball, km/h. */
  pace: [number, number];
  /** The variations he bowls, weighted (reverse swing only once the ball is old). */
  mix: Partial<Record<Variation, number>>;
}
/** The attack: four quicks (one left-armer) and five spinners (off-break, a mystery spinner, leg-break, slow
 *  left-arm and left-arm wrist-spin). */
export const ATTACK: Bowler[] = [
  { name: 'J. Whitlock', number: 38, kind: 'pace', arm: 'R', style: 'Right-arm fast', pace: [138, 149], mix: { outswing: 4, inswing: 2, seam: 2, slower: 1, wobble: 1, reverse: 2 } },
  { name: 'D. Okonkwo', number: 21, kind: 'pace', arm: 'R', style: 'Right-arm fast-medium', pace: [128, 139], mix: { inswing: 4, outswing: 2, seam: 3, slower: 1.5, wobble: 1.5, reverse: 2 } },
  { name: 'R. Hallam', number: 9, kind: 'pace', arm: 'R', style: 'Right-arm fast', pace: [141, 152], mix: { seam: 3, outswing: 2, inswing: 2, slower: 2, reverse: 3 } },
  { name: 'A. Ferreira', number: 64, kind: 'pace', arm: 'L', style: 'Left-arm fast-medium', pace: [131, 142], mix: { inswing: 3, outswing: 3, seam: 2, slower: 1.5, wobble: 1, reverse: 2 } },
  { name: 'T. Varga', number: 11, kind: 'spin', arm: 'R', style: 'Right-arm off-break', pace: [82, 92], mix: { offbreak: 6, armball: 2 } },
  { name: 'P. Rathnayake', number: 27, kind: 'spin', arm: 'R', style: 'Right-arm mystery spin', pace: [84, 94], mix: { offbreak: 3, carrom: 3, doosra: 2, armball: 1 } },
  { name: 'K. Bellamy', number: 17, kind: 'spin', arm: 'R', style: 'Right-arm leg-break', pace: [76, 86], mix: { legbreak: 5, googly: 2, topspin: 1.5, flipper: 1, slider: 1 } },
  { name: 'S. Lindqvist', number: 3, kind: 'spin', arm: 'L', style: 'Slow left-arm orthodox', pace: [80, 90], mix: { offbreak: 6, armball: 2 } },
  { name: 'N. Okafor', number: 8, kind: 'spin', arm: 'L', style: 'Left-arm wrist-spin', pace: [74, 84], mix: { legbreak: 5, googly: 2, topspin: 1 } },
];

/** What the day brings on top of the pitch. */
export interface Conditions {
  pitch: Pitch;
  /** The ball is old and scuffed enough to reverse. */
  oldBall?: boolean;
  /** Cloud cover: the ball swings more. */
  overcast?: boolean;
  /** Dew: a wet ball skids on instead of gripping. */
  dew?: boolean;
  /** Pitch wear, 0 (day 1) to 1 (day 5): more turn, more variable bounce, the odd ball keeping low. */
  wear?: number;
}

type Rnd = () => number;
const range = (rnd: Rnd, a: number, b: number) => a + (b - a) * rnd();
function pick<K extends string>(rnd: Rnd, weights: Partial<Record<K, number>>): K {
  const e = (Object.entries(weights) as [K, number][]).filter(([, w]) => w > 0);
  let x = rnd() * e.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of e) if ((x -= w) <= 0) return k;
  return e[e.length - 1][0];
}

/** What a delivery of this kind does, with this bowler, in these conditions, to this batter. World sideways (+X is
 *  a right-hander's leg side): swing is chosen relative to the batter, while turn, drift and cut come from the
 *  action, so they mirror for a left-armer. */
export function sampleFlight(v: Variation, b: Bowler, c: Conditions, rnd: Rnd = Math.random, hand: Hand = 1): FlightSpec & { low: boolean } {
  const pitch = c.pitch;
  const wear = c.wear ?? 0;
  const swingK = pitch.swing * (c.overcast ? 1.35 : 1);
  const turnK = pitch.turn * (1 + 0.6 * wear) * (c.dew ? 0.55 : 1);
  let speed = range(rnd, b.pace[0], b.pace[1]);
  let swing = 0, dip = 0, dev = 0, late = 0, eK = 1, keepK = 0;
  const seam = () => (rnd() - 0.5) * 1.6 * pitch.seam; // a little off the seam either way
  switch (v) {
    case 'inswing': swing = range(rnd, 2.0, 5.0) * swingK; dev = seam(); break;
    case 'outswing': swing = -range(rnd, 2.0, 5.0) * swingK; dev = seam(); break;
    // the old ball bends late, most often in towards the toes
    case 'reverse': swing = (rnd() < 0.65 ? 1 : -1) * range(rnd, 3.0, 6.0); late = range(rnd, 0.65, 0.85); dev = seam() * 0.5; break;
    case 'seam': swing = range(rnd, -0.8, 0.8); dev = (rnd() < 0.5 ? -1 : 1) * range(rnd, 0.6, 1.7) * pitch.seam; break;
    // the scrambled seam lands any old way: either way off the pitch, sometimes a long way, and the bounce varies
    case 'wobble': swing = range(rnd, -1.2, 1.2); dev = (rnd() < 0.5 ? -1 : 1) * range(rnd, 0.4, 2.4) * pitch.seam; eK = range(rnd, 0.93, 1.07); break;
    // the off-cutter: 20-30 km/h slower, dips, and grips and comes in a touch
    case 'slower': speed -= range(rnd, 20, 32); swing = range(rnd, -1, 1); dip = range(rnd, 0.4, 1.0); dev = range(rnd, 0.3, 1.4) * (0.5 + 0.5 * turnK); break;
    // off-spinner: drifts away, dips, turns in; arm ball: quicker, drifts away and goes on
    case 'offbreak': swing = -range(rnd, 0.3, 1.0); dip = range(rnd, 0.8, 1.8); dev = range(rnd, 2.0, 4.5) * turnK; break;
    case 'armball': speed += range(rnd, 4, 8); swing = -range(rnd, 0.8, 1.8); dip = range(rnd, 0.3, 0.8); dev = range(rnd, -0.4, 0.4); break;
    // the off-spinner's other one: drifts in, turns away
    case 'doosra': speed -= range(rnd, 0, 3); swing = range(rnd, 0.2, 0.8); dip = range(rnd, 0.8, 1.6); dev = -range(rnd, 1.5, 3.5) * turnK; break;
    // flicked out with the middle finger: quicker, turns away or goes straight on
    case 'carrom': speed += range(rnd, 3, 7); swing = range(rnd, -0.3, 0.3); dip = range(rnd, 0.3, 1.0); dev = -range(rnd, 0.6, 3.0) * turnK; break;
    // leg-spinner: drifts in, dips more, turns away; googly: turns in
    case 'legbreak': swing = range(rnd, 0.3, 1.0); dip = range(rnd, 1.0, 2.2); dev = -range(rnd, 2.5, 5.5) * turnK; break;
    case 'googly': swing = range(rnd, 0.2, 0.7); dip = range(rnd, 1.0, 2.0); dev = range(rnd, 2.0, 4.0) * turnK; break;
    // overspin: dips harder and bounces higher, straight on
    case 'topspin': swing = range(rnd, -0.2, 0.4); dip = range(rnd, 2.0, 3.0); dev = range(rnd, -0.6, 0.6); eK = 1.08; break;
    // backspin: quicker, holds up in the air, skids on low
    case 'flipper': speed += range(rnd, 5, 9); swing = range(rnd, -0.2, 0.2); dip = -range(rnd, 0.4, 1.0); dev = range(rnd, -0.3, 0.3); eK = 0.78; keepK = 0.04; break;
    // undercut: skids on, a touch quicker
    case 'slider': speed += range(rnd, 2, 5); swing = range(rnd, -0.3, 0.3); dip = range(rnd, 0.3, 0.8); dev = range(rnd, -0.8, 0.3); eK = 0.9; keepK = 0.02; break;
  }
  const arm = b.arm === 'L' ? -1 : 1;
  if (v === 'inswing' || v === 'outswing' || v === 'reverse') swing *= hand;
  else if (v !== 'seam' && v !== 'wobble') {
    swing *= arm;
    dev *= arm;
  }
  if (c.dew && b.kind === 'spin') keepK += 0.03;
  const low = rnd() < pitch.lowChance + 0.25 * wear;
  const bounceVar = wear > 0 ? range(rnd, 1 - 0.12 * wear, 1 + 0.06 * wear) : range(rnd, 0.97, 1.03);
  return {
    speedKmh: speed, swing, dip, deviation: dev, late,
    e: pitch.e * eK * (low ? 0.72 : bounceVar), keep: Math.min(0.95, pitch.keep + keepK), low,
  };
}

// ---------------------------------------------------------------------------------------------- LBW cases
export type CaseId = 'plumb' | 'hittingEdge' | 'ucWickets' | 'ucImpact' | 'pitchedOffOut' | 'outsideLeg'
  | 'impactOutside' | 'missingLeg' | 'missingOff' | 'overTop' | 'fullToss' | 'yorker' | 'longWay' | 'padUp';
type Span = readonly [number, number];
/** Where the generator looks for a kind of ball, on top of the usual ranges: impact height on the pad (m), the
 *  batter's step forward and their guard (out of the crease), the pad's line, and a full toss. */
interface Hint { padH?: Span; step?: Span; guard?: Span; padX?: Span; full?: boolean; minPitchToPad?: number }
interface CaseDef {
  label: string;
  weight: number;
  /** Only these kinds of bowler produce it. */
  kinds?: BowlerKind[];
  hint?: Partial<Record<BowlerKind, Hint>>;
  test(d: DrsRead, s: THREE.Vector3, f: Flight): boolean;
  /** Difficult: only the very close ones of this kind (no test: any of them is close enough, or none is). */
  close?(d: DrsRead, s: THREE.Vector3, f: Flight): boolean;
}
/** How far the ball's centre is past the line where it would start to clip a stump (m, + missing). */
const missBy = (s: THREE.Vector3) => Math.abs(s.x) - (STUMP_HALF + BALL_R);
/** How far outside the line of the stumps a point is (m, mirrored for the hand: + outside). */
const outsideBy = (p: THREE.Vector3) => Math.abs(p.x) - STUMP_HALF;
const inLineLegal = (d: DrsRead) => d.pitching !== 'OUTSIDE LEG' && d.impact !== 'OUTSIDE OFF' && d.impact !== 'OUTSIDE LEG';
const pitched = (d: DrsRead) => d.pitching !== 'FULL TOSS';
/** The kinds of shout, in the order a solved ball is classified. */
export const CASES: Record<CaseId, CaseDef> = {
  fullToss: { label: 'Struck on the full', weight: 6,
    hint: { pace: { full: true, padH: [0.05, 0.5], step: [0, 0.3] }, spin: { full: true, padH: [0.08, 0.45], step: [0, 0.45] } },
    test: (d) => d.pitching === 'FULL TOSS' },
  yorker: { label: 'Yorker on the boot', weight: 6, kinds: ['pace'],
    hint: { pace: { padH: [0.045, 0.12], step: [0, 0.22], minPitchToPad: 0.02 } },
    test: (d, s, f) => pitched(d) && f.impact.y < 0.14 },
  longWay: { label: 'Struck a long way down (3 m rule)', weight: 5,
    hint: { pace: { guard: [0.7, 1.15], step: [0.05, 0.3], padX: [-0.1, 0.1] }, spin: { guard: [0.6, 1.0], step: [0.2, 0.55], padX: [-0.1, 0.1] } },
    test: (d) => pitched(d) && d.distance > 2.45 && inLineLegal(d) && d.wickets === 'HITTING' },
  plumb: { label: 'Plumb: hitting middle', weight: 15,
    test: (d, s) => d.pitching === 'IN-LINE' && d.impact === 'IN-LINE' && d.wickets === 'HITTING' && Math.abs(s.x) < 0.07 && s.y < 0.6 },
  hittingEdge: { label: 'Out, but only just: hitting the edge or the top', weight: 8,
    test: (d, s) => pitched(d) && d.impact === 'IN-LINE' && d.pitching !== 'OUTSIDE LEG' && d.wickets === 'HITTING' && (Math.abs(s.x) >= 0.07 || s.y >= 0.6),
    close: (d, s) => Math.abs(s.x) > STUMP_HALF - 0.025 || s.y > BAIL_TOP - 0.035 },
  ucWickets: { label: "Umpire's call on wickets: clipping", weight: 12,
    test: (d) => pitched(d) && d.impact === 'IN-LINE' && d.pitching !== 'OUTSIDE LEG' && d.wickets === "UMPIRE'S CALL" },
  ucImpact: { label: "Umpire's call on impact", weight: 6,
    test: (d) => pitched(d) && d.impact === "UMPIRE'S CALL" && d.pitching !== 'OUTSIDE LEG' && d.wickets === 'HITTING' },
  pitchedOffOut: { label: 'Pitched outside off, still out', weight: 7,
    test: (d) => d.pitching === 'OUTSIDE OFF' && d.impact === 'IN-LINE' && d.wickets === 'HITTING',
    close: (d, s, f) => outsideBy(f.bounce) < 0.04 },
  outsideLeg: { label: 'Would hit, but pitched outside leg', weight: 9,
    test: (d) => d.pitching === 'OUTSIDE LEG' && d.wickets !== 'MISSING',
    close: (d, s, f) => outsideBy(f.bounce) < 0.035 },
  padUp: { label: 'No shot offered, struck outside off: out', weight: 14,
    hint: { pace: { padX: [-0.32, -0.15] }, spin: { padX: [-0.32, -0.15] } },
    test: (d, s, f) => f.noShot && pitched(d) && d.impact === 'OUTSIDE OFF' && d.pitching !== 'OUTSIDE LEG' && d.wickets === 'HITTING' },
  impactOutside: { label: 'Would hit, but struck outside off (playing a shot)', weight: 8,
    test: (d) => pitched(d) && d.impact === 'OUTSIDE OFF' && d.pitching !== 'OUTSIDE LEG' && d.wickets === 'HITTING',
    close: (d, s, f) => outsideBy(f.impact) - BALL_R < 0.03 },
  missingLeg: { label: 'Missing leg stump', weight: 12,
    test: (d, s, f) => pitched(d) && inLineLegal(d) && d.wickets === 'MISSING' && s.x * f.hand > 0 && s.y < BAIL_TOP,
    close: (d, s) => missBy(s) < 0.04 },
  missingOff: { label: 'Missing off stump', weight: 10,
    test: (d, s, f) => pitched(d) && inLineLegal(d) && d.wickets === 'MISSING' && s.x * f.hand < 0 && s.y < BAIL_TOP,
    close: (d, s) => missBy(s) < 0.04 },
  overTop: { label: 'Bouncing over the stumps', weight: 15,
    // struck high on the pad (knee roll and the flap above it) by a ball still climbing, the batter pressed well
    // forward so it has further to rise before it reaches the stumps
    hint: { pace: { padH: [0.44, 0.6], step: [0.08, 0.45], padX: [-0.12, 0.14] }, spin: { padH: [0.38, 0.52], step: [0.25, 0.6], padX: [-0.12, 0.14] } },
    test: (d, s) => pitched(d) && inLineLegal(d) && d.wickets === 'MISSING' && s.y > BAIL_TOP && Math.abs(s.x) < 0.14,
    close: (d, s) => s.y - (BAIL_TOP + BALL_R) < 0.05 },
};

// ---------------------------------------------------------------------------------------------- generator
/** Who faces whom: the striker's hand, and over or round the wicket. */
export interface Matchup { hand: Hand; round: boolean; noShot?: boolean }

/** One staged ball: who bowls what, where everyone stands, and what ball tracking will read. */
export interface Staged {
  case: CaseId | null;
  bowler: Bowler;
  variation: Variation;
  flight: FlightSpec;
  low: boolean;
  hand: Hand;
  round: boolean;
  /** Bowler's and batter's root offsets across the pitch (m), the batter's distance forward of their usual guard
   *  (m: a step, or a guard taken out of the crease), and the move of the pad point along the shin (world, m) for a
   *  lower or higher impact. */
  bowlerX: number;
  batterX: number;
  batterZ: number;
  impactOffset: THREE.Vector3;
  /** The solved flight (for checks; createDelivery solves it again from the posed players). */
  preview: Flight;
}

/** The ranges the generator draws from (magnitudes; signs follow the bowler's arm and the side of the wicket).
 *  Over the wicket a right-armer lets go 10-55 cm to the off side of middle stump, round the wicket 45-85 cm to the
 *  leg side; the pad meets the ball anywhere from a stump outside off to well outside leg. */
const RANGES = {
  pace: { over: [0.1, 0.55], round: [0.45, 0.85], padX: [-0.32, 0.36], padH: [0.2, 0.55], step: [0, 0.18], guard: [0, 0], aimDeg: 3.2, roundAim: 4.2 },
  spin: { over: [0.06, 0.42], round: [0.35, 0.7], padX: [-0.3, 0.34], padH: [0.16, 0.48], step: [0, 0.45], guard: [0, 0], aimDeg: 2.6, roundAim: 3.4 },
} as const;

/** Try one delivery; null when it would not be a ball a bowler would bowl (aimed far off line, pitching off the
 *  strip, too short to reach the pad off the bounce, or lobbed). `rig` is posed for this bowler's arm and this
 *  batter's hand. */
function tryBall(
  rig: RigGeometry, bowler: Bowler, v: Variation, c: Conditions, m: Matchup, rnd: Rnd, strict = true, hint?: Hint,
) {
  const base = RANGES[bowler.kind];
  const r = { ...base, ...hint };
  const f = sampleFlight(v, bowler, c, rnd, m.hand);
  const arm = bowler.arm === 'L' ? -1 : 1;
  const releaseX = m.round ? arm * range(rnd, base.round[0], base.round[1]) : -arm * range(rnd, base.over[0], base.over[1]);
  const h = range(rnd, r.padH[0], r.padH[1]);
  const along = (h - rig.pad.y) / Math.max(0.5, rig.shin.y);
  const impactOffset = rig.shin.clone().multiplyScalar(along);
  const padX = range(rnd, r.padX[0], r.padX[1]) * m.hand;
  const step = range(rnd, r.step[0], r.step[1]) + range(rnd, r.guard[0], r.guard[1]);
  const R = new THREE.Vector3(releaseX, rig.release.y, rig.release.z);
  const P = rig.pad.clone().add(impactOffset);
  P.x = padX;
  P.z += step;
  const full = !!r.full;
  const flight: FlightSpec = {
    speedKmh: f.speedKmh, swing: f.swing, dip: f.dip, deviation: full ? 0 : f.deviation, e: f.e, keep: f.keep, late: f.late, full,
  };
  const sol = solveFlight(R, P, flight, m.hand, !!m.noShot);
  const aim = THREE.MathUtils.radToDeg(Math.abs(Math.atan2(sol.v0.x, -sol.v0.z)));
  const lengthFromStumps = sol.bounce.z + FIELD.stumpsZ;
  const ok = aim <= (m.round ? base.roundAim : base.aimDeg) && Math.abs(sol.bounce.x) < 0.9
    && (full || (sol.bounce.z > P.z + (r.minPitchToPad ?? 0.35) && lengthFromStumps < 9.5))
    && Math.abs(sol.impact.y - P.y) < 0.03 && sol.impact.y > BALL_R
    && (!full || sol.v0.y < 1.2); // a full toss is bowled at the batter, not lobbed
  if (!ok && strict) return null;
  return {
    flight, low: f.low, sol, impactOffset,
    bowlerX: releaseX - rig.release.x,
    batterX: padX - (rig.pad.x + impactOffset.x),
    batterZ: step,
  };
}

/** The variation this bowler sends down next (reverse swing needs an old ball). */
export function pickVariation(b: Bowler, rnd: Rnd = Math.random, c?: Conditions): Variation {
  const mix = { ...b.mix };
  if (!c?.oldBall) delete mix.reverse;
  return pick(rnd, mix);
}

/** Stage an LBW shout. Without `want`, the kind of shout is drawn by weight (times `weights`, for difficulty and
 *  drills); if this bowler can't produce it with this variation on this pitch (a leg-spinner rarely misses leg),
 *  another kind is tried. */
export function stageShout(
  rig: RigGeometry, bowler: Bowler, c: Conditions,
  opts: {
    want?: CaseId; variation?: Variation; rnd?: Rnd; hand?: Hand; round?: boolean; noShot?: boolean;
    weights?: Partial<Record<CaseId, number>>;
    /** Difficult: kinds with a `close` test give only their very close balls. */
    tight?: boolean;
  } = {},
): Staged {
  const rnd = opts.rnd ?? Math.random;
  const m: Matchup = { hand: opts.hand ?? 1, round: !!opts.round, noShot: !!opts.noShot };
  const variation = opts.variation ?? pickVariation(bowler, rnd, c);
  const tried = new Set<CaseId>();
  let want: CaseId | null = opts.want ?? null;
  let fallback: ReturnType<typeof tryBall> = null;
  const weightOf = (k: CaseId) => {
    const d = CASES[k];
    if (d.kinds && !d.kinds.includes(bowler.kind)) return 0;
    // padding up turns "struck outside off" into out (Law 36.1.4); playing a shot it stays not out
    if (k === 'padUp' && !m.noShot) return 0;
    if (k === 'impactOutside' && m.noShot) return 0;
    let w = d.weight * (opts.weights?.[k] ?? 1);
    // (over the top: most often on a bouncy pitch, but on any pitch now and then: the user missed them)
    if (k === 'overTop') w *= Math.max(0.6, c.pitch.overTop) * (bowler.kind === 'spin' ? 0.5 : 1);
    return w;
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    if (!want) {
      const left = Object.fromEntries(
        (Object.keys(CASES) as CaseId[]).filter((k) => !tried.has(k)).map((k) => [k, weightOf(k)]),
      ) as Partial<Record<CaseId, number>>;
      if (!Object.values(left).some((w) => w! > 0)) break;
      want = pick(rnd, left);
    }
    tried.add(want);
    const def = CASES[want];
    const hint = def.hint?.[bowler.kind];
    // a shout asked for by name gets more tries, with any of the bowler's deliveries once his first choice fails
    const forced = attempt === 0 && !!opts.want;
    const close = opts.tight && def.close ? def.close : null;
    let loose: ReturnType<typeof tryBall> = null;
    for (let i = 0; i < (forced ? 3000 : close ? 900 : 400); i++) {
      const v = forced && !opts.variation && i >= 1000 ? pickVariation(bowler, rnd, c) : variation;
      const b = tryBall(rig, bowler, v, c, m, rnd, true, hint);
      if (!b) continue;
      if (!hint) fallback ??= b;
      if (!def.test(b.sol.drs, b.sol.atStumps, b.sol)) continue;
      if (!close || close(b.sol.drs, b.sol.atStumps, b.sol)) return staged(want, b, v);
      loose ??= b;
    }
    // asked for by name: this kind, close or not
    if (loose && forced) return staged(want, loose, variation);
    want = null;
  }
  // nothing matched: bowl the first sensible ball found (or a straight one) and let ball tracking say what it was
  const b = fallback ?? tryStraight(rig, bowler, variation, c, m, rnd);
  return staged(classify(b.sol), b);

  function staged(id: CaseId | null, b: NonNullable<ReturnType<typeof tryBall>>, v = variation): Staged {
    return {
      case: id, bowler, variation: v, flight: b.flight, low: b.low, hand: m.hand, round: m.round,
      bowlerX: b.bowlerX, batterX: b.batterX, batterZ: b.batterZ, impactOffset: b.impactOffset, preview: b.sol,
    };
  }
}

function tryStraight(rig: RigGeometry, bowler: Bowler, v: Variation, c: Conditions, m: Matchup, rnd: Rnd) {
  for (let i = 0; i < 2000; i++) {
    const b = tryBall(rig, bowler, v, c, m, rnd);
    if (b) return b;
  }
  return tryBall(rig, bowler, v, c, m, rnd, false)!;
}

/** Which kind of shout a solved flight turned out to be (null: none of the named kinds). */
export function classify(f: Flight): CaseId | null {
  for (const k of Object.keys(CASES) as CaseId[]) if (CASES[k].test(f.drs, f.atStumps, f)) return k;
  return null;
}
