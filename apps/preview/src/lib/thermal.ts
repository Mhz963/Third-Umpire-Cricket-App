// NOT USED since 22 December 2026: the user asked for the edge checks without Hotspot (edge detection only). Kept
// in case it comes back; nothing imports it, so it isn't in the build.
// Hotspot for the edge checks: the picture as the white-hot infra-red camera sees it. Players glow grey by how warm
// each part of them is (skin hottest; kit, gloves, pads, the bat cooler), the ground and the stumps are cold, the
// stands are dropped for a black sky, and wherever the ball touched (bat, pad) there is a small bright speck from the
// friction, where the ball's surface met it. The scene's own materials, lights and sky are put back by off().
import * as THREE from 'three';

/** How warm each of the players' materials reads, 0 (cold) .. 1 (hot); null hides it (alpha-mapped hair cards). */
const HEAT: Record<string, number | null> = {
  skin: 1.0, eyes: 0.85, 'eyebrows.blend': null, 'eyelashes.blend': null, 'hair.mask': null,
  kit_shirt: 0.62, kit_trousers: 0.55, spikes: 0.2, gloves: 0.66,
  helmet_shell: 0.26, helmet_liner: 0.45, helmet_trim: 0.26, grille_steel: 0.12,
  pads: 0.27, bat: 0.12,
};
const WARM_DEFAULT = 0.6;
const COLD = 0.07;
const MAX_SPOTS = 3;

export interface HeatSpot {
  /** The ball's centre at the contact (world). */
  at: THREE.Vector3;
  /** How bright the mark is, 0..1 (a thin edge leaves a fainter one). */
  k: number;
}

export interface ThermalOpts {
  /** Players and the ball: shaded by HEAT. */
  warm: THREE.Object3D[];
  /** Dropped from the picture (the stands, the crowd, the big screen, overlays). */
  hide: THREE.Object3D[];
  spots: HeatSpot[];
  camera: THREE.Camera;
}

export interface Thermal {
  readonly active: boolean;
  on(o: ThermalOpts): void;
  /** Keep the key light on the camera (call each frame while on). */
  update(camera: THREE.Camera): void;
  off(): void;
}

/** The speck: full white to SPECK_IN from the touch, gone by SPECK_OUT (metres). Without a surface found, the mark
 *  rings the ball's centre from its surface out (BALL_SURF: a ball's radius). */
const SPECK_IN = 0.006, SPECK_OUT = 0.017, BALL_SURF = 0.036;
const REACH = 0.09;
const sph = new THREE.Sphere();
const tri = new THREE.Triangle(), cp = new THREE.Vector3(), vA = new THREE.Vector3(), cen = new THREE.Vector3();
/** The nearest surface of these figures to a point (within REACH), or null: each nearby mesh skinned once as it is
 *  posed, then the closest point on each of its triangles that could come that close. */
function surfaceNear(at: THREE.Vector3, roots: THREE.Object3D[]): THREE.Vector3 | null {
  const near: THREE.Mesh[] = [];
  for (const r of roots) {
    // only the figures standing by it (skinning a whole field's bounds costs a frame)
    r.updateMatrixWorld(true);
    if (r.getWorldPosition(vA).setY(at.y).distanceTo(at) > 2.5) continue;
    r.traverse((x) => {
      const m = x as THREE.Mesh;
      if (!m.isMesh || !m.visible) return;
      const sk = m as THREE.SkinnedMesh;
      if (sk.isSkinnedMesh) sk.computeBoundingSphere(); // (its posed bounds: the cached one is stale)
      const bs = sk.isSkinnedMesh ? sk.boundingSphere : (m.geometry.boundingSphere ?? (m.geometry.computeBoundingSphere(), m.geometry.boundingSphere));
      if (!bs) return;
      sph.copy(bs).applyMatrix4(m.matrixWorld); // (both kept in the mesh's own space)
      // (not the ball itself, whose surface is always a radius away)
      if (sph.radius > 0.06 && sph.distanceToPoint(at) < REACH) near.push(m);
    });
  }
  let best: THREE.Vector3 | null = null, bestD = REACH;
  for (const m of near) {
    const pos = m.geometry.attributes.position, idx = m.geometry.index;
    const W = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      m.getVertexPosition(i, vA).applyMatrix4(m.matrixWorld);
      W[3 * i] = vA.x; W[3 * i + 1] = vA.y; W[3 * i + 2] = vA.z;
    }
    const n = idx ? idx.count / 3 : pos.count / 3;
    for (let t = 0; t < n; t++) {
      const a = idx ? idx.getX(3 * t) : 3 * t, b = idx ? idx.getX(3 * t + 1) : 3 * t + 1, c = idx ? idx.getX(3 * t + 2) : 3 * t + 2;
      tri.a.set(W[3 * a], W[3 * a + 1], W[3 * a + 2]);
      tri.b.set(W[3 * b], W[3 * b + 1], W[3 * b + 2]);
      tri.c.set(W[3 * c], W[3 * c + 1], W[3 * c + 2]);
      // a triangle whose bounding sphere stays further off than the best so far can't hold a nearer point
      cen.copy(tri.a).add(tri.b).add(tri.c).multiplyScalar(1 / 3);
      const rad = Math.sqrt(Math.max(cen.distanceToSquared(tri.a), cen.distanceToSquared(tri.b), cen.distanceToSquared(tri.c)));
      if (cen.distanceTo(at) - rad > bestD) continue;
      tri.closestPointToPoint(at, cp);
      const d = cp.distanceTo(at);
      if (d < bestD) { bestD = d; best = (best ?? new THREE.Vector3()).copy(cp); }
    }
  }
  return best;
}

