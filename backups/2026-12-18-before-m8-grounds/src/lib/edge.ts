// Bat and pad: where the ball meets the bat's inside edge and the front pad, found on the real meshes as they are
// posed at the moment of impact. An edge ball moves the batter a few centimetres so that the ball, on its own
// unchanged path, clips the inside edge just before the pad (bat first: can't be lbw), hits the pad just before the
// bat (pad first: lbw stands on ball tracking) or passes the edge by a whisker (no bat).
import * as THREE from 'three';
import { BALL_R } from './ball';
import { REB_DT, flightAt, reboundFrom, type Plan } from './delivery';

export type EdgeKind = 'bat' | 'pad' | 'miss';

export interface EdgeSetup {
  kind: EdgeKind;
  /** Move the batter by this (horizontal) so the first contact falls on the plan's impact point. */
  shift: THREE.Vector3;
  /** Ball centre at the second contact (the pad after the bat, the bat after the pad); the pad's for 'miss'. */
  second: THREE.Vector3 | null;
  /** Seconds from the first contact to the second. */
  gap: number;
  /** 'miss': how far the ball passed the inside edge (m). */
  clearance: number;
  /** Delivery times of the bat and pad contacts, relative to the impact (the first contact): bat null on a miss. */
  tBat: number | null;
  tPad: number;
  /** 'miss': when the ball passed closest to the bat, relative to the impact. */
  tPass: number | null;
}

/** Triangles near a point, in world space, from the visible meshes under root (skinned meshes as posed now). */
function trianglesNear(root: THREE.Object3D, near: THREE.Vector3, radius: number, keep: (m: THREE.Mesh) => boolean) {
  const out: number[] = [];
  const a = new THREE.Vector3();
  const r2 = radius * radius;
  root.updateWorldMatrix(true, true); // the bones above a socket too
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !keep(m)) return;
    const g = m.geometry as THREE.BufferGeometry;
    const pos = g.attributes.position;
    if (!pos) return;
    // vertices once (skinning is the cost), then the triangles that have a corner near the point
    const n = pos.count;
    const world = new Float32Array(n * 3);
    const near1 = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      m.getVertexPosition(i, a).applyMatrix4(m.matrixWorld);
      world[i * 3] = a.x; world[i * 3 + 1] = a.y; world[i * 3 + 2] = a.z;
      near1[i] = a.distanceToSquared(near) < r2 ? 1 : 0;
    }
    const idx = g.index;
    const tris = idx ? idx.count / 3 : n / 3;
    for (let t = 0; t < tris; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      if (!near1[i0] && !near1[i1] && !near1[i2]) continue;
      for (const i of [i0, i1, i2]) out.push(world[i * 3], world[i * 3 + 1], world[i * 3 + 2]);
    }
  });
  return new Float32Array(out);
}

/** The triangles that come within reach of a line along u: each triangle's extent across the line (along w and v,
 *  from the point O), so a sweep tests only those in its band. */
function banded(tris: Float32Array, O: THREE.Vector3, w: THREE.Vector3, v: THREE.Vector3) {
  const n = tris.length / 9;
  const ext = new Float32Array(n * 4);
  for (let t = 0; t < n; t++) {
    let w0 = Infinity, w1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < 3; k++) {
      const x = tris[t * 9 + k * 3] - O.x, y = tris[t * 9 + k * 3 + 1] - O.y, z = tris[t * 9 + k * 3 + 2] - O.z;
      const a = x * w.x + y * w.y + z * w.z, b = x * v.x + y * v.y + z * v.z;
      w0 = Math.min(w0, a); w1 = Math.max(w1, a); v0 = Math.min(v0, b); v1 = Math.max(v1, b);
    }
    ext[t * 4] = w0; ext[t * 4 + 1] = w1; ext[t * 4 + 2] = v0; ext[t * 4 + 3] = v1;
  }
  /** The triangles reaching into the band [lo, hi] across (along w), within +-r of the line (along v). */
  return (lo: number, hi: number, r: number) => {
    const keep: number[] = [];
    for (let t = 0; t < n; t++) {
      if (ext[t * 4 + 1] < lo || ext[t * 4] > hi || ext[t * 4 + 3] < -r || ext[t * 4 + 2] > r) continue;
      for (let k = 0; k < 9; k++) keep.push(tris[t * 9 + k]);
    }
    return new Float32Array(keep);
  };
}

