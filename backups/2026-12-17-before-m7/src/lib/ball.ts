// The match ball (white, for coloured-kit cricket) and a short motion trail that stands in for motion blur.
import * as THREE from 'three';

export const BALL_R = 0.036;

function seamTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  // leather: off-white with faint mottling
  g.fillStyle = '#f2efe6';
  g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(120,110,90,${Math.random() * 0.05})`;
    g.fillRect(Math.random() * 256, Math.random() * 128, 2, 2);
  }
  // the seam runs round the equator of the UV sphere (v = 0.5): a raised band with two rows of stitches
  g.fillStyle = '#e4ddcc';
  g.fillRect(0, 58, 256, 12);
  g.strokeStyle = '#9a1b1b';
  g.lineWidth = 1.4;
  for (let x = 0; x < 256; x += 4) {
    for (const y of [57, 71]) {
      g.beginPath();
      g.moveTo(x, y - 2);
      g.lineTo(x + 2.5, y + 2);
      g.stroke();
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
}

export const TRAIL_N = 10;

export function createBall(): Ball {
  const group = new THREE.Group();
  group.name = 'ball';
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_R, 32, 20),
    new THREE.MeshStandardMaterial({ map: seamTexture(), roughness: 0.42, metalness: 0 }),
  );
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
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() { gl_FragColor = vec4(vec3(1.0, 0.99, 0.95), vA); }`,
  });
  const trailMesh = new THREE.Mesh(geo, trailMat);
  trailMesh.frustumCulled = false;
  trailMesh.renderOrder = 2;
  const pts: THREE.Vector3[] = [];

  const ball: Ball = {
    group,
    mesh,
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
