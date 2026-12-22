// The menus over the ground: home (play, career, daily, survival, time attack, Test match, drills, tutorial),
// the career ladder, the drills, the profile (rank, accuracy by decision, badges, this week's ladder), the shop
// (grounds), the team picker, settings, the pause sheet, a tip card, and the summary at the end of a game.
import {
  BADGES, KIND_NAME, SHOP, BOOSTS, PACKS, MAX_LEVEL, pointsFor, titleFor, umpireLevel, today, type Badge, type Profile,
  type BoostId,
} from '../lib/profile';
import {
  DRILLS, QUICK, SURVIVAL, HOT_STREAK, TEST_MATCH, TIERS, TIME_ATTACK, TUTORIAL_MODE, careerMode, dailyMode, drillMode, LEVELS,
  type ModeDef, type Level,
} from './modes';
import { VENUES, VENUE_IDS } from '../lib/venues';
import { PICK_TEAMS, TEAM_BY_ID, teamUi } from '../lib/teams';
import { emblemSvg } from './logo';

const I = {
  play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
  trophy: '<path d="M7 4h10v4a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8"/>',
  cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  test: '<path d="M5 20V5M19 20V5M9 20V8M15 20V8M4 20h16"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  book: '<path d="M5 4h9a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4z"/><path d="M9 8h5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/>',
  bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  lock: '<rect x="6" y="11" width="12" height="9" rx="2"/><path d="M9 11V8a3 3 0 0 1 6 0v3"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  coin: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.5 10.5h4a1.5 1.5 0 0 1 0 3h-3"/>',
  flame: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-5 1-8z"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  shield: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  // settings
  vol: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  buzz: '<rect x="8" y="4" width="8" height="16" rx="2"/><path d="M4.5 9v6M19.5 9v6"/>',
  gauge: '<path d="M4.5 16.5a8 8 0 1 1 15 0"/><path d="M12 16.5l3.5-5"/>',
  ball: '<circle cx="12" cy="12" r="8"/><path d="M8.5 5c2.2 4.3 2.2 9.7 0 14M15.5 5c-2.2 4.3-2.2 9.7 0 14"/>',
  ground: '<ellipse cx="12" cy="12" rx="9.5" ry="7"/><rect x="10.3" y="8.5" width="3.4" height="7" rx="0.6"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  swap: '<path d="M7 7.5h12M15.5 4l3.5 3.5-3.5 3.5M17 16.5H5M8.5 13 5 16.5 8.5 20"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.1"/>',
  reset: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
  theme: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
  shirt: '<path d="M9 3.5 4 6l1.8 4.2 2.2-1V20h8V9.2l2.2 1L20 6l-5-2.5a3 3 0 0 1-6 0z"/>',
};
const icon = (k: keyof typeof I, cls = '') =>
  `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${I[k]}</svg>`;
const n = (v: number) => Math.round(v).toLocaleString('en-GB');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export interface SummaryView {
  title: string;
  sub?: string;
  /** Passed (career match): shows a stamp; null for modes without a pass mark. */
  passed?: boolean | null;
  rows: [string, string][];
  xp: number;
  coins: number;
  badges: Badge[];
  again?: ModeDef | null;
}

export interface MenuHooks {
  start(m: ModeDef): void;
  resume(): void;
  quit(): void;
  /** Settings changed (already saved in the profile). */
  settings(): void;
  /** The ground picked in the shop. */
  ground(id: string): void;
  save(): void;
  reset(): void;
}

export interface Menu {
  readonly open: boolean;
  home(): void;
  pause(): void;
  summary(s: SummaryView): void;
  tip(text: string, go: () => void): void;
  /** Hot Streak, a wrong call: keep the streak with a Streak Saver (or buy some), or end the run. */
  streakOffer(streak: number, use: () => void, end: () => void): void;
  hide(): void;
  toast(title: string, text: string): void;
  /** Take the toast away now (what it announced is done). */
  untoast(): void;
  /** Pick the batting and the bowling team before a game; `done` gets the pair (the menu then waits for the game). */
  teams(done: (batting: string, bowling: string) => void, back: () => void): void;
}

