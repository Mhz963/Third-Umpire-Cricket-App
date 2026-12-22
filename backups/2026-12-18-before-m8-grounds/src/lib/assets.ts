import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

let loader: GLTFLoader | null = null;
let ktx2: KTX2Loader | null = null;

/** One Basis Universal transcoder (web worker pool) for every KTX2 texture: GLB textures and standalone ones. */
export function ktx2Loader(renderer: THREE.WebGLRenderer): KTX2Loader {
  ktx2 ??= new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer);
  return ktx2;
}

export function gltfLoader(renderer: THREE.WebGLRenderer): GLTFLoader {
  loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2Loader(renderer));
  return loader;
}

/** A standalone .ktx2 texture (tools/assets/pack.mjs). Encoded Y-flipped, so it samples like a TextureLoader image. */
export async function loadKTX2Async(renderer: THREE.WebGLRenderer, url: string, srgb: boolean): Promise<THREE.CompressedTexture> {
  const t = (await ktx2Loader(renderer).loadAsync(url)) as THREE.CompressedTexture;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

export async function loadGLB(renderer: THREE.WebGLRenderer, url: string): Promise<GLTF> {
  return gltfLoader(renderer).loadAsync(url);
}

/** Float copy of a loaded geometry. Packed GLBs are quantized (KHR_mesh_quantization: normalized int16/int8
 *  attributes, with the scale and offset on the node), and a quantized attribute clamps anything written back
 *  outside -1..1: dequantize before applyMatrix4 or any other math that bakes a transform into the vertices. */
export function floatGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.clone();
  for (const [name, a] of Object.entries(g.attributes)) {
    const inter = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute;
    if (name === 'skinIndex' || (!inter && a.array instanceof Float32Array)) continue;
    const n = a.count;
    const k = a.itemSize;
    const f = new Float32Array(n * k);
    for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) f[i * k + c] = a.getComponent(i, c);
    g.setAttribute(name, new THREE.BufferAttribute(f, k));
  }
  return g;
}

/** Alpha modes are encoded in material names by the Blender pipeline: "*.mask" (alpha test) and "*.blend". */
export function fixMaterials(root: THREE.Object3D, anisotropy = 8) {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m || !(o as THREE.Mesh).isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = anisotropy;
    if (m.name.endsWith('.mask')) {
      m.transparent = false;
      m.depthWrite = true; // GLTFLoader turns depth writes off for BLEND materials
      m.alphaTest = 0.5;
      m.alphaToCoverage = true;
      m.side = THREE.DoubleSide;
    } else if (m.name.endsWith('.blend')) {
      m.transparent = true;
      m.depthWrite = false;
      m.alphaTest = 0.02;
      m.side = THREE.DoubleSide;
      o.castShadow = false;
    }
  });
}
