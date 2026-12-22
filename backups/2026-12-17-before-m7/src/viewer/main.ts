// Model viewer: turntable close-ups of each character, lighting presets, kit switcher.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import GUI from 'three/examples/jsm/libs/lil-gui.module.min.js';
import { createStage, type LightingPreset } from '../lib/stage';
import { loadPlayer } from '../lib/player';
import { applyKit, loadKitFont } from '../lib/kit';
import { createWickets } from '../lib/stumps';
import { TEAMS, TEAM_BY_ID, UMPIRE_KIT } from '../lib/teams';

const params = new URLSearchParams(location.search);
const stage = createStage(document.body);
const { renderer, scene } = stage;

const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
camera.position.set(1.6, 1.45, 3.4);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.0, 0);
controls.enableDamping = true;
controls.autoRotate = params.get('spin') !== '0';
controls.autoRotateSpeed = 0.9;

// ground: soft turf disc that catches the shadow
function radialFade(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, '#fff');
  grd.addColorStop(0.55, '#fff');
  grd.addColorStop(1, '#000');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(3.2, 96),
  new THREE.MeshStandardMaterial({ color: 0x46762f, roughness: 0.95, alphaMap: radialFade(), transparent: true }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// backdrop: neutral studio gradient so the figure reads clearly (the in-game view uses the stadium instead)
const bg = new THREE.Mesh(
  new THREE.SphereGeometry(60, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { top: { value: new THREE.Color(0x8b96a1) }, bottom: { value: new THREE.Color(0x3a4148) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float t = smoothstep(-0.15, 0.6, vP.y); gl_FragColor = vec4(mix(bottom, top, t), 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  }),
);
scene.add(bg);

let current: THREE.Object3D | null = null;
let mixer: THREE.AnimationMixer | null = null;
let player: Awaited<ReturnType<typeof loadPlayer>> | null = null;
let action: THREE.AnimationAction | null = null;

const CHARACTERS = ['batter', 'bowler', 'fielder', 'keeper', 'umpire'];
const VIEWS = ['full', 'face', 'hands', 'feet', 'back', 'side'];
/** The clip each character opens on. */
const FIRST_CLIP: Record<string, string> = { batter: 'stance', bowler: 'bowl', fielder: 'ready', keeper: 'crouch', umpire: 'stance' };
const isUmpire = (c: string) => c.startsWith('umpire');

const state = {
  character: params.get('c') ?? 'batter',
  team: params.get('team') ?? 'IND',
  surname: params.get('name') ?? 'Sharma',
  number: Number(params.get('no') ?? 45),
  anim: params.get('anim') ?? '',
  speed: 1,
  playing: true,
  time: 0,
  view: params.get('view') ?? 'full',
  spin: controls.autoRotate,
  spinSpeed: controls.autoRotateSpeed,
  lighting: (params.get('light') ?? 'day') as LightingPreset,
  stumps: true,
};
const info = { triangles: '', download: '' };
const kitFor = (c: string) => (isUmpire(c) ? UMPIRE_KIT : TEAM_BY_ID[state.team]);
const idFor = (c: string) => (isUmpire(c) ? { surname: '', number: -1 } : { surname: state.surname, number: state.number });
const reKit = () => current && applyKit(current, kitFor(state.character), idFor(state.character));
const title = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

// ---- GUI
const gui = new GUI({ title: "Umpire's Call · viewer" });
const fChar = gui.addFolder('Character & kit');
fChar.add(state, 'character', CHARACTERS).listen().onChange((v: string) => showCharacter(v));
fChar.add(state, 'team', Object.fromEntries(TEAMS.map((t) => [`${t.short} · ${title(t.name)}`, t.id]))).name('team kit').onChange(reKit);
fChar.add(state, 'surname').onFinishChange(reKit);
fChar.add(state, 'number', 0, 99, 1).onFinishChange(reKit);
const fAnim = gui.addFolder('Animation');
const fCam = gui.addFolder('Camera');
fCam.add(state, 'view', VIEWS).name('close-up').listen().onChange((v: string) => frame(v));
fCam.add(state, 'spin').name('turntable').onChange((v: boolean) => (controls.autoRotate = v));
fCam.add(state, 'spinSpeed', 0.2, 4, 0.1).name('turntable speed').onChange((v: number) => (controls.autoRotateSpeed = v));
const fScene = gui.addFolder('Scene');
fScene.add(state, 'lighting', ['day', 'noon', 'night', 'studio']).onChange((v: LightingPreset) => stage.setLighting(v));
fScene.add(state, 'stumps').name('stumps (keeper)').onChange(() => placeStumps());
const fInfo = gui.addFolder('Budget');
fInfo.add(info, 'triangles').disable().listen();
fInfo.add(info, 'download').name('download (packed)').disable().listen();
if (params.get('ui') === '0') gui.hide();

/** Animation controls depend on the character's clips: rebuilt on each load. */
function buildAnimGui(names: string[]) {
  for (const c of [...fAnim.controllers]) c.destroy();
  if (!names.length) return;
  fAnim.add(state, 'anim', names).name('clip').listen().onChange((v: string) => playClip(v));
  fAnim.add(state, 'speed', 0.05, 2, 0.05).onChange((v: number) => mixer && (mixer.timeScale = v));
  fAnim.add(state, 'playing').name('play').listen();
  const dur = player?.clips.find((c) => c.name === state.anim)?.duration ?? 1;
  fAnim.add(state, 'time', 0, dur, 0.01).name('time (s)').listen().onChange((t: number) => {
    state.playing = false;
    seek(t);
  });
}

function playClip(name: string) {
  if (!player || !mixer) return;
  player.play(name);
  const clip = player.clips.find((c) => c.name === name) ?? player.clips[0];
  action = mixer.clipAction(clip);
  state.anim = clip.name;
  state.time = 0;
  const timeCtl = fAnim.controllers.find((c) => c.property === 'time') as unknown as { max(v: number): void } | undefined;
  timeCtl?.max(clip.duration);
  placeStumps();
}

/** Set the clip to time t whatever the playback speed (mixer.setTime advances by t x timeScale). */
function seek(t: number) {
  if (!mixer) return;
  const ts = mixer.timeScale;
  mixer.timeScale = 1;
  mixer.setTime(t);
  mixer.timeScale = ts;
}

// ---- stumps for the keeper's 'stump' clip: the wicket stands 0.76 m in front of him (keeper.json: stump.bails)
let wicket: Promise<THREE.Object3D> | null = null; // one load, however many calls overlap it
function placeStumps() {
  const want = () => state.stumps && state.character === 'keeper';
  if (!want() && !wicket) return;
  wicket ??= createWickets(renderer).then(([w]) => {
    w.root.position.set(0, 0, 0.76);
    w.root.rotation.set(0, 0, 0);
    scene.add(w.root);
    return w.root;
  });
  wicket.then((w) => (w.visible = want()));
}

// ---- close-ups framed from the skeleton, so they fit every build (1.68 m keeper .. 1.94 m bowler) and pose
const UP = new THREE.Vector3(0, 1, 0);
/** The local axis of the head and spine bones that points out of the face / chest (MPFB game-engine rig, after the
 *  glTF export: measured, +Z maps to the facing direction of a character in its bind pose). */
const BONE_FWD = new THREE.Vector3(0, 0, 1);
function bonePos(name: string): THREE.Vector3 | null {
  const b = current?.getObjectByName(name);
  return b ? b.getWorldPosition(new THREE.Vector3()) : null;
}
/** Where a bone faces, flattened: 'head' for the face, 'spine_03' for the chest (a batter looks at the bowler
 *  over his front shoulder while his chest faces the off side). */
function facing(bone = 'head'): THREE.Vector3 {
  const h = current?.getObjectByName(bone);
  if (!h) return new THREE.Vector3(0, 0, 1);
  const v = BONE_FWD.clone().applyQuaternion(h.getWorldQuaternion(new THREE.Quaternion()));
  v.y = 0;
  return v.lengthSq() > 1e-4 ? v.normalize() : new THREE.Vector3(0, 0, 1);
}
function frame(view: string) {
  if (!current) return;
  state.view = view;
  current.updateMatrixWorld(true);
  const f = facing(view === 'back' || view === 'side' ? 'spine_03' : 'head');
  const r = new THREE.Vector3().crossVectors(f, UP).normalize(); // the character's right
  const box = new THREE.Box3().setFromObject(current, true);
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const fit = (h: number) => (h * 0.5 + 0.12) / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) / Math.min(1, camera.aspect * 1.25);
  let target = c.clone();
  let dir = f.clone().addScaledVector(r, 0.45).addScaledVector(UP, 0.12);
  let dist = fit(Math.max(size.y, Math.max(size.x, size.z) * 0.8));
  /** Distance along `d` (target to camera) at which every corner of box b is inside the frame, `margin` from its
   *  edges, with the camera aimed at the box's centre. Exact for this aspect, unlike a bounding sphere. */
  const fitBox = (b: THREE.Box3, d: THREE.Vector3, margin = 0.1) => {
    const t = b.getCenter(new THREE.Vector3());
    const fwd = d.clone().normalize().negate();
    const right = new THREE.Vector3().crossVectors(fwd, UP).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd);
    const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * (1 - margin);
    const th = tv * camera.aspect;
    let dist = 0;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(t);
      const z = p.dot(fwd);
      dist = Math.max(dist, Math.abs(p.dot(right)) / th - z, Math.abs(p.dot(up)) / tv - z);
    }
    return dist;
  };
  const mid = (a: string, b: string) => {
    const p = bonePos(a), q = bonePos(b);
    return p && q ? { p: p.clone().add(q).multiplyScalar(0.5), span: p.distanceTo(q) } : null;
  };
  if (view === 'face') {
    const h = bonePos('head');
    if (h) target = h.addScaledVector(UP, 0.08).addScaledVector(f, 0.03);
    // follow a lowered or raised head (a crouching keeper watches the ball), within limits
    const hb = current.getObjectByName('head');
    const f3 = hb ? BONE_FWD.clone().applyQuaternion(hb.getWorldQuaternion(new THREE.Quaternion())) : f;
    const el = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(f3.y, -1, 1)), -0.7, 0.35);
    dir = f.clone().multiplyScalar(Math.cos(el)).addScaledVector(r, 0.4).addScaledVector(UP, Math.sin(el) + 0.06);
    dist = 0.8;
  } else if (view === 'hands') {
    const hb = new THREE.Box3();
    for (const n of ['hand_l', 'hand_r']) { const p = bonePos(n); if (p) hb.expandByPoint(p); }
    if (!hb.isEmpty()) {
      hb.expandByScalar(0.13); // the hand and fingers past the wrist bone
      target = hb.getCenter(new THREE.Vector3());
    }
    dir = f.clone().addScaledVector(r, 0.55).addScaledVector(UP, 0.3);
    if (!hb.isEmpty()) dist = Math.max(0.75, fitBox(hb, dir));
  } else if (view === 'feet') {
    // frame the shoes themselves (skinned bounds in the current pose): stances run from feet together to a lunge
    const sb = new THREE.Box3();
    current.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m.material as THREE.Material).name.startsWith('spikes')) sb.union(new THREE.Box3().setFromObject(m, true));
    });
    dir = f.clone().addScaledVector(r, 0.6).addScaledVector(UP, 0.42);
    if (!sb.isEmpty()) {
      target = sb.getCenter(new THREE.Vector3());
      dist = Math.max(0.8, fitBox(sb, dir, 0.12));
    }
  } else if (view === 'back') {
    target = bonePos('spine_03') ?? c;
    dir = f.clone().negate().addScaledVector(r, 0.2).addScaledVector(UP, 0.1);
    dist = 2.0;
  } else if (view === 'side') {
    dir = r.clone().negate().addScaledVector(UP, 0.06);
  }
  camera.position.copy(target).addScaledVector(dir.normalize(), dist);
  camera.position.y = Math.max(camera.position.y, 0.12); // never under the turf
  controls.target.copy(target);
  controls.update();
}

