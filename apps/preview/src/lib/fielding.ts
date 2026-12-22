// The rest of the field: wicket-keeper, slips and gully, ring and deep fielders, the non-striker and both umpires.
// Every figure is posed from the delivery clock (setTime), like the bowler and batter, so replays and shots are exact.
import * as THREE from 'three';
import { loadPlayers, cullPlayers, disposePlayer, setPlayerOpacity, retargetClip, Driver, type Player, type Seg } from './player';
import { applyStadiumShadow } from './shadow';
import { applyBakedAO } from './patch';
import { UMPIRE_KIT, type Team } from './teams';
import { applyKit } from './kit';
import { FIELD } from './field';

/** Delivery timing the field reacts to (from createDelivery). */
export interface Clock {
  tRelease: number; speedKmh: number; tImpact?: number;
  /** A take that matters (caught behind, a stumping): the keeper stands at x and takes the ball at tTake with the
   *  clip ('keep' standing back, 'stump' standing up: the take, then the gloves into the bails). */
  keeper?: {
    /** Where he stands (x0: as the bowler runs in, then across to x as the ball comes; z: the depth he set). */
    x: number; x0?: number; z?: number; tTake: number; clip: 'keep' | 'keep_hi' | 'stump';
    /** 'stump': the pause between the take and the gloves going into the bails; hold: no stumping, he keeps it. */
    pause?: number; hold?: boolean;
  };
  /** The appeal (delivery time): the keeper, the slips and the ring go up, each a beat after the last. */
  appeal?: number;
  /** The bowler's-end umpire's answer once the call is made: the finger (now and then Bowden's crooked one), the head
   *  shake, both arms out for a wide, one arm out for a no-ball. */
  signal?: { clip: SignalClip; t0: number };
  /** After a wrong not-out (delivery time): the keeper and the fielders fume at the umpire, each a beat after the
   *  last (fielder.json and keeper.json 'angry', from the end of their appeal). */
  react?: number;
}
export type SignalClip = 'out' | 'out_bent' | 'notout' | 'wide' | 'noball';
/** The take's moment in each keeper clip (keeper.json). */
const TAKE = { keep: 1.05, keep_hi: 1.05, stump: 0.95 };

type Kind = 'keeper' | 'slip' | 'ring' | 'deep';
export interface Spot { name: string; number: number; kind: Kind; x: number; z: number; tone: number; label: string }

/** A pace field for a right-hander. Off side is -X (left in the umpire's view), leg side +X. The keeper stands back
 *  about 14 m behind the stumps with the slips beside him; the ring is just inside the 30-yard circle. */
export const SPOTS: Spot[] = [
  { label: 'keeper', name: 'Lyle', number: 7, kind: 'keeper', x: 0.3, z: -24.6, tone: 0 },
  { label: 'first slip', name: 'Barrow', number: 14, kind: 'slip', x: -1.9, z: -24.3, tone: 1 },
  { label: 'second slip', name: 'Kendrick', number: 23, kind: 'slip', x: -3.75, z: -23.7, tone: 0 },
  { label: 'gully', name: 'Mallory', number: 5, kind: 'slip', x: -10.2, z: -19.0, tone: 2 },
  { label: 'point', name: 'Fenwick', number: 31, kind: 'ring', x: -20.5, z: -7.6, tone: 3 },
  { label: 'cover', name: 'Ashby', number: 2, kind: 'ring', x: -19.8, z: 5.5, tone: 1 },
  { label: 'mid-off', name: 'Calder', number: 19, kind: 'ring', x: -8.6, z: 17.5, tone: 0 },
  { label: 'mid-on', name: 'Rourke', number: 66, kind: 'ring', x: 8.4, z: 17.8, tone: 2 },
  { label: 'midwicket', name: 'Pryor', number: 11, kind: 'ring', x: 20.8, z: 0.5, tone: 1 },
  { label: 'fine leg', name: 'Dunmore', number: 40, kind: 'deep', x: 34, z: -51, tone: 3 },
];
/** A spinner's field: the keeper up to the stumps with a slip and a leg slip beside him, catchers closer in, a
 *  ring saving the single and two out on the boundary. Keyed by the pace spot each fielder moves from. */
