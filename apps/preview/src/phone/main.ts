// Phone preview: the umpire's view in a portrait phone frame with the game's HUD and a live delivery.
import './phone.css';
import cssText from './phone.css?raw';
import * as THREE from 'three';
import GUI from 'three/examples/jsm/libs/lil-gui.module.min.js';
import { createMatchScene, LOOKS, type Look } from '../lib/scene';
import { loadPlayer, loadPlayers, disposePlayer, setPlayerOpacity, cullPlayers, type Player } from '../lib/player';
import { createFielding, type Fielding, type Figure, type SignalClip } from '../lib/fielding';
import { createRunout, type Runout, type RunoutMeta, type RunoutKind } from '../lib/runout';
import { TEAMS, TEAM_BY_ID, teamUi, whites, type Team } from '../lib/teams';
import { FIELD, ovalPoint } from '../lib/field';
import { VIEWS, applyView } from '../lib/views';
import { applyStadiumShadow } from '../lib/shadow';
import { createBall, BALL_R } from '../lib/ball';
import {
  createDelivery, measureRig, measureContact, flightAt, drsRules, REB_DT, STUMP_HALF, BAIL_TOP, type Delivery, type Plan, type BowlerMeta, type BatterMeta,
  type RigGeometry, type Hand, type Shot,
} from '../lib/delivery';
import {
  ATTACK, CASES, PITCHES, VARIATION_NAME, stageShout, variationName,
  type Arm, type Bowler, type BowlerKind, type CaseId, type PitchId, type Staged, type Variation,
} from '../lib/bowling';
import { stageEdge, edgeRebound, lastScan, stageNick, carryTo, type EdgeKind, type EdgeSetup, type NickKind, type NickSetup } from '../lib/edge';
import { createSound } from '../lib/sound';
import {
  loadProfile, saveProfile, resetProfile, record, checkBadges, today, umpireLevel, CALL_POINTS, type Profile, type Outcome,
} from '../lib/profile';
import { TIERS, careerMode, difficultyWeights, seeded, pickIncident, LEVELS, veryClose, type ModeDef, type Incident, type Level } from './modes';
import { createMenu } from './menu';
import { VENUES, VENUE_IDS, pickVenue, type VenueId } from '../lib/venues';
import {
  newMatch, playOn, settleShout, startOver, overDots, chooseSide, conditions, pressure, type Match, type Format,
} from '../lib/match';
import { applyKit } from '../lib/kit';
import { createHawkEye } from '../lib/hawkeye';
import { createHud, type FinalView, type Tone } from './hud';

/** The screen in CSS px: 412 wide, and 915 high (a 20:9 phone) in the desktop's drawn frame. On a phone it takes the
 *  display's own shape instead (fit()): an 18:9 or 16:9 screen is shorter, a 21:9 one taller, so it fills the display
 *  with no bars and the type keeps its size (the detailed mobile check, 22 December 2026). */
