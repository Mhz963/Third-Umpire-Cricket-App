// Phone preview: the umpire's view in a portrait phone frame with the game's HUD and a live delivery.
import './phone.css';
import cssText from './phone.css?raw';
import * as THREE from 'three';
import GUI from 'three/examples/jsm/libs/lil-gui.module.min.js';
import { createMatchScene, LOOKS, type Look } from '../lib/scene';
import { loadPlayer, loadPlayers, disposePlayer, setPlayerOpacity, cullPlayers, type Player } from '../lib/player';
import { createFielding, type Fielding, type Figure } from '../lib/fielding';
import { createRunout, type Runout, type RunoutMeta } from '../lib/runout';
import { TEAMS, TEAM_BY_ID, whites, type Team } from '../lib/teams';
import { FIELD } from '../lib/field';
import { VIEWS, applyView } from '../lib/views';
import { createThermal, type HeatSpot } from '../lib/thermal';
import { applyStadiumShadow } from '../lib/shadow';
import { createBall, BALL_R } from '../lib/ball';
import {
  createDelivery, measureRig, flightAt, REB_DT, STUMP_HALF, BAIL_TOP, type Delivery, type Plan, type BowlerMeta, type BatterMeta,
  type RigGeometry, type Hand, type Shot,
} from '../lib/delivery';
import {
  ATTACK, CASES, PITCHES, VARIATION_NAME, stageShout, variationName,
  type Arm, type Bowler, type BowlerKind, type CaseId, type PitchId, type Staged, type Variation,
} from '../lib/bowling';
import { stageEdge, edgeRebound, lastScan, stageNick, carryTo, type EdgeKind, type EdgeSetup, type NickKind, type NickSetup } from '../lib/edge';
import { createSound } from '../lib/sound';
import {
  loadProfile, saveProfile, resetProfile, rankOf, record, checkBadges, today, type Profile, type Outcome,
} from '../lib/profile';
import { TIERS, careerMode, difficultyWeights, seeded, pickIncident, type ModeDef, type Incident } from './modes';
import { createMenu } from './menu';
import {
  newMatch, playOn, settleShout, startOver, oversText, overDots, scoreNote, chooseSide, conditions, pressure, figuresText,
  requiredRate, REVIEWS, type Match, type Format,
} from '../lib/match';
import { applyKit } from '../lib/kit';
import { createHawkEye } from '../lib/hawkeye';
import { createHud, type FinalView, type Tone } from './hud';

const SW = 412, SH = 915; // the screen in CSS px (a 20:9 phone)
const params = new URLSearchParams(location.search);
const state = {
  look: (params.get('light') ?? 'day') as Look,
  view: params.get('view') ?? 'umpire',
  /** lbw: every ball an LBW shout (umpire's view); runout: a run-out at the striker's end (square leg); mixed: both. */
  incident: params.get('incident') ?? 'lbw',
  runoutView: params.get('roview') ?? 'squareLeg',
  batting: params.get('bat') ?? 'IND',
  bowling: params.get('bowl') ?? 'AUS',
  hud: params.get('hud') !== '0',
  auto: params.get('auto') !== '0',
  slowmo: 1,
  /** Who bowls: 'auto' follows the match (spinners get more overs on a turner), or always pace / spin. */
  bowlerType: params.get('bowler') ?? 'auto',
  /** The pitch: 'auto' picks one per match. */
  pitch: params.get('pitch') ?? 'auto',
  /** The kind of LBW shout to stage ('auto': the generator's mix) and the delivery ('auto': the bowler's mix). */
  shout: params.get('shout') ?? 'auto',
  /** Bat and pad: 'auto' (about 1 in 8 shouts), 'none', or a kind of edge to stage every ball. */
  edge: params.get('edge') ?? 'auto',
  /** The batter's stroke: 'auto' or one of the clips. */
  shot: params.get('shot') ?? 'auto',
  /** Buzz the phone on the call and the decision. */
  vibrate: localStorage.getItem('uc.vibrate') !== '0',
  variation: params.get('ball') ?? 'auto',
  /** The striker's hand, the bowler's arm and the side of the wicket: 'auto' follows the match. */
  hand: params.get('hand') ?? 'auto',
  arm: params.get('arm') ?? 'auto',
  side: params.get('side') ?? 'auto',
};
/** ?demo=1: calls are made for you (after a short pause, so you can still tap first), and the first balls work
 *  through the DRS outcomes before going random. */
const DEMO = params.get('demo') === '1';
const DEMO_BALLS: { spec: BallSpec; call: 'out' | 'notout' }[] = [
  { spec: { case: 'plumb' }, call: 'out' },            // hitting: out, stands
  { spec: { case: 'pitchedOffOut' }, call: 'notout' }, // pitched outside off, hitting: overturned
  { spec: { case: 'ucWickets' }, call: 'notout' },     // clipping: umpire's call
  { spec: { case: 'outsideLeg' }, call: 'out' },       // pitched outside leg: overturned
];
let demoCall: 'out' | 'notout' | null = null;

// ---------------------------------------------------------------------------------------------- device frame
const device = document.getElementById('device')!;
const screen = document.getElementById('screen')!;
const loading = document.getElementById('loading')!;
const punch = document.createElement('i');
punch.className = 'punch';
screen.appendChild(punch);
/** How much the phone frame is scaled down to fit the window (the canvas is drawn at this size). */
let fitScale = 1;
let rendererReady = false;
function fit() {
  const w = SW + 26, h = SH + 26;
  fitScale = Math.min(1, (window.innerHeight - 28) / h, (window.innerWidth - 40) / w);
  device.style.transform = `scale(${fitScale})`;
}
window.addEventListener('resize', () => {
  fit();
  if (rendererReady && res.mode === 'auto') setRatio(Math.min(renderer.getPixelRatio(), maxRatio()));
});
fit();

// ---- resolution: as sharp as the screen shows it (capped at 2x), lowered while frames run long, as games do on a
// slow GPU or a hot phone. ?res=2|1.5|1|0.75 fixes it.
const res = { mode: params.get('res') ?? 'auto' };
const maxRatio = () => THREE.MathUtils.clamp(window.devicePixelRatio * fitScale, 0.75, 2);
const startRatio = () => (res.mode === 'auto' ? maxRatio() : Number(res.mode));

// ---------------------------------------------------------------------------------------------- scene
const ms = await createMatchScene(document.getElementById('gl')!, { look: state.look, pixelRatio: startRatio() });
const { stage, renderer, scene, crowd } = ms;
stage.setSize(SW, SH);
rendererReady = true;
function setRatio(r: number) {
  r = Math.round(r * 20) / 20;
  if (Math.abs(r - renderer.getPixelRatio()) < 0.01) return;
  renderer.setPixelRatio(r);
  stage.setSize(SW, SH);
}
/** Frame-time governor for res=auto: drop 15% when frames average over 1/28 s, climb back when under 1/50 s.
 *  Hidden tabs and one-off hitches (over 0.25 s) are ignored. */
const gov = { ema: 0, cool: 3 };
function govern(rawDt: number) {
  if (res.mode !== 'auto' || document.visibilityState !== 'visible' || rawDt > 0.25 || rawDt <= 0) return;
  gov.ema = gov.ema ? gov.ema * 0.92 + rawDt * 0.08 : rawDt;
  gov.cool -= rawDt;
  if (gov.cool > 0) return;
  const r = renderer.getPixelRatio(), max = maxRatio(), min = Math.max(0.7, max * 0.6);
  if (gov.ema > 1 / 28 && r > min + 0.01) {
    setRatio(Math.max(min, r * 0.85));
    gov.cool = 1.5;
  } else if (gov.ema < 1 / 50 && r < max - 0.01) {
    setRatio(Math.min(max, r * 1.1));
    gov.cool = 2;
  }
}
const camera = new THREE.PerspectiveCamera(25, SW / SH, 0.1, 2000);
const hud = createHud(screen);
hud.setVisible(state.hud);

/** Sound: made in the browser, unlocked by the first tap anywhere. */
const sfx = createSound();
window.addEventListener('pointerdown', () => { sfx.unlock(); sfx.crowd(0.3); }, { capture: true });
window.addEventListener('keydown', () => sfx.unlock(), { capture: true });
/** Buzz the phone (only once the player has touched the page: browsers refuse it before then). */
const vibrate = (p: number | number[]) => {
  if (state.vibrate && (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive) {
    navigator.vibrate?.(p);
  }
};

const json = (n: string) => fetch(`/assets/players/${n}.json`).then((r) => r.json());
const [bowlerJson, batterJson, keeperJson, fielderJson] = await Promise.all(['bowler', 'batter', 'keeper', 'fielder'].map(json));
/** The spinner's body and action (until it is built, spinners bowl with the quick's body and action). */
const spinnerJson = await fetch('/assets/players/spinner.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
const bowlerMeta = bowlerJson.clips.bowl as BowlerMeta;
const batterMeta = batterJson.clips.defence as BatterMeta;
/** Each stroke's clip data (the defence's stands in for one the batter file doesn't have yet). */
const SHOTS: Shot[] = ['defence', 'leave', 'back', 'lunge'];
const shotMeta = Object.fromEntries(SHOTS.map((k) => [k, (batterJson.clips[k] ?? batterMeta) as BatterMeta])) as Record<Shot, BatterMeta>;
const hasShot = (k: Shot) => !!batterJson.clips[k];
const RUNOUT_META: RunoutMeta = {
  slide: batterJson.clips.slide, runSpeed: batterJson.clips.run.speed,
  stump: keeperJson.clips.stump, throw: fielderJson.clips.throw,
};

const BATTERS = [{ surname: 'Sharma', number: 45 }, { surname: 'Verma', number: 18 }];

/** The bowler of this ball: the quick (bowler.glb) or the spinner (spinner.glb), with the bowling side's names. */
let bowler: Player | null = null;
const bowlers: Record<BowlerKind, Player | null> = { pace: null, spin: null };
const bowlMeta: Record<BowlerKind, BowlerMeta> = { pace: bowlerJson.clips.bowl, spin: (spinnerJson ?? bowlerJson).clips.bowl };
/** Where each bowler lets go and where the batter's pad meets the ball, measured off the posed rigs. */
const rigs: Partial<Record<BowlerKind, Partial<Record<Shot, RigGeometry>>>> = {};
let batter: Player | null = null;
let nonStriker: Player | null = null;
let fielding: Fielding | null = null;
/** What this ball is: an LBW shout (bowler's-end view) or a run-out at the striker's end (square-leg view). */
let current: Incident = 'lbw';
let runout: Runout | null = null;
const ball = createBall();
scene.add(ball.group);
const hawk = createHawkEye();
const thermal = createThermal(scene);
scene.add(hawk.group);

function prepPlayer(p: Player) {
  p.root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.frustumCulled = false; // root motion lives in the bones; the bind-pose bounds would cull them wrongly
    }
  });
  applyStadiumShadow(p.root);
  scene.add(p.root);
}

/** The kits loaded are Test whites (a Test match), else coloured clothing. */
let testKit = false;
const kitOf = (id: string) => (testKit ? whites(TEAM_BY_ID[id]) : TEAM_BY_ID[id]);

let loadSeq = 0;
/** Load everyone in the picked kits: bowler, both batters, the fielding side and the umpires. Returns false if a
 *  newer pick overtook this one. */
async function loadTeams() {
  const seq = ++loadSeq;
  const bat = TEAM_BY_ID[state.batting], bowl = TEAM_BY_ID[state.bowling];
  const batKit = kitOf(state.batting), bowlKit = kitOf(state.bowling);
  const quick = ATTACK.find((b) => b.kind === 'pace')!, slow = ATTACK.find((b) => b.kind === 'spin')!;
  const [b1, s1, [b2, b3], f] = await Promise.all([
    loadPlayer(renderer, 'bowler', bowlKit, kitName(quick), 'bowl'),
    spinnerJson ? loadPlayer(renderer, 'spinner', bowlKit, kitName(slow), 'bowl') : Promise.resolve(null),
    loadPlayers(renderer, 'batter', batKit, BATTERS, 'stance'),
    createFielding(renderer, scene, bowlKit),
  ]);
  if (seq !== loadSeq) {
    for (const p of [b1, s1, b2, b3]) if (p) disposePlayer(p);
    f.dispose();
    return false;
  }
  runout?.reset();
  runout = null;
  fielding?.dispose();
  for (const p of [bowlers.pace, bowlers.spin, batter, nonStriker]) if (p) disposePlayer(p);
  bowlers.pace = b1;
  bowlers.spin = s1;
  batter = b2;
  nonStriker = b3;
  fielding = f;
  fielding.setUmpireOutfit(testKit);
  fielding.setNonStriker(nonStriker);
  for (const b of [b1, s1]) {
    if (!b) continue;
    b.root.rotation.y = Math.PI;                  // the clip runs towards -Y in Blender = +Z here; turn it to face the batter
    b.root.position.set(0, 0, 8.95);              // front ankle lands 11 cm behind the popping crease
    b.root.userData.kit = '';
    prepPlayer(b);
  }
  batter.root.rotation.y = -Math.PI / 2;          // left shoulder (+X in the GLB) towards the bowler (+Z)
  batter.root.position.set(0.22, 0, BATTER_Z);
  prepPlayer(batter);
  const measure = (b: Player, m: BowlerMeta) =>
    Object.fromEntries(SHOTS.filter(hasShot).map((k) => [k, measureRig(b, batter!, m, shotMeta[k], 'bowl', k)]));
  rigs.pace = measure(b1, bowlMeta.pace);
  if (s1) rigs.spin = measure(s1, bowlMeta.spin);
  bowler = b1;
  if (s1) s1.root.visible = false;
  hud.setTeams(bat, bowl);
  return true;
}
/** The batter's guard: just behind the popping crease. */
const BATTER_Z = -FIELD.poppingZ - 0.05;
function kitName(b: Bowler) {
  return { surname: b.name.split(' ').pop()!, number: b.number };
}
/** Bring on this ball's bowler: the right body for pace or spin (mirrored for a left-armer), his name and number
 *  on the back. */
function bringOn(b: Bowler): Player {
  const body = bowlers[b.kind] ?? bowlers.pace!;
  for (const p of [bowlers.pace, bowlers.spin]) if (p && p !== body) p.root.visible = false;
  body.root.visible = true;
  body.root.rotation.y = Math.PI;
  setMirrored(body.root, b.arm === 'L');
  const kit = kitOf(state.bowling);
  const key = `${kit.id}:${b.name}`;
  if (body.root.userData.kit !== key) {
    applyKit(body.root, kit, kitName(b), b.arm === 'L');
    body.root.userData.kit = key;
  }
  return body;
}
/** Mirror a body across the pitch (world X) for a left-hander or a left-armer, whichever way it is turned. */
function setMirrored(root: THREE.Object3D, on: boolean) {
  const alongX = Math.abs(Math.sin(root.rotation.y)) < 0.5; // facing up or down the pitch: its local X is world X
  root.scale.set(on && alongX ? -1 : 1, 1, on && !alongX ? -1 : 1);
}
/** Where the ball leaves this bowler's hand and meets this batter's pad: the right-handed rigs, mirrored. */
function rigFor(kind: BowlerKind, arm: Arm, hand: Hand, shot: Shot): RigGeometry {
  const set = rigs[kind] ?? rigs.pace!;
  const r = set[shot] ?? set.defence!;
  const a = arm === 'L' ? -1 : 1;
  return {
    release: r.release.clone().setX(r.release.x * a),
    pad: r.pad.clone().setX(r.pad.x * hand),
    shin: r.shin.clone().setX(r.shin.x * hand),
    heel: r.heel.clone().setX(r.heel.x * a),
  };
}
/** The bowler's root along the pitch: his front ankle lands 11 cm behind the popping crease. */
const BOWLER_Z = 8.95;
/** Where this ball's front foot lands: 1 in 16 a no-ball (the heel on or over the popping crease, up to 6 cm), 1 in
 *  7 a close one (within 5 cm behind it: the TV umpire checks it), otherwise well behind. `shift` moves the bowler
 *  (and his release) along the pitch from his usual mark. */
interface FrontFoot { heelZ: number; shift: number; noBall: boolean; close: boolean }
function frontFoot(rig: RigGeometry, noBallChance = 1 / 16): FrontFoot {
  const r = Math.random(), u = (a: number, b: number) => a + (b - a) * Math.random();
  const heelZ = r < noBallChance ? FIELD.poppingZ - u(0.003, 0.06)
    : r < noBallChance + 0.14 ? FIELD.poppingZ + u(0.004, 0.05)
    : FIELD.poppingZ + u(0.07, 0.24);
  return { heelZ, shift: heelZ - rig.heel.z, noBall: heelZ <= FIELD.poppingZ, close: heelZ <= FIELD.poppingZ + 0.06 };
}
/** The two at the crease in their own kits: the striker at the batting end, the other backing up at the bowler's
 *  end. A body keeps the batter it is dressed as, so a change of strike swaps them over instead of re-kitting. */