function updateInfo(name: string) {
  let body = 0;
  let bat = 0;
  current?.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const n = (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
    let p: THREE.Object3D | null = m;
    while (p && p.name !== 'bat_socket') p = p.parent;
    if (p) bat += n; else body += n;
  });
  info.triangles = body.toLocaleString('en-GB') + (bat ? ` + bat ${bat.toLocaleString('en-GB')}` : '');
  const url = new URL(`/assets/players/${name}.glb`, location.href).href;
  const e = performance.getEntriesByName(url).at(-1) as PerformanceResourceTiming | undefined;
  const bytes = e?.decodedBodySize || e?.encodedBodySize || 0;
  info.download = bytes ? `${(bytes / 1048576).toFixed(2)} MB` : 'n/a';
}

async function showCharacter(name: string) {
  const pl = await loadPlayer(renderer, name, kitFor(name), idFor(name), state.anim || FIRST_CLIP[name]);
  if (current) scene.remove(current);
  current = pl.root;
  mixer = pl.mixer;
  player = pl;
  scene.add(current);
  if (mixer) mixer.timeScale = state.speed;
  const names = pl.clips.map((a) => a.name);
  const first = names.includes(FIRST_CLIP[name]) ? FIRST_CLIP[name] : names[0];
  state.anim = names.includes(state.anim) ? state.anim : (first ?? '(bind pose)'); // same clip if this one has it
  buildAnimGui(names);
  playClip(state.anim);
  updateInfo(name);
  frame(state.view);
  (window as any).__viewer.character = current;
  (window as any).__viewer.player = pl;
  (window as any).__viewer.animations = names;
}

