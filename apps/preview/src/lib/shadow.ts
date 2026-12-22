import * as THREE from 'three';
import { addPatch } from './patch';

/**
 * Analytic stadium shadow: the stands' roofline is an annulus (inner edge radius r, height h) with solid stands below
 * it, so a point is in the sun if its ray towards the sun passes through the opening. Each ground sets its own ring
 * (setVenue); for grounds whose stands vary in height it is the typical roofline.
 * Shared by every material in the ground so the shadow line lands consistently on grass, stands, crowd and players.
 * Only the sun (direct light) is attenuated; sky and bounce light are untouched.
 */
export const stadiumShadow = {
  sunDir: { value: new THREE.Vector3(0, 1, 0) },
  /** 0 = off, 1 = sun shadow from the roof (day), 2 = floodlight mask (night). */
  on: { value: 1 },
  /** Roof ring: leading-edge radius, height, the outer wall's radius, and the roof's fall per metre outwards. */
  roof: { value: new THREE.Vector4(94.0, 37.7, 120.0, 2.1 / 25.5) },
};

export const STADIUM_SHADOW_GLSL = /* glsl */ `
uniform vec3 ucSunDir;
uniform float ucShadowOn;
uniform vec4 ucRoof;
varying vec3 vUcWPos;
float ucStadiumShadow(vec3 p) {
  if (ucShadowOn < 0.5) return 1.0;
  if (ucShadowOn > 1.5) {
    // night: the floodlights are aimed into the bowl; the roof top and the outside of the stadium only get spill
    float rr = length(p.xz);
    // the roof falls from its leading edge towards the back wall (ucRoof.w metres per metre)
    float under = ucRoof.y - 1.1 - max(rr - ucRoof.x, 0.0) * ucRoof.w;
    float roofTop = smoothstep(under + 0.1, under + 0.6, p.y) * smoothstep(ucRoof.x - 2.0, ucRoof.x + 1.0, rr);
    float outside = smoothstep(ucRoof.z - 1.0, ucRoof.z + 1.5, rr);
    return 1.0 - 0.94 * max(roofTop, outside);
  }
  if (ucSunDir.y <= 0.02) return 0.0;
  // outside the stands (the land, the view beyond): the bowl's roof doesn't shade it
  if (length(p.xz) > ucRoof.z + 1.0) return 1.0;
  float t = (ucRoof.y - p.y) / ucSunDir.y;
  if (t <= 0.0) return 1.0;
  vec2 q = p.xz + ucSunDir.xz * t;
  float d = length(q) - ucRoof.x;
  float pen = 0.15 + t * 0.0055; // sun's disc (0.53 deg) -> penumbra grows with distance to the roof edge
  return 1.0 - smoothstep(-pen, pen, d);
}
`;

/** Add the stadium shadow to a standard/physical material (works with instancing and skinning). */
export function patchStadiumShadow(mat: THREE.Material) {
  addPatch(mat, 'stadiumShadow', (shader) => {
    shader.uniforms.ucSunDir = stadiumShadow.sunDir;
    shader.uniforms.ucShadowOn = stadiumShadow.on;
    shader.uniforms.ucRoof = stadiumShadow.roof;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vUcWPos;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 ucW = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  ucW = instanceMatrix * ucW;
#endif
  vUcWPos = (modelMatrix * ucW).xyz;
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${STADIUM_SHADOW_GLSL}`)
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
{
  float ucSh = ucStadiumShadow(vUcWPos);
  reflectedLight.directDiffuse *= ucSh;
  reflectedLight.directSpecular *= ucSh;
}`,
      );
  });
}

/** Patch every standard material under root (skips materials that are not lit). */
export function applyStadiumShadow(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) patchStadiumShadow(mat);
    }
  });
}
