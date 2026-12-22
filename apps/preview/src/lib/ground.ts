import * as THREE from 'three';
import { addPatch } from './patch';
import { loadKTX2Async } from './assets';
import { FIELD, ovalPoint } from './field';
import { ADS, drawAdvert } from './ads';

/** Shared GLSL helpers: hashing and value noise (used by the ground, stands and crowd shaders). */
export const NOISE_GLSL = /* glsl */ `
float ucHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float ucNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(ucHash(i), ucHash(i + vec2(1, 0)), u.x), mix(ucHash(i + vec2(0, 1)), ucHash(i + vec2(1, 1)), u.x), u.y);
}
float ucFbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * ucNoise(p); p *= 2.03; a *= 0.5; } return s; }
`;

/** Analytic, anti-aliased white paint: distance d to a line centre, half width hw. */
const LINES_GLSL = /* glsl */ `
float ucLine(float d, float hw) { float w = fwidth(d) * 0.75 + 1e-4; return 1.0 - smoothstep(hw - w, hw + w, abs(d)); }
float ucSeg(float d, float hw, float a, float lo, float hi) {
  float w = fwidth(a) * 0.75 + 1e-4;
  return ucLine(d, hw) * smoothstep(lo - w, lo + w, a) * (1.0 - smoothstep(hi - w, hi + w, a));
}
`;

