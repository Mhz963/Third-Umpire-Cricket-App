# Credits and licences

Everything shipped in the game is CC0, CC-BY (credited below), OFL, or made for this project.
Nothing is under a non-commercial licence, and nothing is taken from another game.

## Third-party art

| Asset | Used for | Author | Licence | Source |
|---|---|---|---|---|
| Male trousers 2 (`mindfront_male_trousers_2`) | Kit trousers (mesh, normal map, fabric detail); trousers on crowd spectators | Mindfront (Sweden) | **CC BY 4.0** | MakeHuman community asset pack `pants02_ccby` |
| Running shoes 01 (`punkduck_running_shoes_01`) | Spikes (mesh, base texture, logos removed) | punkduck | **CC BY 3.0** | MakeHuman community asset pack `shoes02_ccby` |
| Polo t-shirt (`namuhekam_male_polo_shirt`) | Kit shirt (mesh, normal map, fabric detail); team shirts on crowd spectators | Namuhekam | CC0 | MakeHuman community asset pack `shirts01_cc0` |
| Light-skinned male, bronze (`toigo_light_skin_male_bronze`) | Batter's skin | toigo | CC0 | MakeHuman community asset pack `skins02_cc0` |
| MakeHuman base body, eyes (`low-poly`), `eyelashes01`, `game_engine` rig (shared by every character) | Player bodies | MakeHuman team (Data Collection AB, Joel Palmius, Jonas Hauquier) | CC0 (each file: "explicitly released as CC0 in september 2020") | `makehuman_system_assets_cc0` |
| Player skins `young_african_male` (bowler), `young_caucasian_male2` (spinner), `young_asian_male` (fielders, tinted for three more tones), `young_caucasian_male` (keeper), `middleage_asian_male` (umpires); hair `short01` (umpires), `short02` (batters, spinner), `short03` (bowler, keeper), `short04` (fielders); eyebrows `eyebrow001`, `eyebrow002`, `eyebrow003`, `eyebrow004`, `eyebrow006` | Player faces and hair | MakeHuman team | CC0 | `makehuman_system_assets_cc0` |
| MakeHuman system assets for the crowd: skins (young / middle-aged / old, African / Asian / Caucasian, male / female), hair `afro01`, `bob01`, `ponytail01`, `short02`–`short04`, clothes `male_casualsuit01/03/05/06`, `male_worksuit01`, `female_casualsuit01`, `shoes01/02/03/05/06` | Crowd spectators (rendered to the impostor atlas `crowd_a.png`) | MakeHuman team | CC0 (each file: "explicitly released as CC0 in september 2020") | `makehuman_system_assets_cc0` |
| Elegant suit 01 (`male_elegantsuit01`: blazer, shirt, tie, trousers, shoes) | The umpires' outfit in Test matches (mesh and diffuse texture) | MakeHuman team | CC0 (the file: "explicitly released as CC0 in september 2020") | `makehuman_system_assets_cc0` |
| Sky HDRIs: `kloofendal_48d_partly_cloudy_puresky`, `qwantani_noon_puresky`, `rogland_clear_night`, `studio_small_09` | Lighting | Poly Haven | CC0 | polyhaven.com |
| Saira Condensed (ExtraBold, Bold) | Kit lettering, the ground's advertising, the DRS replay panels and the pitch map | Omnibus-Type | SIL OFL 1.1 (`apps/preview/public/fonts/OFL.txt`) | Google Fonts |
| Poppins (Medium, SemiBold, Bold, ExtraBold; Latin subset) | The app's words: menus, settings, the match display, the share card | Indian Type Foundry (The Poppins Project Authors) | SIL OFL 1.1 (`apps/preview/public/fonts/poppins/OFL.txt`) | Fontsource `@fontsource/poppins` 5, via jsDelivr; github.com/itfoundry/Poppins |
| Universal Animation Library (`UAL1_Standard.glb`): `Sprint_Loop`, `Jog_Fwd_Loop`, `Walk_Loop`, `Idle_Loop` | Retargeted onto the shared rig. `Sprint_Loop`: the bowler's run-up (upper body and pelvis; legs re-solved on IK along its foot paths) and the fielders' sprint. `Idle_Loop`, `Walk_Loop`, `Jog_Fwd_Loop`: the fielders' idle, walk-in and jog. `Walk_Loop`, `Jog_Fwd_Loop`: the batters' backing up and running between the wickets (arms re-posed to carry the bat). `Jog_Fwd_Loop` also gives the spinner's run-in (cadence raised, strides shortened, legs on IK). | Quaternius | CC0 | quaternius.com (copy in `art/src/quaternius/`) |

## Third-party sound