/** First hit distance of a ray against flat triangles (Moller-Trumbore, both faces), or Infinity. */
function rayHit(tris: Float32Array, o: THREE.Vector3, d: THREE.Vector3, maxS: number) {
  let best = maxS;
  for (let i = 0; i < tris.length; i += 9) {
    const e1x = tris[i + 3] - tris[i], e1y = tris[i + 4] - tris[i + 1], e1z = tris[i + 5] - tris[i + 2];
    const e2x = tris[i + 6] - tris[i], e2y = tris[i + 7] - tris[i + 1], e2z = tris[i + 8] - tris[i + 2];
    const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det;
    const tx = o.x - tris[i], ty = o.y - tris[i + 1], tz = o.z - tris[i + 2];
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
    if (v < 0 || u + v > 1) continue;
    const s = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (s >= 0 && s < best) best = s;
  }
  return best;
}

/** How far a ball of radius r, its centre starting at c and moving along u, travels before it touches the
 *  triangles: rays from points over its leading half (the leading point, two rings, the silhouette). */
function sweep(tris: Float32Array, c: THREE.Vector3, u: THREE.Vector3, r: number, maxS: number) {
  const w = new THREE.Vector3(0, 1, 0).cross(u).normalize();
  const v = new THREE.Vector3().crossVectors(u, w);
  const o = new THREE.Vector3(), d = new THREE.Vector3();
  let best = rayHit(tris, o.copy(c).addScaledVector(u, r), u, maxS);
  for (const [ca, sa, n] of [[Math.cos(0.6), Math.sin(0.6), 6], [Math.cos(1.15), Math.sin(1.15), 8], [0, 1, 10]] as const) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      d.copy(w).multiplyScalar(Math.cos(a) * sa).addScaledVector(v, Math.sin(a) * sa).addScaledVector(u, ca);
      o.copy(c).addScaledVector(d, r);
      best = Math.min(best, rayHit(tris, o, u, best));
    }
  }
  return best < maxS ? best : Infinity;
}

/**
 * Stage an edge on this delivery: the batter already stands where his pad point meets the ball. Returns null when
 * the bat isn't near enough the pad at this height to give the wanted kind.
 * @param side +1 when the bat is to the +X side of the pad (left-hander), -1 for a right-hander.
 */
