# Umpire's Call: visuals plan

This step covers visuals only: players, stadium, and a local web preview that shows exactly what the phone app will look like. Gameplay comes later. The rules engine in `third-umpire/packages/engine` can be reused then.

## Stack

**One renderer everywhere: three.js (WebGL2).**

- **App:** a React Native app (Android first) hosts the game in an offline WebView. The 3D assets ship inside the APK, so no network is needed.
- **Preview:** the web preview is the same build, so what the browser shows in the phone frame is what the phone renders: same shaders, lighting, assets and post-processing.
- **Why not react-native-filament:** it would give some extra native headroom, but the preview would then use a different renderer and could never match exactly. Android's WebView is Chrome with a JIT, which runs three.js much faster than three.js on Hermes through expo-gl.
- **Performance:** the 60 fps target on a mid-range phone is met through asset budgets, listed below. It has not been measured on a phone yet.

## Characters

Built in Blender from the MakeHuman / MPFB human system. The bodies, skins and most clothes are CC0, a few clothes are CC-BY, and the output is ours to ship.

1. **Bodies.** MPFB parametric males with athletic proportions (not superhero): 3–4 face, skin and hair variants. One shared **game-engine skeleton** for every role. The body is hidden and deleted under the clothes to save triangles.
2. **Clothes as real meshes**, fitted and weighted to the body by MPFB:
   - polo shirt: `shirts01` pack, CC0
   - trousers: `pants02` pack, CC-BY
   - running shoes restyled as spikes: `shoes02` pack, CC-BY
3. **Gear, modelled in Blender:**
   - helmet with steel grille and stem guards
   - batting pads with vertical bolsters and knee roll
   - batting gloves with finger rolls
   - keeper gloves (webbed) and keeper pads
   - bat (willow profile, grip, toe), cap, umpire hat and umpire outfit
4. **Team kits.**
   - One kit shader with primary, secondary and accent mask channels, so any team's colours are a parameter.
   - The team name on the chest and the surname and number on the back are drawn at runtime into a small canvas, sampled through a second UV set on the shirt. Any name or number works with no new textures.
5. **Export.**
   - One GLB per role carrying that role's clips, all on the same 53-bone skeleton, so any clip plays on any role.
   - Meshopt-compressed geometry and KTX2 (Basis) textures at 1k.
   - Pipeline: the Blender scripts export raw GLBs (2k PNG textures, float geometry) to `art/export/`. Then `node tools/assets/pack.mjs` writes the compressed copies the app loads to `apps/preview/public/`, and `tools/blender/pack_env.py` makes the 1k sky files. Sizes and rules are in `docs/ASSETS.md`.

## Animation

- **Generic movement:** idle, jog, sprint, crouch, roll and jump. Retargeted from the Quaternius Universal Animation Library (CC0), which is already on disk in the old project.
- **Cricket-specific clips, keyed in Blender on the shared skeleton:**
  - batting: stance, defence, drive
  - bowling: run-up and delivery stride
  - keeper: crouch and take
  - fielder: throw, dive, catch
  - runner: bat slide
  - umpire: OUT and wide signals
- **Optional upgrade:** Mixamo clips (throw, goalkeeper dive and catch, sprint). These need your own Adobe sign-in to download. A list of exact clip names will come when we reach animation.

## Stadium (milestone 2)

- **Modelled in Blender:**
  - tiered stands, roof, floodlight towers, sight screens
  - LED boundary boards, big screen, rope
- **Field and wicket:** mown outfield stripes, the square, a pitch with creases and wear, and stumps with LED bails.
- **Lighting:** baked AO and lightmaps.
- **Crowd:** an instanced impostor crowd, from sprites rendered from the MPFB humans in Blender.
- **Day and night:** a day sky HDRI, plus a night look under floodlights.

## Budgets

| Item | Target |
|---|---|
| All 3D assets | 30 MB or less (the reference app is about 112 MB) |
| Player | 15–20k triangles, one skeleton, one animation set |
| Textures | 1k KTX2 (ETC1S for colour, UASTC for normals) |
| Geometry | EXT_meshopt_compression with quantisation |
| Crowd | Instanced impostor quads |
| Frame rate | 60 fps on a mid-range Android phone (to be measured on a device) |

