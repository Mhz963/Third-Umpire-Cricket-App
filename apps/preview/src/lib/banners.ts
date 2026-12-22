// Painted ground banners: sponsor space on the grass behind each wicket, two panels side by side with a gap behind
// the keeper. Each is painted anamorphically, as the logos on real outfields are: stretched along the ground so that
// from the game's main camera (behind the umpire, the phone framing) it stands up square like a board, behind the
// keeper and the slips and below the ball count. The pair at the bowler's end is the mirror image, for the cameras
// that look back up the pitch. Until sold they show the placeholder (ads.ts: ADS.ground), drawn here as a painted
// panel: "AVAILABLE FOR PROMOTION" over two lines (the user's list, 22 December 2026: professional banners in the grass
// behind the keeper that say available for promotion).
import * as THREE from 'three';
import { ADS, PLACEHOLDER, drawAdvert, type Advert } from './ads';
import { VIEWS } from './views';
import { loadKitFont } from './kit';

export interface GroundAds {
  group: THREE.Group;
  dispose(): void;
}

/** Each panel as the camera should see it: this wide and high (m), standing on the grass this far from the middle of
 *  the pitch; the two of a pair this far apart. A portrait phone sees about 7 m across at that distance. */
const W = 3.0, H = 1.1, GAP = 0.5, NEAR = 36;
/** The panels' centres along the row (m from the camera's centre line): its left one, then its right. */
const PANELS = [-(W + GAP) / 2, (W + GAP) / 2];
/** Painted this far above the grass (with a polygon offset as well, so it never flickers into it). */
const LIFT = 0.012;
/** Grid of the painted area: fine enough that the texture follows the projection without a kink at the seams. */
const NX = 36, NY = 8;

/** The unsold panel: a deep blue ground with a lighter top, a white keyline as painted logos are edged, and the words
 *  in the kit's condensed letters, a gold rule between the lines. */
function drawPlaceholder(g: CanvasRenderingContext2D, a: Advert, w: number, h: number) {
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#2f6be0');
  grd.addColorStop(1, a.bg);
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
  const m = h * 0.075;
  g.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  g.lineWidth = h * 0.032;
  g.strokeRect(m, m, w - 2 * m, h - 2 * m);
  g.fillStyle = a.fg;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${Math.round(h * 0.02)}px`;
  g.font = `800 ${Math.round(h * 0.25)}px "UCKit", "Arial Narrow", sans-serif`;
  g.fillText('AVAILABLE FOR', w / 2, h * 0.42, w * 0.8);
  g.fillStyle = a.frame ?? '#ffcf33';
  g.fillRect(w * 0.34, h * 0.5, w * 0.32, h * 0.03);
  g.fillStyle = a.fg;
  (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${Math.round(h * 0.012)}px`;
  g.font = `800 ${Math.round(h * 0.34)}px "UCKit", "Arial Narrow", sans-serif`;
  g.fillText('PROMOTION', w / 2, h * 0.84, w * 0.84);
}

function paint(i: number) {
  const c = document.createElement('canvas');
  c.width = 1536;
  c.height = Math.round((1536 * H) / W);
  const g = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  const a = ADS.ground[i % ADS.ground.length];
  const draw = () => {
    if (a.text === PLACEHOLDER && !a.img) drawPlaceholder(g, a, c.width, c.height);
    else drawAdvert(g, a, 0, 0, c.width, c.height, { font: c.height * 0.5, onLoad: draw });
    t.needsUpdate = true;
  };
  draw();
  loadKitFont().then(draw, () => {}); // again once the lettering's font is in
  return t;
}

/** The unsold panel's artwork on a texture this shape (w x h m), always the placeholder: the fans' banners in the
 *  stands carry it too (fanbanners.ts). */
export function promoTexture(w: number, h: number, px = 1024) {
  const c = document.createElement('canvas');
  c.width = px;
  c.height = Math.round((px * h) / w);
  const g = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const draw = () => {
    drawPlaceholder(g, ADS.ground[0], c.width, c.height);
    t.needsUpdate = true;
  };
  draw();
  loadKitFont().then(draw, () => {});
  return t;
}

/** One painted panel at one end (+1: behind the striker, -1: behind the bowler), seen square from this eye: `cx` m to
 *  the camera's right of its centre line. */
function banner(end: 1 | -1, eye: THREE.Vector3, aim: THREE.Vector3, tex: THREE.Texture, cx: number, name: string) {
  // the upright panel stands across the pitch line, the pair centred where the camera's centre line crosses it
  const z = -end * NEAR;
  const k = (eye.z - z) / (eye.z - aim.z);
  const xc = eye.x + (aim.x - eye.x) * k + end * cx;
  const pos: number[] = [], uv: number[] = [], nrm: number[] = [], idx: number[] = [];
  const q = new THREE.Vector3();
  for (let j = 0; j <= NY; j++) {
    for (let i = 0; i <= NX; i++) {
      const u = i / NX, v = j / NY;
      // the camera's right is +x looking down the pitch to the striker, -x looking back
      q.set(xc + end * (u - 0.5) * W, v * H, z);
      // where the line from the eye through that point meets the grass
      const s = (eye.y - LIFT) / (eye.y - q.y);
      q.sub(eye).multiplyScalar(s).add(eye);
      pos.push(q.x, LIFT, q.z);
      uv.push(u, v);
      nrm.push(0, 1, 0);
    }
  }
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1;
      // (facing up: the far end is this one turned half round, so the winding holds)
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setIndex(idx);
  const mat = new THREE.MeshStandardMaterial({
    map: tex, roughness: 0.9, metalness: 0, transparent: true, opacity: 0.95, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, name: 'ground_banner',
  });
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.receiveShadow = true;
  m.renderOrder = 1;
  return m;
}

export function createGroundAds(): GroundAds {
  const v = VIEWS.umpire.phone ?? VIEWS.umpire;
  const eye = new THREE.Vector3(...v.pos), aim = new THREE.Vector3(...v.target);
  const flip = (p: THREE.Vector3) => new THREE.Vector3(-p.x, p.y, -p.z);
  const group = new THREE.Group();
  group.name = 'ground_banners';
  const texs = [0, 1, 2, 3].map(paint);
  PANELS.forEach((cx, i) => {
    group.add(banner(1, eye, aim, texs[i], cx, `ground_banner_striker_${i}`));
    group.add(banner(-1, flip(eye), flip(aim), texs[2 + i], cx, `ground_banner_bowler_${i}`));
  });
  return {
    group,
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      });
      for (const t of texs) t.dispose();
    },
  };
}
