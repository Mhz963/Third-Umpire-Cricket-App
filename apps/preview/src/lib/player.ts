import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { loadGLB, fixMaterials } from './assets';
import { applyKit, type PlayerId } from './kit';
import { applyBakedAO } from './patch';
import type { Team } from './teams';

export interface Player {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  clips: THREE.AnimationClip[];
  play(name: string): void;
}

const props = new Map<string, Promise<THREE.Object3D>>();

const _frustum = new THREE.Frustum();
const _m = new THREE.Matrix4();
const _box = new THREE.Box3();
const _p = new THREE.Vector3();
/** Bones that bound a figure in any pose; the box around them grows by CULL_PAD for flesh, kit and shoes. */
const CULL_BONES = ['head', 'pelvis', 'hand_l', 'hand_r', 'foot_l', 'foot_r', 'lowerarm_l', 'lowerarm_r', 'calf_l', 'calf_r'];
const CULL_PAD = 0.28;
/** Per root: its key bones and its props' meshes (a WeakMap, not userData, which clone() and toJSON copy as JSON). */
const cullRigs = new WeakMap<THREE.Object3D, { bones: THREE.Object3D[]; props: THREE.Mesh[] }>();
const _corner = new THREE.Vector3();

/**
 * Show only the characters the camera can see: the box around a few key bones (and the bat), padded, must touch
 * the view. `toLight` (towards the sun) also keeps a figure whose shadow falls into view while it stands outside it.
 * Cheaper than drawing everyone and tighter than a fixed sphere: in the umpire's view the second slip and the
 * non-striker stand just outside the frame.
 */
export function cullPlayers(roots: THREE.Object3D[], camera: THREE.Camera, toLight?: THREE.Vector3) {
  camera.updateMatrixWorld(); // a view set since the last render has not reached matrixWorldInverse yet
  _frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const r of roots) {
    let rig = cullRigs.get(r);
    if (!rig) {
      const props: THREE.Mesh[] = [];
      r.getObjectByName('bat_socket')?.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.computeBoundingBox();
        props.push(m);
      });
      rig = { bones: CULL_BONES.map((n) => r.getObjectByName(n)).filter((b): b is THREE.Object3D => !!b), props };
      cullRigs.set(r, rig);
    }
    const { bones, props } = rig;
    if (!bones.length) { r.visible = true; continue; }
    r.updateMatrixWorld(true);
    _box.makeEmpty();
    for (const b of bones) _box.expandByPoint(_p.setFromMatrixPosition(b.matrixWorld));
    _box.expandByScalar(CULL_PAD);
    for (const m of props) {
      // the bat's own bounds, posed (its matrix includes the quantisation scale)
      const bb = m.geometry.boundingBox!;
      for (let i = 0; i < 8; i++) {
        _corner.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z);
        _box.expandByPoint(_corner.applyMatrix4(m.matrixWorld));
      }
    }
    let seen = _frustum.intersectsBox(_box);
    if (!seen && toLight && toLight.y > 0.05) {
      // the shadow's far end: the top of the box cast down the light onto the turf
      const top = _box.max.y;
      _p.set((_box.min.x + _box.max.x) / 2, 0, (_box.min.z + _box.max.z) / 2).addScaledVector(toLight, -top / toLight.y);
      _box.expandByPoint(_p.setY(0));
      seen = _frustum.intersectsBox(_box);
    }
    r.visible = seen;
  }
}

function prop(renderer: THREE.WebGLRenderer, name: string) {
  let p = props.get(name);
  if (!p) {
    p = loadGLB(renderer, `/assets/props/${name}.glb`).then((g) => {
      fixMaterials(g.scene);
      return g.scene;
    });
    props.set(name, p);
  }
  return p;
}

/** Load a character GLB, attach its props to their sockets, apply the team kit and baked AO. */
export async function loadPlayer(
  renderer: THREE.WebGLRenderer,
  name: string,
  team: Team,
  id: PlayerId,
  clip = 'stance',
): Promise<Player> {
  return (await loadPlayers(renderer, name, team, [id], clip))[0];
}

/** Several characters from one GLB: one download and one parse, then a skeleton-aware copy per player (the nine
 *  fielders share fielder.glb, both batters batter.glb). Geometry and textures are shared between the copies; each
 *  gets its own kit materials (name and number on the back) and its own mixer. */
