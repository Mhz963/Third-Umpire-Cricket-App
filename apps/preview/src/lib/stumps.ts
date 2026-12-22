import * as THREE from 'three';
import { loadGLB, fixMaterials } from './assets';
import { addPatch } from './patch';
import { FIELD } from './field';

export interface Wicket {
  root: THREE.Object3D;
  /** Light the LEDs (bails dislodged): they flash red until switched off. */
  setLit(on: boolean): void;
  update(t: number): void;
  /** A ball hitting the stumps (ball tracking): both bails fly, the stump it hits leans back. `hit` is where the
   *  ball's centre meets the stumps' plane (x across, y up, in the wicket's frame) and its velocity there; `s` is
   *  seconds since contact. null (or s <= 0) puts everything back. */
  knock(hit: { x: number; y: number; vel: THREE.Vector3 } | null, s?: number): void;
}

const G = 9.81;
const BAIL_REST_Y = 0.012; // a bail lying on the turf

const LED_RED = new THREE.Color(1.0, 0.015, 0.008);

/** Tournament colour on the stumps' branded panels (texture alpha = accent mask). */
function patchStumpAccent(mat: THREE.MeshStandardMaterial, accent: THREE.Color) {
  const u = { stumpAccent: { value: accent } };
  addPatch(mat, 'stumps:accent', (shader) => {
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 stumpAccent;')
      .replace('#include <map_fragment>', `#ifdef USE_MAP
vec4 sd = texture2D(map, vMapUv);
diffuseColor.rgb *= mix(sd.rgb, stumpAccent, sd.a);
#endif`);
  });
}

let proto: Promise<THREE.Object3D> | null = null;

/** Both wickets. Batter's end at -Z (front facing the bowler, +Z); bowler's end at +Z, turned around. */
export async function createWickets(renderer: THREE.WebGLRenderer, accentHex = '#1f3fbf'): Promise<Wicket[]> {
  proto ??= loadGLB(renderer, '/assets/props/stumps.glb').then((g) => {
    fixMaterials(g.scene);
    return g.scene;
  });
  const src = await proto;
  const accent = new THREE.Color(accentHex);
  const out: Wicket[] = [];
  for (const end of [-1, 1]) {
    const root = src.clone(true);
    root.name = end < 0 ? 'wicket_batter' : 'wicket_bowler';
    root.position.z = end * FIELD.stumpsZ;
    if (end > 0) root.rotation.y = Math.PI;
    const leds: THREE.MeshStandardMaterial[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      m.material = mat;
      if (mat.name === 'stump') patchStumpAccent(mat, accent);
      if (mat.name === 'stump_led' || mat.name === 'bail_led') {
        mat.emissive.copy(LED_RED);
        mat.emissiveIntensity = 0;
        leds.push(mat);
      }
    });
    let lit = false;
    let t0 = 0;
    // rest poses, for knock() to start from and to put back
    const parts = ['bail_off', 'bail_leg', 'stump_off', 'stump_middle', 'stump_leg'].map((n) => {
      const o = root.getObjectByName(n)!;
      return { o, p: o.position.clone(), q: o.quaternion.clone() };
    });
    const [bailOff, bailLeg, ...stumps] = parts;
    const STUMP_X = [-0.0953, 0, 0.0953];
    const q = new THREE.Quaternion(), tilt = new THREE.Quaternion(), v = new THREE.Vector3(), ax = new THREE.Vector3();
    out.push({
      root,
      knock(hit, s = 0) {
        for (const r of parts) { r.o.position.copy(r.p); r.o.quaternion.copy(r.q); }
        if (!hit || s <= 0) return;
        const speed = hit.vel.length();
        const k = THREE.MathUtils.clamp(speed / 30, 0.5, 1.3); // ~1.3 for a quick, ~0.7 for a spinner
        // bails: thrown up and on the way the ball was going, apart from where it struck
        for (const [i, b] of [bailOff, bailLeg].entries()) {
          const away = b.p.x - hit.x;
          // the bail over the stump that was hit goes hardest; the other is mostly knocked out of its groove
          const near = THREE.MathUtils.clamp(1 - Math.abs(away) / 0.2, 0.35, 1) * (i ? 0.93 : 1.07);
          const lift = (2.0 + 0.9 * k + (hit.y > 0.62 ? 0.7 : 0)) * (0.55 + 0.45 * near);
          v.set(away * 5 + hit.vel.x * 0.08, lift, (hit.vel.z * 0.11 - 0.4) * (0.45 + 0.55 * near));
          const land = (v.y + Math.sqrt(v.y * v.y + 2 * G * (b.p.y - BAIL_REST_Y))) / G;
          const sl = Math.min(s, land);
          b.o.position.set(b.p.x + v.x * sl, Math.max(BAIL_REST_Y, b.p.y + v.y * sl - 0.5 * G * sl * sl), b.p.z + v.z * sl);
          ax.set(i ? 0.35 : -0.3, 0.25, 1).normalize();
          b.o.quaternion.copy(q.setFromAxisAngle(ax, (i ? -19 : 23) * k * (0.5 + 0.5 * near) * sl)).multiply(b.q);
        }
        // the stump nearest the ball leans back about its base, quick then settling
        let si = 0;
        for (let i = 1; i < 3; i++) if (Math.abs(STUMP_X[i] - hit.x) < Math.abs(STUMP_X[si] - hit.x)) si = i;
        const st = stumps[si];
        const ang = 0.2 * k * (1 - Math.exp(-s / 0.05));
        // about the horizontal axis square to the ball's way (straight down the pitch: about X, leaning back)
        ax.set(hit.vel.z, 0, -hit.vel.x);
        if (ax.lengthSq() < 1e-6) ax.set(-1, 0, 0);
        tilt.setFromAxisAngle(ax.normalize(), ang);
        // rotate about the stump's foot (ground level under its pivot)
        const base = v.set(st.p.x, 0, st.p.z);
        st.o.position.copy(st.p).sub(base).applyQuaternion(tilt).add(base);
        st.o.quaternion.copy(tilt).multiply(st.q);
      },
      setLit(on) {
        lit = on;
        t0 = performance.now() / 1000;
        if (!on) for (const m of leds) { m.emissiveIntensity = 0; m.color.setRGB(1, 1, 1); }
      },
      update(t) {
        if (!lit) return;
        const k = Math.floor((t - t0) * 7) % 2 === 0 ? 1 : 0.15; // ~3.5 Hz flash
        for (const m of leds) {
          m.emissiveIntensity = 1.15 * k; // brighter turns orange under ACES
          m.color.setRGB(1 - 0.6 * k, 1 - 0.98 * k, 1 - 0.98 * k);
        }
      },
    });
  }
  return out;
}
