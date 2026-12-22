// Stadium preview: the ground, stands, crowd and lighting, with the game's camera presets.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import GUI from 'three/examples/jsm/libs/lil-gui.module.min.js';
import { createMatchScene, LOOKS, type Look } from '../lib/scene';
import { loadPlayer } from '../lib/player';
import { TEAM_BY_ID } from '../lib/teams';
import { FIELD } from '../lib/field';
import { applyStadiumShadow } from '../lib/shadow';
import { VIEWS } from '../lib/views';
import { VENUES, VENUE_IDS, type VenueId } from '../lib/venues';

const params = new URLSearchParams(location.search);
const state = {
  view: params.get('view') ?? 'umpire', lighting: (params.get('light') ?? 'day') as Look,
  venue: (params.get('venue') ?? 'home') as VenueId,
};
const ms = await createMatchScene(document.body, { look: state.lighting, venue: state.venue });
const { stage, renderer, scene, ground, crowd, pylons, bigScreen, wickets } = ms;
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 2000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

function setView(v: string) {
  const p = VIEWS[v] ?? VIEWS.umpire;
  camera.position.fromArray(p.pos);
  controls.target.fromArray(p.target);
  camera.fov = p.fov;
  camera.updateProjectionMatrix();
  controls.update();
}
const setLighting = (look: Look) => ms.setLighting(look);

const gui = new GUI({ title: "Umpire's Call · stadium" });
gui.add(state, 'view', Object.keys(VIEWS)).onChange(setView);
gui.add(state, 'lighting', LOOKS).onChange((v: Look) => setLighting(v));
gui.add(state, 'venue', Object.fromEntries(VENUE_IDS.map((v) => [VENUES[v].name, v]))).name('ground')
  .onChange((v: VenueId) => ms.setVenue(v));
gui.add(ground.uniforms.stripeAmp, 'value', 0, 0.5, 0.01).name('mowing stripes');
if (crowd) gui.add({ cheer: () => { crowd.excite(1); setTimeout(() => crowd.excite(0.12), 4000); } }, 'cheer');
if (params.get('ui') === '0') gui.hide();

/** Dev helper: render a w x h frame and save it to docs/shots/<name>.jpg via the dev server. */
async function shot(name: string, w = 1080, h = 1920) {
  const prevSize = renderer.getSize(new THREE.Vector2());
  const prevRatio = renderer.getPixelRatio();
  const prevAspect = camera.aspect;
  renderer.setPixelRatio(1);
  stage.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  tick();
  stage.render(camera);
  const blob: Blob = await new Promise((r) => renderer.domElement.toBlob((b) => r(b!), 'image/jpeg', 0.92));
  renderer.setPixelRatio(prevRatio);
  stage.setSize(prevSize.x, prevSize.y);
  camera.aspect = prevAspect;
  camera.updateProjectionMatrix();
  const res = await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob });
  return `${name}: ${res.status} ${blob.size} bytes`;
}

const mixers: THREE.AnimationMixer[] = [];
(window as any).__stadium = {
  THREE, scene, camera, controls, renderer, stage, ground, setView, shot, VIEWS, wickets, setLighting, pylons, bigScreen,
  get stadium() { return ms.stadium; }, crowd, ms, setVenue: (v: VenueId) => ms.setVenue(v),
};

function resize() {
  stage.setSize(window.innerWidth, window.innerHeight);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const timer = new THREE.Timer();
/** Advance everything that animates (also called by shot(), since a hidden tab gets no animation frames). */
function tick() {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);
  for (const m of mixers) m.update(dt);
  ms.update(performance.now() / 1000, dt);
  controls.update();
}
setView(state.view);
renderer.setAnimationLoop(() => {
  tick();
  stage.render(camera);
});

// the batter at the far crease, for scale
const batter = await loadPlayer(renderer, 'batter', TEAM_BY_ID.IND, { surname: 'Sharma', number: 45 });
batter.root.rotation.y = -Math.PI / 2; // left shoulder (+X in the GLB) towards the bowler (+Z)
batter.root.position.set(0.3, 0, -FIELD.poppingZ - 0.05);
applyStadiumShadow(batter.root);
scene.add(batter.root);
if (batter.mixer) mixers.push(batter.mixer);