const SW = 412;
let SH = 915;
const params = new URLSearchParams(location.search);
/** The teams picked last time (Settings), unless the address names them (?bat=IND&bowl=AUS). */
const savedTeams = (() => {
  const s = loadProfile().settings;
  const ok = (id: string | null | undefined) => (id && TEAM_BY_ID[id] ? id : null);
  const bat = ok(params.get('bat')) ?? ok(s.batting) ?? 'PAK';
  const bowl = ok(params.get('bowl')) ?? (ok(s.bowling) !== bat ? ok(s.bowling) : null) ?? (bat === 'IND' ? 'PAK' : 'IND');
  return { bat, bowl };
})();
const state = {
  look: (params.get('light') ?? 'day') as Look,
  view: params.get('view') ?? 'umpire',
  /** lbw: every ball an LBW shout (umpire's view); runout: a run-out at the striker's end (square leg); mixed: both. */
  incident: params.get('incident') ?? 'lbw',
  runoutView: params.get('roview') ?? 'squareLeg',
  batting: savedTeams.bat,
  bowling: savedTeams.bowl,
  hud: params.get('hud') !== '0',
  auto: params.get('auto') !== '0',
  slowmo: 1,
  /** Who bowls: 'auto' follows the match (spinners get more overs on a turner), or always pace / spin. */
  bowlerType: params.get('bowler') ?? 'auto',
  /** The pitch: 'auto' picks one per match. */
  pitch: params.get('pitch') ?? 'auto',
  /** The ground: 'auto' follows the settings (a ground at random, or the one chosen); ?venue=lords picks one. */
  venue: params.get('venue') ?? 'auto',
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

// ---- the look: light or dark (Settings, Theme: Light, Dark, or Auto, which follows the phone). Set before anything
// shows, so the loading screen already has the player's colours.
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
let themePick: 'auto' | 'light' | 'dark' = loadProfile().settings.theme ?? 'auto';
function applyTheme(pick = themePick) {
  themePick = pick;
  // the Android app knows the phone's own setting (its WebView would only report the app's dark window)
  const android = (window as unknown as { UCAndroid?: { nightMode?(): boolean } }).UCAndroid;
  const phoneDark = typeof android?.nightMode === 'function' ? android.nightMode() : darkQuery.matches;
  const dark = pick === 'dark' || (pick === 'auto' && phoneDark);
  screen.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}
applyTheme();
darkQuery.addEventListener('change', () => applyTheme());
/** The teams' colours across the app: the batting side's in buttons, bars and highlights, the bowling side's on the
 *  ball just bowled (phone.css .teamed). */
function applyTeamColours() {
  const a = teamUi(TEAM_BY_ID[state.batting]), b = teamUi(TEAM_BY_ID[state.bowling]);
  const vars: Record<string, string> = {
    '--team': a.main, '--team-top': a.top, '--team-ink': a.ink, '--team-2': a.second, '--team-acc': a.accLight,
    '--team-tint': a.tint, '--team-fill-d': a.fillDark, '--team-acc-d': a.accDark, '--team-tint-d': a.tintDark,
    '--team-glow': a.glow, '--opp': b.accDark,
  };
  for (const [k, v] of Object.entries(vars)) screen.style.setProperty(k, v);
  screen.classList.add('teamed');
}
applyTeamColours();
// the Android app calls this when the phone switches between light and dark
(window as unknown as { ucTheme?: () => void }).ucTheme = () => applyTheme();
const punch = document.createElement('i');
punch.className = 'punch';
screen.appendChild(punch);
/** How much the phone frame is scaled down to fit the window (the canvas is drawn at this size). */
let fitScale = 1;
let rendererReady = false;
/** In the Android app (?app=1), and in a phone's own browser, the game fills the display: no drawn phone frame. The
 *  screen is 412 wide and as high as the display's shape makes it (700 to 1000), scaled to fit. ?frame=0 shows it so
 *  here. */
const APP = params.get('app') === '1';
const frameless = () =>
  APP || params.get('frame') === '0' || matchMedia('(pointer: coarse)').matches || window.innerWidth < SW + 26 + 40;
function fit() {
  const bare = frameless();
  document.body.classList.toggle('frameless', bare);
  const sh = bare ? THREE.MathUtils.clamp(Math.round((SW * window.innerHeight) / window.innerWidth), 700, 1000) : 915;
  if (sh !== SH || !device.style.getPropertyValue('--sh')) {
    SH = sh;
    device.style.setProperty('--sh', `${SH}px`);
    if (rendererReady) {
      stage.setSize(SW, SH);
      camera.aspect = SW / SH;
      camera.updateProjectionMatrix();
    }
  }
  const w = bare ? SW : SW + 26, h = bare ? SH : SH + 26;
  fitScale = bare
    ? Math.min(window.innerWidth / w, window.innerHeight / h)
    : Math.min(1, (window.innerHeight - 28) / h, (window.innerWidth - 40) / w);
  // centred on the window (a grid's centring pushed the frame right when it was wider than the window)
  device.style.transform = `translate(-50%, -50%) scale(${fitScale})`;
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
/** The ground on show at start: the one asked for, or the one chosen in the settings, else the home ground. */
const startVenue: VenueId = (() => {
  const v = state.venue !== 'auto' ? state.venue : loadProfile().settings.venue;
  return v && v !== 'auto' && v in VENUES ? (v as VenueId) : 'home';
})();
const ms = await createMatchScene(document.getElementById('gl')!, { look: state.look, pixelRatio: startRatio(), venue: startVenue });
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
const SHOTS: Shot[] = ['defence', 'leave', 'back', 'lunge', 'drive'];
const shotMeta = Object.fromEntries(SHOTS.map((k) => [k, (batterJson.clips[k] ?? batterMeta) as BatterMeta])) as Record<Shot, BatterMeta>;
/** (a stroke that hits the ball, the drive, has its contact point measured off the bat once the batter is loaded) */
const hasShot = (k: Shot) => !!batterJson.clips[k] && !!shotMeta[k]?.pad_point;
const RUNOUT_META: RunoutMeta = {
  slide: batterJson.clips.slide, runSpeed: batterJson.clips.run.speed,
  styles: Object.fromEntries(['dive', 'fall'].filter((k) => batterJson.clips[k]?.toe).map((k) => [k, batterJson.clips[k]])),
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
  const dc = batterJson.clips.drive;
  if (dc?.contact !== undefined && !shotMeta.drive.pad_point) {
    shotMeta.drive = { ...dc, impact: dc.contact, pad_point: measureContact(batter, 'drive', dc.contact) };
  }
  const measure = (b: Player, m: BowlerMeta) =>
    Object.fromEntries(SHOTS.filter(hasShot).map((k) => [k, measureRig(b, batter!, m, shotMeta[k], 'bowl', k)]));
  rigs.pace = measure(b1, bowlMeta.pace);
  if (s1) rigs.spin = measure(s1, bowlMeta.spin);
  bowler = b1;
  if (s1) s1.root.visible = false;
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
/** Where this ball's front foot lands. Every ball but the front-foot call is fair, the heel well behind the popping
 *  crease (an lbw is never mixed with a no-ball: the user's call). The front-foot call is a no-ball or not, half and
 *  half, by a margin that narrows with the difficulty: 2-6 cm on easy, 0.6-3 cm on medium, 2-12 mm on difficult.
 *  `shift` moves the bowler (and his release) along the pitch from his usual mark. */
interface FrontFoot { heelZ: number; shift: number; noBall: boolean; close: boolean }
function frontFoot(rig: RigGeometry, call = false, want?: boolean): FrontFoot {
  const u = (a: number, b: number) => a + (b - a) * Math.random();
  if (!call) {
    const heelZ = FIELD.poppingZ + u(0.07, 0.24);
    return { heelZ, shift: heelZ - rig.heel.z, noBall: false, close: false };
  }
  const k = difficulty();
  const [lo, hi] = veryClose(k) ? [0.002, 0.012] : k >= 0.5 ? [0.006, 0.03] : [0.02, 0.06];
  const over = want ?? Math.random() < 0.5;
  const heelZ = over ? FIELD.poppingZ - u(lo, hi) : FIELD.poppingZ + u(lo, hi);
  return { heelZ, shift: heelZ - rig.heel.z, noBall: over, close: true };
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
  if (!fielding || mode === 'review' || mode === 'signal') return [];
  if (shownView === 'umpire' || shownView === 'umpireEye') return [fielding.umpireBowlerEnd];
  if (shownView === 'squareLeg') return [fielding.umpireSquareLeg];
  return [];
}

// ---------------------------------------------------------------------------------------------- game loop
// idle (next ball staged, bowler at the top of the run-up) -> delivery -> decide (timer) -> review (DRS ball tracking
// judges the call) -> idle
type Mode = 'idle' | 'delivery' | 'decide' | 'review' | 'replay' | 'signal';
let mode: Mode = 'idle';
let delivery: Delivery | null = null;
let t = 0;               // delivery time
let modeT = 0;           // time in the current mode
let appealed = false;
let released = false;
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
let match: Match = newMatch(Math.random, { pitch: pickPitch(), kind: pickKind(), venue: startVenue });
let matchNew = true;   // announce it on the next ball
let overNew = false;
/** This over's balls on the HUD (no score, team names or reviews left on screen: the user's call, 22 December 2026;
 *  the match is still kept, for the pressure balls and the big screen). */
function showScore(live = true) {
  hud.setOver(overDots(match, live));
  if (live) ms.bigScreen.promo();
}
/** The ball just bowled, once it reaches the batter: what it was and who bowled it (no name, no speed). */
function showBall() {
  if (!staged || current === 'runout' || current === 'noball' || current === 'backup') return;
  const what = staged.case === 'yorker' ? 'Yorker' : variationName(staged.variation, match.bowler).replace('-', ' ');
  hud.setBall([what, match.bowler.style]);
}
function dressPitch() {
  ms.ground.setPitch(match.pitch.look);
}
dressPitch();
/** What the format changes: a Test in whites with the red ball, white sight screens and the umpires in suits;
 *  white-ball cricket in coloured kits, black sight screens. */
function dressMatch() {
  const test = match.format === 'Test';
  // the stands: a Test crowd claps politely, a T20 crowd never stops
  sfx.atmosphere(test ? 0.35 : match.format === 'ODI' ? 0.7 : 1);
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
  const r = umpireLevel(profile.points);
  hud.setXp(r.level, r.title, r.frac, profile.points);
  hud.setCoins(profile.coins);
}
function applyPrefs() {
  applyTheme(profile.settings.theme ?? 'auto');
  const bat = profile.settings.batting, bowl = profile.settings.bowling;
  if (TEAM_BY_ID[bat] && TEAM_BY_ID[bowl] && bat !== bowl) void switchTeams(bat, bowl);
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
  let look: Look = match.overcast ? 'overcast' : GROUND_LOOK[g] ?? 'day';
  // a clear day in the desert is the hard, high noon sun
  if (look === 'day' && g === 'day' && VENUES[match.venue].noon) look = 'noon';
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
  /** Hot Streak: the longest run in this game, and the run a wrong call just ended (0: none). */
  run: number;
  lost: number;
  /** The daily challenge: the conditions frozen at the start, so the same balls come out whatever the score does. */
  cond: ReturnType<typeof conditions> | null;
}
let session: Session | null = null;
dressGround(); // the ground the player last picked, and this match's weather
showScore();
/** The player's level: easy, medium or difficult (an older save's auto / hard read as easy / difficult). */
function level(): Level {
  const s = profile.settings.difficulty as string;
  return s === 'hard' || s === 'difficult' ? 'difficult' : s === 'medium' ? 'medium' : 'easy';
}
/** How fine the calls are, 0..1: the career stage's, else the player's level. */
function difficulty() {
  if (session?.def.difficulty != null) return session.def.difficulty;
  return LEVELS[level()].k;
}
function decideSecs() {
  const extra = profile.active.time > 0 ? 2 : 0; // the Extra Time boost
  if (session?.def.decide) return session.def.decide + extra;
  return LEVELS[level()].decide + extra;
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
  if (d.id === 'streak') return `Best run ${Math.max(profile.best.hot, s.run, streak)}`;
  if (d.lives) return `Lives ${'♥'.repeat(Math.max(0, s.lives))}${'♡'.repeat(Math.max(0, d.lives - s.lives))} · ${s.right} right`;
  if (d.id === 'test') return `Test day ${Math.min(5, d.day!(Math.min(s.i, (d.balls ?? 1) - 1)))} · ball ${Math.min(s.i + 1, d.balls!)}/${d.balls}`;
  const short = d.id === 'career' ? TIERS[d.tier ?? 0].name.replace('cricket', '').trim() : d.id === 'daily' ? 'Daily' : d.id === 'tutorial' ? 'Tutorial' : d.name;
  if (d.balls) return `${short} · ball ${Math.min(s.i + 1, d.balls)}/${d.balls}`;
  return null;
}

/** The menus: on by default (?menu=0 drops straight into endless play, as before). */
const MENU = params.get('menu') !== '0' && !DEMO;
/** The teams are asked for at the start of every match, the last ones already picked (the user's call, 22 December
 *  2026); they hold for the match, and Settings changes them in between. Not for drills or the tutorial, nor when the
 *  address names them or there is no menu (the design views and tests). */
const askTeams = (m: ModeDef) => MENU && !params.has('bat') && m.id !== 'drill' && m.id !== 'tutorial';
/** Dress both sides in the picked teams (their kits on the players, their colours on the app); then the next ball
 *  unless a match is about to start (it sets its own). */
async function switchTeams(bat: string, bowl: string, prepareAfter = true) {
  if (bat === state.batting && bowl === state.bowling) return;
  state.batting = bat;
  state.bowling = bowl;
  applyTeamColours();
  delivery = null;
  setMode('idle');
  const slow = setTimeout(() => menu.toast('Dressing the teams', `${TEAM_BY_ID[bat].name} v ${TEAM_BY_ID[bowl].name}`), 350);
  const done = await loadTeams();
  clearTimeout(slow);
  menu.untoast();
  if (done && prepareAfter && !session) prepare();
}
const menu = createMenu(screen, () => profile, {
  start: (m) => {
    if (!askTeams(m)) { void startSession(m); return; }
    menu.teams(async (bat, bowl) => {
      profile.settings.batting = bat;
      profile.settings.bowling = bowl;
      save();
      await switchTeams(bat, bowl, false);
      void startSession(m);
    }, () => menu.home());
  },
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

// ---- the Android app's back button, and leaving the app (the app calls these; a browser tab going out of sight too)
const appHooks = window as unknown as { ucBack?: () => boolean; ucPause?: () => void; ucResume?: () => void };
/** Back: a menu's own back arrow (or Resume, or Menu on a summary); in a match, the pause menu. False on the home
 *  screen, so the app goes to the background. */
appHooks.ucBack = () => {
  const m = screen.querySelector('.menu.on');
  if (m) {
    const b = m.querySelector<HTMLElement>('.mback, [data-go="resume"], [data-go="home"]');
    if (b) {
      b.click();
      return true;
    }
    return !!m.querySelector('.mtip'); // a drill's tip waits for its own button
  }
  if (session) {
    paused = true;
    menu.pause();
    return true;
  }
  return false;
};
/** Out of sight: a match pauses, and the sound sleeps until it is back. */
appHooks.ucPause = () => {
  if (session && !menu.open) {
    paused = true;
    menu.pause();
  }
  sfx.sleep(true);
};
appHooks.ucResume = () => sfx.sleep(false);
document.addEventListener('visibilitychange', () => (document.hidden ? appHooks.ucPause!() : appHooks.ucResume!()));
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
  /** Run-outs: the bat is grounded this long after (+, out) or before (-, not out) the bails come off; thrown to
   *  the keeper or direct at the stumps, and by whom. */
  margin?: number;
  roKind?: RunoutKind;
  roFrom?: string;
  /** Run-outs: how the runner gets home (slide, dive, fall); one at random if absent. */
  roStyle?: string;
  incident?: Incident;
  /** Caught behind: an edge, a clean miss, or a miss with a noise (the bat brushing the pad) as it goes by. */
  nick?: NickKind;
  /** Stumping: the keeper's pause between the take and the bails (s); where the back foot comes down, from the
   *  popping crease (m; negative is behind it, in); 'stays': he never leaves his ground. */
  pause?: number;
  crease?: number;
  stays?: boolean;
  /** Wide: how far the ball's inner edge passes outside (+) or inside (-) the line (m); the off side (the 89 cm
   *  guideline) or the leg side (the protected area's marker line, 1 ft from the middle stump); else either. */
  wideBy?: number;
  wideSide?: 'off' | 'leg';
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
    fielding!.setTime(time, { ...FIELD_SET, signal: signal ?? undefined, react: reactField ?? undefined });
    runout.setTime(time, reactField ?? undefined);
    return null;
  }
  const d = delivery!;
  if (bowler && bowlerBaseSet) bowler.root.position.copy(bowlerBase);
  const ph = d.setTime(time, cam);
  const b = behind;
  fielding?.setTime(time, keeperClock(d, b));
  if (backup) poseBackup(time);
  poseBowlerAppeal(time);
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
      format: formatFor(session?.def), day: session?.def.id === 'test' ? 1 : undefined, venue: match.venue,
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
  endReact();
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
  backup = null;
  wicketAtBowler().knock(null);
  wicketAtBowler().setLit(false);
  ooh = null;
  hud.setCallWords(null);
  current = spec.incident
    ?? (state.incident === 'mixed' ? pickIncident(Math.random(), match.format === 'Test') : (state.incident as Incident));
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
  // (difficult: the quicks, at 155 km/h and more; the user's call)
  const fierce = veryClose(difficulty());
  // difficult plays without umpire's call (ball tracking reads OUT or NOT OUT), save where a mode teaches it
  drsRules.umpiresCall = session?.def.umpiresCall ?? !fierce;
  const kindAsked = current === 'stumping' ? 'spin' : current === 'caught' || current === 'wide' ? 'pace'
    : spec.kind ?? pickKind();
  const variationAsked = spec.variation ?? (state.variation === 'auto' ? undefined : (state.variation as Variation));
  // what is bowled (the user's call, 22 December 2026): the googly, the leg break, the off break and pace, one ball in
  // four each, unless the ball, the mode or the panel picks the delivery or the bowler (the drills, the tutorial, the
  // daily challenge); a kind already settled (the keeper back for the quicks, up for the spinners) shares out its own
  const share = variationAsked || spec.bowler || spec.case || session?.def.id === 'drill' || session?.def.id === 'tutorial'
    ? null : pickShare(kindAsked);
  const kindWant = share ? (share === 'pace' ? 'pace' : 'spin') : kindAsked ?? (fierce ? 'pace' : undefined);
  // (the spin shares from the right-arm spinners: a left-armer's off break is slow left-arm, his leg break wrist-spin)
  const armWant = spec.arm ?? (state.arm === 'auto' ? (share && share !== 'pace' ? 'R' : undefined) : (state.arm as Arm));
  const variation = variationAsked ?? (share && share !== 'pace' ? share : undefined);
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
  const shotWant = current === 'caught' || current === 'noball' ? 'defence' : current === 'backup' ? 'drive' : current === 'wide' ? 'leave'
    : current === 'stumping' ? (spec.stays ? 'defence' : 'lunge')
    : (spec.shot ?? (state.shot !== 'auto' ? (state.shot as Shot)
      : r0 < 0.12 ? 'leave' : r0 < 0.27 ? 'back' : 'defence'));
  const shot: Shot = hasShot(shotWant) ? shotWant : 'defence';
  // the front foot (a no-ball moves the bowler, and his release, up the pitch), then the generator: the kind of
  // shout, and a delivery that produces it
  const rig = rigFor(kind, bw.arm, hand, shot);
  foot = frontFoot(rig, current === 'noball', spec.noBall);
  rig.release.z += foot.shift;
  // an inside edge is worth checking when the ball would otherwise have been out: mostly stage those
  const edgeWant: EdgeKind | null = !lbw ? null : spec.edge !== undefined ? spec.edge
    : state.edge !== 'auto' ? (state.edge === 'none' ? null : (state.edge as EdgeKind))
    : Math.random() < 0.13 ? (['bat', 'bat', 'pad', 'miss'] as const)[Math.floor(Math.random() * 4)] : null;
  // (behind the stumps: a line that goes on past off stump)
  const want = !lbw ? 'missingOff' as CaseId
    : spec.case ?? (state.shout === 'auto' ? (edgeWant && Math.random() < 0.7 ? 'plumb' : undefined) : (state.shout as CaseId));
  // (on the back foot: no full tosses, yorkers or long strides down the pitch; finer margins as the umpire rises)
  // difficult: a quick bowls 155-163 km/h with no slower ball, and only the very closest shouts
  const sbw: Bowler = fierce && bw.kind === 'pace'
    ? { ...bw, pace: [155, 163], mix: Object.fromEntries(Object.entries(bw.mix).filter(([k]) => k !== 'slower')) as Bowler['mix'] } : bw;
  staged = stageShout(rig, sbw, session?.cond ?? conditions(match), {
    want, variation: variation && sbw.mix[variation] ? variation : undefined, hand, round, noShot: shot === 'leave',
    weights: { ...difficultyWeights(difficulty()), ...(shot === 'back' ? { fullToss: 0, yorker: 0, longWay: 0 } : {}) },
    tight: fierce,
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
  if (current === 'backup') {
    backup = stageBackup();
    if (!backup) {
      prepareBall({ ...spec, incident: 'lbw' });
      return;
    }
  }
  if (!lbw && current !== 'noball' && current !== 'backup') {
    behind = stageBehind(current as 'caught' | 'wide' | 'stumping', spec, hand, kind, shot);
    if (!behind) {
      // this match-up can't give it: once more from over the wicket, then an lbw shout instead
      prepareBall(spec.tries ? { ...spec, incident: 'lbw' } : { ...spec, round: false, tries: 1 });
      return;
    }
    ooh = nearMiss(delivery, behind);
  }
  const got = delivery.plan.drs, exp = staged.preview.drs;
  if (lbw && (got.pitching !== exp.pitching || got.impact !== exp.impact || got.wickets !== exp.wickets)) {
    console.warn('staged ball reads differently when bowled', exp, got);
  }
  signal = null;
  appealAt = appealTime();
  setupBowlerAppeal();
  t = 0;
  pose(0, camera);
  setMode('idle');
  appealed = false;
  released = false;
  hud.setBall(null);
  if (current === 'noball') {
    appealed = true; // (no appeal: the call is the umpire's own)
    nbT = footLand() - NB_LEAD;
    pose(nbT);
    footCam(0);
  }
  review = null;
  endReviewView();
  hud.setPrompt(false);
  hud.setBadge(matchNew ? `${match.format} · ${VENUES[match.venue].name} · ${match.pitch.name}` : overNew ? 'New over' : null);
  matchNew = overNew = false;
  pressureNow = pressure(match);
  hud.setTag(pressureNow, true);
  DECIDE_SECS = decideSecs();
  hud.setPhase('delivery');
  showScore();
  hud.drawMap(null);
}
/** One ball in four each: the googly, the leg break, the off break, and pace (whatever the quick bowls). */
const SHARES = ['pace', 'googly', 'legbreak', 'offbreak'] as const;
function pickShare(kind?: BowlerKind): (typeof SHARES)[number] {
  const of = SHARES.filter((s) => !kind || (kind === 'pace') === (s === 'pace'));
  return of[Math.floor(Math.random() * of.length)];
}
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
  /** A wide: the ball's centre where it crossed the popping crease, when, and its inner edge from middle stump;
   *  the line it was judged against (m from middle stump) and whether that was the leg side's. */
  wide?: { x: number; t: number; edge: number; line: number; leg: boolean };
  /** A stumping: the back foot as the bails came off: its lowest point above the turf, and how far behind the line
   *  (+) the rearmost part of it on the turf was (null: none of it on the turf). */
  stump?: { lift: number; behind: number | null; footX: number; stays: boolean; footZ: [number, number] };
}
let behind: Behind | null = null;
/** This ball's near miss, when the crowd goes "oooh" at it (delivery time) and how strongly. */
let ooh: { t: number; strength: number } | null = null;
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
    appeal: appealAt ?? undefined,
    signal: signal ?? undefined,
    react: reactField ?? undefined,
  };
}

// ---- the appeal: the bowler, the keeper, the slips and the ring go up --------------------------------------------
/** When the shout goes up (delivery time), or null for no appeal: an LBW as the ball hits the pad, a catch or a
 *  stumping as the keeper has it or breaks the wicket, the run-out at the bowler's end as the bails come off. A wide
 *  and a no-ball get none. */
let appealAt: number | null = null;
function appealTime(): number | null {
  if (!delivery || current === 'noball') return null;
  if (backup) return backup.tHit + 0.1;
  if (behind) return behind.kind === 'wide' ? null : (behind.tHit ?? behind.tTake) + 0.05;
  return delivery.tImpact + 0.12;
}
/** The bowler's appeal: 'appeal' branches from his follow-through (bowler.json appeal.branch) and turns him round to
 *  the umpire. The delivery's clip cross-fades into it, and his root moves by the difference between the two clips'
 *  pelvis positions at that moment, so the switch neither slides nor jumps him. */
interface BowlAppeal { t0: number; act: THREE.AnimationAction; bowl: THREE.AnimationAction; delta: THREE.Vector3; dur: number }
let bowlAppeal: BowlAppeal | null = null;
const bowlerBase = new THREE.Vector3();
let bowlerBaseSet = false;
const BOWL_FADE = 0.3;
function setupBowlerAppeal() {
  bowlAppeal = null;
  const b = bowler, d = delivery;
  if (!b || !d) return;
  bowlerBase.copy(b.root.position);
  bowlerBaseSet = true;
  const bowlClip = b.clips.find((c) => c.name === 'bowl');
  const bowlAct = bowlClip ? b.mixer!.existingAction(bowlClip) : null;
  if (bowlAct) bowlAct.setEffectiveWeight(1); // (an earlier appeal faded it out)
  const clip = b.clips.find((c) => c.name === 'appeal');
  if (appealAt === null || !clip || !bowlAct) return;
  const act = b.mixer!.clipAction(clip);
  act.setLoop(THREE.LoopOnce, 1);
  act.clampWhenFinished = true;
  act.play();
  act.paused = true;
  // the pelvis where the delivery has it at the shout, and where the appeal starts it
  const pel = b.root.getObjectByName('pelvis')!;
  act.setEffectiveWeight(0);
  d.setTime(appealAt);
  b.root.updateMatrixWorld(true);
  const A = pel.getWorldPosition(new THREE.Vector3());
  bowlAct.setEffectiveWeight(0);
  act.time = 0;
  act.setEffectiveWeight(1);
  b.mixer!.update(0);
  b.root.updateMatrixWorld(true);
  const B = pel.getWorldPosition(new THREE.Vector3());
  bowlAct.setEffectiveWeight(1);
  act.setEffectiveWeight(0);
  b.mixer!.update(0);
  bowlAppeal = { t0: appealAt, act, bowl: bowlAct, delta: A.sub(B).setY(0), dur: clip.duration };
}
function poseBowlerAppeal(time: number) {
  const a = bowlAppeal;
  if (!a || !bowler) return;
  const w = THREE.MathUtils.smoothstep(time, a.t0, a.t0 + BOWL_FADE);
  a.bowl.setEffectiveWeight(1 - w);
  a.act.time = THREE.MathUtils.clamp(time - a.t0, 0, a.dur - 1e-4);
  a.act.setEffectiveWeight(w);
  bowler.mixer!.update(0);
  bowler.root.position.addScaledVector(a.delta, w);
}

// ---- the umpire's answer: a TV close-up of him at the bowler's end as the call is made, before the review --------
/** Every call gets its signal (the user, 22 December 2026: "the umpire must give out (finger raised) or not out
 *  (shake of head) when user selects out or not out"): the finger straight up for out (now and then Billy Bowden's
 *  crooked one), the head shake for not out (a fair ball and a ball not wide too), both arms out for a wide, one arm
 *  out for a no-ball; in run-outs and in time attack as well. With no call (the clock ran out) the head shake, as the
 *  batter stays; none for a run-out, a wide or a no-ball left uncalled. */
let signal: { clip: SignalClip; t0: number } | null = null;
let signalCall: 'out' | 'notout' | null = null;
const SIGNAL_SECS: Record<SignalClip, number> = { out: 1.5, out_bent: 1.6, notout: 1.5, wide: 1.5, noball: 1.5 };
const BOWDEN = 0.2; // the share of outs given with the crooked finger
function signalFor(c: 'out' | 'notout' | null): SignalClip | null {
  if ((!delivery && !runout) || !fielding) return null;
  const u = fielding.umpireBowlerEnd.drive;
  if (!u.has('notout')) return null;
  const noBall = current === 'noball' && !runout, wide = behind?.kind === 'wide' && !runout;
  if (c === null) return runout || noBall || wide ? null : 'notout';
  if (c === 'notout') return 'notout';
  if (noBall) return u.has('noball') ? 'noball' : 'out';
  if (wide) return 'wide';
  return u.has('out_bent') && Math.random() < BOWDEN ? 'out_bent' : 'out';
}
/** How long the close-up holds (shorter in time attack, where the next ball can't wait). */
const signalSecs = (clip: SignalClip) => SIGNAL_SECS[clip] * (session?.def.quick ? 0.75 : 1);
/** The live time the action has reached (a replay winds the clock back; the field carried on meanwhile). */
function liveTime() {
  if (runout) return mode === 'replay' ? Math.min(runout.tHit + 0.7, runout.duration) : t;
  if (current === 'noball') return nbT; // the front-foot view runs on its own clock
  if (mode !== 'replay') return t;
  if (backup) return backup.tHit + 0.7;
  return Math.min(tMoment() + modeT, delivery!.duration);
}
function beginSignal(c: 'out' | 'notout' | null, clip: SignalClip) {
  t = liveTime();
  signal = { clip, t0: t };
  signalCall = c;
  sigSide = 0;
  setMode('signal');
  hud.setPrompt(false);
  hud.setBadge(null);
  hud.setPhase('review'); // the buttons and the strip tuck away: just the umpire
  hud.clearReview();
  pose(t);
  signalCam(0);
}
const SIG_DIST = 15;                       // the camera's distance from the umpire
const SIG_ANG = THREE.MathUtils.degToRad(40); // and its angle off the pitch line (the bowler stands on the line)
let sigSide = 0;
function signalCam(k: number) {
  const u = fielding!.umpireBowlerEnd.p.root.position;
  // three-quarters on from in front, at chest height: the broadcast's long lens on his face and hands (wider for the
  // wide signal, to get both arms in), on whichever side leaves the bowler and the non-striker furthest out of shot
  const at = (side: number, d: number) =>
    sigP.set(u.x + side * Math.sin(SIG_ANG) * d, 1.95, u.z - Math.cos(SIG_ANG) * d);
  if (!sigSide) {
    const others = [bowler?.root, fielding!.nonStriker?.p.root].filter((r): r is THREE.Object3D => !!r).map((r) => {
      r.updateMatrixWorld(true);
      return r.getObjectByName('pelvis')!.getWorldPosition(new THREE.Vector3());
    });
    let best = -1;
    for (const side of [1, -1]) {
      const c = at(side, SIG_DIST);
      const dir = sigD.set(u.x - c.x, 0, u.z - c.z).normalize();
      let clear = Infinity; // the smallest angle between a figure and the line to the umpire, seen from the camera
      for (const o of others) {
        const rx = o.x - c.x, rz = o.z - c.z;
        const along = rx * dir.x + rz * dir.z;
        if (along <= 0.5 || along >= SIG_DIST - 0.3) continue;
        clear = Math.min(clear, Math.abs(rx * dir.z - rz * dir.x) / along);
      }
      if (clear > best) { best = clear; sigSide = side; }
    }
  }
  // wider for the arms out (wide, no-ball) to get the hands in; tighter for the head shake
  const clip = signal?.clip;
  const arms = clip === 'wide' || clip === 'noball';
  camera.position.copy(at(sigSide, SIG_DIST - 0.6 * k));
  // (the finger: aimed a little high, so the raised hand sits clear of the chips along the top)
  camera.fov = (arms ? 15 : clip === 'notout' ? 6.6 : 8.6) - 0.3 * k;
  camera.lookAt(u.x, arms ? 1.3 : clip === 'notout' ? 1.5 : 1.6, u.z);
  camera.updateProjectionMatrix();
}
const sigP = new THREE.Vector3(), sigD = new THREE.Vector3();
function stepSignal(dt: number) {
  t = Math.min(t + dt, (runout ?? delivery)!.duration);
  pose(t);
  const secs = signalSecs(signal!.clip);
  signalCam(Math.min(1, modeT / secs));
  if (modeT >= secs) startReview(signalCall);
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
const gA = new THREE.Vector3(), gB = new THREE.Vector3(), gC = new THREE.Vector3(), gL = new THREE.Vector3(), gR = new THREE.Vector3();
function glovesNow(out: THREE.Vector3) {
  const k = fielding!.keeper.p.root;
  k.updateMatrixWorld(true);
  // each glove's palm (the finger roots' middle); the ball between them while they're together, and in the right
  // glove once they come apart (the appeal: both gloves up, the ball held high in one)
  const palm: THREE.Vector3[] = [];
  for (const s of ['l', 'r']) {
    const h = k.getObjectByName(`hand_${s}`);
    const p = s === 'l' ? gL : gR;
    if (!h) { palm.push(p.set(0, 0, 0)); continue; }
    const kids = h.children.filter((c) => (c as THREE.Bone).isBone);
    if (!kids.length) { palm.push(h.getWorldPosition(p)); continue; }
    p.set(0, 0, 0);
    for (const c of kids) p.add(c.getWorldPosition(gA));
    palm.push(p.multiplyScalar(1 / kids.length));
  }
  const apart = THREE.MathUtils.smoothstep(palm[0].distanceTo(palm[1]), 0.14, 0.24);
  out.copy(palm[0]).lerp(palm[1], 0.5 + 0.5 * apart);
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

/** Down the leg side the batter has walked across towards off before the ball (the shuffle the leg-side line is
 *  for), this far, so it goes past behind his legs. */
const LEG_SHUFFLE = 0.3;
/** A wide: the same ball aimed out past the batter so that it crosses the popping crease near the line: the off
 *  side's guideline, or down the leg side the protected area's marker line (the ICC's leg-side trial). */
function stageWide(spec: BallSpec, hand: Hand, bk: BowlerKind, shot: Shot): Behind | null {
  const rnd = Math.random;
  const leg = spec.wideSide ? spec.wideSide === 'leg' : rnd() < 0.4;
  // both sides judged against their wide guideline, 0.89 m from the middle stump (the protected area's 1 ft markers,
  // the leg side's line in the ICC's 2025 trial, aren't painted: the user's call, 22 December 2026)
  const line = FIELD.wideX;
  // (never within 2 cm of the line: closer than that no umpire's eye can split it; down the leg side never inside
  // the leg stump's line, where it would hit the stumps)
  const inside = leg ? Math.min(0.25, line - STUMP_HALF - 0.012) : 0.25;
  const by = spec.wideBy ?? (rnd() < 0.5
    ? -Math.min(inside, 0.02 + (rnd() < 0.75 ? rnd() * 0.1 : 0.1 + rnd() * 0.15))
    : 0.02 + (rnd() < 0.75 ? rnd() * 0.1 : 0.1 + rnd() * 0.15));
  const side = leg ? hand : -hand;
  if (leg) batter!.root.position.x -= hand * LEG_SHUFFLE;
  let wantX = side * (line + BALL_R + by); // the ball's centre at the popping crease
  const off = staged!.impactOffset?.clone() ?? new THREE.Vector3();
  let tc: number | null = null;
  // aimed to cross the popping crease there; down the leg side, should it then clip the leg stump on the way past
  // (another decision altogether), aimed out a little wider until it misses
  for (let pass = 0; pass < 3; pass++) {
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
    if (!leg) break;
    const ts = crossingTime(delivery!.plan, -FIELD.stumpsZ);
    const S = ts === null ? null : flightAt(delivery!.plan, ts, new THREE.Vector3());
    const short = S ? STUMP_HALF + 0.008 - (Math.abs(S.x) - BALL_R) : -1;
    if (!S || short <= 0 || S.y - BALL_R >= BAIL_TOP) break;
    wantX += side * short;
  }
  const d = delivery!;
  tc = crossingTime(d.plan, -FIELD.poppingZ);
  if (tc === null) { behindFail = 'wide: never reached the crease'; return null; }
  const X = flightAt(d.plan, tc, new THREE.Vector3());
  const edge = Math.abs(X.x) - BALL_R;
  if (X.x * side < 0 || !Number.isFinite(edge)) { behindFail = `wide: off line (x ${X.x.toFixed(2)})`; return null; }
  if (leg) {
    // past the leg stump, not into it: where it goes by the stumps, wholly outside them (or over the bails)
    const ts = crossingTime(d.plan, -FIELD.stumpsZ);
    const S = ts === null ? null : flightAt(d.plan, ts, new THREE.Vector3());
    if (S && Math.abs(S.x) - BALL_R < STUMP_HALF + 0.004 && S.y - BALL_R < BAIL_TOP) {
      behindFail = `wide: down leg but into the stumps (x ${S.x.toFixed(3)})`;
      return null;
    }
  }
  // on to the keeper standing back, who has moved across to take it
  const k = keeperBack(d.plan.impact, velAtImpact(d.plan));
  if (!k) { behindFail = 'wide: never came down to the keeper'; return null; }
  const T = k.T;
  const b: Behind = {
    kind: 'wide', nick: null, tTake: d.tImpact + T, tHit: null, truth: edge > line ? 'out' : 'notout',
    keeper: k.keeper, wide: { x: X.x, t: d.tRelease + tc, edge, line, leg },
  };
  fielding!.setTime(b.tTake, keeperClock(d, b));
  d.plan.rebound = carryTo(d.plan.impact, glovesNow(new THREE.Vector3()), T);
  return b;
}


/** Stage a run-out: the striker's end, keeper up, point with the ball, the non-striker coming back for the second. */
function prepareRunout(spec: BallSpec) {
  const f = fielding!;
  delivery = null;
  f.setField('pace');
  f.setTime(0, FIELD_SET);
  const wicket = ms.wickets.find((w) => w.root.name === 'wicket_batter')!;
  const ns = match.batters[1];
  kitBatter(f.nonStriker!.p, ns.name, ns.number, 1); // the run-out's slide is right-handed
  // how close: a bat's length in it on easy, a few centimetres on difficult (the slide covers ~6.4 m/s)
  const k = difficulty();
  const [lo, hi] = veryClose(k) ? [0.003, 0.016] : k >= 0.5 ? [0.012, 0.05] : [0.05, 0.14];
  const margin = spec.margin ?? (Math.random() < 0.5 ? -1 : 1) * (lo + Math.random() * (hi - lo));
  runout = createRunout(f, f.nonStriker!, ball, wicket, RUNOUT_META, {
    margin, kind: spec.roKind ?? (Math.random() < 0.5 ? 'direct' : 'keeper'), from: spec.roFrom, style: spec.roStyle,
  });
  if (DEMO) demoCall = Math.random() < 0.7 ? (runout.out ? 'out' : 'notout') : runout.out ? 'notout' : 'out';
  t = 0;
  pose(0);
  setMode('idle');
  appealed = false;
  review = null;
  endReviewView();
  hud.setPrompt(false);
  hud.setBadge('Run-out · striker\'s end');
  DECIDE_SECS = decideSecs();
  pressureNow = pressure(match);
  hud.setTag(pressureNow, true);
  hud.setPhase('delivery');
  showScore();
  hud.setBall(null);
  hud.drawMap(null);
}

/** The run-out's review: the side-on crease camera replays the slide at an eighth of the speed and freezes on the
 *  frame the bails lift (their LEDs light), with the bat either grounded behind the line or not. (The user's list,
 *  22 December 2026: "make replay speed for runout more slower"; it was a quarter.) */
const RO_LEAD = 0.75; // replay starts this long before the bails come off
const RO_RATE = 0.125;
const RO_BADGE = 'Replay · ⅛ speed';
/** The throw, from up behind the thrower down the line of it (a portrait screen holds him and the stumps, one
 *  above the other), closing in on the stumps as the ball arrives: at a third of the speed. */
const THROW_RATE = 1 / 3;
function throwCam(time: number) {
  const ro = runout!;
  const s = THREE.MathUtils.smoothstep((time - ro.tRelease) / ro.flight, 0, 1);
  const stumps = gA.set(0, 0.45, -FIELD.stumpsZ);
  const back = gB.copy(ro.origin).sub(stumps).setY(0).normalize();
  camera.position.copy(ro.origin).addScaledVector(back, 7.5).setY(3.4);
  camera.fov = 30 - 16 * s;
  camera.updateProjectionMatrix();
  camera.lookAt(gC.copy(ro.origin).setY(0.6).lerp(stumps, 0.55 + 0.45 * s));
}
/** The run-out's crease camera stays side-on at the line, so the line stands upright and a bat on it is on it, and
 *  only turns and zooms. The frozen frame holds the stumps and the bat's toe, however far short it is (a clear one is
 *  up to a metre). Before it, through the slow replay, it pans with the runner, wide enough for his head and his
 *  bat, so a dive or a fall is seen whole (the user's list, 22 December 2026). */
const creaseCam = { mid: 0, half: 0, h0: 0 };
const creaseView = () => VIEWS.crease.phone ?? VIEWS.crease;
/** A point's angle off the camera's line across the pitch: plus is to the left of the picture (up the pitch). */
function creaseAng(x: number, z: number) {
  const v = creaseView();
  return Math.atan2(z - v.pos[2], v.pos[0] - x);
}
function creaseAim(mid: number, half: number) {
  const v = creaseView();
  const cx = v.pos[0], cz = v.pos[2], d = Math.hypot(cx - v.target[0], cz - v.target[2]);
  camera.position.fromArray(v.pos);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) / camera.aspect));
  camera.updateProjectionMatrix();
  camera.lookAt(gC.set(cx - d * Math.cos(mid), v.target[1], cz + d * Math.sin(mid)));
}
function creaseShot() {
  const ro = runout;
  if (!ro) return;
  const v = creaseView();
  const a0 = creaseAng(v.target[0], v.target[2]);
  const h0 = Math.atan(Math.tan(THREE.MathUtils.degToRad(v.fov / 2)) * camera.aspect);
  let mid = a0, half = h0;
  const toe = ro.toe(ro.tHit, gA);
  if (Number.isFinite(toe.z)) {
    // the toe with some bat and glove behind it, and the stumps' far side
    const aL = creaseAng(toe.x, toe.z + 0.45), aR = creaseAng(0, -FIELD.stumpsZ - 0.12);
    if (aL > a0 + h0) {
      if (aL - h0 <= aR + h0) mid = aL - h0; // turning is enough
      else {
        mid = (aL + aR) / 2;
        half = (aL - aR) / 2;
      }
    }
  }
  Object.assign(creaseCam, { mid, half, h0 });
  // the replay's first frame, so the cut doesn't flash the frozen one first
  pose(ro.tHit - RO_LEAD);
  creaseFollow(ro.tHit - RO_LEAD);
}
function creaseFollow(time: number) {
  const ro = runout;
  if (!ro || !fielding) return;
  const root = fielding.nonStriker.p.root;
  root.updateMatrixWorld(true);
  const head = root.getObjectByName('head')?.getWorldPosition(gA), pel = root.getObjectByName('pelvis')?.getWorldPosition(gB);
  if (!head || !pel) return;
  const c = creaseAng(pel.x, pel.z - 0.3);
  const aL = creaseAng(head.x, head.z + 0.4);
  const toe = ro.toe(time, gC);
  const aR = Number.isFinite(toe.z) ? creaseAng(toe.x, toe.z - 0.4) : creaseAng(pel.x, pel.z - 0.9);
  const half = Math.max(creaseCam.h0, aL - c, c - aR);
  const w = THREE.MathUtils.smoothstep(time, ro.tHit - 0.3, ro.tHit);
  creaseAim(THREE.MathUtils.lerp(c, creaseCam.mid, w), THREE.MathUtils.lerp(half, creaseCam.half, w));
}
function stepRunoutReview(dt: number) {
  const r = review!, ro = runout!;
  if (r.stage === 'throw') {
    r.t += dt;
    const t0 = ro.tRelease - 0.35;
    const tt = Math.min(t0 + r.t * THROW_RATE, ro.tHit + 0.5);
    pose(tt);
    throwCam(tt);
    if (tt >= ro.tHit && !r.done.has('thud')) {
      r.done.add('thud');
      sfx.stumps();
    }
    if (tt >= ro.tHit + 0.5) {
      r.stage = 'track';
      r.t = 0;
      hud.setBadge(RO_BADGE);
      setView('crease');
      creaseShot();
    }
    return false;
  }
  r.t += dt;
  if (!react?.on) {
    const tt = Math.min(ro.tHit - RO_LEAD + r.t * RO_RATE, ro.tHit);
    pose(tt);
    creaseFollow(tt);
  }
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
  return held >= 0.6 + HOLD_SECS + holdBoost;
}

/** The review is over: the next ball, or the end of the game. */
function nextAfterReview() {
  ballNo++;
  // Hot Streak, the run just ended: keep it with a Streak Saver, or start again
  if (session?.def.id === 'streak' && session.over && session.lost > 0) {
    const s = session, lost = s.lost;
    s.lost = 0;
    setMode('idle');
    paused = true;
    menu.streakOffer(lost, () => {
      s.over = false;
      s.lives = 1;
      streak = lost;
      hud.setStreak(streak);
      hud.setMode(modeLine());
      paused = false;
      prepareNext();
    }, () => {
      paused = false;
      endSession();
    });
    return;
  }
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
const KIND_WORD: Record<Incident, string> = { lbw: 'LBW', runout: 'RUN OUT', caught: 'CAUGHT BEHIND', stumping: 'STUMPING', wide: 'WIDE', noball: 'FRONT FOOT', backup: 'RUN OUT' };
function screenPending() {
  const what = runout ? 'RUN OUT' : KIND_WORD[current];
  if (session?.def.reviews === false) ms.bigScreen.show('REPLAY', what, "NO DRS · THE UMPIRE'S CALL STANDS", '#ffcf33');
  else ms.bigScreen.show('DECISION PENDING', what, 'TV UMPIRE · REPLAYS', '#ffcf33');
  crowd?.excite(0.3); // a murmur: everyone watching the screen
}
/** After a wicket or an overturned call: from across the ground, the big screen on the stand and the crowd on its
 *  feet, inside the time the decision is held anyway (the final decision stays on screen; the panels step aside).
 *  Every other time, starting with the first, it is the fans waving their "AVAILABLE FOR PROMOTION" banner under
 *  the screen instead, close on a long lens (the user, 22 December 2026: a waving banner in the audience). */
let crowdShot: { t: number; on: boolean; banner: boolean } | null = null;
let crowdShots = 0;
const CROWD_SHOT_AT = 1.3;
/** The banner from across the ground, over the players' heads, wide enough for the fans either side of it. */
function bannerCam(k: number) {
  const b = ms.fanBanners.list[0];
  const D = 140;
  camera.position.set(b.centre.x + b.normal.x * D, 7, b.centre.z + b.normal.z * D);
  const half = Math.atan(b.width / 0.62 / 2 / D);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) / camera.aspect)) * (1 - 0.1 * k);
  camera.updateProjectionMatrix();
  camera.lookAt(b.centre.x, b.centre.y + 0.1, b.centre.z);
}
function stepCrowdShot(dt: number) {
  const c = crowdShot;
  if (!c || mode !== 'review') return;
  c.t += dt;
  if (c.t < CROWD_SHOT_AT) return;
  const S = ms.bigScreen.mesh.position;
  if (!c.on) {
    c.on = true;
    hud.el.classList.add('cutaway');
    hawk.setVisible(false);
    setOpacity(batter, 1);
    setOpacity(bowler, 1);
    fielding?.setOpacity(1);
  }
  // a slow push in on a long lens from the far boundary, aimed between the screen and the crowd under it (the
  // screen stands on a roof at 50 m at the big bowls, on a low building at the open grounds)
  const k = Math.min(1, (c.t - CROWD_SHOT_AT) / 2.2);
  if (c.banner && ms.fanBanners.list.length) {
    bannerCam(k);
    return;
  }
  camera.position.set(-S.x * 0.66, 2.5, -S.z * 0.66);
  camera.fov = 30 - 3 * k;
  camera.updateProjectionMatrix();
  const top = new THREE.Box3().setFromObject(ms.bigScreen.mesh).max.y;
  camera.lookAt(S.x, Math.max(18, top * 0.55), S.z);
}
function endCrowdShot() {
  crowdShot = null;
  hud.el.classList.remove('cutaway');
}