/** Ground textures are KTX2 (tools/assets/pack.mjs), encoded Y-flipped so the UVs match the source images. */
async function loadTex(renderer: THREE.WebGLRenderer, url: string, srgb: boolean, repeat: boolean, aniso = 8) {
  const t = await loadKTX2Async(renderer, url, srgb);
  t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export interface Ground {
  group: THREE.Group;
  material: THREE.MeshStandardMaterial;
  uniforms: Record<string, THREE.IUniform>;
  /** Dress the strip for the day's pitch: colour, grass left on it, dusty patches, cracks and roughness. */
  setPitch(look: { tint: [number, number, number]; grass: number; dry: number; cracks: number; rough: number }): void;
}

/** The playing surface: outfield with mowing stripes, the square, the pitch strip, creases and the 30-yard circle. */
export async function createGround(renderer: THREE.WebGLRenderer): Promise<Ground> {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const [grassMap, grassNrm, pitchMap, pitchNrm] = await Promise.all([
    loadTex(renderer, '/tex/grass_a.ktx2', true, true, aniso),
    loadTex(renderer, '/tex/grass_n.ktx2', false, true, aniso),
    loadTex(renderer, '/tex/pitch_a.ktx2', true, false, aniso),
    loadTex(renderer, '/tex/pitch_n.ktx2', false, false, aniso),
  ]);
  const uniforms: Record<string, THREE.IUniform> = {
    grassMap: { value: grassMap },
    grassNrm: { value: grassNrm },
    pitchMap: { value: pitchMap },
    pitchNrm: { value: pitchNrm },
    stripeAmp: { value: 0.2 },
    grassTint: { value: new THREE.Color(1.0, 1.0, 1.0) },
    pitchTint: { value: new THREE.Vector3(1, 1, 1) },
    pitchGrass: { value: 0.05 },
    pitchDry: { value: 0.15 },
    pitchCracks: { value: 0.05 },
    pitchRough: { value: 0.72 },
  };
  const F = FIELD;
  const material = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0.0, name: 'ground' });
  addPatch(material, 'ground', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGPos;
uniform sampler2D grassMap, grassNrm, pitchMap, pitchNrm;
uniform float stripeAmp;
uniform vec3 grassTint;
uniform vec3 pitchTint;
uniform float pitchGrass, pitchDry, pitchCracks, pitchRough;
${NOISE_GLSL}
${LINES_GLSL}
float gPaint = 0.0;
float gSoil = 0.0;
vec3 gNrmW = vec3(0.0, 1.0, 0.0);
`,
      )
      .replace(
        '#include <map_fragment>',
        `{
  vec2 P = vGPos.xz;
  vec3 V = normalize(cameraPosition - vGPos);
  // --- outfield turf: tiled blades, broken up by large-scale colour variation
  vec2 gUv = P / ${F.grassTile.toFixed(3)};
  vec3 grass = texture2D(grassMap, gUv).rgb;
  vec3 grass2 = texture2D(grassMap, gUv * 0.37 + vec2(0.31, 0.77)).rgb;
  grass = mix(grass, grass2, 0.35);
  float macro = ucFbm(P * 0.035);
  float patchy = ucFbm(P * 0.21 + 7.0);
  grass *= (0.78 + 0.45 * macro) * (0.93 + 0.14 * patchy);
  grass = mix(grass, grass * vec3(1.18, 1.08, 0.7), smoothstep(0.62, 0.85, ucFbm(P * 0.08 + 3.0)) * 0.5);
  grass *= vec3(1.25, 1.32, 1.05) * grassTint;
  // --- mowing stripes along the pitch: shade flips with the viewing direction, strongest at grazing angles
  float sid = floor(P.x / ${F.stripeW.toFixed(2)} + 0.5);
  float sgn = mod(sid, 2.0) * 2.0 - 1.0;
  vec2 vxz = normalize(V.xz + vec2(1e-4));
  float graze = 1.0 - abs(V.y);
  float stripe = sgn * vxz.y * (0.35 + 0.65 * graze);
  // cross-cut: weaker bands across the ground
  float cid = floor(P.y / ${(F.stripeW * 2).toFixed(2)} + 0.5);
  float cs = (mod(cid, 2.0) * 2.0 - 1.0) * vxz.x * (0.35 + 0.65 * graze);
  grass *= 1.0 + stripeAmp * stripe + stripeAmp * 0.35 * cs;
  vec3 albedo = grass;
  // --- the square: closer-mown turf; each strip mown in its own direction, a few used strips worn at the ends
  vec2 sq = abs(P) - vec2(${F.squareHalf[0].toFixed(2)}, ${F.squareHalf[1].toFixed(2)});
  float inSq = 1.0 - smoothstep(-0.2, 0.2, max(sq.x, sq.y) + 0.15 * (ucNoise(P * 1.3) - 0.5));
  float strip = floor((P.x + ${F.pitchHalfW.toFixed(3)}) / ${(F.pitchHalfW * 2).toFixed(3)});
  float sv = ucHash(vec2(strip, 3.7));
  float sdir = (mod(strip, 2.0) * 2.0 - 1.0) * vxz.y * (0.4 + 0.6 * graze);
  vec3 sqTurf = grass * vec3(1.06, 1.05, 0.9) * (1.0 + 0.12 * sdir) * (0.97 + 0.05 * sv);
  // used strips: slightly paler, drier turf
  float used = step(0.55, sv) * step(0.5, abs(strip)) * step(abs(strip), 3.5);
  sqTurf *= mix(vec3(1.0), vec3(1.08, 1.04, 0.86), used * (0.6 + 0.4 * ucNoise(P * 0.7)));
  albedo = mix(albedo, sqTurf, inSq);
  // --- today's pitch
  vec2 pUv = vec2(P.x / ${F.texW.toFixed(3)} + 0.5, P.y / ${F.texL.toFixed(3)} + 0.5);
  vec3 soil = texture2D(pitchMap, pUv).rgb * vec3(0.56, 0.48, 0.36) * pitchTint;
  // the day's pitch: grass left on it (a green seamer), dusty paler patches that grow towards the bowlers' landing
  // areas (a dry turner), and cracks (a hard, fast one)
  // live grass: an even, fine covering (cut short and rolled), a touch thicker in places
  vec3 blades = texture2D(grassMap, P * 2.4).rgb * vec3(0.62, 0.86, 0.48);
  float tuft = smoothstep(0.2, 0.75, ucNoise(P * 26.0)) * (0.75 + 0.25 * ucNoise(P * vec2(1.4, 0.5)));
  soil = mix(soil, soil * vec3(0.86, 0.98, 0.72), pitchGrass * 0.55);
  soil = mix(soil, blades, pitchGrass * (0.25 + 0.5 * tuft));
  float ends = smoothstep(4.5, 1.2, abs(abs(P.y) - 8.6));
  float dust = pitchDry * smoothstep(0.42, 0.85, ucNoise(P * vec2(2.3, 0.9)) + 0.3 * ends + 0.15 * ucNoise(P * 9.0));
  soil = mix(soil, soil * vec3(1.16, 1.08, 0.9) + vec3(0.025, 0.02, 0.012), dust);
  float cn = ucNoise(P * vec2(4.6, 3.1)) * 0.65 + ucNoise(P * vec2(13.0, 9.0)) * 0.35;
  float crack = (1.0 - smoothstep(0.0, 0.022, abs(cn - 0.6))) * step(0.45, ucNoise(P * 1.7 + 4.0));
  soil *= 1.0 - 0.6 * pitchCracks * crack;
  float edgeN = 0.025 * (ucNoise(P * vec2(14.0, 3.0)) - 0.5);
  float inPitch = (1.0 - smoothstep(${(F.pitchHalfW - 0.04).toFixed(3)}, ${(F.pitchHalfW + 0.05).toFixed(3)}, abs(P.x) + edgeN))
                * (1.0 - smoothstep(${(F.stripHalfL - 0.15).toFixed(2)}, ${(F.stripHalfL + 0.1).toFixed(2)}, abs(P.y) + edgeN * 2.0));
  albedo = mix(albedo, soil, inPitch);
  gSoil = inPitch;
  // --- creases (both ends)
  float hw = ${F.lineHalfW.toFixed(3)};
  float paint = 0.0;
  for (int e = 0; e < 2; e++) {
    float s = e == 0 ? -1.0 : 1.0;
    float zs = s * ${F.stumpsZ.toFixed(3)};
    // Law 7.2: the popping crease is the back edge of its marking, so the paint runs forward of it (towards the
    // other end): a heel or bat on the paint is not behind the line
    float zp = s * ${(F.poppingZ - F.lineHalfW).toFixed(3)};
    float zb = s * ${(F.poppingZ + F.returnBack).toFixed(3)};
    float zpl = s * ${F.poppingZ.toFixed(3)};
    paint = max(paint, ucSeg(P.y - zs, hw, P.x, -${F.bowlingHalf.toFixed(2)}, ${F.bowlingHalf.toFixed(2)}));
    paint = max(paint, ucSeg(P.y - zp, hw, P.x, -${F.poppingHalf.toFixed(2)}, ${F.poppingHalf.toFixed(2)}));
    float za = min(zpl, zb), zbb = max(zpl, zb);
    paint = max(paint, ucSeg(abs(P.x) - ${F.returnX.toFixed(2)}, hw, P.y, za - hw, zbb));
    float zw0 = min(zpl, zpl - s * ${F.wideLen.toFixed(2)}), zw1 = max(zpl, zpl - s * ${F.wideLen.toFixed(2)});
    paint = max(paint, ucSeg(abs(P.x) - ${F.wideX.toFixed(2)}, hw * 0.8, P.y, zw0, zw1));
    // (the protected area's marker lines, 1 ft either side of the middle, aren't painted: just the two wide lines,
    // the user's call, 22 December 2026)
  }
  // scuffed paint: worn where the soil is dug up
  float wear = smoothstep(0.55, 0.25, dot(soil, vec3(0.33))) * inPitch;
  paint *= (1.0 - 0.75 * wear) * (0.82 + 0.18 * ucNoise(P * 40.0));
  // --- 30-yard circle: dashed white line around both middle stumps
  float zc = clamp(P.y, -${F.stumpsZ.toFixed(2)}, ${F.stumpsZ.toFixed(2)});
  float dCap = length(P - vec2(0.0, zc)) - ${F.circle.toFixed(2)};
  float ang = abs(P.y) <= ${F.stumpsZ.toFixed(2)} ? P.y : sign(P.y) * (${F.stumpsZ.toFixed(2)} + atan(abs(P.y) - ${F.stumpsZ.toFixed(2)}, abs(P.x)) * ${F.circle.toFixed(2)});
  float dash = step(0.45, fract(ang / 2.2 + 0.1));
  paint = max(paint, ucLine(dCap, 0.04) * dash * 0.9);
  gPaint = paint;
  albedo = mix(albedo, vec3(0.86, 0.86, 0.84), paint);
  diffuseColor.rgb *= albedo;
  // --- normals: tangent space (u = +x, v = +z) -> world
  vec3 ng = texture2D(grassNrm, gUv).xyz * 2.0 - 1.0;
  vec3 np = texture2D(pitchNrm, pUv).xyz * 2.0 - 1.0;
  vec3 nt = normalize(mix(ng * vec3(1.0, 1.0, 1.4), np, inPitch));
  nt = normalize(mix(nt, vec3(0.0, 0.0, 1.0), paint * 0.8));
  gNrmW = normalize(vec3(nt.x, nt.z, nt.y));
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, pitchRough, gSoil);
roughnessFactor = mix(roughnessFactor, 0.55, gPaint);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `normal = normalize((viewMatrix * vec4(gNrmW, 0.0)).xyz);`,
      );
  });

  const group = new THREE.Group();
  group.name = 'ground';
  // field disc out to the stands; fine rings near the middle keep the varyings accurate
  const geo = new THREE.CircleGeometry(F.standsR + 2, 160, 0, Math.PI * 2);
  geo.rotateX(-Math.PI / 2);
  const field = new THREE.Mesh(geo, material);
  field.receiveShadow = true;
  field.name = 'field';
  group.add(field);

  group.add(createRope());
  return {
    group, material, uniforms,
    setPitch(look) {
      (uniforms.pitchTint.value as THREE.Vector3).set(...look.tint);
      uniforms.pitchGrass.value = look.grass;
      uniforms.pitchDry.value = look.dry;
      uniforms.pitchCracks.value = look.cracks;
      uniforms.pitchRough.value = look.rough;
    },
  };
}

