import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchStadiumShadow } from './shadow';
import { ADS, PLACEHOLDER, drawAdvert } from './ads';

/** Floodlight pylon positions: angle (three.js rotation about Y from +X, towards -Z) and distance from the centre. */
export const PYLONS = [45, 135, 225, 315, 0, 180].map((deg) => ({ a: (deg * Math.PI) / 180, r: 132 }));
export const PYLON_H = 74;

const Y = new THREE.Vector3(0, 1, 0);

/** Square beam from a to b with width w. */
function beam(a: THREE.Vector3, b: THREE.Vector3, w: number) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const g = new THREE.BoxGeometry(w, len, w);
  const q = new THREE.Quaternion().setFromUnitVectors(Y, d.normalize());
  g.applyQuaternion(q);
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  g.deleteAttribute('uv');
  return g;
}

/** One lattice pylon in its own frame: base at the origin, the lamp head facing -Z (towards the field after placement). */
function pylonGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const panels = 12;
  const top = PYLON_H - 9;
  const half = (y: number) => 3.2 - 2.1 * (y / top);
  const corner = (y: number, i: number) => {
    const h = half(y);
    const sx = i === 0 || i === 3 ? -1 : 1;
    const sz = i < 2 ? -1 : 1;
    return new THREE.Vector3(sx * h, y, sz * h);
  };
  for (let p = 0; p < panels; p++) {
    const y0 = (top * p) / panels;
    const y1 = (top * (p + 1)) / panels;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      parts.push(beam(corner(y0, i), corner(y1, i), 0.32));
      parts.push(beam(corner(y1, i), corner(y1, j), 0.16));
      parts.push(beam(corner(y0, i), corner(y1, j), 0.11));
      parts.push(beam(corner(y0, j), corner(y1, i), 0.11));
    }
  }
  // head frame: tilted towards the field, platform and back bracing
  const tilt = THREE.MathUtils.degToRad(26);
  const headW = 15;
  const headH = 9;
  const c = new THREE.Vector3(0, top + headH / 2 + 0.5, -1.2);
  const ux = new THREE.Vector3(1, 0, 0);
  const uy = new THREE.Vector3(0, Math.cos(tilt), -Math.sin(tilt)); // top leans towards the field: lamps aim down at it
  const P = (x: number, y: number) => c.clone().addScaledVector(ux, x).addScaledVector(uy, y);
  for (let k = 0; k <= 5; k++) {
    const y = -headH / 2 + (headH * k) / 5;
    parts.push(beam(P(-headW / 2, y), P(headW / 2, y), 0.22));
  }
  for (const x of [-headW / 2, -headW / 4, 0, headW / 4, headW / 2]) parts.push(beam(P(x, -headH / 2), P(x, headH / 2), 0.22));
  for (let i = 0; i < 4; i++) parts.push(beam(corner(top, i), P(i === 0 || i === 3 ? -2.5 : 2.5, -headH / 2), 0.2));
  parts.push(beam(corner(top, 2), P(0, headH / 2), 0.25));
  parts.push(beam(corner(top, 3), P(0, headH / 2), 0.25));
  const frame = mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
  frame.computeVertexNormals();

  // lamps: 10 x 5 square floodlight units on the head, glass facing the field (-Z side of the head frame)
  // each unit: a dark housing with the glass on its field side (only the glass glows at night)
  const lamps: THREE.BufferGeometry[] = [];
  const housings: THREE.BufferGeometry[] = [];
  const nrm = new THREE.Vector3().crossVectors(uy, ux).normalize(); // (0, -sin, -cos): down towards the field
  for (let ix = 0; ix < 10; ix++) {
    for (let iy = 0; iy < 5; iy++) {
      const x = -headW / 2 + headW * ((ix + 0.5) / 10);
      const y = -headH / 2 + headH * ((iy + 0.5) / 5);
      const h = new THREE.BoxGeometry(1.1, 1.1, 0.5);
      h.lookAt(nrm);
      const p = P(x, y).addScaledVector(nrm, 0.35);
      h.translate(p.x, p.y, p.z);
      housings.push(h.toNonIndexed());
      const g = new THREE.PlaneGeometry(0.98, 0.98);
      g.lookAt(nrm);
      const q = P(x, y).addScaledVector(nrm, 0.61);
      g.translate(q.x, q.y, q.z);
      lamps.push(g.toNonIndexed());
    }
  }
  const lampGeo = mergeGeometries(lamps)!;
  const housingGeo = mergeGeometries(housings)!;
  return { frame, lampGeo, housingGeo };
}

export interface Pylons {
  group: THREE.Group;
  lampMat: THREE.MeshStandardMaterial;
  /** World positions of the lamp heads (for night key lights). */
  heads: THREE.Vector3[];
  setNight(n: boolean): void;
}

export function createPylons(): Pylons {
  const { frame, lampGeo, housingGeo } = pylonGeometry();
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.55, metalness: 0.6, name: 'pylon_steel' });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xd8dde3, emissive: 0xfff6e8, emissiveIntensity: 0, roughness: 0.2, metalness: 0.1, name: 'pylon_lamps' });
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x4a5056, roughness: 0.5, metalness: 0.5, name: 'pylon_housing' });
  patchStadiumShadow(steel);
  patchStadiumShadow(housingMat);
  const n = PYLONS.length;
  const fi = new THREE.InstancedMesh(frame, steel, n);
  const li = new THREE.InstancedMesh(lampGeo, lampMat, n);
  const hi = new THREE.InstancedMesh(housingGeo, housingMat, n);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const heads: THREE.Vector3[] = [];
  PYLONS.forEach((p, i) => {
    const pos = new THREE.Vector3(Math.cos(p.a) * p.r, 0, -Math.sin(p.a) * p.r);
    // local -Z must point at the centre
    q.setFromAxisAngle(Y, Math.atan2(pos.x, pos.z));
    m4.compose(pos, q, new THREE.Vector3(1, 1, 1));
    fi.setMatrixAt(i, m4);
    li.setMatrixAt(i, m4);
    hi.setMatrixAt(i, m4);
    heads.push(new THREE.Vector3(pos.x * 0.98, PYLON_H - 4, pos.z * 0.98));
  });
  fi.frustumCulled = li.frustumCulled = hi.frustumCulled = false;
  fi.name = 'pylons';
  li.name = 'pylon_lamps';
  hi.name = 'pylon_housings';
  const group = new THREE.Group();
  group.add(fi, li, hi);
  return {
    group,
    lampMat,
    heads,
    setNight(night) {
      lampMat.emissiveIntensity = night ? 4.5 : 0.0;
      lampMat.color.set(night ? 0xffffff : 0xd8dde3);
    },
  };
}

