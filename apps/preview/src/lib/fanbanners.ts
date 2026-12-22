// Fans' banners in the stands: a cloth "AVAILABLE FOR PROMOTION" held up on two poles by spectators in the front rows,
// rippling and swaying, waved harder when the crowd is on its feet (the user, 22 December 2026: "add a banner in
// audience saying available for promotion in a waving banner"). The cloth carries the grass panels' artwork
// (banners.ts) and goes into the seats of whichever ground is on, in spots the game's shots look at (found by
// projecting the stands into each shot):
//   - under the big screen, where the crowd cutaway closes in on it after a wicket (main.ts, bannerCam); also behind
//     the keeper and slips fuming at a wrong not out
//   - square of the striker's crease on the off side, behind the run-out replay's crease camera and the bowler's kick
//   - behind the striker on the leg side, behind the batter given out wrongly
//   - square leg, behind the bowler's kick seen from the other side
import * as THREE from 'three';
import type { SeatSpot, Stadium } from './stadium';
import { promoTexture } from './banners';
import { applyStadiumShadow } from './shadow';

export interface FanBanner {
  /** The cloth and its two poles, swaying. */
  group: THREE.Group;
  /** Its middle when still, and the way it faces: level, towards the middle of the ground. */
  centre: THREE.Vector3;
  normal: THREE.Vector3;
  width: number;
  height: number;
}

export interface FanBanners {
  group: THREE.Group;
  /** The ones in this ground's seats, the one under the big screen first. */
  list: FanBanner[];
  /** Into the seats of this ground (one in a spot with no seats near it is left out). */
  place(stadium: Stadium): void;
  /** `excite`: the crowd's 0..1 (quiet to on its feet). */
  update(t: number, excite: number): void;
  dispose(): void;
}

/** The cloth (m), and its grid: fine enough for the ripples. */
const W = 5.2, H = 1.5, NX = 26, NY = 6;
/** Its lower edge this far above the row's floor (over the heads in front, standing), its middle this far in front
 *  of the holders. */
const LOW = 1.25, FRONT = 0.35;
/** The poles: held at about 0.6 m by the fans standing behind, reaching a little above the cloth. */
const POLE_FOOT = 0.6, POLE_OVER = 0.3;
/** Where they go: the stands' angle in degrees (0 is +x, the leg side; 90 is behind the striker; 180 the off side)
 *  and a row counted from the front. Each takes the nearest seat with a spectator's spot within 9 degrees. */
const SPOTS: { a: number; row: number }[] = [
  { a: 131, row: 0 }, // under the big screen (135); the slips' shot sees 124-138
  { a: 171, row: 0 }, // across from the run-out crease camera (164-176); the kick's side-on shot, one way (168-180)
  { a: 41.5, row: 0 }, // the batter's rage shot (40-52), on the clear side of him (46 is right behind his head)
  { a: 9, row: 0 },   // the kick's side-on shot, the other way (8-20), beside the bowler (14 is right behind him)
];

/** The seat to hold one up from: the nearest to the spot (a row off counting as 2.5 m along the stand) with the row's
 *  seats running on a metre past both of the banner's ends, so it never hangs off the end of a stand or in front of
 *  a building. */
function findSeat(seats: SeatSpot[], aDeg: number, row: number) {
  const a0 = THREE.MathUtils.degToRad(aDeg), reach = THREE.MathUtils.degToRad(9);
  const wrap = (d: number) => Math.atan2(Math.sin(d), Math.cos(d));
  // each front-tier row's seats by angle, sorted
  const rows = new Map<number, number[]>();
  for (const s of seats) {
    if (s.tier !== 0) continue;
    let r = rows.get(s.row);
    if (!r) rows.set(s.row, (r = []));
    r.push(Math.atan2(-s.z, s.x));
  }
  for (const r of rows.values()) r.sort((x, y) => x - y);
  const seated = (arr: number[], a: number, tol: number) => {
    let lo = 0, hi = arr.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (arr[m] < a) lo = m + 1;
      else hi = m;
    }
    return [lo - 1, lo, 0, arr.length - 1].some((i) => i >= 0 && i < arr.length && Math.abs(wrap(arr[i] - a)) < tol);
  };
  let best: SeatSpot | null = null, cost = Infinity;
  for (const s of seats) {
    if (s.tier !== 0) continue;
    const ang = Math.atan2(-s.z, s.x);
    const da = Math.abs(wrap(ang - a0));
    if (da > reach) continue;
    const rr = Math.hypot(s.x, s.z), half = (W / 2 + 1) / rr, tol = 0.8 / rr;
    const arr = rows.get(s.row)!;
    if (!seated(arr, wrap(ang - half), tol) || !seated(arr, wrap(ang + half), tol)) continue;
    const c = da * rr + Math.abs(s.row - row) * 2.5;
    if (c < cost) {
      cost = c;
      best = s;
    }
  }
  return best;
}

