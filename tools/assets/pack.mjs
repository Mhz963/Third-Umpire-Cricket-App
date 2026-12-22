#!/usr/bin/env node
/**
 * Packs the raw exports in art/export into what the app loads (apps/preview/public):
 *   *.glb   textures resized to <= 1024 and encoded to KTX2 (Basis Universal): colour ETC1S sRGB, data maps ETC1S
 *           linear, normal maps UASTC + RDO + Zstandard; geometry and animation quantized and meshopt-compressed;
 *           duplicate data merged, unused data pruned, redundant animation keys removed.
 *   tex/*   standalone textures (ground, crowd atlas) to .ktx2 the same way (Y-flipped to match TextureLoader).
 *   *.json  copied.
 *   *.mp3   copied (the sounds are cut and encoded by tools/blender/build_sounds.py).
 * The HDR skies are resized separately (tools/blender/pack_env.py).
 *
 *   node tools/assets/pack.mjs [filter]       e.g. "players/fielder" to pack one file
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, resample, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { ktx2 } from 'ktx2-encoder/gltf-transform';
import { encodeToKTX2 } from 'ktx2-encoder';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RAW = path.join(ROOT, 'art', 'export');
const OUT = path.join(ROOT, 'apps', 'preview', 'public');
const filter = process.argv[2] ?? '';
const MAX = 1024;

const decode = async (buf) => {
  const { data, info } = await sharp(Buffer.from(buf)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data) };
};
const ETC1S = { isUASTC: false, qualityLevel: 192, compressionLevel: 2, generateMipmap: true, imageDecoder: decode };
const COLOR = { ...ETC1S, isPerceptual: true, isSetKTX2SRGBTransferFunc: true };
const DATA = { ...ETC1S, isPerceptual: false, isSetKTX2SRGBTransferFunc: false };
// noisy tiling normals (grass) look the same in ETC1S at a fifth of the size: UASTC gains nothing on noise
const NORMAL_NOISY = { ...ETC1S, qualityLevel: 255, isNormalMap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false };
const NORMAL = {
  isUASTC: true, uastcLDRQualityLevel: 1, needSupercompression: true, enableRDO: true, rdoQualityLevel: 1.5,
  isNormalMap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, generateMipmap: true, imageDecoder: decode,
};

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder,
  'meshopt.decoder': MeshoptDecoder,
});

async function* walk(dir) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

// Texture size caps: eyes, brows and lashes are a few pixels on a phone; cap, hat, helmet and gloves are small.
const capFor = (name) => (/^(eyes|eyebrow|eyelash)/i.test(name) ? 256 : /^(cap|hat|helmet|gloves|kgloves)_/i.test(name) ? 512 : MAX);
// Real transparency (alpha-tested hair cards): resize premultiplied, as sharp does. Everywhere else alpha is a mask
// (team colour, accent panels) over colour that still shows, and premultiplying would wipe that colour to black.
const TRANSPARENT = /^(short\d|long\d|hair|eyebrow|eyelash)/i;

async function resizeImage(buf, cap, premultiplied) {
  const meta = await sharp(Buffer.from(buf)).metadata();
  const { width: W, height: H } = meta;
  if (Math.max(W, H) <= cap) return null;
  const k = cap / Math.max(W, H);
  const w = Math.max(1, Math.round(W * k));
  const h = Math.max(1, Math.round(H * k));
  if (premultiplied || !meta.hasAlpha) return new Uint8Array(await sharp(Buffer.from(buf)).resize(w, h).png().toBuffer());
  const { data } = await sharp(Buffer.from(buf)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = W * H;
  const rgb = Buffer.alloc(n * 3);
  const a = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    rgb[i * 3] = data[i * 4]; rgb[i * 3 + 1] = data[i * 4 + 1]; rgb[i * 3 + 2] = data[i * 4 + 2]; a[i] = data[i * 4 + 3];
  }
  const rgbS = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).resize(w, h).raw().toBuffer();
  // sharp writes a one-channel image back out as three channels (b-w -> sRGB): take the first one
  const aS = await sharp(a, { raw: { width: W, height: H, channels: 1 } }).resize(w, h).extractChannel(0).raw().toBuffer();
  if (rgbS.length !== w * h * 3 || aS.length !== w * h) throw new Error(`resize: unexpected channel count for ${w}x${h}`);
  const out = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    out[i * 4] = rgbS[i * 3]; out[i * 4 + 1] = rgbS[i * 3 + 1]; out[i * 4 + 2] = rgbS[i * 3 + 2]; out[i * 4 + 3] = aS[i];
  }
  return new Uint8Array(await sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer());
}

function resizeTextures() {
  return async (doc) => {
    for (const tex of doc.getRoot().listTextures()) {
      const img = tex.getImage();
      if (!img || tex.getMimeType() === 'image/ktx2') continue;
      const name = tex.getName() || tex.getURI();
      const out = await resizeImage(img, capFor(name), TRANSPARENT.test(name));
      if (out) tex.setImage(out).setMimeType('image/png');
    }
  };
}

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const report = [];

async function packGLB(src, dst) {
  await MeshoptEncoder.ready;
  const doc = await io.read(src);
  await doc.transform(
    // names matter (the kit code finds materials by name); the kit's second UV set and vertex AO are read by
    // custom shaders, not by a texture slot, and bat_socket is an empty node: keep all of them
    dedup({ keepUniqueNames: true }),
    prune({ keepAttributes: true, keepLeaves: true, keepExtras: true }),
    resample({ tolerance: 1e-4 }),
    resizeTextures(),
    ktx2({ ...NORMAL, slots: /normalTexture/ }),
    ktx2({ ...DATA, slots: /metallicRoughnessTexture|occlusionTexture/ }),
    ktx2({ ...COLOR, slots: /baseColorTexture|emissiveTexture|.*/ }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  await fs.mkdir(path.dirname(dst), { recursive: true });
  await io.write(dst, doc);
}