/** The rope's cushion: the panels of the ad inventory, end to end. */
function cushionTexture() {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 128;
  const g = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  const draw = () => {
    const w = c.width / ADS.rope.length;
    ADS.rope.forEach((a, i) => {
      drawAdvert(g, a, i * w, 0, w, c.height, { font: 52, onLoad: draw });
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(i * w, 0, 3, c.height);
    });
    // a white skirt along the foot of the cushion: the boundary's edge on the grass, as the TV umpire sees it
    g.fillStyle = '#f2f2ee';
    g.fillRect(0, c.height - 12, c.width, 12);
    t.needsUpdate = true;
  };
  draw();
  return t;
}

/** Boundary cushion: a triangular foam rope with sponsor print, around the oval. */
function createRope() {
  const [ax, az] = FIELD.boundary;
  // profile in (outward offset, height): branded slope faces the field
  const prof: [number, number, number][] = [
    [-0.26, 0.0, 0.0],
    [-0.2, 0.08, 0.2],
    [-0.06, 0.29, 0.85],
    [0.0, 0.32, 1.0],
    [0.06, 0.3, 1.0],
    [0.14, 0.0, 1.0],
  ];
  const segs = 720;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let len = 0;
  let prev: [number, number] | null = null;
  const panelLen = 34; // metres for the whole sponsor strip
  for (let i = 0; i <= segs; i++) {
    const t = (i / segs) * Math.PI * 2;
    const [x, z, nx, nz] = ovalPoint(t, ax, az);
    if (prev) len += Math.hypot(x - prev[0], z - prev[1]);
    prev = [x, z];
    for (const [o, h, v] of prof) {
      pos.push(x + nx * o, h, z + nz * o);
      uv.push(len / panelLen, v);
    }
  }
  const P = prof.length;
  for (let i = 0; i < segs; i++) {
    for (let k = 0; k < P - 1; k++) {
      const a = i * P + k;
      const b = (i + 1) * P + k;
      // (wound so the faces, and their normals, point out of the cushion: the branded slope faces the field)
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const tex = cushionTexture();
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, name: 'rope' });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'rope';
  return mesh;
}
