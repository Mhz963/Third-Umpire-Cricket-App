// Bowling: the pitches, the bowling attack, what each kind of delivery does, and a generator that stages LBW shouts
// of every kind (plumb, umpire's call, pitched outside leg, missing leg ...) out of those ingredients.
//
// The generator works backwards from the outcome, the way a scenario designer would: pick the kind of shout, then
// try deliveries (pace, swing or turn, where the bowler is on the crease, where the batter's pad is) until ball
// tracking reads that outcome. Every try is a full flight solve, so what it stages is exactly what will be bowled.
import * as THREE from 'three';
import { solveFlight, BAIL_TOP, type FlightSpec, type DrsRead, type RigGeometry, type Flight } from './delivery';
import { BALL_R } from './ball';
import { FIELD } from './field';

// ---------------------------------------------------------------------------------------------- pitches
export type PitchId = 'flat' | 'bouncy' | 'green' | 'turning';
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
};

// ---------------------------------------------------------------------------------------------- the attack
export type BowlerKind = 'pace' | 'spin';
export type Variation = 'inswing' | 'outswing' | 'seam' | 'slower' | 'offbreak' | 'legbreak' | 'googly' | 'armball';
export const VARIATION_NAME: Record<Variation, string> = {
  inswing: 'Inswinger', outswing: 'Outswinger', seam: 'Seam up', slower: 'Slower ball',
  offbreak: 'Off-break', legbreak: 'Leg-break', googly: 'Googly', armball: 'Arm ball',
};
export interface Bowler {
  name: string;
  number: number;
  kind: BowlerKind;
  style: string;
  /** Pace range of the stock ball, km/h. */
  pace: [number, number];
  /** The variations he bowls, weighted. */
  mix: Partial<Record<Variation, number>>;
}
/** A right-arm attack, all over the wicket: three quicks and two spinners. */
export const ATTACK: Bowler[] = [
  { name: 'J. Whitlock', number: 38, kind: 'pace', style: 'Right-arm fast', pace: [138, 149], mix: { outswing: 4, inswing: 2, seam: 2, slower: 1 } },
  { name: 'D. Okonkwo', number: 21, kind: 'pace', style: 'Right-arm fast-medium', pace: [128, 139], mix: { inswing: 4, outswing: 2, seam: 3, slower: 1.5 } },
  { name: 'R. Hallam', number: 9, kind: 'pace', style: 'Right-arm fast', pace: [141, 152], mix: { seam: 3, outswing: 2, inswing: 2, slower: 2 } },
  { name: 'T. Varga', number: 11, kind: 'spin', style: 'Right-arm off-break', pace: [82, 92], mix: { offbreak: 6, armball: 2 } },
  { name: 'K. Bellamy', number: 17, kind: 'spin', style: 'Right-arm leg-break', pace: [76, 86], mix: { legbreak: 6, googly: 2 } },
];

type Rnd = () => number;
const range = (rnd: Rnd, a: number, b: number) => a + (b - a) * rnd();
function pick<K extends string>(rnd: Rnd, weights: Partial<Record<K, number>>): K {
  const e = Object.entries(weights) as [K, number][];
  let x = rnd() * e.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of e) if ((x -= w) <= 0) return k;
  return e[e.length - 1][0];
}

