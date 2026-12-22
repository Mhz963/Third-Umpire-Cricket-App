import * as THREE from 'three';
import { loadGLB, fixMaterials, floatGeometry } from './assets';
import { FIELD, ovalPoint } from './field';
import { ADS, drawAdvert, type Advert } from './ads';
import { patchStadiumShadow } from './shadow';

export interface StandsData {
  modules: number;
  delta: number;
  seat_w: number;
  aisle_half: number;
  rows: { tier: number; r: number; h: number; depth: number; aisle: number }[];
  roof: { lead_r: number; lead_h: number; back_r: number; back_h: number; out_r: number };
  fascia: { r: number; h0: number; h1: number };
  front: { r: number; h: number };
}

export interface Stadium {
  group: THREE.Group;
  data: StandsData;
  /** Module indices that face the pitch ends (sight screens): no crowd there. */
  sightModules: Set<number>;
  /** Centre angles and half-width (radians) of the sight screens over the lower tier. */
  sightAngles: number[];
  sightHalf: number;
  update(t: number): void;
  setNight(night: boolean): void;
  /** White sight screens for the red ball (Tests), black for the white ball. */
  setSightScreens(white: boolean): void;
}

/** Seat colours by section (sRGB). Module 0 faces +X; modules turn towards -Z (three.js rotation about +Y). */
const SEAT_COLOURS = ['#1d4fa8', '#1a479c', '#2456b5', '#1d4fa8', '#1a479c', '#1d4fa8', '#2456b5', '#1a479c'];

/** Angle (three.js rotation about Y) of module k. Module k's centre direction is (cos a, 0, -sin a). */
export const moduleAngle = (k: number, delta: number) => k * delta;

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = THREE.RepeatWrapping;
  return t;
}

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
    ads.forEach((a, i) => drawAdvert(g, a, i * pw, 0, pw, h, { font: h * (style === 'board' ? 0.5 : 0.62), onLoad: draw }));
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

function shade(hex: string, k: number) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l * (1 + k))));
  return `#${c.getHexString()}`;
}

/** A ring strip (circle radius r, from h0 to h1), facing the centre. u runs once per `uRepeat` metres. */
function ringStrip(r: number, h0: number, h1: number, uLen: number, segs = 256, lean = 0) {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const circ = 2 * Math.PI * r;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const u = ((i / segs) * circ) / uLen;
    pos.push(c * r, h0, s * r, c * (r + lean), h1, s * (r + lean));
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

/** LED perimeter boards just outside the rope: emissive face, dark frame, slight backwards lean. */
function perimeterBoards(tex: THREE.Texture) {
  const [ax, az] = FIELD.boundary;
  const gap = FIELD.boardsGap;
  const H = 0.9;
  const lean = 0.12;
  const segs = 600;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const back: number[] = [];
  const bidx: number[] = [];
  let len = 0;
  let prev: [number, number] | null = null;
  const panel = 30; // metres per texture repeat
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

/** Black sight screen draped over the lower tier behind each wicket (seats covered, no crowd). */
function sightScreen(d: StandsData, angle: number, halfAngle: number) {
  const low = d.rows.filter((r) => r.tier === 0);
  const r0 = d.front.r - 0.08;
  const h0 = d.front.h + 0.2;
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
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.95, side: THREE.DoubleSide, name: 'sight_screen' }));
  m.receiveShadow = true;
  m.name = 'sight_screen';
  return m;
}

export async function createStadium(renderer: THREE.WebGLRenderer): Promise<Stadium> {
  const [gltf, data] = await Promise.all([
    loadGLB(renderer, '/assets/stadium/stand_module.glb'),
    fetch('/assets/stadium/stands.json').then((r) => r.json() as Promise<StandsData>),
  ]);
  fixMaterials(gltf.scene);
  const group = new THREE.Group();
  group.name = 'stadium';
  const N = data.modules;
  const sightModules = new Set<number>([N / 4, (3 * N) / 4]); // -Z (batter's end) and +Z (bowler's end)
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const zero = new THREE.Vector3();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat.aoMap && !mesh.geometry.getAttribute('uv1')) {
      mat = mat.clone();
      mat.aoMap = null;
    }
    if (mat.name === 'steel') {
      // roof trusses: painted steel, no lightmap
      mat = mat.clone();
      mat.aoMap = null;
      mat.color.setRGB(0.62, 0.64, 0.66);
      mat.metalness = 0.4;
      mat.roughness = 0.5;
    }
    patchStadiumShadow(mat);
    const geo = floatGeometry(mesh.geometry).applyMatrix4(mesh.matrixWorld);
    const inst = new THREE.InstancedMesh(geo, mat, N);
    inst.name = `${mesh.name}_x${N}`;
    const seats = mat.name.startsWith('seatbacks');
    for (let k = 0; k < N; k++) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), moduleAngle(k, data.delta));
      m4.compose(zero, q, one);
      inst.setMatrixAt(k, m4);
      if (seats) inst.setColorAt(k, new THREE.Color(SEAT_COLOURS[k % SEAT_COLOURS.length]));
    }
    inst.receiveShadow = true;
    inst.castShadow = false;
    inst.frustumCulled = false;
    group.add(inst);
  });

  const sightHalf = data.delta * 0.75;
  const sightAngles = [...sightModules].map((k) => moduleAngle(k, data.delta));
  const screens = sightAngles.map((a) => sightScreen(data, a, sightHalf));
  for (const m of screens) group.add(m);

  // LED ribbon on the upper tier's fascia
  const ribbonTex = ledAdTexture(2048, 64, ADS.ribbon, 'ribbon');
  const fr = data.fascia;
  const ribbon = new THREE.Mesh(
    ringStrip(fr.r - 0.06, fr.h0 + 0.35, fr.h0 + 1.55, 37.5, 512),
    new THREE.MeshStandardMaterial({ color: 0x050505, emissive: 0xffffff, emissiveMap: ribbonTex, emissiveIntensity: 0.9, roughness: 0.4, name: 'ribbon' }),
  );
  ribbon.name = 'led_ribbon';
  group.add(ribbon);

  const boardTex = ledAdTexture(4096, 128, ADS.boards, 'board');
  const boards = perimeterBoards(boardTex);
  group.add(boards.grp);

  const mats = [ribbon.material as THREE.MeshStandardMaterial, boards.mat];
  let night = false;
  return {
    group,
    data,
    sightModules,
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
    },
    setSightScreens(white) {
      for (const m of screens) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.color.set(white ? 0xe9eae6 : 0x0b0c0d);
        mat.roughness = white ? 0.85 : 0.95;
      }
    },
  };
}
