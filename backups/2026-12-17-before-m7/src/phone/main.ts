// Phone preview: the umpire's view in a portrait phone frame with the game's HUD and a live delivery.
import './phone.css';
import cssText from './phone.css?raw';
import * as THREE from 'three';
import GUI from 'three/examples/jsm/libs/lil-gui.module.min.js';
import { createMatchScene, LOOKS, type Look } from '../lib/scene';
import { loadPlayer, loadPlayers, disposePlayer, setPlayerOpacity, cullPlayers, type Player } from '../lib/player';
import { createFielding, type Fielding, type Figure } from '../lib/fielding';
import { createRunout, type Runout, type RunoutMeta } from '../lib/runout';
import { TEAMS, TEAM_BY_ID, type Team } from '../lib/teams';
import { FIELD } from '../lib/field';
import { VIEWS, applyView } from '../lib/views';
import { applyStadiumShadow } from '../lib/shadow';
import { createBall } from '../lib/ball';
import { createDelivery, measureRig, type Delivery, type Plan, type BowlerMeta, type BatterMeta, type RigGeometry } from '../lib/delivery';
import {
  ATTACK, CASES, PITCHES, VARIATION_NAME, stageShout,
  type Bowler, type BowlerKind, type CaseId, type PitchId, type Staged, type Variation,
} from '../lib/bowling';
import { newMatch, playOn, settleShout, startOver, oversText, overDots, scoreNote, type Match } from '../lib/match';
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
  variation: params.get('ball') ?? 'auto',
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

