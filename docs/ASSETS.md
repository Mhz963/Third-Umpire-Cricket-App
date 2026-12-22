# Asset sizes (milestone 8)

Everything the app loads is in `apps/preview/public`. Measured on 18 Dec 2026 after `node tools/assets/pack.mjs`,
with milestone 8's four grounds, the Test umpire's suit and the batter's new grip.

## Totals

| Group | Files | Raw export | Shipped | Budget |
|---|---|---:|---:|---|
| Players | 6 GLBs and their clip timings (`assets/players/`) | 145.0 MB | **16.44 MB** | |
| Props | bat, stumps with LED bails (`assets/props/`) | 0.64 MB | **0.15 MB** | |
| Stadium | four grounds' stands (below), crowd impostor atlas and mask (`assets/stadium/`) | 10.17 MB | **2.53 MB** | |
| Ground | grass and pitch colour and normal maps (`tex/`) | 4.06 MB | **1.87 MB** | |
| Sky lighting | 4 HDRIs, 1024 × 512 (`env/`) | 21.7 MB (2k) | **5.54 MB** | |
| **All 3D assets** | | **181.6 MB** | **26.53 MB** | 30 MB or less |
| Basis transcoder | `basis/` (WASM, decodes KTX2 on the device) | | 0.56 MB | |
| Fonts | Saira Condensed, 2 weights (`fonts/`) | | 0.19 MB | |
| Sound | 14 recorded clips, MP3 mono, and their list: the crowd (0.90 MB), the match sounds the user picked (0.07 MB) (`assets/audio/`) | 0.97 MB | **0.97 MB** | |
| **Everything shipped** | | | **28.25 MB** | |

- The studio HDRI (1.53 MB) only lights the model viewer, so the phone app needs 25.75 MB.
- Milestone 8 added 2.22 MB: 2.07 MB for the three new grounds (the home ground was rebuilt at the same size), 0.15 MB
  for the umpire's suit.
- The recorded sounds added 0.97 MB (18 December 2026). 1.75 MB of the 30 MB budget is left. The user asked for
  lightweight sounds. The bat, pad, stumps, near-miss "oooh" and groan are the ones the user picked by ear from 27
  small free candidates; they replaced the earlier impacts at the same size (1,019,093 bytes in all).
- MB here means MiB (1,048,576 bytes).
- The reference app, *Cricket LBW – Umpires Call*, is about 112 MB.

## Characters

All six share one 53-bone skeleton (MPFB game-engine rig). Any clip plays on any character: the non-striker uses the fielder's idle, retargeted (rotations only) at load time.

| Character | Triangles | Meshes (draw calls) | Textures | Clips | GLB |
|---|---:|---:|---|---|---:|
| Batter | 19,516 + bat 936 | 11 + bat | 11 × 1k, 4 × 512, 3 × 256 | stance, defence, leave, back foot, lunge (stumped), drive, backup, run, slide | 3.39 MB |
| Bowler | 18,340 | 8 | 9 × 1k, 3 × 256 | bowl (run-up to follow-through) | 2.18 MB |
| Spinner | 19,938 | 8 | 9 × 1k, 3 × 256 | bowl (jogged run-in to walk-through) | 2.20 MB |
| Fielder | 18,164 | 9 | 9 × 1k, 2 × 512, 3 × 256 | idle, walk, jog, run, ready, catch, throw, dive left, dive right | 2.73 MB |
| Keeper | 19,473 | 11 | 11 × 1k, 4 × 512, 3 × 256 | crouch, keep and keep_hi (stand back: low and chest-high takes), stump (stand up, take, break the wicket) | 3.31 MB |
| Umpire | 18,406 (coloured kit) or 16,789 (Test suit) | 9 or 7 | 10 × 1k, 2 × 512, 3 × 256 | stance, idle, OUT, wide | 2.63 MB |

- Every character is inside the 15–20k triangle budget. Before milestone 4 the batter was 21,689 and the bowler 24,816.
  - The cuts went where they show least: the body under the batter's gloves and pads, and the batter's spikes (to 42%) and trousers (to 26%).
  - Also the bowler's bare hands (to 36%), and a coarser helmet liner.
- Textures are about 80% of each file. Geometry is 420–460 KB decoded and animation 50–180 KB.
- One GLB per role serves every player in it. The phone loads fielder.glb once for the nine fielders, batter.glb once for both batters, and umpire.glb once for both umpires.
  - Each copy shares geometry and textures and gets its own kit materials, with its own name and number on the back.
  - The fielders come in four skin tones: the original skin plus three tinted copies of its material.

- The umpire's GLB carries both outfits (24,388 triangles in all): the polo, trousers and spikes for T20 and ODI, and
  the suit (MakeHuman `male_elegantsuit01`, 5,982 triangles, its own shoes) for Tests. Only one is drawn.

## Grounds

Each ground is one GLB of stand pieces, placed round the ring as instances, plus a JSON of where they go: seat lines
for the crowd, sight screens, floodlights, screens, the roof's shadow and the view beyond
(`tools/blender/build_stadium.py --venue <id>`, then `node tools/assets/pack.mjs stadium/`).