function dressBatters(hand: Hand) {
  const [s, n] = match.batters;
  const pair = [batter!, nonStriker!];
  let a = pair.find((p) => p.root.userData.who === s.name);
  let b = pair.find((p) => p !== a && p.root.userData.who === n.name);
  a ??= pair.find((p) => p !== b)!;
  b ??= pair.find((p) => p !== a)!;
  batter = a;
  nonStriker = b;
  fielding!.setNonStriker(b);
  kitBatter(b, n.name, n.number, n.hand);
  a.root.rotation.y = -Math.PI / 2;
  kitBatter(a, s.name, s.number, hand);
}
function kitBatter(p: Player, name: string, number: number, hand: Hand) {
  setMirrored(p.root, hand === -1);
  const kit = kitOf(state.batting);
  const key = `${kit.id}:${name}:${hand}`;
  if (p.root.userData.kit === key) return;
  applyKit(p.root, kit, { surname: name, number }, hand === -1);
  p.root.userData.kit = key;
  p.root.userData.who = name;
}
await loadTeams();

// ---------------------------------------------------------------------------------------------- camera
/** The umpire's place for the ball: at the bowler's end (lbw, caught behind, a wide), at square leg for what happens at
 *  the striker's crease (a run-out, a stumping). */
const atSquareLeg = () => current === 'runout' || current === 'stumping';
const viewNow = () => (atSquareLeg() ? state.runoutView : state.view);
let shownView = state.view;
function setView(v: string) {
  shownView = v;
  applyView(camera, VIEWS[v] ?? VIEWS.umpire, true);
}
setView(viewNow());
/** The umpire whose eyes the camera is: hidden, as you don't see yourself. */
function standIns(): (Figure | null)[] {
  if (!fielding || mode === 'review') return [];
  if (shownView === 'umpire' || shownView === 'umpireEye') return [fielding.umpireBowlerEnd];
  if (shownView === 'squareLeg') return [fielding.umpireSquareLeg];
  return [];
}

// ---------------------------------------------------------------------------------------------- game loop
// idle (next ball staged, bowler at the top of the run-up) -> delivery -> decide (timer) -> review (DRS ball tracking
// judges the call) -> idle
type Mode = 'idle' | 'delivery' | 'decide' | 'review' | 'replay';
let mode: Mode = 'idle';
let delivery: Delivery | null = null;
let t = 0;               // delivery time
let modeT = 0;           // time in the current mode
let appealed = false;
let speedShown = false;
let ballNo = 0;
let streak = 0;
/** The umpire has 3 seconds from the appeal (less as they rise, or as the mode says); no call in time is not out,
 *  and the ball is wasted (no XP, streak lost). */
let DECIDE_SECS = 3;
/** The replay: a half-speed look at the bounce and the impact (about a second) that runs on the same clock. */
const REPLAY_SPEED = 0.5;
let replayEnd = 0;
hud.setStreak(streak);

// ---- the match: score, overs, bowlers and the pitch; a new one (new pitch) when an innings ends
const pickPitch = () => (state.pitch === 'auto' ? undefined : (state.pitch as PitchId));
const pickKind = () => (state.bowlerType === 'auto' ? undefined : (state.bowlerType as BowlerKind));
let match: Match = newMatch(Math.random, { pitch: pickPitch(), kind: pickKind() });
let matchNew = true;   // announce it on the next ball
let overNew = false;
function showScore(live = true) {
  hud.setScore(match.runs, match.wkts, oversText(match), scoreNote(match, TEAM_BY_ID[state.bowling].short));
  hud.setOver(overDots(match, live));
  showReviews();
  if (live) ms.bigScreen.promo();
}
/** Each side's reviews left this innings on the DRS chip (none in club cricket). */
function showReviews() {
  if (session?.def.reviews === false) { hud.setReviews(null); return; }
  const max = REVIEWS[match.format];
  hud.setReviews([
    { team: TEAM_BY_ID[state.batting].short, left: match.reviews.batting, max },
    { team: TEAM_BY_ID[state.bowling].short, left: match.reviews.bowling, max },
  ]);
}
/** The broadcast strip before the ball: a new bowler's figures, else the batters and the state of the game. */
function showLower(newBowler: boolean) {
  const m = match, b = m.bowler;
  if (newBowler) {
    const f = m.figures[b.name];
    const econ = f && f.balls ? ` · econ ${((f.runs * 6) / f.balls).toFixed(2)}` : '';
    hud.setLower([`${b.name} · ${figuresText(f)}`, `${b.style}${econ}`], TEAM_BY_ID[state.bowling].accent);
    return;
  }
  const [s1, s2] = m.batters;
  const bat = (x: typeof s1) => `${x.name} ${x.runs}* (${x.balls})`;
  const rr = requiredRate(m);
  const need = m.target !== null && m.format !== 'Test' ? `need ${Math.max(0, m.target - m.runs)} off ${m.maxOvers * 6 - m.balls}` : null;
  const crr = m.balls ? `run rate ${((m.runs * 6) / m.balls).toFixed(2)}` : null;
  const second = [`partnership ${m.partnership.runs} (${m.partnership.balls})`, need, rr != null ? `req ${rr.toFixed(2)}` : crr].filter(Boolean).join(' · ');
  hud.setLower([`${bat(s1)}  ·  ${bat(s2)}`, second], TEAM_BY_ID[state.batting].accent);
}
function dressPitch() {
  ms.ground.setPitch(match.pitch.look);
}
dressPitch();
/** What the format changes: a Test in whites with the red ball, white sight screens and the umpires in suits;
 *  white-ball cricket in coloured kits, black sight screens. */
function dressMatch() {
  const test = match.format === 'Test';
  ball.setColour(test ? 'red' : 'white');
  ms.stadium.setSightScreens(test);
  if (test === testKit) return;
  testKit = test;
  fielding?.setKit(kitOf(state.bowling));
  fielding?.setUmpireOutfit(test);
  // the bowlers and batters change on their next ball (their kit keys name the kit)
  for (const p of [bowlers.pace, bowlers.spin, batter, nonStriker]) if (p) p.root.userData.kit = '';
}
dressMatch();

// ---- the player: their profile (rank, coins, stats, badges, settings) and the game being played
let profile: Profile = loadProfile();
const save = () => saveProfile(profile);
/** The format a game is played in: the Test match is a Test; quick matches follow the setting (T20 or ODI at
 *  random, or one of them, or Tests); other modes are white-ball cricket. */
function formatFor(def?: ModeDef | null): Format | undefined {
  if (def?.id === 'test') return 'Test';
  if (!def || def.id === 'quick') {
    const f = profile.settings.format ?? 'mixed';
    return f === 'mixed' ? undefined : f;
  }
  return undefined;
}
function showRank() {
  const r = rankOf(profile.xp);
  hud.setXp(r.level, r.name, r.frac, profile.xp);
  hud.setCoins(profile.coins);
}
function applyPrefs() {
  sfx.setVolume(profile.settings.volume);
  state.vibrate = profile.settings.vibrate;
  hud.setPrefs({ colourBlind: profile.settings.colourBlind, leftHanded: profile.settings.leftHanded });
}
const GROUND_LOOK: Record<string, Look> = { day: 'day', overcast: 'overcast', dusk: 'late', night: 'night', club: 'day' };
/** The day's weather and light: the ground picked in the shop, clouded over when the match is overcast (the ball
 *  swings more: the generator reads the same flag). The Overcast ground always is; golden hour and the floodlights
 *  are clear. The daily challenge keeps its own seeded weather, so everyone gets the same balls. */
function dressGround() {
  const g = profile.ground;
  if (session?.def.seed == null) {
    if (g === 'overcast') match.overcast = true;
    else if (g === 'dusk' || g === 'night') match.overcast = false;
  }
  const look: Look = match.overcast ? 'overcast' : GROUND_LOOK[g] ?? 'day';
  if (look !== ms.look && (LOOKS as string[]).includes(look)) {
    state.look = look;
    void ms.setLighting(look);
  }
}
function applyGround(_id: string) {
  dressGround();
}
showRank();
applyPrefs();

/** One game: a mode and how it is going. */
interface Session {
  def: ModeDef;
  i: number;
  right: number;
  wrong: number;
  lives: number;
  timeLeft: number;
  xp: number;
  coins: number;
  points: number;
  badges: import('../lib/profile').Badge[];
  rnd: (() => number) | null;
  over: boolean;
  /** Seconds left on the call clock when the call was made (for the daily's speed bonus). */
  callLeft: number;
  rankAtStart: number;
  /** The daily challenge: the conditions frozen at the start, so the same balls come out whatever the score does. */
  cond: ReturnType<typeof conditions> | null;
}
let session: Session | null = null;
dressGround(); // the ground the player last picked, and this match's weather
showScore();
/** The rank's difficulty, 0..1 (or the settings' easy / hard). */
function difficulty() {
  if (session?.def.difficulty != null) return session.def.difficulty;
  const s = profile.settings.difficulty;
  if (s === 'easy') return 0;
  if (s === 'hard') return 1;
  return Math.min(1, rankOf(profile.xp).index / 7);
}
function decideSecs() {
  if (session?.def.decide) return session.def.decide;
  const s = profile.settings.difficulty;
  if (s === 'easy') return 3.5;
  if (s === 'hard') return 2.2;
  return [3, 3, 3, 2.8, 2.6, 2.5, 2.4, 2.2, 2][rankOf(profile.xp).index] ?? 2;
}
/** Run a staging step on the session's seeded stream (the daily challenge), or as usual. */
function seededRun<T>(fn: () => T): T {
  const r = session?.rnd;
  if (!r) return fn();
  const keep = Math.random;
  Math.random = r;
  try { return fn(); } finally { Math.random = keep; }
}
/** The game's line on the XP chip: short enough to sit beside the XP total. */
function modeLine() {
  if (!session) return null;
  const s = session, d = s.def;
  if (d.seconds) {
    const left = Math.max(0, Math.ceil(s.timeLeft));
    return `Time ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} · ${s.right} right`;
  }
  if (d.lives) return `Lives ${'♥'.repeat(Math.max(0, s.lives))}${'♡'.repeat(Math.max(0, d.lives - s.lives))} · ${s.right} right`;
  if (d.id === 'test') return `Test day ${Math.min(5, d.day!(Math.min(s.i, (d.balls ?? 1) - 1)))} · ball ${Math.min(s.i + 1, d.balls!)}/${d.balls}`;
  const short = d.id === 'career' ? TIERS[d.tier ?? 0].name.replace('cricket', '').trim() : d.id === 'daily' ? 'Daily' : d.id === 'tutorial' ? 'Tutorial' : d.name;
  if (d.balls) return `${short} · ball ${Math.min(s.i + 1, d.balls)}/${d.balls}`;
  return null;
}

/** The menus: on by default (?menu=0 drops straight into endless play, as before). */
const MENU = params.get('menu') !== '0' && !DEMO;
const menu = createMenu(screen, () => profile, {
  start: (m) => startSession(m),
  resume: () => { paused = false; },
  quit: () => quitSession(),
  settings: () => applyPrefs(),
  ground: (id) => applyGround(id),
  save,
  reset: () => {
    profile = resetProfile();
    showRank();
    applyPrefs();
  },
});
hud.onMenu(() => {
  if (menu.open) return;
  paused = true;
  menu.pause();
});
/** Leave the game for the menu: the ball in play is dropped and a fresh one staged behind the menu. */
function quitSession() {
  session = null;
  state.auto = false;
  hud.setMode(null);
  hud.el.classList.remove('noreplay');
  HOLD_SECS = 3.5;
  paused = false;
  prepare();
  menu.home();
}
let staged: Staged | null = null;
/** This ball's front foot, and whether it is a free hit (the ball after a no-ball, in white-ball cricket). */
let foot: FrontFoot = { heelZ: 9, shift: 0, noBall: false, close: false };
let freeHit = false;
/** This ball's inside edge (or near miss), if any. */
let edge: EdgeSetup | null = null;
/** The batter's stroke at this ball. */
let current_shot: Shot = 'defence';
/** A pressure ball (hat-trick ball, a batter in the nineties, the last over): bonus XP for getting it right. */
let pressureNow: string | null = null;

/** Stage the next ball: what kind of shout, which delivery, who bowls it; pose everyone at the start of the run-up. */
interface BallSpec {
  /** LBW: the kind of shout to stage, the delivery, pace or spin, the pitch (otherwise the GUI's or the match's). */
  case?: CaseId;
  variation?: Variation;
  kind?: BowlerKind;
  pitch?: PitchId;
  /** Run-outs: the bat is grounded this long after (+, out) or before (-, not out) the bails come off. */
  margin?: number;
  incident?: Incident;
  /** Caught behind: an edge, a clean miss, or a miss with a noise (the bat brushing the pad) as it goes by. */
  nick?: NickKind;
  /** Stumping: the keeper's pause between the take and the bails (s); where the back foot comes down, from the
   *  popping crease (m; negative is behind it, in); 'stays': he never leaves his ground. */
  pause?: number;
  crease?: number;
  stays?: boolean;
  /** Wide: how far the ball's inner edge passes outside (+) or inside (-) the guideline (m). */
  wideBy?: number;
  /** Behind the stumps: staged again after a miss (then it falls back to an lbw shout). */
  tries?: number;
  /** LBW: the striker's hand, the bowler's arm, round the wicket (otherwise the GUI's or the match's). */
  hand?: Hand;
  arm?: Arm;
  round?: boolean;
  /** LBW: force a front-foot no-ball (true) or a fair delivery (false); otherwise 1 in 16. */
  noBall?: boolean;
  /** LBW: the bat in it (bat first, pad first, a near miss) or not (null); otherwise about 1 in 8. */
  edge?: EdgeKind | null;
  /** LBW: the batter's stroke; otherwise forward defence mostly, now and then a leave or the back foot. */
  shot?: Shot;
  /** Who bowls, by name (the daily challenge). */
  bowler?: string;
}
/** The field after a delivery: walked in and set (run-outs pose the rest of the field from this). */
const FIELD_SET = { tRelease: -20, speedKmh: 140 };
/** Pose everything for time `time` of the current ball (delivery or run-out). */
function pose(time: number, cam?: THREE.Camera) {
  if (runout) {
    fielding!.setTime(time, FIELD_SET);
    runout.setTime(time);
    return null;
  }
  const d = delivery!;
  const ph = d.setTime(time, cam);
  const b = behind;
  fielding?.setTime(time, keeperClock(d, b));
  if (b) {
    // in the keeper's gloves from the take; a stumping's bails come off as the gloves go into them
    if (time >= b.tTake) {
      ball.set(glovesNow(gC));
      ball.trail(null);
    }
    if (b.tHit !== null) {
      const hit = time >= b.tHit;
      wicketAtBat().knock(hit ? { x: b.keeper.x, y: 0.69, vel: KNOCK_VEL } : null, time - b.tHit);
      setBailsLit(hit);
    }
  }
  return ph;
}

/** Move the match on to the next ball: a new match if the innings is over, the balls bowled in between. */
function nextBall() {
  if (match.result) {
    match = newMatch(Math.random, {
      pitch: pickPitch(), kind: pickKind(), night: profile.ground === 'night' && session?.def.seed == null,
      format: formatFor(session?.def), day: session?.def.id === 'test' ? 1 : undefined,
    });
    matchNew = true;
    dressPitch();
    dressGround();
    dressMatch();
    return;
  }
  startOver(match);
  if (playOn(match)) overNew = true;
  if (match.result) nextBall();
}

/** The last ball's decision has gone into the score: the next prepare() moves the match on. */
let settled = false;