| Asset | Used for | Author | Licence | Source |
|---|---|---|---|---|
| "Free Crowd Cheering Sounds" (11 MP3 tracks; tracks 01, 02, 03, 05, 06, 07, 09, 10 and 11 used) | The crowd: its murmur between balls, sections of the ground cheering, the roars after a wicket. Cut, mixed to mono, levelled and re-encoded by `tools/blender/build_sounds.py` | Gregor Quendel | **CC BY 4.0** | opengameart.org/content/free-crowd-cheering-sounds (copy in `art/src/audio/oga_quendel_crowd/`) |
| "Bat Hit 9 FF095" | The ball on the bat (an inside edge; a thin edge behind the stumps is high-passed in the game) | martinimeniscus | CC0 | freesound.org/people/martinimeniscus/sounds/162886/ |
| "hit - soft impact - ladle on padding" | The ball on the pad | chonkdonk | CC0 | freesound.org/people/chonkdonk/sounds/619816/ |
| "Crowd Ooohs and Ahhhs in Excitement" | The crowd's "oooh" at a near miss | noah0189 | CC0 | freesound.org/people/noah0189/sounds/264499/ |
| "Group Groan 2" | The crowd's groan at a turned-down appeal | CHallSmith | CC0 | freesound.org/people/CHallSmith/sounds/870631/ |
| "Golo" | The huge cheer for the umpire when a review says the call was right | PARROT_ | CC0 | freesound.org/people/PARROT_/sounds/463492/ |
| "To_Be_Booed2_ses1" (300 people booing) | The ground booing the umpire: a call overturned, a streak thrown away | the Freesound team (2006 recording session) | CC0 | freesound.org/people/freesound/sounds/25270/ |

The bat, pad, "oooh" and groan are the ones the user picked by ear (18 December 2026) from 27 free candidates. The
cheer and the boos are the ones the user kept (21 December 2026) from 15 more (codes BO1 and CH1;
`art/src/audio/freesound/SOURCES.tsv` lists every candidate). All come from Freesound's preview MP3s (no account
needed; copies in `art/src/audio/freesound/<id>/`). `build_sounds.py` cuts,
mixes to mono and levels them. It also high-passes the bat and the pad, taking out rumble below what a speaker plays.
CC0 asks for no credit; the game thanks the authors anyway. The keeper's gloves have no sound, at the user's request.

**In-game credit text (required by CC BY):** shown in the game under Settings, Credits (`src/phone/menu.ts`), with
thanks to the CC0 authors and links to the licences.

> Crowd sound: "Free Crowd Cheering Sounds" by Gregor Quendel, opengameart.org/content/free-crowd-cheering-sounds,
> CC BY 4.0 (cut, mixed to mono and levelled). Match sounds, with thanks (CC0): from freesound.org, the bat by
> martinimeniscus, the pad by chonkdonk, the crowd's "oooh" by noah0189, its groan by CHallSmith, its cheer by PARROT_
> and its boos by the Freesound team. Trousers: "Male trousers 2" by Mindfront, CC BY 4.0. Spikes: "Running shoes 01" by punkduck, CC BY 3.0
> (modified: logos removed, recoloured).

## Sound the user supplied

| Asset | Used for | Where from | Licence |
|---|---|---|---|
| "ball_hitting_stumps" (`art/src/audio/user/ball_hitting_stumps.mp3`) | The stumps and bails, from 21 December 2026. It replaced "Wood sticks 4" by SuperSoundEater (CC0, Freesound 761886), which had replaced "wooden_rod_drop" by loganzsound | Sent by the user. Its tags show FFmpeg converted it from a DASH stream, the format YouTube serves | Used with permission: the user confirmed on 21 December 2026 that they have permission to use it |

The game plays 0.2 s of it from its main crack (`build_sounds.py`, `stumps_0`). The in-game credits don't name it. If
its owner asks for a credit, add one here and on the Credits screen (`src/phone/menu.ts`).

## Made for this project

- The helmet, batting pads, batting gloves, keeper gloves (webbed) and keeper pads, the bat, the cricket cap and the umpire's hat are modelled by the build scripts (`tools/blender/ucb/gear.py`, `gloves.py`, `bat.py`, `headwear.py`).
- Their textures are generated by `tools/textures/gear_tex.py`. The bat stickers are made-up designs with no real brands.
- Team kits (patterns, names, numbers) are drawn at runtime by `apps/preview/src/lib/kit.ts`.
- Cricket animation, keyframed and IK-solved on the shared rig (helpers in `tools/blender/ucb/anim.py`, `pose.py`, `clips.py`):
  - bowling: gather, bound, delivery stride, release, follow-through (`anim_bowler.py`)
  - spin bowling: jogged run-in, gather hop, side-on delivery stride, release, walk-through (`anim_spinner.py`)
  - batting: stance, forward defence, the leave, back-foot defence, the lunge out of the crease (stumped), drive; the runner's bat slide (`anim_batter.py`)
  - keeper: crouch, low and chest-high takes standing back, take and stumping standing up (`anim_keeper.py`)
  - fielder: ready, throw, catch, dives both ways (`anim_fielder.py`)
  - umpire: stance, OUT and wide signals (`anim_umpire.py`)
