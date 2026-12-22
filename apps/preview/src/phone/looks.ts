// Dev only: the app's screens (the real menus and HUD, from menu.ts, hud.ts and phone.css) in light and dark, with
// sample progress, over a painted stand-in for the ground. ?view=<name>&mode=light|dark shows one for a screenshot.
import './phone.css';
import { createMenu, type MenuHooks } from './menu';
import { createHud } from './hud';
import { loadProfile, BADGES, type Profile } from '../lib/profile';
import { HOT_STREAK } from './modes';

const VIEWS = ['home', 'settings', 'credits', 'career', 'daily', 'drills', 'profile', 'shop', 'pause', 'summary', 'offer', 'tip',
  'hud', 'lower', 'review'] as const;
type View = typeof VIEWS[number];

const q = new URLSearchParams(location.search);
const one = q.get('view') as View | null;
const modes = q.get('mode') ? [q.get('mode')!] : ['light', 'dark'];
const h = Number(q.get('h') ?? 0);
const host = document.getElementById('looks')!;
document.body.classList.toggle('single', !!one);
const noop = () => {};
const hooks: MenuHooks = { start: noop, resume: noop, quit: noop, settings: noop, ground: noop, save: noop, reset: noop };

/** A player some way in: a level, coins, a career match passed, a few badges, a record by decision. */
function sample(): Profile {
  const p = loadProfile();
  Object.assign(p, { points: 4380, peak: 4620, coins: 1250, tutorialDone: true, badges: BADGES.slice(0, 5).map((b) => b.id) });
  p.best = { survival: 23, time: 31, streak: 14, hot: 12, daily: { '2026-12-21': 840, '2026-12-20': 720, '2026-12-19': 910 } };
  p.counts = { ...p.counts, decisions: 412, matches: 9 };
  p.career = { tier: 1, passed: 1, champion: false };
  p.owned = ['day', 'night'];
  p.ground = 'night';
  p.week = { ...p.week, xp: 820, best: 1460 };
  p.stats = { plumb: { right: 58, total: 61 }, hittingEdge: { right: 21, total: 30 }, outsideLeg: { right: 17, total: 20 },
    missingLeg: { right: 9, total: 16 }, edge: { right: 26, total: 29 } };
  p.boosts = { saver: 2, time: 1, double: 0 };
  p.settings = { ...p.settings, volume: 0.8, vibrate: true, leftHanded: false, difficulty: 'medium', format: 'mixed', venue: 'lords',
    theme: 'auto' };
  return p;
}

function build(view: View, mode: string) {
  const fig = document.createElement('figure');
  const screen = document.createElement('div');
  screen.className = `screen${mode === 'dark' ? ' dark' : ''}`;
  if (h) screen.style.height = `${h}px`;
  screen.innerHTML = '<div class="backdrop"></div>';
  fig.appendChild(screen);
  if (!one) {
    const cap = document.createElement('figcaption');
    cap.textContent = `${view} · ${mode}`;
    fig.appendChild(cap);
  }
  host.appendChild(fig);
  const p = sample();
  const hud = createHud(screen);
  hud.setOver(['1', '.', '4', 'W', '2', '?']);
  hud.setStreak(8);
  hud.setMode('Lives ♥♥♡ · 9 right');
  const menu = createMenu(screen, () => p, hooks);
  const go = (sel: string) => screen.querySelector<HTMLElement>(sel)!.click();
  if (view === 'hud') {
    hud.setPhase('decide');
    hud.setPrompt(true, 6, 0.72);
    hud.setTag('HAT-TRICK BALL', true);
    hud.setBall(['Googly', 'Right-arm leg-break']);
  } else if (view === 'lower') {
    hud.setPhase('delivery');
    hud.setBall(['Outswinger', 'Right-arm fast']);
  } else if (view === 'review') {
    hud.setPhase('review');
    hud.panel('original', 'OUT', 'out');
    hud.reviewBy('IND REVIEW');
    hud.panel('pitching', 'IN LINE', 'out');
    hud.panel('impact', 'IN LINE', 'out');
    hud.panel('wickets', 'HITTING', 'out');
    hud.final({ decision: 'out', how: 'stands', review: { team: 'IND', kept: false }, given: 'out', correct: true, xp: 120, streak: 9 });
  } else {
    menu.home();
    if (view === 'settings' || view === 'credits') go('[data-go="settings"]');
    if (view === 'credits') go('[data-go="credits"]');
    if (['career', 'daily', 'drills', 'profile', 'shop'].includes(view)) go(`[data-go="${view}"]`);
    if (view === 'pause') menu.pause();
    if (view === 'summary') {
      menu.summary({ title: 'Survival over', sub: '23 right before the third wrong call', passed: null,
        rows: [['Right calls', '23 of 26'], ['Accuracy', '88%'], ['Best run', '14']], xp: 460, coins: 120,
        badges: [BADGES[1]], again: HOT_STREAK });
    }
    if (view === 'offer') menu.streakOffer(12, noop, noop);
    if (view === 'tip') menu.tip('Pitched outside leg? It can\'t be lbw, however plumb it looks.', noop);
  }
}

for (const view of one ? [one] : VIEWS) for (const mode of modes) build(view, mode);
void document.fonts.ready.then(() => { document.body.dataset.ready = '1'; });
