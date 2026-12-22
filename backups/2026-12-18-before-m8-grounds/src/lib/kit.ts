// Runtime team kits: team colours, trims, chest name and back surname + number are painted into canvases laid out
// in the "kit" atlas (TEXCOORD_1, built by tools/blender/ucb/kit.py) and applied with a small shader patch.
import * as THREE from 'three';
import { addPatch } from './patch';
import type { Team } from './teams';

export interface PlayerId { surname: string; number: number }

// Atlas layout: must match tools/blender/ucb/kit.py
export const KIT = {
  torsoTop: 0.7,
  collar: [0.7, 0.74] as const,
  sleeve: [0.76, 1.0] as const,
  frontU: 0.25,
  backU: 0.75,
  chestV: 0.43,
  back: { u0: 0.6, v0: 0.12, u1: 0.9, v1: 0.52 }, // per-player decal rectangle (0.30 x 0.40 ~ 30 x 40 cm)
};

const FONT = 'UCKit';
let fontReady: Promise<void> | null = null;
export function loadKitFont(): Promise<void> {
  if (!fontReady) {
    const f = new FontFace(FONT, 'url(/fonts/SairaCondensed-ExtraBold.ttf)', { weight: '800' });
    fontReady = f.load().then((ff) => { (document.fonts as any).add(ff); });
  }
  return fontReady;
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function tex(c: HTMLCanvasElement, wrapU = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = wrapU ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.flipY = false; // atlas v=0 at the top row of the canvas is avoided below by drawing with v-up helpers
  return t;
}

/** Draw helpers in atlas space (u right, v up). flipY=false + glTF UV convention: v_gl = 1 - v_blender. */
function atlas(ctx: CanvasRenderingContext2D, W: number, H: number) {
  const X = (u: number) => u * W;
  const Y = (v: number) => (1 - v) * H; // blender v-up -> canvas row (glTF flips v, flipY=false keeps rows)
  return { X, Y };
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number) {
  let s = size;
  ctx.font = `800 ${s}px ${FONT}`;
  while (ctx.measureText(text).width > maxW && s > 8) {
    s -= 2;
    ctx.font = `800 ${s}px ${FONT}`;
  }
  return s;
}

const teamCache = new Map<string, { shirt: THREE.Texture; trousers: THREE.Texture }>();

/** Cotton's faint weave over a flat colour. */
function cloth(g: CanvasRenderingContext2D, W: number, H: number, base: string) {
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < W * H * 0.004; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '120,110,90'},${0.03 + rnd() * 0.04})`;
    g.fillRect(rnd() * W, rnd() * H, 2, 2);
  }
}

/** Test whites: cream, a thin team-colour trim round the collar and the cuffs, a small badge on the left chest. */
function whitesShirt(team: Team, c: HTMLCanvasElement, g: CanvasRenderingContext2D, X: (u: number) => number, Y: (v: number) => number) {
  const W = c.width;
  cloth(g, W, c.height, team.shirt);
  // collar: cream with a team-colour stripe along its edge
  g.fillStyle = team.accent;
  g.fillRect(0, Y(KIT.collar[1]) + 6, W, 7);
  // cuff trims, near the end of the sleeves
  g.fillRect(0, Y(0.985), W, 6);
  g.fillRect(0, Y(0.972), W, 3);
  // the badge: a small shield in the team's colour, outlined (no real crest)
  const cx = X(KIT.frontU + 0.065), cy = Y(KIT.chestV + 0.13), w = 64, h = 76;
  g.beginPath();
  g.moveTo(cx - w / 2, cy - h / 2);
  g.lineTo(cx + w / 2, cy - h / 2);
  g.lineTo(cx + w / 2, cy + h * 0.05);
  g.quadraticCurveTo(cx + w / 2, cy + h * 0.38, cx, cy + h / 2);
  g.quadraticCurveTo(cx - w / 2, cy + h * 0.38, cx - w / 2, cy + h * 0.05);
  g.closePath();
  g.fillStyle = team.crest ?? team.accent;
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = team.accent;
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillRect(cx - w * 0.3, cy - h * 0.12, w * 0.6, 5);
  return c;
}
function whitesTrousers(team: Team) {
  const t = canvas(512, 512);
  cloth(t.getContext('2d')!, 512, 512, team.trousers);
  return t;
}

export function teamTextures(team: Team) {
  const hit = teamCache.get(team.id);
  if (hit) return hit;
  // ---- shirt ----
  const W = 1024, H = 1024;
  const c = canvas(W, H);
  const g = c.getContext('2d')!;
  const { X, Y } = atlas(g, W, H);
  if (team.whites) {
    const out = { shirt: tex(whitesShirt(team, c, g, X, Y), true), trousers: tex(whitesTrousers(team)) };
    teamCache.set(team.id, out);
    return out;
  }
  g.fillStyle = team.shirt;
  g.fillRect(0, 0, W, H);
  // subtle sublimated diagonal pinstripes on the torso
  g.save();
  g.beginPath(); g.rect(0, Y(KIT.torsoTop), W, Y(0) - Y(KIT.torsoTop)); g.clip();
  g.strokeStyle = 'rgba(255,255,255,0.07)';
  g.lineWidth = 3;
  for (let x = -H; x < W + H; x += 26) { g.beginPath(); g.moveTo(x, Y(0)); g.lineTo(x + H * 0.7, Y(KIT.torsoTop)); g.stroke(); }
  g.restore();
  // side panels (under the arms) in the sleeve colour, with accent piping
  const panel = (uc: number) => {
    for (const du of [-1, 0, 1]) {
      const u = uc + du;
      g.fillStyle = team.sleeve;
      g.fillRect(X(u - 0.055), Y(0.62), X(0.11), Y(0) - Y(0.62));
      g.fillStyle = team.accent;
      g.fillRect(X(u - 0.055) - 3, Y(0.62), 5, Y(0) - Y(0.62));
      g.fillRect(X(u + 0.055) - 2, Y(0.62), 5, Y(0) - Y(0.62));
    }
  };
  panel(0.5); panel(0.0);
  // shoulder yoke stripe
  g.fillStyle = team.accent;
  g.fillRect(0, Y(0.655), W, 6);
  // collar
  g.fillStyle = team.accent;
  g.fillRect(0, Y(KIT.collar[1]), W, Y(KIT.collar[0]) - Y(KIT.collar[1]));
  g.fillStyle = team.shirt;
  g.fillRect(0, Y(0.716), W, 4);
  // sleeves
  g.fillStyle = team.sleeve;
  g.fillRect(0, Y(KIT.sleeve[1]), W, Y(KIT.sleeve[0]) - Y(KIT.sleeve[1]));
  g.fillStyle = team.accent;
  g.fillRect(0, Y(0.985), W, Y(0.955) - Y(0.985));
  g.fillStyle = team.shirt;
  g.fillRect(0, Y(0.95), W, 5);
  // chest team name (none on the umpires' shirts)
  if (team.name) {
    g.fillStyle = team.text;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const size = fitText(g, team.name, X(0.27), 66);
    g.font = `800 ${size}px ${FONT}`;
    g.fillText(team.name, X(KIT.frontU), Y(KIT.chestV));
  }

  // ---- trousers: solid with an accent stripe down each outer seam ----
  const t = canvas(512, 512);
  const tg = t.getContext('2d')!;
  tg.fillStyle = team.trousers;
  tg.fillRect(0, 0, 512, 512);
  tg.fillStyle = team.accent;
  for (const u of [0.25, 0.75]) tg.fillRect(u * 512 - 5, 512 * 0.06, 10, 512 * 0.86);

  const out = { shirt: tex(c, true), trousers: tex(t) };
  teamCache.set(team.id, out);
  return out;
}

export function backDecal(player: PlayerId, existing?: THREE.CanvasTexture) {
  // canvas aspect matches the decal rectangle (30 x 40 cm) so lettering keeps its proportions
  const W = 384, H = 512;
  const c = (existing?.image as HTMLCanvasElement) ?? canvas(W, H);
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const name = player.surname.toUpperCase();
  if (name) {
    // about 7 cm letters over a 23 cm number, as on ODI shirts; long names shrink to fit the shoulders
    const s1 = fitText(g, name, W - 24, 88);
    g.font = `800 ${s1}px ${FONT}`;
    g.fillText(name, W / 2, 96); // a hand's width below the collar
  }
  if (player.number >= 0) {
    g.font = `800 300px ${FONT}`;
    g.fillText(String(player.number), W / 2, 305);
  }
  if (existing) { existing.needsUpdate = true; return existing; }
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.anisotropy = 8;
  return t;
}

type KitUniforms = Record<string, THREE.IUniform>;

function patchKit(mat: THREE.MeshStandardMaterial, u: KitUniforms, withBack: boolean) {
  addPatch(mat, withBack ? 'kit:shirt' : 'kit:plain', (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 kitUv;\nvarying vec2 vKitUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvKitUv = kitUv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D kitMap;
uniform sampler2D backMap;
uniform vec4 backRect;
uniform vec3 backInk;
uniform float kitMirror;
varying vec2 vKitUv;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
// a mirrored body (left-handers, left-armers) reads the atlas mirrored about the chest, so lettering stays readable
vec2 kuv = vec2(kitMirror > 0.5 ? fract(0.5 - vKitUv.x) : vKitUv.x, vKitUv.y);
vec3 kitCol = texture2D(kitMap, kuv).rgb;
${withBack ? `vec2 bu = (kuv - backRect.xy) / (backRect.zw - backRect.xy);
if (bu.x > 0.0 && bu.x < 1.0 && bu.y > 0.0 && bu.y < 1.0) {
  float a = texture2D(backMap, bu).a;
  kitCol = mix(kitCol, backInk, a);
}` : ''}
diffuseColor.rgb *= kitCol;`);
  });
}

