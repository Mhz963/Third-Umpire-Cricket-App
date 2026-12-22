import * as THREE from 'three';
import { loadGLB, fixMaterials, floatGeometry } from './assets';
import { FIELD, ovalPoint } from './field';
import { ADS, drawAdvert, type Advert } from './ads';
import { patchStadiumShadow } from './shadow';
import type { PylonCfg } from './structures';
import type { VenueId } from './venues';

// A ground is built in Blender (tools/blender/ucb/venues.py) from a few stand types, each one module (1/32 of the
// ring) wide, plus special buildings. stands.json says which stand stands in each of the 32 slots round the ground,
// where the buildings go, and where the seats, sight screens, floodlights and big screens are.

export interface StandRow { tier: number; r: number; h: number; depth: number; aisle: number }
export interface StandData {
  rows: StandRow[];
  /** Fascias under the tiers above (an LED ribbon runs along them where the stand has one). */
  fascias: { r: number; h0: number; h1: number }[];
  front: { r: number; h: number };
  roof?: { lead_r: number; lead_h: number; back_r: number; back_h: number; out_r: number; top: number };
}
/** A straight row of seats in a building, in its own frame (Blender axes: x out from the middle, y along the row). */
export interface SeatLine { x: number; h: number; y0: number; y1: number }
export interface PieceData { name: string; angle: number; lines: SeatLine[] }
export interface ScreenCfg { a: number; r: number; base: number; lift: number }
export interface VenueData {
  id: VenueId;
  name: string;
  modules: number;
  delta: number;
  seat_w: number;
  aisle_half: number;
  stands: Record<string, StandData>;
  /** The stand type in each module slot (slot k faces the middle from angle k * delta); null where a building is. */
  slots: (string | null)[];
  pieces: PieceData[];
  seat_colours: string[];
  /** Behind each wicket: a black drape over the lower tier, or a board standing in front of the stands. */
  sight: { kind: 'drape' | 'board'; r?: number; h?: number };
  /** The roofline ring for the analytic shadow (shadow.ts). */
  shadow: { r: number; h: number; out: number; slope: number };
  pylons: PylonCfg;
  /** The live big screen, then the advertising screen. Angles in degrees. */
  screens: ScreenCfg[];
  backdrop: { kind: 'trees' | 'desert'; r: number; h: number } | null;
  /** How full the ground is (1 = the usual crowd). */
  crowd: number;
}
/** A seat with a spectator in it, perhaps: position, the angle they face the middle from, tier and row. */
export interface SeatSpot { x: number; y: number; z: number; a: number; tier: number; row: number }

export interface Stadium {
  group: THREE.Group;
  data: VenueData;
  seats: SeatSpot[];
  /** Centre angles and half-width (radians) of the sight screens. */
  sightAngles: number[];
  sightHalf: number;
  update(t: number): void;
  setNight(night: boolean): void;
  /** White sight screens for the red ball (Tests), black for the white ball. */
  setSightScreens(white: boolean): void;
  dispose(): void;
}

/** Angle (three.js rotation about Y) of module k. Module k's centre direction is (cos a, 0, -sin a). */
export const moduleAngle = (k: number, delta: number) => k * delta;
const Y = new THREE.Vector3(0, 1, 0);

/** LED advert strip: the panels of the ad inventory side by side, drawn as an LED matrix (dot pitch visible up
 *  close). Redrawn when a sponsor's image arrives. */
