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
6. The user's changes to milestone 5: 3 seconds to call, no pitch map while deciding, balls bouncing over the stumps.
7. The game: every suggestion from `docs/SCENARIOS.md` that runs offline (edges, no balls, left-handers, more decisions, the broadcast review, sound, modes and progression).
8. The user's list after milestone 7: the light-blue predicted path, space for sponsors, crowd sound, Test cricket (whites, a suited umpire, the red ball), Lord's, the MCG and Sharjah with pitches to match, snick sounds, and the batter's grip.
9. The user's list of 21 December: the name Third Umpire and its logo, new decisions (front foot, boundary catch, over the top, direct-hit run-outs, backing up, leg-side wides), three difficulty levels, umpire levels and points, commentary, appeals and the umpire's signal, bigger sponsor boards and painted ground banners, Hotspot, crowd cheers and boos, and the Android app to match.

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

### Milestones 5 and 6 as delivered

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

### Milestone 7 as delivered (waiting for approval)

The user asked for the whole suggestion list. Everything that runs offline on the phone is in, apart from the gaps
listed at the end. `docs/SCENARIOS.md` has the full table with the status of each scenario.

- **More LBW situations:**
  - inside edges (bat first, pad first) and padding up (Law 36.1.4)
  - full tosses, yorkers, the back foot and the ball keeping low
  - struck a long way down (the 3 m rule)
  - reverse swing, wobble seam, dew, cloud, a Test pitch wearing over five days
  - mystery spin (doosra, carrom ball, top-spinner, flipper, slider)
- **Left-handers, round the wicket, left-arm bowlers:** a left-arm quick, slow left-arm orthodox and left-arm wrist-spin.
  Everything mirrors for a left-hander: the panels, the pitch map and the labels.
- **More decisions:**
  - the front-foot no-ball, checked by the TV umpire before a dismissal; free hits in white-ball cricket
  - caught behind: a thin edge, nothing, or bat on pad
  - stumpings: back foot in the air, on the line, or back in time
  - wides against the off-side guideline (they can't be reviewed)
- **The review:**
  - Player reviews, counted on the DRS chip: two an innings in ODIs and T20Is, three in Tests, kept on umpire's call.
  - Ball tracking from the bowler's end, side on for a question of height, top-down for a full toss.
  - The pitch map as a panel at the pitching stage.
  - The edge check: the ball past the bat at 1/80 speed over the sound trace, then a thermal-style replay with a heat
    mark where the ball touched.
  - The no-ball, stumping and wide checks.
  - The big screen shows the score, "decision pending" and the decision. After a wicket or an overturned call the
    camera cuts to the crowd under it, which roars a wicket and groans, then cheers, an overturn.
  - Club cricket has no DRS and no TV umpire: the call stands, and the replay shows what it was.
- **Sound:** all synthesised in code with WebAudio, so no files ship:
  - the crowd and the appeal, cheers and groans
  - ball on pitch, pad, bat edge, the keeper's gloves, the stumps
  - the decision clock, the review swish and the decision sting
- **Gameplay:**
  - easy, hard or automatic difficulty; 3 s to call at first, falling to 2 s as the rank rises
  - accuracy by kind of decision
  - a five-ball tutorial and 13 drills
  - pressure balls (the hat-trick ball, a batter in the nineties, the last over of a chase) with bonus XP
  - vibration
- **Modes:**
  - quick match (T20, ODI or Test)
  - career: club, domestic, international, the final
  - daily challenge: the same ten balls for everyone, with the best kept on the phone
  - survival (3 lives), time attack (90 s), and a five-day Test match on a wearing pitch
- **Progression:** 9 ranks from club umpire to legend, 22 badges, coins, grounds in the shop, a weekly ladder.
- **World and settings:**
  - 12 teams in coloured kits
  - overcast weather (a painted cloud sky, flat light)
  - colour-blind panel colours, a left-handed button layout, volume
- **Sharing:** the summary's Share button makes a 1080 × 1920 card. It holds the frame of the last decision, the
  verdict and the result, and goes to the phone's share sheet. A desktop browser saves the PNG instead.
- **New clips:** the batter's leave, back-foot defence and the stumping lunge (overbalancing, the back foot up for
  half a second). The keeper's chest-high take standing back. Everything shipped: 25.06 MB (see `docs/ASSETS.md`).
- **Checked:**
  - a 197-ball quick match and a 39-ball club game, driven by script with every call scored against the law, with no
    errors
  - 24 of 24 stumpings staged
  - the caught-behind, stumping and wide drills
  - screenshots in `docs/shots/m7_*.jpg`
- **Not in yet:**
  - sweep, reverse sweep and switch hit (new batting clips needed); footmarks
  - bat-pad, low and boundary catches; non-striker run-outs, bat bounce, backing up too far, hit wicket
  - leg-side wides, high full tosses, back-foot no-balls, bouncers, leg byes and dead balls as decisions
  - the 2025 caught-then-LBW check
  - stumpings of a left-hander: every stumping is staged with a right-hander, because the keeper's stumping is keyed right-handed
  - women's teams
  - a club ground: it needs modelled trees and a pavilion, so it was taken out of the shop
  - the sounds have not been listened to on a phone
  - overcast reads clearly in the crowd shot, but only subtly in the portrait game views
