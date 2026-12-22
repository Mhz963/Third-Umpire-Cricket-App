// Shared renderer + lighting setup. The phone view and the model viewer both use this, so the look matches.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export type LightingPreset = 'day' | 'noon' | 'night' | 'studio';

export const ENV_FILES: Record<LightingPreset, string> = {
  day: '/env/kloofendal_48d_partly_cloudy_puresky_1k.hdr',
  noon: '/env/qwantani_noon_puresky_1k.hdr',
  night: '/env/rogland_clear_night_1k.hdr',
  studio: '/env/studio_small_09_1k.hdr',
};

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  fill: THREE.HemisphereLight;
  setLighting(p: LightingPreset): Promise<void>;
  preset: LightingPreset;
  /** Fit the sun's shadow camera around a ground-level area (centre, radius in metres). */
  fitShadow(center: THREE.Vector3, radius: number): void;
  sunDir: THREE.Vector3;
  /** Draw a frame (through the bloom composer when post-processing is on). */
  render(camera: THREE.Camera): void;
  setSize(w: number, h: number): void;
  bloom: UnrealBloomPass | null;
}

/** Floodlit night sky: no stars (light pollution), deep blue overhead, a warm haze over the stands. */
function nightSky() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0.0, '#020409');
  grad.addColorStop(0.32, '#060b18');
  grad.addColorStop(0.47, '#18213a');
  grad.addColorStop(0.5, '#2d2a33');
  grad.addColorStop(0.53, '#141416');
  grad.addColorStop(1.0, '#050506');
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Direction of the brightest texel of an equirect HDR (the sun), in three.js world space. */
function sunDirection(tex: THREE.DataTexture): THREE.Vector3 {
  const { data, width, height } = tex.image as { data: ArrayLike<number>; width: number; height: number };
  let best = -1, bx = 0, by = 0;
  const stride = data.length / (width * height);
  for (let y = 0; y < height / 2; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * stride;
      const l = Number(data[i]) * 0.2126 + Number(data[i + 1]) * 0.7152 + Number(data[i + 2]) * 0.0722;
      if (l > best) { best = l; bx = x; by = y; }
    }
  }
  // inverse of three.js equirectUv(): u = atan(z, x)/2PI + 0.5, v = asin(y)/PI + 0.5 (row 0 = top, flipY)
  const u = (bx + 0.5) / width;
  const v = 1 - (by + 0.5) / height;
  const phi = (u - 0.5) * Math.PI * 2;
  const elev = (v - 0.5) * Math.PI;
  return new THREE.Vector3(Math.cos(phi) * Math.cos(elev), Math.sin(elev), Math.sin(phi) * Math.cos(elev)).normalize();
}

/**
 * Take the sun out of a sky HDR: texels far brighter than the brightest sky are scaled down, so the sun's energy comes
 * only from the directional light (which casts shadows) and is not counted twice as unshadowable sky light.
 */
function clampSunInHdr(tex: THREE.DataTexture) {
  const d = tex.image.data as Float32Array;
  const n = d.length / 4;
  const lum = (i: number) => 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
  const sample: number[] = [];
  for (let i = 0; i < n; i += 13) sample.push(lum(i));
  sample.sort((a, b) => a - b);
  const sky = sample[Math.floor(sample.length * 0.998)];
  const cap = sky * 2.5;
  let before = 0, after = 0, peak = 0;
  for (let i = 0; i < n; i++) {
    const l = lum(i);
    before += l;
    peak = Math.max(peak, l);
    if (l > cap) {
      const k = cap / l;
      d[i * 4] *= k; d[i * 4 + 1] *= k; d[i * 4 + 2] *= k;
      after += cap;
    } else after += l;
  }
  tex.needsUpdate = true;
  console.info(`sky HDR: sun peak ${peak.toFixed(0)}, sky ${sky.toFixed(2)}, capped at ${cap.toFixed(2)}; energy kept ${(100 * after / before).toFixed(0)}%`);
}