export function stageEdge(plan: Plan, batter: THREE.Object3D, bat: THREE.Object3D, want: EdgeKind, rnd = Math.random): EdgeSetup | null {
  const P = plan.impact;
  // the line of the ball into the pad: its velocity over the last 2 ms
  const T = plan.t1 + plan.t2;
  const vImp = P.clone().sub(flightAt(plan, T - 0.002, new THREE.Vector3())).divideScalar(0.002);
  const u = vImp.clone().normalize();
  const speed = vImp.length();
  const wl = new THREE.Vector3(0, 1, 0).cross(u).normalize(); // horizontal, across the line
  const batTris = trianglesNear(bat, P, 0.45, () => true);
  const bodyTris = trianglesNear(batter, P, 0.45, (m) => !isUnder(m, bat));
  lastScan = { bat: batTris.length / 9, body: bodyTris.length / 9, rows: [] };
  if (!batTris.length || !bodyTris.length) return null;
  const LEAD = 0.5, MAX = 1.2;
  const c = new THREE.Vector3();
  // the sweeps run along u, offset along wl: band the triangles across the line
  const vl = new THREE.Vector3().crossVectors(u, wl);
  const batBand = banded(batTris, P, wl, vl), bodyBand = banded(bodyTris, P, wl, vl);
  const at = (delta: number, r = BALL_R) => {
    c.copy(P).addScaledVector(wl, delta).addScaledVector(u, -LEAD);
    const m = r + 0.002;
    return {
      bat: sweep(batBand(delta - m, delta + m, m), c, u, r, MAX),
      body: sweep(bodyBand(delta - m, delta + m, m), c, u, r, MAX),
    };
  };
  // which way along `wl` is the bat from the pad? scan both ways from the pad point
  const rows: { delta: number; bat: number; body: number; near: number }[] = [];
  for (let k = -50; k <= 50; k++) {
    const delta = k * 0.004;
    const h = at(delta);
    rows.push({ delta, bat: h.bat, body: h.body, near: Number.isFinite(h.bat) ? Infinity : at(delta, BALL_R + 0.025).bat });
  }
  lastScan.rows = rows;
  const options: { delta: number; first: number; kind: EdgeKind; second: number; clearance: number }[] = [];
  for (const r of rows) {
    const b = r.bat, p = r.body;
    if (Number.isFinite(b) && Number.isFinite(p)) {
      // both on the ball's line: the nearer comes first, the other within a few centimetres after it
      // (at least 2.5 cm apart, so the two sounds read apart on the trace)
      const dz = Math.abs(b - p);
      if (dz < 0.025 || dz > 0.11) continue;
      options.push({ delta: r.delta, first: Math.min(b, p), kind: b < p ? 'bat' : 'pad', second: Math.max(b, p), clearance: 0 });
    } else if (Number.isFinite(b) && !Number.isFinite(p)) {
      // the bat only: an inside edge that a little deflection carries on to the pad (found below)
      options.push({ delta: r.delta, first: b, kind: 'bat', second: NaN, clearance: 0 });
    } else if (!Number.isFinite(b) && Number.isFinite(p) && Number.isFinite(r.near)) {
      // the pad, and the bat missed by under 2.5 cm
      options.push({ delta: r.delta, first: p, kind: 'miss', second: NaN, clearance: NaN });
    }
  }
  const pick = options.filter((o) => o.kind === want);
  if (!pick.length) return null;
  // the pad lies to this side (along wl) of the lines that find only the bat
  const padOnly = rows.filter((r) => Number.isFinite(r.body) && !Number.isFinite(r.bat));
  const padDelta = padOnly.length ? padOnly.reduce((a, r) => a + r.delta, 0) / padOnly.length : 0;
  for (const o of pick.sort(() => rnd() - 0.5)) {
    // ball centre at the first contact, in the scanned frame
    const first = P.clone().addScaledVector(wl, o.delta).addScaledVector(u, o.first - LEAD);
    let dist = 0;
    let dir = u.clone();
    if (o.kind === 'miss') {
      // how close it came: shrink the inflated radius until it no longer touches
      let lo = 0, hi = 0.025;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (Number.isFinite(at(o.delta, BALL_R + mid).bat)) hi = mid; else lo = mid;
      }
      if (hi < 0.005 || hi > 0.022) continue; // too close to see, or not close at all
      o.clearance = hi;
      o.second = at(o.delta, BALL_R + hi + 0.001).bat; // where it passes the edge
    } else if (Number.isFinite(o.second)) {
      dist = o.second - o.first; // both on the line
    } else {
      // an inside edge that only a deflection towards the pad carries on to it
      const toward = Math.sign(padDelta - o.delta) || 1;
      let found = false;
      for (const deg of [8, 12, 16, 20, 25]) {
        dir = u.clone().addScaledVector(wl, toward * Math.tan(THREE.MathUtils.degToRad(deg))).normalize();
        const s = sweep(bodyTris, first, dir, BALL_R, 0.14);
        if (Number.isFinite(s) && s > 0.012) { dist = s; found = true; break; }
      }
      if (!found) continue;
    }
    // move the body so that contact is the plan's impact point (the ball's own path is unchanged)
    const shift = P.clone().sub(first).setY(0);
    // speed off the first contact: an inside edge keeps half its pace, the pad soaks up most of it
    const gap = o.kind === 'miss' ? 0 : dist / (speed * (o.kind === 'bat' ? 0.55 : 0.22));
    return {
      kind: o.kind, shift, second: o.kind === 'miss' ? null : P.clone().addScaledVector(dir, dist), gap,
      clearance: o.clearance,
      tBat: o.kind === 'miss' ? null : o.kind === 'bat' ? 0 : gap,
      tPad: o.kind === 'bat' ? gap : 0,
      // (a pass behind the pad never happens: the pad stops the ball first)
      tPass: o.kind === 'miss' && Number.isFinite(o.second) && o.second < o.first ? (o.second - o.first) / speed : null,
    };
  }
  return null;
}

/** The last scan, for tuning: triangle counts and the hit distances across the line. */
export let lastScan: { bat: number; body: number; rows: { delta: number; bat: number; body: number; near: number }[] } = { bat: 0, body: 0, rows: [] };