- The fielding side, the run-out (throw, take, bails flying, the line check) and the runtime posing are code (`apps/preview/src/lib/fielding.ts`, `runout.ts`, `player.ts`).
- The ball, its seam texture and trail, and the phone HUD (icons, shield, coin) are drawn in code (`apps/preview/src/lib/ball.ts`, `src/phone/`).
- `tools/textures/prep_eyes.py` and `prep_clothes.py` adjust the CC0/CC-BY textures listed above.
- Sound (`apps/preview/src/lib/sound.ts`): apart from the recordings above, every sound is synthesised at runtime with
  WebAudio: the appeal, ball on pitch, pad, the edges (modelled on willow's resonances), the keeper's gloves, the
  stumps, the decision clock and the stings. A synthesised crowd (a murmur of synthetic voices, applause, whistles,
  cheers, groans) plays until the recordings have loaded, or if they can't.
- The review graphics are drawn in code: the edge-detection trace, the thermal-style replay, the pitch map, the big
  screen and the share card (`apps/preview/src/lib/thermal.ts`, `src/lib/structures.ts`, `src/phone/hud.ts`,
  `src/phone/main.ts`). The overcast sky is painted at runtime (`src/lib/scene.ts`).
- The game uses generic names for the broadcast tools (ball tracking, edge detection, thermal imaging). No trademarked
  product names (Hawk-Eye, UltraEdge, Snicko, Hot Spot) or ICC logos appear in the game.

### Stadium

- Stands, roof, trusses and the baked AO lightmap: `tools/blender/ucb/stands.py`, `tools/blender/build_stadium.py`.
- Stumps and LED bails: `tools/blender/ucb/stumps.py`, `tools/blender/build_props.py`, texture by `tools/textures/stumps_tex.py`.
- Grass, pitch, concrete, aisle, roof and seat textures: generated by `tools/textures/ground_tex.py` and `stadium_tex.py`.
- Crowd: rendered from the CC0 MakeHuman assets above by `tools/blender/build_crowd.py`, packed by `tools/textures/crowd_atlas.py`.
  Outfits that carry a printed logo (`male_casualsuit02`, `male_casualsuit04`, `female_casualsuit02`) are left out.
- The four grounds (City Oval, Lord's, the MCG, Sharjah): their stands, Lord's pavilion and media centre, and Sharjah's
  pavilion and sail shades are modelled by `tools/blender/ucb/venues.py` and `stands.py`, with brick, glass-bay,
  sand-concrete and shade-fabric textures from `tools/textures/stadium_tex.py`.
- The view beyond the stands (a tree line, a desert city with palms) is painted in code (`apps/preview/src/lib/stadium.ts`).
- Floodlight pylons and masts, big screen, LED boards, sight screens and the rope are built in code (`apps/preview/src/lib/`).
- Every advertising space reads AVAILABLE FOR PROMOTION (`apps/preview/src/lib/ads.ts`). No real or made-up brands appear.

### Real ground names

Lord's, the MCG (Melbourne Cricket Ground) and Sharjah Cricket Stadium are used by name for now, at the user's request.
Their names and buildings belong to their owners. The models evoke each ground's shape and are not copies. Before a
store release: rename them or get permission.

## Tools (not shipped)

- Blender 4.5 LTS and MPFB 2 (both GPL): their output is not covered by the GPL.
- For the commentator's lines: Python 3.12 with kokoro-onnx (MIT), ONNX Runtime (MIT), phonemizer and espeak-ng
  (GPL-3.0, used as tools: the audio they help make is not covered), in `tools/voice/.venv`.
- three.js (MIT), Vite (MIT), glTF-Transform (MIT), meshoptimizer (MIT).

## Removed: the commentator's voice

On 22 December 2026 the user asked for the voice-overs to go entirely ("remove voice overs entirely"), with the lines
of commentary on screen. The game ships no voice and no text-to-speech any more. The 93 recorded lines (Kokoro-82M by
hexgrad, voice `hm_psi`, Apache 2.0), their list (`voice.json`) and the lines' text (`voice.ts`) are kept, unshipped,
in `tools/voice/out/`; `tools/voice/build_voice.py` can record them again.
