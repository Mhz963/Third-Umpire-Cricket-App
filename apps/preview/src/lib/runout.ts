// Run-out at the striker's end, judged from square leg: the non-striker sprints for the crease and slides his bat
// in, and either a fielder throws to the keeper standing up to the stumps, who breaks the wicket, or a fielder
// throws down the stumps direct. Whether the bat was grounded behind the popping crease before the bails came off
// decides it. Everything is a function of time.
import * as THREE from 'three';
import type { Figure, Fielding } from './fielding';
import { BALL_R, type Ball } from './ball';
import type { Wicket } from './stumps';
import { FIELD } from './field';

/** One way of getting the bat in (batter.json): the clip's bat-toe track, when it is on the turf, and the clip time
 *  the grounded toe is put on the line ('cross'; the slide's is TC) and its speed there. */
export interface SlideMeta {
  duration: number; speed: number; grounded: [number, number] | null; toe: [number, number, number, number][];
  cross?: number; cross_speed?: number;
}
/** From batter.json (slide, and the other styles: dive, fall) and keeper.json (stump), fielder.json (throw). */
export interface RunoutMeta {
  slide: SlideMeta;
  styles?: Record<string, SlideMeta>;
  runSpeed: number;
  stump: { take: number; hit: number };
  throw: { release: number };
}
/** keeper: thrown to the keeper, who breaks the wicket; direct: thrown down the stumps. */
export type RunoutKind = 'keeper' | 'direct';
export interface RunoutSpec {
  /** Bat grounded behind the line this long after (+, out) or before (-, not out) the bails come off. */
  margin?: number;
  kind?: RunoutKind;
  /** Who throws (a fielding position: point, cover, mid-off, mid-on, gully). */
  from?: string;
  /** How the runner gets home: 'slide' (the bat slid in on the run), 'dive' (a full-length dive), 'fall' (he stumbles
   *  and goes down, the bat shoved out); one at random if absent. The user's list, 22 December 2026: "different
   *  scenarios and different styles diving batsmen, falling, etc." */
  style?: string;
}
/** Who throws at the stumps direct: in front of the square-leg umpire, or on the off side across from him. */
export const DIRECT_FROM = ['point', 'cover', 'mid-off', 'mid-on', 'gully'];
export interface Runout {
  tHit: number;
  tSafe: number;
  out: boolean;
  duration: number;
  kind: RunoutKind;
  /** The runner's style (and his clip). */
  style: string;
  /** The thrower's label, his release, and the throw's flight time. */
  from: string;
  tRelease: number;
  flight: number;
  /** Where the throw came from (world): the replay's TV camera looks along it. */
  origin: THREE.Vector3;
  /** Pose the runner, keeper, thrower, ball and bails for time t (call after fielding.setTime). From `react` on (a
   *  wrong not-out), the keeper and the thrower fume at the umpire (keeper.json, fielder.json 'angry'). */
  setTime(t: number, react?: number): void;
  /** The runner's bat toe at time t (world), for the replay's line check. */
  toe(t: number, out?: THREE.Vector3): THREE.Vector3;
  /** Put the bails back, lights off. */
  reset(): void;
}

const G = 9.81;
const KEEPER_UP = new THREE.Vector3(0, 0, -FIELD.stumpsZ - 0.76); // keeper.json stump.bails: 0.76 m in front of him
const RUNNER_X = 0.7;      // runs on the square-leg side of the pitch, between the stumps and the umpire
const TC = 0.45;           // slide-clip time at which the grounded bat toe crosses the line (grounded 0.33-0.63)
const T_HIT = 3.2;         // bails off this long into the incident
const THROW_FLIGHT = 0.72; // point to the keeper's gloves (about 20 m, flat)

