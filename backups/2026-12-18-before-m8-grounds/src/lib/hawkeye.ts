// Ball-tracking overlay for the DRS review, drawn like the broadcast graphic: a see-through blue band along the
// line of the stumps (the pitching zone), the tracked path in red from the hand through the bounce to the pad, and
// the predicted path in light blue from the pad to the stumps. The paths draw over the players, as a TV overlay does.
import * as THREE from 'three';
import { BALL_R } from './ball';
import { FIELD } from './field';
import { STUMP_HALF, flightAt, type Plan } from './delivery';

const G = 9.81;
const RADIAL = 14;
const RED = 0xe0231c;
/** The predicted path after the pad: light blue, as the ICC broadcast graphic draws it. */
const PREDICTED = 0x52c4ff;

interface Tube {
  mesh: THREE.Group;
  /** Show the path up to fraction f of its samples (0..1). */
  reveal(f: number): void;
  dispose(): void;
}

/** Its own light, so the paths read the same by day and under floodlights, like a TV overlay. Transparent (at
 *  full opacity) so it draws after the see-through pitching band; no depth test, so nothing hides it. */
function glossy(color: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color } },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      void main() {
        vN = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec3 vN;
      void main() {
        vec3 n = normalize(vN);
        vec3 l = normalize(vec3(-0.35, 0.85, 0.4));
        float diff = max(dot(n, l), 0.0);
        float spec = pow(max(dot(reflect(-l, n), vec3(0.0, 0.0, 1.0)), 0.0), 28.0);
        vec3 c = uColor * (0.42 + 0.68 * diff) + vec3(spec * 0.55);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

/** A tube along a polyline with parallel-transported frames (no twisting), plus a darker outline shell. */
function tube(points: THREE.Vector3[], radius: number, color: number, order: number): Tube {
  const n = points.length;
  const build = (r: number) => {
    const pos = new Float32Array(n * RADIAL * 3);
    const idx: number[] = [];
    const T = new THREE.Vector3();
    const N = new THREE.Vector3();
    const B = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(n - 1, i + 1)];
      T.subVectors(b, a).normalize();
      if (i === 0) {
        // start with the normal closest to world up
        N.set(0, 1, 0).addScaledVector(T, -T.y).normalize();
        if (N.lengthSq() < 1e-6) N.set(1, 0, 0);
      } else {
        N.addScaledVector(T, -N.dot(T)).normalize();
      }
      B.crossVectors(T, N);
      for (let j = 0; j < RADIAL; j++) {
        const ang = (j / RADIAL) * Math.PI * 2;
        tmp.copy(points[i]).addScaledVector(N, Math.cos(ang) * r).addScaledVector(B, Math.sin(ang) * r);
        pos.set([tmp.x, tmp.y, tmp.z], (i * RADIAL + j) * 3);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < RADIAL; j++) {
        const a = i * RADIAL + j;
        const b = i * RADIAL + ((j + 1) % RADIAL);
        const c = a + RADIAL;
        const d = b + RADIAL;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  const col = new THREE.Color(color);
  const body = new THREE.Mesh(build(radius), glossy(col));
  const edge = new THREE.Mesh(
    build(radius * 1.32),
    new THREE.MeshBasicMaterial({
      color: col.clone().multiplyScalar(0.22), side: THREE.BackSide,
      transparent: true, depthTest: false, depthWrite: false,
    }),
  );
  body.renderOrder = order + 1;
  edge.renderOrder = order;
  for (const m of [body, edge]) m.frustumCulled = false;
  const group = new THREE.Group();
  group.add(edge, body);
  const perSeg = RADIAL * 6;
  return {
    mesh: group,
    reveal(f) {
      const segs = Math.round(THREE.MathUtils.clamp(f, 0, 1) * (n - 1));
      body.geometry.setDrawRange(0, segs * perSeg);
      edge.geometry.setDrawRange(0, segs * perSeg);
      group.visible = segs > 0;
    },
    dispose() {
      for (const m of [body, edge]) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    },
  };
}

/** Points along the tracked flight: release to bounce, then bounce to pad, evenly spaced in time. */
function trackedPoints(p: Plan, perSecond = 240) {
  const pts: THREE.Vector3[] = [];
  const times: number[] = [];
  const n1 = Math.max(8, Math.round(p.t1 * perSecond));
  for (let i = 0; i <= n1; i++) {
    const s = (i / n1) * p.t1 * 0.99999; // the last sample lands on the bounce from the air side
    pts.push(flightAt(p, s, new THREE.Vector3()));
    times.push(s);
  }
  const n2 = p.t2 > 0 ? Math.max(4, Math.round(p.t2 * perSecond)) : 0; // a full toss has no second leg
  if (!n2) {
    pts.push(flightAt(p, p.t1, new THREE.Vector3()));
    times.push(p.t1);
  }
  for (let i = 1; i <= n2; i++) {
    const s = p.t1 + (i / n2) * p.t2;
    pts.push(flightAt(p, s, new THREE.Vector3()));
    times.push(s);
  }
  return { pts, times };
}

export interface HawkEye {
  group: THREE.Group;
  /** Build the overlay for a delivery (hidden until revealed). */
  load(plan: Plan): void;
  /** Tracked path up to `flightT` seconds after release; predicted path to fraction `predict` (0..1). */
  set(flightT: number, predict: number): void;
  /** Where the predicted ball is at fraction `predict` of its path (for the camera or a marker). */
  predictedAt(f: number, out: THREE.Vector3): THREE.Vector3;
  setVisible(v: boolean): void;
}

export function createHawkEye(): HawkEye {
  const group = new THREE.Group();
  group.name = 'hawkeye';
  group.visible = false;

  // the pitching zone: wicket to wicket, the width of the stumps
  const band = new THREE.Mesh(
    new THREE.PlaneGeometry(STUMP_HALF * 2, FIELD.stumpsZ * 2).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0x9fc0ff, transparent: true, opacity: 0.34, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }),
  );
  band.position.y = 0.004;
  band.renderOrder = 3;
  group.add(band);

  const predBall = new THREE.Mesh(new THREE.SphereGeometry(BALL_R * 1.12, 24, 16), glossy(new THREE.Color(0x8ad8ff)));
  predBall.renderOrder = 24;
  predBall.frustumCulled = false;
  group.add(predBall);

  let tracked: Tube | null = null;
  let predicted: Tube | null = null;
  let times: number[] = [];
  let pred: THREE.Vector3[] = [];

  const he: HawkEye = {
    group,
    load(plan) {
      for (const t of [tracked, predicted]) if (t) { group.remove(t.mesh); t.dispose(); }
      const tp = trackedPoints(plan);
      times = tp.times;
      tracked = tube(tp.pts, BALL_R, RED, 20);
      pred = plan.predicted;
      predicted = tube(pred, BALL_R, PREDICTED, 22);
      group.add(tracked.mesh, predicted.mesh);
      he.set(0, 0);
    },
    set(flightT, predict) {
      if (!tracked || !predicted) return;
      const total = times[times.length - 1];
      tracked.reveal(total > 0 ? THREE.MathUtils.clamp(flightT / total, 0, 1) : 0);
      predicted.reveal(predict);
      predBall.visible = predict > 0;
      if (predict > 0) he.predictedAt(predict, predBall.position);
    },
    predictedAt(f, out) {
      if (!pred.length) return out.set(0, 0, 0);
      const k = THREE.MathUtils.clamp(f, 0, 1) * (pred.length - 1);
      const i = Math.floor(k);
      return out.copy(pred[i]).lerp(pred[Math.min(i + 1, pred.length - 1)], k - i);
    },
    setVisible(v) {
      group.visible = v;
    },
  };
  return he;
}