export function createStage(canvasParent: HTMLElement, opts: { pixelRatio?: number; sky?: boolean; post?: boolean; clampSun?: boolean } = {}): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(opts.pixelRatio ?? Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoftShadowMap is gone in r187 and fell back to this anyway
  canvasParent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xfff4e5, 3.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  const sc = sun.shadow.camera;
  sc.left = -2.5; sc.right = 2.5; sc.top = 2.5; sc.bottom = -2.5; sc.near = 0.5; sc.far = 40;
  scene.add(sun, sun.target);
  const fill = new THREE.HemisphereLight(0xcfe3ff, 0x3a4a2a, 0.0);
  scene.add(fill);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const cache = new Map<LightingPreset, { env: THREE.Texture; bg: THREE.Texture; dir: THREE.Vector3 }>();
  const loader = new HDRLoader().setDataType(THREE.FloatType);

  let composer: EffectComposer | null = null;
  let renderPass: RenderPass | null = null;
  let bloom: UnrealBloomPass | null = null;
  if (opts.post) {
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, rt);
    renderPass = new RenderPass(scene, new THREE.PerspectiveCamera());
    bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.25, 0.55, 1.4);
    composer.addPass(renderPass);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }
  let nightBg: THREE.Texture | null = null;
  const shadowArea = { c: new THREE.Vector3(), r: 2.5 };
  const placeSun = () => {
    const { c, r } = shadowArea;
    sun.position.copy(stage.sunDir).multiplyScalar(Math.max(15, r * 3)).add(c);
    sun.target.position.copy(c);
    const cam = sun.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
    cam.near = 0.5; cam.far = Math.max(40, r * 6);
    cam.updateProjectionMatrix();
    sun.shadow.normalBias = Math.max(0.02, (2 * r / sun.shadow.mapSize.x) * 1.5);
  };
  const stage: Stage = {
    renderer, scene, sun, fill, preset: 'day', sunDir: new THREE.Vector3(0, 1, 0), bloom,
    render(camera) {
      // by day the bloom pass has nothing above its threshold, so skip the composer (two full-screen passes and an
      // HDR target): tone mapping then happens in the materials, which looks the same and costs far less
      if (composer && renderPass && bloom?.enabled) {
        renderPass.camera = camera;
        composer.render();
      } else renderer.render(scene, camera);
    },
    setSize(w, h) {
      renderer.setSize(w, h, false);
      composer?.setPixelRatio(renderer.getPixelRatio());
      composer?.setSize(w, h);
    },
    fitShadow(center, radius) {
      shadowArea.c.copy(center);
      shadowArea.r = radius;
      placeSun();
    },
    async setLighting(p) {
      let entry = cache.get(p);
      if (!entry) {
        const hdr = await loader.loadAsync(ENV_FILES[p]);
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        const dir = sunDirection(hdr as THREE.DataTexture);
        if (opts.clampSun && (p === 'day' || p === 'noon')) clampSunInHdr(hdr as THREE.DataTexture);
        const env = pmrem.fromEquirectangular(hdr).texture;
        entry = { env, bg: hdr, dir };
        cache.set(p, entry);
      }
      stage.preset = p;
      scene.environment = entry.env;
      const night = p === 'night';
      const studio = p === 'studio';
      scene.environmentIntensity = night ? 0.35 : studio ? 0.9 : 1.0;
      // key light: the HDR's sun (day), a floodlight bank (night), or a soft key (studio)
      const dir = night ? new THREE.Vector3(-0.45, 0.75, 0.48).normalize() : studio ? new THREE.Vector3(0.6, 0.7, 0.8).normalize() : entry.dir;
      stage.sunDir.copy(dir);
      placeSun();
      if (opts.sky) {
        if (night) {
          nightBg ??= nightSky();
          scene.background = nightBg;
          scene.backgroundIntensity = 1.0;
        } else {
          scene.background = entry.bg;
          scene.backgroundIntensity = 1.0;
        }
      }
      if (bloom) {
        bloom.enabled = night;
        bloom.strength = night ? 0.45 : 0.1;
        bloom.threshold = night ? 1.1 : 2.6;
        bloom.radius = night ? 0.35 : 0.4;
      }
      sun.color.set(night ? 0xeef3ff : studio ? 0xffffff : 0xfff1dc);
      sun.intensity = night ? 2.6 : studio ? 1.6 : 3.2;
      fill.intensity = night ? 0.25 : 0.0;
    },
  };
  return stage;
}