// ---- the players' reaction to a wrong call -----------------------------------------------------------------------
/** The user's list, 22 December 2026: "for every wrong call for batter (the batter must throw his bat brutally on
 *  ground, slap his forehead, must be very angry ...) for bowler he should kick in air, the fielders must do angry
 *  reactions to the umpire, make such scenes". Once the decision has been up a moment the picture cuts to them, in
 *  place of the crowd shot. Given out wrongly, the batter smashes his bat into the turf, slaps his helmet and stands
 *  hands on hips (batter.json rage; the bat leaves his hands and flies on by itself, rage.bat). A wrong not-out, or a
 *  wide or a no-ball called that wasn't one: the bowler kicks the air (kick), then the keeper and the slips fume
 *  (angry). In a run-out the runner rages, or the field fumes. */
type ReactWho = 'batter' | 'bowler' | 'field';
interface ReactScene {
  who: ReactWho; t: number; on: boolean;
  /** The delivery time the scene poses everyone from (past their appeals). */
  base: number;
  /** The batter who rages (the striker, or the run-out's runner). */
  player?: Player;
  /** The striker's rage or the bowler's kick, on their own mixers. */
  act?: THREE.AnimationAction;
  /** The root's shift onto the clip (the bowler from his appeal or his follow-through, the runner from his slide). */
  delta: THREE.Vector3;
  /** The bat once it leaves his hands: moved off its socket onto a holder under the skeleton. */
  bat?: { obj: THREE.Object3D; socket: THREE.Object3D; holder: THREE.Object3D };
  /** Puts the mixer's weights back as they were. */
  restore?: () => void;
  /** The shot (the second one: the bowler's scene cuts from him to the slips). */
  cam: { from: THREE.Vector3; at: THREE.Vector3; fov: number; from2?: THREE.Vector3; at2?: THREE.Vector3; fov2?: number };
}
let react: ReactScene | null = null;
/** Delivery time the keeper and the fielders start fuming (fielding's Clock.react), during a scene. */
let reactField: number | null = null;
/** Extra seconds the decision holds while a scene plays. */
let holdBoost = 0;
const REACT_AT = 0.7;                                   // after the decision is up
const REACT_SECS: Record<ReactWho, number> = { batter: 3.4, bowler: 4.4, field: 3.4 };
const KICK_CUT = 1.9;                                   // the bowler's kick, then the slips
interface RageMeta { duration: number; release: number; bat?: number[][] }
const RAGE = batterJson.clips.rage as RageMeta | undefined;
const hasClip = (p: Player | null | undefined, name: string) => !!p?.clips.some((c) => c.name === name);