function isUnder(o: THREE.Object3D, parent: THREE.Object3D) {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === parent) return true;
  return false;
}

/** The ball after the first contact: on to the second, then away (off the pad: soft and down; off the bat after the
 *  pad: up and in front, a bat-pad chance). Replaces the plan's rebound. */
export function edgeRebound(plan: Plan, e: EdgeSetup, hand: 1 | -1) {
  const P = plan.impact;
  if (!e.second) return plan.rebound;
  const lead: THREE.Vector3[] = [];
  const n = Math.max(1, Math.round(e.gap / REB_DT));
  for (let i = 0; i < n; i++) lead.push(P.clone().lerp(e.second, i / n));
  const v = e.kind === 'bat'
    ? new THREE.Vector3(-0.5 * hand, 0.7, 0.9)     // off the pad after the edge: drops in front
    : new THREE.Vector3(0.9 * hand, 2.6, 2.2);     // off the bat after the pad: balloons up towards short leg
  return reboundFrom(e.second, v, lead);
}

// ---------------------------------------------------------------------------------------------- outside edges
// Caught behind and stumpings: the ball on its own path past the bat's OUTER edge. The batter moves a few
// centimetres so the ball grazes the edge (a nick), passes it by a whisker (no bat; or no bat, but a noise as it goes
// by: the bat brushing the pad), or beats it by a hand's width (a stumping chance). Nothing of the body is in the way.

export type NickKind = 'nick' | 'clear' | 'brush';

export interface NickSetup {
  kind: NickKind;
  /** Move the batter by this (horizontal) so the contact (or the closest pass) is the plan's impact point. */
  shift: THREE.Vector3;
  /** How far the ball passed the edge (m); 0 for a nick. */
  clearance: number;
  /** 'brush': the bat brushing the pad, seconds after (+) or before (-) the ball passed the edge. */
  tNoise: number | null;
  /** A nick: where it touched, along the blade from the toe (0..1) and across from the outside edge (0..1). */
  spot: { along: number; across: number } | null;
  /** The ball's direction after the bat (a nick turns it a degree or few), and its speed there (m/s). */
  dir: THREE.Vector3;
  speed: number;
}

/**
 * Stage an outside edge, a near miss or a clean beat on this delivery (the batter posed at the impact).
 * @param gap the near miss's clearance range (m): 5-22 mm for an edge-or-not, more for a ball that beats the bat.
 */