- **Needs the user's go-ahead** (downloads, installs, accounts or a server):
  - online multiplayer and global leaderboards (a server)
  - an Android/iOS build (installs; iOS needs a Mac)
  - a motion-captured spinner action from Mixamo (the user's Adobe sign-in)

### Milestone 8 as delivered (waiting for approval)

The user's eight requests, in their order. Pictures: `docs/shots/m8_venues.jpg`, `m8_pitches.jpg`, `m8_test_promo.jpg`,
`m8_promo.jpg`, `m8_grip_before_after.jpg`. Sound: `docs/audio/new_sounds_sample.mp3`.

- **The path after impact is light blue.** The predicted path from the pad to the stumps is light blue (#52C4FF), as in
  the ICC's ball-tracking graphics, where it was purple. The ball arriving at the stumps is a paler blue
  (`src/lib/hawkeye.ts`).
- **Space for sponsors.** Every place a ground carries advertising says AVAILABLE FOR PROMOTION, in the kit font:
  - the LED boards round the boundary, the LED ribbons on the stand fronts, and the rope
  - the big screen between balls, and the second screen
  - the stumps
  - All of them read from one file (`src/lib/ads.ts`), so a sponsor goes in by changing one line.
  - The sight screens stay plain, as the playing conditions require.
- **Crowd sound.** Recorded: a real stadium crowd (Gregor Quendel's "Free Crowd Cheering Sounds", CC BY 4.0, credited
  in the game under Settings, Credits). Downloaded on 18 December 2026 with the user's go-ahead; 0.90 MB ships.
  - Between balls, two layers: a calm murmur (28 s) and a busier, buzzing ground (16 s) that rises with an appeal.
    Each plays from random points with 2 s crossfades, two streams a layer panned apart, so the bed never loops
    audibly and is wide in stereo from mono files.
  - Every 6 to 16 seconds a section of the ground cheers something (four recorded swells, panned round the ground),
    or a ripple of applause.
  - Wickets: one of three recorded roars (never the same twice running), and a stand carrying on a moment after.
  - Quieter and calmer for Tests (35%), 70% for ODIs, full for T20s.
  - A turned-down appeal: the crowd groans, made from the same recordings (no extra file): a section's cheer lifts for
    a moment, then sinks about four semitones and darkens as the voices drop. An overturned call to not out groans
    louder, with the batting side's cheer over it.
  - The synthesised crowd (26 synthetic voices, applause, whistles, groans) still plays until the recordings load, or
    if they can't.
- **Test cricket.** The setting "Quick match format" (mixed, T20, ODI or Test) and the Test modes:
  - both teams in cream whites; the team colour only in the collar and cuff trims, a small badge and the lettering on
    the back; white pads, gloves and shoes
  - the umpires in a blazer, shirt and tie (MakeHuman `male_elegantsuit01`, CC0)
  - the red ball (all-white stitching) and white sight screens
  - T20 and ODI keep coloured kits, the white ball (green outer stitching) and black sight screens.
- **Grounds.** Lord's, the MCG and Sharjah join the home ground (City Oval). Each one is modelled in Blender to its own
  shape, with its own baked lighting (`tools/blender/ucb/venues.py`, `stands.py`, `build_stadium.py`):
  - **Lord's**: the brick pavilion with its two towers, the media centre pod on legs, tented stands, slim floodlight
    masts, trees beyond. Fast and bouncy pitches; overcast in 45% of matches.
  - **MCG**: a three-tier bowl under a roof, 92 m lattice floodlight towers, 42,000 spectators. Fast and bouncy
    pitches; overcast in 15% of matches.
  - **Sharjah**: low stands under white sail shades, a glass-fronted pavilion with a floating canopy, the city
    skyline beyond. A new **slow & low** pitch:
    - less bounce (pitch restitution 0.42) and less carry
    - the ball keeps low on 30% of balls
    - more turn, with spinners bowling half the overs
    - the midday sun, and cloud on 2% of days
  - The home ground keeps every pitch, slow & low included.
  - **Choosing a ground:** the "Ground" setting (any ground, or one of the four). "Any ground" picks one at random for
    each match. A chosen ground shows under PLAY ("Endless match: T20 at Lord's"), and every match opens with it on the
    badge ("T20 · SHARJAH · SLOW & LOW").
  - The daily challenge takes its ground from the date, so everyone plays the same one.
  - Changing ground takes 0.1 to 0.2 s once the files have loaded; the game shows "Heading to the ground" while they load.
  - At night the land and the view beyond the stands go dark, and windows in the city light up.
  - **The names are real for now**, as the user chose. Lord's, the MCG and Sharjah Cricket Stadium are owned names and
    buildings: rename them, or license them, before release.
- **Match sounds the user picked by ear** (Freesound, CC0; see "Sound audition" below): the bat (a wooden bat), the
  pad, the stumps, a new "oooh" at a near miss, and the groan at NOT OUT. The keeper's gloves make no sound.
  - They replaced Kenney's impacts (which had been layered under the synthesised pad, gloves and stumps) and the groan
    made from the crowd clips.
  - A thin nick behind the stumps is the bat recording high-passed at 700 Hz, as loud as a full edge: it is what the
    umpire listens for.
  - The synthesised edges (willow modelled from its ringing modes), pad and stumps now play only until the recordings
    have loaded.
- **Credits screen.** Settings, Credits lists the CC BY credits the licences ask for, thanks the CC0 authors and links
  the licences (`src/phone/menu.ts`).
- **The batter's grip.** The gloves now close round the handle.
  - A sweep measured how much of the handle shows from 12 directions. It picked the handle at 28° across the palms,
    with the hands rolled 45°.
  - At most 40% of the handle now shows from any side (22% on average), against 100% from the front before.
  - The bat sits 16 mm deeper in the fingers.
- **Fixed while checking:**
  - After a thermal-imaging replay the crowd stayed hidden for the rest of the session. This bug dates from
    milestone 7.
  - The cut to the crowd after a wicket now aims at each ground's big screen. That is on a roof 50 m up at the MCG, and
    on a low building at Lord's and Sharjah.
- **Checked:**
  - Games driven by script, with no errors: 25 balls at Sharjah, 15 at Lord's and 15 at the MCG, and the daily
    challenge on five dates.
  - 11 changes of ground, with the GPU's geometry and texture counts back to the same numbers each time (no leaks).
  - Sound levels measured in the page, with the recordings:
    - the crowd at −34 dB (−33 dB before, synthesised); left and right correlate at 0.71, so it is wide
    - a wicket roar 10 to 13 dB over the crowd
    - no clicks where the crowd's stretches crossfade
    - the user's picks over the crowd's typical level, on a phone speaker's band (300 Hz to 5 kHz): a thin edge
      +14 dB, the pad +10, the bat into the pad +13, the stumps +20, the "oooh" +16, the groan +9 (a NOT OUT) to +14
      (overturned). Two captures agree within 1 dB. Measured against the crowd just before each sound, the figures
      swing by up to 7 dB, because the crowd swells at random.
    - a 21 s recording of the game's sound, `docs/audio/new_sounds_sample.mp3`: an inside edge onto the pad, the
      appeal, NOT OUT and the groan; a caught-behind shout beaten by a whisker (the "oooh", a silent take, the
      appeal); a thin nick and the appeal; the review's stumps, OUT and the roar
  - Screenshots in `docs/shots/m8_*.jpg`.
- **Not in yet:**
  - ~~A layout for real phones~~ and ~~an Android app~~: both done the same day, see "Phone layout and the Android demo
    app" below. No iOS app (it needs a Mac).
  - The sounds have been heard on a PC, not on a phone.
  - The grounds are likenesses, not survey-accurate models.
  - Phone performance is not measured yet. The MCG is the heaviest ground, with 42,000 spectators and 459k triangles in
    the umpire's view.
- **Checked before the first demo (18 December 2026):** all eight modes played through, and every menu screen
  opened, with no errors. Modes: quick match, career, daily challenge, survival, time attack, Test match, a drill, the
  tutorial. The standalone build (`pnpm build`: 31 MB in `apps/preview/dist`, about 7 s) also played a match, with all
  of its sounds loading.

### Phone layout and the Android demo app (18 December 2026)

The user asked for the phone version to be fixed and for an APK, for a demo that day.

- **Phone layout.** In the app (`?app=1`), on a touch screen, or in a window too narrow for the drawn frame, the game
  drops the frame. The phone already has its own status bar, so the game's fake one goes too.
  - The 412 × 915 screen is scaled to fill the display, with thin black bars if the display is a different shape: 97%
    of a 375 × 812 screen.
  - The developer panel hides.
  - The frame is now centred on any window. A grid's centring had pushed it right, cutting it off, when the window
    was narrower than the frame.
  - `?frame=0` shows the frameless layout on a PC (`fit()` in `src/phone/main.ts`, `.frameless` in `phone.css`).
- **What the app asks of the game** (`main.ts`, also used by a browser tab going out of sight):
  - `ucBack()`: Back closes a menu screen (its back arrow), resumes from the pause menu, goes to the menu from a
    summary, or pauses a match. It returns false on the home screen, and the app steps aside.
  - `ucPause()` / `ucResume()`: leaving the app pauses a match and puts the sound to sleep (`sfx.sleep`).
  - Share: the result card goes to Android's share sheet through `UCAndroid.shareImage` (a WebView has no
    `navigator.share`).
- **The Android app** (`apps/android`): one activity holding a full-screen WebView, portrait, kept awake, with the
  system bars hidden.
  - The game's web build ships inside the APK under `assets/www` and is served to the WebView as
    https://appassets.androidplatform.net/... (`MainActivity.Files`). It runs offline and keeps progress in
    localStorage. Requests to any other address get a 404.
  - The phone's font-size setting is ignored, so it can't push the HUD out of place.
  - `CardProvider` hands the share card to other apps.
  - Package `com.umpirescall.demo`, version 0.1.0-demo, Android 7 (API 24) or newer, targets API 34.
  - Permissions: vibration, and internet (only so the WebView loads the app-served https pages).
  - Icon: three stumps, bails flying, a red ball, on navy (adaptive icon plus a legacy one).
- **Build:** `bash tools/android/build_apk.sh`, about 16 s.
  - Tools: the web build, `aapt2`, `javac` and `d8`, `pack_apk.py`, `zipalign`, `apksigner`. No Gradle.
  - Already-compressed game files are stored uncompressed in the APK, so they read straight out of it.
  - It uses the Android SDK already on this PC (`D:/Android/sdk`: build-tools 35, platform 34) and JDK 17. Nothing was
    downloaded.
  - Output: `apps/android/build/umpires-call-demo.apk`, 28.3 MB.
- **Signing:** with a debug key made on the first build (`apps/android/demo-debug.keystore`, Android's conventional
  debug passwords). Fine for handing a demo round. The Play Store needs a release key, and a release-signed app can't
  install over this one.
- **Checked:** the phone layout and the back/pause hooks in the browser at 375 × 812, with no errors. The APK's manifest,
  alignment and signature (v2 and v3) were checked too.
- **Not checked yet:** the APK has not run on a phone or an emulator, since neither is connected to this PC. Remote
  debugging is on in this demo build, so `chrome://inspect` sees the WebView over USB.
- The Stack section's plan of a React Native shell still stands for the real app. This plain WebView shell is the quick
  route for the demo, and it hosts the same build.

### Milestone 9 as delivered (21 December 2026, waiting for approval)

The user's list of 21 December, with three answers: take the Level/XP bar and the coins off the top of the screen;
download the sounds; let the umpire's level follow the points, down as well as up.

- **Name and look.** The game is now Third Umpire. Its emblem is the TV umpire's screen in a gold frame, with the stumps
  broken, the bails flying and the ball past them (`src/phone/logo.ts`). The menu, the share card and the app icon use
  it. Text on screen is brighter and larger, and OUT / NOT OUT and the streak are bigger.
- **New decisions** (each one also a drill):
  - Front foot: no ball or fair, as a decision of its own, no longer folded into the LBW review.
  - Boundary catch: caught, or a heel on the rope for six.
  - Over the top: bouncing over the stumps, or clipping the bails.
  - Run-outs: direct hits from the ring as well as the keeper's take, with a replay of the throw. The labels ("striker's
    end") pop up briefly and go.
  - Backing up: a straight drive off the bowler's fingers onto the stumps, with the non-striker out of his ground.
  - **Wides down the leg side** (drill "Down the leg side"; also about 4 wides in 10 in "Wides" and in matches). These
    follow the ICC's leg-side trial in ODIs and T20Is, announced June 2025. The protected area's marker line, 30.48 cm
    (1 ft) from the middle stump, runs up to the popping crease and is now painted at both ends (`FIELD.legWideX`,
    `protectLen`). A ball crossing the popping crease between the leg stump and that line is not a wide; one wider
    is. As with the off side, the ball's inner edge is what counts.
    - The batter walks 30 cm across towards off before the ball, so it passes behind his legs. Measured clearance:
      20 to 46 cm.
    - The ball is never aimed into the leg stump: one that would clip it is aimed a little wider until it misses.
    - The review shows, from above, the line, the ball's ring and the gap, with "LEG-SIDE LINE: INSIDE / OUTSIDE".
    - Not confirmed: whether the trial has since become the standing rule. Under the older wording, any ball down the
      leg side that touches neither bat nor batter is a wide.
- **Difficulty:**
  - Easy: everyday cricket, with the odd close call.
  - Medium: close calls.
  - Difficult: millimetres in it, and the quicks bowl 155 km/h and more.
  - Time to call: 3.5, 3 and 2.6 s.
- **Screen.** The bowler's name, style and speed are gone. "FAST BOWLER", "OFF SPINNER" or "LEG BREAK" shows as he runs
  in. The Level/XP bar and the coins are gone from the top of the screen.
- **Umpire levels and points.**
  - Levels run from 1 to 100, with titles from Club umpire to Legend.
  - Points start at 1,000. Level L needs 1,000 + 50(L-1) + 2.5(L-1)² points, so level 100 needs 30,452.
  - A right call adds 10, 15 or 25 points (easy, medium, difficult). A wrong one takes off 15, 12 or 10. The level
    follows the points.
- **Hot Streak mode**, one life. When a streak is lost, the ground boos and the commentator has a go at the umpire. The
  player is then offered a Streak Saver, or a fresh start.
  - Boosts, bought with coins: Streak Saver, Extra Time (two more seconds a call for 10 balls) and Double Points (10
    balls).
  - Packs for real money are shown as a demo, and nothing is charged. Play Billing comes with the store listing.
- **Commentary.** A short spoken line on the delivery, then one on the call: "Excellent decision" when right, a jibe
  when wrong. It uses the Web Speech API in a browser, and the phone's TextToSpeech in the app (`UCAndroid.speak`).
  (Removed on 22 December at the user's request: see "The commentator's voice".)
- **Appeals and the umpire's signal:**
  - New clips, made in Blender (`tools/blender/ucb/appeal.py`; `anim_bowler.py`, `anim_spinner.py`,
    `anim_fielder.py`, `anim_keeper.py`, `anim_umpire.py`):
    - `appeal`: the bowler (pace and spin) checks his run, turns to the umpire, and goes up with both arms.
    - The keeper raises both gloves. As they part, the ball moves into one of them.
    - `appeal` / `appeal_one`: slips and ring fielders go up with both arms, or with a finger.
    - `notout`: the umpire shakes his head.
  - After the call, a TV close-up of the umpire, three-quarters on, with the camera side picked so nobody stands in
    the way. It shows the finger for out, the head shake for not out (also when time runs out), and the arms out for
    a wide.
  - Fixed: the batter's head turning full circle after an LBW appeal. The aim's frame flipped when he looked steeply
    down at the pad (`ucb/pose.py`, `aim_head`). The batter was baked again.
- **Sponsors:**
  - The perimeter LED boards are now 1.4 m tall (they were 0.9 m), with 7 m panels and bigger lettering.
  - "AVAILABLE FOR PROMOTION" is painted on the grass behind each wicket (`src/lib/banners.ts`, `ADS.ground`). The
    paint is anamorphic, like real outfield logos: from the main camera it stands up square, over the keeper's head
    and under the score bar. From the TV camera it reads as a trapezium. The bowler's-end one faces the cameras that
    look back up the pitch.
- **Hotspot** (was "Thermal imaging", renamed as the ICC calls it).
  - The mark is a small white speck where the ball touched: full white within 6 mm, gone by 1.7 cm. Before, it was a
    ring the size of the ball.
  - The speck sits on the bat's or pad's surface nearest the ball, found from the posed meshes' triangles. It costs
    10 to 30 ms when Hotspot comes on. A first version cast rays and took 0.8 s.
  - The ball is out of the picture.
  - On an LBW edge, the shot moves in closer.
- **Sounds:**
  - A new stumps sound: a recording the user sent, which they have permission to use (`docs/CREDITS.md`).
  - A huge cheer when a review says the umpire's call was right, big boos when it says wrong.
  - The user kept the cheer and the boos, the top picks of 15 candidates (below).
- **The Android app:**
  - Named Third Umpire, with the new icon.
  - Version 0.2.0-demo, code 2, so it installs over 0.1.0.
  - Speaks the commentary through the phone's TextToSpeech, with the `<queries>` entry Android 11 and later need
    (both gone since 22 December).
  - The build takes the version from the manifest; `VERSION_CODE` overrides it (`--replace-version`).
  - Output: `apps/android/build/third-umpire-demo.apk`, 28.7 MB.
- **Checked in the browser** (phone frame, 412 × 915), with no errors:
  - Every kind of decision staged and reviewed.
  - Appeals and signals.
  - Hotspot on a bat-first LBW and on a caught-behind nick.
  - The banners from the umpire's, the TV and the reverse views.
  - 30 of 30 leg-side wides staged, both hands, both verdicts, and the off side as before.
  - The APK's manifest, label, version, `<queries>`, sounds and icons.
- **Not done or not checked:**
  - The APK has not run on a phone (none connected), so the spoken commentary in the app is untested.
  - There is no direct-hit run-out at the bowler's end. The only run-out there is the backing-up deflection.

### Boos, cheers and the stumps (21 December 2026)

With the user's yes ("Yes, download them"), 19 more CC0 recordings came from Freesound as preview MP3s, with no
account needed. 15 candidates were cut from them the way the game's own clips are cut:
- boos: BO1 to BO5
- cheers: CH1 to CH4, with CH0 the game's own roar
- stumps: ST1 to ST5, where ST5 is a mix of three

They went to the user as spoken listening files (`docs/audio/choose_boo.mp3`, `choose_cheer.mp3`,
`choose_stumps.mp3`).

The user kept the top picks:
- BO1: 300 people booing, the Freesound team
- CH1: a stadium's roar at a goal, PARROT_
- ST1: wood sticks falling, crack and rattle, SuperSoundEater

`build_sounds.py` cuts them exactly as auditioned: `boo_0`, `cheer_0`, and a new `stumps_0`. The 16 recordings not
picked, and "wooden_rod_drop" (the stumps until then), were deleted. `art/src/audio/freesound/SOURCES.tsv` still lists
them all, with their pages.

Later that day the user sent a stumps sound of their own, "ball_hitting_stumps" (`art/src/audio/user/`), and it
replaced ST1, whose recording was deleted too.
- The file is 3 s long, but all of its sound is in the first 0.41 s: three faint knocks, the main crack at 0.25 s, then
  a second crack 0.1 s later that rings on.
- The game's clip starts at the main crack and keeps 0.2 s: the crack, the second crack and the ring. The knocks
  before the crack, about 20 dB down, are left out, so the crack lands as the ball hits. Chrome decodes it with the
  crack 4.5 ms in.
- The user listened to it (`docs/audio/stumps_new.mp3`: their file as sent, then the game's cut three times) and
  approved the cut.
- Its tags show FFmpeg converted it from a DASH stream, the format YouTube serves. The user confirmed they have
  permission to use it (21 December 2026).

### The commentator's voice (22 December 2026: recorded, then removed)

The user's list of 22 December asked for new lines on a wrong call (eight in English, fifteen in Urdu) "in proper
English and South Asian accent (male voice)", and to hear the voice first. The game spoke through the phone's own
text-to-speech, so the voice changed from phone to phone, and this PC has only American voices.
- With the user's yes, Kokoro (Apache 2.0) was downloaded to drive D (item 13 below). Its two Hindi male voices read
  English given South Asian pronunciations (`tools/voice/voice_demo.py`): retroflex t and d, a tapped r that is
  sounded, long e and o; "medium" adds th as a dental t or d, "strong" also merges v and w.
- The Urdu lines were put into proper English (W9 to W23; the Urdu is beside each in the script).
- Listening files, each line announced by its code: `docs/audio/voice_1_pick.mp3` (four voices: hm_omega and hm_psi,
  medium and strong), `voice_2_wrong_calls.mp3` (W1 to W30, L1 to L5, T1 to T2), `voice_3_right_calls.mp3` (R1 to R8,
  S1 to S2) and `voice_4_ball_commentary.mp3` (B1 to B46). Files 2 to 4 are in voice 1.
- The user picked voice 2 of file 1 ("file 1 use voice 2"): hm_psi, with the medium accent. The 93 lines were
  recorded in it (`tools/voice/build_voice.py`) and played in the game in place of the phone's voice.
- Later that day the user asked for the voice-overs to go entirely ("remove voice overs entirely"). The game now has
  no voice and no text-to-speech: the recorded lines, the Web Speech and TextToSpeech code, and the app's
  TextToSpeech bridge with its `<queries>` entry are gone. The lines, their list and their text are kept, unshipped,
  in `tools/voice/out/` (`docs/CREDITS.md`, "Removed: the commentator's voice"). Kokoro stays on drive D.

### The app's look: Clean, light and dark (21 December 2026)

The user found the look dull and asked for samples. Five were built on a sample page, with the fonts downloaded on the
user's yes: A Broadcast, B Floodlights, C Arcade, D Clean, E Heritage. The user chose **D Clean**, with a dark mode,
for the whole app.
- **Clean:** Poppins (500 to 800) for every word on screen, indigo as the accent, coloured icon tiles, rounded cards
  with soft shadows. Light: white cards on a pale page. Dark: navy cards on near-black.
- **Theme setting:** Settings, Look, Theme: Light, Dark or Auto. Auto is the default and follows the phone's light or
  dark mode, live.
  - On Android the page asks the app (`UCAndroid.nightMode()`), and the app tells the page when the phone switches
    (`onConfigurationChanged` calls `window.ucTheme()`). The activity is not restarted.
  - Older saves get Auto.
- **Colours** are CSS variables on `.screen` (light) and `.screen.dark` in `src/phone/phone.css`: the page, text,
  cards, accent, buttons, the match chips and the icon tints. Screenshots made in the app use the same.
- **In a match:** the chips (score, over, streak, DRS, the game's line) are white or dark glass with the theme. OUT and
  NOT OUT stay red and green in both.
- **Kept as they were:** the DRS review panels, the pitch map and the edge trace keep the TV broadcast look and Saira
  Condensed, as the user asked earlier that the review follow the ICC's TV layout. The kit lettering and the ground's
  advertising stay in Saira Condensed too.
- **The share card** is in Poppins.
- **Layout fixes on the way:**
  - The game's line on the match display ("Lives ♥♥♡ · 9 right") takes two lines rather than lose its end.
  - The streak chip is narrower, with STREAK under the number.
  - The FREE HIT or HAT-TRICK BALL tag sits under the score. While it shows, the bowler callout and the commentary sit
    under it; before, they overlapped.
  - The over's empty ball slots show on the light chip.
  - In a review, the ball's commentary goes as the panels come up. The word on the call sits between the panels and
    the final box, not on the panels.
  - The tracking numbers (speed, swing, deviation) hide when the final decision shows. Its box had half covered them.
  - The shop's POPULAR and BEST VALUE tags show again (an old rule for the match display hid them).
- **Deleted:** the sample fonts (Barlow, Barlow Condensed, Chakra Petch, Exo 2, Lilita One, Nunito, Playfair Display,
  Lato) and the sample stylesheet. Only Poppins was kept: `apps/preview/public/fonts/poppins/` with its `OFL.txt`, and
  a copy in `art/src/fonts/poppins/`.
- `looks.html` (dev only, not in the build) shows every screen in light and dark side by side, with sample progress.
  `?view=settings&mode=dark` shows one, for a screenshot.
- **Screenshots:** `docs/looks/clean_menus.jpg`, `clean_screens.jpg` and `clean_match.jpg`. The five samples are kept
  beside them (`A_broadcast.png` to `E_heritage.png`, all five in `looks_all.jpg`).

### The user's list of 22 December as delivered (waiting for approval)

The user pasted a list of their own feedback and heard the voice first (above), then said "ok now proceed with
everything". Later that day they asked for the voice to go entirely, for the words prompting the call to go, for just
the decision's box at the foot of the screen once the call is made, and for the umpire's signal on every call. Last,
they asked for a waving "available for promotion" banner in the crowd, and for the APK to wait.

- **Mobile view, checked in detail** at 375 × 812 and 360 × 640, light and dark: every menu screen, a match, its
  reviews and the pause sheet. Fixed:
  - A black band under the Shop on a phone. A tapped button's focus scrolled the screen 44 px, though it hid its
    overflow. `.screen` now clips (`overflow: clip`), which can't be scrolled.
  - A 16:9 phone showed the game shrunk to 70 %, with bars. The screen now takes the display's own shape: 412 px wide
    and 700 to 1,000 high (`fit()` in `src/phone/main.ts`). It fills the display and the type keeps its size.
  - The team picker's PLAY button fell below a 16:9 screen. It now stays in sight at the foot.
  - Left as they are: a few small tags (POPULAR, BEST VALUE and NEW at 10.5 px; STREAK at 8.5 px in How to umpire),
    and on a 16:9 phone the chips at the top cover the top of the grass banners.
- **Bugs:**
  - Hotspot is gone (below), and with it the missing bat, and the people and stands that vanished into a black screen.
  - Backing up: the bowler seemed to vanish when the camera closed in on his hand with the non-striker filling the
    frame behind. The camera now swings round until the non-striker is clear (`touchCam`).
- **The umpire's signals** (`tools/blender/anim_umpire.py`):
  - Out: the finger straight up, and on 1 out in 5 Billy Bowden's crooked finger (`out_bent`).
  - Not out: the head shake, every time.
  - Wide: both arms out. No-ball: one arm out.
  - Every call the player makes gets its signal, in run-outs and time attack too. With no call (the clock ran out), the
    head shake. There is none for a run-out, a wide or a no-ball left uncalled.
- **Rules:**
  - Difficult has no umpire's call. Any part of the ball in line is in line, any part clipping the stumps is hitting,
    and there is no 3 m rule (`drsRules` in `src/lib/delivery.ts`). Easy and medium keep umpire's call.
  - The no-ball line: the back of the front foot is now measured on the shoe as drawn (`frontHeel`). A fixed 7.5 cm
    behind the ankle had put the heel up to 1 cm further back than the shoe goes, so a foot wholly on the line was
    given fair.
  - No free hits. A no-ball is one run and the ball again.
  - The boundary catch is out of the game.
  - Equal shares of the googly, the leg break, the off break and pace, one ball in four each. Drills, the tutorial and
    the daily challenge still pick their own balls.
- **Appeals:** no HOWZAT! sign.
- **Reactions to a wrong call.** Once the decision has been up a moment, the picture cuts to the players, even when a
  review then overturns it. New clips: `tools/blender/ucb/react.py` with `anim_batter.py`, `anim_bowler.py`,
  `anim_spinner.py`, `anim_fielder.py` and `anim_keeper.py`.
  - Given out wrongly, the batter smashes his bat into the turf, slaps his helmet and stands hands on hips. The bat
    flies on by itself.
  - After a wrong not out, the bowler kicks the air, and the keeper and the slips fume at the umpire.
  - In a run-out, the runner rages when given out wrongly, and the keeper fumes at a wrong not out.
  - Missed wides and no-balls get no reaction.
- **Run-outs:**
  - The runner gets home in one of three ways, at random: sliding the bat in, a full-length dive, or a stumble and a
    fall with the bat shoved out. The margins are scaled for a dive or a fall, so it stays a close call.
  - The replay runs at an eighth of the speed (it was a quarter), and the throw at a third.
  - The crease camera pans with the runner through the replay, wide enough for his head and his bat. It then holds the
    stumps and the bat's toe on the frozen frame, however far short the bat is.
- **Wides:** only the two wide guidelines are painted, 0.89 m from the middle stump. The protected area's marker lines
  near the batter are gone. Leg-side wides are judged at the guideline too.
- **Hotspot replaced** by the edge check alone, labelled "EDGE DETECTION". The trade name UltraEdge is not used
  (`docs/CREDITS.md`). `src/lib/thermal.ts` is kept, unused.
- **Share button:** removed.
- **Banners in the grass behind the keeper:** professional "AVAILABLE FOR PROMOTION" panels, over two lines
  (`src/lib/banners.ts`).
- **Top of the screen:** no score, team names or reviews left. The over's balls stay, and the ball's details come up
  once it reaches the batter.
- **Teams:**
  - The batting and bowling teams are asked for at the start of every match, the last ones already picked. Drills and
    the tutorial don't ask. The teams hold for the match; Settings changes them in between.
  - The colours as the user listed them: Pakistan green, India blue, Australia yellow, England navy, New Zealand
    black, South Africa green and gold, Sri Lanka blue, Bangladesh dark green and red, West Indies maroon,
    Afghanistan blue.
  - The batting side's colours take the place of the indigo in buttons, bars, toggles and highlights. The bowling
    side's colours mark the ball just bowled.
  - The shirts carry numbers only. No players' names, scores or figures appear on screen.
- **The voice:** recorded, then removed at the user's request (above).
- **The call:** the words prompting it ("Make your call") are gone; the timer ring stays. Once the call is made, only
  its box (OUT or NOT OUT) shows at the foot of the screen.
- **A fans' banner in the crowd** (`src/lib/fanbanners.ts`; the user: "add a banner in audience saying available for
  promotion in a waving banner"):
  - A 5.2 × 1.5 m cloth with the grass panels' "AVAILABLE FOR PROMOTION", held up on two aluminium poles by fans in
    the front row.
  - It ripples, billows and rocks from side to side, harder when the crowd is on its feet.
  - Four at each ground, where the game's shots see them. The spots were found by projecting the stands into each shot:
    - under the big screen: the crowd cutaway, and the keeper and slips fuming
    - square of the striker's crease on the off side: the run-out crease camera, and the bowler's kick one way
    - behind the striker on the leg side: beside the batter given out wrongly
    - square leg: beside the bowler's kick the other way
  - Each needs the row's seats to run on a metre past both its ends, so none hangs off a stand in front of a building.
    At Lord's and Sharjah two of them sit a few degrees round.
  - After a wicket the crowd cutaway alternates. One time it closes in on the big screen as before, the next on the
    banner under it, on a long lens, with the crowd on its feet behind.
  - Checked at all four grounds, by day and under floodlights. Clip: `docs/shots/fan_banner.gif`; still:
    `fan_banner.jpg`.
- **The Android app:** version 0.3.0-demo, code 3, without the TextToSpeech bridge and its `<queries>` entry.
  - An APK was built and checked before the user asked for it to wait: `apps/android/build/third-umpire-demo.apk`,
    29.2 MB, signed, with no voice. It has everything above except the fans' banner, so it needs building again when
    the user says.
  - It is not in Downloads. The copy there is still the 21 December build.
- **Checked in the browser** (phone frame, and at 375 × 812 and 360 × 640), with no errors: each item above staged and
  watched, the run-out styles in both verdicts, and the reactions.
- **Not checked:** nothing has run on a phone yet (none connected).

### On GitHub, with an APK build started from the browser (22 December 2026)

The user asked for everything to go to their repo, https://github.com/Mhz963/Third-Umpire-Cricket-App (public), for
the APK to be made once it was pushed, and for a trigger in the browser.
- The project is now a git repository (branch `main`). The first commit holds 1,073 files, 603 MB, the largest 28 MB,
  so no large-file storage is needed. Commits use the account's name and its GitHub no-reply address.
- Left out (`.gitignore`), and still on this PC:
  - dependencies and build output
  - the voice model (Kokoro-82M, 354 MB: over GitHub's 100 MB file limit, and unused)
  - the signing key, `apps/android/demo-debug.keystore`
  - `docs/reference/`: pictures collected from elsewhere (broadcast frames, other games' renders), not ours to publish
- **The trigger:** `.github/workflows/build-apk.yml`, "Build APK". In the browser: Actions, Build APK, **Run
  workflow**. It also runs by itself on a push that changes the game or the app.
  - It builds on Ubuntu with Node 24, JDK 17 and the SDK's build-tools 35 and android-34, using the same
    `tools/android/build_apk.sh`. The script now runs on Linux too: the tools' `.exe` and `.bat` names only on
    Windows, and `python` or `python3`.
  - The APK goes to the release `demo-apk`, replaced at each build, so its link stays the same:
    https://github.com/Mhz963/Third-Umpire-Cricket-App/releases/download/demo-apk/third-umpire-demo.apk. Each run
    also keeps it as an artifact for 30 days.
  - Signing: with the repository secret `DEMO_KEYSTORE_B64` (the key file in base64), GitHub signs with the demo key,
    and a build installs over earlier ones. Without it, each build makes a key of its own, so an earlier install has
    to be removed first.
- The README now covers getting the APK, building it, what's where, and what's left out.
- The APK was also built here with the banner (`apps/android/build/third-umpire-demo.apk`, 29.2 MB, the demo key).
- The first build ran by itself on the push and passed in about 3½ minutes (run 1). The release `demo-apk` holds
  `third-umpire-demo.apk`, 29.2 MB, signed with a key made for that build, since the secret isn't set yet.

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
| 12 | Fonts for the look samples (21 December 2026, approved): Poppins, Barlow, Barlow Condensed, Chakra Petch, Exo 2, Lilita One, Nunito, Playfair Display, Lato; Latin woff2 files only. Poppins kept, the rest deleted | cdn.jsdelivr.net (Fontsource) | under 1 MB | OFL |
| 13 | The voice engine for the commentator (22 December 2026, approved): Kokoro-82M v1.0 (`kokoro-v1.0.onnx` 325.5 MB, `voices-v1.0.bin` 28.2 MB) in `art/src/voice/kokoro/`, and Python 3.12 parts (`kokoro-onnx` 0.6.1, `onnxruntime`, `phonemizer`, `espeakng-loader`) in `tools/voice/.venv` (149 MB). Sources and licences: `art/src/voice/SOURCE.md` | github.com/thewh1teagle/kokoro-onnx releases; PyPI | about 500 MB | Apache 2.0 (weights), MIT, GPL-3.0 (espeak-ng, a tool only) |

**Total: about 1.1 GB.** Nothing is purchased, and no account is needed.

Not needed now:
- **Mixamo clips:** you download these yourself with your Adobe sign-in, later.
- **KTX-Software `toktx`:** a fallback encoder, asked for separately only if `ktx2-encoder` fails.

### Recorded sounds (milestone 8)

All are CC0 (no credit needed) unless marked. Only short trimmed pieces ship, as MP3 (Ogg/Opus was the plan, but older
iPhones can't decode it in the browser). Items 19 and 20 were downloaded on 18 December 2026; item 19 is in the game
(item 20 was replaced by the sounds the user picked, below). Items 12 to 18 are **dropped**: the user found them too heavy (132 MB to download) and asked for
lightweight, simple sounds instead. What they were for is covered without them:
- crowd and wicket roar: Gregor Quendel's recordings (item 19)
- the "ooh", the groan, the bat, the pad and the bails: small CC0 recordings the user picked by ear (below)

A search for small replacements turned up nothing better that fits the licence rules: OpenGameArt has no stadium "ooh"
(only a single voice artist's mocking "oooh"); Google's old Assistant sound library allows use only inside Google
Assistant Actions; SoundBible has no "ooh", and some of its CC BY uploads have disputed origins; Uppbeat, ElevenLabs
and Pixabay have their own licences, not CC0 or CC BY.

| # | What for | File | Source | Size | Licence |
|---|---|---|---|---|---|
| 12 | Crowd at a T20 match (8:28) | "Cricket (Sport)" by OroborosNZ, AIFF | freesound.org/people/OroborosNZ/sounds/141250 | 85.5 MB | CC0 |
| 13 | Wicket roar | "Millerntor Stadium Crowd Reaction Goal 01" by itmightgetloud, WAV | freesound.org/people/itmightgetloud/sounds/829455 | 18.8 MB | CC0 |
| 14 | "Ooh" at a near miss | "Millerntor Stadium Crowd Reaction Chance Missed 01" by itmightgetloud, WAV | freesound.org/people/itmightgetloud/sounds/829452 | 16.9 MB | CC0 |
| 15 | Bat (willow on leather) | "Cricket ball bouncing on a bat" by GH0STY_XD, WAV | freesound.org/people/GH0STY_XD/sounds/594342 | 6.4 MB | CC0 |
| 16 | Bat crack | "Softball/Baseball Hit" by bowlingballout, WAV | freesound.org/people/bowlingballout/sounds/860786 | 0.97 MB | CC0 |
| 17 | Ball on pad | "hit - soft impact - ladle on padding" by chonkdonk, WAV | freesound.org/people/chonkdonk/sounds/619816 | 1.5 MB | CC0 |
| 18 | Bails falling | "Drum Stick Fall" by myfreesoundaccount1998, WAV | freesound.org/people/myfreesoundaccount1998/sounds/595720 | 2.4 MB | CC0 |
| 19 | Cheering, applause, crowd ambience (11 tracks) | `gregor_quendel_-_free_crowd_cheering_sounds_-_mp3.zip` by Gregor Quendel | opengameart.org/content/free-crowd-cheering-sounds | 19.6 MB | **CC BY 4.0** (credit) |
| 20 | Wood and soft impacts (130 sounds) | Kenney "Impact Sounds" pack | kenney.nl/assets/impact-sounds | 0.76 MB | CC0 |

- OpenGameArt and Kenney need no account. Freesound needs one for its original files, but not for its preview MP3s (what the game uses).

### Sound audition and the user's picks (18 December 2026)

The user asked for the best free sounds to be found and set up to listen to. 22 CC0 recordings from Freesound were
downloaded as Freesound's public preview MP3s (no account needed) and cut into 27 candidates. They played on a
listening page next to the game's own sounds. The app's Browser pane plays no sound, so they also went out as six
spoken listening files. The user picked:
- bat on ball: "Bat Hit 9 FF095" by martinimeniscus, a wooden bat
- ball on pad: "hit - soft impact - ladle on padding" by chonkdonk
- the keeper's gloves: no sound at all
- stumps and bails: "wooden_rod_drop" by loganzsound
- a near miss (new): an "oooh" from "Crowd Ooohs and Ahhhs in Excitement" by noah0189
- the groan at NOT OUT: "Group Groan 2" by CHallSmith

When the "oooh" plays (`nearMiss` in `src/phone/main.ts`):
- past the bat's edge by a whisker on a caught-behind shout, or beaten on a stumping chance: about two balls in three,
  an edge or not, so it gives nothing away (the nick is in the click)
- when the ball passes within 6 cm of the stumps on its way to the keeper

The bat and pad recordings are high-passed in the build (50 and 80 Hz). Their rumble, below what a speaker plays, had
set their peak. Levels are under milestone 8's checks above.

The listening page, its build script and files, and the 17 unused candidates were deleted.
`art/src/audio/freesound/SOURCES.tsv` still lists all 22, with their pages.

- Nothing found for the appeal ("howzat"), even under CC BY: it stays synthesised.
- Left out: a 14-minute tennis applause recording (234.6 MB), too large for what it adds.