| Ground | Stands GLB (raw → shipped) | Stand triangles, whole ring | Spectators | Umpire's view: draw calls, triangles |
|---|---:|---:|---:|---|
| City Oval (home) | 0.91 → 0.26 MB | 66k | 35,375 | 202, 415k |
| Lord's | 4.53 → 1.11 MB | 48k | 18,994 | 239, 348k |
| MCG | 0.99 → 0.28 MB | 92k | 42,007 | 204, 459k |
| Sharjah | 2.87 → 0.64 MB | 30k | 11,280 | 222, 322k |

- Lord's and Sharjah are larger files because their pavilions and media centre carry their own baked lighting and
  textures (brick, glass bays). The bowls repeat one stand module.
- Only one ground is in memory at a time. Changing ground frees the old one: 11 changes left the GPU's geometry and
  texture counts where they started.
- The four grounds draw within 2 ms of each other on this PC (29 to 31 ms a frame in the hidden test page).

## How the files are made

```
bash tools/blender/run.sh build_player.py <role> --save-blend   # body, kit, gear -> art/export/players/<role>.glb (raw)
bash tools/blender/run.sh anim_<role>.py                        # clips onto the saved .blend, re-export
bash tools/blender/run.sh pack_env.py                           # art/src/env/*_2k.hdr -> public/env/*_1k.hdr
bash tools/blender/run.sh build_sounds.py                       # art/src/audio -> art/export/audio/*.mp3 + sounds.json
node tools/assets/pack.mjs [filter]                             # art/export -> apps/preview/public
```

`build_sounds.py` cuts the recordings (times and reasons in the script) and mixes them to mono. It levels them:
crowd beds to −20 dBFS RMS; cheers, roars, the "oooh" and the groan so their loudest half second is −12 dBFS; hits to
a −1 dBFS peak, after high-passing the bat and the pad (their rumble below what a speaker plays had set the peak).
It encodes MP3: 64 kbit/s for the beds and swells, 80 for the roars and reactions, 96 for the hits. MP3 because every phone browser decodes it
(older iPhones can't decode Ogg/Opus in the browser). `pack.mjs` copies the MP3s as they are.

`pack.mjs` runs glTF-Transform on each GLB:

1. `dedup`, then `prune`. Attributes, leaves and extras are kept, because the second UV set carries the kit and the sockets are empty nodes.
2. `resample` (tolerance 1e-4) drops redundant animation keys.
3. Textures are resized, then KTX2-encoded with mipmaps by `ktx2-encoder` (Basis, pure WASM).
   - Normal maps: UASTC, RDO 1.5, zstd.
   - Roughness/metal/AO: ETC1S, linear.
   - Colour: ETC1S, sRGB, quality 192.
4. `meshopt` (EXT_meshopt_compression with quantisation, level medium).

Texture size caps:
- eyes, eyebrows, eyelashes: 256
- caps, hats, helmet, gloves: 512
- everything else: 1024

Two exceptions:
- `pitch_n` (512 × 4096, the pitch's cracks and footmarks) keeps its full size and UASTC quality. It is the largest single texture at 1.10 MB, and the most-seen surface.
- `grass_n` is pure noise, so it uses ETC1S at quality 255 (262 KB, against 1.2 MB as UASTC), with no visible difference at play distance.

Two traps the packer handles:
- **Mask channels.** Team-colour masks live in the alpha channel over a colour that matters. Sharp's resize premultiplies, which wipes the colour where alpha is 0, so masks are resized with RGB and alpha apart. Real transparency (hair, brows, lashes) is resized premultiplied.
- **Quantised geometry.** Positions are normalised int16 with the scale on the node, or on the inverse bind matrices for skinned meshes. Code that bakes a transform into vertices must dequantise first: `floatGeometry()` in `src/lib/assets.ts`.

## Runtime cost

Measured in the phone page with renderer.info, one frame, shadow pass included:

| Shot | Characters drawn | Draw calls | Triangles |
|---|---|---:|---:|
| Umpire's view, at release | bowler, batter, keeper, first slip, non-striker | 195 | 378k |
| TV view, at release | the same, plus second slip and the bowler's-end umpire | 245 | 454k |
| Square leg, run-out at the throw | keeper, point | 112 | 258k |
| Square leg, bails off | keeper, point, runner | 143 | 298k |
| *Milestone 3, umpire's view* | *bowler and batter only, 23k triangles each* | *104* | *278k* |

How the figures are culled:
- All 15 characters are loaded, but each is drawn only when the camera can see it.
- The test is a box around its key bones as posed, plus the bat's own bounds. A figure whose shadow falls into view stays drawn: with the day sun, the non-striker's shadow lies on the pitch in the umpire's view.
- The umpire whose eyes the camera is (bowler's end for LBW, square leg for run-outs) is hidden.

**CPU per frame:** 0.8 ms for the whole game step, including posing the 13 fielding figures (0.43 ms).
- Every figure is posed from the delivery clock, not from its own timer, so replays, pauses and shots are exact.

**GPU on this PC.** The dev machine has an Intel HD Graphics 4600 (2013 integrated). The phone frame, 412 × 915 pt, renders in:

| Pixel ratio | Frame time |
|---|---:|
| 2× (824 × 1830) | 66 ms |
| 1.5× | 46 ms |
| 1× | 32 ms |

- The full field adds about 3 ms of that.
- The 60 fps target on a mid-range phone is **not measured or met yet**. Expect a performance pass on a real device:
  - cap the pixel ratio
  - trim the post-processing and the 2048 shadow map
  - merge each character's meshes (8–11 per character now, each drawn twice with the shadow pass)