export function createFanBanners(): FanBanners {
  const group = new THREE.Group();
  group.name = 'fan_banners';
  const tex = promoTexture(W, H);
  const cloth = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88, metalness: 0, side: THREE.DoubleSide, name: 'fan_banner' });
  // light aluminium poles, so they show against the crowd
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.45, metalness: 0.5, name: 'fan_banner_pole' });
  const poleLen = H + POLE_OVER + LOW - POLE_FOOT;
  const poleGeo = new THREE.CylinderGeometry(0.03, 0.03, poleLen, 8);
  const list: (FanBanner & { geo: THREE.PlaneGeometry; base: Float32Array; yaw: number; tangent: THREE.Vector3; ph: number })[] = [];

  function clear() {
    for (const b of list) {
      group.remove(b.group);
      b.geo.dispose();
    }
    list.length = 0;
  }

  return {
    group,
    get list() { return list; },
    place(stadium) {
      clear();
      SPOTS.forEach((spot, i) => {
        const s = findSeat(stadium.seats, spot.a, spot.row);
        if (!s) return;
        const ang = Math.atan2(-s.z, s.x);
        const normal = new THREE.Vector3(-Math.cos(ang), 0, Math.sin(ang));
        const tangent = new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang));
        const centre = new THREE.Vector3(s.x, s.y + LOW + H / 2, s.z).addScaledVector(normal, FRONT);
        const geo = new THREE.PlaneGeometry(W, H, NX, NY);
        const g = new THREE.Group();
        g.name = `fan_banner_${i}`;
        const m = new THREE.Mesh(geo, cloth);
        m.name = 'cloth';
        g.add(m);
        for (const side of [-1, 1]) {
          const p = new THREE.Mesh(poleGeo, poleMat);
          p.name = 'pole';
          p.position.set(side * (W / 2 + 0.03), H / 2 + POLE_OVER - poleLen / 2, -0.02);
          g.add(p);
        }
        g.position.copy(centre);
        g.rotation.y = ang - Math.PI / 2; // the plane's front (+z) to the middle, its +x to the viewer's right
        applyStadiumShadow(g);
        group.add(g);
        list.push({
          group: g, centre, normal, width: W, height: H, geo, base: Float32Array.from(geo.attributes.position.array as Float32Array),
          yaw: ang - Math.PI / 2, tangent, ph: i * 2.39 + 0.7,
        });
      });
    },
    update(t, excite) {
      const e = THREE.MathUtils.clamp(excite, 0, 1);
      // the holders rock it and step it from side to side, a little when quiet, hard when the crowd is up
      const amp = 0.5 + 1.8 * e;
      const w = Math.PI * 2 * (0.42 + 0.35 * e);
      for (const b of list) {
        const ph = b.ph;
        b.group.position.copy(b.centre)
          .addScaledVector(b.tangent, 0.09 * amp * Math.sin(w * t + ph))
          .setY(b.centre.y + 0.035 * amp * Math.sin(2 * w * t + ph * 1.3));
        b.group.rotation.set(0, b.yaw, 0.03 * amp * Math.sin(w * t + ph + 1.1));
        // the cloth: pinned at the poles; long waves running across it and shorter slanting folds, freer along the
        // lower edge, over a slow billow
        const pos = b.geo.attributes.position as THREE.BufferAttribute;
        const arr = pos.array as Float32Array, base = b.base;
        const ripA = 0.06 + 0.07 * e, foldA = 0.035 + 0.03 * e, bilA = 0.12 + 0.08 * e, f = 0.75 + 0.8 * e;
        const bil = Math.sin(Math.PI * 2 * 0.21 * t + ph * 1.7);
        for (let i = 0; i < arr.length; i += 3) {
          const x0 = base[i], y0 = base[i + 1];
          const u = x0 / W + 0.5, v = y0 / H + 0.5;
          const pin = Math.sin(Math.PI * u);
          const free = 0.6 + 0.4 * (1 - v);
          const rip = ripA * pin * free * Math.sin(Math.PI * 2 * (1.3 * u - f * t) + ph);
          const fold = foldA * Math.sqrt(pin) * free * Math.sin(Math.PI * 2 * (3.4 * u + 0.9 * v - 1.4 * f * t) + ph * 2.1);
          arr[i] = x0;
          arr[i + 1] = y0 - 0.05 * pin * (1 - v);
          arr[i + 2] = rip + fold + bilA * pin * bil * (0.55 + 0.45 * v);
        }
        pos.needsUpdate = true;
        b.geo.computeVertexNormals();
      }
    },
    dispose() {
      clear();
      tex.dispose();
      cloth.dispose();
      poleMat.dispose();
      poleGeo.dispose();
    },
  };
}