function prepare(spec: BallSpec = {}) {
  seededRun(() => prepareBall(spec));
}
/** The next ball of the game being played: its mode's ball, a tip first if it has one. */
function prepareNext() {
  const s = session;
  if (!s) { prepare(); return; }
  const b = s.def.ball?.(s.i) ?? {};
  const spec: BallSpec = { ...(b as BallSpec) };
  // a match's mix of decisions (lbw shouts mostly; run-outs, catches behind, stumpings and wides now and then)
  if (!b.incident) spec.incident = s.def.runouts ? pickIncident(seededRun(() => Math.random()), s.def.id === 'test') : 'lbw';
  if (s.def.day) match.day = Math.min(5, s.def.day(s.i));
  // the daily challenge: each ball drawn from its own seeded stream, so ball i is the same for everyone
  if (s.def.seed != null) s.rnd = seeded(s.def.seed + s.i * 7919);
  prepare(spec);
  // a shout the mode asks for by name that this match-up can't give (say, struck outside off from round the
  // wicket): over the wicket, then the other kind of bowler
  for (let k = 0; k < 2 && spec.case && current === 'lbw' && staged?.case !== spec.case; k++) {
    prepare({ ...spec, round: false, ...(k === 1 ? { kind: spec.kind === 'spin' ? 'pace' : 'spin' } : {}) });
  }
  hud.setMode(modeLine());
  const tip = s.def.tip?.(s.i);
  if (tip) {
    paused = true;
    menu.tip(tip, () => { paused = false; });
  }
}
function prepareBall(spec: BallSpec = {}) {
  if (!bowler || !batter || !fielding) return;
  if (settled) {
    settled = false;
    nextBall();
  }
  demoCall = null;
  runout?.reset();
  runout = null;
  ms.wickets.find((w) => w.root.name === 'wicket_batter')?.knock(null);
  setBailsLit(false, true);
  fielding.resetPlacement();
  behind = null;
  hud.setCallWords(null);
  current = spec.incident
    ?? (state.incident === 'mixed' ? pickIncident(Math.random(), match.format === 'Test') : (state.incident as Incident));
  // a free hit can't be out caught or stumped: the next shout is an lbw (or a wide)
  if ((current === 'caught' || current === 'stumping') && match.freeHit) current = 'lbw';
  if (current === 'runout') {
    prepareRunout(spec);
    return;
  }
  const lbw = current === 'lbw';
  if (DEMO && !spec.case) {
    const scripted = DEMO_BALLS[ballNo];
    if (scripted) {
      spec = { ...scripted.spec, ...spec };
      demoCall = scripted.call;
    }
  }
  if (spec.pitch && spec.pitch !== match.pitch.id) {
    match.pitch = PITCHES[spec.pitch];
    dressPitch();
  }
  // who bowls: the spec's or the GUI's picks (a delivery picked brings on a bowler who bowls it, an off-break the
  // off-spinner), else the match's bowler
  // behind the stumps: caught behind and wides to the quicks (the keeper back), stumpings to the spinners (up)
  const kindWant = current === 'stumping' ? 'spin' : current === 'caught' || current === 'wide' ? 'pace' : spec.kind ?? pickKind();
  const armWant = spec.arm ?? (state.arm === 'auto' ? undefined : (state.arm as Arm));
  const variation = spec.variation ?? (state.variation === 'auto' ? undefined : (state.variation as Variation));
  const named = spec.bowler ? ATTACK.find((b) => b.name === spec.bowler) : undefined;
  if (named && named !== match.bowler) {
    match.bowler = named;
    chooseSide(match);
  }
  const fits = (b: Bowler, withBall = true) =>
    (!kindWant || b.kind === kindWant) && (!armWant || b.arm === armWant) && (!withBall || !variation || !!b.mix[variation]);
  if (!fits(match.bowler)) {
    let pool = ATTACK.filter((b) => fits(b));
    if (!pool.length) pool = ATTACK.filter((b) => fits(b, false));
    if (pool.length && !pool.includes(match.bowler)) {
      match.bowler = pool[Math.floor(Math.random() * pool.length)];
      chooseSide(match);
    }
  }
  const bw = match.bowler;
  // who faces: the match's striker (the GUI can force a hand), over or round the wicket as the bowler chooses
  const hand: Hand = current === 'stumping' ? 1 // (the keeper's stumping is right-handed for now)
    : spec.hand ?? (state.hand === 'auto' ? match.batters[0].hand : state.hand === 'L' ? -1 : 1);
  const round = spec.round ?? (state.side === 'auto' ? match.round : state.side === 'round');
  dressBatters(hand);
  bowler = bringOn(bw);
  batter.root.visible = true;
  fielding.setField(bw.kind, hand);
  fielding.setRunSide((bw.arm === 'R') !== round ? -1 : 1);
  const kind: BowlerKind = bowlers[bw.kind] ? bw.kind : 'pace';
  // the stroke: forward defence mostly; a leave (no shot offered) or the back foot now and then
  const r0 = Math.random();
  const shotWant = current === 'caught' ? 'defence' : current === 'wide' ? 'leave'
    : current === 'stumping' ? (spec.stays ? 'defence' : 'lunge')
    : (spec.shot ?? (state.shot !== 'auto' ? (state.shot as Shot)
      : r0 < 0.12 ? 'leave' : r0 < 0.27 ? 'back' : 'defence'));
  const shot: Shot = hasShot(shotWant) ? shotWant : 'defence';
  // the front foot (a no-ball moves the bowler, and his release, up the pitch), then the generator: the kind of
  // shout, and a delivery that produces it
  const rig = rigFor(kind, bw.arm, hand, shot);
  foot = frontFoot(rig, current === 'wide' ? 0 : spec.noBall === undefined ? 1 / 16 : spec.noBall ? 1 : 0);
  rig.release.z += foot.shift;
  freeHit = match.freeHit;
  // an inside edge is worth checking when the ball would otherwise have been out: mostly stage those
  const edgeWant: EdgeKind | null = !lbw ? null : spec.edge !== undefined ? spec.edge
    : state.edge !== 'auto' ? (state.edge === 'none' ? null : (state.edge as EdgeKind))
    : Math.random() < 0.13 ? (['bat', 'bat', 'pad', 'miss'] as const)[Math.floor(Math.random() * 4)] : null;
  // (behind the stumps: a line that goes on past off stump)
  const want = !lbw ? 'missingOff' as CaseId
    : spec.case ?? (state.shout === 'auto' ? (edgeWant && Math.random() < 0.7 ? 'plumb' : undefined) : (state.shout as CaseId));
  // (on the back foot: no full tosses, yorkers or long strides down the pitch; finer margins as the umpire rises)
  staged = stageShout(rig, bw, session?.cond ?? conditions(match), {
    want, variation: variation && bw.mix[variation] ? variation : undefined, hand, round, noShot: shot === 'leave',
    weights: { ...difficultyWeights(difficulty()), ...(shot === 'back' ? { fullToss: 0, yorker: 0, longWay: 0 } : {}) },
  });
  current_shot = shot;
  bowler.root.position.set(staged.bowlerX, 0, BOWLER_Z + foot.shift);
  batter.root.position.set(staged.batterX, 0, BATTER_Z + staged.batterZ);
  delivery = createDelivery({
    bowler, batter, ball, bowlerMeta: bowlMeta[kind], batterMeta: shotMeta[shot], shot,
    flight: staged.flight, impactOffset: staged.impactOffset, hand, spin: bw.kind === 'spin',
  });
  // the edge: move the batter so the ball, on its own path, meets bat and pad in the order wanted
  edge = null;
  if (edgeWant) {
    delivery.setTime(delivery.tImpact);
    const e = stageEdge(delivery.plan, batter.root, batter.root.getObjectByName('bat_socket')!, edgeWant);
    if (e) {
      batter.root.position.add(e.shift);
      delivery.plan.rebound = edgeRebound(delivery.plan, e, hand);
      edge = e;
    }
  }
  if (!lbw) {
    behind = stageBehind(current as 'caught' | 'wide' | 'stumping', spec, hand, kind, shot);
    if (!behind) {
      // this match-up can't give it: once more from over the wicket, then an lbw shout instead
      prepareBall(spec.tries ? { ...spec, incident: 'lbw' } : { ...spec, round: false, tries: 1 });
      return;
    }
  }
  const got = delivery.plan.drs, exp = staged.preview.drs;
  if (lbw && (got.pitching !== exp.pitching || got.impact !== exp.impact || got.wickets !== exp.wickets)) {
    console.warn('staged ball reads differently when bowled', exp, got);
  }
  t = 0;
  pose(0, camera);
  setMode('idle');
  appealed = false;
  speedShown = false;
  review = null;
  endReviewView();
  hud.setPrompt(false);
  hud.setBadge(matchNew ? `${match.format} · ${match.pitch.name}` : overNew ? `New over · ${bw.name}` : null);
  showLower(matchNew || overNew);
  matchNew = overNew = false;
  pressureNow = freeHit ? null : pressure(match);
  hud.setTag(freeHit ? 'FREE HIT' : pressureNow, !freeHit);
  DECIDE_SECS = decideSecs();
  hud.setPhase('delivery');
  showScore();
  hud.setBowler(bw.name, styleOf(bw, round), null);
  hud.drawMap(null);
}
/** The bowler card's second line: style, and round the wicket when he goes round. */
// ---- behind the stumps: caught behind, stumpings and wides --------------------------------------------------------
// The ball goes past the bat (an outside edge, a near miss, a ball that beats it, or one well wide of the batter) on
// its own path into the keeper's gloves. The keeper stands where it comes to him: back to the quicks (his depth and
// a step across), up to the stumps for the spinners (a stumping: take, pause, bails).
/** What the ball did past the bat, when the keeper has it, and what the umpire has to decide. */
interface Behind {
  kind: 'caught' | 'stumping' | 'wide';
  /** Past the bat's outer edge (caught behind, a stumping): touched, or how close it came. */
  nick: NickSetup | null;
  /** Delivery times: the keeper takes it; the bails come off (a stumping). */
  tTake: number;
  tHit: number | null;
  keeper: { x0: number; x: number; z: number; clip: 'keep' | 'keep_hi' | 'stump'; pause: number; hold: boolean };
  truth: 'out' | 'notout';
  /** A wide: the ball's centre where it crossed the popping crease, when, and its inner edge from middle stump. */
  wide?: { x: number; t: number; edge: number };
  /** A stumping: the back foot as the bails came off: its lowest point above the turf, and how far behind the line
   *  (+) the rearmost part of it on the turf was (null: none of it on the turf). */
  stump?: { lift: number; behind: number | null; footX: number; stays: boolean; footZ: [number, number] };
}
let behind: Behind | null = null;
/** Why the last ball behind the stumps couldn't be staged (for tuning). */
let behindFail = '';

const KEEPER = keeperJson.clips as Record<string, { take: number; take_point: number[]; hit?: number }>;
/** Where the keeper's gloves meet the ball, from his feet (world; he faces up the pitch). */
const takeOffset = (clip: 'keep' | 'keep_hi' | 'stump') => {
  const [x, y, z] = KEEPER[clip].take_point;
  return new THREE.Vector3(x, z, -y);
};
const STUMP_HIT = (KEEPER.stump.hit ?? 1.12) - KEEPER.stump.take;
/** How far back he may stand to the quicks (his feet's z). */
const KEEP_BACK = { near: -16.5, far: -27.5 };
const KNOCK_VEL = new THREE.Vector3(0, 0.6, 3.2); // the gloves into the bails from behind

/** Standing back: where the keeper takes the ball coming on from P at v, low (knee to thigh) where it has come
 *  down to that by his depth, else waist high; he reads the line early, so starts at most a stride from it. */
function keeperBack(P: THREE.Vector3, v: THREE.Vector3) {
  const home = fielding!.keeper.home;
  for (const clip of ['keep', 'keep_hi'] as const) {
    const off = takeOffset(clip);
    const pts = flyOn(P, v, (p, vv) => vv.y < 0 && p.y <= off.y);
    const E = pts[pts.length - 1];
    if (E.y > off.y + 0.05) continue; // never comes down to this height
    const z = E.z - off.z;
    if (clip === 'keep' && z < KEEP_BACK.far) continue; // still above his knees that far back: take it higher
    const x = THREE.MathUtils.clamp(E.x - off.x, -2.4, 2.4);
    return {
      T: (pts.length - 1) * REB_DT,
      keeper: {
        x0: x - THREE.MathUtils.clamp(x - home.x, -0.6, 0.6), x,
        z: THREE.MathUtils.clamp(z, KEEP_BACK.far, KEEP_BACK.near), clip, pause: 0, hold: false,
      },
    };
  }
  return null;
}

/** The keeper's part of the field's clock: where he stands and when he takes it. */
function keeperClock(d: Delivery, b: Behind | null) {
  return {
    tRelease: d.tRelease, speedKmh: d.plan.speedKmh, tImpact: d.tImpact,
    keeper: b ? { ...b.keeper, tTake: b.tTake } : undefined,
  };
}

/** The ball on from p0 at v0 under gravity and drag, sampled at the rebound's step, until `stop` (at most 1.6 s). */
function flyOn(p0: THREE.Vector3, v0: THREE.Vector3, stop: (p: THREE.Vector3, v: THREE.Vector3) => boolean) {
  const out = [p0.clone()];
  const p = p0.clone(), v = v0.clone();
  const k = 0.0055;
  for (let i = 0; i < 1.6 / REB_DT; i++) {
    const sp = v.length();
    v.x -= k * sp * v.x * REB_DT;
    v.z -= k * sp * v.z * REB_DT;
    v.y -= (9.81 + k * sp * v.y) * REB_DT;
    p.addScaledVector(v, REB_DT);
    out.push(p.clone());
    if (stop(p, v)) break;
  }
  return out;
}

/** The middle of the keeper's gloves as he is posed now (the palms: where each hand's finger bones start). */
const gA = new THREE.Vector3(), gB = new THREE.Vector3(), gC = new THREE.Vector3();
function glovesNow(out: THREE.Vector3) {
  const k = fielding!.keeper.p.root;
  k.updateMatrixWorld(true);
  out.set(0, 0, 0);
  for (const s of ['l', 'r']) {
    const h = k.getObjectByName(`hand_${s}`);
    if (!h) continue;
    const kids = h.children.filter((c) => (c as THREE.Bone).isBone);
    if (!kids.length) { out.addScaledVector(h.getWorldPosition(gA), 0.5); continue; }
    gB.set(0, 0, 0);
    for (const c of kids) gB.add(c.getWorldPosition(gA));
    out.addScaledVector(gB, 0.5 / kids.length);
  }
  // the ball sits in the cup of the gloves, a little in front of the palms (he faces up the pitch)
  return out.addScaledVector(k.getWorldDirection(gA), 0.05).setY(out.y + 0.02);
}

/** The ball's velocity as it reaches the plan's impact point. */
function velAtImpact(p: Plan) {
  const T = p.t1 + p.t2;
  return p.impact.clone().sub(flightAt(p, T - 0.002, new THREE.Vector3())).divideScalar(0.002);
}

/** When the flight crosses the plane z (seconds from release), or null. */
function crossingTime(p: Plan, z: number) {
  const q = new THREE.Vector3();
  let lo = p.t1 * 0.5, hi = p.t1 + p.t2 + 0.2;
  if (flightAt(p, hi, q).z > z) return null;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (flightAt(p, mid, q).z > z) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

let bailsLit = false;
function setBailsLit(on: boolean, force = false) {
  if (on === bailsLit && !force) return;
  bailsLit = on;
  wicketAtBat().setLit(on);
}

/** The striker's boots at rest (their lowest point: the turf), per body. */
const soleAt = new WeakMap<object, number>();
const GROUND_TOL = 0.006;
/** The back (right) foot now: its lowest point, its rearmost point on the turf (world z; null if none of it is), and
 *  where it is across the pitch. */
function backFoot() {
  const p = batter!;
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  p.root.updateMatrixWorld(true);
  p.root.getObjectByName('ball_r')!.getWorldPosition(c);
  const sole = soleAt.get(p) ?? 0;
  let low = Infinity, rear = Infinity, z0 = Infinity, z1 = -Infinity;
  p.root.traverseVisible((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
      if (Math.abs(v.x - c.x) > 0.3 || Math.abs(v.z - c.z) > 0.3) continue;
      low = Math.min(low, v.y);
      if (v.y < sole + GROUND_TOL) rear = Math.min(rear, v.z);
      if (v.y < c.y + 0.06) { z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); } // the boot
    }
  });
  return { low, lift: low - sole, rear: Number.isFinite(rear) ? rear : null, x: c.x, z: [z0, z1] as [number, number] };
}
/** The boots standing still in the stance: where the turf is under them. */
function measureSole() {
  const p = batter!;
  if (soleAt.has(p)) return;
  delivery!.setTime(0);
  soleAt.set(p, 0);
  soleAt.set(p, backFoot().low);
}

