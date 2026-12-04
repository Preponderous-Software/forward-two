// Drawn art for the source-to-sea expedition: the route strip, logbook day
// tiles, weather and pack icons, and the two feat badges. Plain SVG strings;
// no DOM, no imports from the game, so the tests can render them in Node.
import { fmtDist, RATIONS } from "../game/expedition-rules.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Feat badges (64×64, stroked; ui/badges.js draws the frame).
export const EXP_ART = {
  pack: '<path d="M22 24h20a4 4 0 0 1 4 4v18H18V28a4 4 0 0 1 4-4z" stroke="#c49a6c"/><path d="M26 24v-4a6 6 0 0 1 12 0v4M18 34h28M30 34v5h4v-5" stroke="#c49a6c"/>',
  compass: '<circle cx="32" cy="32" r="15" stroke="#ffd166"/><path d="M32 20l4 12-4 12-4-12z" stroke="#ff7a2f"/><path d="M32 13v4M32 47v4M13 32h4M47 32h4" stroke="#fff3d6"/>',
};

// Small icons (24×24, stroked with currentColor unless coloured).
const ICON = {
  clear: '<circle cx="12" cy="12" r="4.5" stroke="#ffd166"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" stroke="#ffd166"/>',
  rain: '<path d="M7 14a4 4 0 0 1 .5-8 5 5 0 0 1 9.5 1.5A3.3 3.3 0 0 1 17 14z" stroke="#c9d6e2"/><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3" stroke="#7fc8ff"/>',
  fog: '<path d="M4 9h13M7 13h13M4 17h12" stroke="#d6dde2"/>',
  wind: '<path d="M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h7" stroke="#bfe8ff"/>',
  wave: '<path d="M3 15c3-4 5 2 9-1s5 2 9-1" stroke="#8be0ff"/><path d="M5 10c2-3 4 1 6-1" stroke="#fff"/>',
  swim: '<circle cx="12" cy="9" r="3" stroke="#ffd166"/><path d="M3 17c3-3 6 3 9 0s6 3 9 0" stroke="#8be0ff"/>',
  fish: '<path d="M3 12c3-4 9-4 13 0-4 4-10 4-13 0zM16 12l5-4v8z" stroke="#c9a26a"/><circle cx="7" cy="11.4" r=".9" fill="#c9a26a" stroke="none"/>',
  tent: '<path d="M3 20L12 5l9 15z" stroke="#ff9a3c"/><path d="M10 20l2-4 2 4" stroke="#ffd166"/>',
  fire: '<path d="M6 20h12M8 18l8-3M16 18l-8-3" stroke="#a8733f"/><path d="M12 15c-3-2-3-5 0-9 1 3 4 4 3 7-.4 1.3-1.5 2-3 2z" stroke="#ff9a3c"/>',
  moon: '<path d="M15 4a8 8 0 1 0 5 13A7 7 0 0 1 15 4z" stroke="#ffe9a8"/>',
  sea: '<path d="M3 16c3-3 6 3 9 0s6 3 9 0" stroke="#4cc3ff"/><path d="M14 4l-3 9h6z" stroke="#f66"/><path d="M17 6l4-2" stroke="#ffd166"/>',
  oatcakes: '<circle cx="9" cy="13" r="5" stroke="#e0b97a"/><circle cx="15" cy="11" r="5" stroke="#e0b97a"/><path d="M13 9l1 1M16 13l1-1" stroke="#a8733f"/>',
  forage: '<circle cx="9" cy="14" r="2.4" stroke="#b04a8a"/><circle cx="13" cy="11" r="2.4" stroke="#b04a8a"/><circle cx="15" cy="15.5" r="2.4" stroke="#b04a8a"/><path d="M13 8c0-3 3-4 5-3" stroke="#6c6"/>',
  bowl: '<path d="M3 11h18a9 7 0 0 1-18 0z" stroke="#ffd166"/><path d="M9 4c-1 2 1 3 0 5M14 4c-1 2 1 3 0 5" stroke="#ddd"/>',
  paddle: '<path d="M5 19L16 8" stroke="#c49a6c"/><ellipse cx="18" cy="6" rx="2.6" ry="4.6" transform="rotate(45 18 6)" stroke="#c49a6c"/>',
  truck: '<path d="M2 16V8h11v8M13 11h5l4 4v1H2" stroke="#ccc"/><circle cx="7" cy="18" r="2" stroke="#ccc"/><circle cx="17" cy="18" r="2" stroke="#ccc"/>',
  medal: '<circle cx="12" cy="15" r="5" stroke="#ffd166"/><path d="M8 3l4 7 4-7" stroke="#ff7a2f"/>',
};
ICON.fishpack = ICON.fish;

export function icon(k, size = 20, title = "") {
  return `<svg class="exp-ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${title ? ` role="img" aria-label="${esc(title)}"` : ' aria-hidden="true"'}>${title ? `<title>${esc(title)}</title>` : ""}${ICON[k] || ""}</svg>`;
}

export const WX_NAME = { clear: "Clear", rain: "Rain", fog: "Fog", wind: "Sea wind" };

