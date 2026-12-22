// The match scene shared by every page: ground, stands, crowd, floodlights, big screen, wickets and the lighting looks.
import * as THREE from 'three';
import { createStage, type LightingPreset, type Stage } from './stage';
import { createGround } from './ground';
import { createGroundAds, type GroundAds } from './banners';
import { createWickets, type Wicket } from './stumps';
import { createStadium, type Stadium, type VenueData } from './stadium';
import { createCrowd, type Crowd } from './crowd';
import { createFanBanners, type FanBanners } from './fanbanners';
import { createPylons, createBigScreen, type Pylons, type BigScreen } from './structures';
import type { VenueId } from './venues';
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
  /** The sponsors' logos painted on the grass behind each wicket. */
  groundAds: GroundAds;
  stadium: Stadium;
  crowd: Crowd | null;
  pylons: Pylons;
  bigScreen: BigScreen;
  /** The second screen, across the far end from the first: advertising only. */
  adScreen: BigScreen;
  /** "AVAILABLE FOR PROMOTION" on cloth, waved by fans in the front rows. */
  fanBanners: FanBanners;
  wickets: Wicket[];
  look: Look;
  /** The ground being shown. */
  venue: VenueId;
  setLighting(look: Look): Promise<void>;
  /** Move to another ground: its stands, buildings, crowd, floodlights, screens and roof shadow. */
  setVenue(id: VenueId): Promise<void>;
  /** Advance the animated parts of the ground (LED boards, crowd, stumps). */
  update(t: number, dt: number): void;
}

/** The crowd the game holds on to: it stays the same object when the ground changes and the spectators with it. */
function crowdHolder() {
  let now: Crowd | null = null;
  let target = 0.12;
  let shirts: [string[], number[]] | null = null;
  let light: [THREE.Color, THREE.Color] | null = null;
  const holder = {
    get mesh() { return now!.mesh; },
    get count() { return now?.count ?? 0; },
    excite(t: number) { target = t; now?.excite(t); },
    get level() { return now?.level ?? target; },
    setShirts(c: string[], w: number[]) { shirts = [c, w]; now?.setShirts(c, w); },
    setLighting(a: THREE.Color, s: THREE.Color) { light = [a.clone(), s.clone()]; now?.setLighting(a, s); },
    update(t: number, dt: number) { now?.update(t, dt); },
    dispose() { now?.dispose(); },
    /** Swap in another ground's spectators; returns the old ones. */
    swap(c: Crowd) {
      const old = now;
      now = c;
      c.excite(target);
      if (shirts) c.setShirts(...shirts);
      if (light) c.setLighting(...light);
      return old;
    },
    get current() { return now; },
  };
  return holder;
}

/** Point the shared roof-shadow ring at a ground's roofline. */
function setShadowRing(d: VenueData) {
  stadiumShadow.roof.value.set(d.shadow.r, d.shadow.h, d.shadow.out, d.shadow.slope);
}

export async function createMatchScene(
  parent: HTMLElement, opts: { pixelRatio?: number; look?: Look; venue?: VenueId } = {},
): Promise<MatchScene> {
  const stage = createStage(parent, { sky: true, post: true, clampSun: true, pixelRatio: opts.pixelRatio });
  const { renderer, scene } = stage;
  // (the lettering on the boards, the rope and the screens is drawn in the kit font)
  await loadKitFont();
  const ground = await createGround(renderer);
  patchStadiumShadow(ground.material);
  scene.add(ground.group);
  const groundAds = createGroundAds();
  applyStadiumShadow(groundAds.group);
  scene.add(groundAds.group);
  const venue0 = opts.venue ?? 'home';
  const stadium = await createStadium(renderer, venue0);
  scene.add(stadium.group);
  applyBakedAO(stadium.group);
  setShadowRing(stadium.data);
  const pylons = createPylons(stadium.data.pylons);
  scene.add(pylons.group);
  const deg = Math.PI / 180;
  const [s0, s1] = stadium.data.screens;
  const bigScreen = createBigScreen(s0.a * deg, s0.r, s0.base, s0.lift);
  scene.add(bigScreen.mesh);
  const adScreen = createBigScreen(s1.a * deg, s1.r, s1.base, s1.lift);
  adScreen.mesh.name = 'ad_screen';
  scene.add(adScreen.mesh);
  // night: the floodlight banks are the key lights (one casts the shadow), plus softer fills from the other pylons
  const floodFills: THREE.DirectionalLight[] = [];
  const fillFrom = (p: Pylons) => {
    for (const l of floodFills.splice(0)) { scene.remove(l, l.target); l.dispose(); }
    for (const h of p.heads.slice(1, 4)) {
      const l = new THREE.DirectionalLight(0xf2f5ff, 0);
      l.position.copy(h);
      scene.add(l, l.target);
      floodFills.push(l);
    }
  };
  fillFrom(pylons);

  const holder = crowdHolder();
  let crowd: Crowd | null = null;
  try {
    const c = await createCrowd(renderer, stadium.seats, stadium.data.crowd);
    holder.swap(c);
    scene.add(c.mesh);
    crowd = holder as unknown as Crowd;
  } catch (e) {
    console.warn('crowd not available', e);
  }
  const fanBanners = createFanBanners();
  fanBanners.place(stadium);
  scene.add(fanBanners.group);
  const wickets: Wicket[] = [];
  for (const w of await createWickets(renderer)) {
    applyStadiumShadow(w.root);
    scene.add(w.root);
    wickets.push(w);
  }

  let overcast: { bg: THREE.Texture; env: THREE.Texture } | null = null;
  const ms: MatchScene = {
    stage, renderer, scene, ground, groundAds, stadium, crowd, pylons, bigScreen, adScreen, fanBanners, wickets,
    look: opts.look ?? 'day',
    venue: venue0,
    setVenue(id) {
      venueJob = venueJob.then(() => switchVenue(id)).catch((e) => console.error('could not load the ground', id, e));
      return venueJob;
    },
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
      ms.stadium.setNight(night);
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
      ms.stadium.update(t);
      crowd?.update(t, dt);
      fanBanners.update(t, crowd?.level ?? 0.12);
    },
  };
  let venueJob: Promise<void> = Promise.resolve();
  async function switchVenue(id: VenueId) {
    if (id === ms.venue) return;
    const next = await createStadium(renderer, id);
    const c = crowd ? await createCrowd(renderer, next.seats, next.data.crowd) : null;
    // all loaded: swap the grounds over in one go
    scene.remove(ms.stadium.group);
    ms.stadium.dispose();
    ms.stadium = next;
    scene.add(next.group);
    fanBanners.place(next);
    applyBakedAO(next.group);
    setShadowRing(next.data);
    pylons.rebuild(next.data.pylons);
    fillFrom(pylons);
    const [a, b] = next.data.screens;
    bigScreen.place(a.a * deg, a.r, a.base, a.lift);
    adScreen.place(b.a * deg, b.r, b.base, b.lift);
    if (c) {
      const old = holder.swap(c);
      if (old) { scene.remove(old.mesh); old.dispose(); }
      scene.add(c.mesh);
    }
    ms.venue = id;
    await ms.setLighting(ms.look);
  }
  await ms.setLighting(ms.look);
  return ms;
}