const json = (n: string) => fetch(`/assets/players/${n}.json`).then((r) => r.json());
const [bowlerJson, batterJson, keeperJson, fielderJson] = await Promise.all(['bowler', 'batter', 'keeper', 'fielder'].map(json));
/** The spinner's body and action (until it is built, spinners bowl with the quick's body and action). */
const spinnerJson = await fetch('/assets/players/spinner.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
const bowlerMeta = bowlerJson.clips.bowl as BowlerMeta;
const batterMeta = batterJson.clips.defence as BatterMeta;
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
const rigs: Partial<Record<BowlerKind, RigGeometry>> = {};
let batter: Player | null = null;
let nonStriker: Player | null = null;
let fielding: Fielding | null = null;
/** What this ball is: an LBW shout (bowler's-end view) or a run-out at the striker's end (square-leg view). */
let current: 'lbw' | 'runout' = 'lbw';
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

let loadSeq = 0;
/** Load everyone in the picked kits: bowler, both batters, the fielding side and the umpires. Returns false if a
 *  newer pick overtook this one. */
async function loadTeams() {
  const seq = ++loadSeq;
  const bat = TEAM_BY_ID[state.batting], bowl = TEAM_BY_ID[state.bowling];
  const quick = ATTACK.find((b) => b.kind === 'pace')!, slow = ATTACK.find((b) => b.kind === 'spin')!;
  const [b1, s1, [b2, b3], f] = await Promise.all([
    loadPlayer(renderer, 'bowler', bowl, kitName(quick), 'bowl'),
    spinnerJson ? loadPlayer(renderer, 'spinner', bowl, kitName(slow), 'bowl') : Promise.resolve(null),
    loadPlayers(renderer, 'batter', bat, BATTERS, 'stance'),
    createFielding(renderer, scene, bowl),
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
  rigs.pace = measureRig(b1, batter, bowlMeta.pace, batterMeta);
  if (s1) rigs.spin = measureRig(s1, batter, bowlMeta.spin, batterMeta);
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
/** Bring on this ball's bowler: the right body for pace or spin, his name and number on the back. */
function bringOn(b: Bowler): Player {
  const body = bowlers[b.kind] ?? bowlers.pace!;
  for (const p of [bowlers.pace, bowlers.spin]) if (p && p !== body) p.root.visible = false;
  body.root.visible = true;
  const key = `${state.bowling}:${b.name}`;
  if (body.root.userData.kit !== key) {
    applyKit(body.root, TEAM_BY_ID[state.bowling], kitName(b));
    body.root.userData.kit = key;
  }
  return body;
}
await loadTeams();

// ---------------------------------------------------------------------------------------------- camera
const viewNow = () => (current === 'runout' ? state.runoutView : state.view);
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
let streak = 7;
let xp = 0.64;
/** The umpire has 3 seconds from the appeal; no call in time is not out, and the ball is wasted (no XP, streak lost). */
const DECIDE_SECS = 3;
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
}
function dressPitch() {
  ms.ground.setPitch(match.pitch.look);
}
dressPitch();
showScore();
/** This ball's bowler, held to the GUI's pace/spin choice. */
function currentBowler(): Bowler {
  const k = pickKind();
  if (k && match.bowler.kind !== k) {
    const pool = ATTACK.filter((b) => b.kind === k);
    match.bowler = pool[Math.floor(Math.random() * pool.length)];
  }
  return match.bowler;
}
let staged: Staged | null = null;
const styleLine = (b: Bowler, v?: Variation) => (v ? `${b.style.replace('Right-arm ', 'RA ')} · ${VARIATION_NAME[v]}` : b.style);

/** Stage the next ball: what kind of shout, which delivery, who bowls it; pose everyone at the start of the run-up. */
interface BallSpec {
  /** LBW: the kind of shout to stage, the delivery, pace or spin, the pitch (otherwise the GUI's or the match's). */
  case?: CaseId;
  variation?: Variation;
  kind?: BowlerKind;
  pitch?: PitchId;
  /** Run-outs: the bat is grounded this long after (+, out) or before (-, not out) the bails come off. */
  margin?: number;
  incident?: 'lbw' | 'runout';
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
  fielding?.setTime(time, { tRelease: d.tRelease, speedKmh: d.plan.speedKmh, tImpact: d.tImpact });
  return ph;
}

/** Move the match on to the next ball: a new match if the innings is over, the balls bowled in between. */
function nextBall() {
  if (match.result) {
    match = newMatch(Math.random, { pitch: pickPitch(), kind: pickKind() });
    matchNew = true;
    dressPitch();
    return;
  }
  startOver(match);
  if (playOn(match)) overNew = true;
  if (match.result) nextBall();
}

/** The last ball's decision has gone into the score: the next prepare() moves the match on. */
let settled = false;

function prepare(spec: BallSpec = {}) {
  if (!bowler || !batter || !fielding) return;
  if (settled) {
    settled = false;
    nextBall();
  }
  demoCall = null;
  runout?.reset();
  runout = null;
  ms.wickets.find((w) => w.root.name === 'wicket_batter')?.knock(null);
  fielding.resetPlacement();
  current = spec.incident
    ?? (state.incident === 'mixed' ? (ballNo % 3 === 2 ? 'runout' : 'lbw') : (state.incident as 'lbw' | 'runout'));
  if (current === 'runout') {
    prepareRunout(spec);
    return;
  }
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
  if (spec.kind && match.bowler.kind !== spec.kind) {
    const pool = ATTACK.filter((b) => b.kind === spec.kind);
    match.bowler = pool[Math.floor(Math.random() * pool.length)];
  }
  // a delivery picked in the GUI comes from a bowler who bowls it (an off-break brings on the off-spinner)
  const variation = spec.variation ?? (state.variation === 'auto' ? undefined : (state.variation as Variation));
  if (variation && !match.bowler.mix[variation] && (!pickKind() || spec.variation)) {
    match.bowler = ATTACK.find((b) => b.mix[variation]) ?? match.bowler;
  }
  const bw = spec.kind || (variation && spec.variation) ? match.bowler : currentBowler();
  bowler = bringOn(bw);
  batter.root.visible = true;
  fielding.setField(bw.kind);
  const kind: BowlerKind = bowlers[bw.kind] ? bw.kind : 'pace';
  // the generator: the kind of shout, then a delivery that produces it
  const want = spec.case ?? (state.shout === 'auto' ? undefined : (state.shout as CaseId));
  staged = stageShout(rigs[kind]!, bw, match.pitch, { want, variation: variation && bw.mix[variation] ? variation : undefined });
  bowler.root.position.x = staged.bowlerX;
  batter.root.position.set(staged.batterX, 0, BATTER_Z + staged.batterZ);
  delivery = createDelivery({
    bowler, batter, ball, bowlerMeta: bowlMeta[kind], batterMeta,
    flight: staged.flight, impactOffset: staged.impactOffset,
  });
  const got = delivery.plan.drs, exp = staged.preview.drs;
  if (got.pitching !== exp.pitching || got.impact !== exp.impact || got.wickets !== exp.wickets) {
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
  matchNew = overNew = false;
  hud.setPhase('delivery');
  showScore();
  hud.setBowler(bw.name, bw.style, null);
  hud.drawMap(null);
}

/** Stage a run-out: the striker's end, keeper up, point with the ball, the non-striker coming back for the second. */
function prepareRunout(spec: BallSpec) {
  const f = fielding!;
  delivery = null;
  f.setField('pace');
  f.setTime(0, FIELD_SET);
  const wicket = ms.wickets.find((w) => w.root.name === 'wicket_batter')!;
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

function setMode(m: Mode) {
  mode = m;
  modeT = 0;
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
interface Review { given: 'out' | 'notout' | null; t: number; done: Set<string>; final: FinalView }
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
const HOLD_SECS = 3.5;     // final decision on screen before the next ball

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

const tonePitching = (v: string): Tone => (v === 'OUTSIDE LEG' ? 'notout' : 'out');
const toneOf = (v: string): Tone => (v === "UMPIRE'S CALL" ? 'umpire' : v === 'IN-LINE' || v === 'HITTING' ? 'out' : 'notout');

/** What DRS makes of the call: the final decision and whether the player got it right. */
function judge(p: Plan, given: 'out' | 'notout' | null): FinalView {
  const onField = given ?? 'notout'; // no finger raised: not out
  const v = p.drs.verdict;
  const decision = v === 'umpire' ? onField : v;
  const how: FinalView['how'] = v === 'umpire' ? 'umpire' : decision === onField ? 'stands' : 'overturned';
  const correct = given !== null && how !== 'overturned';
  const nextStreak = correct ? streak + 1 : 0;
  const xpGain = correct ? (how === 'umpire' ? 80 : 120) + nextStreak * 10 : 0;
  return { decision, how, given, correct, xp: xpGain, streak: nextStreak };
}

function startReview(given: 'out' | 'notout' | null) {
  if (runout) {
    const decision = runout.out ? 'out' : 'notout';
    const how: FinalView['how'] = given === null || given === decision ? 'stands' : 'overturned';
    const correct = given === decision;
    const nextStreak = correct ? streak + 1 : 0;
    review = { given, t: 0, done: new Set(), final: { decision, how, given, correct, xp: correct ? 120 + nextStreak * 10 : 0, streak: nextStreak } };
    setMode('review');
    hud.setPrompt(false);
    hud.setBadge('Replay · ¼ speed');
    hud.setPhase('review');
    hud.clearReview();
    setView('crease');
    return;
  }
  if (!delivery) return;
  review = { given, t: 0, done: new Set(), final: judge(delivery.plan, given) };
  setMode('review');
  hud.setPrompt(false);
  hud.setBadge(null);
  hud.setPhase('review');
  hud.clearReview();
  const onField = given ?? 'notout';
  hud.panel('original', onField === 'out' ? 'OUT' : 'NOT OUT', onField);
  hawk.load(delivery.plan);
  hawk.setVisible(true);
  applyView(camera, VIEWS.hawkeye, true);
}

/** Hawk-Eye's numbers for the ball, shown beside the panels during the review. */
function trackingText(p: Plan) {
  const what = staged ? `${VARIATION_NAME[staged.variation]}\n` : '';
  return `${what}${p.speedKmh.toFixed(1)} km/h\nSwing ${Math.abs(p.swingDeg).toFixed(1)}°\nDeviation ${Math.abs(p.deviationDeg).toFixed(1)}°`;
}
const wicketAtBat = () => ms.wickets.find((w) => w.root.name === 'wicket_batter')!;
const hitVel = new THREE.Vector3();

/** Leave the review layout: game camera back, overlay off, real ball and batter back. */
function endReviewView() {
  hawk.setVisible(false);
  hud.setTracking(null);
  if (current === 'lbw') wicketAtBat().knock(null);
  ball.mesh.visible = true;
  setOpacity(batter, 1);
  setOpacity(bowler, 1);
  hud.clearReview();
  fielding?.setOpacity(1);
  setView(viewNow());
}

function settle(f: FinalView) {
  streak = f.streak;
  if (f.correct) xp = (xp + 0.08) % 1;
  hud.setStreak(streak);
  hud.setXp(14, 'Senior umpire', xp);
  const out = f.decision === 'out';
  if (settleShout(match, out)) overNew = true;
  settled = true;
  showScore(false);
  if (match.result) setTimeout(() => { if (mode === 'review') hud.setBadge(match.result); }, 900);
  if (out) {
    crowd?.excite(1);
    setTimeout(() => crowd?.excite(0.12), 3500);
  }
}

/** Advance the review by dt; returns true when it has finished (time for the next ball). */
function stepReview(dt: number) {
  if (!delivery || !review) return true;
  const d = delivery, r = review, p = d.plan;
  r.t += dt;
  const once = (k: string, fn: () => void) => { if (!r.done.has(k)) { r.done.add(k); fn(); } };
  const tImpR = (REPLAY_LEAD + (d.tImpact - d.tRelease)) / REPLAY_RATE; // review time when the replay reaches the pad
  const tr = Math.min(d.tRelease - REPLAY_LEAD + r.t * REPLAY_RATE, d.tImpact);
  pose(tr); // no camera: no motion trail in the replay
  const after = r.t - tImpR;
  // fly from the broadcast angle to the stumps while the batter fades, then run the prediction into the stumps
  lerpView('hawkeye', 'hawkeyeStumps', smooth01((after - R_GLIDE) / GLIDE_SECS));
  const fade = 1 - smooth01((after - R_GLIDE - 0.15) / 0.4);
  setOpacity(batter, fade);
  setOpacity(bowler, fade);
  fielding?.setOpacity(fade);
  const predict = THREE.MathUtils.clamp((after - R_PREDICT) / PREDICT_SECS, 0, 1);
  hawk.set(tr - d.tRelease, predict);
  ball.mesh.visible = predict <= 0;
  if (tr >= d.tBounce) once('pitching', () => hud.panel('pitching', p.drs.pitching, tonePitching(p.drs.pitching)));
  if (after >= 0.2) once('impact', () => hud.panel('impact', p.drs.impact, toneOf(p.drs.impact)));
  if (after >= 0.5) once('track', () => hud.setTracking(trackingText(p)));
  // a ball that hits the stumps knocks the bails off, as the ball-tracking graphic shows it (at 0.55 speed)
  if (p.drs.wickets !== 'MISSING') {
    const s = (after - R_PREDICT - PREDICT_SECS) * 0.55;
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
  if (mode !== 'replay' && t < (runout ? runout.tHit : delivery!.tImpact)) return; // nothing to give yet
  startReview(c);
}
hud.onCall(call);

/** A second look inside the 3 seconds: the bounce and the impact (the bat and the bails for a run-out) at half
 *  speed. The clock keeps running and the call buttons stay live. */
function replay() {
  if ((!delivery && !runout) || mode !== 'decide') return;
  mode = 'replay';
  if (runout) {
    t = runout.tHit - 0.35;
    replayEnd = runout.tHit + 0.12;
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
    if (stepRunoutReview(dt)) {
      ballNo++;
      prepare();
    }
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
  t = Math.min(t + dt * state.slowmo, ro.duration);
  pose(t);
  if (t >= ro.tHit + 0.05 && !appealed) {
    appealed = true;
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
function decideClock() {
  const left = DECIDE_SECS - modeT;
  hud.setPrompt(true, left, Math.max(0, left / DECIDE_SECS));
  if (left > 0) return false;
  hud.setBadge(null);
  startReview(null);
  return true;
}

function step(dt: number) {
  modeT += dt;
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
    if (stepReview(dt)) {
      ballNo++;
      prepare();
    }
    return;
  }
  if (mode === 'replay') {
    t += dt * REPLAY_SPEED;
    pose(t, camera);
    if (decideClock()) return;
    if (t > replayEnd) {
      hud.setBadge(null);
      mode = 'decide';
      t = Math.min(delivery.tImpact + modeT, delivery.duration); // back to the live action, which carried on meanwhile
    }
    return;
  }
  t = Math.min(t + dt * state.slowmo, delivery.duration);
  const phase = pose(t, camera);
  if (t >= delivery.tRelease && !speedShown) {
    hud.setBadge(null);
    hud.setBowler(match.bowler.name, match.bowler.style, delivery.plan.speedKmh);
    speedShown = true;
  }
  if ((phase === 'impact' || phase === 'after') && !appealed) {
    appealed = true;
    hud.appeal();
    crowd?.excite(0.7);
    setTimeout(() => crowd?.excite(0.12), 1800);
  }
  // the appeal: the call clock starts as the ball hits the pad
  if (mode === 'delivery' && t >= delivery.tImpact) {
    setMode('decide');
    hud.setPhase('decide');
  }
  if (mode === 'decide') {
    if (DEMO) {
      // random balls after the scripted ones: mostly the right call, sometimes not
      const right = delivery.plan.drs.verdict === 'notout' ? 'notout' : 'out';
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
const gui = new GUI({ title: "Umpire's Call · phone" });
gui.add(state, 'look', LOOKS).name('lighting').onChange((v: Look) => ms.setLighting(v));
const phoneViews = Object.keys(VIEWS).filter((k) => VIEWS[k].phone);
gui.add(state, 'incident', { 'LBW shouts': 'lbw', 'Run-outs': 'runout', 'Mixed': 'mixed' }).name('incident')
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
gui.add(state, 'view', phoneViews).name('camera · LBW').listen().onChange(() => { if (current === 'lbw' && mode !== 'review') setView(viewNow()); });
gui.add(state, 'runoutView', phoneViews).name('camera · run-out').onChange(() => { if (current === 'runout' && mode !== 'review') setView(viewNow()); });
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
      + `.shot .appeal.show{animation:none;opacity:1;transform:rotate(-3deg)}.shot .dp,.shot .final{transition:none}`;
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
  appealed = t >= d.tImpact;
  speedShown = t >= d.tRelease;
  hud.setPhase(t > d.tImpact + 0.6 ? 'decide' : 'delivery');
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
  at(d.tImpact + 0.7);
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
  cullField,
};
