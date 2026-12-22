// The menus over the ground: home (play, career, daily, survival, time attack, Test match, drills, tutorial),
// the career ladder, the drills, the profile (rank, accuracy by decision, badges, this week's ladder), the shop
// (grounds), settings, the pause sheet, a tip card, and the summary at the end of a game.
import {
  BADGES, KIND_NAME, SHOP, RANKS, rankOf, today, type Badge, type Profile,
} from '../lib/profile';
import {
  DRILLS, QUICK, SURVIVAL, TEST_MATCH, TIERS, TIME_ATTACK, TUTORIAL_MODE, careerMode, dailyMode, drillMode, type ModeDef,
} from './modes';
import { VENUES, VENUE_IDS } from '../lib/venues';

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
  share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/>',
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
  /** Share the result (a card with the last decision's frame); absent: no share button. */
  share?: () => void;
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
  hide(): void;
  toast(title: string, text: string): void;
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

  function rankCard() {
    const p = profile();
    const r = rankOf(p.xp);
    return `<div class="mrank">
      <div class="shield"><b>${r.level}</b></div>
      <div class="rk"><div class="rn">${esc(r.name)}</div>
        <div class="bar"><i style="width:${Math.round(r.frac * 100)}%"></i></div>
        <div class="rx">${n(p.xp)} XP${r.next ? ` · ${n(r.next.xp - p.xp)} to ${esc(r.next.name)}` : ' · top of the ladder'}</div></div>
      ${coins()}</div>`;
  }

  function home() {
    const p = profile();
    const t = TIERS[Math.min(p.career.tier, TIERS.length - 1)];
    const best = p.best.daily[today()];
    show(`
      <div class="mlogo"><span>UMPIRE'S</span><b>CALL</b></div>
      ${rankCard()}
      <button class="mplay" data-go="quick">${icon('play')}<span><b>PLAY</b><small>Endless match: ${p.settings.format === 'mixed' ? 'T20 or ODI' : p.settings.format}${p.settings.venue && p.settings.venue !== 'auto' ? ` at ${VENUES[p.settings.venue].name}` : ''}</small></span></button>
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
    on('[data-go]', (b) => {
      const go = b.dataset.go!;
      if (go === 'quick') hooks.start(QUICK);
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
      <div class="mrow"><span>${p.week.id}</span><b>${n(p.week.xp)} XP</b></div>
      <div class="mrow"><span>Best week</span><b>${n(Math.max(p.week.best, p.week.xp))} XP</b></div>
      <h3>Accuracy by decision</h3>
      ${kinds.length ? kinds.map(([k, s]) => {
        const pc = s.total ? s.right / s.total : 0;
        return `<div class="acc"><span>${esc(KIND_NAME[k] ?? k)}</span><div class="bar"><i style="width:${Math.round(pc * 100)}%" class="${pc >= 0.8 ? 'hi' : pc >= 0.6 ? 'mid' : 'lo'}"></i></div><b>${s.right}/${s.total}</b></div>`;
      }).join('') : '<p class="mnote">Make some decisions first.</p>'}
      <h3>Badges · ${p.badges.length}/${BADGES.length}</h3>
      <div class="badges">${BADGES.map((b) => `<div class="bdg ${p.badges.includes(b.id) ? 'got' : ''}"><b>${esc(b.name)}</b><small>${esc(b.text)}</small></div>`).join('')}</div>
      <h3>Ranks</h3>
      ${RANKS.map((r, i) => `<div class="mrow ${p.xp >= r.xp ? '' : 'dim'}"><span>${i + 1} · ${esc(r.name)}</span><b>${n(r.xp)} XP</b></div>`).join('')}
    </div>`);
    on('.mback', home);
  }

  function shop() {
    const p = profile();
    show(`${header('Shop')}<div class="mbody">
      <p class="mlead">Grounds and conditions to umpire in. Coins come from right calls, matches and badges.</p>
      ${SHOP.map((it) => {
        const own = p.owned.includes(it.id), eq = p.ground === it.id;
        return `<div class="mitem shop ${eq ? 'eq' : ''}"><b>${esc(it.name)}</b><small>${esc(it.text)}</small>
          <button class="buy" data-id="${it.id}" ${!own && p.coins < it.price ? 'disabled' : ''}>${eq ? 'In use' : own ? 'Use' : `${icon('coin')}${n(it.price)}`}</button></div>`;
      }).join('')}
    </div>`);
    on('.mback', home);
    on('.buy', (b) => {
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

  function settings() {
    const s = profile().settings;
    show(`${header('Settings')}<div class="mbody">
      <label class="mset"><span>Sound</span><input type="range" min="0" max="1" step="0.05" value="${s.volume}" data-k="volume"></label>
      <label class="mset"><span>Vibration</span><input type="checkbox" ${s.vibrate ? 'checked' : ''} data-k="vibrate"></label>
      <label class="mset"><span>Colour-blind panels<small>Blue and orange instead of green and red</small></span><input type="checkbox" ${s.colourBlind ? 'checked' : ''} data-k="colourBlind"></label>
      <label class="mset"><span>Left-handed buttons<small>OUT on the left, NOT OUT on the right</small></span><input type="checkbox" ${s.leftHanded ? 'checked' : ''} data-k="leftHanded"></label>
      <label class="mset"><span>Difficulty<small>Auto: harder calls and less time as you rise</small></span>
        <select data-k="difficulty"><option value="auto">Auto</option><option value="easy">Easy</option><option value="hard">Hard</option></select></label>
      <label class="mset"><span>Quick match format<small>Test: whites, the red ball, umpires in suits</small></span>
        <select data-k="format"><option value="mixed">T20 or ODI</option><option value="T20">T20</option><option value="ODI">ODI</option><option value="Test">Test</option></select></label>
      <label class="mset"><span>Ground<small>Lord's and the MCG: fast, bouncy pitches. Sharjah: slow and low</small></span>
        <select data-k="venue"><option value="auto">Any ground</option>${VENUE_IDS.map((v) => `<option value="${v}">${VENUES[v].name}</option>`).join('')}</select></label>
      <button class="mdanger" data-go="reset">Reset all progress</button>
    </div>`);
    el.querySelectorAll<HTMLSelectElement>('select[data-k]').forEach((sel) => {
      sel.value = String((s as unknown as Record<string, unknown>)[sel.dataset.k!]);
    });
    on('.mback', home);
    el.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((inp) => inp.addEventListener('change', () => {
      const k = inp.dataset.k as keyof Profile['settings'];
      const st = profile().settings as unknown as Record<string, unknown>;
      st[k] = inp instanceof HTMLInputElement ? (inp.type === 'checkbox' ? inp.checked : Number(inp.value)) : inp.value;
      hooks.save();
      hooks.settings();
    }));
    on('[data-go="reset"]', (b) => {
      if (b.dataset.sure) { hooks.reset(); home(); return; }
      b.dataset.sure = '1';
      b.textContent = 'Tap again to wipe XP, coins, badges and career';
    });
  }

  return {
    get open() { return open; },
    home,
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
        <div class="mgain"><span>+${n(s.xp)} XP</span><span>${icon('coin')} +${n(s.coins)}</span></div>
        ${s.badges.length ? `<h3>New badges</h3>${s.badges.map((b) => `<div class="bdg got"><b>${esc(b.name)}</b><small>${esc(b.text)}</small></div>`).join('')}` : ''}
        ${rankCard()}
        ${s.again ? `<button class="mbig" data-go="again">${icon('play')}<span>Play again</span></button>` : ''}
        ${s.share ? `<button class="mbig alt" data-go="share">${icon('share')}<span>Share</span></button>` : ''}
        <button class="mbig alt" data-go="home">${icon('back')}<span>Menu</span></button></div>`, 'dim');
      on('[data-go="again"]', () => hooks.start(s.again!));
      if (s.share) on('[data-go="share"]', () => s.share!());
      on('[data-go="home"]', () => home());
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
  };
}