async function packImage(src, dst, normal) {
  let img = sharp(src);
  const meta = await img.metadata();
  // the pitch strip (512x4096, 3 m x 24 m) is the centre of the umpire's view: it keeps its full resolution
  if (!/pitch_/.test(src) && Math.max(meta.width, meta.height) > MAX) img = img.resize(MAX, MAX, { fit: 'inside' });
  const png = await img.png().toBuffer();
  const opts = normal ? (/grass_/.test(src) ? NORMAL_NOISY : NORMAL) : /_m\.|_orm|_r\./.test(src) ? DATA : COLOR;
  const out = await encodeToKTX2(new Uint8Array(png), { ...opts, isYFlip: true });
  await fs.mkdir(path.dirname(dst), { recursive: true });
  await fs.writeFile(dst, out);
}

for await (const src of walk(RAW)) {
  const rel = path.relative(RAW, src).replaceAll('\\', '/');
  if (filter && !rel.includes(filter)) continue;
  const ext = path.extname(src).toLowerCase();
  const t0 = Date.now();
  let dst = path.join(OUT, rel.startsWith('tex/') ? '' : 'assets', rel);
  if (ext === '.glb') await packGLB(src, dst);
  else if (ext === '.png' || ext === '.jpg') {
    dst = dst.replace(/\.(png|jpg)$/i, '.ktx2');
    await packImage(src, dst, /_n\.png$/i.test(src));
  } else if (ext === '.json' || ext === '.mp3') {
    await fs.mkdir(path.dirname(dst), { recursive: true });
    await fs.copyFile(src, dst);
  } else continue;
  const [a, b] = [(await fs.stat(src)).size, (await fs.stat(dst)).size];
  report.push([rel, a, b]);
  console.log(`${rel.padEnd(34)} ${kb(a).padStart(9)} -> ${kb(b).padStart(8)}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
const tot = report.reduce((s, r) => [s[0] + r[1], s[1] + r[2]], [0, 0]);
console.log(`TOTAL ${kb(tot[0])} -> ${kb(tot[1])}`);