// A pack slot: the ration's icon, or an empty outline.
export function packSlot(p) {
  if (!p) return `<span class="exp-slot empty" aria-label="Empty slot"></span>`;
  const k = p.k === "fish" ? "fish" : p.k;
  return `<span class="exp-slot" title="${esc(RATIONS[p.k].name)}">${icon(k, 26, RATIONS[p.k].name)}</span>`;
}

// Where the camp was, for a day tile.
function campIcon(camp) { return camp === "sea" ? "sea" : camp === "wild" ? "fire" : camp ? "tent" : "moon"; }
function campName(camp, names) { return camp === "sea" ? "The sea" : camp === "wild" ? "Wild camp" : camp ? names[camp] || "Camp" : "No camp"; }

// One logbook day: weather, distance, rapids, swims, fish and where you slept.
export function dayTile(s, names = {}) {
  const pips = (k, n, label) => (n ? `<span class="exp-pip" title="${n} ${label}">${icon(k, 16)}<b>${n}</b></span>` : "");
  return `<div class="exp-day ${s.camp == null ? "rough" : ""}">
    <div class="exp-day-h"><b>Day ${s.day}</b>${icon(s.wx, 22, WX_NAME[s.wx])}</div>
    <div class="exp-day-m">${fmtDist(s.m)}</div>
    <div class="exp-day-p">${pips("wave", s.rapids, "rapids run")}${pips("swim", s.swims, "swims")}${pips("fish", s.fish, "fish caught")}${s.hungry ? `<span class="exp-pip" title="went hungry">${icon("bowl", 16)}</span>` : ""}</div>
    <div class="exp-day-c">${icon(campIcon(s.camp), 18)}<span>${esc(campName(s.camp, names))}</span></div>
  </div>`;
}

// The Long Water as a strip, source on the left, the sea on the right:
// rough water hatched, stops dotted and named, and (in the logbook) each day's
// stretch in its own colour. river: {samples, length}; stops: [{id, name, s}];
// days: [{from, to}] in metres; at: where the boat is now (metres) or null.
const DAY_COLOURS = ["#ff9a3c", "#9be7c4", "#ffd166", "#e59bff", "#ff7a7a", "#c9a26a"];   // none of them the river's blue
export function routeStrip(river, stops, { days = [], at = null, width = 640, label = true } = {}) {
  const W = width, H = label ? 92 : 44, L = river.length || 1, y0 = 26;
  const X = (s) => 14 + (s / L) * (W - 28);
  const Y = (s) => y0 + Math.sin(s / L * Math.PI * 5) * 6;
  let path = "";
  for (let s = 0; s <= L; s += L / 80) path += `${path ? "L" : "M"}${X(s).toFixed(1)} ${Y(s).toFixed(1)}`;
  const rough = [];
  for (let i = 0; i < river.samples.length; i += 6) { const q = river.samples[i]; if (q.cls >= 3) rough.push(`<path d="M${X(q.s).toFixed(1)} ${(Y(q.s) - 5).toFixed(1)}v10" stroke="${q.cls >= 5 ? "#ff6a5a" : q.cls >= 4 ? "#ffb35a" : "#fff"}" stroke-width="1.6" opacity=".8"/>`); }
  const seg = days.map((d, i) => {
    let p = "";
    for (let s = d.from; s <= d.to + 1; s += Math.max(8, (d.to - d.from) / 30)) p += `${p ? "L" : "M"}${X(Math.min(s, d.to)).toFixed(1)} ${Y(Math.min(s, d.to)).toFixed(1)}`;
    return p ? `<path d="${p}" stroke="${DAY_COLOURS[i % DAY_COLOURS.length]}" stroke-width="7" stroke-linecap="round" fill="none" opacity=".9"/>` : "";
  }).join("");
  const dots = stops.map((s, i) => `<circle cx="${X(s.s).toFixed(1)}" cy="${Y(s.s).toFixed(1)}" r="4.5" fill="#ff9a3c" stroke="#0008"/>${label ? `<text x="${X(s.s).toFixed(1)}" y="${i % 2 ? 66 : 54}" text-anchor="middle">${esc(s.name)}</text><path d="M${X(s.s).toFixed(1)} ${(Y(s.s) + 6).toFixed(1)}V${i % 2 ? 56 : 44}" stroke="#fff4"/>` : ""}`).join("");
  const sea = `<path d="M${W - 14} ${y0 - 12}v24" stroke="#4cc3ff" stroke-width="3"/>`;
  const me = at != null ? `<circle cx="${X(at).toFixed(1)}" cy="${Y(at).toFixed(1)}" r="6" fill="#fff" stroke="#ff7a2f" stroke-width="3"/>` : "";
  return `<svg class="exp-strip" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="The Long Water from Tarn Spring to the sea">
    <path d="${path}" stroke="#4aa8d8" stroke-width="10" stroke-linecap="round" fill="none" opacity=".45"/><path d="${path}" stroke="#8be0ff" stroke-width="2.5" fill="none"/>
    ${rough.join("")}${seg}${dots}${sea}${me}
    ${label ? `<text x="14" y="${H - 6}" class="end">Tarn Spring</text><text x="${W - 14}" y="${H - 6}" text-anchor="end" class="end">The sea</text>` : ""}
  </svg>`;
}
