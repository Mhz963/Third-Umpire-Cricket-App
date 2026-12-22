// One delivery, as a pure function of time: the bowler's clip, the ball (in the hand, then flight, bounce, pad,
// rebound) and the batter's defence, timed so the pad meets the ball. Plus an umpire-facing LBW read of it.
import * as THREE from 'three';
import type { Player } from './player';
import { BALL_R, TRAIL_N, type Ball } from './ball';
import { FIELD } from './field';

const G = 9.81;

/** How one ball moves: its pace, what it does in the air and off the pitch, and how the pitch takes it.
 *  Sideways is + towards the leg side of a right-hander (+X). */
export interface FlightSpec {
  speedKmh: number;
  /** Sideways acceleration in the air, m/s²: swing for pace (inswing +, outswing -), drift for spin. */
  swing: number;
  /** Extra downward acceleration in the air, m/s²: the dip of an overspun spinner or a slower ball. */
  dip: number;
  /** Change of direction off the pitch, degrees: turn for spin, seam movement for pace (+ in to the right-hander). */
  deviation: number;
  /** Vertical restitution off the pitch (bounce) and the share of horizontal speed it keeps (pace off the pitch). */
  e: number;
  keep: number;
}
export const STOCK_BALL: FlightSpec = { speedKmh: 140, swing: 0, dip: 0, deviation: 0, e: 0.52, keep: 0.86 };
/** Outer edge of the off and leg stumps from the middle stump (22.86 cm wicket). */
export const STUMP_HALF = 0.1143;
/** Top of the bails: since 2021 the ICC wicket zone for ball tracking runs up to here (it used to stop at the bottom). */
export const BAIL_TOP = 0.711 + 0.013;

export interface BowlerMeta { duration: number; release: number }
export interface BatterMeta { duration: number; impact: number; pad_point: [number, number, number] }

// Hawk-Eye's read, in the terms of the ICC DRS protocol for lbw (a right-hander: the leg side is +X).
export type Pitching = 'IN-LINE' | 'OUTSIDE OFF' | 'OUTSIDE LEG';
export type Impact = 'IN-LINE' | "UMPIRE'S CALL" | 'OUTSIDE OFF' | 'OUTSIDE LEG';
export type Wickets = 'HITTING' | "UMPIRE'S CALL" | 'MISSING';
export interface DrsRead {
  /** No umpire's call here: outside leg once the ball's centre pitches beyond the leg-stump line. */
  pitching: Pitching;
  /** In line with half the ball or more inside the stumps' line; umpire's call with less than half; else outside. */
  impact: Impact;
  /** Hitting with the ball's centre inside the zone (stumps' outer edges, up to the top of the bails); umpire's call
   *  when it would clip the stumps or bails with its centre outside; else missing. */
  wickets: Wickets;
  /** 'out' or 'notout' when ball tracking decides it; 'umpire' when it is marginal and the on-field call stands. */
  verdict: 'out' | 'notout' | 'umpire';
}

export interface Plan {
  speedKmh: number;
  spec: FlightSpec;
  release: THREE.Vector3;
  bounce: THREE.Vector3;
  impact: THREE.Vector3;
  /** Velocity out of the hand, and off the pitch. */
  v0: THREE.Vector3;
  v2: THREE.Vector3;
  /** Air: sideways acceleration (swing) and the total downward one (gravity plus dip). */
  ax: number;
  gAir: number;
  t1: number;
  t2: number;
  /** As Hawk-Eye reports them: degrees of swing in the air and of deviation off the pitch. */
  swingDeg: number;
  deviationDeg: number;
  /** Where the predicted path crosses the stumps' plane. */
  atStumps: THREE.Vector3;
  /** Where the ball would have gone without the pad, sampled to the stumps' plane. */
  predicted: THREE.Vector3[];
  drs: DrsRead;
  /** Ball tracking alone gives OUT. */
  out: boolean;
  /** Rebound after the pad: sampled path (positions every REB_DT s). */
  rebound: THREE.Vector3[];
}

const REB_DT = 1 / 240;

/** The flight without the rebound: enough to read the DRS outcome (the generator tries hundreds of these). */
export interface Flight {
  release: THREE.Vector3; bounce: THREE.Vector3; impact: THREE.Vector3;
  v0: THREE.Vector3; v2: THREE.Vector3; vImp: THREE.Vector3;
  ax: number; gAir: number; t1: number; t2: number;
  swingDeg: number; deviationDeg: number;
  atStumps: THREE.Vector3;
  drs: DrsRead;
}

