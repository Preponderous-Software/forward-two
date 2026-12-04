// Drawn tackle for the shop, the tackle box and the fishing HUD: rods, lures,
// the creel and boat paints, plus the tackle feats' badge art. No DOM, no
// imports: plain SVG strings (like fishart.js).

const hex = (c) => "#" + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");

// A rod on the diagonal: butt and handle bottom left, tip top right, a reel
// on the handle and a line hanging from the tip. art: { blank, wrap, handle, bend }.
function rod(a) {
  const tipX = 58 - (a.bend || 0) * 4, tipY = 8 + (a.bend || 0) * 6;
  return `<path d="M8 46Q${30 + (a.bend || 0) * 6} ${30 - (a.bend || 0) * 2} ${tipX} ${tipY}" stroke="${a.blank}" stroke-width="${(a.thick || 2.4) * 1.4}" fill="none" stroke-linecap="round"/>` +
    `<path d="M8 46l10-8" stroke="${a.handle}" stroke-width="5" stroke-linecap="round"/>` +
    [0.35, 0.55, 0.75].map((u) => { const x = 8 + (tipX - 8) * u, y = 46 + (tipY - 46) * u - Math.sin(u * Math.PI) * 4; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" fill="${a.wrap}"/>`; }).join("") +
    `<circle cx="16" cy="44" r="4.2" fill="#c9ccd0" stroke="#0008" stroke-width="1"/><circle cx="16" cy="44" r="1.4" fill="#555"/>` +
    `<path d="M${tipX} ${tipY}V36" stroke="#e8eef0" stroke-width=".9" opacity=".8"/><circle cx="${tipX}" cy="37" r="2.2" fill="#ff5a4a"/><path d="M${tipX - 2.2} 37h4.4" stroke="#fff" stroke-width="1"/>`;
}

export const ROD_ART = {
  hazel: { blank: "#b08a5a", wrap: "#5a3a1a", handle: "#7a5a32", bend: 0 },
  wand: { blank: "#d8c89a", wrap: "#4cc3ff", handle: "#e8dcc0", bend: 1.2, thick: 1.6 },
  stout: { blank: "#3d4a3a", wrap: "#ffd166", handle: "#2a2420", bend: 0, thick: 3.6 },
  greenheart: { blank: "#4f7a4a", wrap: "#e0a52a", handle: "#c49a6c", bend: 0.6, thick: 2.6 },
};
export const rodSvg = (id, size = 56) => `<svg class="tackleart" viewBox="0 0 64 52" style="width:${size}px;height:${Math.round(size * 0.8)}px">${rod(ROD_ART[id] || ROD_ART.hazel)}</svg>`;

const HOOK = '<path d="M32 20v18c0 6-8 6-8 0" stroke="#c9ccd0" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M24 38l-2-3" stroke="#c9ccd0" stroke-width="1.8"/>';
const LURE_ART = {
  worm: `<path d="M32 6v14" stroke="#e8eef0" stroke-width=".9"/>${HOOK}<path d="M30 22c-8 2-8 8 0 10s8 8 0 10" stroke="#d46a7a" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="30" cy="22" r="1" fill="#7a2a3a"/>`,
  spinner: '<path d="M32 4v10" stroke="#e8eef0" stroke-width=".9"/><path d="M32 14v24" stroke="#c9ccd0" stroke-width="1.4"/><path d="M33 16c10 2 12 10 4 14-4-4-5-9-4-14z" fill="#e0b84a" stroke="#7a5a10" stroke-width="1"/><ellipse cx="32" cy="34" rx="3" ry="5" fill="#d2502c"/><path d="M32 39v5c0 4-6 4-6 0" stroke="#c9ccd0" stroke-width="1.6" fill="none"/><path d="M29 45l3 3 3-3" stroke="#ff5a4a" stroke-width="1.4" fill="none"/>',
  deadbait: `<path d="M32 4v14" stroke="#e8eef0" stroke-width=".9"/>${HOOK}<path d="M18 26c4-5 14-5 18 0-4 5-14 5-18 0z" fill="#b7c3c8" stroke="#4a5560" stroke-width="1"/><path d="M36 26l6-4v8z" fill="#8c979e"/><circle cx="21" cy="25" r="1.2" fill="#111"/><path d="M26 23v6" stroke="#7a2a3a" stroke-width="1" opacity=".6"/>`,
  feather: '<path d="M32 4v12" stroke="#e8eef0" stroke-width=".9"/><path d="M32 16v24c0 6-8 6-8 0" stroke="#c9ccd0" stroke-width="1.8" fill="none"/><path d="M32 18c-8 6-10 14-8 20M32 18c8 6 10 14 8 20" stroke="#ff7a2f" stroke-width="2.2" fill="none"/><path d="M32 18c-4 8-4 14-2 18M32 18c4 8 4 14 2 18" stroke="#fff3d6" stroke-width="2" fill="none"/><path d="M32 18c0 8 0 14 0 16" stroke="#4cc3ff" stroke-width="2"/>',
};
export const lureSvg = (id, size = 56) => `<svg class="tackleart" viewBox="0 0 64 52" style="width:${size}px;height:${Math.round(size * 0.8)}px">${LURE_ART[id] || LURE_ART.worm}</svg>`;

export const creelSvg = (size = 56) => `<svg class="tackleart" viewBox="0 0 64 52" style="width:${size}px;height:${Math.round(size * 0.8)}px"><path d="M14 18h36l-4 28H18z" fill="#a8823e" stroke="#5a3a14" stroke-width="1.5"/>${[24, 30, 36, 42].map((y) => `<path d="M${14 + (y - 18) / 7} ${y}h${36 - (y - 18) / 3.5}" stroke="#6e4e1e" stroke-width="1.6"/>`).join("")}${[22, 30, 38, 46].map((x) => `<path d="M${x - (x - 32) * 0.1} 18l${(32 - x) * 0.1} 28" stroke="#6e4e1e" stroke-width="1.2"/>`).join("")}<path d="M12 18h40v-4H12z" fill="#7a5a28" stroke="#4a2a0a" stroke-width="1.2"/><path d="M18 14c0-12 28-12 28 0" stroke="#5a3a14" stroke-width="2.4" fill="none"/><path d="M44 22c6-2 10 0 12 4-4 2-8 2-12-1z" fill="#8fa3b4" stroke="#0006"/></svg>`;

// A small boat side-on in a paint's colours: hull below, trim stripe at the sheer.
export function paintSvg(p, size = 64) {
  const hull = hex(p.hull), trim = hex(p.trim || p.hull.map((v) => v * 0.7));
  return `<svg class="tackleart" viewBox="0 0 64 44" style="width:${size}px;height:${Math.round(size * 0.69)}px"><path d="M2 36c8 3 16 4 30 4s22-1 30-4" stroke="#8be0ff" stroke-width="1.6" fill="none" opacity=".6"/><path d="M4 10h56l-8 26H14C9 30 6 20 4 10z" fill="${hull}" stroke="#0008" stroke-width="1.2"/><path d="M4 10h56l-1.5 5H5.2z" fill="${trim}"/><path d="M8 24h46" stroke="${trim}" stroke-width="3"/><path d="M60 10l2-5" stroke="${trim}" stroke-width="2.4" stroke-linecap="round"/></svg>`;
}

// The tackle feats' badge art (badges.js ART format: stroked, in a 64 box).
export const TACKLE_FEAT_ART = {
  tacklebox: '<path d="M14 28h36v18H14z" stroke="#c49a6c"/><path d="M14 28l4-8h28l4 8M26 20v-4h12v4" stroke="#c49a6c"/><path d="M20 36h8M36 36h8" stroke="#ffd166"/><path d="M44 12L56 4M56 4c2 6 2 10 0 14" stroke="#ddd" stroke-width="1.5"/>',
  paintpot: '<path d="M20 26h24v20H20z" stroke="#bbb"/><path d="M20 26c0-4 24-4 24 0" stroke="#bbb"/><path d="M24 30c0 6 4 6 4 12" stroke="#ff7a2f"/><path d="M40 12l-8 14" stroke="#c49a6c"/><path d="M42 8l4 2-4 6-4-2z" stroke="#4cc3ff"/>',
};