/** What a delivery of this kind does, with this bowler, on this pitch. Sideways is + towards a right-hander's legs. */
export function sampleFlight(v: Variation, b: Bowler, pitch: Pitch, rnd: Rnd = Math.random): FlightSpec & { low: boolean } {
  let speed = range(rnd, b.pace[0], b.pace[1]);
  let swing = 0, dip = 0, dev = 0;
  const seam = () => (rnd() - 0.5) * 1.6 * pitch.seam; // a little off the seam either way
  switch (v) {
    case 'inswing': swing = range(rnd, 2.0, 5.0) * pitch.swing; dev = seam(); break;
    case 'outswing': swing = -range(rnd, 2.0, 5.0) * pitch.swing; dev = seam(); break;
    case 'seam': swing = range(rnd, -0.8, 0.8); dev = (rnd() < 0.5 ? -1 : 1) * range(rnd, 0.6, 1.7) * pitch.seam; break;
    // the off-cutter: 20-30 km/h slower, dips, and grips and comes in a touch
    case 'slower': speed -= range(rnd, 20, 32); swing = range(rnd, -1, 1); dip = range(rnd, 0.4, 1.0); dev = range(rnd, 0.3, 1.4) * (0.5 + 0.5 * pitch.turn); break;
    // off-spinner: drifts away, dips, turns in; arm ball: quicker, drifts away and goes on
    case 'offbreak': swing = -range(rnd, 0.3, 1.0); dip = range(rnd, 0.8, 1.8); dev = range(rnd, 2.0, 4.5) * pitch.turn; break;
    case 'armball': speed += range(rnd, 4, 8); swing = -range(rnd, 0.8, 1.8); dip = range(rnd, 0.3, 0.8); dev = range(rnd, -0.4, 0.4); break;
    // leg-spinner: drifts in, dips more, turns away; googly: turns in
    case 'legbreak': swing = range(rnd, 0.3, 1.0); dip = range(rnd, 1.0, 2.2); dev = -range(rnd, 2.5, 5.5) * pitch.turn; break;
    case 'googly': swing = range(rnd, 0.2, 0.7); dip = range(rnd, 1.0, 2.0); dev = range(rnd, 2.0, 4.0) * pitch.turn; break;
  }
  const low = rnd() < pitch.lowChance;
  return { speedKmh: speed, swing, dip, deviation: dev, e: pitch.e * (low ? 0.72 : range(rnd, 0.97, 1.03)), keep: pitch.keep, low };
}

// ---------------------------------------------------------------------------------------------- LBW cases
export type CaseId = 'plumb' | 'hittingEdge' | 'ucWickets' | 'ucImpact' | 'pitchedOffOut' | 'outsideLeg'
  | 'impactOutside' | 'missingLeg' | 'missingOff' | 'overTop';
interface CaseDef { label: string; weight: number; test(d: DrsRead, s: THREE.Vector3): boolean }
const inLineLegal = (d: DrsRead) => d.pitching !== 'OUTSIDE LEG' && d.impact !== 'OUTSIDE OFF' && d.impact !== 'OUTSIDE LEG';
export const CASES: Record<CaseId, CaseDef> = {
  plumb: { label: 'Plumb: hitting middle', weight: 15,
    test: (d, s) => d.pitching === 'IN-LINE' && d.impact === 'IN-LINE' && d.wickets === 'HITTING' && Math.abs(s.x) < 0.07 && s.y < 0.6 },
  hittingEdge: { label: 'Out, but only just: hitting the edge or the top', weight: 8,
    test: (d, s) => d.impact === 'IN-LINE' && d.pitching !== 'OUTSIDE LEG' && d.wickets === 'HITTING' && (Math.abs(s.x) >= 0.07 || s.y >= 0.6) },
  ucWickets: { label: "Umpire's call on wickets: clipping", weight: 12,
    test: (d) => d.impact === 'IN-LINE' && d.pitching !== 'OUTSIDE LEG' && d.wickets === "UMPIRE'S CALL" },
  ucImpact: { label: "Umpire's call on impact", weight: 6,
    test: (d) => d.impact === "UMPIRE'S CALL" && d.pitching !== 'OUTSIDE LEG' && d.wickets === 'HITTING' },
  pitchedOffOut: { label: 'Pitched outside off, still out', weight: 7,
    test: (d) => d.pitching === 'OUTSIDE OFF' && d.impact === 'IN-LINE' && d.wickets === 'HITTING' },
  outsideLeg: { label: 'Would hit, but pitched outside leg', weight: 9,
    test: (d) => d.pitching === 'OUTSIDE LEG' && d.wickets !== 'MISSING' },
  impactOutside: { label: 'Would hit, but struck outside off (playing a shot)', weight: 8,
    test: (d) => d.impact === 'OUTSIDE OFF' && d.pitching !== 'OUTSIDE LEG' && d.wickets === 'HITTING' },
  missingLeg: { label: 'Missing leg stump', weight: 12,
    test: (d, s) => inLineLegal(d) && d.wickets === 'MISSING' && s.x > 0 && s.y < BAIL_TOP },
  missingOff: { label: 'Missing off stump', weight: 10,
    test: (d, s) => inLineLegal(d) && d.wickets === 'MISSING' && s.x < 0 && s.y < BAIL_TOP },
  overTop: { label: 'Bouncing over the stumps', weight: 11,
    test: (d, s) => inLineLegal(d) && d.wickets === 'MISSING' && s.y > BAIL_TOP && Math.abs(s.x) < 0.14 },
};