export function createRunout(
  field: Fielding, runner: Figure, ball: Ball, wicket: Wicket, meta: RunoutMeta, spec: RunoutSpec = {},
): Runout {
  const kind: RunoutKind = spec.kind ?? 'keeper';
  const from = spec.from ?? (kind === 'direct' ? DIRECT_FROM[Math.floor(Math.random() * DIRECT_FROM.length)] : 'point');
  const keeper = field.keeper, thrower = field.at(from);
  const styles = { slide: meta.slide, ...(meta.styles ?? {}) } as Record<string, SlideMeta>;
  const names = Object.keys(styles).filter((k) => runner.drive.has(k));
  const style = spec.style && names.includes(spec.style) ? spec.style : names[Math.floor(Math.random() * names.length)] ?? 'slide';
  const sm = styles[style] ?? meta.slide;
  // close calls: 0.02-0.08 s is 13-50 cm of bat at the crease, judged by eye at full speed. The margin is in the slide's
  // seconds: a dive's or a fall's toe is slower at the line, so the same distance takes longer
  const slow = sm.cross_speed && sm.cross_speed > 0.5 ? meta.runSpeed / sm.cross_speed : 1;
  const margin = (spec.margin ?? (Math.random() < 0.5 ? -1 : 1) * THREE.MathUtils.randFloat(0.02, 0.08)) * slow;
  const tHit = T_HIT;
  const tSafe = tHit + margin;
  const t0Keeper = tHit - meta.stump.hit;
  const tTake = t0Keeper + meta.stump.take;
  // a direct hit: somewhere on the stumps, below the bails, from his spot (a flat throw at about 27 m/s)
  const aim = new THREE.Vector3(THREE.MathUtils.randFloat(-0.1, 0.1), THREE.MathUtils.randFloat(0.22, 0.6), -FIELD.stumpsZ);
  const spot = thrower.p.root.position;
  const flight = kind === 'direct' ? THREE.MathUtils.clamp(spot.distanceTo(aim) / 27, 0.45, 1.1) : THROW_FLIGHT;
  const tRelease = (kind === 'direct' ? tHit : tTake) - flight;
  const t0Throw = tRelease - meta.throw.release;
  const tSlide = tSafe - (sm.cross ?? TC);
  const toeTable = sm.toe;
  const toeAt = (ct: number, out: THREE.Vector3) => {
    // [t, x, y, z] in armature space at 30 fps: the runner faces -Y and his left is +X
    const f = THREE.MathUtils.clamp(ct * 30, 0, toeTable.length - 1);
    const i = Math.min(Math.floor(f), toeTable.length - 2), k = f - i;
    const a = toeTable[i], b = toeTable[i + 1];
    return out.set(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k);
  };
  // the runner faces -Z (rotation pi): armature (x, y, z) lands at world root + (-x, z, y)
  const tmp = new THREE.Vector3();
  const slideZ = -FIELD.poppingZ - toeAt(sm.cross ?? TC, tmp).y;
  const runner0 = new THREE.Vector3(RUNNER_X, 0, slideZ);

  // the thrower turns to the keeper; the ball's flight is fitted between his hand at release and the gloves at the take
  const takeAt = new THREE.Vector3(), releaseAt = new THREE.Vector3(), v0 = new THREE.Vector3();
  const hand = (f: Figure, side: 'l' | 'r', out: THREE.Vector3) => {
    f.p.root.updateMatrixWorld(true);
    return f.p.root.getObjectByName(`hand_${side}`)!.getWorldPosition(out);
  };
  const gloves = (out: THREE.Vector3) => {
    hand(keeper, 'l', out);
    return out.add(hand(keeper, 'r', tmp)).multiplyScalar(0.5).add(tmp.set(0, -0.02, 0.06));
  };
  // a direct hit: the keeper waits a stride off to the side, clear of the throw, his gloves down
  const KEEPER_ASIDE = new THREE.Vector3(spot.x < 0 ? 1.1 : -1.1, 0, -FIELD.stumpsZ - 1.25);
  const place = () => {
    if (kind === 'direct') {
      keeper.p.root.position.copy(KEEPER_ASIDE);
      keeper.p.root.rotation.y = Math.atan2(spot.x - KEEPER_ASIDE.x, spot.z - KEEPER_ASIDE.z) * 0.5;
    } else {
      keeper.p.root.position.copy(KEEPER_UP);
      keeper.p.root.rotation.y = 0;
    }
    const p = thrower.p.root.position;
    thrower.p.root.rotation.y = kind === 'direct' ? Math.atan2(aim.x - p.x, aim.z - p.z) : Math.atan2(KEEPER_UP.x - p.x, KEEPER_UP.z + 0.4 - p.z);
    runner.p.root.rotation.y = Math.PI;
  };
  place();
  if (kind === 'direct') takeAt.copy(aim);
  else {
    keeper.drive.apply([{ clip: 'stump', t0: t0Keeper }], tTake);
    gloves(takeAt);
  }
  thrower.drive.apply([{ clip: 'throw', t0: t0Throw }], tRelease);
  hand(thrower, 'r', releaseAt).y += 0.04;
  const origin = releaseAt.clone();
  v0.subVectors(takeAt, releaseAt).multiplyScalar(1 / flight);
  v0.y += 0.5 * G * flight;
  // a direct hit: the ball's velocity at the stumps (in the wicket's frame, which is the world's at this end), and
  // where it goes after: up off the stump and on, dropping to the turf
  const vHit = v0.clone().setY(v0.y - G * flight);
  const vOff = new THREE.Vector3(vHit.x * 0.22, Math.abs(vHit.y) * 0.25 + 1.4, vHit.z * 0.22);
  const after = (s: number, out: THREE.Vector3) => {
    // one bounce, then rolling to a stop
    const t1 = (vOff.y + Math.sqrt(vOff.y * vOff.y + 2 * G * (aim.y - BALL_R))) / G;
    if (s < t1) return out.copy(aim).addScaledVector(vOff, s).setY(aim.y + vOff.y * s - 0.5 * G * s * s);
    const roll = Math.min(s - t1, 1.2);
    const d = t1 + roll * (1 - roll / 2.4) * 0.6;
    return out.copy(aim).addScaledVector(vOff, d).setY(BALL_R);
  };

  // bails: knocked up and away from the keeper's gloves, spinning
  const bails = ['bail_off', 'bail_leg'].map((n, i) => {
    const o = wicket.root.getObjectByName(n)!;
    return {
      o, p0: o.position.clone(), q0: o.quaternion.clone(),
      v: new THREE.Vector3(i ? 0.55 : -0.45, 2.3 + 0.3 * i, 1.6 - 0.25 * i),
      axis: new THREE.Vector3(i ? 0.3 : -0.4, 0.2, 1).normalize(), w: i ? -17 : 21,
    };
  });
  const q = new THREE.Quaternion();
  let lit = false;
  const spin = new THREE.Vector3(1, 0, 0);

  return {
    tHit, tSafe, out: margin > 0, duration: tHit + 2.2, kind, style, from, tRelease, flight, origin,
    toe(t, out = new THREE.Vector3()) {
      const ct = t - tSlide;
      if (ct < 0) return out.set(NaN, NaN, NaN);
      toeAt(ct, out);
      return out.set(runner0.x - out.x, out.z, runner0.z + out.y);
    },
    setTime(t, react) {
      place();
      const fume = (f: Figure, segs: { clip: string; t0: number; loop?: boolean; fade?: number }[]) =>
        react !== undefined && f.drive.has('angry') ? [...segs, { clip: 'angry', t0: react, fade: 0.3 }] : segs;
      // runner: the run loop's phase is zero when the slide starts, so the two meet without a blend
      runner.p.root.position.copy(runner0);
      if (t < tSlide) runner.p.root.position.z += meta.runSpeed * (tSlide - t);
      runner.drive.apply([{ clip: 'run', t0: tSlide, loop: true }, { clip: style, t0: tSlide }], t);
      if (kind === 'direct') keeper.drive.apply(fume(keeper, [{ clip: 'crouch', t0: 0, loop: true }]), t);
      else keeper.drive.apply(fume(keeper, [{ clip: 'stump', t0: t0Keeper }]), t);
      thrower.drive.apply(fume(thrower, [{ clip: 'ready', t0: 0, loop: true }, { clip: 'throw', t0: t0Throw, fade: 0.15 }]), t);
      // ball: in the thrower's hand, in the air, then in the keeper's gloves (or off the stumps)
      const tEnd = kind === 'direct' ? tHit : tTake;
      if (t < tRelease) {
        hand(thrower, 'r', tmp);
        ball.set(tmp.setY(tmp.y + 0.04));
      } else if (t < tEnd) {
        const s = t - tRelease;
        ball.set(tmp.copy(releaseAt).addScaledVector(v0, s).setY(releaseAt.y + v0.y * s - 0.5 * G * s * s), 0.35, spin);
      } else if (kind === 'direct') {
        ball.set(after(t - tEnd, tmp), 0.2, spin);
      } else {
        ball.set(gloves(tmp));
      }
      ball.trail(null);
      // bails (and, hit direct, a stump knocked back)
      const s = Math.max(0, t - tHit);
      if (kind === 'direct') {
        wicket.knock(s > 0 ? { x: aim.x, y: aim.y, vel: vHit } : null, s);
      } else for (const b of bails) {
        if (s <= 0) {
          b.o.position.copy(b.p0);
          b.o.quaternion.copy(b.q0);
          continue;
        }
        const y = b.p0.y + b.v.y * s - 0.5 * G * s * s;
        const land = (b.v.y + Math.sqrt(b.v.y * b.v.y + 2 * G * (b.p0.y - 0.012))) / G; // time to reach the turf
        const sl = Math.min(s, land);
        b.o.position.set(b.p0.x + b.v.x * sl, Math.max(0.012, y), b.p0.z + b.v.z * sl);
        b.o.quaternion.copy(q.setFromAxisAngle(b.axis, b.w * sl)).multiply(b.q0);
      }
      const on = t >= tHit;
      if (on !== lit) {
        lit = on;
        wicket.setLit(on);
      }
    },
    reset() {
      wicket.knock(null);
      for (const b of bails) {
        b.o.position.copy(b.p0);
        b.o.quaternion.copy(b.q0);
      }
      if (lit) wicket.setLit(false);
      lit = false;
    },
  };
}