function patchAccent(mat: THREE.MeshStandardMaterial, u: KitUniforms) {
  addPatch(mat, 'kit:accent', (shader) => {
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 accent;')
      .replace('#include <map_fragment>', `#ifdef USE_MAP
vec4 sd = texture2D(map, vMapUv);
float l = dot(sd.rgb, vec3(0.2126, 0.7152, 0.0722));
diffuseColor.rgb *= mix(sd.rgb, accent * (0.35 + 0.75 * l), sd.a);
#endif`);
  });
  mat.transparent = false;
  mat.alphaTest = 0;
  mat.needsUpdate = true;
}

/** Cap: texture alpha 1 = team colour, 0.5 = accent (button, peak piping), 0 = as painted (underside, band). */
function patchCap(mat: THREE.MeshStandardMaterial, u: KitUniforms) {
  addPatch(mat, 'kit:cap', (shader) => {
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 capColor;\nuniform vec3 accent;')
      .replace('#include <map_fragment>', `#ifdef USE_MAP
vec4 sd = texture2D(map, vMapUv);
float wCap = smoothstep(0.62, 0.9, sd.a);
float wAcc = smoothstep(0.18, 0.42, sd.a) * (1.0 - wCap);
diffuseColor.rgb *= sd.rgb * (capColor * wCap + accent * wAcc + vec3(1.0 - wCap - wAcc));
#endif`);
  });
  mat.transparent = false;
  mat.alphaTest = 0;
  mat.needsUpdate = true;
}