/** Who reacts to the decision, if anyone: only to a wrong call, and only when the decision holds long enough. */
function reactionTo(f: FinalView): ReactWho | null {
  if (f.correct || f.void || HOLD_SECS < 3) return null;
  const given = f.given ?? 'notout';
  if (!runout && (current === 'wide' || current === 'noball')) return given === 'out' && hasClip(bowler, 'kick') ? 'bowler' : null;
  if (given === 'out') return hasClip(runout ? fielding?.nonStriker?.p : batter, 'rage') ? 'batter' : null;
  if (runout) return fielding?.keeper.drive.has('angry') ? 'field' : null;
  return hasClip(bowler, 'kick') ? 'bowler' : null;
}
function newReaction(who: ReactWho): ReactScene {
  return { who, t: 0, on: false, base: 0, delta: new THREE.Vector3(), cam: { from: new THREE.Vector3(), at: new THREE.Vector3(), fov: 32 } };
}
/** Every action of a player at its weight now, to put back after the scene. */
function holdWeights(p: Player, act: THREE.AnimationAction) {
  const saved = p.clips.map((c) => p.mixer!.existingAction(c)).filter((a): a is THREE.AnimationAction => !!a && a !== act)
    .map((a) => [a, a.getEffectiveWeight()] as const);
  return () => {
    act.stop();
    for (const [a, w] of saved) a.setEffectiveWeight(w);
  };
}
/** One clip alone on a player's mixer, at time `time`. */
function soloClip(p: Player, act: THREE.AnimationAction, time: number) {
  for (const c of p.clips) {
    const a = p.mixer!.existingAction(c);
    if (a && a !== act) a.setEffectiveWeight(0);
  }
  act.time = THREE.MathUtils.clamp(time, 0, act.getClip().duration - 1e-4);
  act.setEffectiveWeight(1);
  p.mixer!.update(0);
}
function playOnce(p: Player, name: string) {
  const act = p.mixer!.clipAction(p.clips.find((c) => c.name === name)!);
  act.setLoop(THREE.LoopOnce, 1);
  act.clampWhenFinished = true;
  act.play();
  act.paused = true;
  return act;
}
const rP = new THREE.Vector3(), rQ = new THREE.Quaternion(), rQ2 = new THREE.Quaternion();
/** The bat from the moment he lets go: rage.bat's samples (armature space, 30 a second), held at the last. */
function batFlight(r: ReactScene, rt: number) {
  const path = RAGE?.bat;
  if (!path?.length || !r.player) return;
  if (!r.bat) {
    const socket = r.player.root.getObjectByName('bat_socket'), skel = r.player.root.getObjectByName('Skeleton');
    const obj = socket?.children[0];
    if (!socket || !skel || !obj) return;
    const holder = new THREE.Object3D();
    skel.add(holder);
    r.bat = { obj, socket, holder };
  }
  const { obj, socket, holder } = r.bat;
  if (rt < RAGE!.release) {
    if (obj.parent !== socket) socket.add(obj);
    return;
  }
  if (obj.parent !== holder) holder.add(obj);
  let i = 0;
  while (i < path.length - 2 && path[i + 1][0] <= rt) i++;
  const a = path[i], b = path[Math.min(i + 1, path.length - 1)];
  const k = b[0] > a[0] ? THREE.MathUtils.clamp((rt - a[0]) / (b[0] - a[0]), 0, 1) : 0;
  // armature space (z up) to the skeleton node's (y up): (x, y, z) -> (x, z, -y); quaternions [w, x, y, z] alike
  holder.position.set(a[1] + (b[1] - a[1]) * k, a[3] + (b[3] - a[3]) * k, -(a[2] + (b[2] - a[2]) * k));
  rQ.set(a[5], a[7], -a[6], a[4]);
  rQ2.set(b[5], b[7], -b[6], b[4]);
  holder.quaternion.slerpQuaternions(rQ, rQ2, k);
}
function poseRage(r: ReactScene, rt: number) {
  const p = r.player!;
  if (runout) {
    fielding!.nonStriker!.drive.apply([{ clip: 'rage', t0: 0 }], rt);
    p.root.position.add(r.delta); // (the run-out places him for his slide every frame)
  } else soloClip(p, r.act!, rt);
  batFlight(r, rt);
}
function poseKick(r: ReactScene, rt: number) {
  soloClip(bowler!, r.act!, rt);
  bowler!.root.position.copy(bowlerBase).add(r.delta);
}
/** The keeper and the slips, from the off side and up a little: they stand around him, so the batter (in front of
 *  them) is behind the camera or out of the frame. In a run-out, the keeper up at the stumps and the thrower. */
