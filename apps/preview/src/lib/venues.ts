// The grounds a match can be played at. Their stands, buildings, floodlights and screens are built in Blender
// (tools/blender/ucb/venues.py) and loaded from /assets/stadium/<id>/; this is what the game itself needs to know.
//
// Lord's, the MCG and Sharjah are real grounds, named for now (the user's call) and evoked in shape, not copied.
// Before a store release: rename them or get permission (the names are trademarks of their owners).
import type { PitchId } from './bowling';

export type VenueId = 'home' | 'lords' | 'mcg' | 'sharjah';

export interface VenueInfo {
  id: VenueId;
  /** On the badge and in the settings. */
  name: string;
  full: string;
  /** The pitches this ground prepares, and how often. */
  pitches: Partial<Record<PitchId, number>>;
  /** Chance the day is overcast (the ball swings), against the format's usual. */
  overcast?: number;
  /** A clear day here is the harsh desert noon, not the softer default sky. */
  noon?: boolean;
}

export const VENUES: Record<VenueId, VenueInfo> = {
  home: {
    id: 'home', name: 'City Oval', full: 'City Oval',
    pitches: { flat: 3, bouncy: 2.5, green: 2, turning: 2.5, slow: 1 },
  },
  lords: {
    id: 'lords', name: "Lord's", full: "Lord's, London",
    pitches: { bouncy: 1 }, overcast: 0.45,
  },
  mcg: {
    id: 'mcg', name: 'MCG', full: 'Melbourne Cricket Ground',
    pitches: { bouncy: 1 }, overcast: 0.15,
  },
  sharjah: {
    id: 'sharjah', name: 'Sharjah', full: 'Sharjah Cricket Stadium',
    pitches: { slow: 1 }, overcast: 0.02, noon: true,
  },
};
export const VENUE_IDS = Object.keys(VENUES) as VenueId[];
const VENUE_ODDS: [VenueId, number][] = [['home', 34], ['lords', 22], ['mcg', 22], ['sharjah', 22]];

/** A ground at random: the home ground a little more often than the others. */
export function pickVenue(rnd: () => number = Math.random): VenueId {
  let x = rnd() * VENUE_ODDS.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of VENUE_ODDS) if ((x -= w) <= 0) return k;
  return 'home';
}