function stageBehind(kind: 'caught' | 'wide' | 'stumping', spec: BallSpec, hand: Hand, bk: BowlerKind, shot: Shot): Behind | null {
  if (kind === 'wide') return stageWide(spec, hand, bk, shot);
  const d = delivery!;
  const bat = batter!.root.getObjectByName('bat_socket')!;
  const rnd = Math.random;
  d.setTime(d.tImpact);
  let nick: NickSetup | null = null;
  if (kind === 'caught') {
    const r = rnd();
    const order: NickKind[] = spec.nick ? [spec.nick, 'clear', 'nick']
      : r < 0.5 ? ['nick', 'clear', 'brush'] : r < 0.8 ? ['clear', 'nick', 'brush'] : ['brush', 'clear', 'nick'];
    for (const k of order) {
      nick = stageNick(d.plan, batter!.root, bat, k, rnd);
      if (nick) break;
    }
  } else {
    // beaten outside off by a hand's width or so
    nick = stageNick(d.plan, batter!.root, bat, 'clear', rnd, [0.03, 0.12]) ?? stageNick(d.plan, batter!.root, bat, 'clear', rnd, [0.012, 0.2]);
  }
  if (!nick) { behindFail = `${kind}: no ${kind === 'caught' ? 'edge' : 'clean beat'} on this ball (${staged?.case})`; return null; }
  batter!.root.position.add(nick.shift);
  const P = d.plan.impact;
  const v = nick.dir.clone().multiplyScalar(nick.speed);
  const home = fielding!.keeper.home;
  if (kind === 'caught') {
    const k = keeperBack(P, v);
    if (!k) { behindFail = 'caught: never came down to the keeper'; return null; }
    const T = k.T;
    const b: Behind = { kind, nick, tTake: d.tImpact + T, tHit: null, truth: nick.kind === 'nick' ? 'out' : 'notout', keeper: k.keeper };
    fielding!.setTime(b.tTake, keeperClock(d, b));
    d.plan.rebound = carryTo(P, glovesNow(new THREE.Vector3()), T);
    return b;
  }
  // a stumping: up to the stumps, he takes it just outside off stump and comes back into the bails
  const off = takeOffset('stump');
  const pts = flyOn(P, v, (p) => p.z <= home.z + off.z);
  const N = pts[pts.length - 1];
  const T = (pts.length - 1) * REB_DT;
  const r = rnd();
  // (the lunge's back foot is up from just after the miss until LUNGE_DOWN: quick hands catch it in the air)
  const pause = spec.pause ?? (r < 0.2 ? rnd() * 0.08 : r < 0.35 ? 0.08 + rnd() * 0.08 : 0.19 + rnd() * 0.13);
  const b: Behind = {
    kind, nick, tTake: d.tImpact + T, tHit: d.tImpact + T + pause + STUMP_HIT, truth: 'out',
    keeper: { x0: home.x, x: THREE.MathUtils.clamp(N.x - off.x, -0.09, -0.025), z: home.z, clip: 'stump', pause, hold: false },
  };
  fielding!.setTime(b.tTake, keeperClock(d, b));
  d.plan.rebound = carryTo(P, glovesNow(new THREE.Vector3()), T);
  // the back foot: stand him so it comes down behind the line, on it or over it; then read it as the bails come off
  measureSole();
  const stays = shot !== 'lunge';
  d.setTime(stays ? b.tHit! : d.tImpact + LUNGE_DOWN + 0.05);
  const f0 = backFoot();
  if (f0.rear === null) { behindFail = `stumping: back foot not down (lift ${(f0.lift * 100).toFixed(1)} cm)`; return null; }
  const want = spec.crease ?? (stays ? -(0.06 + rnd() * 0.12)
    : rnd() < 0.6 ? -(0.008 + rnd() * 0.07) : rnd() * 0.045);
  batter!.root.position.z += -FIELD.poppingZ + want - f0.rear;
  d.setTime(b.tHit!);
  const f = backFoot();
  const grounded = f.lift < GROUND_TOL && f.rear !== null;
  b.stump = { lift: f.lift, behind: grounded ? -FIELD.poppingZ - f.rear! : null, footX: f.x, stays, footZ: f.z };
  b.truth = b.stump.behind !== null && b.stump.behind > 0 ? 'notout' : 'out';
  return b;
}
/** The lunge's back foot is down again this long after the ball has gone past the bat. */
const LUNGE_DOWN = (batterJson.clips.lunge?.foot_down ?? 1.16) - (batterJson.clips.lunge?.impact ?? 0.8);

/** A wide: the same ball aimed out past the batter so that it crosses the popping crease near the guideline. */
function stageWide(spec: BallSpec, hand: Hand, bk: BowlerKind, shot: Shot): Behind | null {
  const rnd = Math.random;
  // (never within 2 cm of the line: closer than that no umpire's eye can split it)
  const by = spec.wideBy ?? (rnd() < 0.5 ? -1 : 1) * (0.02 + (rnd() < 0.75 ? rnd() * 0.1 : 0.1 + rnd() * 0.15));
  const wantX = -hand * (FIELD.wideX + BALL_R + by); // the ball's centre at the popping crease
  const off = staged!.impactOffset?.clone() ?? new THREE.Vector3();
  let tc: number | null = null;
  for (let k = 0; k < 4; k++) {
    tc = crossingTime(delivery!.plan, -FIELD.poppingZ);
    if (tc === null) { behindFail = 'wide: never reached the crease'; return null; }
    const dx = wantX - flightAt(delivery!.plan, tc, new THREE.Vector3()).x;
    if (Math.abs(dx) < 0.003) break;
    off.x += dx;
    delivery = createDelivery({
      bowler: bowler!, batter: batter!, ball, bowlerMeta: bowlMeta[bk], batterMeta: shotMeta[shot], shot,
      flight: staged!.flight, impactOffset: off, hand, spin: match.bowler.kind === 'spin',
    });
  }
  const d = delivery!;
  tc = crossingTime(d.plan, -FIELD.poppingZ);
  if (tc === null) { behindFail = 'wide: never reached the crease'; return null; }
  const X = flightAt(d.plan, tc, new THREE.Vector3());
  const edge = Math.abs(X.x) - BALL_R;
  if (X.x * hand > 0 || !Number.isFinite(edge)) { behindFail = `wide: off line (x ${X.x.toFixed(2)})`; return null; }
  // on to the keeper standing back, who has moved across to take it
  const k = keeperBack(d.plan.impact, velAtImpact(d.plan));
  if (!k) { behindFail = 'wide: never came down to the keeper'; return null; }
  const T = k.T;
  const b: Behind = {
    kind: 'wide', nick: null, tTake: d.tImpact + T, tHit: null, truth: edge > FIELD.wideX ? 'out' : 'notout',
    keeper: k.keeper, wide: { x: X.x, t: d.tRelease + tc, edge },
  };
  fielding!.setTime(b.tTake, keeperClock(d, b));
  d.plan.rebound = carryTo(d.plan.impact, glovesNow(new THREE.Vector3()), T);
  return b;
}

const styleOf = (b: Bowler, round: boolean) => (round ? `${b.style} · round the wicket` : b.style);

/** Stage a run-out: the striker's end, keeper up, point with the ball, the non-striker coming back for the second. */
function prepareRunout(spec: BallSpec) {
  const f = fielding!;
  delivery = null;
  f.setField('pace');
  f.setTime(0, FIELD_SET);
  const wicket = ms.wickets.find((w) => w.root.name === 'wicket_batter')!;
  const ns = match.batters[1];
  kitBatter(f.nonStriker!.p, ns.name, ns.number, 1); // the run-out's slide is right-handed
  runout = createRunout(f, f.nonStriker!, ball, wicket, RUNOUT_META, { margin: spec.margin });
  if (DEMO) demoCall = Math.random() < 0.7 ? (runout.out ? 'out' : 'notout') : runout.out ? 'notout' : 'out';
  t = 0;
  pose(0);
  setMode('idle');
  appealed = false;
  review = null;
  endReviewView();
  hud.setPrompt(false);
  hud.setBadge('Run-out · striker\'s end');
  pressureNow = pressure(match);
  hud.setTag(pressureNow, true);
  hud.setLower(null);
  hud.setPhase('delivery');
  showScore();
  hud.setBowler(match.bowler.name, match.bowler.style, null);
  hud.drawMap(null);
}

/** The run-out's review: the side-on crease camera replays the slide at quarter speed and freezes on the frame
 *  the bails lift (their LEDs light), with the bat either grounded behind the line or not. */
const RO_LEAD = 0.9; // replay starts this long before the bails come off
const RO_RATE = 0.25;
function stepRunoutReview(dt: number) {
  const r = review!, ro = runout!;
  r.t += dt;
  pose(Math.min(ro.tHit - RO_LEAD + r.t * RO_RATE, ro.tHit));
  const held = r.t - RO_LEAD / RO_RATE;
  if (held >= 0 && !r.done.has('frame')) {
    r.done.add('frame');
    hud.setBadge('Bails off · frame by frame');
  }
  if (held >= 0.6 && !r.done.has('final')) {
    r.done.add('final');
    hud.setBadge(null);
    hud.final(r.final);
    settle(r.final);
  }
  return held >= 0.6 + HOLD_SECS;
}

/** The review is over: the next ball, or the end of the game. */
function nextAfterReview() {
  ballNo++;
  if (session && (session.over || (session.def.seconds && session.timeLeft <= 0))) {
    endSession();
    return;
  }
  if (session) prepareNext();
  else prepare();
}

function setMode(m: Mode) {
  mode = m;
  modeT = 0;
  if (m === 'review') screenPending();
}

// ---- the stadium's big screen: its advertising space between balls (lib/ads.ts); DECISION PENDING while the TV
// umpire looks; then the call
const KIND_WORD: Record<Incident, string> = { lbw: 'LBW', runout: 'RUN OUT', caught: 'CAUGHT BEHIND', stumping: 'STUMPING', wide: 'WIDE' };
function screenPending() {
  const what = current === 'lbw' && !runout ? (foot.close ? 'LBW · NO BALL CHECK' : 'LBW') : runout ? 'RUN OUT' : KIND_WORD[current];
  if (session?.def.reviews === false) ms.bigScreen.show('REPLAY', what, "NO DRS · THE UMPIRE'S CALL STANDS", '#ffcf33');
  else ms.bigScreen.show('DECISION PENDING', what, 'TV UMPIRE · REPLAYS', '#ffcf33');
  crowd?.excite(0.3); // a murmur: everyone watching the screen
}
/** After a wicket or an overturned call: from across the ground, the big screen on the stand and the crowd on its
 *  feet, inside the time the decision is held anyway (the final decision stays on screen; the panels step aside). */
let crowdShot: { t: number; on: boolean } | null = null;
const CROWD_SHOT_AT = 1.3;
function stepCrowdShot(dt: number) {
  const c = crowdShot;
  if (!c || mode !== 'review') return;
  c.t += dt;
  if (c.t < CROWD_SHOT_AT) return;
  const S = ms.bigScreen.mesh.position;
  if (!c.on) {
    c.on = true;
    thermal.off();
    hud.el.classList.add('cutaway');
    hawk.setVisible(false);
    setOpacity(batter, 1);
    setOpacity(bowler, 1);
    fielding?.setOpacity(1);
  }
  // a slow push in on a long lens from the far boundary
  const k = Math.min(1, (c.t - CROWD_SHOT_AT) / 2.2);
  camera.position.set(-S.x * 0.66, 2.5, -S.z * 0.66);
  camera.fov = 30 - 3 * k;
  camera.updateProjectionMatrix();
  camera.lookAt(S.x, 30, S.z);
}
function endCrowdShot() {
  crowdShot = null;
  hud.el.classList.remove('cutaway');
}
function screenFinal(f: FinalView) {
  const [wOut, wNot] = f.words ?? ['OUT', 'NOT OUT'];
  const out = f.decision === 'out';
  ms.bigScreen.show(f.how === 'overturned' ? 'DECISION OVERTURNED' : 'DECISION', out ? wOut : wNot,
    (f.note ?? '').toUpperCase(), out ? '#ff4b3e' : '#3fc152');
}

function bowl() {
  if (mode !== 'idle' || (!delivery && !runout)) prepare();
  if (!delivery && !runout) return;
  setMode('delivery');
}

// ---- DRS review ------------------------------------------------------------------------------------------------
// The player's call is the on-field decision. Ball tracking replays the delivery at half speed, then lights the
// panels as the broadcast does: pitching at the bounce, impact at the pad, wickets once the predicted path reaches
// the stumps, then the final decision. Umpire's call leaves the on-field decision standing, so it counts as right.
/** The stages of an LBW review: the front-foot check (when it was close), ball tracking, or straight to the final
 *  decision (a free hit). */
interface Review {
  given: 'out' | 'notout' | null; t: number; done: Set<string>; final: FinalView;
  stage: 'foot' | 'edge' | 'track' | 'final' | 'nick' | 'stump' | 'wide';
}
let review: Review | null = null;
const REPLAY_LEAD = 0.3;   // replay starts this long before release
const REPLAY_RATE = 0.5;
// review times after the replay reaches the pad
const R_GLIDE = 0.45;      // camera starts flying to the stumps
const GLIDE_SECS = 0.8;
const R_PREDICT = 1.05;    // predicted path starts
const PREDICT_SECS = 0.9;
const R_WICKETS = R_PREDICT + PREDICT_SECS + 0.15;
const R_FINAL = R_WICKETS + 0.75;
let HOLD_SECS = 3.5;       // final decision on screen before the next ball (shorter in time attack)

const smooth01 = (x: number) => {
  const k = THREE.MathUtils.clamp(x, 0, 1);
  return k * k * (3 - 2 * k);
};

/** Camera part-way between two presets (portrait variants). */
const camA = new THREE.Vector3(), camB = new THREE.Vector3();
function lerpView(a: string, b: string, k: number) {
  const va = VIEWS[a].phone ?? VIEWS[a], vb = VIEWS[b].phone ?? VIEWS[b];
  camera.position.fromArray(va.pos).lerp(camB.fromArray(vb.pos), k);
  camera.fov = THREE.MathUtils.lerp(va.fov, vb.fov, k);
  camera.updateProjectionMatrix();
  camera.lookAt(camA.fromArray(va.target).lerp(camB.fromArray(vb.target), k));
}

/** Fade a player out (ball tracking shows the stumps, not the batter). 1 restores the materials as loaded. */
function setOpacity(p: Player | null, a: number) {
  if (p) setPlayerOpacity(p.root, a);
}

/** Ball tracking's question is the height: in line with the stumps at their plane, but up around the bails or over. */
function heightQuestion(p: Plan) {
  // where the predicted path crosses the stumps' plane (a miss runs on past it)
  const pts = p.predicted, zs = -FIELD.stumpsZ;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if ((a.z - zs) * (b.z - zs) > 0) continue;
    const k = a.z === b.z ? 0 : (zs - a.z) / (b.z - a.z);
    const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k;
    return Math.abs(x) < STUMP_HALF + BALL_R && y > BAIL_TOP - 0.1;
  }
  return false;
}
const tonePitching = (v: string): Tone => (v === 'OUTSIDE LEG' ? 'notout' : 'out');
const toneOf = (v: string): Tone => (v === "UMPIRE'S CALL" ? 'umpire' : v === 'IN-LINE' || v === 'HITTING' ? 'out' : 'notout');

/** What DRS makes of the call: the final decision and whether the player got it right. */
function judge(p: Plan, given: 'out' | 'notout' | null): FinalView {
  const onField = given ?? 'notout'; // no finger raised: not out
  // off a no-ball, or on a free hit, the batter can't be out LBW whatever ball tracking says
  // (the front foot is the TV umpire's to call, so an out given off a no-ball costs nothing; a free hit is on the
  // screen before the ball, so out on one is a wrong call)
  if (foot.noBall || freeHit) {
    const correct = given === 'notout';
    const voided = foot.noBall && given === 'out';
    const nextStreak = correct ? streak + 1 : voided ? streak : 0;
    return {
      decision: 'notout', how: onField === 'notout' ? 'stands' : 'overturned', given, correct, void: voided,
      xp: correct ? 120 + nextStreak * 10 : 0, streak: nextStreak,
      note: foot.noBall ? "No ball · can't be out LBW" : "Free hit · can't be out LBW",
    };
  }
  // the ball hit the bat before the pad: not out, whatever ball tracking says
  if (edge?.kind === 'bat') {
    const correct = given === 'notout';
    const nextStreak = correct ? streak + 1 : 0;
    return {
      decision: 'notout', how: onField === 'notout' ? 'stands' : 'overturned', given, correct,
      xp: correct ? 140 + nextStreak * 10 : 0, streak: nextStreak, note: 'Inside edge · bat first',
    };
  }
  const v = p.drs.verdict;
  const decision = v === 'umpire' ? onField : v;
  const how: FinalView['how'] = v === 'umpire' ? 'umpire' : decision === onField ? 'stands' : 'overturned';
  const correct = given !== null && how !== 'overturned';
  const nextStreak = correct ? streak + 1 : 0;
  const xpGain = correct ? (how === 'umpire' ? 80 : 120) + nextStreak * 10 : 0;
  const note = v === 'umpire'
    ? (p.drs.note === 'distance' ? `Struck ${p.drs.distance.toFixed(1)} m from the stumps · decision stands`
      : p.drs.note === 'height' ? "Height: the umpire's judgment · decision stands" : undefined)
    : p.noShot && decision === 'out' && p.drs.impact !== 'IN-LINE' ? 'No shot offered · out though struck outside off'
    : undefined;
  return { decision, how, given, correct, xp: xpGain, streak: nextStreak, note };
}