/** Dev helper: render a w x h frame offscreen-size and save it to docs/shots/<name>.jpg via the dev server.
 *  The close-up is framed again for the shot's aspect (reframe = false keeps a hand-placed camera). */
async function shot(name: string, w = 1080, h = 1350, reframe = true) {
  const prevSize = renderer.getSize(new THREE.Vector2());
  const prevRatio = renderer.getPixelRatio();
  const prevAspect = camera.aspect;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (reframe) frame(state.view);
  renderer.render(scene, camera);
  const blob: Blob = await new Promise((r) => renderer.domElement.toBlob((b) => r(b!), 'image/jpeg', 0.92));
  renderer.setPixelRatio(prevRatio);
  renderer.setSize(prevSize.x, prevSize.y, false);
  camera.aspect = prevAspect;
  camera.updateProjectionMatrix();
  if (reframe) frame(state.view);
  const res = await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob });
  return `${name}: ${res.status} ${blob.size} bytes`;
}

/** Dev helper: freeze a clip at time t (seconds). poseAt(null) resumes playback. */
function poseAt(clip: string | null, t = 0) {
  if (!clip) { state.playing = true; return; }
  if (!player || !mixer) return;
  if (clip !== state.anim || !action) playClip(clip);
  seek(t);
  state.playing = false;
}

(window as any).__viewer = { THREE, scene, camera, controls, renderer, stage, setView: frame, frame, showCharacter, shot, poseAt, state, info };

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const timer = new THREE.Timer(); // THREE.Clock is deprecated
renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);
  if (mixer && state.playing) mixer.update(dt);
  if (action) state.time = Math.round(action.time * 100) / 100;
  controls.update();
  renderer.render(scene, camera);
});

await loadKitFont();
await stage.setLighting(state.lighting);
await showCharacter(state.character);
