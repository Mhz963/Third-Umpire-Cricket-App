import * as THREE from 'three';

type Shader = THREE.WebGLProgramParametersWithUniforms;
type Patch = { key: string; apply: (shader: Shader) => void };

const PATCHES = new WeakMap<THREE.Material, Patch[]>();

/**
 * Several independent onBeforeCompile patches on one material (team kit, accent recolour, baked AO, ...).
 * A patch is identified by the part of its key before ':'; adding it again replaces it.
 * Note: Material.clone() does not copy patches; clone first, then patch.
 */
export function addPatch(mat: THREE.Material, key: string, apply: Patch['apply']) {
  let list = PATCHES.get(mat);
  if (!list) {
    list = [];
    PATCHES.set(mat, list);
  }
  const id = key.split(':')[0];
  const i = list.findIndex((p) => p.key.split(':')[0] === id);
  if (i >= 0) list[i] = { key, apply };
  else list.push({ key, apply });
  const l = list;
  mat.onBeforeCompile = (shader) => {
    for (const p of l) p.apply(shader);
  };
  mat.customProgramCacheKey = () => l.map((p) => p.key).join('|');
  mat.needsUpdate = true;
}

export function hasPatch(mat: THREE.Material, id: string) {
  return !!PATCHES.get(mat)?.some((p) => p.key.split(':')[0] === id);
}

const aoDirect = { value: 0.35 };

/**
 * Baked per-vertex AO (COLOR_0 from the Blender pipeline) applied to indirect light, and partly to direct light,
 * rather than multiplied into the albedo.
 */
export function applyBakedAO(root: THREE.Object3D, direct = 0.35) {
  aoDirect.value = direct;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry;
    const c = g.getAttribute('color');
    if (!c) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.vertexColors = false;
    if (!g.getAttribute('bakedAO')) g.setAttribute('bakedAO', c);
    if (hasPatch(mat, 'ao')) return;
    addPatch(mat, 'ao', (shader) => {
      shader.uniforms.aoDirect = aoDirect;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 bakedAO;\nvarying float vBakedAO;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBakedAO = bakedAO.r;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vBakedAO;\nuniform float aoDirect;')
        .replace(
          '#include <aomap_fragment>',
          `#include <aomap_fragment>
{
  float bao = clamp(vBakedAO, 0.0, 1.0);
  reflectedLight.indirectDiffuse *= bao;
  reflectedLight.indirectSpecular *= mix(1.0, bao, 0.8);
  reflectedLight.directDiffuse *= mix(1.0, bao, aoDirect);
  reflectedLight.directSpecular *= mix(1.0, bao, aoDirect);
}`,
        );
    });
  });
}