/** For testing: always (true) or never (false) review; null: the sides decide. */
let forceReview: boolean | null = null;
/** How likely the side that lost the decision is to review it: nearly always when they're sure (the batter who
 *  hit it), often when it's wrong, a punt now and then when it's right; less with their last review. */
function reviewChance(truth: FinalView, side: 'batting' | 'bowling') {
  if (freeHit) return 0;
  if (edge?.kind === 'bat' && side === 'batting') return 0.95;
  const p = truth.how === 'overturned' ? 0.82 : truth.how === 'umpire' ? 0.45 : 0.12;
  const last = match.reviews[side] === 1 ? 0.75 : 1;
  return Math.min(0.97, p * last + (pressureNow ? 0.1 : 0));
}

/** A pressure ball done right is worth half as much again. */
function withPressure(f: FinalView): FinalView {
  return pressureNow && f.correct ? { ...f, xp: Math.round(f.xp * 1.5), bonus: pressureNow } : f;
}

function startReview(given: 'out' | 'notout' | null) {
  if (runout) {
    const decision = runout.out ? 'out' : 'notout';
    const correct = given === decision;
    const nextStreak = correct ? streak + 1 : 0;
    const xp = correct ? 120 + nextStreak * 10 : 0;
    // club cricket has no TV umpire: the call stands and the replay shows what it was
    const noTv = session?.def.reviews === false;
    const final: FinalView = noTv
      ? { decision: given ?? 'notout', how: 'unreviewed', given, correct, xp, streak: nextStreak, truth: decision, review: null, note: 'No TV umpire', source: 'the replay' }
      : { decision, how: given === null || given === decision ? 'stands' : 'overturned', given, correct, xp, streak: nextStreak };
    review = { given, t: 0, done: new Set(), stage: 'track', final: withPressure(final) };
    hud.reviewBy(noTv ? 'NO TV UMPIRE' : null);
    setMode('review');
    hud.setPrompt(false);
    hud.setBadge('Replay · ¼ speed');
    hud.setPhase('review');
    hud.clearReview();
    setView('crease');
    return;
  }
  if (!delivery) return;
  if (behind) {
    startBehindReview(given);
    return;
  }
  hud.setLower(null);
  // what ball tracking (and the edge and front-foot checks) make of it, and whether a side reviews it
  const truth = judge(delivery.plan, given);
  const onField = given ?? 'notout';
  let final: FinalView = truth;
  let by: string | null = null, taken = false;
  // out off a no-ball or on a free hit is put right without a review (the TV umpire checks every dismissal's front
  // foot; a free hit can't be out LBW); time attack skips reviews and shows ball tracking's answer
  const automatic = onField === 'out' && (foot.noBall || freeHit);
  if (!automatic && !session?.def.quick) {
    const side = onField === 'out' ? 'batting' : 'bowling';
    const team = TEAM_BY_ID[side === 'batting' ? state.batting : state.bowling].short;
    const can = session?.def.reviews !== false && match.reviews[side] > 0;
    taken = can && (forceReview ?? seededRun(() => Math.random()) < reviewChance(truth, side));
    if (taken) {
      // overturned, or struck by umpire's call: the side keeps its review; otherwise it is gone
      const kept = truth.how !== 'stands';
      if (!kept) match.reviews[side] = Math.max(0, match.reviews[side] - 1);
      final = { ...truth, review: { team, kept } };
      by = `${team} REVIEW`;
      hud.flashReview(team);
    } else {
      // nobody reviews: the on-field call stands in the match; ball tracking still shows the umpire the truth
      final = { ...truth, decision: onField, how: 'unreviewed', truth: truth.decision, review: null, note: undefined };
      by = session?.def.reviews === false ? 'NO DRS' : can ? 'NOT REVIEWED' : 'NO REVIEWS LEFT';
    }
  }
  // the TV umpire checks the front foot first when it was close (on a wicket, or when a review is on it); a free
  // hit goes straight to the decision
  const footCheck = foot.close && (onField === 'out' || taken);
  const stage = session?.def.quick ? 'final' : footCheck ? 'foot' : freeHit ? 'final' : edge ? 'edge' : 'track';
  review = { given, t: 0, done: new Set(), final: withPressure(final), stage };
  setMode('review');
  hud.setPrompt(false);
  hud.setBadge(null);
  hud.setTag(null);
  hud.setPhase('review');
  hud.clearReview();
  hud.panel('original', onField === 'out' ? 'OUT' : 'NOT OUT', onField);
  hud.reviewBy(by, taken);
  if (taken) sfx.swish();
  if (stage === 'track') beginTracking();
  else if (stage === 'foot') beginFootCheck();
  else if (stage === 'edge') beginEdgeCheck();
  else hud.setBadge('Free hit');
}

// ---- reviews behind the stumps -------------------------------------------------------------------------------------
/** What the TV umpire makes of a call behind the stumps. */
function judgeBehind(given: 'out' | 'notout' | null): FinalView {
  const b = behind!;
  const onField = given ?? 'notout';
  const words: [string, string] | undefined = b.kind === 'wide' ? ['WIDE', 'NOT WIDE'] : undefined;
  // off a no-ball, or on a free hit, nobody is out caught or stumped
  if (b.kind !== 'wide' && (foot.noBall || freeHit)) {
    const correct = given === 'notout';
    const voided = foot.noBall && given === 'out';
    const nextStreak = correct ? streak + 1 : voided ? streak : 0;
    const how = b.kind === 'caught' ? 'caught' : 'stumped';
    return {
      decision: 'notout', how: onField === 'notout' ? 'stands' : 'overturned', given, correct, void: voided,
      xp: correct ? 120 + nextStreak * 10 : 0, streak: nextStreak,
      note: foot.noBall ? `No ball · can't be ${how}` : `Free hit · can't be ${how}`,
    };
  }
  const decision = b.truth;
  const correct = given !== null && given === decision;
  const nextStreak = correct ? streak + 1 : 0;
  const base = b.kind === 'caught' ? 130 : b.kind === 'stumping' ? 120 : 100;
  return {
    decision, how: decision === onField ? 'stands' : 'overturned', given, correct,
    xp: correct ? base + nextStreak * 10 : 0, streak: nextStreak, note: behindNote(b), words,
  };
}
function behindNote(b: Behind) {
  if (b.kind === 'caught') {
    const n = b.nick!;
    return n.kind === 'nick' ? 'Thin edge · caught behind'
      : n.kind === 'brush' ? 'No edge · the noise was bat on pad'
      : `No edge · missed it by ${Math.max(1, Math.round(n.clearance * 1000))} mm`;
  }
  if (b.kind === 'stumping') {
    const s = b.stump!;
    return s.behind === null ? 'Back foot in the air as the bails came off'
      : s.behind <= 0 ? 'Back foot down on the line, not behind it'
      : 'Back foot grounded behind the line in time';
  }
  const w = b.wide!;
  return `${w.edge.toFixed(2)} m from middle stump · ${b.truth === 'out' ? 'outside' : 'inside'} the guideline`;
}
/** After the front-foot check (or straight away): the check this kind of decision needs. */
const behindStage = (b: Behind): Review['stage'] =>
  foot.noBall || freeHit ? 'final' : b.kind === 'caught' ? 'nick' : b.kind === 'stumping' ? 'stump' : 'wide';
function beginBehindStage(stage: Review['stage']) {
  if (stage === 'foot') beginFootCheck();
  else if (stage === 'nick') beginNickCheck();
  else if (stage === 'stump') beginStumpCheck();
  else if (stage === 'wide') beginWideCheck();
  else hud.setBadge(foot.noBall ? 'No ball' : 'Free hit');
}

function startBehindReview(given: 'out' | 'notout' | null) {
  const b = behind!;
  hud.setLower(null);
  const truth = judgeBehind(given);
  const onField = given ?? 'notout';
  let final: FinalView = truth;
  let by: string | null = null, taken = false;
  const quick = !!session?.def.quick;
  if (b.kind === 'wide') {
    // wides can't be reviewed: the call stands, and tracking shows what it was
    final = { ...truth, decision: onField, how: 'unreviewed', truth: truth.decision, review: null, note: "Wides can't be reviewed", source: 'tracking' };
    by = 'NOT REVIEWABLE';
  } else if (b.kind === 'stumping') {
    if (session?.def.reviews === false) {
      // club cricket: no TV umpire, so the call stands; the replay shows what it was
      final = { ...truth, decision: onField, how: 'unreviewed', truth: truth.decision, review: null, note: 'No TV umpire', source: 'the replay' };
      by = 'NO TV UMPIRE';
    } else by = 'REFERRED'; // the umpire refers every stumping: the TV umpire's look decides it
  } else if (!quick && !(onField === 'out' && (foot.noBall || freeHit))) {
    // caught behind: the side that lost the call may review it; the batter knows whether he hit it
    const side = onField === 'out' ? 'batting' : 'bowling';
    const team = TEAM_BY_ID[side === 'batting' ? state.batting : state.bowling].short;
    const can = session?.def.reviews !== false && match.reviews[side] > 0;
    const wrong = truth.how === 'overturned';
    const chance = side === 'batting' ? (wrong ? 0.95 : 0.05) : (wrong ? 0.7 : 0.15) * (match.reviews[side] === 1 ? 0.75 : 1);
    taken = can && (forceReview ?? seededRun(() => Math.random()) < chance);
    if (taken) {
      if (!wrong) match.reviews[side] = Math.max(0, match.reviews[side] - 1);
      final = { ...truth, review: { team, kept: wrong } };
      by = `${team} REVIEW`;
      hud.flashReview(team);
    } else {
      final = { ...truth, decision: onField, how: 'unreviewed', truth: truth.decision, review: null, note: undefined, source: 'the edge check' };
      by = session?.def.reviews === false ? 'NO DRS' : can ? 'NOT REVIEWED' : 'NO REVIEWS LEFT';
    }
  }
  // the front foot first when it was close (every dismissal; a review of a not out), then the check itself
  const footCheck = foot.close && (onField === 'out' || taken || b.kind === 'stumping');
  const stage: Review['stage'] = quick ? 'final' : footCheck ? 'foot' : behindStage(b);
  review = { given, t: 0, done: new Set(), final: withPressure(final), stage };
  setMode('review');
  hud.setPrompt(false);
  hud.setBadge(null);
  hud.setTag(null);
  hud.setPhase('review');
  hud.clearReview();
  const [wOut, wNot] = b.kind === 'wide' ? ['WIDE', 'NOT WIDE'] : ['OUT', 'NOT OUT'];
  hud.panel('original', onField === 'out' ? wOut : wNot, onField);
  hud.reviewBy(by, taken);
  if (taken) sfx.swish();
  beginBehindStage(stage);
}

// the edge check behind the stumps: from behind the bowler's arm, low and close, the ball going away past the
// bat's outside edge at 1/80 speed over the sound trace
function nickWindow(n: NickSetup): [number, number] {
  const g = n.tNoise ?? 0;
  return [Math.min(0, g) - EDGE_PRE, Math.max(0, g) + EDGE_POST];
}
function beginNickCheck() {
  sfx.swish();
  const p = delivery!.plan, P = p.impact, h = p.hand;
  // framed on the bat's outside edge, the ball coming past it from the left of the picture (right-hander)
  camera.position.set(P.x - h * 0.65, P.y + 0.42, P.z + 2.3);
  camera.fov = 24;
  camera.updateProjectionMatrix();
  camera.lookAt(P.x + h * 0.035, P.y + 0.06, P.z - 0.05);
  hud.setBadge('Edge check · ultra slow-motion');
  stepNickCheck(0);
}
function stepNickCheck(dt: number) {
  const r = review!, n = behind!.nick!;
  r.t += dt;
  const [a, z] = nickWindow(n);
  const at = Math.min(a + r.t * EDGE_RATE, z);
  pose(delivery!.tImpact + at);
  if (!r.done.has('thermal')) {
    hud.edgeTrace({
      t0: a, t1: z, cursor: at, bat: n.kind === 'nick' ? 0 : null, pad: null,
      pass: n.kind === 'nick' ? null : 0, ground: n.tNoise, faint: true,
    });
  }
  const end = (z - a) / EDGE_RATE;
  if (r.t >= end && !r.done.has('nick')) {
    r.done.add('nick');
    hud.setBadge(null);
    hud.panel('edge', n.kind === 'nick' ? 'EDGE' : 'NO EDGE', n.kind === 'nick' ? 'out' : 'notout');
  }
  // the heat camera: a faint mark on the outside edge, or a clean bat
  return stepThermal(r, r.t - end, n.kind === 'nick' ? [{ at: delivery!.plan.impact, k: 0.75 }] : []);
}

// the stumping: side-on down the popping crease, a quarter speed up to the frame the bails lift, then in close on the
// back foot
const ST_LEAD = 0.75, ST_RATE = 0.25, ST_HOLD = 1.1;
/** The stumping's two cameras: side-on down the crease with the stumps in frame, and tight on the back foot. */
function stumpCams(b: Behind) {
  const s = b.stump!, fx = s.footX, z = -FIELD.poppingZ;
  // close: square on to the crease from the leg side, the line's back edge just right of the middle of the picture
  // (behind the line to the right), wide enough to hold the boot wherever it is
  const D = 2.6, zc = z + 0.012;
  const half = Math.max(0.2, Math.abs(s.footZ[0] - zc) + 0.1, Math.abs(s.footZ[1] - zc) + 0.1);
  const vfov = 2 * Math.atan(Math.tan(Math.atan(half / D)) / camera.aspect) * THREE.MathUtils.RAD2DEG;
  return {
    // the bails coming off: the back boot, the crease and the stumps with the keeper's gloves at them
    wide: { pos: [fx + 6.5, 0.75, z - 0.75], target: [0.05, 0.45, z - 0.75], fov: 42 },
    close: { pos: [fx + D, 0.34, zc], target: [fx, 0.11 + s.lift * 0.5, zc], fov: vfov },
  };
}
function beginStumpCheck() {
  sfx.swish();
  const c = stumpCams(behind!).wide;
  camera.position.fromArray(c.pos);
  camera.fov = c.fov;
  camera.updateProjectionMatrix();
  camera.lookAt(stA.fromArray(c.target));
  hud.setBadge('Stumping · frame by frame', 'low');
  stepStumpCheck(0);
}
const stA = new THREE.Vector3(), stB = new THREE.Vector3();
function stepStumpCheck(dt: number) {
  const r = review!, b = behind!, tHit = b.tHit!;
  r.t += dt;
  pose(Math.min(tHit - ST_LEAD + r.t * ST_RATE, tHit));
  const held = r.t - ST_LEAD / ST_RATE;
  if (held >= 0 && !r.done.has('bails')) {
    r.done.add('bails');
    hud.setBadge('Bails off · the back foot?', 'low');
  }
  const k = smooth01((held - 0.25) / 0.9);
  if (k > 0) {
    const { wide: v, close: c } = stumpCams(b);
    camera.position.copy(stA.fromArray(v.pos).lerp(stB.fromArray(c.pos), k));
    camera.fov = THREE.MathUtils.lerp(v.fov, c.fov, k);
    camera.updateProjectionMatrix();
    camera.lookAt(stA.fromArray(v.target).lerp(stB.fromArray(c.target), k));
  }
  if (held >= 1.3 && !r.done.has('backfoot')) {
    r.done.add('backfoot');
    hud.setBadge(null);
    const s = b.stump!;
    const val = s.behind === null ? 'IN THE AIR' : s.behind <= 0 ? 'ON THE LINE' : 'GROUNDED BEHIND';
    hud.panel('x1', val, s.behind !== null && s.behind > 0 ? 'notout' : 'out', 'BACK FOOT');
  }
  return held >= 1.3 + ST_HOLD;
}