export interface BigScreen {
  mesh: THREE.Group;
  /** Redraw the screen: title line, big message, footer. */
  show(title: string, message: string, footer?: string, accent?: string): void;
  /** The screen's advertising space (ADS.screen): the placeholder until it is sold. */
  promo(): void;
  setNight(n: boolean): void;
}

/** Big video screen standing on the roof at a corner of the ground, facing the centre. */
/**
 * The big screen on the roof: `base` is the roof-top height at radius r, `lift` how far the screen's bottom edge stands
 * above it, so the whole screen clears the roof's leading edge when seen from the middle.
 */
export function createBigScreen(angle: number, r: number, base: number, lift = 8): BigScreen {
  const W = 26;
  const H = 10.5;
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 520;
  const g = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  // (pulled towards the camera in the depth test: a face only centimetres proud of the frame flickers away at 150 m)
  const screenMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.1, roughness: 0.3, name: 'big_screen',
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x202326, roughness: 0.6, metalness: 0.3, name: 'big_screen_frame' });
  patchStadiumShadow(frameMat);
  const grp = new THREE.Group();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), screenMat);
  const cy = base + lift + 0.6 + H / 2;
  face.position.set(0, cy, 0.45);
  const box = new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, H + 1.2, 0.7), frameMat);
  box.position.set(0, cy, 0);
  grp.add(face, box);
  const top = base + lift;
  const back = 5.5;
  const rise = top - 1 - base;
  const sLen = Math.hypot(back, rise);
  for (const x of [-W / 2.6, -W / 7.8, W / 7.8, W / 2.6]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, lift, 0.6), frameMat);
    leg.position.set(x, base + lift / 2, -0.5);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, sLen), frameMat);
    strut.position.set(x, base + rise / 2, -0.5 - back / 2);
    strut.rotation.x = -Math.atan2(rise, back);
    grp.add(leg, strut);
  }
  // cross bracing between the legs
  for (const y of [base + lift * 0.35, base + lift * 0.75]) {
    const tie = new THREE.Mesh(new THREE.BoxGeometry(W * 0.78, 0.3, 0.3), frameMat);
    tie.position.set(0, y, -0.5);
    grp.add(tie);
  }
  grp.position.set(Math.cos(angle) * r, 0, -Math.sin(angle) * r);
  grp.rotation.y = Math.atan2(-grp.position.x, -grp.position.z);
  grp.name = 'big_screen';

  const draw = (title: string, message: string, footer = '', accent = '#ffcf33') => {
    const bg = g.createLinearGradient(0, 0, 0, c.height);
    bg.addColorStop(0, '#0b1d3a');
    bg.addColorStop(1, '#04070d');
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = accent;
    g.fillRect(0, 0, c.width, 86);
    g.fillStyle = '#0b1220';
    g.font = '800 58px "UCKit", "Arial Narrow", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(title, c.width / 2, 46, c.width * 0.92);
    g.fillStyle = '#ffffff';
    g.font = '800 210px "UCKit", "Arial Narrow", sans-serif';
    g.fillText(message, c.width / 2, 280, c.width * 0.9);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.font = '700 50px "UCKit", "Arial Narrow", sans-serif';
    g.fillText(footer, c.width / 2, 455, c.width * 0.92);
    // LED pixel grid
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < c.height; y += 4) g.fillRect(0, y, c.width, 1);
    for (let x = 0; x < c.width; x += 4) g.fillRect(x, 0, 1, c.height);
    tex.needsUpdate = true;
  };
  const grid = () => {
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < c.height; y += 4) g.fillRect(0, y, c.width, 1);
    for (let x = 0; x < c.width; x += 4) g.fillRect(x, 0, 1, c.height);
    tex.needsUpdate = true;
  };
  const promo = () => {
    const a = ADS.screen;
    if (a.img || a.text !== PLACEHOLDER) {
      drawAdvert(g, a, 0, 0, c.width, c.height, { font: 150, onLoad: promo });
    } else {
      // unsold: the placeholder over two lines, framed
      g.fillStyle = a.bg;
      g.fillRect(0, 0, c.width, c.height);
      if (a.frame) {
        g.strokeStyle = a.frame;
        g.lineWidth = 14;
        g.strokeRect(34, 34, c.width - 68, c.height - 68);
      }
      g.fillStyle = a.fg;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '800 150px "UCKit", "Arial Narrow", sans-serif';
      g.fillText('AVAILABLE FOR', c.width / 2, 190, c.width * 0.84);
      g.fillStyle = a.frame ?? a.fg;
      g.fillText('PROMOTION', c.width / 2, 345, c.width * 0.84);
    }
    grid();
  };
  promo();
  return {
    mesh: grp,
    show: draw,
    promo,
    setNight(n) {
      screenMat.emissiveIntensity = n ? 1.3 : 1.6;
    },
  };
}