function slipsShot(): { from: THREE.Vector3; at: THREE.Vector3; fov: number } {
  const f = fielding!;
  if (runout) {
    const k = f.keeper.p.root.position, th = f.at(runout.from).p.root.position;
    const near = k.distanceTo(th) < 14;
    const c = near ? k.clone().lerp(th, 0.5) : k.clone();
    const away = near ? new THREE.Vector3(th.z - k.z, 0, k.x - th.x).normalize() : new THREE.Vector3(-0.8 * f.hand, 0, 0.6);
    if (away.z < 0) away.negate(); // from the bowler's end side (+Z), not from behind the keeper
    const dist = near ? 6 + 0.9 * k.distanceTo(th) : 8;
    return { from: c.clone().addScaledVector(away, dist).setY(2.2), at: c.clone().setY(0.95), fov: near ? 30 : 26 };
  }
  const who = [f.keeper, f.at('first slip'), f.at('second slip')];
  const c = new THREE.Vector3();
  for (const w of who) c.add(w.p.root.position);
  c.multiplyScalar(1 / who.length);
  const off = -f.hand; // the off side is -X for a right-hander
  const a = THREE.MathUtils.degToRad(50);
  return { from: c.clone().add(new THREE.Vector3(off * Math.sin(a) * 15, 3.2, Math.cos(a) * 15)), at: c.clone().setY(1.05), fov: 22 };
}
function startReact(r: ReactScene) {
  hud.el.classList.add('cutaway');
  hud.setBadge(null);
  hud.edgeTrace(null);
  hawk.setVisible(false);
  showWideMarks(null);
  ball.trail(null);
  ball.mesh.visible = true;
  setOpacity(batter, 1);
  setOpacity(bowler, 1);
  fielding?.setOpacity(1);
  // ball tracking's bails go back on (they came off in the prediction); a wicket really broken stays broken
  if (!runout && !behind && !backup) wicketAtBat().knock(null);
  r.base = runout ? Math.min(Math.max(t, runout.tHit + 1.5), runout.duration)
    : Math.max(t, (appealAt ?? delivery!.tImpact) + 2.6);
  reactField = r.who === 'bowler' ? r.base + 1.3 : r.who === 'field' ? r.base + 0.1 : null;
  pose(r.base);
  const up = new THREE.Vector3();
  if (r.who === 'batter') {
    const p = (r.player = runout ? fielding!.nonStriker!.p : batter!);
    const pel = p.root.getObjectByName('pelvis')!;
    if (!runout) {
      r.act = playOnce(p, 'rage');
      r.restore = holdWeights(p, r.act);
    }
    p.root.updateMatrixWorld(true);
    const A = pel.getWorldPosition(new THREE.Vector3());
    poseRage(r, 0);
    p.root.updateMatrixWorld(true);
    if (runout) {
      r.delta.copy(A).sub(pel.getWorldPosition(up)).setY(0);
      pose(r.base);
      poseRage(r, 0);
      p.root.updateMatrixWorld(true);
    }
    // from in front of him and round towards the bowler's end, chest high: the bat lands between him and the camera
    const skel = p.root.getObjectByName('Skeleton') ?? p.root;
    const fwd = new THREE.Vector3(0, 0, 1).transformDirection(skel.matrixWorld).setY(0).normalize();
    const side = new THREE.Vector3(1, 0, 0).transformDirection(skel.matrixWorld).setY(0).normalize();
    const P = pel.getWorldPosition(new THREE.Vector3());
    const dir = fwd.clone().multiplyScalar(Math.cos(0.7)).addScaledVector(side, Math.sin(0.7)).normalize();
    r.cam = { from: P.clone().addScaledVector(dir, 6.8).setY(1.45), at: P.clone().addScaledVector(fwd, 0.35).setY(0.9), fov: 34 };
  } else if (r.who === 'bowler') {
    const b = bowler!;
    const pel = b.root.getObjectByName('pelvis')!;
    r.act = playOnce(b, 'kick');
    r.restore = holdWeights(b, r.act);
    if (bowlAppeal) r.delta.copy(bowlAppeal.delta); // the kick starts where the appeal ends, in the same frame
    else {
      // no appeal (a wide, a no-ball): from where his follow-through left him
      b.root.updateMatrixWorld(true);
      const A = pel.getWorldPosition(new THREE.Vector3());
      poseKick(r, 0);
      b.root.updateMatrixWorld(true);
      r.delta.copy(A).sub(pel.getWorldPosition(up)).setY(0);
    }
    poseKick(r, 0);
    b.root.updateMatrixWorld(true);
    // side on, as he kicks at the umpire: from the side away from the non-striker
    const P = pel.getWorldPosition(new THREE.Vector3());
    const U = fielding!.umpireBowlerEnd.p.root.position;
    const fwd = new THREE.Vector3(U.x - P.x, 0, U.z - P.z).normalize();
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
    const N = fielding!.nonStriker?.p.root.position;
    const s = N && (N.x - P.x) * side.x + (N.z - P.z) * side.z > 0 ? -1 : 1;
    const two = slipsShot();
    // (aimed a little behind his front, which keeps the non-striker, beyond him, out of the edge of the frame)
    r.cam = {
      from: P.clone().addScaledVector(side, 7.4 * s).addScaledVector(fwd, 0.8).setY(1.25),
      at: P.clone().addScaledVector(fwd, 0.1).setY(0.95), fov: 32, from2: two.from, at2: two.at, fov2: two.fov,
    };
  } else {
    const two = slipsShot();
    r.cam = { from: two.from, at: two.at, fov: two.fov };
  }
}
function stepReact(dt: number) {
  const r = react;
  if (!r || mode !== 'review') return;
  r.t += dt;
  if (r.t < REACT_AT) return;
  if (!r.on) {
    r.on = true;
    startReact(r);
  }
  const rt = r.t - REACT_AT;
  pose(r.base + rt);
  if (r.who === 'batter') poseRage(r, rt);
  else if (r.who === 'bowler') poseKick(r, rt);
  const two = !!r.cam.from2 && rt >= KICK_CUT;
  const from = two ? r.cam.from2! : r.cam.from, at = two ? r.cam.at2! : r.cam.at;
  // a slow push in on each shot
  const k = Math.min(1, (two ? rt - KICK_CUT : rt) / 3);
  camera.position.copy(from).lerp(at, 0.1 * k);
  camera.fov = two ? r.cam.fov2! : r.cam.fov;
  camera.updateProjectionMatrix();
  camera.lookAt(at);
}
function endReact() {
  const r = react;
  react = null;
  reactField = null;
  holdBoost = 0;
  if (!r) return;
  if (r.bat) {
    r.bat.socket.add(r.bat.obj);
    r.bat.holder.removeFromParent();
  }
  r.restore?.();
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
  stage: 'foot' | 'edge' | 'track' | 'final' | 'nick' | 'stump' | 'wide' | 'throw' | 'touch' | 'ground';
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
  // off a no-ball the batter can't be out LBW whatever ball tracking says (the front foot is the TV umpire's to
  // call, so an out given off a no-ball costs nothing)
  if (foot.noBall) {
    const correct = given === 'notout';
    const voided = foot.noBall && given === 'out';
    const nextStreak = correct ? streak + 1 : voided ? streak : 0;
    return {
      decision: 'notout', how: onField === 'notout' ? 'stands' : 'overturned', given, correct, void: voided,
      xp: correct ? 120 + nextStreak * 10 : 0, streak: nextStreak,
      note: "No ball · can't be out LBW",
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
  if (edge?.kind === 'bat' && side === 'batting') return 0.95;
  const p = truth.how === 'overturned' ? 0.82 : truth.how === 'umpire' ? 0.45 : 0.12;
  const last = match.reviews[side] === 1 ? 0.75 : 1;
  return Math.min(0.97, p * last + (pressureNow ? 0.1 : 0));
}

/** The close ones: worth five more points when called right. */
const CLOSE_CASES = new Set(['ucWickets', 'ucImpact', 'hittingEdge', 'missingLeg', 'missingOff', 'overTop', 'longWay']);
/** The call's points (in `xp`: + right, - wrong, 0 void) by the level being played; a pressure ball done right is
 *  worth half as much again. */
function withPressure(f: FinalView): FinalView {
  const k = difficulty();
  const pts = CALL_POINTS[k >= 0.95 ? 'difficult' : k >= 0.5 ? 'medium' : 'easy'];
  const close = f.how === 'umpire' || edge?.kind === 'bat'
    || (current === 'lbw' && !runout && !!staged?.case && CLOSE_CASES.has(staged.case));
  if (f.void) return { ...f, xp: 0 };
  if (!f.correct) return { ...f, xp: -pts.wrong };
  const right = (pts.right + (close ? 5 : 0)) * (profile.active.double > 0 ? 2 : 1); // (the Double Points boost)
  return pressureNow ? { ...f, xp: Math.round(right * 1.5), bonus: pressureNow } : { ...f, xp: right };
}

function startReview(given: 'out' | 'notout' | null) {
  if (current === 'noball' && !runout) {
    startFootReview(given);
    return;
  }
  if (backup && !runout) {
    startBackupReview(given);
    return;
  }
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
    // the TV umpire's look: the throw coming in on the broadcast camera, then side-on at the crease, frame by frame
    review = { given, t: 0, done: new Set(), stage: noTv ? 'track' : 'throw', final: withPressure(final) };
    hud.reviewBy(noTv ? 'NO TV UMPIRE' : null);
    setMode('review');
    hud.setPrompt(false);
    hud.setPhase('review');
    hud.clearReview();
    if (noTv) {
      hud.setBadge(RO_BADGE);
      setView('crease');
      creaseShot();
    } else hud.setBadge(runout.kind === 'direct' ? `Direct hit · from ${runout.from}` : `The throw · from ${runout.from}`, 'mid', 2);
    return;
  }
  if (!delivery) return;
  if (behind) {
    startBehindReview(given);
    return;
  }
  // what ball tracking (and the edge and front-foot checks) make of it, and whether a side reviews it
  const truth = judge(delivery.plan, given);
  const onField = given ?? 'notout';
  let final: FinalView = truth;
  let by: string | null = null, taken = false;
  // out off a no-ball or on a free hit is put right without a review (the TV umpire checks every dismissal's front
  // foot; a free hit can't be out LBW); time attack skips reviews and shows ball tracking's answer
  const automatic = onField === 'out' && foot.noBall;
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
    } else {
      // nobody reviews: the on-field call stands in the match; ball tracking still shows the umpire the truth
      final = { ...truth, decision: onField, how: 'unreviewed', truth: truth.decision, review: null, note: undefined };
      by = session?.def.reviews === false ? 'NO DRS' : can ? 'NOT REVIEWED' : 'NO REVIEWS LEFT';
    }
  }
  // the TV umpire checks the front foot first when it was close (on a wicket, or when a review is on it); a free
  // hit goes straight to the decision
  const footCheck = foot.close && (onField === 'out' || taken);
  const stage = session?.def.quick ? 'final' : footCheck ? 'foot' : edge ? 'edge' : 'track';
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
  if (b.kind !== 'wide' && foot.noBall) {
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
  return `${w.edge.toFixed(2)} m from middle stump · ${b.truth === 'out' ? 'outside' : 'inside'} the ${w.leg ? 'leg-side line' : 'guideline'}`;
}
/** After the front-foot check (or straight away): the check this kind of decision needs. */
const behindStage = (b: Behind): Review['stage'] =>
  foot.noBall ? 'final' : b.kind === 'caught' ? 'nick' : b.kind === 'stumping' ? 'stump' : 'wide';