// the wide: from above the batting crease, the ball at half speed to the popping crease, then the guideline, the
// ball's mark and the gap between them
function beginWideCheck() {
  sfx.swish();
  applyView(camera, VIEWS.hawkeyeTop, true);
  hud.setBadge('Wide · from above');
  stepWideCheck(0);
}
function stepWideCheck(dt: number) {
  const r = review!, b = behind!, w = b.wide!;
  r.t += dt;
  pose(Math.min(w.t - 0.45 + r.t * 0.5, w.t), camera);
  const held = r.t - 0.45 / 0.5;
  if (held >= 0 && !r.done.has('line')) {
    r.done.add('line');
    hud.setBadge(null);
    showWideMarks(b);
    hud.setTracking(`Ball ${w.edge.toFixed(2)} m from middle stump\nGuideline ${FIELD.wideX.toFixed(2)} m`);
    const wide = b.truth === 'out';
    hud.panel('x1', wide ? 'OUTSIDE' : 'INSIDE', wide ? 'out' : 'notout', 'WIDE GUIDELINE');
  }
  return held >= 1.8;
}
let wideMarks: THREE.Group | null = null;
function showWideMarks(b: Behind | null) {
  if (!b?.wide) {
    if (wideMarks) wideMarks.visible = false;
    return;
  }
  if (!wideMarks) {
    wideMarks = new THREE.Group();
    wideMarks.name = 'wide_marks';
    const mat = (c: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.92, depthWrite: false });
    const flat = (g: THREE.BufferGeometry, c: number, name: string) => {
      const m = new THREE.Mesh(g, mat(c));
      m.rotation.x = -Math.PI / 2;
      m.name = name;
      m.renderOrder = 5;
      return m;
    };
    wideMarks.add(
      flat(new THREE.PlaneGeometry(0.03, 1.4), 0xffd34d, 'guide'),
      flat(new THREE.PlaneGeometry(1, 0.045), 0xff3b3b, 'gap'),
      flat(new THREE.RingGeometry(BALL_R * 0.95, BALL_R * 1.4, 40), 0xffffff, 'ring'),
    );
    scene.add(wideMarks);
  }
  const w = b.wide, side = Math.sign(w.x) || -1;
  wideMarks.getObjectByName('guide')!.position.set(side * FIELD.wideX, 0.006, -FIELD.poppingZ + 0.7);
  wideMarks.getObjectByName('ring')!.position.set(w.x, 0.008, -FIELD.poppingZ);
  // the gap from the guideline to the ball's inner edge: red outside it (a wide), blue inside
  const gap = wideMarks.getObjectByName('gap') as THREE.Mesh;
  const inner = w.x - side * BALL_R;
  gap.scale.x = Math.max(0.004, Math.abs(inner - side * FIELD.wideX));
  gap.position.set((inner + side * FIELD.wideX) / 2, 0.007, -FIELD.poppingZ);
  (gap.material as THREE.MeshBasicMaterial).color.set(b.truth === 'out' ? 0xff3b3b : 0x3b8bff);
  wideMarks.visible = true;
}

// ---- the edge check: front-on and close, the ball through the bat and pad at 1/80 speed over the sound trace
const EDGE_RATE = 1 / 80;
const EDGE_PRE = 0.012;  // the window opens this long before the first contact
const EDGE_POST = 0.014; // and closes this long after the last
const EDGE_HOLD = 1.2;
function edgeWindow(e: EdgeSetup): [number, number] {
  const first = Math.min(0, e.tPass ?? 0), last = Math.max(e.tBat ?? 0, e.tPad, e.tPass ?? 0);
  return [first - EDGE_PRE, last + EDGE_POST];
}
function beginEdgeCheck() {
  sfx.swish();
  const p = delivery!.plan, P = p.impact, h = p.hand;
  // square on the off side at knee height: the bat side-on in front of the pad, the ball coming in from the left
  camera.position.set(P.x - h * 4.6, P.y + 0.3, P.z - 0.06);
  camera.fov = 16;
  camera.updateProjectionMatrix();
  camera.lookAt(P.x, P.y - 0.08, P.z - 0.06);
  stepEdgeCheck(0);
}
/** Returns true when the check is over. */
function stepEdgeCheck(dt: number) {
  const r = review!, e = edge!;
  r.t += dt;
  const [a, b] = edgeWindow(e);
  const at = Math.min(a + r.t * EDGE_RATE, b);
  pose(delivery!.tImpact + at);
  if (!r.done.has('thermal')) hud.edgeTrace({ t0: a, t1: b, cursor: at, bat: e.tBat, pad: e.tPad, pass: e.tPass });
  const end = (b - a) / EDGE_RATE;
  if (r.t >= end && !r.done.has('edge')) {
    r.done.add('edge');
    hud.panel('edge', e.kind === 'bat' ? 'BAT FIRST' : e.kind === 'pad' ? 'PAD FIRST' : 'NO BAT', e.kind === 'bat' ? 'notout' : 'neutral');
  }
  // then the heat camera: a mark on the bat's inside edge and one on the pad, or the pad's alone
  const P = delivery!.plan.impact;
  const spots: HeatSpot[] = e.kind === 'bat' ? [{ at: P, k: 1 }, ...(e.second ? [{ at: e.second, k: 0.8 }] : [])]
    : e.kind === 'pad' ? [{ at: P, k: 0.85 }, ...(e.second ? [{ at: e.second, k: 1 }] : [])]
    : [{ at: P, k: 0.85 }];
  return stepThermal(r, r.t - end, spots);
}

// ---- thermal imaging after the edge checks: the same frame through a heat camera, where the ball touched glowing
const THERMAL_AT = 0.45, THERMAL_SECS = 1.5;
/** Run the heat-camera look `held` seconds after the trace ends; true once it has been on screen long enough. */
function stepThermal(r: Review, held: number, spots: HeatSpot[]) {
  if (held >= THERMAL_AT && !r.done.has('thermal')) {
    r.done.add('thermal');
    const warm = [ball.mesh, ...[batter, bowler].flatMap((p) => (p ? [p.root] : [])), ...(fielding?.figures.map((f) => f.p.root) ?? [])];
    if (fielding?.nonStriker) warm.push(fielding.nonStriker.p.root);
    thermal.on({
      warm, spots, camera,
      hide: [ms.stadium.group, ms.bigScreen.mesh, ms.adScreen.mesh, ms.pylons.group, hawk.group, ...(crowd ? [crowd.mesh] : [])],
    });
    hud.edgeTrace(null);
    hud.setBadge('Thermal imaging', 'low');
  }
  thermal.update(camera);
  return held >= THERMAL_AT + THERMAL_SECS;
}

function beginTracking() {
  sfx.swish();
  hawk.load(delivery!.plan);
  hawk.setVisible(true);
  applyView(camera, VIEWS.hawkeye, true);
}

// ---- the front-foot check: side-on, in line with the popping crease at ankle height, the landing frame by frame
const FOOT_LEAD = 0.3;   // replay starts this long before the foot is down
const FOOT_RATE = 0.2;
const FOOT_HOLD = 1.1;   // the verdict on screen before ball tracking (or the decision)
const footLand = () => (bowlMeta[match.bowler.kind].ffc ?? bowlMeta[match.bowler.kind].release - 0.07) + 0.04;
function heelNow(out = new THREE.Vector3()) {
  const b = bowler!;
  b.root.updateMatrixWorld(true);
  const ankle = b.root.getObjectByName('foot_l')!.getWorldPosition(new THREE.Vector3());
  const toe = b.root.getObjectByName('ball_l')!.getWorldPosition(new THREE.Vector3());
  return out.copy(ankle).addScaledVector(ankle.clone().sub(toe).setY(0).normalize(), 0.075).setY(0);
}
function beginFootCheck() {
  sfx.swish();
  pose(footLand());
  const heel = heelNow();
  const side = heel.x < 0 ? -1 : 1;
  camera.position.set(heel.x + side * 6.4, 0.3, FIELD.poppingZ);
  camera.fov = 13;
  camera.updateProjectionMatrix();
  camera.lookAt(heel.x, 0.14, FIELD.poppingZ);
  pose(footLand() - FOOT_LEAD);
  hud.setBadge('Front foot · frame by frame');
}
/** Returns true when the check is over. */
function stepFootCheck(dt: number) {
  const r = review!;
  r.t += dt;
  const tLand = footLand();
  pose(Math.min(tLand - FOOT_LEAD + r.t * FOOT_RATE, tLand));
  const held = r.t - FOOT_LEAD / FOOT_RATE;
  if (held >= 0 && !r.done.has('foot')) {
    r.done.add('foot');
    hud.setBadge(null);
    hud.panel('foot', foot.noBall ? 'NO BALL' : 'FAIR DELIVERY', foot.noBall ? 'notout' : 'neutral');
  }
  return held >= FOOT_HOLD;
}

/** Hawk-Eye's numbers for the ball, shown beside the panels during the review. */
function trackingText(p: Plan) {
  const lines: string[] = [];
  if (staged) lines.push(variationName(staged.variation, staged.bowler));
  if (p.noShot) lines.push('No shot offered');
  lines.push(`${p.speedKmh.toFixed(1)} km/h`, `Swing ${Math.abs(p.swingDeg).toFixed(1)}°`);
  if (!p.full) lines.push(`Deviation ${Math.abs(p.deviationDeg).toFixed(1)}°`);
  if (p.drs.distance > 2.5) lines.push(`To stumps ${p.drs.distance.toFixed(1)} m`);
  return lines.join('\n');
}
const wicketAtBat = () => ms.wickets.find((w) => w.root.name === 'wicket_batter')!;
const hitVel = new THREE.Vector3();

/** Leave the review layout: game camera back, overlay off, real ball and batter back. */
function endReviewView() {
  thermal.off();
  endCrowdShot();
  hawk.setVisible(false);
  hud.setTracking(null);
  if (current !== 'runout') wicketAtBat().knock(null);
  showWideMarks(null);
  hud.pitchMap(null);
  ball.mesh.visible = true;
  setOpacity(batter, 1);
  setOpacity(bowler, 1);
  hud.clearReview();
  hud.edgeTrace(null);
  fielding?.setOpacity(1);
  setView(viewNow());
}

function settle(f: FinalView) {
  // (a wide is no wicket: no roar, no groan)
  const wicket = f.decision === 'out' && current !== 'wide';
  const overturned = f.how === 'overturned';
  sfx.sting(wicket);
  if (wicket) sfx.cheer(1);
  else if (current !== 'wide') {
    // turned down: the fielding side's fans groan; overturned to not out, the batting side's roar back over them
    sfx.groan(overturned ? 0.9 : 0.45);
    if (overturned) sfx.cheer(0.55);
  }
  screenFinal(f);
  moment.want = { f, what: current === 'lbw' && !runout ? 'LBW' : KIND_WORD[runout ? 'runout' : current] };
  // a wicket or an overturned call: once the decision has been up a moment, the crowd and the big screen
  crowdShot = (wicket || overturned) && HOLD_SECS >= 3 ? { t: 0, on: false } : null;
  vibrate(f.correct || f.void ? 30 : [50, 70, 50]);
  streak = f.streak;
  hud.setStreak(streak);
  book(f);
  const out = f.decision === 'out';
  // in the book: a wide (or a dot ball), a no-ball, a wicket, or the keeper's take (a dot)
  const res = current === 'wide' ? (out ? 'wide' : 'dot') : current !== 'runout' && foot.noBall ? 'noball'
    : (current === 'caught' || current === 'stumping') && !out ? 'dot' : out;
  if (seededRun(() => settleShout(match, res))) overNew = true;
  settled = true;
  showScore(false);
  if (match.result) setTimeout(() => { if (mode === 'review') hud.setBadge(match.result); }, 900);
  if (wicket || overturned) {
    crowd?.excite(wicket ? 1 : 0.85);
    setTimeout(() => crowd?.excite(0.12), wicket ? 3500 : 2600);
  } else crowd?.excite(0.12);
}

/** Put the decision in the player's record: XP, coins, stats, badges; and in the game being played. */
function book(f: FinalView) {
  const kind = current === 'runout' ? 'runout' : foot.noBall ? 'noball' : current !== 'lbw' ? current : freeHit ? 'freehit'
    : edge?.kind === 'bat' ? 'edge' : staged?.case ?? 'other';
  const p = delivery?.plan;
  const o: Outcome = {
    kind, correct: f.correct, void: f.void, mode: session?.def.id ?? 'quick',
    umpiresCall: current === 'lbw' && !foot.noBall && !freeHit && edge?.kind !== 'bat' && p?.drs.verdict === 'umpire',
    leftHander: current !== 'runout' && p?.hand === -1, spin: current !== 'runout' && match.bowler.kind === 'spin',
    noShot: current === 'lbw' && !!p?.noShot && f.decision === 'out', distance: current === 'lbw' && p?.drs.note === 'distance',
    edgeBat: kind === 'edge', pressure: !!pressureNow, streak: f.streak,
  };
  const xpGain = f.xp;
  const coinGain = f.correct ? 5 + (f.streak >= 5 ? 2 : 0) : 0;
  const before = rankOf(profile.xp).index;
  const got = record(profile, o, xpGain, coinGain);
  for (const b of got) menu.toast(`Badge: ${b.name}`, b.text);
  const after = rankOf(profile.xp);
  if (after.index > before) setTimeout(() => menu.toast('Promoted', after.name), got.length ? 3300 : 0);
  if (session) {
    const s = session;
    s.xp += xpGain;
    s.coins += coinGain;
    s.badges.push(...got);
    if (!f.void) {
      if (f.correct) s.right++; else s.wrong++;
      if (!f.correct && s.def.lives) s.lives--;
      if (f.correct) s.points += 100 + Math.round(s.callLeft * 20);
    }
    s.i++;
    if ((s.def.balls && s.i >= s.def.balls) || (s.def.lives && s.lives <= 0)) s.over = true;
    hud.setMode(modeLine());
  }
  save();
  showRank();
}

/** The game is over: score it, move the career on, show the summary. */
function endSession() {
  const s = session!;
  const d = s.def;
  const total = s.right + s.wrong;
  const pc = total ? s.right / total : 0;
  const rows: [string, string][] = [['Right calls', `${s.right} of ${total}`], ['Accuracy', `${Math.round(pc * 100)}%`]];
  let passed: boolean | null = null;
  let title = d.name, sub: string | undefined;
  let bonus = 0;
  if (d.id === 'career') {
    passed = pc >= (d.pass ?? 0.7);
    const t = TIERS[d.tier ?? 0];
    rows.push(['Pass mark', `${Math.round((d.pass ?? 0.7) * 100)}%`]);
    if (passed) {
      bonus = 60 + 30 * (d.tier ?? 0);
      if ((d.tier ?? 0) === profile.career.tier && !profile.career.champion) {
        profile.career.passed++;
        if (profile.career.passed >= t.matches) {
          if (profile.career.tier >= TIERS.length - 1) { profile.career.champion = true; sub = 'Umpire of the year: you have won the career.'; }
          else { profile.career.tier++; profile.career.passed = 0; sub = `Promoted to ${TIERS[profile.career.tier].name}.`; }
        } else sub = `${profile.career.passed} of ${t.matches} matches passed at this level.`;
      }
    } else sub = 'Not this time: play the match again.';
    title = `${t.name} · match ${passed ? 'passed' : 'lost'}`;
    profile.counts.matches++;
  } else if (d.id === 'daily') {
    rows.push(['Points', `${s.points}`]);
    const k = today();
    const prev = profile.best.daily[k];
    if (prev == null || s.points > prev) profile.best.daily[k] = s.points;
    if (prev == null) { profile.counts.daily++; bonus = 50; }
    sub = prev != null && s.points <= prev ? `Your best today is ${prev}.` : 'Your best today.';
  } else if (d.id === 'survival') {
    rows.push(['Balls umpired', `${s.i}`]);
    if (s.i > profile.best.survival) { profile.best.survival = s.i; sub = 'A new best.'; }
    bonus = Math.min(100, s.right * 4);
  } else if (d.id === 'time') {
    if (s.right > profile.best.time) { profile.best.time = s.right; sub = 'A new best.'; }
    bonus = s.right * 4;
  } else if (d.id === 'tutorial') {
    profile.tutorialDone = true;
    sub = 'You know the law. Now the career awaits.';
    bonus = 100;
  } else if (d.id === 'test') {
    sub = 'Five days done. The pitch turned more each day.';
    bonus = 80;
  }
  profile.coins += bonus;
  s.coins += bonus;
  s.badges.push(...checkBadges(profile));
  save();
  showRank();
  const again = d.id === 'career' ? careerMode(profile.career.champion ? TIERS.length - 1 : profile.career.tier)
    : d.id === 'tutorial' ? null : d;
  session = null;
  state.auto = false;
  hud.setMode(null);
  hud.el.classList.remove('noreplay');
  setMode('idle');
  const shareLine = d.id === 'daily' ? `Daily challenge ${today()}: ${s.points} pts`
    : `${title}: ${s.right} of ${s.right + s.wrong} called right`;
  menu.summary({
    title, sub, passed, rows, xp: s.xp, coins: s.coins, badges: s.badges, again,
    share: () => void shareCard(shareLine, rows),
  });
}