// ---------------------------------------------------------------------------------------------- generator
/** One staged ball: who bowls what, where everyone stands, and what ball tracking will read. */
export interface Staged {
  case: CaseId | null;
  bowler: Bowler;
  variation: Variation;
  flight: FlightSpec;
  low: boolean;
  /** Bowler's and batter's root offsets across the pitch (m), the batter's step forward (m), and the move of the
   *  pad point along the shin (world, m) for a lower or higher impact. */
  bowlerX: number;
  batterX: number;
  batterZ: number;
  impactOffset: THREE.Vector3;
  /** The solved flight (for checks; createDelivery solves it again from the posed players). */
  preview: Flight;
}

/** The ranges the generator draws from. Over the wicket a right-armer lets go 10-55 cm to the off side of middle
 *  stump; the batter's pad meets the ball anywhere from a stump outside off to well outside leg. */
const RANGES = {
  pace: { releaseX: [-0.55, -0.1], padX: [-0.32, 0.36], padH: [0.2, 0.55], step: [0, 0.18], aimDeg: 3.2 },
  spin: { releaseX: [-0.42, -0.06], padX: [-0.3, 0.34], padH: [0.16, 0.48], step: [0, 0.45], aimDeg: 2.6 },
} as const;
type Span = readonly [number, number];
/** Over the top: struck high on the pad (knee roll and the flap above it) by a ball still climbing, the batter
 *  pressed well forward so it has further to rise before it reaches the stumps. */
const OVER_TOP: Record<BowlerKind, { padH: Span; step: Span; padX: Span }> = {
  pace: { padH: [0.44, 0.6], step: [0.08, 0.45], padX: [-0.12, 0.14] },
  spin: { padH: [0.38, 0.52], step: [0.25, 0.6], padX: [-0.12, 0.14] },
};

/** Try one delivery; null when it would not be a ball a bowler would bowl (aimed far off line, pitching off the
 *  strip, too short to reach the pad off the bounce, or a full toss). */
function tryBall(
  rig: RigGeometry, bowler: Bowler, v: Variation, pitch: Pitch, rnd: Rnd, strict = true,
  hint?: { padH: Span; step: Span; padX: Span },
) {
  const r = { ...RANGES[bowler.kind], ...hint };
  const f = sampleFlight(v, bowler, pitch, rnd);
  const releaseX = range(rnd, r.releaseX[0], r.releaseX[1]);
  const h = range(rnd, r.padH[0], r.padH[1]);
  const along = (h - rig.pad.y) / Math.max(0.5, rig.shin.y);
  const impactOffset = rig.shin.clone().multiplyScalar(along);
  const padX = range(rnd, r.padX[0], r.padX[1]);
  const step = range(rnd, r.step[0], r.step[1]);
  const R = new THREE.Vector3(releaseX, rig.release.y, rig.release.z);
  const P = rig.pad.clone().add(impactOffset);
  P.x = padX;
  P.z += step;
  const flight: FlightSpec = { speedKmh: f.speedKmh, swing: f.swing, dip: f.dip, deviation: f.deviation, e: f.e, keep: f.keep };
  const sol = solveFlight(R, P, flight);
  const aim = THREE.MathUtils.radToDeg(Math.abs(Math.atan2(sol.v0.x, -sol.v0.z)));
  const lengthFromStumps = sol.bounce.z + FIELD.stumpsZ;
  const ok = aim <= r.aimDeg && Math.abs(sol.bounce.x) < 0.9
    && sol.bounce.z > P.z + 0.35 && lengthFromStumps < 9.5
    && Math.abs(sol.impact.y - P.y) < 0.03 && sol.impact.y > BALL_R;
  if (!ok && strict) return null;
  return {
    flight, low: f.low, sol, impactOffset,
    bowlerX: releaseX - rig.release.x,
    batterX: padX - (rig.pad.x + impactOffset.x),
    batterZ: step,
  };
}

