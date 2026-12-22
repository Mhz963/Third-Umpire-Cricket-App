/**
 * Team kits (coloured ODI/T20 clothing). Colours only: no badges, sponsors or logos.
 * Data carried over from third-umpire/packages/engine/src/teams.ts.
 */
export interface Team {
  id: string;
  name: string; // printed on the chest
  short: string;
  shirt: string;
  sleeve: string;
  trousers: string;
  accent: string;
  text: string; // lettering colour
  helmet: string;
  shoe?: string; // shoe colour (default white with accent trim)
  /** Test whites (whites(team)): plain cream, team colour only in the trims, the badge and the back lettering. */
  whites?: boolean;
  /** The badge's colour on whites (the team's shirt colour). */
  crest?: string;
  /** Trims on pads, gloves and shoes, if not the accent (whites: white, as Test regulations want the pads). */
  gear?: string;
}

export const TEAMS: Team[] = [
  { id: 'IND', name: 'INDIA', short: 'IND', shirt: '#1f56b8', sleeve: '#f58220', trousers: '#123a80', accent: '#f58220', text: '#ffffff', helmet: '#0f2f6b' },
  { id: 'AUS', name: 'AUSTRALIA', short: 'AUS', shirt: '#f5c400', sleeve: '#0b6b3a', trousers: '#0b6b3a', accent: '#0b6b3a', text: '#0b4d2a', helmet: '#0b6b3a' },
  { id: 'ENG', name: 'ENGLAND', short: 'ENG', shirt: '#1a2b5f', sleeve: '#d7263d', trousers: '#111d42', accent: '#d7263d', text: '#ffffff', helmet: '#111d42' },
  { id: 'PAK', name: 'PAKISTAN', short: 'PAK', shirt: '#0b7a3e', sleeve: '#b8e04a', trousers: '#085a2e', accent: '#c6ec5c', text: '#ffffff', helmet: '#064522' },
  { id: 'SA', name: 'SOUTH AFRICA', short: 'SA', shirt: '#0a6b45', sleeve: '#f9c80e', trousers: '#074a30', accent: '#f9c80e', text: '#f9c80e', helmet: '#063d28' },
  { id: 'NZ', name: 'NEW ZEALAND', short: 'NZ', shirt: '#121212', sleeve: '#3a3a3a', trousers: '#121212', accent: '#7ad3c8', text: '#ffffff', helmet: '#121212' },
  { id: 'SL', name: 'SRI LANKA', short: 'SL', shirt: '#1b3a8c', sleeve: '#f7c600', trousers: '#0f2560', accent: '#f7c600', text: '#f7c600', helmet: '#0f2560' },
  { id: 'WI', name: 'WEST INDIES', short: 'WI', shirt: '#7b1e3a', sleeve: '#f5c400', trousers: '#561229', accent: '#f5c400', text: '#f5c400', helmet: '#561229' },
  { id: 'BAN', name: 'BANGLADESH', short: 'BAN', shirt: '#00684a', sleeve: '#e2231a', trousers: '#004b35', accent: '#e2231a', text: '#ffffff', helmet: '#004b35' },
  { id: 'AFG', name: 'AFGHANISTAN', short: 'AFG', shirt: '#1c4da1', sleeve: '#e03131', trousers: '#123572', accent: '#e03131', text: '#ffffff', helmet: '#123572' },
  { id: 'IRE', name: 'IRELAND', short: 'IRE', shirt: '#2f9e44', sleeve: '#1d3a8a', trousers: '#1d3a8a', accent: '#ffffff', text: '#ffffff', helmet: '#1d3a8a' },
  { id: 'ZIM', name: 'ZIMBABWE', short: 'ZIM', shirt: '#c9252c', sleeve: '#f6c700', trousers: '#8e1a1f', accent: '#f6c700', text: '#ffffff', helmet: '#8e1a1f' },
];

export const TEAM_BY_ID: Record<string, Team> = Object.fromEntries(TEAMS.map((t) => [t.id, t]));

/** The teams the player picks from, in the user's order (22 December 2026): Pakistan green, India blue, Australia
 *  yellow, England navy, New Zealand black, South Africa green and gold, Sri Lanka blue, Bangladesh dark green and
 *  red, West Indies maroon, Afghanistan blue. */
export const PICK_TEAMS = ['PAK', 'IND', 'AUS', 'ENG', 'NZ', 'SA', 'SL', 'BAN', 'WI', 'AFG'];

