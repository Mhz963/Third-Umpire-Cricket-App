// Third Umpire's emblem: the TV umpire's screen (gold frame, on its stand) with the stumps broken, the bails flying
// and the ball past them. One SVG for the menu, the share card and the app icon (tools: rendered to PNG in the page).

/** The emblem, 120 x 104 (viewBox); size it with CSS or the width/height given. */
export function emblemSvg(width?: number, height?: number): string {
  const size = width ? ` width="${width}" height="${height ?? Math.round((width * 104) / 120)}"` : '';
  return `<svg class="emblem" viewBox="0 0 120 104"${size} xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="tu-tv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#21426f"/><stop offset="1" stop-color="#0b1626"/></linearGradient>
    <linearGradient id="tu-st" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d9d1bd"/></linearGradient>
  </defs>
  <path d="M49 83 L71 83 L79 97 L41 97 Z" fill="#e9a418"/>
  <rect x="33" y="95" width="54" height="7" rx="3.5" fill="#f6b92b"/>
  <rect x="5" y="5" width="110" height="80" rx="15" fill="url(#tu-tv)" stroke="#f6b92b" stroke-width="6"/>
  <rect x="14" y="14" width="92" height="62" rx="8" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="2"/>
  <rect x="43" y="36" width="8" height="38" rx="3.5" fill="url(#tu-st)"/>
  <rect x="56" y="36" width="8" height="38" rx="3.5" fill="url(#tu-st)"/>
  <rect x="69" y="36" width="8" height="38" rx="3.5" fill="url(#tu-st)"/>
  <rect x="34" y="24" width="18" height="5.5" rx="2.75" fill="#f6b92b" transform="rotate(-24 43 26.75)"/>
  <rect x="66" y="17" width="18" height="5.5" rx="2.75" fill="#f6b92b" transform="rotate(20 75 19.75)"/>
  <circle cx="92" cy="58" r="7" fill="#e3362c"/>
  <path d="M88.4 53.6 A6.2 6.2 0 0 1 88.4 62.4" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity="0.9"/>
</svg>`;
}

/** The emblem as an image, for drawing onto a canvas (the share card). */
export function emblemImage(): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(emblemSvg(480))}`;
  });
}
