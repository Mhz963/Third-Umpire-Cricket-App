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

/** Lighting looks: the stage presets plus a late-afternoon sun that throws the stand's shadow across the outfield. */
export type Look = LightingPreset | 'late';
export const LOOKS: Look[] = ['day', 'late', 'noon', 'night'];

export interface MatchScene {
  stage: Stage;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  ground: ReturnType<typeof createGround>;
  stadium: Stadium;
  crowd: Crowd | null;
  pylons: Pylons;
  bigScreen: BigScreen;
  wickets: Wicket[];
  look: Look;
  setLighting(look: Look): Promise<void>;
  /** Advance the animated parts of the ground (LED boards, crowd, stumps). */
  update(t: number, dt: number): void;
}

export async function createMatchScene(parent: HTMLElement, opts: { pixelRatio?: number; look?: Look } = {}): Promise<MatchScene> {
  const stage = createStage(parent, { sky: true, post: true, clampSun: true, pixelRatio: opts.pixelRatio });
  const { renderer, scene } = stage;
  const ground = await createGround(renderer);
  patchStadiumShadow(ground.material);
  scene.add(ground.group);
  const pylons = createPylons();
  scene.add(pylons.group);
  const bigScreen = createBigScreen((135 * Math.PI) / 180, 108, 36.4, 7.5);
  scene.add(bigScreen.mesh);
  // night: the floodlight banks are the key lights (one casts the shadow), plus softer fills from the other pylons
  const floodFills = pylons.heads.slice(1, 4).map((h) => {
    const l = new THREE.DirectionalLight(0xf2f5ff, 0);
    l.position.copy(h);
    scene.add(l, l.target);
    return l;
  });

  await loadKitFont();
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

  const ms: MatchScene = {
    stage, renderer, scene, ground, stadium, crowd, pylons, bigScreen, wickets,
    look: opts.look ?? 'day',
    async setLighting(look) {
      ms.look = look;
      const p: LightingPreset = look === 'late' ? 'day' : look;
      await stage.setLighting(p);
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
      for (const l of floodFills) l.intensity = night ? 0.9 : 0;
      if (crowd) {
        if (night) crowd.setLighting(new THREE.Color(0.55, 0.56, 0.6), new THREE.Color(0, 0, 0));
        else if (look === 'late') crowd.setLighting(new THREE.Color(0.30, 0.34, 0.42), new THREE.Color(1.05, 0.86, 0.62));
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
