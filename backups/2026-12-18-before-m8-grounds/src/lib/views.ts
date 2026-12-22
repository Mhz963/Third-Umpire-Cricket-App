// Camera presets shared by the pages. Positions are in world metres (Y up, bowler's end +Z, batter's end -Z).
import * as THREE from 'three';
import { FIELD } from './field';

export interface View {
  label: string;
  pos: [number, number, number];
  target: [number, number, number];
  /** Vertical field of view in degrees. */
  fov: number;
  /** Portrait-phone variant (vertical fov tuned for a 9:20 screen), if it differs. */
  phone?: { pos: [number, number, number]; target: [number, number, number]; fov: number };
}

export const VIEWS: Record<string, View> = {
  // the game's view: behind the umpire at the bowler's end, raised so the bowler's delivery (low in the frame) and
  // the batter (upper middle) don't overlap; in portrait the batter is about a fifth of the screen high
  umpire: {
    label: "Umpire's view",
    pos: [-0.3, 1.66, FIELD.stumpsZ + 1.85],
    target: [0.0, -0.45, 0.0],
    fov: 40,
    phone: { pos: [-0.42, 4.0, FIELD.stumpsZ + 9.95], target: [0.04, 0.0, -6.3], fov: 16 },
  },
  // the umpire's own eye line: lower and closer, the bowler brushes past on the left
  umpireEye: {
    label: "Umpire's eye",
    pos: [0.25, 1.7, FIELD.stumpsZ + 1.6],
    target: [0.0, 0.45, -FIELD.poppingZ],
    fov: 30,
    phone: { pos: [0.25, 1.72, FIELD.stumpsZ + 1.6], target: [0.0, 0.5, -FIELD.poppingZ + 0.6], fov: 21 },
  },
  // run-outs and stumpings at the batter's end, from the square-leg umpire
  squareLeg: {
    // in line with the popping crease, so the line is seen edge-on wherever the camera aims; the portrait variant
    // turns a little towards the stumps to hold the crease, the wicket and the keeper standing up
    label: 'Square leg',
    pos: [21, 1.72, -FIELD.poppingZ],
    target: [0, 0.55, -FIELD.poppingZ],
    fov: 36,
    phone: { pos: [19.5, 1.72, -FIELD.poppingZ], target: [0, 0.68, -FIELD.poppingZ - 0.6], fov: 22 },
  },
  crease: {
    // the run-out replay: low and side-on at the popping crease, from the bat sliding in to the bails
    label: 'Crease (run-out replay)',
    pos: [4.6, 0.42, -FIELD.poppingZ],
    target: [0, 0.22, -FIELD.poppingZ - 0.45],
    fov: 30,
    phone: { pos: [7.0, 0.55, -FIELD.poppingZ], target: [0, 0.3, -FIELD.poppingZ - 0.42], fov: 34 },
  },
  broadcast: {
    label: 'TV (bowler\'s end)',
    pos: [0.0, 10.5, 62],
    target: [0.0, 0.6, -8.5],
    fov: 10.5,
    phone: { pos: [0.0, 10.5, 62], target: [0.0, 0.8, -7.2], fov: 13 },
  },
  batter: {
    label: 'Batter close-up',
    pos: [-3.4, 1.3, -6.2],
    target: [0.15, 0.75, -8.9],
    fov: 35,
  },
  pitch: { label: 'Pitch', pos: [3.2, 1.7, -4.2], target: [0.0, 0.1, -9.6], fov: 45 },
  stumps: {
    label: 'Stumps',
    pos: [0.55, 0.62, -8.9],
    target: [0.0, 0.45, -10.06],
    fov: 35,
    phone: { pos: [0.42, 0.55, -8.55], target: [0.0, 0.38, -10.06], fov: 34 },
  },
  // front-foot no-ball check: in line with the bowler's popping crease, looking along it at ankle height
  noBall: {
    label: 'No-ball check',
    pos: [-7.5, 0.4, FIELD.poppingZ],
    target: [-0.55, 0.2, FIELD.poppingZ],
    fov: 14,
    phone: { pos: [-7.0, 0.45, FIELD.poppingZ], target: [-0.55, 0.62, FIELD.poppingZ], fov: 15 },
  },
  hawkeye: {
    // DRS ball tracking: high behind the bowler's arm on a long lens, like the broadcast camera, so the whole tracked
    // path from the hand to the stumps is in shot and the bowler drops out of the bottom after release
    label: 'Ball tracking (DRS)',
    pos: [0.0, 4.6, 24.0],
    target: [-0.15, 0.45, -6.6],
    fov: 14,
    phone: { pos: [0.0, 6.2, 24.5], target: [-0.3, 0.55, -7.0], fov: 11 },
  },
  hawkeyeStumps: {
    // DRS close-up the ball-tracking camera flies to for the prediction (players faded out): from the bowler's half on
    // a long lens, as broadcast ball tracking does, so the stumps fill the shot without the path bloating near the lens
    label: 'Ball tracking · stumps',
    pos: [0.3, 2.1, 5.0],
    target: [-0.05, 0.45, -10.06],
    fov: 9,
    phone: { pos: [0.3, 2.3, 6.5], target: [-0.16, 0.5, -10.06], fov: 6.5 },
  },
  // ball tracking side on, square of the wicket at bail height: for the ball that would have gone over the bails or
  // only just clipped them, where the question is its height (a long lens on the last stretch to the stumps)
  hawkeyeSide: {
    label: 'Ball tracking · side on',
    pos: [8.0, 0.65, -9.75],
    target: [0.0, 0.5, -9.75],
    fov: 24,
    // (portrait: the stumps a little right of centre, the last metre of the path coming in from the left)
    phone: { pos: [8.4, 0.7, -9.82], target: [0.0, 0.5, -9.82], fov: 26 },
  },
  // full toss that would have pitched before the stumps: ball tracking shows the line from directly above the
  // wicket (ICC DRS 3.4.8), since it can't say how high it would have bounced
  hawkeyeTop: {
    label: 'Ball tracking · from above',
    pos: [0.0, 9.0, -8.55],
    target: [0.0, 0.0, -9.0],
    fov: 30,
    phone: { pos: [0.0, 11.5, -8.45], target: [0.0, 0.0, -8.95], fov: 26 },
  },
  aerial: { label: 'Aerial', pos: [110, 85, 135], target: [0, 0, 0], fov: 45 },
  stands: { label: 'Stands', pos: [0, 2, 0], target: [60, 18, -60], fov: 55 },
};

/** Point a camera along a preset; `portrait` picks the phone variant when there is one. */
export function applyView(camera: THREE.PerspectiveCamera, view: View, portrait = false, target?: THREE.Vector3) {
  const v = portrait && view.phone ? view.phone : view;
  camera.position.fromArray(v.pos);
  camera.fov = v.fov;
  camera.updateProjectionMatrix();
  const t = new THREE.Vector3().fromArray(v.target);
  camera.lookAt(t);
  target?.copy(t);
}
