// The match scene shared by every page: ground, stands, crowd, floodlights, big screen, wickets and the lighting looks.
import * as THREE from 'three';
import { createStage, type LightingPreset, type Stage } from './stage';
import { createGround } from './ground';
import { createWickets, type Wicket } from './stumps';
import { createStadium, type Stadium } from './stadium';
import { createCrowd, type Crowd } from './crowd';
import { createPylons, createBigScreen, type Pylons, type BigScreen } from './structures';
import { applyStadiumShadow, patchStadiumShadow, stadiumShadow } from './shadow';
import { applyBakedAO } from './patch';
import { loadKitFont } from './kit';

/** Lighting looks: the stage presets plus a late-afternoon sun that throws the stand's shadow across the outfield,
 *  and a grey, overcast day (soft light, faint shadows). */
export type Look = LightingPreset | 'late' | 'overcast';
export const LOOKS: Look[] = ['day', 'late', 'noon', 'night', 'overcast'];

/** A low, even cloud deck: grey overhead, paler towards the horizon, soft darker banks of cloud. Equirect, sRGB. */
function overcastSky() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0.0, '#80878f');
  grad.addColorStop(0.3, '#979ea6');
  grad.addColorStop(0.47, '#b9bec3');
  grad.addColorStop(0.5, '#c4c7c9');
  grad.addColorStop(0.53, '#8a8d8c');
  grad.addColorStop(1.0, '#4f524f');
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  // cloud banks: wide soft blotches, darker undersides, only in the sky half (seeded, so it's the same every load)
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * c.width, y = 30 + rnd() * 215, rx = 60 + rnd() * 170, ry = 12 + rnd() * 30;
    const dark = rnd() < 0.55;
    const r = g.createRadialGradient(x, y, 0, x, y, rx);
    r.addColorStop(0, dark ? 'rgba(92,98,106,0.30)' : 'rgba(214,218,222,0.24)');
    r.addColorStop(1, 'rgba(0,0,0,0)');
    g.save();
    g.translate(x, y);
    g.scale(1, ry / rx);
    g.translate(-x, -y);
    g.fillStyle = r;
    for (const dx of [-c.width, 0, c.width]) { g.beginPath(); g.arc(x + dx, y, rx, 0, Math.PI * 2); g.fill(); }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface MatchScene {
  stage: Stage;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  ground: ReturnType<typeof createGround>;
  stadium: Stadium;
  crowd: Crowd | null;
  pylons: Pylons;
  bigScreen: BigScreen;
  /** The second screen, across the far end from the first: advertising only. */
  adScreen: BigScreen;
  wickets: Wicket[];
  look: Look;
  setLighting(look: Look): Promise<void>;
  /** Advance the animated parts of the ground (LED boards, crowd, stumps). */
  update(t: number, dt: number): void;
}

export async function createMatchScene(parent: HTMLElement, opts: { pixelRatio?: number; look?: Look } = {}): Promise<MatchScene> {
  const stage = createStage(parent, { sky: true, post: true, clampSun: true, pixelRatio: opts.pixelRatio });
  const { renderer, scene } = stage;
  // (the lettering on the boards, the rope and the screens is drawn in the kit font)
  await loadKitFont();
  const ground = await createGround(renderer);
  patchStadiumShadow(ground.material);
  scene.add(ground.group);
  const pylons = createPylons();
  scene.add(pylons.group);
  const bigScreen = createBigScreen((135 * Math.PI) / 180, 108, 36.4, 7.5);
  scene.add(bigScreen.mesh);
  const adScreen = createBigScreen((45 * Math.PI) / 180, 108, 36.4, 7.5);
  adScreen.mesh.name = 'ad_screen';
  scene.add(adScreen.mesh);
  // night: the floodlight banks are the key lights (one casts the shadow), plus softer fills from the other pylons
  const floodFills = pylons.heads.slice(1, 4).map((h) => {
    const l = new THREE.DirectionalLight(0xf2f5ff, 0);
    l.position.copy(h);
    scene.add(l, l.target);
    return l;
  });

  const stadium = await createStadium(renderer);
  scene.add(stadium.group);
  applyBakedAO(stadium.group);
  let crowd: Crowd | null = null;
  try {
    crowd = await createCrowd(renderer, stadium.data, stadium.sightAngles, stadium.sightHalf);
    scene.add(crowd.mesh);
  } catch (e) {
    console.warn('crowd not available', e);
  }
  const wickets: Wicket[] = [];
  for (const w of await createWickets(renderer)) {
    applyStadiumShadow(w.root);
    scene.add(w.root);
    wickets.push(w);
  }

  let overcast: { bg: THREE.Texture; env: THREE.Texture } | null = null;
  const ms: MatchScene = {
    stage, renderer, scene, ground, stadium, crowd, pylons, bigScreen, adScreen, wickets,
    look: opts.look ?? 'day',
    async setLighting(look) {
      ms.look = look;
      const p: LightingPreset = look === 'late' || look === 'overcast' ? 'day' : look;
      await stage.setLighting(p);
      if (look === 'overcast') {
        // the cloud is the light: an even grey dome and a weak, diffuse sun (shadows barely there)
        if (!overcast) {
          const bg = overcastSky();
          const pm = new THREE.PMREMGenerator(renderer);
          overcast = { bg, env: pm.fromEquirectangular(bg).texture };
          pm.dispose();
        }
        stage.scene.background = overcast.bg;
        stage.scene.environment = overcast.env;
        stage.scene.environmentIntensity = 2.1;
        stage.sun.color.set(0xe4e9ef);
        stage.sun.intensity = 0.7;
      }
      if (look === 'late') {
        const el = THREE.MathUtils.degToRad(24);
        const az = THREE.MathUtils.degToRad(168);
        stage.sunDir.set(Math.cos(el) * Math.cos(az), Math.sin(el), -Math.cos(el) * Math.sin(az));
        stage.sun.color.set(0xffdcae);
        stage.sun.intensity = 3.0;
      }
      const night = p === 'night';
      if (night) {
        // key light from the pylon behind square leg, aimed at the square
        stage.sunDir.copy(pylons.heads[0]).normalize();
        stage.sun.intensity = 2.2;
      }
      stage.fitShadow(new THREE.Vector3(0, 0, -2), 22);
      stadiumShadow.sunDir.value.copy(stage.sunDir);
      stadiumShadow.on.value = night ? 2 : 1;
      stadium.setNight(night);
      pylons.setNight(night);
      bigScreen.setNight(night);
      adScreen.setNight(night);
      for (const l of floodFills) l.intensity = night ? 0.9 : 0;
      if (crowd) {
        if (night) crowd.setLighting(new THREE.Color(0.55, 0.56, 0.6), new THREE.Color(0, 0, 0));
        else if (look === 'late') crowd.setLighting(new THREE.Color(0.30, 0.34, 0.42), new THREE.Color(1.05, 0.86, 0.62));
        else if (look === 'overcast') crowd.setLighting(new THREE.Color(0.52, 0.55, 0.6), new THREE.Color(0.28, 0.29, 0.31));
        else crowd.setLighting(new THREE.Color(0.36, 0.40, 0.47), new THREE.Color(0.95, 0.92, 0.85));
      }
    },
    update(t, dt) {
      for (const w of wickets) w.update(t);
      stadium.update(t);
      crowd?.update(t, dt);
    },
  };
  await ms.setLighting(ms.look);
  return ms;
}
