import * as THREE from 'three';
import { STADIUM_SHADOW_GLSL, stadiumShadow } from './shadow';
import type { SeatSpot } from './stadium';
import { loadKTX2Async } from './assets';

interface CrowdMeta {
  people: number;
  cols: number;
  rows: number;
  frames: string[];
  frame_m: [number, number];
  tintable: number[];
}

export interface Crowd {
  mesh: THREE.InstancedMesh;
  count: number;
  /** 0 = quiet, 1 = everyone on their feet (a wicket, a six). Eases towards the target. */
  excite(target: number): void;
  /** Where the excitement is now, on its way to the target. */
  readonly level: number;
  setShirts(colours: string[], weights: number[]): void;
  setLighting(ambient: THREE.Color, sun: THREE.Color): void;
  update(t: number, dt: number): void;
  dispose(): void;
}

/** Deterministic hash noise for occupancy clustering. */
function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const VERT = /* glsl */ `
attribute float aSprite;
attribute float aPhase;
attribute vec3 aShirt;
uniform float uTime;
uniform float uExcite;
uniform vec2 uGrid; // atlas columns, rows
varying vec2 vUv;
varying vec3 vShirt;
varying vec3 vUcWPos;
varying float vFrame;
varying float vLam;
uniform vec3 ucSunDir;
void main() {
  float ph = aPhase;
  // each spectator re-decides what they are doing every ~1.5 s
  float slot = floor(uTime * 0.65 + ph * 7.0);
  float r = fract(sin(ph * 91.7 + slot * 13.1) * 43758.5453);
  float frame = 0.0;
  if (r < uExcite * 0.7) frame = 2.0;
  else if (r < uExcite * 0.7 + 0.10 + uExcite * 0.25) frame = 1.0;
  vec3 p = position;
  float speed = frame > 1.5 ? 9.0 : (frame > 0.5 ? 6.0 : 1.7);
  float amp = frame > 1.5 ? 0.07 : (frame > 0.5 ? 0.025 : 0.012);
  p.y += amp * (0.5 + 0.5 * sin(uTime * speed + ph * 40.0));
  vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vUcWPos = w.xyz;
  // a seated spectator is lit from the front when the sun is behind the camera, back-lit when it is behind them
  vec3 fwd = normalize(mat3(modelMatrix * instanceMatrix) * vec3(0.0, 0.0, 1.0));
  vLam = 0.3 + 0.7 * clamp(0.5 + 0.6 * dot(fwd, ucSunDir), 0.0, 1.0);
  gl_Position = projectionMatrix * viewMatrix * w;
  float col = mod(aSprite, uGrid.x);
  float row = floor(aSprite / uGrid.x) * 3.0 + frame;
  vUv = vec2((col + uv.x) / uGrid.x, (uGrid.y - 1.0 - row + uv.y) / uGrid.y);
  vShirt = aShirt;
  vFrame = frame;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform sampler2D uMask;
uniform vec3 uAmbient;
uniform vec3 uSun;
varying vec2 vUv;
varying vec3 vShirt;
varying float vFrame;
varying float vLam;
${STADIUM_SHADOW_GLSL}
void main() {
  vec4 c = texture2D(uAtlas, vUv);
  if (c.a < 0.08) discard;
  float m = texture2D(uMask, vUv).r;
  vec3 albedo = c.rgb * mix(vec3(1.0), vShirt / 0.78, m);
  float sh = ucStadiumShadow(vUcWPos);
  gl_FragColor = vec4(albedo * (uAmbient + uSun * (sh * vLam)), c.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The spectators' sprite atlas, loaded once for every ground. */
let atlasJob: Promise<[CrowdMeta, THREE.Texture, THREE.Texture]> | null = null;
function crowdAtlas(renderer: THREE.WebGLRenderer) {
  atlasJob ??= (async () => {
    const meta = (await fetch('/assets/stadium/crowd.json').then((r) => r.json())) as CrowdMeta;
    // KTX2 with mipmaps (tools/assets/pack.mjs), encoded Y-flipped so the atlas rects in crowd.json still apply
    const [atlas, mask] = await Promise.all([
      loadKTX2Async(renderer, '/assets/stadium/crowd_a.ktx2', true),
      loadKTX2Async(renderer, '/assets/stadium/crowd_m.ktx2', false),
    ]);
    for (const t of [atlas, mask]) t.anisotropy = 4;
    return [meta, atlas, mask] as [CrowdMeta, THREE.Texture, THREE.Texture];
  })();
  atlasJob.catch(() => { atlasJob = null; });
  return atlasJob;
}

/** A crowd in the given seats; `density` thins it (1 = the usual full house). */
export async function createCrowd(renderer: THREE.WebGLRenderer, seats: SeatSpot[], density = 1): Promise<Crowd> {
  const [meta, atlas, mask] = await crowdAtlas(renderer);
  // occupancy: fuller low down, with clustered gaps
  const taken = seats.filter((s, i) => {
    const base = (s.tier === 0 ? 0.86 : 0.74) * density;
    const n = vnoise(s.a * 9.0, s.row * 0.35) * 0.5 + vnoise(s.a * 31.0, s.row * 0.9) * 0.5;
    return hash(i * 0.37, 1.7) < base * (0.55 + 0.75 * n);
  });
  const count = taken.length;

  const geo = new THREE.PlaneGeometry(meta.frame_m[0], meta.frame_m[1]);
  geo.translate(0, meta.frame_m[1] / 2, 0);
  const aSprite = new Float32Array(count);
  const aPhase = new Float32Array(count);
  const aShirt = new Float32Array(count * 3);
  const uniforms = {
    uAtlas: { value: atlas },
    uMask: { value: mask },
    uTime: { value: 0 },
    uExcite: { value: 0.12 },
    uGrid: { value: new THREE.Vector2(meta.cols, meta.rows) },
    uAmbient: { value: new THREE.Color(0.42, 0.46, 0.52) },
    uSun: { value: new THREE.Color(0.85, 0.82, 0.76) },
    ucSunDir: stadiumShadow.sunDir,
    ucShadowOn: stadiumShadow.on,
    ucRoof: stadiumShadow.roof,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    alphaToCoverage: true,
    side: THREE.DoubleSide,
  });
  mat.name = 'crowd';
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'crowd';
  mesh.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  taken.forEach((s, i) => {
    q.setFromAxisAngle(up, s.a - Math.PI / 2);
    const sc = 0.94 + 0.12 * hash(i, 9.1);
    scl.set(sc, sc, sc);
    pos.set(s.x, s.y, s.z);
    m4.compose(pos, q, scl);
    mesh.setMatrixAt(i, m4);
    aSprite[i] = Math.floor(hash(i, 3.3) * meta.people) % meta.people;
    aPhase[i] = hash(i, 5.7);
  });
  geo.setAttribute('aSprite', new THREE.InstancedBufferAttribute(aSprite, 1));
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(aPhase, 1));
  const shirtAttr = new THREE.InstancedBufferAttribute(aShirt, 3);
  geo.setAttribute('aShirt', shirtAttr);

  let exciteTarget = 0.12;
  const crowd: Crowd = {
    mesh,
    count,
    excite(t) {
      exciteTarget = t;
    },
    get level() {
      return uniforms.uExcite.value;
    },
    setShirts(colours, weights) {
      const cols = colours.map((c) => new THREE.Color(c));
      const total = weights.reduce((a, b) => a + b, 0);
      for (let i = 0; i < count; i++) {
        let r = hash(i, 7.7) * total;
        let k = 0;
        while (k < weights.length - 1 && r > weights[k]) r -= weights[k++];
        const c = cols[k];
        const j = 0.85 + 0.3 * hash(i, 8.8); // fabric/lighting variety
        aShirt[i * 3] = c.r * j;
        aShirt[i * 3 + 1] = c.g * j;
        aShirt[i * 3 + 2] = c.b * j;
      }
      shirtAttr.needsUpdate = true;
    },
    setLighting(ambient, sun) {
      uniforms.uAmbient.value.copy(ambient);
      uniforms.uSun.value.copy(sun);
    },
    update(t, dt) {
      uniforms.uTime.value = t;
      const e = uniforms.uExcite.value;
      uniforms.uExcite.value = e + (exciteTarget - e) * Math.min(1, dt * 2.5);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
  crowd.setShirts(['#1f4fbf', '#f28c28', '#0b8a3e', '#ffffff', '#202020', '#c8102e'], [46, 12, 18, 9, 8, 7]);
  return crowd;
}