// ---- sharing: a 9:16 card, the frame of the last decision over the result, through the phone's share sheet (or a
// PNG saved, where there is none)
const moment: { want: { f: FinalView; what: string } | null; last: { img: HTMLCanvasElement; f: FinalView; what: string } | null } = { want: null, last: null };
/** Copy the frame just drawn (the canvas keeps it only until the next task) with the decision it shows. */
function grabMoment() {
  const src = renderer.domElement;
  const img = document.createElement('canvas');
  img.width = src.width;
  img.height = src.height;
  img.getContext('2d')!.drawImage(src, 0, 0);
  moment.last = { img, ...moment.want! };
  moment.want = null;
}
function drawShareCard(line: string, rows: [string, string][]) {
  // no frame drawn since the last decision (the page was hidden): draw one now
  if (moment.want) {
    stage.render(camera);
    grabMoment();
  }
  const W = 1080, H = 1920, PH = 1380;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b1220';
  g.fillRect(0, 0, W, H);
  const m = moment.last;
  if (m) {
    // the frame's middle, filling the width (a frame wider than the box keeps its height, cropped at the sides)
    const s = Math.max(W / m.img.width, PH / m.img.height);
    const sw = W / s, sh = PH / s;
    g.drawImage(m.img, (m.img.width - sw) / 2, (m.img.height - sh) / 2, sw, sh, 0, 0, W, PH);
    const fade = g.createLinearGradient(0, PH - 260, 0, PH);
    fade.addColorStop(0, 'rgba(11,18,32,0)');
    fade.addColorStop(1, 'rgba(11,18,32,1)');
    g.fillStyle = fade;
    g.fillRect(0, PH - 260, W, 260);
    // the decision, as the final panel shows it
    const [wOut, wNot] = m.f.words ?? ['OUT', 'NOT OUT'];
    const out = m.f.decision === 'out';
    const cb = profile.settings.colourBlind;
    g.fillStyle = out ? (cb ? '#f07c12' : '#e0281e') : (cb ? '#2470cc' : '#33a02f');
    g.fillRect(90, PH - 250, W - 180, 150);
    g.fillStyle = '#ffffff';
    g.font = '800 104px "UCKit", "Arial Narrow", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(out ? wOut : wNot, W / 2, PH - 172, W - 220);
    g.font = '700 40px "UCKit", "Arial Narrow", sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.86)';
    g.fillText((m.f.note ?? m.what).toUpperCase(), W / 2, PH - 60, W - 120);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffd04a';
  g.font = '800 58px "UCKit", "Arial Narrow", sans-serif';
  g.fillText("UMPIRE'S CALL", W / 2, PH + 90);
  g.fillStyle = '#ffffff';
  g.font = '700 50px "UCKit", "Arial Narrow", sans-serif';
  g.fillText(line, W / 2, PH + 180, W - 120);
  g.font = '600 38px "UCKit", "Arial Narrow", sans-serif';
  g.fillStyle = '#b6c4d9';
  rows.slice(0, 3).forEach(([a, b], i) => g.fillText(`${a}: ${b}`, W / 2, PH + 270 + i * 62, W - 160));
  g.fillStyle = '#7f8da6';
  g.font = '600 34px "UCKit", "Arial Narrow", sans-serif';
  g.fillText(`${rankOf(profile.xp).name} · can you call it better?`, W / 2, H - 70, W - 160);
  return c;
}
async function shareCard(line: string, rows: [string, string][]) {
  const c = drawShareCard(line, rows);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  if (!blob) return;
  const file = new File([blob], 'umpires-call.png', { type: 'image/png' });
  const text = `${line} on Umpire's Call. Can you call it better?`;
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text });
      return;
    }
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return; // closed the share sheet
  }
  // no share sheet (a desktop browser): save the card
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'umpires-call.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  menu.toast('Saved', 'Your result card is in your downloads');
}

/** Start a game in a mode: a fresh match for it, then its first ball. */
function startSession(def: ModeDef) {
  menu.hide();
  session = {
    def, i: 0, right: 0, wrong: 0, lives: def.lives ?? 0, timeLeft: def.seconds ?? 0, xp: 0, coins: 0, points: 0,
    badges: [], rnd: def.seed != null ? seeded(def.seed) : null, over: false, callLeft: 0, rankAtStart: rankOf(profile.xp).index,
    cond: null,
  };
  HOLD_SECS = def.quick ? 1.4 : 3.5;
  hud.el.classList.toggle('noreplay', def.replay === false);
  match = seededRun(() => newMatch(Math.random, {
    pitch: pickPitch(), kind: pickKind(), format: formatFor(def), day: def.id === 'test' ? 1 : undefined,
    night: profile.ground === 'night' && def.seed == null,
  }));
  matchNew = true;
  settled = false;
  dressPitch();
  dressGround();
  dressMatch();
  if (def.seed != null) session.cond = conditions(match);
  ballNo = 0;
  state.auto = true;
  paused = false;
  prepareNext();
}

/** Advance the review by dt; returns true when it has finished (time for the next ball). */
function stepReview(dt: number) {
  if (!delivery || !review) return true;
  const d = delivery, r = review, p = d.plan;
  const once = (k: string, fn: () => void) => { if (!r.done.has(k)) { r.done.add(k); fn(); } };
  if (r.stage === 'foot') {
    if (stepFootCheck(dt)) {
      // a no-ball settles it; a fair delivery goes on to the edge check or ball tracking (or, on a free hit, to
      // the decision)
      r.t = 0;
      r.stage = foot.noBall || freeHit ? 'final' : behind ? behindStage(behind) : edge ? 'edge' : 'track';
      if (behind && r.stage !== 'final') { hud.clearReview('original'); beginBehindStage(r.stage); }
      if (r.stage === 'track') { hud.clearReview('original'); beginTracking(); }
      if (r.stage === 'edge') { hud.clearReview('original'); beginEdgeCheck(); }
    }
    return false;
  }
  if (r.stage === 'nick' || r.stage === 'stump' || r.stage === 'wide') {
    const done = r.stage === 'nick' ? stepNickCheck(dt) : r.stage === 'stump' ? stepStumpCheck(dt) : stepWideCheck(dt);
    if (done) {
      thermal.off();
      r.t = 0;
      hud.edgeTrace(null);
      r.stage = 'final';
    }
    return false;
  }
  if (r.stage === 'edge') {
    if (stepEdgeCheck(dt)) {
      thermal.off();
      // bat first settles it; pad first or no bat goes on to ball tracking
      r.t = 0;
      hud.edgeTrace(null);
      r.stage = edge!.kind === 'bat' ? 'final' : 'track';
      if (r.stage === 'track') { hud.clearReview('original'); beginTracking(); }
    }
    return false;
  }
  if (r.stage === 'final') {
    r.t += dt;
    if (r.t >= 0.5) once('final', () => { hud.setBadge(null); if (behind) hud.setTracking(null); hud.final(r.final); settle(r.final); });
    return r.t >= 0.5 + HOLD_SECS;
  }
  r.t += dt;
  const tImpR = (REPLAY_LEAD + (d.tImpact - d.tRelease)) / REPLAY_RATE; // review time when the replay reaches the pad
  const tr = Math.min(d.tRelease - REPLAY_LEAD + r.t * REPLAY_RATE, d.tImpact);
  pose(tr); // no camera: no motion trail in the replay
  const after = r.t - tImpR;
  // fly from the broadcast angle to the stumps while the batter fades, then run the prediction into the stumps (side on
  // when the question is the height: over the bails, or only just clipping them)
  const toView = p.wouldPitch ? 'hawkeyeTop' : heightQuestion(p) ? 'hawkeyeSide' : 'hawkeyeStumps';
  lerpView('hawkeye', toView, smooth01((after - R_GLIDE) / GLIDE_SECS));
  if (toView === 'hawkeyeSide' && after >= R_GLIDE + GLIDE_SECS) once('side', () => hud.setBadge('Side on · the height', 'low'));
  const fade = 1 - smooth01((after - R_GLIDE - 0.15) / 0.4);
  setOpacity(batter, fade);
  setOpacity(bowler, fade);
  fielding?.setOpacity(fade);
  const predict = THREE.MathUtils.clamp((after - R_PREDICT) / PREDICT_SECS, 0, 1);
  hawk.set(tr - d.tRelease, predict);
  ball.mesh.visible = predict <= 0;
  if (tr >= d.tBounce) once('pitching', () => { hud.panel('pitching', p.drs.pitching, tonePitching(p.drs.pitching)); hud.pitchMap(p); });
  if (after >= 0.2) once('impact', () => hud.panel('impact', p.drs.impact, toneOf(p.drs.impact)));
  if (after >= 0.5) once('track', () => hud.setTracking(trackingText(p)));
  // a ball that hits the stumps knocks the bails off, as the ball-tracking graphic shows it (at 0.55 speed)
  if (p.drs.wickets !== 'MISSING' && !p.wouldPitch) {
    const s = (after - R_PREDICT - PREDICT_SECS) * 0.55;
    if (s >= 0) once('bails', () => sfx.stumps());
    const n = p.predicted.length;
    const end = p.predicted[n - 1];
    hitVel.subVectors(end, p.predicted[n - 2]).normalize().multiplyScalar(p.v2.length());
    wicketAtBat().knock(s > 0 ? { x: end.x, y: end.y, vel: hitVel } : null, s);
  }
  if (after >= R_WICKETS) once('wickets', () => hud.panel('wickets', p.drs.wickets, toneOf(p.drs.wickets)));
  if (after >= R_FINAL) once('final', () => { hud.final(r.final); settle(r.final); });
  return after >= R_FINAL + HOLD_SECS;
}

function call(c: 'out' | 'notout') {
  if ((!delivery && !runout) || review || mode === 'idle') return;
  if (mode !== 'replay' && t < (runout ? runout.tHit : tMoment())) return; // nothing to give yet
  sfx.tap();
  vibrate(15);
  if (session) session.callLeft = Math.max(0, DECIDE_SECS - modeT);
  startReview(c);
}
hud.onCall(call);

/** A second look inside the 3 seconds: the bounce and the impact (the bat and the bails for a run-out) at half
 *  speed. The clock keeps running and the call buttons stay live. */
function replay() {
  if ((!delivery && !runout) || mode !== 'decide') return;
  if (session && session.def.replay === false) return;
  mode = 'replay';
  if (runout) {
    t = runout.tHit - 0.35;
    replayEnd = runout.tHit + 0.12;
  } else if (behind) {
    const d = delivery!;
    t = Math.max(d.tRelease, d.tImpact - 0.3);
    replayEnd = tMoment() + 0.12;
  } else {
    const d = delivery!;
    t = Math.max(d.tRelease, d.tBounce - 0.18);
    replayEnd = d.tImpact + 0.1;
  }
  hud.setBadge('Replay · ½ speed');
}
hud.onReplay(replay);

const progress = (d: Delivery, time: number) =>
  time < d.tRelease ? 0 : Math.min(1, (time - d.tRelease) / (d.tImpact - d.tRelease));

/** The run-out's loop: the same modes as a delivery, keyed on the moment the bails come off. */
function stepRunout(dt: number) {
  const ro = runout!;
  if (mode === 'idle') {
    if (state.auto && modeT > 1.0) setMode('delivery');
    return;
  }
  if (mode === 'review') {
    const done = stepRunoutReview(dt);
    stepCrowdShot(dt);
    if (done) nextAfterReview();
    return;
  }
  if (mode === 'replay') {
    t += dt * REPLAY_SPEED;
    pose(t);
    if (decideClock()) return;
    if (t > replayEnd) {
      hud.setBadge(null);
      mode = 'decide';
      t = Math.min(ro.tHit + 0.05 + modeT, ro.duration); // back to the live action, which carried on meanwhile
    }
    return;
  }
  const was = t;
  t = Math.min(t + dt * state.slowmo, ro.duration);
  pose(t);
  if (was < ro.tHit && t >= ro.tHit) sfx.stumps();
  if (t >= ro.tHit + 0.05 && !appealed) {
    appealed = true;
    sfx.appeal(1);
    hud.appeal();
    crowd?.excite(0.8);
    setTimeout(() => crowd?.excite(0.12), 1800);
  }
  if (mode === 'delivery' && t >= ro.tHit + 0.05) {
    setMode('decide');
    hud.setPhase('decide');
  }
  if (mode === 'decide') {
    if (DEMO && demoCall) {
      if (modeT > 0.8) hud.setBadge(`Demo · calling ${demoCall === 'out' ? 'OUT' : 'NOT OUT'}`);
      if (modeT > 1.8) call(demoCall);
    }
    if (mode === 'decide') decideClock();
  }
}

/** The call clock (it runs through a replay too): the prompt's countdown; at zero the ball goes to review as not out. */
/** The ball's sounds as the live action passes them: the bounce, then the pad (and the bat, in the order they
 *  came, the gap scheduled on the audio clock). */
function liveSounds(a: number, b: number) {
  const d = delivery!;
  const v = d.plan.speedKmh / 3.6;
  if (!d.plan.full && a < d.tBounce && b >= d.tBounce) sfx.bounce(v);
  const bh = behind;
  if (bh) {
    // past the bat: the click of a thin edge, or the dull brush of bat on pad; the gloves; the bails
    if (a < d.tImpact && b >= d.tImpact && bh.nick) {
      if (bh.nick.kind === 'nick') sfx.edge(0, 0.55);
      if (bh.nick.tNoise !== null) sfx.pad(8, Math.max(0, bh.nick.tNoise));
    }
    if (a < bh.tTake && b >= bh.tTake) sfx.gloves();
    if (bh.tHit !== null && a < bh.tHit && b >= bh.tHit) sfx.stumps();
    return;
  }
  if (a < d.tImpact && b >= d.tImpact) {
    if (edge?.tBat != null) sfx.edge(edge.tBat);
    sfx.pad(v, edge ? edge.tPad : 0);
  }
}
/** The moment the call is due: the pad (lbw), the keeper's take (caught behind, a wide), the bails (a stumping). */
const tMoment = () => (behind ? behind.tHit ?? behind.tTake : delivery!.tImpact);
let lastTick = 0;
function decideClock() {
  const left = DECIDE_SECS - modeT;
  const sec = Math.ceil(left);
  if (sec !== lastTick && sec >= 0 && sec < DECIDE_SECS) sfx.tick(sec === 0);
  lastTick = sec;
  hud.setPrompt(true, left, Math.max(0, left / DECIDE_SECS));
  if (left > 0) return false;
  hud.setBadge(null);
  startReview(null);
  return true;
}

function step(dt: number) {
  modeT += dt;
  if (session?.def.seconds && !menu.open) {
    const before = Math.ceil(session.timeLeft);
    session.timeLeft -= dt;
    if (Math.ceil(session.timeLeft) !== before) hud.setMode(modeLine());
    if (session.timeLeft <= 0 && mode === 'idle') { endSession(); return; }
  }
  if (runout) {
    stepRunout(dt);
    return;
  }
  if (!delivery) return;
  if (mode === 'idle') {
    if (state.auto && modeT > 1.5) bowl();
    return;
  }
  if (mode === 'review') {
    const done = stepReview(dt);
    stepCrowdShot(dt);
    if (done) nextAfterReview();
    return;
  }
  if (mode === 'replay') {
    t += dt * REPLAY_SPEED;
    pose(t, camera);
    if (decideClock()) return;
    if (t > replayEnd) {
      hud.setBadge(null);
      mode = 'decide';
      t = Math.min(tMoment() + modeT, delivery.duration); // back to the live action, which carried on meanwhile
    }
    return;
  }
  const was = t;
  t = Math.min(t + dt * state.slowmo, delivery.duration);
  const phase = pose(t, camera);
  liveSounds(was, t);
  if (t >= delivery.tRelease - 0.6) hud.setLower(null);
  if (t >= delivery.tRelease && !speedShown) {
    hud.setBadge(null);
    hud.setBowler(match.bowler.name, match.bowler.style, delivery.plan.speedKmh);
    speedShown = true;
  }
  if (behind && t >= tMoment() && !appealed) {
    // behind the stumps: the keeper and the slips go up (a wide: no appeal, the umpire signals or doesn't)
    appealed = true;
    if (behind.kind !== 'wide') {
      sfx.appeal(1);
      sfx.crowd(0.65);
      setTimeout(() => sfx.crowd(0.3), 2200);
      hud.appeal();
      crowd?.excite(0.7);
      setTimeout(() => crowd?.excite(0.12), 1800);
    }
  }
  if (!behind && (phase === 'impact' || phase === 'after') && !appealed) {
    appealed = true;
    sfx.appeal(freeHit ? 0.5 : 1);
    sfx.crowd(0.65);
    setTimeout(() => sfx.crowd(0.3), 2200);
    hud.appeal();
    crowd?.excite(0.7);
    setTimeout(() => crowd?.excite(0.12), 1800);
  }
  // the appeal: the call clock starts as the ball hits the pad (the gloves, the bails)
  if (mode === 'delivery' && t >= tMoment()) {
    setMode('decide');
    if (behind?.kind === 'wide') hud.setCallWords(['WIDE', 'NOT WIDE']);
    hud.setPhase('decide');
  }
  if (mode === 'decide') {
    if (DEMO) {
      // random balls after the scripted ones: mostly the right call, sometimes not
      const right = behind ? behind.truth : delivery.plan.drs.verdict === 'notout' ? 'notout' : 'out';
      demoCall ??= Math.random() < 0.7 ? right : right === 'out' ? 'notout' : 'out';
      if (modeT > 0.8) hud.setBadge(`Demo · calling ${demoCall === 'out' ? 'OUT' : 'NOT OUT'}`);
      if (modeT > 1.8) call(demoCall);
    }
    if (mode === 'decide') decideClock();
  }
}
prepare();

