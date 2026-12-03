// An illustrated medal for race results: a ribbon, a struck disc with a
// paddle on it, in gold, silver or bronze. Pure string; no DOM.
const TONES = {
  gold: ["#ffe08a", "#f2b632", "#a8730f"],
  silver: ["#f4f7fa", "#c4ccd6", "#7d8794"],
  bronze: ["#f0b27a", "#c97a3a", "#7a4418"],
};

export function medalArt(medal, size = 64) {
  const t = TONES[medal];
  if (!t) return "";
  return `<svg class="medal-art ${medal}" width="${size}" height="${size}" viewBox="0 0 64 64" aria-label="${medal} medal">
    <path d="M18 2h11l5 22h-11z" fill="#2f6fd0"/><path d="M46 2H35l-5 22h11z" fill="#d0452f"/>
    <circle cx="32" cy="40" r="19" fill="${t[2]}"/><circle cx="32" cy="39" r="17" fill="${t[1]}"/>
    <circle cx="32" cy="39" r="12.5" fill="none" stroke="${t[0]}" stroke-width="2" stroke-dasharray="2 2.6"/>
    <path d="M24 47l16-16" stroke="${t[2]}" stroke-width="3" stroke-linecap="round"/><ellipse cx="41.5" cy="29.5" rx="3" ry="5.5" transform="rotate(45 41.5 29.5)" fill="${t[2]}"/>
    <path d="M20 31a14 14 0 0 1 9-8" stroke="#fff8" stroke-width="2.5" fill="none" stroke-linecap="round"/>
  </svg>`;
}
