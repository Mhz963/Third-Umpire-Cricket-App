// Advertising inventory: every space at the ground a sponsor could buy. Until a space is sold it shows the
// placeholder. To sell one, replace its entry with the brand: the text and its colours, or an image (put the file
// in apps/preview/public/ads/ and give its path, e.g. '/ads/brand.png'; it is fitted inside the panel).
//
// Spaces: the perimeter LED boards (they flip to the next panel every 6 s), the LED ribbon on the upper tier, the
// boundary rope's cushion, the logos painted on the grass behind each wicket, the big screens between decisions, and
// the stumps (printed: change tools/textures/stumps_tex.py and rebuild the props to sell those).

export const PLACEHOLDER = 'AVAILABLE FOR PROMOTION';

export interface Advert {
  /** The words on the panel (ignored when an image is given and loads). */
  text: string;
  /** Panel background and text colours (CSS). */
  bg: string;
  fg: string;
  /** A thin frame inside the panel, in this colour (CSS); none if absent. */
  frame?: string;
  /** A sponsor's artwork, served from public/ (e.g. '/ads/brand.png'). */
  img?: string;
}

const open = (bg: string, fg: string, frame?: string): Advert => ({ text: PLACEHOLDER, bg, fg, frame });

/** Three house styles for unsold space, so neighbouring panels read as separate spaces. */
const NAVY = open('#0b1f3f', '#ffffff', '#ffcf33');
const WHITE = open('#f2f4f7', '#0b1f3f', '#1f56b8');
const GOLD = open('#ffcf33', '#101418', '#101418');
/** Paint on grass: a brighter blue than the boards' navy, so it reads against the turf (banners.ts draws the
 *  placeholder with a lighter top and two lines of lettering). */
const PAINT = open('#123a8f', '#ffffff', '#ffcf33');

export const ADS = {
  /** Perimeter boards: six panels, one after another around the boundary. */
  boards: [NAVY, WHITE, GOLD, NAVY, WHITE, GOLD] as Advert[],
  /** The LED ribbon along the upper tier's fascia. */
  ribbon: [NAVY, GOLD, WHITE, NAVY, GOLD, WHITE] as Advert[],
  /** The boundary rope's cushion. */
  rope: [WHITE, NAVY, GOLD, WHITE, NAVY, GOLD] as Advert[],
  /** Painted on the grass behind the wickets, two side by side at each end: the striker's end (in the main view,
   *  past the keeper; the camera's left one, then its right), then the bowler's end. */
  ground: [PAINT, PAINT, PAINT, PAINT] as Advert[],
  /** The big screens when they aren't showing the game. */
  screen: { ...NAVY, frame: '#ffcf33' } as Advert,
};

/** Images load once, shared by every panel that uses them. */
const images = new Map<string, HTMLImageElement>();
/** The advert's image when it has loaded, else null (the panel draws its text until then). */
export function advertImage(a: Advert, onLoad?: () => void): HTMLImageElement | null {
  if (!a.img) return null;
  let im = images.get(a.img);
  if (!im) {
    im = new Image();
    im.src = a.img;
    images.set(a.img, im);
  }
  if (im.complete && im.naturalWidth > 0) return im;
  if (onLoad) im.addEventListener('load', onLoad, { once: true });
  return null;
}

/** Draw one advert into the box (x, y, w, h): its image fitted inside, else its words, sized to the box. */
export function drawAdvert(g: CanvasRenderingContext2D, a: Advert, x: number, y: number, w: number, h: number,
  opts: { font?: number; onLoad?: () => void } = {}) {
  g.save();
  g.fillStyle = a.bg;
  g.fillRect(x, y, w, h);
  const im = advertImage(a, opts.onLoad);
  if (im) {
    const s = Math.min((w * 0.94) / im.naturalWidth, (h * 0.86) / im.naturalHeight);
    const iw = im.naturalWidth * s, ih = im.naturalHeight * s;
    g.drawImage(im, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
  } else {
    if (a.frame) {
      const m = Math.max(2, Math.round(h * 0.1));
      g.strokeStyle = a.frame;
      g.lineWidth = Math.max(2, Math.round(h * 0.045));
      g.strokeRect(x + m, y + m, w - 2 * m, h - 2 * m);
    }
    g.fillStyle = a.fg;
    g.font = `800 ${Math.round(opts.font ?? h * 0.5)}px "UCKit", "Arial Narrow", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(a.text, x + w / 2, y + h * 0.54, w * 0.82);
  }
  g.restore();
}