/** Solve the flight from release R to the pad point P through one bounce. The length (where it pitches) is what
 *  brings the ball to the pad at P's height; the bowler's aim is what brings it to P sideways, given the swing in
 *  the air and the deviation off the pitch. */
export function solveFlight(R: THREE.Vector3, P: THREE.Vector3, spec: FlightSpec): Flight {
  const vh1 = (spec.speedKmh / 3.6) * 0.985;
  const vh2 = spec.keep * vh1;
  const gAir = G + spec.dip;
  // length: bisect on the bounce point between the hand and the pad
  const fly = (s: number) => {
    const bz = THREE.MathUtils.lerp(R.z, P.z, s);
    const t1 = (R.z - bz) / vh1;
    const vy0 = (BALL_R - R.y + 0.5 * gAir * t1 * t1) / t1;
    const vy2 = -spec.e * (vy0 - gAir * t1);
    const t2 = (bz - P.z) / vh2;
    return { bz, t1, t2, vy0, vy2, y: BALL_R + vy2 * t2 - 0.5 * G * t2 * t2 };
  };
  let lo = 0.2, hi = 0.985;
  for (let i = 0; i < 50; i++) {
    const m = 0.5 * (lo + hi);
    if (fly(m).y > P.y) lo = m;
    else hi = m;
  }
  const f = fly(0.5 * (lo + hi));
  const { t1, t2 } = f;
  // aim: x(t) = R.x + vx0 t + ax t²/2 in the air; vx2 = keep (vx0 + ax t1) + dx off the pitch; x at the pad = P.x
  const ax = spec.swing;
  const dx = Math.tan(THREE.MathUtils.degToRad(spec.deviation)) * vh2;
  const k = spec.keep;
  const vx0 = (P.x - R.x - 0.5 * ax * t1 * t1 - k * ax * t1 * t2 - dx * t2) / (t1 + k * t2);
  const vxB = vx0 + ax * t1;
  const vx2 = k * vxB + dx;
  const bounce = new THREE.Vector3(R.x + vx0 * t1 + 0.5 * ax * t1 * t1, BALL_R, f.bz);
  const v0 = new THREE.Vector3(vx0, f.vy0, -vh1);
  const v2 = new THREE.Vector3(vx2, f.vy2, -vh2);
  const vImp = new THREE.Vector3(vx2, f.vy2 - G * t2, -vh2);
  const tau = Math.max(0, (P.z + FIELD.stumpsZ) / vh2);
  const atStumps = new THREE.Vector3(P.x + vx2 * tau, P.y + vImp.y * tau - 0.5 * G * tau * tau, -FIELD.stumpsZ);
  const deg = (a: number) => THREE.MathUtils.radToDeg(a);
  return {
    release: R.clone(), bounce, impact: P.clone(), v0, v2, vImp, ax, gAir, t1, t2,
    swingDeg: deg(Math.atan2(vxB, vh1) - Math.atan2(vx0, vh1)),
    deviationDeg: deg(Math.atan2(vx2, vh2) - Math.atan2(vxB, vh1)),
    atStumps, drs: readDrs(bounce, P, atStumps),
  };
}

/** The ball's centre s seconds after release (up to the pad). */
export function flightAt(p: Pick<Plan, 'release' | 'bounce' | 'v0' | 'v2' | 'ax' | 'gAir' | 't1'>, s: number, out: THREE.Vector3) {
  if (s < p.t1) {
    return out.set(
      p.release.x + p.v0.x * s + 0.5 * p.ax * s * s,
      p.release.y + p.v0.y * s - 0.5 * p.gAir * s * s,
      p.release.z + p.v0.z * s,
    );
  }
  const u = s - p.t1;
  return out.set(p.bounce.x + p.v2.x * u, BALL_R + p.v2.y * u - 0.5 * G * u * u, p.bounce.z + p.v2.z * u);
}

