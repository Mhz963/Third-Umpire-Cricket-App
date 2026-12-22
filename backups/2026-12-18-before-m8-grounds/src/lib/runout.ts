// Run-out at the striker's end, judged from square leg: the non-striker sprints for the crease and slides his bat
// in, point throws to the keeper standing up to the stumps, and the keeper breaks the wicket. Whether the bat was
// grounded behind the popping crease before the bails came off decides it. Everything is a function of time.
import * as THREE from 'three';
import type { Figure, Fielding } from './fielding';
import type { Ball } from './ball';
import type { Wicket } from './stumps';
import { FIELD } from './field';

/** From batter.json (slide) and keeper.json (stump), fielder.json (throw). */
export interface RunoutMeta {
  slide: { duration: number; speed: number; grounded: [number, number]; toe: [number, number, number, number][] };
  runSpeed: number;
  stump: { take: number; hit: number };
  throw: { release: number };
}
export interface RunoutSpec {
  /** Bat grounded behind the line this long after (+, out) or before (-, not out) the bails come off. */
  margin?: number;
}
export interface Runout {
  tHit: number;
  tSafe: number;
  out: boolean;
  duration: number;
  /** Pose the runner, keeper, thrower, ball and bails for time t (call after fielding.setTime). */
  setTime(t: number): void;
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
  const keeper = field.keeper, thrower = field.at('point');
  // close calls: 0.02-0.08 s is 13-50 cm of bat at the crease, judged by eye at full speed
  const margin = spec.margin ?? (Math.random() < 0.5 ? -1 : 1) * THREE.MathUtils.randFloat(0.02, 0.08);
  const tHit = T_HIT;
  const tSafe = tHit + margin;
  const t0Keeper = tHit - meta.stump.hit;
  const tTake = t0Keeper + meta.stump.take;
  const tRelease = tTake - THROW_FLIGHT;
  const t0Throw = tRelease - meta.throw.release;
  const tSlide = tSafe - TC;
  const toeTable = meta.slide.toe;
  const toeAt = (ct: number, out: THREE.Vector3) => {
    // [t, x, y, z] in armature space at 30 fps: the runner faces -Y and his left is +X
    const f = THREE.MathUtils.clamp(ct * 30, 0, toeTable.length - 1);
    const i = Math.min(Math.floor(f), toeTable.length - 2), k = f - i;
    const a = toeTable[i], b = toeTable[i + 1];
    return out.set(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k);
  };
  // the runner faces -Z (rotation pi): armature (x, y, z) lands at world root + (-x, z, y)
  const tmp = new THREE.Vector3();
  const slideZ = -FIELD.poppingZ - toeAt(TC, tmp).y;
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
  const place = () => {
    keeper.p.root.position.copy(KEEPER_UP);
    keeper.p.root.rotation.y = 0;
    const p = thrower.p.root.position;
    thrower.p.root.rotation.y = Math.atan2(KEEPER_UP.x - p.x, KEEPER_UP.z + 0.4 - p.z);
    runner.p.root.rotation.y = Math.PI;
  };
  place();
  keeper.drive.apply([{ clip: 'stump', t0: t0Keeper }], tTake);
  gloves(takeAt);
  thrower.drive.apply([{ clip: 'throw', t0: t0Throw }], tRelease);
  hand(thrower, 'r', releaseAt).y += 0.04;
  v0.subVectors(takeAt, releaseAt).multiplyScalar(1 / THROW_FLIGHT);
  v0.y += 0.5 * G * THROW_FLIGHT;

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
    tHit, tSafe, out: margin > 0, duration: tHit + 2.2,
    toe(t, out = new THREE.Vector3()) {
      const ct = t - tSlide;
      if (ct < 0) return out.set(NaN, NaN, NaN);
      toeAt(ct, out);
      return out.set(runner0.x - out.x, out.z, runner0.z + out.y);
    },
    setTime(t) {
      place();
      // runner: the run loop's phase is zero when the slide starts, so the two meet without a blend
      runner.p.root.position.copy(runner0);
      if (t < tSlide) runner.p.root.position.z += meta.runSpeed * (tSlide - t);
      runner.drive.apply([{ clip: 'run', t0: tSlide, loop: true }, { clip: 'slide', t0: tSlide }], t);
      keeper.drive.apply([{ clip: 'stump', t0: t0Keeper }], t);
      thrower.drive.apply([{ clip: 'ready', t0: 0, loop: true }, { clip: 'throw', t0: t0Throw, fade: 0.15 }], t);
      // ball: in the thrower's hand, in the air, then in the keeper's gloves
      if (t < tRelease) {
        hand(thrower, 'r', tmp);
        ball.set(tmp.setY(tmp.y + 0.04));
      } else if (t < tTake) {
        const s = t - tRelease;
        ball.set(tmp.copy(releaseAt).addScaledVector(v0, s).setY(releaseAt.y + v0.y * s - 0.5 * G * s * s), 0.35, spin);
      } else {
        ball.set(gloves(tmp));
      }
      ball.trail(null);
      // bails
      const s = Math.max(0, t - tHit);
      for (const b of bails) {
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
      for (const b of bails) {
        b.o.position.copy(b.p0);
        b.o.quaternion.copy(b.q0);
      }
      if (lit) wicket.setLit(false);
      lit = false;
    },
  };
}
