// Drawn fish, dishes and forage for the catch log, the catch card and the
// fire. No DOM, no imports: plain SVG strings built from each species' art.

const body = (x0, x1, h, cy = 20) => `M${x0} ${cy}C${x0 + 6} ${cy - h} ${x1 - 12} ${cy - h} ${x1} ${cy}C${x1 - 12} ${cy + h} ${x0 + 6} ${cy + h} ${x0} ${cy}Z`;
const belly = (x0, x1, h, cy = 20) => `M${x0 + 1} ${cy + 1}C${x0 + 8} ${cy + h * 0.95} ${x1 - 12} ${cy + h * 0.95} ${x1 - 1} ${cy + 1}Z`;

const SHAPES = {
  trout: { x0: 6, x1: 50, h: 8 }, sail: { x0: 7, x1: 50, h: 7, dorsal: "tall" }, eel: { x0: 4, x1: 60, h: 3.6, eel: true },
  minnow: { x0: 12, x1: 46, h: 5 }, perch: { x0: 8, x1: 48, h: 11, dorsal: "spiny" }, pike: { x0: 3, x1: 52, h: 6.5, snout: true },
  flat: { x0: 10, x1: 48, h: 13 },
};

// A side-on fish in its colours. on=false draws a dark silhouette.
export function fishSvg(sp, on = true, size = 64) {
  const a = sp.art || {}, dim = "#2a3034";
  const col = (c) => (on ? c : dim);
  const style = `width:${size}px;height:${Math.round(size * 0.66)}px`;
  if (a.shape === "boot") {
    return `<svg class="fishart" viewBox="0 0 64 42" style="${style}"><path d="M18 6h16v20l14 4c4 1 6 4 6 8H14V10z" fill="${col(a.body)}" stroke="#0007" stroke-width="1.5"/>${on ? `<path d="M14 34h40" stroke="${a.fin}" stroke-width="3"/><path d="M22 12h8M22 17h8" stroke="${a.fin}" stroke-width="1.5"/><path d="M50 26c4-4 8-2 9 1" stroke="#8be0ff" fill="none" stroke-width="1.5"/>` : ""}</svg>`;
  }
  const s = SHAPES[a.shape] || SHAPES.trout, { x0, x1, h } = s;
  let out = "";
  // Tail.
  out += s.eel ? "" : `<path d="M${x1 - 2} 20L${x1 + 10} ${20 - h * 0.9}L${x1 + 7} 20L${x1 + 10} ${20 + h * 0.9}Z" fill="${col(a.fin)}"/>`;
  // Fins: dorsal, pelvic.
  if (s.dorsal === "tall") out += `<path d="M18 ${20 - h + 1}C22 ${20 - h - 10} 32 ${20 - h - 9} 36 ${20 - h + 2}Z" fill="${col(a.fin)}"/>`;
  else if (s.dorsal === "spiny") out += `<path d="M16 ${20 - h + 2}l3 -7l3 6l3 -7l3 6l3 -6l3 7Z" fill="${col(a.fin)}"/>`;
  else if (s.eel) out += `<path d="M${x0 + 18} ${20 - h + 1}C30 ${20 - h - 4} 48 ${20 - h - 4} ${x1} 20C48 ${20 + h + 4} 30 ${20 + h + 4} ${x0 + 22} ${20 + h - 1}" fill="${col(a.fin)}"/>`;
  else out += `<path d="M${(x0 + x1) / 2 - 4} ${20 - h + 1}l5 -5l5 5Z" fill="${col(a.fin)}"/>`;
  if (!s.eel) out += `<path d="M${(x0 + x1) / 2} ${20 + h - 1}l4 5l3 -5Z" fill="${col(a.fin)}"/>`;
  out += `<path d="${body(x0, x1, h)}" fill="${col(a.body)}"/>`;
  if (on) {
    out += `<path d="${belly(x0, x1, h)}" fill="${a.belly}" opacity=".85"/>`;
    if (a.stripe) out += `<path d="M${x0 + 8} 20.5H${x1 - 4}" stroke="${a.stripe}" stroke-width="2.6" stroke-linecap="round" opacity=".8"/>`;
    if (a.bars) for (let i = 0; i < 5; i++) { const x = x0 + 12 + i * (x1 - x0 - 16) / 5; out += `<path d="M${x} ${20 - h + 2}l-2 ${h}" stroke="${a.bars}" stroke-width="2.4" stroke-linecap="round" opacity=".75"/>`; }
    if (a.spots) for (let i = 0; i < 7; i++) { const x = x0 + 12 + ((i * 37) % (x1 - x0 - 16)), y = 20 - h * 0.55 + ((i * 13) % Math.max(2, h)) ; out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${s.eel ? 0.8 : 1.2}" fill="${a.spots}"/>`; }
    if (a.throat) out += `<path d="M${x0 + 4} ${20 + 2}q4 3 8 1" stroke="${a.throat}" stroke-width="2" fill="none"/>`;
    if (a.scar) out += `<path d="M30 14l6 8M33 13l5 7" stroke="#e9e2c0" stroke-width="1.2" opacity=".8"/>`;
    if (s.snout) out += `<path d="M${x0} 20h6" stroke="#0006" stroke-width="1"/>`;
    // Gill line and eye.
    out += `<path d="M${x0 + 9} ${20 - h * 0.6}q2 ${h * 0.6} 0 ${h * 1.1}" stroke="#0005" stroke-width="1.2" fill="none"/>`;
    out += `<circle cx="${x0 + 5}" cy="${20 - h * 0.25}" r="1.9" fill="#111"/><circle cx="${x0 + 5.5}" cy="${20 - h * 0.35}" r=".6" fill="#fff"/>`;
  }
  out += `<path d="${body(x0, x1, h)}" fill="none" stroke="#0007" stroke-width="1.2"/>`;
  return `<svg class="fishart" viewBox="-2 2 68 36" style="${style}">${out}</svg>`;
}

// Dishes for the fire's recipe tiles.
const DISH = {
  "stick-fish": '<path d="M8 40L56 8" stroke="#8a6a48" stroke-width="3"/><path d="M18 30c6-8 16-12 24-12-2 8-10 14-22 16z" fill="#b8702e" stroke="#5a3214" stroke-width="1.5"/><path d="M14 46c4-6 8-6 8 0M24 46c4-8 8-8 8 0" stroke="#ff9a3c" stroke-width="2.5" fill="none"/>',
  "bramble-tea": '<path d="M18 22h24l-3 22H21z" fill="#6a2a4a" stroke="#ddd" stroke-width="2"/><path d="M42 26c7 0 7 10 0 10" stroke="#ddd" stroke-width="2" fill="none"/><path d="M24 16c-2-4 2-6 0-10M32 16c-2-4 2-6 0-10" stroke="#ccc" stroke-width="1.5" fill="none"/><circle cx="50" cy="44" r="3" fill="#5a1a40"/><circle cx="54" cy="41" r="3" fill="#6a2a50"/>',
  "forager-stew": '<path d="M12 24h40v4c0 12-8 18-20 18S12 40 12 28z" fill="#33393d" stroke="#888" stroke-width="2"/><ellipse cx="32" cy="24" rx="20" ry="4" fill="#9a6a2a"/><circle cx="26" cy="23" r="2.5" fill="#f2b23a"/><circle cx="36" cy="24" r="2" fill="#7fbf5a"/><path d="M28 16c-2-4 2-6 0-10M36 16c-2-4 2-6 0-10" stroke="#ccc" stroke-width="1.5" fill="none"/>',
  "river-supper": '<ellipse cx="32" cy="34" rx="24" ry="9" fill="#e6dcc6" stroke="#8a7a5a" stroke-width="2"/><path d="M18 32c6-6 16-6 24-2-8 5-16 6-24 2z" fill="#c07a36"/><circle cx="44" cy="32" r="2.5" fill="#5a1a40"/><circle cx="47" cy="35" r="2.5" fill="#6a2a50"/><path d="M22 36c3-2 6-2 8 0" stroke="#6aa84a" stroke-width="2.5" fill="none"/>',
  "fish-feast": '<path d="M6 44h52" stroke="#8a6a48" stroke-width="3"/><path d="M10 38c4-6 10-6 14 0-4 5-10 5-14 0zM26 34c4-6 10-6 14 0-4 5-10 5-14 0zM40 39c4-6 10-6 14 0-4 5-10 5-14 0z" fill="#c07a36" stroke="#5a3214" stroke-width="1.2"/><path d="M20 18c-2-4 2-6 0-10M32 16c-2-4 2-6 0-10M44 18c-2-4 2-6 0-10" stroke="#ff9a3c" stroke-width="2" fill="none"/>',
};
export const dishSvg = (id, size = 56) => `<svg class="dishart" viewBox="0 0 64 52" style="width:${size}px;height:${Math.round(size * 0.8)}px">${DISH[id] || ""}</svg>`;

const FORAGE_ART = {
  berries: '<path d="M10 22c6-10 14-12 22-10" stroke="#3a6a2a" stroke-width="2" fill="none"/><circle cx="12" cy="24" r="4" fill="#5a1a40"/><circle cx="19" cy="20" r="4" fill="#6a2a50"/><circle cx="16" cy="28" r="4" fill="#4a1236"/>',
  mushrooms: '<path d="M8 22c0-8 16-8 16 0z" fill="#f2b23a"/><path d="M14 22h4v8h-4z" fill="#f3e3b8"/><path d="M20 26c0-5 9-5 9 0z" fill="#e8a02a"/><path d="M23.5 26h2v5h-2z" fill="#f3e3b8"/>',
  herbs: '<path d="M16 32V14M16 22l-6-5M16 18l6-5M16 26l6-4" stroke="#5a9a4a" stroke-width="2" fill="none"/><circle cx="10" cy="16" r="2" fill="#b38ae8"/><circle cx="22" cy="12" r="2" fill="#b38ae8"/><circle cx="16" cy="12" r="2" fill="#c9a6f2"/>',
  samphire: '<path d="M10 32V20l-3-4M10 22l4-5M18 32V16l3-4M18 22l-4-4M24 32V22l3-3" stroke="#6ac04a" stroke-width="2.4" fill="none" stroke-linecap="round"/>',
};
export const forageSvg = (k, size = 26) => `<svg class="forageart" viewBox="0 0 32 34" style="width:${size}px;height:${size}px">${FORAGE_ART[k] || ""}</svg>`;

// Feat icons for the journal's badges (badges.js ART format: stroked, in a 64 box).
export const FEAT_ART = {
  rod: '<path d="M14 50L46 14" stroke="#c49a6c"/><path d="M46 14c4 10 4 20 0 26" stroke="#ddd" stroke-width="1.5"/><circle cx="46" cy="42" r="3" stroke="#f66"/><path d="M14 50l4-4" stroke="#ffd166"/>',
  pot: '<path d="M16 28h32v4c0 10-6 14-16 14S16 42 16 32z" stroke="#bbb"/><path d="M26 20c-2-4 2-6 0-10M36 20c-2-4 2-6 0-10" stroke="#ff9a3c"/><path d="M14 50h36" stroke="#ff7a2f"/>',
  fishes: '<path d="M12 24c5-6 13-6 18 0-5 6-13 6-18 0zM30 24l5-4v8zM24 40c5-6 13-6 18 0-5 6-13 6-18 0zM42 40l5-4v8z" stroke="#8be0ff"/>',
  ironjaw: '<path d="M10 32c8-10 30-12 40 0-10 10-32 10-40 0z" stroke="#9c6"/><path d="M50 32l6-6v12z" stroke="#9c6"/><path d="M24 26l4 6M28 25l4 6" stroke="#ffd166"/>',
  scales: '<path d="M32 12v34M18 46h28M14 20h36" stroke="#ddd"/><path d="M14 20l-6 14h12zM50 20l-6 14h12z" stroke="#ffd166"/><path d="M6 34c2 4 10 4 12 0M44 34c2 4 10 4 12 0" stroke="#8be0ff"/>',
  boatrod: '<path d="M10 42h40l-6 8H16z" stroke="#ff7a2f"/><path d="M28 42L48 14" stroke="#c49a6c"/><path d="M48 14c3 8 3 16 0 22" stroke="#ddd" stroke-width="1.5"/><circle cx="48" cy="38" r="2.5" stroke="#f66"/>',
};