function beginBehindStage(stage: Review['stage']) {
  if (stage === 'foot') beginFootCheck();
  else if (stage === 'nick') beginNickCheck();
  else if (stage === 'stump') beginStumpCheck();
  else if (stage === 'wide') beginWideCheck();
  else hud.setBadge(foot.noBall ? 'No ball' : 'Free hit');
}

function startBehindReview(given: 'out' | 'notout' | null) {
  const b = behind!;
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
  } else if (!quick && !(onField === 'out' && foot.noBall)) {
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
  hud.edgeTrace({
    t0: a, t1: z, cursor: at, bat: n.kind === 'nick' ? 0 : null, pad: null,
    pass: n.kind === 'nick' ? null : 0, ground: n.tNoise, faint: true,
  });
  const end = (z - a) / EDGE_RATE;
  if (r.t >= end && !r.done.has('nick')) {
    r.done.add('nick');
    hud.setBadge(null);
    hud.panel('edge', n.kind === 'nick' ? 'EDGE' : 'NO EDGE', n.kind === 'nick' ? 'out' : 'notout');
  }
  // the trace stays up on the frame of the pass a moment (no Hotspot after it: the user's call, 22 December 2026)
  return r.t >= end + EDGE_HOLD;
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
    hud.setTracking(`Ball ${w.edge.toFixed(2)} m from middle stump\n${w.leg ? 'Leg-side line' : 'Guideline'} ${w.line.toFixed(2)} m`);
    const wide = b.truth === 'out';
    hud.panel('x1', wide ? 'OUTSIDE' : 'INSIDE', wide ? 'out' : 'notout', w.leg ? 'LEG-SIDE LINE' : 'WIDE GUIDELINE');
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
  // the line judged against, from the popping crease up the pitch as far as it is painted
  const guide = wideMarks.getObjectByName('guide')!, len = 1.4;
  guide.scale.y = len / 1.4;
  guide.position.set(side * w.line, 0.006, -FIELD.poppingZ + len / 2);
  wideMarks.getObjectByName('ring')!.position.set(w.x, 0.008, -FIELD.poppingZ);
  // the gap from the guideline to the ball's inner edge: red outside it (a wide), blue inside
  const gap = wideMarks.getObjectByName('gap') as THREE.Mesh;
  const inner = w.x - side * BALL_R;
  gap.scale.x = Math.max(0.004, Math.abs(inner - side * w.line));
  gap.position.set((inner + side * w.line) / 2, 0.007, -FIELD.poppingZ);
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
  hud.edgeTrace({ t0: a, t1: b, cursor: at, bat: e.tBat, pad: e.tPad, pass: e.tPass });
  const end = (b - a) / EDGE_RATE;
  if (r.t >= end && !r.done.has('edge')) {
    r.done.add('edge');
    hud.panel('edge', e.kind === 'bat' ? 'BAT FIRST' : e.kind === 'pad' ? 'PAD FIRST' : 'NO BAT', e.kind === 'bat' ? 'notout' : 'neutral');
  }
  // the trace stays up on the frame of the contact a moment (no Hotspot after it: the user's call, 22 December 2026)
  return r.t >= end + EDGE_HOLD;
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

/** A figure's heel (the back of the foot, on the ground) for one side. */
const rA = new THREE.Vector3(), rB = new THREE.Vector3(), rC = new THREE.Vector3();
function heelOf(root: THREE.Object3D, s: 'l' | 'r', out: THREE.Vector3) {
  const ankle = root.getObjectByName(`foot_${s}`)!.getWorldPosition(rA);
  const toe = root.getObjectByName(`ball_${s}`)!.getWorldPosition(rB);
  return out.copy(ankle).addScaledVector(rC.copy(ankle).sub(toe).setY(0).normalize(), 0.075).setY(0);
}

// ---- backing up too far: the non-striker run out off the bowler's fingers --------------------------------------
// The striker drives straight back; the bowler, in his follow-through, gets a finger to it (or doesn't) and it hits
// the stumps at his end with the non-striker backing up. Out only if the bowler touched it (Law 38.3: the striker's
// hit alone running out the non-striker isn't out) and the non-striker had nothing grounded behind the popping
// crease when the bails came off. The TV umpire checks both: the touch, then the crease.
interface Backup {
  tC: number; tPass: number; tHit: number; T: number;
  P: THREE.Vector3; S: THREE.Vector3; vHit: THREE.Vector3; H: THREE.Vector3;
  touch: boolean; miss: number; margin: number; out: boolean;
  bx: number; dx: number; scale: number; hand: 'l' | 'r'; side: number;
}
let backup: Backup | null = null;
const bA = new THREE.Vector3(), bB = new THREE.Vector3(), bC = new THREE.Vector3();
/** The non-striker's rearmost point on the ground (towards his stumps, +Z): heels and the bat's toe. */
function rearGrounded(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  let z = -Infinity;
  for (const s of ['l', 'r'] as const) {
    const ankle = root.getObjectByName(`foot_${s}`)!.getWorldPosition(bA);
    if (ankle.y > 0.16) continue; // a foot in the air isn't grounded
    z = Math.max(z, heelOf(root, s, bB).z);
  }
  const bat = root.getObjectByName('bat_socket');
  if (bat) {
    const toe = bat.getWorldPosition(bC);
    if (toe.y < 0.06) z = Math.max(z, toe.z);
  }
  return z;
}
function stageBackup(): Backup | null {
  const d = delivery!, ns = fielding!.nonStriker;
  if (!ns || !bowler) return null;
  const k = difficulty();
  const u = (a: number, b: number) => a + (b - a) * Math.random();
  const tC = d.tImpact;
  const P = d.plan.impact.clone();
  const S = new THREE.Vector3(u(-0.08, 0.08), u(0.26, 0.55), FIELD.stumpsZ - 0.04);
  const bx = bowler.root.position.x;
  const touch = Math.random() < 0.72;
  const [mlo, mhi] = veryClose(k) ? [0.008, 0.02] : k >= 0.5 ? [0.02, 0.05] : [0.06, 0.12];
  const miss = touch ? 0 : u(mlo, mhi);
  const H = new THREE.Vector3();
  let hand: 'l' | 'r' = 'r', tau = 0.7, T = 0.95, dx = 0, side = 1;
  const vHit = new THREE.Vector3(); // the ball's velocity as it meets the stumps
  const handAt = (time: number) => {
    d.setTime(time);
    bowler!.root.updateMatrixWorld(true);
    const hl = bowler!.root.getObjectByName('hand_l')!.getWorldPosition(bA), hr = bowler!.root.getObjectByName('hand_r')!.getWorldPosition(bB);
    // (the hand nearer the middle of the pitch, unless it is held up out of reach)
    hand = Math.abs(hl.x) + Math.max(0, hl.y - 1.5) < Math.abs(hr.x) + Math.max(0, hr.y - 1.5) ? 'l' : 'r';
    return H.copy(hand === 'l' ? hl : hr);
  };
  if (touch) {
    // driven at his hand (about 22 m/s), off his fingers and on, slower, into the stumps
    for (let i = 0; i < 5; i++) {
      handAt(tC + tau);
      tau = THREE.MathUtils.clamp(P.distanceTo(H) / 22, 0.45, 1.2);
    }
    side = Math.sign(H.x - bx) || 1;
    const Hp = H.clone().setX(H.x + side * 0.035);
    const t2 = THREE.MathUtils.clamp(Hp.distanceTo(S) / 13, 0.15, 0.6);
    T = tau + t2;
    const n1 = Math.round(tau / REB_DT);
    tau = n1 * REB_DT;
    d.plan.rebound = [...carryTo(P.clone(), Hp.clone(), tau).slice(0, n1), ...carryTo(Hp.clone(), S.clone(), t2)];
    vHit.copy(S).sub(Hp).divideScalar(t2);
    vHit.y -= 0.5 * 9.81 * t2;
  } else {
    // one arc from the bat to the stumps (z runs on linearly in time) at his hand's height as it passes him, and the
    // bowler across to it: the ball goes by his fingers
    for (let i = 0; i < 5; i++) {
      handAt(tC + tau);
      const f = THREE.MathUtils.clamp((H.z - P.z) / (S.z - P.z), 0.3, 0.95);
      const need = H.y - (P.y + (S.y - P.y) * f);
      T = THREE.MathUtils.clamp(Math.sqrt(Math.max(0.05, need) / (0.5 * 9.81 * f * (1 - f))), 0.6, 1.6);
      tau = f * T;
    }
    const X = P.x + (S.x - P.x) * (tau / T);
    side = Math.sign(H.x - bx) || 1;
    dx = THREE.MathUtils.clamp(X - side * (0.035 + 0.06 + miss) - H.x, -1.4, 1.4);
    d.plan.rebound = carryTo(P.clone(), S.clone(), T);
    vHit.copy(S).sub(P).divideScalar(T);
    vHit.y -= 0.5 * 9.81 * T;
  }
  // the non-striker: out of his ground by, or in by, a margin that narrows with the difficulty
  const [lo, hi] = veryClose(k) ? [0.004, 0.025] : k >= 0.5 ? [0.02, 0.1] : [0.12, 0.45];
  const outOfGround = !touch || Math.random() < 0.62;
  const margin = (outOfGround ? 1 : -1) * u(lo, hi);
  const tHit = tC + T;
  // where his backing up leaves him at the hit, and how far of it to walk so his rearmost grounded point is there
  fielding!.setTime(tHit, keeperClock(d, null));
  const home = ns.home.z, walked = home - ns.p.root.position.z;
  const rear = rearGrounded(ns.p.root) - ns.p.root.position.z;
  const wantRoot = FIELD.poppingZ - margin - rear;
  const scale = THREE.MathUtils.clamp((home - wantRoot) / Math.max(0.2, walked), 0.02, 1.9);
  return {
    tC, tPass: tC + tau, tHit, T, P, S, vHit, H: H.clone(), touch, miss, margin, out: touch && margin > 0,
    bx, dx, scale, hand, side,
  };
}
/** The bowler moving across to it, the non-striker's backing up, the ball off the stumps and the stumps broken. */
function poseBackup(time: number) {
  const b = backup!, d = delivery!;
  bowler!.root.position.x = b.bx + b.dx * THREE.MathUtils.smoothstep(time, d.tRelease + 0.1, b.tPass - 0.02);
  const ns = fielding!.nonStriker;
  if (ns) ns.p.root.position.z = ns.home.z - (ns.home.z - ns.p.root.position.z) * b.scale;
  const w = wicketAtBowler();
  const s = time - b.tHit;
  if (s > 0) {
    // in the wicket's frame (it is turned round at this end): x and z flip
    w.knock({ x: -b.S.x, y: b.S.y, vel: bA.set(-b.vHit.x, b.vHit.y, -b.vHit.z) }, s);
    // the ball: up off the stumps and away, one bounce, rolling out
    const vo = bB.set(b.vHit.x * 0.2 + b.side * 0.6, Math.abs(b.vHit.y) * 0.3 + 1.2, -b.vHit.z * 0.12);
    const t1 = (vo.y + Math.sqrt(vo.y * vo.y + 2 * 9.81 * (b.S.y - 0.036))) / 9.81;
    const ss = s < t1 ? s : t1 + Math.min(s - t1, 1.2) * 0.5;
    ball.set(bC.copy(b.S).addScaledVector(vo, ss).setY(s < t1 ? b.S.y + vo.y * s - 4.905 * s * s : 0.036), 0.2);
    ball.trail(null);
  } else w.knock(null);
}
/** Live: from high behind the striker, down the pitch to the bowler, the non-striker and the stumps at that end. */
function reverseCam() {
  // (high enough that the striker, bat up after the drive, sits below the far stumps in the frame)
  camera.position.set(0.8, 9.5, -32);
  camera.fov = 13;
  camera.updateProjectionMatrix();
  camera.lookAt(bA.set(0.2, 0.2, 6.6));
}
/** The touch: the bowler's hand from his hand's side and a little in front, wide enough to show him (head to knees)
 *  with the ball coming past. The angle swings round towards the front until the non-striker is clear of the picture:
 *  from close in on the hand alone, with the non-striker filling the frame behind it, the bowler seemed to vanish (the
 *  user's report, 22 December 2026). */
function touchCam() {
  const b = backup!;
  const hx = b.H.x + b.dx, hy = b.H.y, hz = b.H.z;
  const ns = fielding!.nonStriker?.p.root.position;
  const R = 3.4;
  let cx = hx, cz = hz - R, best = -1;
  for (const deg of [25, 40, 55, 70, 85]) {
    const a = THREE.MathUtils.degToRad(deg);
    const x = hx + b.side * R * Math.cos(a), z = hz - R * Math.sin(a);
    // how far the non-striker stands from the line of sight, from the camera to 3 m past the hand (behind the camera
    // doesn't count)
    let clear = Infinity;
    if (ns) {
      const dx = hx - x, dz = hz - z, len = Math.hypot(dx, dz);
      const ux = dx / len, uz = dz / len;
      const along = (ns.x - x) * ux + (ns.z - z) * uz;
      if (along > 0 && along < len + 3) clear = Math.abs((ns.x - x) * uz - (ns.z - z) * ux);
    }
    if (clear > best) { best = clear; cx = x; cz = z; }
    if (clear > 0.8) break;
  }
  camera.position.set(cx, hy + 0.35, cz);
  camera.fov = 26;
  camera.updateProjectionMatrix();
  camera.lookAt(bA.set(hx - b.side * 0.15, hy + 0.12, hz));
}
/** The crease at the bowler's end, side-on and low, on the non-striker's side. */
function nsCreaseCam() {
  const ns = fielding!.nonStriker!;
  const x = ns.p.root.position.x, side = Math.sign(x) || 1;
  camera.position.set(x + side * 5.0, 0.32, FIELD.poppingZ);
  camera.fov = 22;
  camera.updateProjectionMatrix();
  camera.lookAt(bA.set(x, 0.15, FIELD.poppingZ - 0.25));
}
function stepBackup(dt: number) {
  const b = backup!;
  if (mode === 'idle') {
    if (state.auto && modeT > 1.5) bowl();
    return;
  }
  if (mode === 'review') {
    const done = stepReview(dt);
    stepCrowdShot(dt);
    stepReact(dt);
    if (done) nextAfterReview();
    return;
  }
  if (mode === 'delivery') {
    const was = t;
    t = Math.min(t + dt * state.slowmo, b.tHit + 0.7);
    if (t < b.tC) pose(t, camera);
    else {
      pose(t);
      reverseCam();
    }
    if (was < b.tC && t >= b.tC) sfx.edge(0, 1);
    if (b.touch && was < b.tPass && t >= b.tPass) sfx.edge(0, 0.22);
    if (was < b.tHit && t >= b.tHit) {
      sfx.stumps();
      wicketAtBowler().setLit(true);
      sfx.appeal(1);
      crowd?.excite(0.8);
      setTimeout(() => crowd?.excite(0.12), 1800);
      setMode('decide');
      hud.setPhase('decide');
    }
    return;
  }
  if (mode === 'replay') {
    t = Math.min(t + dt * 0.35, replayEnd);
    pose(t);
    reverseCam();
    if (decideClock()) return;
    if (t >= replayEnd) { hud.setBadge(null); mode = 'decide'; }
    return;
  }
  if (mode === 'decide') {
    // the action carries on a moment after the stumps go down, then holds
    t = Math.min(t + dt, b.tHit + 0.7);
    pose(t);
    reverseCam();
    if (DEMO) {
      demoCall ??= Math.random() < 0.7 ? (b.out ? 'out' : 'notout') : b.out ? 'notout' : 'out';
      if (modeT > 1.8) call(demoCall);
    }
    if (mode === 'decide') decideClock();
  }
}
function startBackupReview(given: 'out' | 'notout' | null) {
  const b = backup!;
  const truth = b.out ? 'out' : 'notout';
  const correct = given === truth;
  const by = Math.abs(b.margin) * 100;
  const cm = by < 1 ? `${Math.max(1, Math.round(by * 10))} mm` : `${by.toFixed(1)} cm`;
  const final: FinalView = {
    decision: truth, how: given === null || given === truth ? 'stands' : 'overturned', given, correct, xp: 0,
    streak: correct ? streak + 1 : 0,
    note: !b.touch ? 'No touch from the bowler · not out' : b.margin > 0 ? `Off the bowler's fingers · ${cm} short of his ground` : `Bat grounded ${cm} behind the line`,
  };
  review = { given, t: 0, done: new Set(), final: withPressure(final), stage: 'touch' };
  setMode('review');
  hud.setPrompt(false);
  hud.setTag(null);
  hud.setPhase('review');
  hud.clearReview();
  hud.panel('original', given === 'out' ? 'OUT' : given === 'notout' ? 'NOT OUT' : 'NO CALL', given === 'out' ? 'out' : 'notout');
  hud.reviewBy('TV UMPIRE CHECK', false);
  hud.setBadge('Did the bowler touch it?', 'mid', 2);
  sfx.swish();
}
/** The TV umpire: the touch (frame by frame at the bowler's hand, with the edge trace), then the crease. Returns
 *  true when both are done. */
function stepBackupCheck(dt: number) {
  const b = backup!, r = review!;
  r.t += dt;
  if (r.stage === 'touch') {
    const tt = Math.min(b.tPass - 0.22 + r.t * 0.1, b.tPass + 0.06);
    pose(tt);
    touchCam();
    hud.edgeTrace({ t0: -0.05, t1: 0.05, cursor: tt - b.tPass, bat: b.touch ? 0 : null, pad: null, pass: b.touch ? null : 0, faint: true });
    if (tt >= b.tPass && !r.done.has('touch')) {
      r.done.add('touch');
      hud.panel('x1', b.touch ? 'YES' : 'NO', b.touch ? 'out' : 'notout', "BOWLER'S TOUCH");
      sfx.sting(b.touch);
    }
    if (r.t >= 0.28 / 0.1 + 1.0) {
      r.stage = 'ground';
      r.t = 0;
      hud.edgeTrace(null);
      if (!b.touch) return true; // no touch: not out, whatever the crease says
      hud.setBadge('Non-striker · frame by frame', 'mid', 2);
    }
    return false;
  }
  const tt = Math.min(b.tHit - 0.3 + r.t * 0.2, b.tHit);
  pose(tt);
  nsCreaseCam();
  const held = r.t - 0.3 / 0.2;
  if (held >= 0 && !r.done.has('ground')) {
    r.done.add('ground');
    hud.panel('x2', b.margin > 0 ? 'OUT OF HIS GROUND' : 'IN', b.margin > 0 ? 'out' : 'notout', 'NON-STRIKER');
    sfx.sting(b.margin > 0);
  }
  return held >= 1.1;
}

// ---- the front-foot call: no ball or fair, its own decision --------------------------------------------------
// Side-on and low at the popping crease, the umpire's eye line: the delivery stride comes in slowed (less so as the
// difficulty rises), the camera closes in as the front foot comes down, and the frame freezes on the landing. The
// call is NO BALL or FAIR BALL; the TV umpire's frame-by-frame check then shows it.
/** The stride is shown from this long (seconds of the bowler's action) before the front foot is down. */
const NB_LEAD = 0.9;
let nbT = 0;
const nbRate = () => (veryClose(difficulty()) ? 0.7 : difficulty() >= 0.5 ? 0.5 : 0.38);
/** The crease camera: `close` 0 wide on the stride, 1 tight on the heel and the line. */
function footCam(close: number) {
  const heel = heelNow();
  const side = heel.x < 0 ? -1 : 1;
  const k = THREE.MathUtils.smoothstep(close, 0, 1);
  const dist = THREE.MathUtils.lerp(5.2, 3.0, k);
  camera.position.set(heel.x + side * dist, THREE.MathUtils.lerp(0.55, 0.16, k), FIELD.poppingZ);
  camera.fov = THREE.MathUtils.lerp(38, 18, k);
  camera.updateProjectionMatrix();
  camera.lookAt(heel.x, THREE.MathUtils.lerp(0.7, 0.1, k), FIELD.poppingZ);
}
function stepFrontFoot(dt: number) {
  const tLand = footLand();
  if (mode === 'idle') {
    if (state.auto && modeT > 1.2) bowl();
    return;
  }
  if (mode === 'review') {
    const done = stepReview(dt);
    stepCrowdShot(dt);
    stepReact(dt);
    if (done) nextAfterReview();
    return;
  }
  if (mode === 'delivery') {
    nbT = Math.min(nbT + dt * nbRate(), tLand);
    pose(nbT);
    // the last quarter-second of the stride: in tight on the foot
    footCam(Math.max(0, 1 - (tLand - nbT) / 0.25));
    if (nbT >= tLand) {
      setMode('decide');
      hud.setCallWords(['NO BALL', 'FAIR BALL']);
      hud.setPhase('decide');
      hud.setBadge('Front foot · your call', 'low', 1.6);
    }
    return;
  }
  if (mode === 'replay') {
    nbT = Math.min(nbT + dt * 0.22, footLand());
    pose(nbT);
    footCam(1);
    if (decideClock()) return;
    if (nbT >= replayEnd) { hud.setBadge(null); mode = 'decide'; }
    return;
  }
  if (mode === 'decide') {
    if (DEMO) {
      demoCall ??= Math.random() < 0.7 ? (foot.noBall ? 'out' : 'notout') : foot.noBall ? 'notout' : 'out';
      if (modeT > 1.8) call(demoCall);
    }
    if (mode === 'decide') decideClock();
  }
}
/** The front-foot call's review: no team review (it is the umpire's own), straight to the frame-by-frame. */
function startFootReview(given: 'out' | 'notout' | null) {
  const truth = foot.noBall ? 'out' : 'notout';
  const correct = given === truth;
  const by = Math.abs(foot.heelZ - FIELD.poppingZ) * 100;
  const cm = by < 1 ? `${Math.max(1, Math.round(by * 10))} mm` : `${by.toFixed(1)} cm`;
  const final: FinalView = {
    decision: truth, how: given === null || given === truth ? 'stands' : 'overturned', given, correct, xp: 0,
    streak: correct ? streak + 1 : 0, words: ['NO BALL', 'FAIR BALL'],
    note: foot.noBall ? `Heel ${cm} over the line` : `Heel ${cm} behind the line`,
  };
  review = { given, t: 0, done: new Set(), final: withPressure(final), stage: 'foot' };
  setMode('review');
  hud.setPrompt(false);
  hud.setBadge(null);
  hud.setTag(null);
  hud.setPhase('review');
  hud.clearReview();
  hud.panel('original', given === 'out' ? 'NO BALL' : given === 'notout' ? 'FAIR BALL' : 'NO CALL', given === 'out' ? 'out' : 'notout');
  hud.reviewBy('TV UMPIRE CHECK', false);
  beginFootCheck();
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
const wicketAtBowler = () => ms.wickets.find((w) => w.root.name === 'wicket_bowler')!;
const hitVel = new THREE.Vector3();

/** Leave the review layout: game camera back, overlay off, real ball and batter back. */
function endReviewView() {
  endCrowdShot();
  endReact();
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

/** The commentator on the ball, as the appeal goes up (about two balls in three; not on a wide). */
function settle(f: FinalView) {
  // (a wide is no wicket: no roar, no groan)
  const wicket = f.decision === 'out' && current !== 'wide' && current !== 'noball';
  const overturned = f.how === 'overturned';
  sfx.sting(wicket);
  // the crowd on the umpire's call (the user's call): a huge cheer when the review says you were right, booing
  // when it says you were wrong
  const lostRun = !f.correct && !f.void ? streak : 0;
  if (f.void) { if (wicket) sfx.cheer(0.8); }
  else if (f.correct) sfx.bigCheer(wicket || overturned ? 1 : 0.85);
  else {
    sfx.boo(1);
    if (lostRun >= 3) setTimeout(() => sfx.boo(0.8), 700);
  }
  if (session) {
    session.run = Math.max(session.run, f.streak);
    if (session.def.id === 'streak' && lostRun > 0) session.lost = lostRun;
  }
  screenFinal(f);
  // a wrong call: the players' reaction (and the decision holds for it); otherwise a wicket or an overturned call:
  // once the decision has been up a moment, the crowd and the big screen
  const who = reactionTo(f);
  react = who ? newReaction(who) : null;
  holdBoost = who ? Math.max(0, REACT_AT + REACT_SECS[who] + 0.2 - HOLD_SECS) : 0;
  crowdShot = !who && (wicket || overturned) && HOLD_SECS >= 3 ? { t: 0, on: false, banner: crowdShots++ % 2 === 0 } : null;
  vibrate(f.correct || f.void ? 30 : [50, 70, 50]);
  streak = f.streak;
  hud.setStreak(streak);
  book(f);
  const out = f.decision === 'out';
  // in the book: a wide (or a dot ball), a no-ball, a wicket, or the keeper's take (a dot)
  const res = current === 'wide' ? (out ? 'wide' : 'dot') : current !== 'runout' && foot.noBall ? 'noball'
    : (current === 'caught' || current === 'stumping' || current === 'backup') && !out ? 'dot' : out;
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
  const kind = current === 'runout' ? 'runout' : current === 'noball' ? 'frontfoot' : foot.noBall ? 'noball' : current !== 'lbw' ? current
    : edge?.kind === 'bat' ? 'edge' : staged?.case ?? 'other';
  const p = delivery?.plan;
  const o: Outcome = {
    kind, correct: f.correct, void: f.void, mode: session?.def.id ?? 'quick',
    umpiresCall: current === 'lbw' && !foot.noBall && edge?.kind !== 'bat' && p?.drs.verdict === 'umpire',
    leftHander: current !== 'runout' && p?.hand === -1, spin: current !== 'runout' && match.bowler.kind === 'spin',
    noShot: current === 'lbw' && !!p?.noShot && f.decision === 'out', distance: current === 'lbw' && p?.drs.note === 'distance',
    edgeBat: kind === 'edge', pressure: !!pressureNow, streak: f.streak,
  };
  const xpGain = f.xp;
  const coinGain = f.correct ? 5 + (f.streak >= 5 ? 2 : 0) : 0;
  const before = umpireLevel(profile.points).level;
  const got = record(profile, o, xpGain, coinGain);
  for (const b of got) menu.toast(`Badge: ${b.name}`, b.text);
  const after = umpireLevel(profile.points);
  if (after.level > before) setTimeout(() => menu.toast(`Level ${after.level} umpire`, after.title), got.length ? 3300 : 0);
  else if (after.level < before) setTimeout(() => menu.toast(`Down to level ${after.level}`, 'Wrong calls cost points'), got.length ? 3300 : 0);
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
  // the running boosts: one ball less
  if (!f.void) {
    if (profile.active.time > 0) profile.active.time--;
    if (profile.active.double > 0) profile.active.double--;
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
  } else if (d.id === 'streak') {
    rows.unshift(['Longest run', `${s.run} in a row`]);
    if (s.run > profile.best.hot) { profile.best.hot = s.run; sub = 'Your best run yet.'; }
    else sub = `Your best is ${profile.best.hot} in a row.`;
    bonus = Math.min(150, s.run * 5);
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
  menu.summary({ title, sub, passed, rows, xp: s.xp, coins: s.coins, badges: s.badges, again });
}

/** The ground a game is played at: the daily challenge's is drawn from its seed (the same for everyone); otherwise
 *  the one asked for (dev panel, ?venue=), the one chosen in the settings, or one at random. */
function venueFor(def: ModeDef): VenueId {
  if (def.seed != null) return pickVenue(seeded((def.seed ^ 0x5bd1e995) >>> 0));
  const v = state.venue !== 'auto' ? state.venue : profile.settings.venue ?? 'auto';
  return v !== 'auto' && v in VENUES ? (v as VenueId) : pickVenue();
}

/** Start a game in a mode: its ground (loaded first, while the menu is still up), a fresh match there, then its
 *  first ball. */
async function startSession(def: ModeDef) {
  const venue = venueFor(def);
  if (venue !== ms.venue) {
    const slow = setTimeout(() => menu.toast('Heading to the ground', VENUES[venue].full), 350);
    await ms.setVenue(venue);
    clearTimeout(slow);
  }
  menu.hide();
  session = {
    def, i: 0, right: 0, wrong: 0, lives: def.lives ?? 0, timeLeft: def.seconds ?? 0, xp: 0, coins: 0, points: 0,
    badges: [], rnd: def.seed != null ? seeded(def.seed) : null, over: false, callLeft: 0, rankAtStart: umpireLevel(profile.points).level, run: 0, lost: 0,
    cond: null,
  };
  HOLD_SECS = def.quick ? 1.4 : 3.5;
  hud.el.classList.toggle('noreplay', def.replay === false);
  match = seededRun(() => newMatch(Math.random, {
    pitch: pickPitch(), kind: pickKind(), format: formatFor(def), day: def.id === 'test' ? 1 : undefined,
    night: profile.ground === 'night' && def.seed == null, venue: ms.venue,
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
      r.stage = current === 'noball' || foot.noBall ? 'final' : behind ? behindStage(behind) : edge ? 'edge' : 'track';
      if (behind && r.stage !== 'final') { hud.clearReview('original'); beginBehindStage(r.stage); }
      if (r.stage === 'track') { hud.clearReview('original'); beginTracking(); }
      if (r.stage === 'edge') { hud.clearReview('original'); beginEdgeCheck(); }
    }
    return false;
  }
  if (r.stage === 'touch' || r.stage === 'ground') {
    if (stepBackupCheck(dt)) { r.t = 0; r.stage = 'final'; }
    return false;
  }
  if (r.stage === 'nick' || r.stage === 'stump' || r.stage === 'wide') {
    const done = r.stage === 'nick' ? stepNickCheck(dt) : r.stage === 'stump' ? stepStumpCheck(dt) : stepWideCheck(dt);
    if (done) {
      r.t = 0;
      hud.edgeTrace(null);
      r.stage = 'final';
    }
    return false;
  }
  if (r.stage === 'edge') {
    if (stepEdgeCheck(dt)) {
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
    return r.t >= 0.5 + HOLD_SECS + holdBoost;
  }
  r.t += dt;
  const tImpR = (REPLAY_LEAD + (d.tImpact - d.tRelease)) / REPLAY_RATE; // review time when the replay reaches the pad
  if (react?.on) return r.t - tImpR >= R_FINAL + HOLD_SECS + holdBoost; // the players' reaction has the picture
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
  return after >= R_FINAL + HOLD_SECS + holdBoost;
}

function call(c: 'out' | 'notout') {
  if ((!delivery && !runout) || review || mode === 'idle' || mode === 'signal') return;
  if ((current === 'noball' || backup) && !runout) {
    if (mode !== 'decide' && mode !== 'replay') return; // the foot isn't down yet, the ball not on the stumps
  } else if (mode !== 'replay' && t < (runout ? runout.tHit : tMoment())) return; // nothing to give yet
  sfx.tap();
  vibrate(15);
  if (session) session.callLeft = Math.max(0, DECIDE_SECS - modeT);
  const sig = signalFor(c);
  if (sig) beginSignal(c, sig);
  else startReview(c);
}
hud.onCall(call);

/** A second look inside the 3 seconds: the bounce and the impact (the bat and the bails for a run-out) at half
 *  speed. The clock keeps running and the call buttons stay live. */
function replay() {
  if ((!delivery && !runout) || mode !== 'decide') return;
  if (session && session.def.replay === false) return;
  mode = 'replay';
  if (current === 'noball' && !runout) {
    // the front foot coming down again, slower
    nbT = footLand() - 0.3;
    replayEnd = footLand();
    hud.setBadge('Replay · slow motion');
    return;
  }
  if (backup && !runout) {
    // the drive back past the bowler, onto the stumps
    t = backup.tC - 0.1;
    replayEnd = backup.tHit + 0.15;
    hud.setBadge('Replay · slow motion');
    return;
  }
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
    stepReact(dt);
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
    // past the bat: the click of a thin edge, or the dull brush of bat on pad; a near miss's "oooh"; the bails (the
    // keeper's take makes no sound)
    if (a < d.tImpact && b >= d.tImpact && bh.nick) {
      if (bh.nick.kind === 'nick') sfx.edge(0, 0.55);
      if (bh.nick.tNoise !== null) sfx.pad(8, Math.max(0, bh.nick.tNoise));
    }
    if (ooh && a < ooh.t && b >= ooh.t) sfx.ooh(ooh.strength);
    if (bh.tHit !== null && a < bh.tHit && b >= bh.tHit) sfx.stumps();
    return;
  }
  if (a < d.tImpact && b >= d.tImpact) {
    if (edge?.tBat != null) sfx.edge(edge.tBat);
    sfx.pad(v, edge ? edge.tPad : 0);
  }
}
/**
 * The crowd's "oooh" at a near miss: the ball past the bat's edge by a whisker (a caught-behind shout, beaten by a hand's
 * width or so on a stumping chance), or on to the keeper within 6 cm of the stumps. Past the edge it goes up about two
 * balls in three, an edge or not, so it never gives the answer away (the nick is in the click, as for the umpire).
 */
function nearMiss(d: Delivery, b: Behind): { t: number; strength: number } | null {
  if (b.kind === 'wide') return null;
  let best: { t: number; strength: number } | null = null;
  const n = b.nick;
  if (n && Math.random() < 0.65) {
    best = { t: d.tImpact, strength: THREE.MathUtils.clamp(1 - n.clearance / 0.15, 0.45, 1) };
  }
  // where its path to the gloves crosses the stumps' plane: over the bails, past a stump, or both
  const path = d.plan.rebound;
  for (let i = 1; i < path.length; i++) {
    const p = path[i - 1], q = path[i];
    if (q.z > -FIELD.stumpsZ) continue;
    if (p.z <= -FIELD.stumpsZ) break; // (taken in front of the stumps: never crosses)
    const k = (p.z + FIELD.stumpsZ) / (p.z - q.z);
    const side = Math.abs(p.x + (q.x - p.x) * k) - STUMP_HALF - BALL_R;
    const over = p.y + (q.y - p.y) * k - BAIL_TOP - BALL_R;
    const clear = side > 0 && over > 0 ? Math.hypot(side, over) : Math.max(side, over);
    if (clear > 0 && clear < 0.06) {
      const s = 1 - clear / 0.1;
      best = best ? { t: best.t, strength: Math.max(best.strength, s) } : { t: d.tImpact + (i - 1 + k) * REB_DT, strength: s };
    }
    break;
  }
  return best;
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
  const sig = signalFor(null);
  if (sig) beginSignal(null, sig);
  else startReview(null);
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
  if (mode === 'signal' && (delivery || runout)) {
    stepSignal(dt);
    return;
  }
  if (runout) {
    stepRunout(dt);
    return;
  }
  if (!delivery) return;
  if (current === 'noball') {
    stepFrontFoot(dt);
    return;
  }
  if (backup) {
    stepBackup(dt);
    return;
  }
  if (mode === 'idle') {
    if (state.auto && modeT > 1.5) bowl();
    return;
  }
  if (mode === 'review') {
    const done = stepReview(dt);
    stepCrowdShot(dt);
    stepReact(dt);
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
  if (t >= delivery.tRelease && !released) {
    hud.setBadge(null);
    released = true;
  }
  if (behind && t >= tMoment() && !appealed) {
    // behind the stumps: the keeper and the slips go up (a wide: no appeal, the umpire signals or doesn't)
    appealed = true;
    if (behind.kind !== 'wide') {
      sfx.appeal(1);
      sfx.crowd(0.65);
      setTimeout(() => sfx.crowd(0.3), 2200);
      crowd?.excite(0.7);
      setTimeout(() => crowd?.excite(0.12), 1800);
    }
  }
  if (!behind && (phase === 'impact' || phase === 'after') && !appealed) {
    appealed = true;
    sfx.appeal(1);
    sfx.crowd(0.65);
    setTimeout(() => sfx.crowd(0.3), 2200);
    crowd?.excite(0.7);
    setTimeout(() => crowd?.excite(0.12), 1800);
  }
  // the appeal: the call clock starts as the ball hits the pad (the gloves, the bails)
  if (mode === 'delivery' && t >= tMoment()) {
    setMode('decide');
    if (behind?.kind === 'wide') hud.setCallWords(['WIDE', 'NOT WIDE']);
    hud.setPhase('decide');
    showBall();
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
});

// ---------------------------------------------------------------------------------------------- controls
const gui = new GUI({ title: 'Third Umpire · phone' });
gui.add(state, 'look', LOOKS).name('lighting').onChange((v: Look) => ms.setLighting(v));
const phoneViews = Object.keys(VIEWS).filter((k) => VIEWS[k].phone);
gui.add(state, 'incident', {
  'LBW shouts': 'lbw', 'Run-outs': 'runout', 'Caught behind': 'caught', 'Stumpings': 'stumping', 'Wides': 'wide', 'Mixed': 'mixed',
}).name('incident')
  .onChange(() => { if (mode !== 'review') prepare(); });
const restage = () => { if (mode !== 'review') prepare(); };
gui.add(state, 'venue', { 'the settings decide': 'auto', ...Object.fromEntries(VENUE_IDS.map((v) => [VENUES[v].name, v])) })
  .name('ground').onChange(async (v: string) => {
    if (v === 'auto') return;
    await ms.setVenue(v as VenueId);
    // this match moves there: its pitch with it, unless one is pinned
    match.venue = v as VenueId;
    if (state.pitch === 'auto') {
      const odds = Object.entries(VENUES[match.venue].pitches) as [PitchId, number][];
      let x = Math.random() * odds.reduce((t, [, w]) => t + w, 0);
      match.pitch = PITCHES[(odds.find(([, w]) => (x -= w) <= 0) ?? odds[0])[0]];
    }
    matchNew = true;
    dressPitch();
    dressGround();
    if (mode !== 'review') prepare();
  });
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
if (params.get('ui') === '0' || APP || frameless()) gui.hide();

// ---------------------------------------------------------------------------------------------- shots
async function fontDataUrl(url: string) {
  const buf = await (await fetch(url)).arrayBuffer();
  let s = '';
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return `data:${url.endsWith('.woff2') ? 'font/woff2' : 'font/ttf'};base64,${btoa(s)}`;
}
let embeddedCss: string | null = null;
async function hudCss() {
  if (!embeddedCss) {
    // the fonts go in with it: a picture made from an SVG loads nothing of its own
    let css = cssText;
    for (const url of new Set([...cssText.matchAll(/url\('(\/fonts\/[^']+)'\)/g)].map((m) => m[1]))) {
      css = css.split(`url('${url}')`).join(`url('${await fontDataUrl(url)}')`);
    }
    embeddedCss = css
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
  wrap.className = `shot${screen.classList.contains('dark') ? ' dark' : ''}${screen.classList.contains('teamed') ? ' teamed' : ''}`;
  wrap.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  wrap.style.cssText = `position:relative;width:${SW}px;height:${SH}px;overflow:hidden`;
  // (the teams' colours live on the screen element)
  for (let i = 0; i < screen.style.length; i++) {
    const k = screen.style[i];
    if (k.startsWith('--')) wrap.style.setProperty(k, screen.style.getPropertyValue(k));
  }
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
  released = t >= d.tRelease;
  hud.setPhase(t > tMoment() + 0.6 ? 'decide' : 'delivery');
  hud.drawMap(d.plan, progress(d, t));
  if (t >= tMoment()) showBall();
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
  get delivery() { return delivery; }, get mode() { return mode; }, get t() { return t; }, get signal() { return signal; },
  pause(v = true) { paused = v; },
  resume() { paused = false; },
  setMode,
  prepare,
  players: () => ({ bowler, batter, nonStriker }),
  get fielding() { return fielding; }, get runout() { return runout; }, get current() { return current; },
  get match() { return match; }, get staged() { return staged; }, rigs, bowlers, PITCHES, CASES,
  get stroke() { return current_shot; }, sfx, get foot() { return foot; }, get backup() { return backup; }, get edge() { return edge; }, get edgeScan() { return lastScan; },
  cullField, menu, startSession, quitSession, get session() { return session; }, get profile() { return profile; },
  set profile(p: Profile) { profile = p; save(); showRank(); }, get paused() { return paused; }, set paused(v: boolean) { paused = v; },
  get decideSecs() { return DECIDE_SECS; }, get pressureNow() { return pressureNow; }, endSession,
  get review() { return review; }, get react() { return react; }, get behind() { return behind; }, get ooh() { return ooh; }, get behindFail() { return behindFail; }, backFoot, glovesNow,
  get forceReview() { return forceReview; }, set forceReview(v: boolean | null) { forceReview = v; },
  /** The ball at the impact point: where, and its velocity (for tuning the carry to the keeper). */
  probe() {
    const p = delivery!.plan, T = p.t1 + p.t2;
    const a = flightAt(p, T - 0.002, new THREE.Vector3());
    return { P: p.impact.clone(), v: p.impact.clone().sub(a).divideScalar(0.002) };
  },
};