function ledAdTexture(w: number, h: number, ads: Advert[], style: 'board' | 'ribbon') {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = THREE.RepeatWrapping;
  const draw = () => {
    const pw = w / ads.length;
    ads.forEach((a, i) => drawAdvert(g, a, i * pw, 0, pw, h, { font: h * (style === 'board' ? 0.64 : 0.62), onLoad: draw }));
    // a little shading down the panel, as an LED board has
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(255,255,255,0.06)');
    grad.addColorStop(1, `rgba(0,0,0,${style === 'board' ? 0.22 : 0.1})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    // LED dot matrix
    const p = 4;
    g.fillStyle = 'rgba(0,0,0,0.28)';
    for (let y = 0; y < h; y += p) g.fillRect(0, y, w, 1);
    for (let x = 0; x < w; x += p) g.fillRect(x, 0, 1, h);
    t.needsUpdate = true;
  };
  draw();
  return t;
}

/** A strip round a circle (radius r, from h0 to h1) facing the middle, over module angles a0..a1 (the whole ring by
 *  default). u runs once per uLen metres, left to right as seen from the middle. */
function ringStrip(r: number, h0: number, h1: number, uLen: number, segs = 256, a0 = 0, a1 = Math.PI * 2) {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    // (drawn with z = +sin: the angle runs the other way to the modules')
    const a = -a1 + ((a1 - a0) * i) / segs;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const u = (((a1 - a0) * i) / segs) * r / uLen;
    pos.push(c * r, h0, s * r, c * r, h1, s * r);
    uv.push(u, 0, u, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** LED perimeter boards just outside the rope: emissive face, dark frame, slight backwards lean. Taller than most
 *  grounds' (1.4 m, the double-height boards of the big events), so the sponsors' space reads from the main camera. */
function perimeterBoards(tex: THREE.Texture) {
  const [ax, az] = FIELD.boundary;
  const gap = FIELD.boardsGap;
  const H = 1.4;
  const lean = 0.19;
  const segs = 600;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const back: number[] = [];
  const bidx: number[] = [];
  let len = 0;
  let prev: [number, number] | null = null;
  const panel = 42; // metres per texture repeat (7 m a panel)
  for (let i = 0; i <= segs; i++) {
    const t = (i / segs) * Math.PI * 2;
    const [x0, z0, nx, nz] = ovalPoint(t, ax, az);
    const x = x0 + nx * gap;
    const z = z0 + nz * gap;
    if (prev) len += Math.hypot(x - prev[0], z - prev[1]);
    prev = [x, z];
    pos.push(x, 0.05, z, x + nx * lean, H, z + nz * lean);
    uv.push(len / panel, 0, len / panel, 1);
    const bx = x + nx * (lean + 0.25);
    const bz = z + nz * (lean + 0.25);
    back.push(x + nx * lean, H, z + nz * lean, bx, H, bz, bx, 0, bz);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    const b = i * 3;
    bidx.push(b, b + 3, b + 1, b + 1, b + 3, b + 4, b + 1, b + 4, b + 2, b + 2, b + 4, b + 5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const face = new THREE.Mesh(
    g,
    new THREE.MeshStandardMaterial({ color: 0x050505, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.0, roughness: 0.35, name: 'boards' }),
  );
  face.name = 'led_boards';
  const gb = new THREE.BufferGeometry();
  gb.setAttribute('position', new THREE.Float32BufferAttribute(back, 3));
  gb.setIndex(bidx);
  gb.computeVertexNormals();
  const frame = new THREE.Mesh(gb, new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6, side: THREE.DoubleSide, name: 'boards_frame' }));
  frame.castShadow = true;
  face.castShadow = true;
  const grp = new THREE.Group();
  grp.add(face, frame);
  return { grp, mat: face.material as THREE.MeshStandardMaterial };
}

const sightMat = () => new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.95, side: THREE.DoubleSide, name: 'sight_screen' });

/** Black sight screen draped over the lower tier behind a wicket (seats covered, no crowd). */
function sightDrape(st: StandData, angle: number, halfAngle: number) {
  const low = st.rows.filter((r) => r.tier === 0);
  const r0 = st.front.r - 0.08;
  const h0 = st.front.h + 0.2;
  const last = low[low.length - 1];
  const r1 = last.r + last.depth;
  const h1 = last.h + 1.3;
  const segs = 12;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = angle - halfAngle + (2 * halfAngle * i) / segs;
    const c = Math.cos(a);
    const s = -Math.sin(a);
    pos.push(c * r0, 0.4, s * r0, c * r0, h0, s * r0, c * r1, h1, s * r1);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 3;
    const b = a + 3;
    idx.push(a, a + 1, b, b, a + 1, b + 1, a + 1, a + 2, b + 1, b + 1, a + 2, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, sightMat());
  m.receiveShadow = true;
  m.name = 'sight_screen';
  return m;
}

/** A sight screen standing on its own in front of the stands: a curved board on a dark steel frame. */
function sightBoard(r: number, h: number, angle: number, halfAngle: number) {
  const segs = 12;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = angle - halfAngle + (2 * halfAngle * i) / segs;
    const c = Math.cos(a);
    const s = -Math.sin(a);
    pos.push(c * r, 0.35, s * r, c * r, h, s * r);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const board = new THREE.Mesh(g, sightMat());
  board.receiveShadow = true;
  board.castShadow = true;
  board.name = 'sight_screen';
  // the frame behind it: posts, raking struts and a top rail
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.6, metalness: 0.4, name: 'sight_frame' });
  patchStadiumShadow(steel);
  const parts = new THREE.Group();
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = angle - halfAngle * 0.94 + (1.88 * halfAngle * i) / (n - 1);
    const c = Math.cos(a), s = -Math.sin(a);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, h, 0.22), steel);
    post.position.set(c * (r + 0.2), h / 2, s * (r + 0.2));
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.16, Math.hypot(h * 0.8, 2.6), 0.16), steel);
    strut.position.set(c * (r + 1.5), h * 0.4, s * (r + 1.5));
    strut.lookAt(c * (r + 2.8), 0, s * (r + 2.8));
    strut.rotateX(Math.PI / 2);
    parts.add(post, strut);
  }
  const grp = new THREE.Group();
  grp.add(board, parts);
  grp.name = 'sight_board';
  return { grp, board };
}

/** The view beyond an open ground: a ring of trees and roofs, or of a desert city's low blocks and palms. */
function backdrop(cfg: NonNullable<VenueData['backdrop']>) {
  const W = 2048, H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  // the lights in the windows at night (emissive)
  const ce = document.createElement('canvas');
  ce.width = W;
  ce.height = H;
  const ge = ce.getContext('2d')!;
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, W, H);
  let seed = cfg.kind === 'trees' ? 11 : 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // everything far off is hazed towards the sky colour
  const haze = cfg.kind === 'trees' ? [168, 182, 196] : [214, 204, 186];
  const mix = (rgb: number[], k: number) => `rgb(${rgb.map((v, i) => Math.round(v + (haze[i] - v) * k)).join(',')})`;
  const wrap = (draw: (dx: number) => void) => { for (const dx of [-W, 0, W]) draw(dx); };
  if (cfg.kind === 'trees') {
    // far roofs and blocks, then two bands of tree crowns, darker and nearer at the front
    for (let i = 0; i < 40; i++) {
      const x = rnd() * W, w = 30 + rnd() * 90, h = H * (0.25 + rnd() * 0.35);
      g.fillStyle = mix([120 + rnd() * 30, 110 + rnd() * 25, 100 + rnd() * 20], 0.62);
      wrap((dx) => g.fillRect(x + dx, H - h, w, h));
    }
    for (const [band, k, base] of [[0, 0.45, 0.55], [1, 0.22, 0.42]] as const) {
      for (let i = 0; i < (band ? 150 : 120); i++) {
        const x = rnd() * W, rx = 14 + rnd() * 26, top = H * (base + rnd() * 0.3);
        const poplar = rnd() < 0.12;
        const ry = poplar ? rx * 2.6 : rx * (0.9 + rnd() * 0.4);
        const dark = [38 + rnd() * 20, 56 + rnd() * 22, 34 + rnd() * 14];
        wrap((dx) => {
          g.fillStyle = mix(dark, k);
          g.beginPath();
          g.ellipse(x + dx, H - top + ry, poplar ? rx * 0.45 : rx, ry, 0, 0, Math.PI * 2);
          g.fill();
          g.fillRect(x + dx - rx * 0.5, H - top + ry, rx, top);
          // light on the crowns' tops
          g.fillStyle = mix([dark[0] + 30, dark[1] + 34, dark[2] + 16], k);
          g.beginPath();
          g.ellipse(x + dx - rx * 0.2, H - top + ry * 0.7, (poplar ? rx * 0.3 : rx * 0.6), ry * 0.45, 0, 0, Math.PI * 2);
          g.fill();
        });
      }
    }
  } else {
    // a desert city: sand and white blocks with window bands, towers behind them, palms in front
    for (let i = 0; i < 130; i++) {
      const tower = rnd() < 0.22;
      const x = rnd() * W, w = tower ? 18 + rnd() * 26 : 30 + rnd() * 80, h = H * (tower ? 0.6 + rnd() * 0.4 : 0.22 + rnd() * 0.38);
      const col = tower ? [120 + rnd() * 30, 140 + rnd() * 25, 155 + rnd() * 20] : [205 + rnd() * 30, 190 + rnd() * 30, 160 + rnd() * 30];
      const lit: [number, number, number][] = [];
      for (let y = H - h + 6; y < H - 6; y += tower ? 7 : 11) {
        for (let wx = 4; wx < w - 6; wx += 5) if (rnd() < 0.28) lit.push([wx, y, tower ? 2 : 3]);
      }
      wrap((dx) => {
        g.fillStyle = mix(col, tower ? 0.5 : 0.38);
        g.fillRect(x + dx, H - h, w, h);
        g.fillStyle = mix(col.map((v) => v * 0.6), tower ? 0.5 : 0.38);
        for (let y = H - h + 6; y < H - 6; y += tower ? 7 : 11) g.fillRect(x + dx + 3, y, w - 6, tower ? 2 : 3);
        // painted over by nearer blocks in the colour map, so the night map is cleared under each block first
        ge.fillStyle = '#000';
        ge.fillRect(x + dx, H - h, w, h);
        ge.fillStyle = tower ? '#cfe2ff' : '#ffd696';
        for (const [wx, y, wh] of lit) ge.fillRect(x + dx + wx, y, 3, wh);
      });
    }
    for (let i = 0; i < 70; i++) {
      const x = rnd() * W, h = H * (0.3 + rnd() * 0.25), lean = (rnd() - 0.5) * 10;
      wrap((dx) => {
        g.strokeStyle = mix([110, 90, 66], 0.3);
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(x + dx, H);
        g.quadraticCurveTo(x + dx + lean, H - h * 0.5, x + dx + lean * 1.4, H - h);
        g.stroke();
        g.strokeStyle = mix([58, 92, 46], 0.3);
        g.lineWidth = 4;
        for (let f = 0; f < 7; f++) {
          const a = (f / 7) * Math.PI * 2;
          g.beginPath();
          g.moveTo(x + dx + lean * 1.4, H - h);
          g.quadraticCurveTo(x + dx + lean * 1.4 + Math.cos(a) * 12, H - h - 7, x + dx + lean * 1.4 + Math.cos(a) * 22, H - h + 6 + Math.abs(Math.sin(a)) * 6);
          g.stroke();
        }
      });
    }
  }
  if (cfg.kind === 'trees') {
    // trees in front of the far roofs: no lit windows show through them
    ge.fillStyle = '#000';
    ge.fillRect(0, 0, W, H);
  }
  const mk = (cv: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(4, 1);
    t.anisotropy = 4;
    return t;
  };
  const geo = new THREE.CylinderGeometry(cfg.r, cfg.r, cfg.h, 160, 1, true);
  geo.translate(0, cfg.h / 2 - 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({
    map: mk(c), emissive: 0xffffff, emissiveMap: mk(ce), emissiveIntensity: 0,
    alphaTest: 0.5, roughness: 1, side: THREE.DoubleSide, name: 'backdrop',
  });
  patchStadiumShadow(mat);
  const ring = new THREE.Mesh(geo, mat);
  ring.name = 'backdrop';
  return { ring, setNight: (n: boolean) => { mat.emissiveIntensity = n ? 0.9 : 0; } };
}

/** The land round the ground out to the horizon: parkland, or desert sand. */
function land(kind: 'trees' | 'desert') {
  const m = new THREE.Mesh(
    new THREE.RingGeometry(FIELD.standsR + 1.5, 900, 96, 1).rotateX(-Math.PI / 2).translate(0, -0.04, 0),
    new THREE.MeshStandardMaterial({ color: kind === 'trees' ? 0x3c4a34 : 0xb8a27c, roughness: 1, name: 'land' }),
  );
  patchStadiumShadow(m.material);
  m.name = 'land';
  m.receiveShadow = true;
  return m;
}

/** The node under the GLB's scene that names a part: shell__<stand>, seats__<stand or building>, outer__<stand>,
 *  piece__<building>. */
function partOf(o: THREE.Object3D): { kind: string; tag: string } | null {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    const m = /^(shell|seats|outer|piece)__([a-z0-9]+)/i.exec(p.name);
    if (m) return { kind: m[1], tag: m[2] };
  }
  return null;
}

/** Where spectators can sit: the seat rows of every stand and building, less those behind the bowler's arm (under
 *  a drape, or hidden by a sight board). */
function seatSpots(d: VenueData, sightAngles: number[], sightHalf: number): SeatSpot[] {
  const out: SeatSpot[] = [];
  const half = d.delta / 2;
  const board = d.sight.kind === 'board';
  const boardTop = (d.sight.h ?? 0) + 2;
  const behindArm = (ang: number) =>
    sightAngles.some((c) => Math.abs(Math.atan2(Math.sin(ang - c), Math.cos(ang - c))) < sightHalf + 0.004);
  const hidden = (ang: number, tier: number, h: number) => behindArm(ang) && (board ? h < boardTop : tier === 0);
  d.slots.forEach((tag, k) => {
    const st = tag ? d.stands[tag] : null;
    if (!st) return;
    st.rows.forEach((row, ri) => {
      const rs = row.r + 0.42;
      // spread the seats evenly between the aisle and the module edge, so neighbouring modules meet without a gap
      const n = Math.max(1, Math.round((half - row.aisle) / (d.seat_w / rs)));
      const step = (half - row.aisle) / n;
      for (const side of [-1, 1]) {
        for (let i = 0; i < n; i++) {
          const ang = k * d.delta + side * (row.aisle + (i + 0.5) * step);
          if (hidden(ang, row.tier, row.h)) continue;
          out.push({ x: Math.cos(ang) * rs, y: row.h, z: -Math.sin(ang) * rs, a: ang, tier: row.tier, row: ri });
        }
      }
    });
  });
  for (const p of d.pieces) {
    const c = Math.cos(p.angle), s = Math.sin(p.angle);
    for (const ln of p.lines) {
      const n = Math.max(1, Math.floor((ln.y1 - ln.y0) / d.seat_w));
      const step = (ln.y1 - ln.y0) / n;
      for (let i = 0; i < n; i++) {
        const y = ln.y0 + (i + 0.5) * step;
        // the building's frame (x out, Blender y along the row) turned to its angle
        const x = ln.x * c - y * s;
        const z = -ln.x * s - y * c;
        if (hidden(Math.atan2(-z, x), 0, ln.h)) continue;
        out.push({ x, y: ln.h, z, a: p.angle, tier: 0, row: Math.round(ln.h / 0.42) });
      }
    }
  }
  return out;
}

export async function createStadium(renderer: THREE.WebGLRenderer, venue: VenueId = 'home'): Promise<Stadium> {
  const base = `/assets/stadium/${venue}`;
  const [gltf, data] = await Promise.all([
    loadGLB(renderer, `${base}/stands.glb`),
    fetch(`${base}/stands.json`).then((r) => r.json() as Promise<VenueData>),
  ]);
  fixMaterials(gltf.scene);
  const group = new THREE.Group();
  group.name = `stadium_${venue}`;
  const d = data;
  const N = d.modules;
  const slotsOf: Record<string, number[]> = {};
  d.slots.forEach((t, k) => { if (t) (slotsOf[t] ??= []).push(k); });
  const pieceBy = new Map(d.pieces.map((p) => [p.name, p]));
  const seatColour = (k: number) => new THREE.Color(d.seat_colours[k % d.seat_colours.length]);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const zero = new THREE.Vector3();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const part = partOf(mesh);
    if (!part) return;
    const piece = pieceBy.get(part.tag);
    const angles = piece ? [piece.angle] : (slotsOf[part.tag] ?? []).map((k) => moduleAngle(k, d.delta));
    if (!angles.length) return; // a stand type no slot uses
    let mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat.aoMap && !mesh.geometry.getAttribute('uv1')) {
      mat = mat.clone();
      mat.aoMap = null;
    }
    if (mat.name.split('@')[0] === 'steel') {
      // roof trusses, masts and stays: painted steel, no lightmap
      mat = mat.clone();
      mat.aoMap = null;
      mat.color.setRGB(0.62, 0.64, 0.66);
      mat.metalness = 0.4;
      mat.roughness = 0.5;
    }
    patchStadiumShadow(mat);
    const geo = floatGeometry(mesh.geometry).applyMatrix4(mesh.matrixWorld);
    const inst = new THREE.InstancedMesh(geo, mat, angles.length);
    inst.name = `${part.kind}_${part.tag}_x${angles.length}`;
    const seats = mat.name.startsWith('seatbacks');
    angles.forEach((a, i) => {
      q.setFromAxisAngle(Y, a);
      m4.compose(zero, q, one);
      inst.setMatrixAt(i, m4);
      if (seats) inst.setColorAt(i, seatColour(piece ? 0 : Math.round(a / d.delta)));
    });
    inst.receiveShadow = true;
    inst.castShadow = false;
    inst.frustumCulled = false;
    group.add(inst);
  });

  // sight screens behind both wickets: -Z (the batter's end, slot N/4) and +Z (the bowler's end, slot 3N/4)
  const sightHalf = d.delta * 0.75;
  const sightAngles = [N / 4, (3 * N) / 4].map((k) => moduleAngle(k, d.delta));
  const screens: THREE.Mesh[] = [];
  sightAngles.forEach((a, i) => {
    const tag = d.slots[i ? (3 * N) / 4 : N / 4];
    const st = tag ? d.stands[tag] : null;
    if (d.sight.kind === 'drape' && st && st.rows.some((r) => r.tier === 0)) {
      const m = sightDrape(st, a, sightHalf);
      screens.push(m);
      group.add(m);
    } else {
      const b = sightBoard(d.sight.r ?? 83.6, d.sight.h ?? 7.5, a, sightHalf);
      screens.push(b.board);
      group.add(b.grp);
    }
  });

  // LED ribbons along the fascias of the stands that have them, over the slots those stands fill
  const ribbonTex = ledAdTexture(2048, 64, ADS.ribbon, 'ribbon');
  const ribbonMat = new THREE.MeshStandardMaterial({ color: 0x050505, emissive: 0xffffff, emissiveMap: ribbonTex, emissiveIntensity: 0.9, roughness: 0.4, name: 'ribbon' });
  for (const [tag, ks] of Object.entries(slotsOf)) {
    const st = d.stands[tag];
    if (!st?.fascias?.length) continue;
    // contiguous runs of slots (the whole ring when every slot is this stand)
    const runs: [number, number][] = [];
    if (ks.length === N) runs.push([0, N]);
    else for (const k of ks) {
      const last = runs[runs.length - 1];
      if (last && last[1] === k) last[1] = k + 1;
      else runs.push([k, k + 1]);
    }
    for (const fr of st.fascias) {
      for (const [k0, k1] of runs) {
        const full = k1 - k0 === N;
        const a0 = full ? 0 : (k0 - 0.5) * d.delta, a1 = full ? Math.PI * 2 : (k1 - 0.5) * d.delta;
        const segs = Math.max(8, Math.round(((a1 - a0) / (Math.PI * 2)) * 512));
        const ribbon = new THREE.Mesh(ringStrip(fr.r - 0.06, fr.h0 + 0.35, fr.h0 + 1.55, 37.5, segs, a0, a1), ribbonMat);
        ribbon.name = 'led_ribbon';
        group.add(ribbon);
      }
    }
  }

  const boardTex = ledAdTexture(4096, 160, ADS.boards, 'board');
  const boards = perimeterBoards(boardTex);
  group.add(boards.grp);
  const view = d.backdrop ? backdrop(d.backdrop) : null;
  if (view) group.add(view.ring);
  group.add(land(d.backdrop?.kind ?? 'trees'));

  const mats = [ribbonMat, boards.mat];
  let night = false;
  return {
    group,
    data: d,
    seats: seatSpots(d, sightAngles, sightHalf),
    sightAngles,
    sightHalf,
    update(t) {
      ribbonTex.offset.x = (t * 0.04) % 1;
      // boards flip to the next advert every 6 s with a quick scroll
      const step = Math.floor(t / 6);
      const f = Math.min(1, (t % 6) / 0.6);
      boardTex.offset.x = ((step + f * f * (3 - 2 * f)) / 6) % 1;
    },
    setNight(n) {
      night = n;
      for (const m of mats) m.emissiveIntensity = night ? 1.25 : 0.9;
      view?.setNight(n);
    },
    setSightScreens(white) {
      for (const m of screens) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.color.set(white ? 0xe9eae6 : 0x0b0c0d);
        mat.roughness = white ? 0.85 : 0.95;
      }
    },
    dispose() {
      const done = new Set<unknown>();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          if (done.has(mat)) continue;
          done.add(mat);
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture && !done.has(v)) { done.add(v); v.dispose(); }
          mat.dispose();
        }
      });
    },
  };
}