## Milestones

Each one gets screenshots and the user's approval before the next starts.

1. One character close-up: the batter in full kit.
2. The stadium.
3. The umpire's view in the portrait phone frame, with the HUD and an animated delivery.
4. All roles and animations, the model-viewer page with a kit switcher, camera presets for the reference views, and the asset-size report.
5. LBW variety: smooth play, pace and spin bowlers with their variations, pitch types, a generator that stages every kind of LBW shout, a live match score, bails flying in the DRS review.

### Milestone 3 as delivered (approved)

- `apps/preview/phone.html`: a 412 × 915 pt portrait screen (20:9) in a device frame, rendered at 2×. `__phone.shot(name)` saves a 1080 × 2400 composite with the HUD and frame to `docs/shots/`.
- Game camera: raised behind the umpire (4 m up, about 10 m behind the stumps). At the umpire's own eye height the bowler either leaves the frame or covers the batter in portrait. From this height the delivery sits low in the frame and the batter in the upper middle, at about a fifth of the screen height. The true eye line is the "Umpire's eye" preset.
- Delivery (`src/lib/delivery.ts`, `ball.ts`): the bowler's clip, then the ball from the hand at release, through one bounce, onto the batter's front pad. The batter's forward defence is timed to meet it, and the ball rebounds off the pad. Hawk-Eye reads pitching, impact and wickets from the predicted path.
- HUD (`src/phone/`): placeholder values. The decision panel tucks away during the delivery and comes up after the pad hit.
- DRS review (`src/lib/hawkeye.ts`, `readDrs` in `delivery.ts`), laid out like the ICC broadcast graphic, as the user asked. It runs after the player's call, or when the 8-second timer runs out, which counts as not out.
  - Ball tracking replays the delivery at half speed from a high broadcast angle. It draws the tracked path in red and the pitching zone as a see-through blue band.
  - Then the camera flies in to the stumps on a long lens while the players fade out, and the predicted path runs in violet into the stumps.
  - Panels light down the left as each point is reached: ORIGINAL DECISION (the player's call), WICKETS, IMPACT, PITCHING. Then FINAL DECISION shows, with whether it stands or is overturned, and correct call or wrong call.
  - Colours as on TV: red points to out, green to not out, amber is umpire's call.
- DRS rules as the ICC applies them, for a right-hander who always plays a shot:
  - Pitching outside leg (the ball's centre beyond the leg-stump line) is not out, with no umpire's call.
  - Impact is in line with half the ball or more inside the stumps' line, umpire's call with less, otherwise outside.
  - The wicket zone runs from the outer edges of the stumps up to the top of the bails (2021 change). Hitting means the ball's centre is inside the zone; umpire's call means it would only clip.
  - Umpire's call keeps the on-field decision and counts as a correct call. The scoreboard follows the final decision.
  - Over random balls the mix is about 43% out, 41% not out and 16% umpire's call.
- The LED stumps now carry a made-up sponsor (KOVA MOBILE) instead of the game's name. In the close-up, "UMPIRE'S CALL" on the stumps read like a verdict.
- Camera presets (`src/lib/views.ts`, shared with the stadium page): umpire, umpire's eye, square leg, TV, no-ball check, stumps close-up, ball tracking, ball tracking at the stumps.
- Frame cost in the umpire's view: 104 draw calls and about 278k triangles, shadow pass included. Each player is about 23k triangles in 11 skinned meshes, which is over budget. Merging and compression come in milestone 4.
- Not in yet: keeper, fielders, non-striker and umpire figures (milestone 4). One bowling action and one batting response, so every ball pitches about 3.8 m short of the batter's crease and reaches the stumps at the same height: WICKETS never reads "going over". Asset compression. No sound.

### Milestone 4 as delivered (approved)

- **Every role in the phone scene** (`src/lib/fielding.ts`):
  - Keeper standing back, two slips and a gully. Point, cover, mid-off, mid-on and midwicket in the ring; fine leg on the rope. The non-striker, and both umpires.
  - The fielding side wears the bowling team's kit, each player with his own name and number. The non-striker wears the batting side's.
  - Everyone is posed from the delivery clock:
    - the ring walks in with the bowler and is set at release
    - the slips crouch into ready
    - the keeper rises and takes where the ball would reach him
    - the non-striker backs up
  - The umpire the camera stands in for is hidden: bowler's end for LBW, square leg for run-outs.
- **Run-outs, judged from square leg** (`src/lib/runout.ts`):
  - The non-striker sprints for the striker's end and slides his bat in. Point throws flat to the keeper standing up, who takes and breaks the wicket. The bails fly and their LEDs flash.
  - Out or not out comes from the bat-toe track in the slide clip, against the moment the bails lift. The margin is 0.02–0.08 s either way, which is 13–50 cm of bat at the crease.
  - The review replays the slide side-on at the crease at quarter speed, and freezes on the frame the bails light up.
  - Pick it with the GUI `incident` setting (LBW shouts, run-outs, or mixed with every third ball a run-out), or `?incident=runout|mixed` in the URL.
- **Camera presets** (`src/lib/views.ts`):
  - umpire's view: bowler's end, for LBW
  - square leg: in line with the popping crease, so the line is seen edge-on wherever the camera aims
  - crease: new, for the run-out replay
- **Model viewer** (`viewer.html`):
  - all five characters, every clip, with a time slider
  - team, surname and number switcher
  - close-ups: full, face, hands, feet, back, side
  - turntable, lighting, stumps for the keeper
  - live triangle and download counts
- **Assets:** 22.7 MB shipped, against 148 MB of raw exports. Each character is 18–20k triangles. See `docs/ASSETS.md`.
- Not in yet:
  - Stumpings: the keeper's stumping clip is done, but no batter clip leaves his ground and fails to get back.
  - No sound.
  - The frame rate has not been measured on a phone; this PC's integrated GPU is too slow to judge it. See `docs/ASSETS.md`.
  - Every delivery is still one length.

### Milestone 5 as delivered (waiting for approval)

- **Smooth play.**
  - The phone renders at the screen's own pixel ratio, not 2×.
  - A frame-time governor lowers the render resolution if frames run slow, and raises it again when they recover.
  - Every shader and texture is uploaded behind the loading screen.
  - Bloom only runs at night.
  - This PC's integrated GPU now holds 60 fps median (p99 50 ms, nothing over 100 ms; before: 62 ms median, stalls up to 730 ms).
- **Real ball flight** (`src/lib/delivery.ts`):
  - swing in the air, dip, and deviation off the pitch
  - bounce and pace taken off by the pitch
  - Hawk-Eye's path, the pitch map and the review panels all read the same curved flight.
- **Bowlers and deliveries** (`src/lib/bowling.ts`), a right-arm attack, all bowling over the wicket:
  - Three quicks bowl inswing, outswing, seam-up and the slower ball.
  - An off-spinner bowls the off-break and the arm ball. A leg-spinner bowls the leg-break and the googly. Spinners drift before they turn.
  - Each bowler has his own pace band and mix of deliveries.
- **Pitches:** flat, fast & bouncy, green seamer, dry turner.
  - Each changes bounce, carry, swing, seam and turn.
  - Each has its own look (grass, dust, cracks).
  - On a turner the odd ball keeps low.
- **LBW generator:**
  - It picks the kind of shout first (ten kinds, from plumb to missing, umpire's call and over the top), then searches for a delivery from this bowler on this pitch that produces it.
  - Every staged ball passes plausibility checks: line, length, and where it meets the pad.
  - GUI: bowler type, pitch, delivery and shout can each be forced.
- **The spinner** (`spinner.glb`, `tools/blender/anim_spinner.py`): his own body, and an action keyed on the shared rig:
  - jogged run-in
  - gather hop
  - side-on back foot
  - slower, high arm
  - pivot and walk-through
- **Spin field:** the keeper stands up to the stumps (stumping clip), with a slip, a leg slip, a short midwicket and two men out.
- **Live match** (`src/lib/match.ts`):
  - T20 or ODI, batting first or chasing.
  - The score, overs, this over's balls and "need N" move every ball, and your decisions take wickets.
  - New over, new bowler; a finished innings starts a new match on a new pitch.
- **DRS review:**
  - A ball tracked into the stumps knocks the bails off (the one over the struck stump goes hardest) and rocks that stump back.
  - Speed, swing and deviation are shown as Hawk-Eye shows them.
- **The call** (after the user's review):
  - 3 seconds from the appeal; no call in time is not out on the field and a wasted ball (no XP, streak lost). The review still runs, as if the fielding side had reviewed.
  - The replay is a half-speed look at the bounce and the impact (under a second) that runs on the same clock.
  - No pitch map while deciding (it gave the answer away).
- **Bouncing over the stumps:** struck high on the pad by a ball still climbing. About 1 shout in 5 for quicks on a fast & bouncy pitch, 1 in 8 on flat and green pitches, now and then for spinners on a bouncy pitch, never on a dry turner.
- **Scenarios:** `docs/SCENARIOS.md` lists what is in and suggestions for what to build next.
- **Assets:** 24.9 MB shipped; the spinner adds 2.2 MB (19,938 triangles). See `docs/ASSETS.md`.
- Not in yet:
  - left-handers, left-arm bowlers and round the wicket
  - no-balls, edges, the no-shot rule
  - sound
- The spinner's action is keyframed, not motion-captured. It reads well at the game's distances, but a mocap clip (Mixamo, with the user's own sign-in) would still be better close up.

## Downloads (each needs the user's approval)

Everything goes onto **D:**, because C: has about 1.6 GB free. Blender runs in portable mode, so its settings, add-ons and the MakeHuman assets stay inside `D:\Tools\blender-4.5.18`.

| # | File | Source | Size | Licence |
|---|---|---|---|---|
| 1 | `blender-4.5.18-windows-x64.zip` (portable, about 1.2 GB unpacked) | download.blender.org | 398 MB | GPL (tool) |
| 2 | `add-on-mpfb-v2.0.18.zip` (MakeHuman for Blender) | extensions.blender.org | 43.8 MB | GPL (tool), output is ours |
| 3 | `makehuman_system_assets_cc0.zip`: body, proxies, skins, eyes, hair, eyebrows | files.makehumancommunity.org | 267 MB | CC0 |
| 4 | `skins02_cc0.zip`: natural male skins | files.makehumancommunity.org | 72 MB | CC0 |
| 5 | `shirts01_cc0.zip`: male polo shirt | files.makehumancommunity.org | 23 MB | CC0 |
| 6 | `pants02_ccby.zip`: male trousers | files.makehumancommunity.org | 125 MB | CC-BY (credit) |
| 7 | `shoes02_ccby.zip`: running shoes, as spikes | files.makehumancommunity.org | 100 MB | CC-BY (credit) |
| 8 | `eyebrows01_cc0.zip`: high-res eyebrows | files.makehumancommunity.org | 10 MB | CC0 |
| 9 | Sky lighting files, 2k `.hdr`: `kloofendal_48d_partly_cloudy_puresky` 5.5 MB, `qwantani_noon_puresky` 4.2 MB, `rogland_clear_night` 6.8 MB, `studio_small_09` 6.3 MB | dl.polyhaven.org | 23 MB | CC0 |
| 10 | npm packages: `three` 0.187, `vite` 8, `@gltf-transform/*` 4.5, `meshoptimizer`, `ktx2-encoder`, `sharp` | registry.npmjs.org | about 70 MB | MIT / Apache-2.0 |
| 11 | One OFL sports font for kit lettering, for example Saira Condensed | github.com/google/fonts | under 1 MB | OFL |

**Total: about 1.1 GB.** Nothing is purchased, and no account is needed.

Not needed now:
- **Mixamo clips:** you download these yourself with your Adobe sign-in, later.
- **KTX-Software `toktx`:** a fallback encoder, asked for separately only if `ktx2-encoder` fails.