/** Compile every shader and upload every texture behind the loading screen, so nothing stalls the first time a
 *  fielder, the replay camera or the ball-tracking overlay comes into view (each was a 0.2-0.7 s freeze). */
async function warmUp() {
  const hidden: THREE.Object3D[] = [];
  scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  if (delivery) hawk.load(delivery.plan);
  hawk.set(9, 1);
  await renderer.compileAsync(scene, camera);
  const seen = new Set<THREE.Texture>();
  scene.traverse((o) => {
    const mats = (o as THREE.Mesh).material;
    if (!mats) return;
    for (const m of Array.isArray(mats) ? mats : [mats]) {
      for (const v of Object.values(m)) {
        if ((v as THREE.Texture)?.isTexture && !seen.has(v as THREE.Texture)) {
          seen.add(v as THREE.Texture);
          renderer.initTexture(v as THREE.Texture);
        }
      }
    }
  });
  // one frame from each camera: shadow casters, the sky and the stands as each view sees them
  for (const v of Object.keys(VIEWS).filter((k) => VIEWS[k].phone)) {
    applyView(camera, VIEWS[v], true);
    stage.render(camera);
  }
  for (const o of hidden) o.visible = false;
  hawk.setVisible(false);
  setView(viewNow());
}
await warmUp();
loading.classList.add('done');
if (MENU) {
  state.auto = false;
  menu.home();
}

/** Draw only who the camera can see (13 more characters than the delivery itself needs). */
function cullField() {
  fielding?.updateVisibility(camera, standIns(), stage.sunDir);
  if (!bowler || !batter) return;
  if (current === 'runout') bowler.root.visible = batter.root.visible = false; // at the other end, out of shot
  else if (mode !== 'review') cullPlayers([bowler.root, batter.root], camera, stage.sunDir);
}

let paused = false;
const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update();
  const raw = timer.getDelta();
  govern(raw);
  const dt = Math.min(raw, 0.05);
  if (!paused) step(dt);
  ms.update(performance.now() / 1000, dt);
  cullField();
  stage.render(camera);
  if (moment.want) grabMoment();
});

// ---------------------------------------------------------------------------------------------- controls
const gui = new GUI({ title: "Umpire's Call · phone" });
gui.add(state, 'look', LOOKS).name('lighting').onChange((v: Look) => ms.setLighting(v));
const phoneViews = Object.keys(VIEWS).filter((k) => VIEWS[k].phone);
gui.add(state, 'incident', {
  'LBW shouts': 'lbw', 'Run-outs': 'runout', 'Caught behind': 'caught', 'Stumpings': 'stumping', 'Wides': 'wide', 'Mixed': 'mixed',
}).name('incident')
  .onChange(() => { if (mode !== 'review') prepare(); });
const restage = () => { if (mode !== 'review') prepare(); };
const fb = gui.addFolder('LBW generator');
fb.add(state, 'bowlerType', { 'the match decides': 'auto', 'pace only': 'pace', 'spin only': 'spin' }).name('bowler').onChange(restage);
fb.add(state, 'pitch', { 'new one each match': 'auto', ...Object.fromEntries(Object.values(PITCHES).map((x) => [x.name, x.id])) })
  .name('pitch').onChange((v: string) => {
    if (v !== 'auto') {
      match.pitch = PITCHES[v as PitchId];
      dressPitch();
    }
    restage();
  });
fb.add(state, 'variation', { "the bowler's mix": 'auto', ...Object.fromEntries(Object.entries(VARIATION_NAME).map(([k, n]) => [n, k])) })
  .name('delivery').onChange(restage);
fb.add(state, 'shout', { 'generator mix': 'auto', ...Object.fromEntries(Object.entries(CASES).map(([k, c]) => [c.label, k])) })
  .name('shout').onChange(restage);
fb.add({ get volume() { return sfx.volume; }, set volume(v: number) { sfx.setVolume(v); profile.settings.volume = v; save(); } }, 'volume', 0, 1, 0.05).name('sound');
fb.add(state, 'vibrate').name('vibrate').onChange((v: boolean) => {
  profile.settings.vibrate = v;
  save();
});
fb.add(state, 'shot', { 'now and then': 'auto', 'forward defence': 'defence', 'no shot (padding up)': 'leave', 'back foot': 'back' })
  .name('stroke').onChange(restage);
fb.add(state, 'edge', { 'now and then': 'auto', never: 'none', 'bat first': 'bat', 'pad first': 'pad', 'near miss': 'miss' })
  .name('inside edge').onChange(restage);
fb.add(state, 'hand', { 'batting order': 'auto', 'right-handed': 'R', 'left-handed': 'L' }).name('striker').onChange(restage);
fb.add(state, 'arm', { 'the match decides': 'auto', 'right-arm': 'R', 'left-arm': 'L' }).name('bowling arm').onChange(restage);
fb.add(state, 'side', { "bowler's choice": 'auto', 'over the wicket': 'over', 'round the wicket': 'round' }).name('side').onChange(restage);
gui.add(state, 'view', phoneViews).name('camera · LBW').listen().onChange(() => { if (!atSquareLeg() && mode !== 'review') setView(viewNow()); });
gui.add(state, 'runoutView', phoneViews).name('camera · run-out').onChange(() => { if (atSquareLeg() && mode !== 'review') setView(viewNow()); });
const ids = TEAMS.map((x) => x.id);
const reteam = async () => {
  delivery = null;
  setMode('idle');
  if (await loadTeams()) prepare();
};
gui.add(state, 'batting', ids).name('batting team').onChange(reteam);
gui.add(state, 'bowling', ids).name('bowling team').onChange(reteam);
gui.add({ bowl }, 'bowl').name('bowl now');
gui.add(state, 'auto').name('auto bowl');
gui.add(state, 'slowmo', { normal: 1, half: 0.5, quarter: 0.25 }).name('speed');
gui.add(state, 'hud').name('HUD').onChange((v: boolean) => hud.setVisible(v));
gui.add(res, 'mode', { 'auto (holds the frame rate)': 'auto', '2x': '2', '1.5x': '1.5', '1x': '1', '0.75x': '0.75' })
  .name('resolution').onChange(() => { gov.ema = 0; gov.cool = 3; setRatio(startRatio()); });
if (params.get('ui') === '0') gui.hide();

// ---------------------------------------------------------------------------------------------- shots
async function fontDataUrl(url: string) {
  const buf = await (await fetch(url)).arrayBuffer();
  let s = '';
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return `data:font/ttf;base64,${btoa(s)}`;
}
let embeddedCss: string | null = null;
async function hudCss() {
  if (!embeddedCss) {
    const xb = await fontDataUrl('/fonts/SairaCondensed-ExtraBold.ttf');
    const b = await fontDataUrl('/fonts/SairaCondensed-Bold.ttf');
    embeddedCss = cssText
      .replace("url('/fonts/SairaCondensed-ExtraBold.ttf')", `url('${xb}')`)
      .replace("url('/fonts/SairaCondensed-Bold.ttf')", `url('${b}')`)
      + `.shot .appeal.show{animation:none;opacity:1;transform:rotate(-3deg)}.shot .dp,.shot .final{transition:none}.shot .toast.show{animation:none;opacity:1;transform:translate(-50%,0)}`;
  }
  return embeddedCss;
}
/** The HUD as an image (SVG foreignObject), w x h pixels. */
async function hudImage(w: number, h: number): Promise<HTMLImageElement> {
  const clone = hud.el.cloneNode(true) as HTMLElement;
  // canvases don't survive cloning: swap in their pixels
  const src = hud.el.querySelectorAll('canvas');
  clone.querySelectorAll('canvas').forEach((c, i) => {
    const img = document.createElement('img');
    img.src = (src[i] as HTMLCanvasElement).toDataURL();
    img.style.cssText = 'display:block;width:100%;height:100%;border-radius:7px';
    c.replaceWith(img);
  });
  const wrap = document.createElement('div');
  wrap.className = 'shot';
  wrap.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  wrap.style.cssText = `position:relative;width:${SW}px;height:${SH}px;overflow:hidden`;
  wrap.appendChild(clone);
  // the menus and the badge toast sit over the HUD
  for (const sel of ['.menu.on', '.toast.show']) {
    const m = screen.querySelector(sel) as HTMLElement | null;
    if (!m) continue;
    const c = m.cloneNode(true) as HTMLElement;
    c.querySelectorAll('input, select').forEach((x) => x.setAttribute('value', (x as HTMLInputElement).value));
    if (m.scrollTop) c.style.cssText = `top:${-m.scrollTop}px;bottom:auto;height:${m.scrollHeight}px`;
    wrap.appendChild(c);
  }
  const html = new XMLSerializer().serializeToString(wrap);
  const css = await hudCss();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${SW} ${SH}">`
    + `<foreignObject x="0" y="0" width="${SW}" height="${SH}"><style><![CDATA[${css}]]></style>${html}</foreignObject></svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  return img;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Render the phone (3D view + HUD + device frame) at 1080 x 2400 and save docs/shots/<name>.jpg. */
async function shot(name: string, opts: { frame?: boolean } = {}) {
  const W = 1080, H = 2400;
  const k = W / SW;
  const bez = Math.round(13 * k), pad = opts.frame === false ? 0 : 70;
  const out = document.createElement('canvas');
  const frame = opts.frame !== false;
  out.width = W + (frame ? 2 * (bez + pad) : 0);
  out.height = H + (frame ? 2 * (bez + pad) : 0);
  const g = out.getContext('2d')!;
  const ox = frame ? pad + bez : 0, oy = ox;
  const hudImg = state.hud ? await hudImage(W, H) : null;
  // 3D at full resolution
  const prevRatio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  stage.setSize(W, H);
  ms.update(performance.now() / 1000, 0);
  cullField(); // the shot may follow a jump in time or a camera change with no frame drawn in between
  stage.render(camera);
  if (frame) {
    g.fillStyle = '#0b111c';
    g.fillRect(0, 0, out.width, out.height);
    const dg = g.createLinearGradient(pad, pad, pad + W + 2 * bez, pad + H + 2 * bez);
    dg.addColorStop(0, '#3a404b'); dg.addColorStop(0.35, '#16191f'); dg.addColorStop(0.7, '#0c0e12'); dg.addColorStop(1, '#2a2f37');
    g.fillStyle = dg;
    roundRect(g, pad, pad, W + 2 * bez, H + 2 * bez, 58 * k);
    g.fill();
    g.save();
    roundRect(g, ox, oy, W, H, 46 * k);
    g.clip();
  }
  g.drawImage(renderer.domElement, ox, oy, W, H);
  renderer.setPixelRatio(prevRatio);
  stage.setSize(SW, SH);
  if (hudImg) g.drawImage(hudImg, ox, oy, W, H);
  if (frame) {
    g.restore();
    g.fillStyle = '#050608';
    g.beginPath();
    g.arc(ox + W / 2, oy + 18 * k, 6 * k, 0, Math.PI * 2);
    g.fill();
  }
  const blob: Blob = await new Promise((r) => out.toBlob((b) => r(b!), 'image/jpeg', 0.9));
  const res = await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob });
  return `${name}: ${res.status} ${blob.size} bytes`;
}

/** Freeze the staged delivery at time `time` (for shots): pose everything and set the HUD as play would.
 *  Pass a spec to stage a new, reproducible ball first. */
function at(time: number, spec?: BallSpec) {
  if (menu.open) menu.hide();
  if (spec || (!delivery && !runout)) prepare(spec);
  state.auto = false;
  setMode('delivery');
  // walk up to the time in small steps so the ball's trail and spin are as in play
  const n = Math.max(1, Math.ceil(time * 60));
  for (let i = 1; i <= n; i++) {
    t = (i / n) * time;
    pose(t, camera);
  }
  if (runout) {
    appealed = t >= runout.tHit;
    hud.setPhase(t > runout.tHit + 0.8 ? 'decide' : 'delivery');
    paused = true;
    return { t, tHit: runout.tHit, tSafe: runout.tSafe, out: runout.out };
  }
  const d = delivery!;
  appealed = t >= tMoment();
  speedShown = t >= d.tRelease;
  hud.setPhase(t > tMoment() + 0.6 ? 'decide' : 'delivery');
  hud.drawMap(d.plan, progress(d, t));
  hud.setBowler(match.bowler.name, match.bowler.style, speedShown ? d.plan.speedKmh : null);
  paused = true; // hold still for the shot; resume() carries on
  return {
    t, tRelease: d.tRelease, tBounce: d.tBounce, tImpact: d.tImpact, plan: d.plan,
    case: staged?.case, variation: staged?.variation, bowler: match.bowler.name, pitch: match.pitch.id,
  };
}
/** Freeze a DRS review `rt` seconds in (for shots): stage the ball, give the call, run the review up to there. */
function reviewAt(rt: number, given: 'out' | 'notout' | null, spec?: BallSpec) {
  at(0, spec);
  if (runout) {
    const ro = runout;
    at(ro.tHit + 0.9);
    startReview(given);
    const n = Math.max(1, Math.ceil(rt * 60));
    for (let i = 0; i < n; i++) stepRunoutReview(rt / n);
    paused = true;
    return { rt, tHit: ro.tHit, tSafe: ro.tSafe, out: ro.out, final: review?.final };
  }
  const d = delivery!;
  at(tMoment() + 0.5);
  startReview(given);
  const n = Math.max(1, Math.ceil(rt * 60));
  for (let i = 0; i < n; i++) stepReview(rt / n);
  paused = true;
  return { rt, drs: d.plan.drs, final: review?.final, tImpact: d.tImpact, case: staged?.case, variation: staged?.variation };
}
(window as any).__phone = {
  THREE, scene, camera, renderer, stage, ms, hud, state, VIEWS, setView, shot, bowl, call, replay, at, reviewAt, hawk, step,
  get delivery() { return delivery; }, get mode() { return mode; },
  pause(v = true) { paused = v; },
  resume() { paused = false; },
  setMode,
  prepare,
  players: () => ({ bowler, batter, nonStriker }),
  get fielding() { return fielding; }, get runout() { return runout; }, get current() { return current; },
  get match() { return match; }, get staged() { return staged; }, rigs, bowlers, PITCHES, CASES,
  get stroke() { return current_shot; }, sfx, get foot() { return foot; }, get freeHit() { return freeHit; }, get edge() { return edge; }, get edgeScan() { return lastScan; },
  cullField, menu, startSession, quitSession, get session() { return session; }, get profile() { return profile; },
  set profile(p: Profile) { profile = p; save(); showRank(); }, get paused() { return paused; }, set paused(v: boolean) { paused = v; },
  get decideSecs() { return DECIDE_SECS; }, get pressureNow() { return pressureNow; }, endSession,
  /** Draw the share card (as the summary's Share button would) and save it with the screenshots. */
  async shareCardShot(name: string, line = 'Test: 8 of 10 called right') {
    const c = drawShareCard(line, [['Right calls', '8 of 10'], ['Accuracy', '80%']]);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));
    return (await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob })).ok;
  },
  get moment() { return moment.last && { what: moment.last.what, decision: moment.last.f.decision, w: moment.last.img.width }; },
  get review() { return review; }, get behind() { return behind; }, get behindFail() { return behindFail; }, backFoot, glovesNow,
  get forceReview() { return forceReview; }, set forceReview(v: boolean | null) { forceReview = v; },
  /** The ball at the impact point: where, and its velocity (for tuning the carry to the keeper). */
  probe() {
    const p = delivery!.plan, T = p.t1 + p.t2;
    const a = flightAt(p, T - 0.002, new THREE.Vector3());
    return { P: p.impact.clone(), v: p.impact.clone().sub(a).divideScalar(0.002) };
  },
};