/** The whole delivery: the flight, the path Hawk-Eye predicts on to the stumps, and the rebound off the pad. */
export function planDelivery(release: THREE.Vector3, impact: THREE.Vector3, spec: FlightSpec): Plan {
  const f = solveFlight(release, impact, spec);
  const P = f.impact;
  const vImp = f.vImp;
  const predicted: THREE.Vector3[] = [];
  // a ball hitting the stumps stops at their front (stump and ball radii); one missing carries on past them
  const hits = f.drs.wickets !== 'MISSING';
  const zEnd = hits ? -FIELD.stumpsZ + 0.054 : -FIELD.stumpsZ - 1.2;
  const tEnd = Math.max(0, (P.z - zEnd) / -vImp.z);
  for (let k = 0; k <= 60; k++) {
    const tau = (k / 60) * tEnd;
    predicted.push(new THREE.Vector3(P.x + vImp.x * tau, P.y + vImp.y * tau - 0.5 * G * tau * tau, P.z + vImp.z * tau));
  }
  const drs = f.drs;

  // rebound off the pad: soft, back towards the bowler and out to the off side, then rolls out
  const n = new THREE.Vector3(-0.25, 0.1, 1).normalize();
  const vn = vImp.dot(n);
  const vt = vImp.clone().addScaledVector(n, -vn);
  const vr = vt.multiplyScalar(0.07).addScaledVector(n, -0.11 * vn).add(new THREE.Vector3(-0.55, 0.8, 0));
  const rebound: THREE.Vector3[] = [];
  const p = P.clone().addScaledVector(n, 0.02);
  for (let i = 0; i < 240 * 4; i++) {
    rebound.push(p.clone());
    vr.y -= G * REB_DT;
    p.addScaledVector(vr, REB_DT);
    if (p.y < BALL_R) {
      p.y = BALL_R;
      if (vr.y < -0.6) {
        vr.y = -vr.y * 0.32;
        vr.x *= 0.7;
        vr.z *= 0.7;
      } else {
        vr.y = 0;
        const sp = Math.hypot(vr.x, vr.z);
        const k = sp > 0 ? Math.max(0, sp - 1.6 * REB_DT) / sp : 0;
        vr.x *= k;
        vr.z *= k;
      }
    }
  }
  return {
    speedKmh: Math.round(f.v0.length() * 3.6 * 10) / 10, spec: { ...spec },
    release: f.release, bounce: f.bounce, impact: P.clone(), v0: f.v0, v2: f.v2, ax: f.ax, gAir: f.gAir,
    t1: f.t1, t2: f.t2, swingDeg: f.swingDeg, deviationDeg: f.deviationDeg, atStumps: f.atStumps,
    predicted, drs, out: drs.verdict === 'out', rebound,
  };
}

/** Hawk-Eye's lbw read from the pitching point, the point of impact and the ball's centre at the stumps' plane.
 *  The batter is right-handed (leg side +X) and always plays a shot, so impact outside off saves him. */
export function readDrs(bounce: THREE.Vector3, impact: THREE.Vector3, atStumps: THREE.Vector3): DrsRead {
  const pitching: Pitching = bounce.x > STUMP_HALF ? 'OUTSIDE LEG' : bounce.x < -STUMP_HALF ? 'OUTSIDE OFF' : 'IN-LINE';
  const ax = Math.abs(impact.x);
  const imp: Impact = ax <= STUMP_HALF ? 'IN-LINE'
    : ax < STUMP_HALF + BALL_R ? "UMPIRE'S CALL"
    : impact.x > 0 ? 'OUTSIDE LEG' : 'OUTSIDE OFF';
  const e = atStumps;
  const centreIn = Math.abs(e.x) <= STUMP_HALF && e.y <= BAIL_TOP && e.y >= 0;
  const clips = Math.abs(e.x) < STUMP_HALF + BALL_R && e.y < BAIL_TOP + BALL_R && e.y > -BALL_R;
  const wickets: Wickets = centreIn ? 'HITTING' : clips ? "UMPIRE'S CALL" : 'MISSING';
  const notOut = pitching === 'OUTSIDE LEG' || imp === 'OUTSIDE OFF' || imp === 'OUTSIDE LEG' || wickets === 'MISSING';
  const out = !notOut && imp === 'IN-LINE' && wickets === 'HITTING';
  return { pitching, impact: imp, wickets, verdict: notOut ? 'notout' : out ? 'out' : 'umpire' };
}

export type Phase = 'runup' | 'flight' | 'impact' | 'after';

export interface Delivery {
  plan: Plan;
  /** Delivery time of the release, the bounce and the pad. */
  tRelease: number;
  tBounce: number;
  tImpact: number;
  duration: number;
  /** Pose everything at delivery time t (seconds from the start of the run-up shown). */
  setTime(t: number, camera?: THREE.Camera): Phase;
}