export function createThermal(scene: THREE.Scene): Thermal {
  const uniforms = {
    uSpot: { value: Array.from({ length: MAX_SPOTS }, () => new THREE.Vector3(0, -100, 0)) },
    uSpotK: { value: new Array(MAX_SPOTS).fill(0) },
    /** Each mark's full-bright and fade-out radius from its centre. */
    uSpotR: { value: Array.from({ length: MAX_SPOTS }, () => new THREE.Vector2(SPECK_IN, SPECK_OUT)) },
  };
  const mats = new Map<number, THREE.MeshLambertMaterial>();
  const matFor = (heat: number) => {
    const key = Math.round(heat * 100);
    let m = mats.get(key);
    if (m) return m;
    const g = key / 100;
    m = new THREE.MeshLambertMaterial({ color: new THREE.Color(g, g, g), name: `thermal_${key}` });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uSpot = uniforms.uSpot;
      sh.uniforms.uSpotK = uniforms.uSpotK;
      sh.uniforms.uSpotR = uniforms.uSpotR;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vThW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvThW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vThW;
uniform vec3 uSpot[${MAX_SPOTS}];
uniform float uSpotK[${MAX_SPOTS}];
uniform vec2 uSpotR[${MAX_SPOTS}];`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
// the ball's mark: a small white-hot speck where it pressed in, fading out within a centimetre or so
float hot = 0.0;
for (int i = 0; i < ${MAX_SPOTS}; i++) {
  float d = distance(vThW, uSpot[i]);
  hot = max(hot, uSpotK[i] * (1.0 - smoothstep(uSpotR[i].x, uSpotR[i].y, d)));
}
totalEmissiveRadiance += vec3(hot * 3.2);`);
    };
    mats.set(key, m);
    return m;
  };

  const saved: { o: THREE.Mesh; material: THREE.Material | THREE.Material[]; visible: boolean }[] = [];
  const hidden: { o: THREE.Object3D; visible: boolean }[] = [];
  const lights: { l: THREE.Light; intensity: number }[] = [];
  let bg: THREE.Scene['background'] = null;
  let env: THREE.Texture | null = null;
  let fog: THREE.Scene['fog'] = null;
  const key = new THREE.DirectionalLight(0xffffff, 0);
  const amb = new THREE.AmbientLight(0xffffff, 0);
  key.name = 'thermal_key';
  amb.name = 'thermal_ambient';
  let active = false;

  const heatOf = (m: THREE.Material) => (m.name in HEAT ? HEAT[m.name] : WARM_DEFAULT);

  return {
    get active() { return active; },
    on(o) {
      if (active) this.off();
      active = true;
      bg = scene.background;
      env = scene.environment;
      fog = scene.fog;
      scene.background = new THREE.Color(0x000000);
      scene.environment = null;
      scene.fog = null;
      scene.traverse((x) => {
        const l = x as THREE.Light;
        if (l.isLight) { lights.push({ l, intensity: l.intensity }); l.intensity = 0; }
      });
      for (const h of o.hide) { hidden.push({ o: h, visible: h.visible }); h.visible = false; }
      const warm = new Set<THREE.Object3D>();
      for (const w of o.warm) w.traverse((x) => warm.add(x));
      scene.traverse((x) => {
        const m = x as THREE.Mesh;
        if (!m.isMesh) return;
        if ((m as THREE.InstancedMesh).isInstancedMesh) {
          hidden.push({ o: m, visible: m.visible });
          m.visible = false;
          return;
        }
        saved.push({ o: m, material: m.material, visible: m.visible });
        const src = Array.isArray(m.material) ? m.material[0] : m.material;
        const heat = warm.has(m) ? heatOf(src) : COLD;
        if (heat === null) { m.visible = false; return; }
        m.material = matFor(heat);
      });
      // each mark on the surface the ball touched: the nearest point of a warm figure to the ball's centre (found
      // before the materials change; the rays only look a few centimetres out)
      o.spots.slice(0, MAX_SPOTS).forEach((s, i) => {
        const hit = surfaceNear(s.at, o.warm);
        uniforms.uSpot.value[i].copy(hit ?? s.at);
        uniforms.uSpotR.value[i].set(hit ? SPECK_IN : BALL_SURF, hit ? SPECK_OUT : BALL_SURF + SPECK_OUT - SPECK_IN);
        uniforms.uSpotK.value[i] = s.k;
      });
      for (let i = o.spots.length; i < MAX_SPOTS; i++) uniforms.uSpotK.value[i] = 0;
      key.intensity = 1.7;
      amb.intensity = 0.22;
      scene.add(key, key.target, amb);
      this.update(o.camera);
    },
    update(camera) {
      if (!active) return;
      // lit from the lens, so what faces the camera reads warmest, as a heat picture's surfaces do
      camera.getWorldPosition(key.position);
      camera.getWorldDirection(key.target.position).add(key.position);
      key.target.updateMatrixWorld();
    },
    off() {
      if (!active) return;
      active = false;
      for (const s of saved) { s.o.material = s.material; s.o.visible = s.visible; }
      // newest first: an instanced mesh in the hide list is recorded twice (shown, then already hidden), and the
      // first record must win
      for (let i = hidden.length - 1; i >= 0; i--) hidden[i].o.visible = hidden[i].visible;
      for (const l of lights) l.l.intensity = l.intensity;
      saved.length = 0;
      hidden.length = 0;
      lights.length = 0;
      scene.remove(key, key.target, amb);
      scene.background = bg;
      scene.environment = env;
      scene.fog = fog;
    },
  };
}