export async function loadPlayers(
  renderer: THREE.WebGLRenderer,
  name: string,
  team: Team,
  ids: PlayerId[],
  clip = 'stance',
): Promise<Player[]> {
  const gltf = await loadGLB(renderer, `/assets/players/${name}.glb`);
  fixMaterials(gltf.scene);
  const bat = gltf.scene.getObjectByName('bat_socket') ? await prop(renderer, 'bat') : null;
  return ids.map((id, i) => {
    const root = ids.length === 1 && i === 0 ? gltf.scene : cloneSkinned(gltf.scene);
    const socket = root.getObjectByName('bat_socket');
    if (socket && bat) socket.add(bat.clone(true));
    applyKit(root, team, id);
    applyBakedAO(root);
    // three.js culls skinned meshes by their bind-pose bounds, which a raised arm or a dive leaves: cull the whole
    // character by its posed key bones instead (cullPlayers)
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.frustumCulled = false; });
    const mixer = gltf.animations.length ? new THREE.AnimationMixer(root) : null;
    const player: Player = {
      root,
      mixer,
      clips: gltf.animations,
      play(n: string) {
        if (!mixer) return;
        const c = gltf.animations.find((a) => a.name === n) ?? gltf.animations[0];
        mixer.stopAllAction();
        mixer.clipAction(c).play();
      },
    };
    player.play(clip);
    return player;
  });
}

/** Free a player's GPU memory (geometry, materials, kit textures). Copies made by loadPlayers share geometry and
 *  textures, so dispose all of them together. Shared props re-upload if used again. */
export function disposePlayer(p: Player) {
  p.mixer?.stopAllAction();
  p.root.removeFromParent();
  p.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      for (const v of Object.values(mat)) if ((v as THREE.Texture | null)?.isTexture) (v as THREE.Texture).dispose();
      mat.dispose();
    }
  });
}

/** Fade a character (1 restores its materials as loaded). Hidden below 1% so faded figures cost no draw calls. */
export function setPlayerOpacity(root: THREE.Object3D, a: number) {
  root.visible = a > 0.01;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const u = mat.userData as { base?: { transparent: boolean; depthWrite: boolean; opacity: number } };
      u.base ??= { transparent: mat.transparent, depthWrite: mat.depthWrite, opacity: mat.opacity };
      const fade = a < 0.999;
      if (mat.transparent !== (fade || u.base.transparent)) mat.needsUpdate = true;
      mat.transparent = fade || u.base.transparent;
      mat.depthWrite = fade ? false : u.base.depthWrite;
      mat.opacity = u.base.opacity * a;
    }
  });
}

/** A clip made for one character, for use on another: every character shares the skeleton but not the bone
 *  lengths, so keep only the rotations (and the pelvis height) and let the target keep its own proportions. */
export function retargetClip(clip: THREE.AnimationClip, name = clip.name) {
  const tracks = clip.tracks.filter((t) => t.name.endsWith('.quaternion') || t.name === 'pelvis.position');
  return new THREE.AnimationClip(name, clip.duration, tracks.map((t) => t.clone()));
}

/**
 * Poses a character from a timeline instead of the clock: a list of timed segments, each a clip from a start time.
 * The current segment fades in over `fade` seconds while the one before fades out; loops wrap, one-shots hold their
 * last frame. Driving every figure from the delivery's time keeps replays, pauses and shots exact.
 */
/** One stretch of a figure's timeline: clip `clip` from time t0 (crossfading in over `fade`), looping or played
 *  once; `hold` stops a one-shot at that clip time (a pose part-way through a clip). */
export interface Seg { clip: string; t0: number; fade?: number; loop?: boolean; phase?: number; hold?: number }
export class Driver {
  private actions = new Map<string, THREE.AnimationAction>();
  constructor(private p: Player, extra: THREE.AnimationClip[] = []) {
    for (const c of [...p.clips, ...extra]) {
      const a = p.mixer!.clipAction(c);
      a.setLoop(THREE.LoopRepeat, Infinity); // time is set by hand; never let the mixer finish an action
      a.play();
      a.setEffectiveWeight(0);
      this.actions.set(c.name, a);
    }
  }
  /** Whether the figure's model has this clip (an older export may not). */
  has(clip: string) {
    return this.actions.has(clip);
  }
  apply(segs: Seg[], t: number) {
    let i = segs.length - 1;
    while (i > 0 && segs[i].t0 > t) i--;
    for (const a of this.actions.values()) a.setEffectiveWeight(0);
    const cur = segs[i];
    const w = i > 0 && cur.fade ? THREE.MathUtils.clamp((t - cur.t0) / cur.fade, 0, 1) : 1;
    this.set(cur, t, w);
    if (w < 1) this.set(segs[i - 1], t, 1 - w);
    this.p.mixer!.update(0);
  }
  private set(s: Seg, t: number, w: number) {
    const a = this.actions.get(s.clip);
    if (!a) return;
    const d = a.getClip().duration;
    let local = t - s.t0 + (s.phase ?? 0);
    if (s.hold !== undefined) local = Math.min(local, s.hold);
    a.time = s.loop ? ((local % d) + d) % d : THREE.MathUtils.clamp(local, 0, d - 1e-4);
    a.setEffectiveWeight(w);
  }
}
