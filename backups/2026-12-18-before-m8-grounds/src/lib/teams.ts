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
  { id: 'ENG', name: 'ENGLAND', short: 'ENG', shirt: '#2155b0', sleeve: '#d7263d', trousers: '#12285e', accent: '#d7263d', text: '#ffffff', helmet: '#12285e' },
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
