// Thermal imaging for the edge checks: the picture as a white-hot heat camera sees it. Players glow grey by how warm
// each part of them is (skin hottest; kit, gloves, pads, the bat cooler), the ground and the stumps are cold, the
// stands are dropped for a black sky, and wherever the ball touched (bat, pad) there is a bright mark from the
// friction. The scene's own materials, lights and sky are put back by off().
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

export function createThermal(scene: THREE.Scene): Thermal {
  const uniforms = {
    uSpot: { value: Array.from({ length: MAX_SPOTS }, () => new THREE.Vector3(0, -100, 0)) },
    uSpotK: { value: new Array(MAX_SPOTS).fill(0) },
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
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vThW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvThW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vThW;
uniform vec3 uSpot[${MAX_SPOTS}];
uniform float uSpotK[${MAX_SPOTS}];`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
// the ball's mark: white hot where it pressed in (the surface is a ball's radius from its centre), fading out
// over a couple of centimetres round it
float hot = 0.0;
for (int i = 0; i < ${MAX_SPOTS}; i++) {
  float d = distance(vThW, uSpot[i]);
  hot = max(hot, uSpotK[i] * (1.0 - smoothstep(0.034, 0.056, d)));
}
totalEmissiveRadiance += vec3(hot * 2.4);`);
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
      o.spots.slice(0, MAX_SPOTS).forEach((s, i) => { uniforms.uSpot.value[i].copy(s.at); uniforms.uSpotK.value[i] = s.k; });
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
      for (const h of hidden) h.o.visible = h.visible;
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