/** The variation this bowler sends down next. */
export function pickVariation(b: Bowler, rnd: Rnd = Math.random): Variation {
  return pick(rnd, b.mix);
}

/** Stage an LBW shout. Without `want`, the kind of shout is drawn by weight; if this bowler can't produce it with
 *  this variation on this pitch (a leg-spinner rarely misses leg), another kind is tried. */
export function stageShout(
  rig: RigGeometry, bowler: Bowler, pitch: Pitch,
  opts: { want?: CaseId; variation?: Variation; rnd?: Rnd } = {},
): Staged {
  const rnd = opts.rnd ?? Math.random;
  const variation = opts.variation ?? pickVariation(bowler, rnd);
  const tried = new Set<CaseId>();
  let want: CaseId | null = opts.want ?? null;
  let fallback: ReturnType<typeof tryBall> = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (!want) {
      const left = Object.fromEntries(
        (Object.keys(CASES) as CaseId[]).filter((k) => !tried.has(k))
          .map((k) => [k, CASES[k].weight * (k === 'overTop' ? pitch.overTop * (bowler.kind === 'spin' ? 0.3 : 1) : 1)]),
      ) as Partial<Record<CaseId, number>>;
      want = pick(rnd, left);
    }
    tried.add(want);
    // a shout asked for by name gets more tries, with any of the bowler's deliveries once his first choice fails
    const forced = attempt === 0 && !!opts.want;
    for (let i = 0; i < (forced ? 3000 : 400); i++) {
      const v = forced && !opts.variation && i >= 1000 ? pickVariation(bowler, rnd) : variation;
      const b = tryBall(rig, bowler, v, pitch, rnd, true, want === 'overTop' ? OVER_TOP[bowler.kind] : undefined);
      if (!b) continue;
      if (want !== 'overTop') fallback ??= b;
      if (CASES[want].test(b.sol.drs, b.sol.atStumps)) return staged(want, b, v);
    }
    want = null;
  }
  // nothing matched: bowl the first sensible ball found (or a straight one) and let ball tracking say what it was
  const b = fallback ?? tryStraight(rig, bowler, variation, pitch, rnd);
  return staged(classify(b.sol.drs, b.sol.atStumps), b);

  function staged(c: CaseId | null, b: NonNullable<ReturnType<typeof tryBall>>, v = variation): Staged {
    return {
      case: c, bowler, variation: v, flight: b.flight, low: b.low,
      bowlerX: b.bowlerX, batterX: b.batterX, batterZ: b.batterZ, impactOffset: b.impactOffset, preview: b.sol,
    };
  }
}

function tryStraight(rig: RigGeometry, bowler: Bowler, v: Variation, pitch: Pitch, rnd: Rnd) {
  for (let i = 0; i < 2000; i++) {
    const b = tryBall(rig, bowler, v, pitch, rnd);
    if (b) return b;
  }
  return tryBall(rig, bowler, v, pitch, rnd, false)!;
}

/** Which kind of shout a solved flight turned out to be (null: none of the named kinds). */
export function classify(d: DrsRead, s: THREE.Vector3): CaseId | null {
  for (const k of Object.keys(CASES) as CaseId[]) if (CASES[k].test(d, s)) return k;
  return null;
}
