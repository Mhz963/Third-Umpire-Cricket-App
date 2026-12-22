// The match ball (red for Tests, white for coloured-kit cricket) and a short motion trail that stands in for motion
// blur.
import * as THREE from 'three';

export const BALL_R = 0.036;
export type BallColour = 'red' | 'white';

/** Leather, the main seam round the equator of the UV sphere (v = 0.5) with three rows of stitches each side, and
 *  the quarter seam. The red ball's stitches are all white; the white ball's outer rows are green, its inner rows
 *  white (as Kookaburra make them). 512 x 256: about half a millimetre a pixel, for the close-ups. */
function seamTexture(kind: BallColour) {
  const W = 512, H = 256, EQ = H / 2;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  let seed = kind === 'red' ? 11 : 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const red = kind === 'red';
  g.fillStyle = red ? '#8c1515' : '#f3f1ea';
  g.fillRect(0, 0, W, H);
  // the leather's grain: faint mottling, and a few darker scuffs
  for (let i = 0; i < 3200; i++) {
    g.fillStyle = red ? `rgba(${rnd() < 0.5 ? '40,0,0' : '190,60,50'},${rnd() * 0.07})` : `rgba(120,110,90,${rnd() * 0.05})`;
    g.fillRect(rnd() * W, rnd() * H, 2, 2);
  }
  // the quarter seam: a fine line on the great circle across the main seam (stitched inside, so it barely shows)
  g.fillStyle = red ? 'rgba(40,0,0,0.35)' : 'rgba(110,100,85,0.22)';
  for (const x of [W * 0.25, W * 0.75]) {
    g.fillRect(x - 0.6, 0, 1.2, EQ - 18);
    g.fillRect(x - 0.6, EQ + 18, 1.2, H - EQ - 18);
  }
  // the seam's raised lip, and the groove down its middle
  g.fillStyle = red ? '#7a1010' : '#e9e5da';
  g.fillRect(0, EQ - 16, W, 32);
  g.fillStyle = red ? '#3d0606' : '#b8b2a4';
  g.fillRect(0, EQ - 1, W, 2);
  // stitches: 80 to a row round the ball, slanted, three rows each side of the groove
  const rows: [number, string][] = red
    ? [[3.5, '#efe7d3'], [9, '#efe7d3'], [14.5, '#efe7d3']]
    : [[3.5, '#fbfaf6'], [9, '#2f6b35'], [14.5, '#2f6b35']];
  const step = W / 80;
  for (const [dy, col] of rows) {
    for (const side of [-1, 1]) {
      const y = EQ + side * dy;
      for (let x = 0; x < W + step; x += step) {
        // a dark under-stroke gives each stitch its shadow, then the thread
        for (const [stroke, w, off] of [[red ? 'rgba(30,0,0,0.6)' : 'rgba(90,85,70,0.55)', 2.4, 0.7], [col, 1.6, 0]] as const) {
          g.strokeStyle = stroke;
          g.lineWidth = w;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(x + off, y - side * 2.2 + off);
          g.lineTo(x + 3.2 + off, y + side * 2.2 + off);
          g.stroke();
        }
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface Ball {
  group: THREE.Group;
  mesh: THREE.Mesh;
  /** Place the ball; `spin` advances its rotation (rad) about `axis`. */
  set(p: THREE.Vector3, spin?: number, axis?: THREE.Vector3): void;
  /** Draw the motion trail through `pts` (newest first, world), or hide it with null. */
  trail(pts: THREE.Vector3[] | null, camera?: THREE.Camera): void;
  /** Red for a Test, white for coloured-kit cricket. */
  setColour(kind: BallColour): void;
  colour: BallColour;
}

export const TRAIL_N = 10;

export function createBall(): Ball {
  const group = new THREE.Group();
  group.name = 'ball';
  // the red ball is lacquered and shines when new; the white one is a duller, painted finish
  const looks = {
    red: new THREE.MeshPhysicalMaterial({ map: seamTexture('red'), roughness: 0.34, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.25, name: 'ball_red' }),
    white: new THREE.MeshStandardMaterial({ map: seamTexture('white'), roughness: 0.42, metalness: 0, name: 'ball_white' }),
  };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 40, 24), looks.white);
  mesh.castShadow = true;
  group.add(mesh);

  // camera-facing ribbon through the last few positions, fading towards the tail
  const pos = new Float32Array(TRAIL_N * 2 * 3);
  const alpha = new Float32Array(TRAIL_N * 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
  const idx: number[] = [];
  for (let i = 0; i < TRAIL_N - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setIndex(idx);
  const trailMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float alpha; varying float vA;
      void main() { vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    uniforms: { uColor: { value: new THREE.Color(1.0, 0.99, 0.95) } },
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vA;
      void main() { gl_FragColor = vec4(uColor, vA); }`,
  });
  const trailMesh = new THREE.Mesh(geo, trailMat);
  trailMesh.frustumCulled = false;
  trailMesh.renderOrder = 2;
  const pts: THREE.Vector3[] = [];

  const ball: Ball = {
    group,
    mesh,
    colour: 'white',
    setColour(kind) {
      ball.colour = kind;
      mesh.material = looks[kind];
      // the streak takes the ball's colour (a red ball's blur is a darker, redder smear)
      (trailMat.uniforms.uColor.value as THREE.Color).set(kind === 'red' ? 0x9c2a22 : 0xfffcf2);
    },
    set(p, spin = 0, axis) {
      mesh.position.copy(p);
      if (spin && axis) mesh.rotateOnWorldAxis(axis, spin);
    },
    trail(pts, camera) {
      if (!pts || pts.length < 2 || !camera) {
        trailMesh.visible = false;
        return;
      }
      const eye = camera.getWorldPosition(new THREE.Vector3());
      // close to the lens a streak reads as a light sabre rather than blur: fade it out inside ~6 m
      const near = THREE.MathUtils.smoothstep(pts[0].distanceTo(eye), 3, 6);
      trailMesh.visible = near > 0.01;
      if (!trailMesh.visible) return;
      const side = new THREE.Vector3();
      const dir = new THREE.Vector3();
      const view = new THREE.Vector3();
      for (let i = 0; i < TRAIL_N; i++) {
        const k = Math.min(i, pts.length - 1);
        const a = pts[k];
        const b = pts[Math.min(k + 1, pts.length - 1)];
        dir.subVectors(k + 1 < pts.length ? a : pts[k - 1], k + 1 < pts.length ? b : a);
        if (dir.lengthSq() < 1e-10) dir.set(0, 0, 1);
        view.subVectors(eye, a);
        side.crossVectors(dir, view).normalize();
        const f = k / (TRAIL_N - 1);
        const w = BALL_R * 0.8 * (1 - f * 0.8);
        pos.set([a.x + side.x * w, a.y + side.y * w, a.z + side.z * w], i * 6);
        pos.set([a.x - side.x * w, a.y - side.y * w, a.z - side.z * w], i * 6 + 3);
        const al = i < pts.length ? 0.5 * (1 - f) * near : 0;
        alpha[i * 2] = al;
        alpha[i * 2 + 1] = al;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.alpha.needsUpdate = true;
    },
  };
  group.add(trailMesh);
  return ball;
}