const SPIN_AT: Record<string, { x: number; z: number; label: string; kind: Kind }> = {
  keeper: { x: 0.02, z: -FIELD.stumpsZ - 0.76, label: 'keeper (up)', kind: 'keeper' },
  'first slip': { x: -1.2, z: -12.1, label: 'slip', kind: 'slip' },
  'second slip': { x: 1.4, z: -12.3, label: 'leg slip', kind: 'slip' },
  gully: { x: -15.5, z: -8.6, label: 'point', kind: 'ring' },
  point: { x: 10.5, z: -3.6, label: 'short midwicket', kind: 'ring' },
  cover: { x: -16.5, z: 4.8, label: 'cover', kind: 'ring' },
  'mid-off': { x: -7.2, z: 14.6, label: 'mid-off', kind: 'ring' },
  'mid-on': { x: 7.6, z: 15.2, label: 'mid-on', kind: 'ring' },
  midwicket: { x: 46, z: 6, label: 'deep midwicket', kind: 'deep' },
  'fine leg': { x: 19, z: 54, label: 'long-on', kind: 'deep' },
};

/** Where everyone looks: the striker (x mirrors for a left-hander). */
const STRIKER = new THREE.Vector3(0.2, 0, -FIELD.poppingZ - 0.05);
/** The umpires' spots: behind the bowler's stumps, and at square leg in line with the popping crease. */
export const UMPIRE_BOWLER_END = new THREE.Vector3(0.45, 0, FIELD.stumpsZ + 2.0); // the bowler's arm passes ~0.3 m from his left shoulder
export const UMPIRE_SQUARE_LEG = new THREE.Vector3(19.5, 0, -FIELD.poppingZ);
/** The non-striker waits beside the bowler's stumps, on the side away from a right-arm-over bowler. */
const NON_STRIKER = new THREE.Vector3(1.2, 0, FIELD.poppingZ + 0.45);

/** Skin tones on the shared fielder body: tints on its albedo (young_asian_male). */
const TONES = [new THREE.Color(1, 1, 1), new THREE.Color(0.8, 0.66, 0.56), new THREE.Color(0.56, 0.42, 0.33), new THREE.Color(0.4, 0.29, 0.22)];

const WALK_SPEED = 0.902;   // fielder.json walk
const WALK_SECS = 2.0;      // 1.5 cycles: ends on a heel strike, both feet down
const BACKUP_SPEED = 0.979; // batter.json backup
const BACKUP_SECS = 1.3333; // one cycle

export interface Figure {
  p: Player;
  drive: Driver;
  spot?: Spot;
  home: THREE.Vector3;
  face: number;
  /** Soft contact shadow, for figures outside the sun's shadow map (blobOn: placed outside it now). */
  blob?: THREE.Mesh;
  blobOn?: boolean;
}