export function createMenu(parent: HTMLElement, profile: () => Profile, hooks: MenuHooks): Menu {
  const el = document.createElement('div');
  el.className = 'menu';
  parent.appendChild(el);
  const toastEl = document.createElement('div');
  toastEl.className = 'toast';
  parent.appendChild(toastEl);
  let open = false;

  const hudEl = () => parent.querySelector('.hud');
  const show = (html: string, cls = '') => {
    el.className = `menu on ${cls}`;
    el.innerHTML = html;
    el.scrollTop = 0;
    open = true;
    // full-screen menus hide the game's HUD (all but the phone's status bar); sheets and tips sit over it
    hudEl()?.classList.toggle('menufull', cls === '' || cls === 'home');
  };
  const on = (sel: string, fn: (e: HTMLElement) => void) =>
    el.querySelectorAll<HTMLElement>(sel).forEach((b) => b.addEventListener('click', () => fn(b)));
  const header = (title: string) =>
    `<div class="mhead"><button class="mback">${icon('back')}</button><h2>${esc(title)}</h2>${coins()}</div>`;
  const coins = () => `<div class="mcoins">${icon('coin')}<b>${n(profile().coins)}</b></div>`;

  /** The umpire's level (1-100) and points: the level follows the points, down as well as up. */
  function rankCard() {
    const p = profile();
    const r = umpireLevel(p.points);
    return `<div class="mrank">
      <div class="shield"><b>${r.level}</b></div>
      <div class="rk"><div class="rn">Level ${r.level} umpire<small>${esc(r.title)}</small></div>
        <div class="bar"><i style="width:${Math.round(r.frac * 100)}%"></i></div>
        <div class="rx"><b>${n(p.points)} pts</b>${r.next ? ` · ${n(r.next - p.points)} to level ${r.level + 1}` : ' · the top level'}</div></div>
      ${coins()}</div>`;
  }

  /** "PAK v IND": the batting side first. */
  const matchup = (p: Profile) => `${TEAM_BY_ID[p.settings.batting]?.short ?? '?'} v ${TEAM_BY_ID[p.settings.bowling]?.short ?? '?'}`;
  /** A team's colours as a round swatch (the shirt, and the second colour in a corner). */
  const swatch = (id: string) => {
    const t = TEAM_BY_ID[id];
    return `<i class="tsw" style="--a:${t.shirt};--b:${teamUi(t).second}"></i>`;
  };

  /** The two sides, from the ten teams in their colours. The same team can't be both: picking the other side's team
   *  swaps them. Before every match ('Play') and from Settings ('Save'). */
  function teamPicker(go: string, done: (batting: string, bowling: string) => void, back: () => void) {
    const s = profile().settings;
    let bat = TEAM_BY_ID[s.batting] ? s.batting : 'PAK', bowl = TEAM_BY_ID[s.bowling] && s.bowling !== bat ? s.bowling : bat === 'IND' ? 'PAK' : 'IND';
    const grid = (side: 'bat' | 'bowl') => `<div class="tpick">${PICK_TEAMS.map((id) => {
      const t = TEAM_BY_ID[id], mine = side === 'bat' ? bat : bowl, theirs = side === 'bat' ? bowl : bat;
      return `<button data-side="${side}" data-id="${id}" class="${id === mine ? 'on' : id === theirs ? 'other' : ''}"
        style="--a:${t.shirt};--ring:${teamUi(t).accLight}" aria-pressed="${id === mine}" aria-label="${esc(t.name)}">${swatch(id)}<span>${t.short}</span></button>`;
    }).join('')}</div>`;
    const render = () => {
      const a = TEAM_BY_ID[bat], b = TEAM_BY_ID[bowl], ua = teamUi(a), ub = teamUi(b);
      show(`${header('Teams')}<div class="mbody teams">
        <div class="tvs" style="--a:${ua.main};--a2:${ua.second};--ai:${ua.ink};--b:${ub.main};--b2:${ub.second};--bi:${ub.ink}">
          <div class="ta"><small>BATTING</small><b>${esc(titleCase(a.name))}</b></div><em>v</em>
          <div class="tb"><small>BOWLING</small><b>${esc(titleCase(b.name))}</b></div></div>
        <div class="tsel"><b>Batting team</b><span>${esc(titleCase(a.name))}</span></div>${grid('bat')}
        <div class="tsel"><b>Bowling team</b><span>${esc(titleCase(b.name))}</span></div>${grid('bowl')}
        <button class="mplay tgo" data-go="teams-done">${icon(go === 'Play' ? 'play' : 'check')}<span><b>${go.toUpperCase()}</b>
          <small>${go === 'Play' ? 'They stay for the whole match' : 'Their kits and colours from the next ball'}</small></span></button>
      </div>`);
      on('.mback', back);
      on('[data-side]', (x) => {
        const id = x.dataset.id!;
        if (x.dataset.side === 'bat') { if (id === bowl) bowl = bat; bat = id; }
        else { if (id === bat) bat = bowl; bowl = id; }
        render();
      });
      on('[data-go="teams-done"]', () => done(bat, bowl));
    };
    render();
  }
  const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

  /** The player's difficulty (an older save's auto / hard read as easy / difficult). */
  function levelOf(p: Profile): Level {
    const d = p.settings.difficulty as string;
    return d === 'hard' || d === 'difficult' ? 'difficult' : d === 'medium' ? 'medium' : 'easy';
  }

  function home() {
    const p = profile();
    const t = TIERS[Math.min(p.career.tier, TIERS.length - 1)];
    const best = p.best.daily[today()];
    const lvl = levelOf(p);
    show(`
      <div class="mlogo">${emblemSvg()}<div class="wm"><span>THIRD</span><b>UMPIRE</b></div></div>
      ${rankCard()}
      <button class="mplay" data-go="quick">${icon('play')}<span><b>PLAY</b><small>${esc(matchup(p))} · ${p.settings.format === 'mixed' ? 'T20 or ODI' : p.settings.format}${p.settings.venue && p.settings.venue !== 'auto' ? ` at ${VENUES[p.settings.venue].name}` : ''}</small></span></button>
      <div class="mlevel" role="radiogroup" aria-label="Difficulty">${(Object.keys(LEVELS) as Level[]).map((l) =>
        `<button role="radio" aria-checked="${lvl === l}" class="${l}${lvl === l ? ' on' : ''}" data-lvl="${l}">${LEVELS[l].name}</button>`).join('')}</div>
      <div class="mlvltext">${esc(LEVELS[lvl].text)}</div>
      <button class="mhot" data-go="streak">${icon('flame')}<span><b>HOT STREAK</b><small>How many right in a row? One wrong call and it's over</small></span><em>${p.best.hot ? `Best<br><b>${p.best.hot}</b>` : 'NEW'}</em></button>
      <div class="mgrid">
        <button class="tile" data-go="career">${icon('trophy')}<b>Career</b><small>${p.career.champion ? 'Champion' : `${esc(t.name)} · ${p.career.passed}/${t.matches}`}</small></button>
        <button class="tile" data-go="daily">${icon('cal')}<b>Daily challenge</b><small>${best != null ? `Today: ${n(best)} pts` : '10 balls, same for all'}</small></button>
        <button class="tile" data-go="survival">${icon('heart')}<b>Survival</b><small>Best ${p.best.survival} · 3 lives</small></button>
        <button class="tile" data-go="time">${icon('clock')}<b>Time attack</b><small>Best ${p.best.time} · 90 s</small></button>
        <button class="tile" data-go="test">${icon('test')}<b>Test match</b><small>5 days, a wearing pitch</small></button>
        <button class="tile" data-go="drills">${icon('target')}<b>Drills</b><small>${DRILLS.length} skills</small></button>
      </div>
      <button class="mtut ${p.tutorialDone ? '' : 'new'}" data-go="tutorial">${icon('book')}<span><b>How to umpire</b><small>5-ball tutorial: the lbw law in practice</small></span></button>
      <div class="mnav">
        <button data-go="profile">${icon('user')}<span>Profile</span></button>
        <button data-go="shop">${icon('bag')}<span>Shop</span></button>
        <button data-go="settings">${icon('gear')}<span>Settings</span></button>
      </div>`, 'home');
    on('[data-lvl]', (b) => {
      profile().settings.difficulty = b.dataset.lvl as Level;
      hooks.save();
      hooks.settings();
      home();
    });
    on('[data-go]', (b) => {
      const go = b.dataset.go!;
      if (go === 'quick') hooks.start(QUICK);
      else if (go === 'streak') hooks.start(HOT_STREAK);
      else if (go === 'survival') hooks.start(SURVIVAL);
      else if (go === 'time') hooks.start(TIME_ATTACK);
      else if (go === 'test') hooks.start(TEST_MATCH);
      else if (go === 'tutorial') hooks.start(TUTORIAL_MODE);
      else if (go === 'daily') daily();
      else if (go === 'career') career();
      else if (go === 'drills') drills();
      else if (go === 'profile') profileScreen();
      else if (go === 'shop') shop();
      else if (go === 'settings') settings();
    });
  }

  function career() {
    const p = profile();
    const rows = TIERS.map((t, i) => {
      const state = p.career.champion || i < p.career.tier ? 'done' : i === p.career.tier ? 'now' : 'locked';
      return `<div class="tier ${state}">
        <div class="tn">${state === 'done' ? icon('check') : state === 'locked' ? icon('lock') : `<b>${i + 1}</b>`}</div>
        <div class="tt"><b>${esc(t.name)}</b><small>${esc(t.text)}</small>
          <small class="tm">${t.matches} match${t.matches > 1 ? 'es' : ''} · ${t.balls} decisions · pass ${Math.round(t.pass * 100)}% · ${t.decide} s to call${t.replay ? '' : ' · no replay'}</small>
          ${state === 'now' ? `<div class="pips">${Array.from({ length: t.matches }, (_, k) => `<i class="${k < p.career.passed ? 'on' : ''}"></i>`).join('')}</div>` : ''}
        </div></div>`;
    }).join('');
    show(`${header('Career')}<div class="mbody">${rows}
      ${p.career.champion ? '<p class="mnote">You have won the career. Play the final again any time.</p>' : ''}
      <button class="mbig" data-go="next">${icon('play')}<span>${p.career.champion ? 'Play the final' : `Next match: ${esc(TIERS[p.career.tier].name)}`}</span></button></div>`);
    on('.mback', home);
    on('[data-go="next"]', () => hooks.start(careerMode(p.career.champion ? TIERS.length - 1 : p.career.tier)));
  }

  function daily() {
    const p = profile();
    const d = today();
    const days = Object.entries(p.best.daily).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7);
    show(`${header('Daily challenge')}<div class="mbody">
      <p class="mlead">Ten balls, the same for every umpire today. 100 points a right call, a bonus for a quick one.</p>
      <div class="mstat"><span>Today</span><b>${d}</b></div>
      <div class="mstat"><span>Your best today</span><b>${p.best.daily[d] != null ? `${n(p.best.daily[d])} pts` : '—'}</b></div>
      <h3>Your last week</h3>
      ${days.length ? days.map(([k, v]) => `<div class="mrow"><span>${k}</span><b>${n(v)}</b></div>`).join('') : '<p class="mnote">No challenges played yet.</p>'}
      <p class="mnote">Online leaderboards need a server: they come with multiplayer.</p>
      <button class="mbig" data-go="go">${icon('play')}<span>Play today's challenge</span></button></div>`);
    on('.mback', home);
    on('[data-go="go"]', () => hooks.start(dailyMode(d)));
  }

  function drills() {
    show(`${header('Drills')}<div class="mbody">
      <p class="mlead">Ten balls of one thing, to sharpen one skill.</p>
      ${DRILLS.map((d) => `<button class="mitem" data-id="${d.id}"><b>${esc(d.name)}</b><small>${esc(d.text)}</small>${icon('play', 'go')}</button>`).join('')}
    </div>`);
    on('.mback', home);
    on('.mitem', (b) => hooks.start(drillMode(DRILLS.find((d) => d.id === b.dataset.id)!)));
  }

  function profileScreen() {
    const p = profile();
    const kinds = Object.entries(p.stats).sort((a, b) => b[1].total - a[1].total);
    const all = kinds.reduce((a, [, s]) => [a[0] + s.right, a[1] + s.total], [0, 0]);
    show(`${header('Profile')}<div class="mbody">
      ${rankCard()}
      <div class="mstats3">
        <div><b>${all[1] ? Math.round((all[0] / all[1]) * 100) : 0}%</b><small>right</small></div>
        <div><b>${n(p.counts.decisions)}</b><small>decisions</small></div>
        <div><b>${p.best.streak}</b><small>best streak</small></div>
      </div>
      <h3>This week's ladder</h3>
      <div class="mrow"><span>${p.week.id}</span><b>${p.week.xp > 0 ? '+' : ''}${n(p.week.xp)} pts</b></div>
      <div class="mrow"><span>Best week</span><b>${p.week.best > 0 || p.week.xp > 0 ? '+' : ''}${n(Math.max(p.week.best, p.week.xp))} pts</b></div>
      <div class="mrow"><span>Most points held</span><b>${n(p.peak)} pts</b></div>
      <h3>Accuracy by decision</h3>
      ${kinds.length ? kinds.map(([k, s]) => {
        const pc = s.total ? s.right / s.total : 0;
        return `<div class="acc"><span>${esc(KIND_NAME[k] ?? k)}</span><div class="bar"><i style="width:${Math.round(pc * 100)}%" class="${pc >= 0.8 ? 'hi' : pc >= 0.6 ? 'mid' : 'lo'}"></i></div><b>${s.right}/${s.total}</b></div>`;
      }).join('') : '<p class="mnote">Make some decisions first.</p>'}
      <h3>Badges · ${p.badges.length}/${BADGES.length}</h3>
      <div class="badges">${BADGES.map((b) => `<div class="bdg ${p.badges.includes(b.id) ? 'got' : ''}"><b>${esc(b.name)}</b><small>${esc(b.text)}</small></div>`).join('')}</div>
      <h3>Levels</h3>
      <p class="mnote">Right calls add points, wrong ones take them away: more for a right call on medium and difficult, less lost there. Your level follows your points.</p>
      ${[1, 10, 20, 30, 40, 50, 60, 75, 90, MAX_LEVEL].map((l) => `<div class="mrow ${p.points >= pointsFor(l) ? '' : 'dim'}"><span>Level ${l} · ${esc(titleFor(l))}</span><b>${n(pointsFor(l))} pts</b></div>`).join('')}
    </div>`);
    on('.mback', home);
  }

  function shop() {
    const p = profile();
    show(`${header('Shop')}<div class="mbody">
      <h3>Boosts</h3>
      ${BOOSTS.map((b) => {
        const have = p.boosts[b.id] ?? 0;
        const running = b.id === 'time' ? p.active.time : b.id === 'double' ? p.active.double : 0;
        return `<div class="mitem shop boost"><b>${esc(b.name)} <i class="own">× ${have}</i></b><small>${esc(b.text)}${running ? ` · <span class="run">on: ${running} balls left</span>` : ''}</small>
          <div class="btns">${b.balls ? `<button class="use" data-use="${b.id}" ${have < 1 ? 'disabled' : ''}>Use</button>` : ''}
          <button class="buy" data-boost="${b.id}" ${p.coins < b.coins ? 'disabled' : ''}>${icon('coin')}${n(b.coins)}</button></div></div>`;
      }).join('')}
      <h3>Packs</h3>
      <p class="mnote">Demo: nothing is charged. Real purchases go in with the store listing.</p>
      ${PACKS.map((k) => `<div class="mitem shop pack">${k.tag ? `<em class="tag">${esc(k.tag)}</em>` : ''}<b>${esc(k.name)}</b><small>${esc(k.text)}</small>
        <button class="buy money" data-pack="${k.id}">${esc(k.price)}</button></div>`).join('')}
      <h3>Grounds</h3>
      <p class="mlead">Grounds and conditions to umpire in. Coins come from right calls, matches and badges.</p>
      ${SHOP.map((it) => {
        const own = p.owned.includes(it.id), eq = p.ground === it.id;
        return `<div class="mitem shop ${eq ? 'eq' : ''}"><b>${esc(it.name)}</b><small>${esc(it.text)}</small>
          <button class="buy" data-id="${it.id}" ${!own && p.coins < it.price ? 'disabled' : ''}>${eq ? 'In use' : own ? 'Use' : `${icon('coin')}${n(it.price)}`}</button></div>`;
      }).join('')}
    </div>`);
    on('.mback', home);
    on('[data-boost]', (b) => {
      const def = BOOSTS.find((x) => x.id === b.dataset.boost)!;
      const pr = profile();
      if (pr.coins < def.coins) return;
      pr.coins -= def.coins;
      pr.boosts[def.id] = (pr.boosts[def.id] ?? 0) + 1;
      hooks.save();
      toastNow(`${def.name} bought`, `You have ${pr.boosts[def.id]}`);
      shop();
    });
    on('[data-use]', (b) => {
      const id = b.dataset.use as BoostId;
      const def = BOOSTS.find((x) => x.id === id)!;
      const pr = profile();
      if ((pr.boosts[id] ?? 0) < 1 || !def.balls) return;
      pr.boosts[id]--;
      if (id === 'time') pr.active.time += def.balls;
      if (id === 'double') pr.active.double += def.balls;
      hooks.save();
      toastNow(`${def.name} on`, `For the next ${def.balls} balls`);
      shop();
    });
    on('[data-pack]', (b) => {
      buyPack(b.dataset.pack!);
      shop();
    });
    on('[data-id]', (b) => {
      const it = SHOP.find((x) => x.id === b.dataset.id)!;
      const pr = profile();
      if (!pr.owned.includes(it.id)) {
        if (pr.coins < it.price) return;
        pr.coins -= it.price;
        pr.owned.push(it.id);
      }
      pr.ground = it.id;
      hooks.save();
      hooks.ground(it.id);
      shop();
    });
  }
  /** A pack for real money: in this demo nothing is charged, and the pack is given. */
  function buyPack(id: string) {
    const k = PACKS.find((x) => x.id === id);
    if (!k) return;
    const pr = profile();
    if (k.coins) pr.coins += k.coins;
    for (const [b, c] of Object.entries(k.boosts ?? {})) pr.boosts[b as BoostId] = (pr.boosts[b as BoostId] ?? 0) + (c ?? 0);
    hooks.save();
    toastNow(`${k.name} · demo purchase`, 'Nothing was charged');
  }
  function toastNow(title: string, text: string) {
    toastEl.innerHTML = `<b>${esc(title)}</b><small>${esc(text)}</small>`;
    toastEl.classList.remove('show');
    void toastEl.offsetWidth;
    toastEl.classList.add('show');
  }

  /** What the CC BY licences ask for (title, author, source, licence, changes), and thanks for the CC0 work. The
   *  same list, with every source, is in docs/CREDITS.md. */
  function credits() {
    const row = (what: string, text: string) => `<div class="mcred"><b>${what}</b><small>${text}</small></div>`;
    show(`${header('Credits')}<div class="mbody">
      ${row('Crowd sound', '"Free Crowd Cheering Sounds" by Gregor Quendel, opengameart.org/content/free-crowd-cheering-sounds, CC BY 4.0. Cut, mixed to mono and levelled.')}
      ${row('Match sounds, with thanks (CC0)', 'From freesound.org: the bat by martinimeniscus, the pad by chonkdonk, the crowd\'s "oooh" by noah0189, its groan by CHallSmith, its cheer by PARROT_ and its boos by the Freesound team.')}
      ${row('Trousers', '"Male trousers 2" by Mindfront, MakeHuman community assets, CC BY 4.0. Fitted to the players and recoloured.')}
      ${row('Spikes', '"Running shoes 01" by punkduck, MakeHuman community assets, CC BY 3.0. Logos removed, recoloured.')}
      ${row('Also, with thanks (CC0)', 'MakeHuman (bodies, skins, hair, clothes, the umpire\'s suit), Quaternius (movement clips), Poly Haven (skies).')}
      ${row('Fonts', 'Poppins by the Indian Type Foundry (the app\'s words) and Saira Condensed by Omnibus-Type (the replay panels and the shirts), both under the SIL Open Font License 1.1.')}
      ${row('Licences', 'CC BY 4.0: creativecommons.org/licenses/by/4.0. CC BY 3.0: creativecommons.org/licenses/by/3.0. CC0: creativecommons.org/publicdomain/zero/1.0.')}
    </div>`);
    on('.mback', settings);
  }

  /** Settings, in groups: big toggles, tap-to-pick buttons for the short lists, and the volume with its value. */
  function settings() {
    const s = profile().settings;
    const lvl = levelOf(profile());
    const vol = Math.round(s.volume * 100);
    const tog = (k: string, onNow: boolean) => `<input class="tog" type="checkbox" ${onNow ? 'checked' : ''} data-k="${k}" aria-label="${k}">`;
    const ic = (k: keyof typeof I) => `<span class="sic ${k}">${icon(k)}</span>`;
    const row = (k: keyof typeof I, title: string, sub: string, end: string) =>
      `<label class="srow">${ic(k)}<span class="stx"><b>${title}</b><small>${sub}</small></span>${end}</label>`;
    const seg = (k: string, cur: string, opts: [string, string][]) =>
      `<div class="seg seg${opts.length}" data-seg="${k}">${opts.map(([v, t]) =>
        `<button class="${v}${v === cur ? ' on' : ''}" data-v="${v}">${esc(t)}</button>`).join('')}</div>`;
    const pick = (k: keyof typeof I, title: string, body: string, note: string, noteKey = '') =>
      `<div class="sblk"><div class="srow">${ic(k)}<span class="stx"><b>${title}</b></span></div>${body}
        <p class="snote"${noteKey ? ` data-note="${noteKey}"` : ''}>${note}</p></div>`;
    show(`${header('Settings')}<div class="mbody sets">
      <h3 class="sgh">Look</h3>
      <div class="sgroup">
        ${pick('theme', 'Theme', seg('theme', s.theme ?? 'auto', [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto']]), 'Auto follows your phone\'s light or dark mode')}
      </div>
      <h3 class="sgh">Sound and feel</h3>
      <div class="sgroup">
        <div class="srow">${ic('vol')}<span class="stx"><b>Sound</b><small>Crowd, bat and ball</small></span><output class="sval">${vol}%</output></div>
        <div class="sslide"><input class="slide" type="range" min="0" max="1" step="0.05" value="${s.volume}" data-k="volume" aria-label="Sound" style="--p:${vol}%"></div>
        ${row('buzz', 'Vibration', 'Buzzes on right and wrong calls', tog('vibrate', s.vibrate))}
      </div>
      <h3 class="sgh">Game</h3>
      <div class="sgroup">
        <button class="srow" data-go="teams">${ic('shirt')}<span class="stx"><b>Teams</b><small>Batting ${esc(TEAM_BY_ID[s.batting]?.name ?? '?')} ·
          bowling ${esc(TEAM_BY_ID[s.bowling]?.name ?? '?')}</small></span><span class="tsws">${swatch(s.batting)}${swatch(s.bowling)}</span><span class="sgo">›</span></button>
        ${pick('gauge', 'Difficulty', seg('difficulty', lvl, [['easy', 'Easy'], ['medium', 'Medium'], ['difficult', 'Difficult']]), esc(LEVELS[lvl].text), 'difficulty')}
        ${pick('ball', 'Quick match', seg('format', s.format, [['mixed', 'T20 / ODI'], ['T20', 'T20'], ['ODI', 'ODI'], ['Test', 'Test']]), 'Test: whites, the red ball, umpires in suits')}
        ${pick('ground', 'Ground', seg('venue', s.venue, [['auto', 'Any'], ...VENUE_IDS.map((v) => [v, VENUES[v].name] as [string, string])]), 'Lord\'s and the MCG: fast and bouncy. Sharjah: slow and low')}
      </div>
      <h3 class="sgh">Accessibility</h3>
      <div class="sgroup">
        ${row('eye', 'Colour-blind panels', 'Blue and orange instead of green and red', tog('colourBlind', s.colourBlind))}
        ${row('swap', 'Left-handed buttons', 'OUT on the left, NOT OUT on the right', tog('leftHanded', s.leftHanded))}
      </div>
      <h3 class="sgh">About</h3>
      <div class="sgroup">
        <button class="srow" data-go="credits">${ic('info')}<span class="stx"><b>Credits</b><small>Artwork and sounds by others, and their licences</small></span><span class="sgo">›</span></button>
      </div>
      <button class="sdanger" data-go="reset">${icon('reset')}<span>Reset all progress</span></button>
      <p class="sver">Third Umpire · 0.2.0 demo</p>
    </div>`);
    on('.mback', home);
    const st = () => profile().settings as unknown as Record<string, unknown>;
    const changed = () => { hooks.save(); hooks.settings(); };
    el.querySelectorAll<HTMLInputElement>('input[data-k]').forEach((inp) => {
      if (inp.type === 'range') inp.addEventListener('input', () => {
        const pc = Math.round(Number(inp.value) * 100);
        inp.style.setProperty('--p', `${pc}%`);
        el.querySelector('.sval')!.textContent = `${pc}%`;
      });
      inp.addEventListener('change', () => {
        st()[inp.dataset.k!] = inp.type === 'checkbox' ? inp.checked : Number(inp.value);
        changed();
      });
    });
    el.querySelectorAll<HTMLElement>('[data-seg]').forEach((g) => g.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
      b.addEventListener('click', () => {
        const k = g.dataset.seg!;
        st()[k] = b.dataset.v;
        g.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        if (k === 'difficulty') el.querySelector('[data-note="difficulty"]')!.textContent = LEVELS[b.dataset.v as Level].text;
        changed();
      })));
    on('[data-go="credits"]', credits);
    on('[data-go="teams"]', () => teamPicker('Save', (bat, bowl) => {
      const st2 = profile().settings;
      st2.batting = bat;
      st2.bowling = bowl;
      changed();
      settings();
    }, settings));
    on('[data-go="reset"]', (b) => {
      if (b.dataset.sure) { hooks.reset(); home(); return; }
      b.dataset.sure = '1';
      b.textContent = 'Tap again to wipe points, coins, badges and career';
    });
  }

  return {
    get open() { return open; },
    home,
    teams(done, back) {
      teamPicker('Play', done, back);
    },
    pause() {
      show(`<div class="msheet"><h2>Paused</h2>
        <button class="mbig" data-go="resume">${icon('play')}<span>Resume</span></button>
        <button class="mbig alt" data-go="quit">${icon('back')}<span>Back to the menu</span></button></div>`, 'dim');
      on('[data-go="resume"]', () => { this.hide(); hooks.resume(); });
      on('[data-go="quit"]', () => hooks.quit());
    },
    summary(s) {
      toastEl.classList.remove('show');
      show(`<div class="msum">
        <h2>${esc(s.title)}</h2>${s.sub ? `<p class="mlead">${esc(s.sub)}</p>` : ''}
        ${s.passed != null ? `<div class="stamp ${s.passed ? 'pass' : 'fail'}">${s.passed ? 'PASSED' : 'NOT PASSED'}</div>` : ''}
        ${s.rows.map(([a, b]) => `<div class="mrow"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')}
        <div class="mgain"><span class="${s.xp < 0 ? 'lost' : ''}">${s.xp < 0 ? '−' : '+'}${n(Math.abs(s.xp))} pts</span><span>${icon('coin')} +${n(s.coins)}</span></div>
        ${s.badges.length ? `<h3>New badges</h3>${s.badges.map((b) => `<div class="bdg got"><b>${esc(b.name)}</b><small>${esc(b.text)}</small></div>`).join('')}` : ''}
        ${rankCard()}
        ${s.again ? `<button class="mbig" data-go="again">${icon('play')}<span>Play again</span></button>` : ''}
        <button class="mbig alt" data-go="home">${icon('back')}<span>Menu</span></button></div>`, 'dim');
      on('[data-go="again"]', () => hooks.start(s.again!));
      on('[data-go="home"]', () => home());
    },
    streakOffer(streak, use, end) {
      const draw = () => {
        const have = profile().boosts.saver ?? 0;
        const savers = PACKS.find((k) => k.id === 'savers3')!;
        show(`<div class="moffer">
          <div class="flame">${icon('flame')}</div>
          <small>STREAK LOST</small>
          <h2>${streak} in a row</h2>
          <p>Keep it going? A Streak Saver puts you back where you were.</p>
          <button class="mbig save" data-go="use" ${have < 1 ? 'disabled' : ''}>${icon('shield')}<span>Use a Streak Saver <i>(you have ${have})</i></span></button>
          ${have < 1 ? `<button class="mbig buyit" data-go="buy">${icon('bolt')}<span>Get 3 Streak Savers · ${esc(savers.price)}</span></button>
          <button class="mbig alt" data-go="coins" ${profile().coins < BOOSTS[0].coins ? 'disabled' : ''}>${icon('coin')}<span>Buy one for ${n(BOOSTS[0].coins)} coins</span></button>` : ''}
          <button class="mbig alt" data-go="end">${icon('back')}<span>No thanks · restart</span></button>
        </div>`, 'dim');
        on('[data-go="use"]', () => {
          const pr = profile();
          if ((pr.boosts.saver ?? 0) < 1) return;
          pr.boosts.saver--;
          hooks.save();
          this.hide();
          use();
        });
        on('[data-go="buy"]', () => { buyPack('savers3'); draw(); });
        on('[data-go="coins"]', () => {
          const pr = profile();
          if (pr.coins < BOOSTS[0].coins) return;
          pr.coins -= BOOSTS[0].coins;
          pr.boosts.saver = (pr.boosts.saver ?? 0) + 1;
          hooks.save();
          draw();
        });
        on('[data-go="end"]', () => { this.hide(); end(); });
      };
      draw();
    },
    tip(text, go) {
      show(`<div class="mtip"><small>TIP</small><p>${esc(text)}</p><button class="mbig" data-go="go">${icon('play')}<span>Bowl it</span></button></div>`, 'clear');
      on('[data-go="go"]', () => { this.hide(); go(); });
    },
    hide() {
      el.className = 'menu';
      el.innerHTML = '';
      open = false;
      hudEl()?.classList.remove('menufull');
    },
    toast(title, text) {
      toastEl.innerHTML = `<b>${esc(title)}</b><small>${esc(text)}</small>`;
      toastEl.classList.remove('show');
      void toastEl.offsetWidth;
      toastEl.classList.add('show');
    },
    untoast() {
      toastEl.classList.remove('show');
    },
  };
}