export function stageNick(
  plan: Plan, batter: THREE.Object3D, bat: THREE.Object3D, want: NickKind, rnd = Math.random, gap: [number, number] = [0.005, 0.022],
): NickSetup | null {
  const P = plan.impact;
  const T = plan.t1 + plan.t2;
  const vImp = P.clone().sub(flightAt(plan, T - 0.002, new THREE.Vector3())).divideScalar(0.002);
  const u = vImp.clone().normalize();
  const speed = vImp.length();
  const wl = new THREE.Vector3(0, 1, 0).cross(u).normalize();
  const batTris = trianglesNear(bat, P, 0.75, () => true);
  const bodyTris = trianglesNear(batter, P, 0.75, (m) => !isUnder(m, bat));
  if (!batTris.length) return null;
  const LEAD = 0.5, MAX = 1.3;
  const c = new THREE.Vector3();
  const vl = new THREE.Vector3().crossVectors(u, wl);
  const batBand = banded(batTris, P, wl, vl), bodyBand = banded(bodyTris, P, wl, vl);
  const at = (delta: number, r = BALL_R) => {
    c.copy(P).addScaledVector(wl, delta).addScaledVector(u, -LEAD);
    const m = r + 0.002;
    return {
      bat: sweep(batBand(delta - m, delta + m, m), c, u, r, MAX),
      body: bodyTris.length ? sweep(bodyBand(delta - BALL_R - 0.002, delta + BALL_R + 0.002, BALL_R + 0.002), c, u, BALL_R, MAX) : Infinity,
    };
  };
  const rows: { delta: number; bat: number; body: number }[] = [];
  for (let k = -95; k <= 95; k++) {
    const delta = k * 0.004;
    const h = at(delta);
    rows.push({ delta, bat: h.bat, body: h.body });
  }
  const batRows = rows.filter((r) => Number.isFinite(r.bat));
  if (!batRows.length) return null;
  const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;
  const bodyRows = rows.filter((r) => Number.isFinite(r.body) && !Number.isFinite(r.bat));
  const padDelta = bodyRows.length ? mean(bodyRows.map((r) => r.delta)) : 0;
  // the outer edge: the bat's contact row farthest from the pad
  const side = Math.sign(mean(batRows.map((r) => r.delta)) - padDelta) || 1;
  const edge = batRows.reduce((a, r) => (r.delta * side > a.delta * side ? r : a));
  if (want === 'nick') {
    // a thin edge: within 6 mm of the outermost contact, and nothing of the body on the line after it
    const cands = batRows.filter((r) => (edge.delta - r.delta) * side <= 0.0061 && !Number.isFinite(r.body));
    if (!cands.length) return null;
    const o = cands[Math.floor(rnd() * cands.length)];
    const first = P.clone().addScaledVector(wl, o.delta).addScaledVector(u, o.bat - LEAD);
    // the touch on the bat: the ball's surface towards the bat, in the bat's frame (toe at the origin, handle up +Y,
    // the width along X)
    const touch = first.clone().addScaledVector(wl, -side * BALL_R);
    bat.updateWorldMatrix(true, false);
    const local = bat.worldToLocal(touch.clone());
    const along = THREE.MathUtils.clamp(local.y / 0.6, 0.03, 0.97);
    const across = THREE.MathUtils.clamp((local.x + 0.053) / 0.106, 0, 1);
    // a thin edge turns it a degree or few away from the bat and takes a little pace off
    const deg = 1.2 + rnd() * 2.8;
    const dir = u.clone().addScaledVector(wl, side * Math.tan(THREE.MathUtils.degToRad(deg))).normalize();
    return {
      kind: 'nick', shift: P.clone().sub(first).setY(0), clearance: 0, tNoise: null,
      spot: { along, across: side > 0 ? across : 1 - across }, dir, speed: speed * 0.93,
    };
  }
  // past the edge: no bat, no body, and the bat within `gap` of the ball
  const outer = rows.filter((r) => (r.delta - edge.delta) * side > 0 && !Number.isFinite(r.bat) && !Number.isFinite(r.body));
  const opts: { delta: number; clear: number; s: number }[] = [];
  for (const r of outer) {
    if (!Number.isFinite(at(r.delta, BALL_R + gap[1] + 0.004).bat)) continue; // too far from the bat
    let lo = 0, hi = gap[1] + 0.004;
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) / 2;
      if (Number.isFinite(at(r.delta, BALL_R + mid).bat)) hi = mid; else lo = mid;
    }
    if (hi < gap[0] || hi > gap[1]) continue;
    opts.push({ delta: r.delta, clear: hi, s: at(r.delta, BALL_R + hi + 0.001).bat });
  }
  if (!opts.length) return null;
  const o = opts[Math.floor(rnd() * opts.length)];
  const pass = P.clone().addScaledVector(wl, o.delta).addScaledVector(u, o.s - LEAD);
  // the bat brushing the pad: a dull noise a little before or after the ball goes by
  const tNoise = want === 'brush' ? (rnd() < 0.6 ? 1 : -1) * (0.008 + rnd() * 0.016) : null;
  return { kind: want, shift: P.clone().sub(pass).setY(0), clearance: o.clear, tNoise, spot: null, dir: u.clone(), speed };
}

/** The ball from `P` (now) on to `E` in `T` seconds under gravity, sampled for the plan's rebound, then held there
 *  (the caller puts it in the keeper's gloves from the take). */
export function carryTo(P: THREE.Vector3, E: THREE.Vector3, T: number) {
  const g = 9.81;
  const v0 = E.clone().sub(P).divideScalar(T);
  v0.y += 0.5 * g * T;
  const out: THREE.Vector3[] = [];
  const n = Math.max(1, Math.round(T / REB_DT));
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * T;
    out.push(new THREE.Vector3(P.x + v0.x * t, P.y + v0.y * t - 0.5 * g * t * t, P.z + v0.z * t));
  }
  for (let i = 0; i < 240 * 3; i++) out.push(E.clone());
  return out;
}