export interface Fielding {
  figures: Figure[];
  keeper: Figure;
  fielders: Figure[];
  umpireBowlerEnd: Figure;
  umpireSquareLeg: Figure;
  nonStriker: Figure | null;
  /** The figure at a fielding position, by its label ('point', 'keeper', ...). */
  at(label: string): Figure;
  /** Pose everyone for an LBW-style delivery at time t (seconds from the top of the run-up). */
  setTime(t: number, c: Clock): void;
  /** Set the field for pace (keeper back, slips) or spin (keeper up, catchers in), mirrored for a left-handed
   *  striker (hand -1). */
  setField(kind: 'pace' | 'spin', hand?: 1 | -1): void;
  /** The side of the stumps the bowler runs in on (-1: -X, a right-armer over the wicket): the non-striker and the
   *  bowler's-end umpire stand on the other side. */
  setRunSide(side: 1 | -1): void;
  readonly field: 'pace' | 'spin';
  readonly hand: 1 | -1;
  /** The non-striker is a batter model in the batting side's kit, loaded with the striker. */
  setNonStriker(p: Player | null): void;
  /** Everyone back on their marks, facing their way (an incident may have moved them). */
  resetPlacement(): void;
  /** Per frame: cull figures outside the view (`toLight`: towards the sun, so shadows in view keep their caster)
   *  and hide whoever the camera stands in for. */
  updateVisibility(camera: THREE.Camera, hide: (Figure | null)[], toLight?: THREE.Vector3): void;
  setOpacity(a: number): void;
  /** Re-dress the keeper and fielders in `team`'s kit (Test whites or colours); names and numbers stay. */
  setKit(team: Team): void;
  /** The umpires' Test outfit (dark suit, white shirt and tie) or their usual kit. */
  setUmpireOutfit(test: boolean): void;
  dispose(): void;
}

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.42)');
  grd.addColorStop(0.55, 'rgba(0,0,0,0.2)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const faceTo = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

/** Load the fielding side (keeper and nine fielders in `team`'s kit) and both umpires. `shadowCentre` and
 *  `shadowRadius` describe the sun's shadow map (stage.fitShadow): figures outside it get a contact shadow. */
export async function createFielding(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, team: Team,
  shadowCentre = new THREE.Vector3(0, 0, -2), shadowRadius = 22,
): Promise<Fielding> {
  const outfield = SPOTS.filter((s) => s.kind !== 'keeper');
  const [[keeper], fielders, umpires] = await Promise.all([
    loadPlayers(renderer, 'keeper', team, [{ surname: SPOTS[0].name, number: SPOTS[0].number }], 'crouch'),
    loadPlayers(renderer, 'fielder', team, outfield.map((s) => ({ surname: s.name, number: s.number })), 'idle'),
    loadPlayers(renderer, 'umpire', UMPIRE_KIT, [{ surname: '', number: -1 }, { surname: '', number: -1 }], 'stance'),
  ]);
  // skin tones: one tinted copy of the shared skin material per tone (a clone loses its shader patches: re-apply)
  const toneMats = new Map<number, THREE.Material>();
  fielders.forEach((p, i) => {
    const tone = outfield[i].tone;
    if (!tone) return;
    p.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m.material as THREE.Material).name !== 'skin') return;
      let tm = toneMats.get(tone);
      if (!tm) {
        const c = (m.material as THREE.MeshStandardMaterial).clone();
        c.color.copy(TONES[tone]);
        toneMats.set(tone, (tm = c));
      }
      m.material = tm;
    });
    applyBakedAO(p.root);
  });
  // the non-striker stands like a fielder between deliveries (the batter set has no idle of its own)
  const idleForBatter = retargetClip(fielders[0].clips.find((c) => c.name === 'idle')!, 'idle_rt');

  const blobMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false });
  const blobGeo = new THREE.PlaneGeometry(1.4, 1.4).rotateX(-Math.PI / 2);
  const figures: Figure[] = [];
  const add = (p: Player, at: THREE.Vector3, face: number, spot?: Spot, extra: THREE.AnimationClip[] = []) => {
    p.root.position.copy(at);
    p.root.rotation.y = face;
    p.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
    applyStadiumShadow(p.root);
    scene.add(p.root);
    const f: Figure = { p, drive: new Driver(p, extra), spot, home: at.clone(), face };
    if (spot) {
      // fielders move between the pace and spin fields: each has a blob, shown only outside the shadow map
      f.blob = new THREE.Mesh(blobGeo, blobMat);
      f.blob.position.set(at.x, 0.012, at.z);
      f.blobOn = Math.hypot(at.x - shadowCentre.x, at.z - shadowCentre.z) > shadowRadius - 1;
      scene.add(f.blob);
    }
    figures.push(f);
    return f;
  };
  const fKeeper = add(keeper, new THREE.Vector3(SPOTS[0].x, 0, SPOTS[0].z), 0, SPOTS[0]);
  const fFielders = fielders.map((p, i) => {
    const s = outfield[i];
    return add(p, new THREE.Vector3(s.x, 0, s.z), faceTo(s.x, s.z, STRIKER.x, STRIKER.z), s);
  });
  const fUmpB = add(umpires[0], UMPIRE_BOWLER_END, Math.PI);
  const fUmpS = add(umpires[1], UMPIRE_SQUARE_LEG, -Math.PI / 2);
  let fNon: Figure | null = null;
  let field: 'pace' | 'spin' = 'pace';
  let fieldHand: 1 | -1 = 1;
  let runSide: 1 | -1 = -1;
  const kindOf = (f: Figure) => (f.spot ? (field === 'spin' ? SPIN_AT[f.spot.label].kind : f.spot.kind) : undefined);
  function setField(kind: 'pace' | 'spin', hand: 1 | -1 = 1) {
    field = kind;
    fieldHand = hand;
    STRIKER.x = 0.2 * hand;
    for (const f of figures) {
      if (!f.spot) continue;
      const at0 = kind === 'spin' ? SPIN_AT[f.spot.label] : f.spot;
      const at = { x: at0.x * hand, z: at0.z };
      f.home.set(at.x, 0, at.z);
      f.face = f.spot.kind === 'keeper' ? 0 : faceTo(at.x, at.z, STRIKER.x, STRIKER.z);
      f.p.root.position.copy(f.home);
      f.p.root.rotation.y = f.face;
      f.blobOn = Math.hypot(at.x - shadowCentre.x, at.z - shadowCentre.z) > shadowRadius - 1;
      f.blob?.position.set(at.x, 0.012, at.z);
    }
  }

  function setRunSide(side: 1 | -1) {
    runSide = side;
    fUmpB.home.set(-UMPIRE_BOWLER_END.x * side, 0, UMPIRE_BOWLER_END.z);
    fUmpB.p.root.position.copy(fUmpB.home);
    if (fNon) {
      fNon.home.set(-NON_STRIKER.x * side, 0, NON_STRIKER.z);
      fNon.p.root.position.copy(fNon.home);
    }
  }

  /** A figure's segments with its appeal on the end: `delay` after the shout starts (as he picks it up). */
  function appealing(f: Figure, segs: Seg[], c: Clock, delay: number, clip: 'appeal' | 'appeal_one'): Seg[] {
    if (c.appeal === undefined || !f.drive.has(clip)) return segs;
    return [...segs, { clip, t0: c.appeal + delay, fade: 0.22 }];
  }

  /** The user's list, 22 December 2026: "the fielders must do angry reactions to the umpire": hands on heads, arms
   *  flung out at him, then hands on hips, glaring. */
  function fuming(f: Figure, segs: Seg[], c: Clock, i: number): Seg[] {
    if (c.react === undefined || !f.drive.has('angry')) return segs;
    return [...segs, { clip: 'angry', t0: c.react + 0.11 * (i % 5), fade: 0.3 }];
  }

  const dir = new THREE.Vector3();
  function setTime(t: number, c: Clock) {
    const tr = c.tRelease;
    // the keeper's take frame meets the ball where it would reach him (it loses ~12% of its pace off the pitch)
    const flight = (FIELD.stumpsZ - fKeeper.home.z - 1.0) / ((c.speedKmh / 3.6) * 0.88);
    figures.forEach((f, i) => {
      const ph = (i * 0.37) % 1; // so the idle loops don't breathe in step
      const s = f.spot;
      const kind = kindOf(f);
      if (f === fNon) {
        // backs up as the bowler reaches the crease: one walk cycle down the pitch, then stands
        const t0 = tr - 0.5;
        const w = THREE.MathUtils.clamp(t - t0, 0, BACKUP_SECS);
        f.p.root.position.set(f.home.x, 0, f.home.z - w * BACKUP_SPEED);
        f.drive.apply([
          { clip: 'idle_rt', t0: 0, loop: true, phase: ph * 2 },
          { clip: 'backup', t0, fade: 0.25, loop: true },
          { clip: 'idle_rt', t0: t0 + BACKUP_SECS - 0.2, fade: 0.4, loop: true },
        ], t);
      } else if (!s) {
        const sig = f === fUmpB && c.signal && f.drive.has(c.signal.clip) ? c.signal : null;
        f.drive.apply(sig ? [{ clip: 'stance', t0: 0, loop: true, phase: ph * 2 }, { clip: sig.clip, t0: sig.t0, fade: 0.12 }]
          : [{ clip: 'stance', t0: 0, loop: true, phase: ph * 2 }], t);
      } else if (kind === 'keeper' && c.keeper) {
        const k = c.keeper;
        const across = THREE.MathUtils.smoothstep(t, c.tRelease - 0.3, k.tTake - 0.15);
        f.p.root.position.set(THREE.MathUtils.lerp(k.x0 ?? f.home.x, k.x, across), 0, k.z ?? f.home.z);
        const t0 = k.tTake - TAKE[k.clip];
        // (a stumping has its own appeal, to square leg, in the clip)
        f.drive.apply(fuming(f, k.clip !== 'stump'
          ? appealing(f, [{ clip: 'crouch', t0: 0, loop: true, phase: ph }, { clip: k.clip, t0, fade: 0.2 }], c, 0.05, 'appeal')
          : k.hold ? [{ clip: 'stump', t0, hold: TAKE.stump + 0.05 }]
          : [{ clip: 'stump', t0, hold: TAKE.stump }, { clip: 'stump', t0: k.tTake + (k.pause ?? 0), phase: TAKE.stump }], c, i), t);
      } else if (kind === 'keeper' && field === 'spin') {
        // up to the stumps: crouched over them, rising with the ball as it reaches the batter (the take itself
        // never comes: the pad gets there first)
        f.drive.apply(fuming(f, appealing(f, [{ clip: 'stump', t0: (c.tImpact ?? tr + 0.9) - 0.8, hold: 0.8 }], c, 0.05, 'appeal'), c, i), t);
      } else if (kind === 'keeper') {
        f.drive.apply(fuming(f, appealing(f, [{ clip: 'crouch', t0: 0, loop: true, phase: ph }, { clip: 'keep', t0: tr + flight - 1.05, fade: 0.2 }], c, 0.05, 'appeal'), c, i), t);
      } else if (kind === 'slip') {
        f.drive.apply(fuming(f, appealing(f, [{ clip: 'idle', t0: 0, loop: true, phase: ph * 2.5 }, { clip: 'ready', t0: tr - 0.9, fade: 0.45, loop: true }],
          c, 0.1 + 0.07 * (i % 3), i % 2 ? 'appeal_one' : 'appeal'), c, i), t);
      } else {
        // the ring and the deep walk in with the bowler and are set as he lets go
        const t0 = tr - WALK_SECS - 0.15;
        const w = THREE.MathUtils.clamp(t - t0, 0, WALK_SECS);
        dir.set(STRIKER.x - f.home.x, 0, STRIKER.z - f.home.z).normalize();
        f.p.root.position.copy(f.home).addScaledVector(dir, w * WALK_SPEED);
        const segs: Seg[] = [
          { clip: 'idle', t0: 0, loop: true, phase: ph * 2.5 },
          { clip: 'walk', t0, fade: 0.3, loop: true },
          { clip: 'ready', t0: t0 + WALK_SECS - 0.1, fade: 0.35, loop: true },
        ];
        f.drive.apply(fuming(f, kind === 'ring' ? appealing(f, segs, c, 0.2 + 0.08 * (i % 4), i % 3 === 0 ? 'appeal_one' : 'appeal') : segs, c, i), t);
      }
      f.blob?.position.set(f.p.root.position.x, 0.012, f.p.root.position.z);
    });
  }

  let opacity = 1;
  return {
    figures,
    keeper: fKeeper,
    fielders: fFielders,
    umpireBowlerEnd: fUmpB,
    umpireSquareLeg: fUmpS,
    get nonStriker() { return fNon; },
    setKit(team) {
      for (const f of [fKeeper, ...fFielders]) if (f.spot) applyKit(f.p.root, team, { surname: f.spot.name, number: f.spot.number });
    },
    setUmpireOutfit(test) {
      for (const f of [fUmpB, fUmpS]) {
        f.p.root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const mat = m.material as THREE.Material;
          const name = (mat.userData.kitBase as string | undefined) ?? mat.name;
          // (the suit has its own shoes)
          if (name === 'umpire_suit') m.visible = test;
          else if (name === 'kit_shirt' || name === 'kit_trousers' || name === 'spikes') m.visible = !test;
        });
      }
    },
    at(label) {
      const f = figures.find((x) => x.spot?.label === label);
      if (!f) throw new Error(`no fielder at ${label}`);
      return f;
    },
    setTime,
    setField,
    setRunSide,
    get field() { return field; },
    get hand() { return fieldHand; },
    setNonStriker(p) {
      if (fNon?.p === p) return;
      if (fNon) figures.splice(figures.indexOf(fNon), 1);
      fNon = p ? add(p, new THREE.Vector3(-NON_STRIKER.x * runSide, 0, NON_STRIKER.z), Math.PI, undefined, [idleForBatter]) : null;
    },
    resetPlacement() {
      for (const f of figures) {
        f.p.root.position.copy(f.home);
        f.p.root.rotation.y = f.face;
      }
    },
    updateVisibility(camera, hide, toLight) {
      if (opacity <= 0.01) return;
      cullPlayers(figures.map((f) => f.p.root), camera, toLight);
      for (const f of hide) if (f) f.p.root.visible = false;
      for (const f of figures) if (f.blob) f.blob.visible = !!f.blobOn && f.p.root.visible;
    },
    setOpacity(a) {
      if (a === opacity) return;
      opacity = a;
      for (const f of figures) {
        setPlayerOpacity(f.p.root, a);
        if (f.blob) f.blob.visible = !!f.blobOn && a > 0.01;
      }
    },
    dispose() {
      // the non-striker belongs to the batting side: its owner disposes it
      for (const f of figures) if (f !== fNon) disposePlayer(f.p);
      for (const f of figures) f.blob?.removeFromParent();
      for (const m of toneMats.values()) m.dispose();
      blobMat.map?.dispose();
      blobMat.dispose();
      blobGeo.dispose();
    },
  };
}