/** Blender bakes from frame 1, so the exported keys start one frame in: clip time = animation time + this. */
function clipOffset(clip: THREE.AnimationClip) {
  let t0 = Infinity;
  for (const tr of clip.tracks) t0 = Math.min(t0, tr.times[0]);
  return Number.isFinite(t0) ? t0 : 0;
}

/** Where the ball sits in the bowler's hand at clip time t. */
function socketAt(bowler: Player, action: THREE.AnimationAction, t: number, out: THREE.Vector3) {
  action.time = t;
  bowler.mixer!.update(0);
  bowler.root.updateMatrixWorld(true);
  return bowler.root.getObjectByName('ball_socket')!.getWorldPosition(out);
}

/** Where the ball leaves the hand (bowler's root at x = 0), where it meets the pad (batter's root at x = 0) and
 *  the line of the front shin at that moment: the pad point slides along it for a lower or higher impact. */
export interface RigGeometry { release: THREE.Vector3; pad: THREE.Vector3; shin: THREE.Vector3 }

export function measureRig(bowler: Player, batter: Player, bowlerMeta: BowlerMeta, batterMeta: BatterMeta, clip = 'bowl'): RigGeometry {
  const bx = bowler.root.position.x, tx = batter.root.position.x;
  bowler.root.position.x = 0;
  batter.root.position.x = 0;
  const bowlClip = bowler.clips.find((c) => c.name === clip)!;
  const bowl = bowler.mixer!.clipAction(bowlClip);
  bowler.mixer!.stopAllAction();
  bowl.play();
  const release = socketAt(bowler, bowl, bowlerMeta.release + clipOffset(bowlClip), new THREE.Vector3());
  bowler.mixer!.stopAllAction();
  const defClip = batter.clips.find((c) => c.name === 'defence')!;
  const def = batter.mixer!.clipAction(defClip);
  batter.mixer!.stopAllAction();
  def.play();
  def.time = batterMeta.impact + clipOffset(defClip);
  batter.mixer!.update(0);
  batter.root.updateMatrixWorld(true);
  const skel = batter.root.getObjectByName('Skeleton') ?? batter.root;
  const [px, py, pz] = batterMeta.pad_point;
  const pad = skel.localToWorld(new THREE.Vector3(px, pz, -py));
  // the front leg is the one whose shin runs past the pad point
  let shin = new THREE.Vector3(0, 1, 0), best = Infinity;
  for (const side of ['l', 'r']) {
    const knee = batter.root.getObjectByName(`calf_${side}`)?.getWorldPosition(new THREE.Vector3());
    const ankle = batter.root.getObjectByName(`foot_${side}`)?.getWorldPosition(new THREE.Vector3());
    if (!knee || !ankle) continue;
    const d = new THREE.Line3(ankle, knee).closestPointToPoint(pad, true, new THREE.Vector3()).distanceTo(pad);
    if (d < best) {
      best = d;
      shin = knee.sub(ankle).normalize();
    }
  }
  batter.mixer!.stopAllAction();
  bowler.root.position.x = bx;
  batter.root.position.x = tx;
  bowler.root.updateMatrixWorld(true);
  batter.root.updateMatrixWorld(true);
  return { release, pad, shin };
}