const rgbOf = (hex: string) => {
  const c = parseInt(hex.slice(1), 16);
  return [(c >> 16) & 255, (c >> 8) & 255, c & 255];
};
const hexOf = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
/** Relative luminance (0 black, 1 white). */
export function lum(hex: string) {
  const [r, g, b] = rgbOf(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** `a` moved `k` of the way to `b`. */
export function mix(a: string, b: string, k: number) {
  const x = rgbOf(a), y = rgbOf(b);
  return hexOf(x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k);
}
const rgba = (hex: string, a: number) => `rgba(${rgbOf(hex).join(', ')}, ${a})`;

/** A team's colours for the app around the game (buttons, bars, highlights), in the light and the dark look. */
export interface TeamUi {
  /** The shirt colour, the button's lighter top, and the lettering that reads on it. */
  main: string; top: string; ink: string;
  /** Its second colour (sleeves, trims). */
  second: string;
  /** Text and icons in the team colour on a light page; a pale wash of it. */
  accLight: string; tint: string;
  /** On a dark page: fills (bars, toggles) and text that read there, and the wash. */
  fillDark: string; accDark: string; tintDark: string;
  /** A soft glow under buttons. */
  glow: string;
}
export function teamUi(t: Team): TeamUi {
  const cols = [t.shirt, t.sleeve, t.accent, t.trousers];
  // on a light page: the darkest of the team's colours that is still a colour (Australia: the green, not the yellow)
  const darkish = cols.filter((c) => lum(c) < 0.2).sort((a, b) => lum(b) - lum(a));
  const accLight = lum(t.shirt) < 0.2 ? t.shirt : darkish[0] ?? mix(t.shirt, '#000000', 0.45);
  // on a dark page: the shirt lifted until it reads (New Zealand's black turns silver-grey)
  let accDark = t.shirt;
  for (let i = 1; lum(accDark) < 0.3 && i <= 12; i++) accDark = mix(t.shirt, '#ffffff', i * 0.07);
  let fillDark = t.shirt;
  for (let i = 1; lum(fillDark) < 0.09 && i <= 12; i++) fillDark = mix(t.shirt, '#ffffff', i * 0.06);
  const second = t.sleeve.toLowerCase() !== t.shirt.toLowerCase() ? t.sleeve : t.accent;
  return {
    main: t.shirt, top: mix(t.shirt, '#ffffff', 0.18),
    ink: lum(t.shirt) > 0.4 ? (lum(t.text) < 0.2 ? t.text : '#111827') : '#ffffff',
    second, accLight, tint: mix(t.shirt, '#ffffff', 0.86),
    fillDark, accDark, tintDark: rgba(fillDark, 0.22), glow: rgba(t.shirt, 0.32),
  };
}

const whitesCache = new Map<string, Team>();
/** A team's Test whites: cream shirt and trousers, the team colour in the collar and cuff trims, a small badge and the
 *  name and number on the back; the helmet and cap stay in the team colour. */
export function whites(t: Team): Team {
  let w = whitesCache.get(t.id);
  if (!w) {
    // the lettering and trims in the team's darkest colour, so they read on cream
    const lum = (hex: string) => {
      const c = parseInt(hex.slice(1), 16);
      return (0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)) / 255;
    };
    const ink = [t.helmet, t.trousers, t.shirt].filter((c) => lum(c) < 0.45).sort((a, b) => lum(a) - lum(b))[0] ?? '#1b2230';
    w = {
      ...t, id: `${t.id}-W`, name: '', shirt: '#f3f0e6', sleeve: '#f3f0e6', trousers: '#ebe5d5', accent: ink, text: ink,
      shoe: '#ffffff', whites: true, crest: t.shirt, gear: '#e4e7eb',
    };
    whitesCache.set(t.id, w);
  }
  return w;
}

/** Umpires' clothing (not a team, never in the team pickers): sky-blue shirt with navy trim, navy trousers,
 *  nothing printed. Applied with applyKit(root, UMPIRE_KIT, { surname: '', number: -1 }). */
export const UMPIRE_KIT: Team = {
  id: 'UMP', name: '', short: 'UMP', shirt: '#62b6e3', sleeve: '#62b6e3', trousers: '#1b2230', accent: '#1e2c50',
  text: '#ffffff', helmet: '#1e2c50', shoe: '#2b2b2b',
};