const lin = (hex: string) => new THREE.Color(hex); // THREE.Color(hex) converts sRGB hex -> linear working space

const ACCENT_MATERIALS = ['spikes', 'gear_trim', 'pads', 'gloves', 'bat', 'kpads', 'kgloves'];
const KIT_MATERIALS = ['kit_shirt', 'kit_trousers', 'helmet_shell', 'cap', ...ACCENT_MATERIALS];

/** Apply a team kit + player identity to a loaded character. Safe to call again to switch kits.
 *  Umpires take UMPIRE_KIT with an empty surname and number -1 (nothing printed on the back). `mirrored`: the body is
 *  mirrored (root scale.x -1, for a left-hander or a left-armer), so the lettering is printed the other way round. */
export function applyKit(root: THREE.Object3D, team: Team, player: PlayerId, mirrored = false) {
  const tt = teamTextures(team);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let mat = mesh.material as THREE.MeshStandardMaterial;
    const base = (mat.userData.kitBase as string) ?? mat.name;
    if (!KIT_MATERIALS.includes(base)) return;
    if (!mat.userData.kitBase) {
      mat = mat.clone();
      mat.userData.kitBase = base;
      mesh.material = mat;
      const g = mesh.geometry;
      if (g.getAttribute('uv1') && !g.getAttribute('kitUv')) g.setAttribute('kitUv', g.getAttribute('uv1'));
    }
    const ud = mat.userData;
    if (base === 'kit_shirt' || base === 'kit_trousers') {
      const back = base === 'kit_shirt';
      if (!ud.u) {
        ud.u = {
          kitMap: { value: null }, backMap: { value: null },
          backRect: { value: new THREE.Vector4(KIT.back.u0, 1 - KIT.back.v1, KIT.back.u1, 1 - KIT.back.v0) },
          backInk: { value: new THREE.Color() },
          kitMirror: { value: 0 },
        };
        patchKit(mat, ud.u, back);
      }
      ud.u.kitMap.value = back ? tt.shirt : tt.trousers;
      ud.u.kitMirror.value = mirrored ? 1 : 0;
      if (back) {
        ud.u.backMap.value = backDecal(player, ud.u.backMap.value ?? undefined);
        ud.u.backInk.value.copy(lin(team.text));
      }
    } else if (ACCENT_MATERIALS.includes(base)) {
      if (!ud.u) { ud.u = { accent: { value: new THREE.Color() } }; patchAccent(mat, ud.u); }
      // (the bat's stickers and the helmet trims keep the team colour)
      ud.u.accent.value.copy(lin(base === 'bat' || base === 'gear_trim' ? team.accent : team.gear ?? team.accent));
      if (base === 'spikes') mat.color.copy(lin(team.shoe ?? '#ffffff'));
    } else if (base === 'helmet_shell') {
      mat.color.copy(lin(team.helmet));
    } else if (base === 'cap') {
      if (!ud.u) { ud.u = { capColor: { value: new THREE.Color() }, accent: { value: new THREE.Color() } }; patchCap(mat, ud.u); }
      ud.u.capColor.value.copy(lin(team.helmet));
      ud.u.accent.value.copy(lin(team.accent));
    }
  });
}