export function createDelivery(opts: {
  bowler: Player; batter: Player; ball: Ball;
  bowlerMeta: BowlerMeta; batterMeta: BatterMeta;
  flight: FlightSpec;
  /** The bowler's delivery clip ('bowl' for pace, 'bowl_spin' for the spinner). */
  clip?: string;
  /** Moves the pad point (world, m): along the shin for a lower or higher impact. */
  impactOffset?: THREE.Vector3;
  /** Start the bowler's clip this far in (s): how much of the run-up is shown. */
  clipStart?: number;
}): Delivery {
  const { bowler, batter, ball, bowlerMeta, batterMeta } = opts;
  const clipStart = opts.clipStart ?? 0;
  const bowlClip = bowler.clips.find((c) => c.name === (opts.clip ?? 'bowl'))!;
  const offB = clipOffset(bowlClip);
  const bowl = bowler.mixer!.clipAction(bowlClip);
  bowl.setLoop(THREE.LoopOnce, 1);
  bowl.clampWhenFinished = true;
  bowler.mixer!.stopAllAction();
  bowl.play();
  bowl.paused = true;
  const stance = batter.mixer!.clipAction(batter.clips.find((c) => c.name === 'stance')!);
  const defClip = batter.clips.find((c) => c.name === 'defence')!;
  const offD = clipOffset(defClip);
  const defence = batter.mixer!.clipAction(defClip);
  batter.mixer!.stopAllAction();
  for (const a of [stance, defence]) {
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.play();
    a.paused = true;
  }

  // release point: the ball in the hand at the clip's release time; pad point from the batter's clip data
  const R = socketAt(bowler, bowl, bowlerMeta.release + offB, new THREE.Vector3());
  const skel = batter.root.getObjectByName('Skeleton') ?? batter.root;
  batter.root.updateMatrixWorld(true);
  const [px, py, pz] = batterMeta.pad_point;
  const Pd = skel.localToWorld(new THREE.Vector3(px, pz, -py));
  if (opts.impactOffset) Pd.add(opts.impactOffset);
  const plan = planDelivery(R, Pd, opts.flight);
  const spinner = opts.flight.speedKmh < 100 && Math.abs(opts.flight.deviation) > 1;

  const tRelease = bowlerMeta.release - clipStart;
  const tBounce = tRelease + plan.t1;
  const tImpact = tBounce + plan.t2;
  const tDefence = tImpact - batterMeta.impact;
  const duration = Math.max(bowlerMeta.duration - clipStart, tImpact + 2.5);
  const tmp = new THREE.Vector3();
  const spinAxis = new THREE.Vector3();
  const trailPts = Array.from({ length: TRAIL_N }, () => new THREE.Vector3());
  const TRAIL_T = 0.035; // the trail covers the last 35 ms of flight, about two frames of motion blur
  let lastT = -1;

  function ballAt(t: number, out: THREE.Vector3) {
    if (t < tRelease) return null;
    if (t < tImpact) return flightAt(plan, t - tRelease, out);
    const k = Math.min(plan.rebound.length - 1, (t - tImpact) / REB_DT);
    const i = Math.floor(k);
    return out.copy(plan.rebound[i]).lerp(plan.rebound[Math.min(i + 1, plan.rebound.length - 1)], k - i);
  }

  return {
    plan, tRelease, tBounce, tImpact, duration,
    setTime(t, camera) {
      bowl.time = THREE.MathUtils.clamp(t + clipStart + offB, 0, bowlClip.duration);
      bowler.mixer!.update(0);
      if (t < tDefence) {
        stance.enabled = true;
        stance.weight = 1;
        stance.time = 0;
        defence.enabled = false;
      } else {
        stance.enabled = false;
        defence.enabled = true;
        defence.weight = 1;
        defence.time = Math.min(t - tDefence + offD, defClip.duration);
      }
      batter.mixer!.update(0);
      bowler.root.updateMatrixWorld(true);
      const p = ballAt(t, tmp)?.clone() ?? null;
      const going = t >= tRelease && t < tImpact + 0.35;
      if (!p) {
        bowler.root.getObjectByName('ball_socket')!.getWorldPosition(tmp);
        ball.set(tmp);
        ball.trail(null);
      } else {
        // pace: backspin about the axis across the line of flight, ~18 rev/s; spin: ~30 rev/s about an axis
        // tilted along the line (side- and overspin)
        const dt = lastT >= 0 ? Math.max(0, t - lastT) : 0;
        if (spinner) spinAxis.set(-plan.v0.x, 0.45, -plan.v0.z).normalize().multiplyScalar(Math.sign(plan.spec.deviation));
        else spinAxis.set(plan.v0.z, 0, -plan.v0.x).normalize();
        ball.set(p, (t < tImpact ? (spinner ? 190 : 113) : 25) * dt, spinAxis);
        if (going && camera) {
          // sample the path back in time, but not past the release or across the pad
          const t0 = t >= tImpact ? tImpact : tRelease;
          const pts: THREE.Vector3[] = [];
          for (let i = 0; i < TRAIL_N; i++) {
            const ti = t - (i / (TRAIL_N - 1)) * TRAIL_T;
            if (ti < t0) break;
            const q = ballAt(ti, trailPts[i]);
            if (q) pts.push(q);
          }
          ball.trail(pts, camera);
        } else ball.trail(null);
      }
      lastT = t;
      return t < tRelease ? 'runup' : t < tImpact ? 'flight' : t < tImpact + 0.4 ? 'impact' : 'after';
    },
  };
}
