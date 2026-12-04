// Tackle and boat upgrades (0.5.0): what the fishmonger's coins buy.
//
// - Rods and lures, sold at the tackle shop by the Saltmouth fire. A rod tunes
//   the fight (game/fishing.js `newCast({ rod })`), a lure the odds of each
//   species and the wait for a bite (`newCast({ lure })`). The one you use is
//   shown on the fishing HUD; A / D (pad LB / RB or the D-pad, or a tap on
//   the HUD's chips) change it from the next cast. Every fire card has the
//   tackle box, so you can change at any camp.
// - The Wicker Creel (also at Saltmouth) carries more fish than ashore.js CREEL.
// - Boat paints, bought and chosen at any camp's boat rack (the Gear tab):
//   cosmetic, a hull colour and a trim stripe (render/boats.js `c.trim`).
//   "Your own colour" goes back to the colour picked in the menu.
//
// Pay is the journal's (`journal.pay`), the same as gear; there is no second
// currency. Saved as the optional top-level save field `tackle` (see
// cleanTackle). It is top level, not inside `progress`, so an older build that
// rewrites `progress` keeps it (Save keeps unknown top-level fields).
//
// Hooks in shared code (each one line, marked "tackle" in a comment):
//   game.js      creates it after Ashore; makeBoatMeshes() asks paintColour()
//   save.js      `tackle` in the object-or-drop list, apply(), data()
//   ashore.js    startCast() spreads castOpts() into newCast; creelSize();
//                tickCast() calls swapKeys(); updateHud() calls updateHud();
//                FirePanel.render() adds fireHtml()/bindFire()
//   panels.js    the Gear tab adds paintHtml()/bindPaints(); the menu's colour
//                picker calls usePaint(null)
//   journal.js   two FEATS
import { ART } from "../ui/badges.js";
import { rodSvg, lureSvg, creelSvg, paintSvg, TACKLE_FEAT_ART } from "../ui/tackleart.js";
import { FIGHT } from "./fishing.js";

Object.assign(ART, TACKLE_FEAT_ART);   // the tackle feats' badge art

// Ids are saved: never rename one. price 0 = what every angler starts with.
// fight: see fishing.js newCast. Every rod lands every fish for a careful
// angler (tests/tackle.test.js).
export const RODS = [
  { id: "hazel", name: "Hazel Rod", price: 0, short: "Your first rod",
    text: "Cut by the Fork. Does a bit of everything.", fight: null },
  { id: "wand", name: "Willow Wand", price: 55, short: "Small fish come in fast",
    text: "Light and quick: fish under a kilo come in nearly twice as fast. It snaps sooner if you hold it in the red.",
    fight: { reelSmall: 1.7, snapAfter: 0.2 } },
  { id: "stout", name: "Stout Rod", price: 95, short: "Rides high tension",
    text: "Bends but won't break. A wider green, surges pull less, and it holds in the red twice as long. Reels a little slower.",
    fight: { zone: [0.32, 0.88], snapAfter: 0.6, surge: 0.8, reel: 0.85 } },
  { id: "greenheart", name: "Greenheart Rod", price: 160, short: "The best on the coast",
    text: "Springy and strong: reels a third faster, softens surges and holds a slack line longer.",
    fight: { zone: [0.3, 0.84], snapAfter: 0.45, surge: 0.88, reel: 1.3, reelSmall: 1.4, slackAfter: 3 } },
];

// bait: see fishing.js pickSpecies/newCast. odds multiply a species' chance.
export const LURES = [
  { id: "worm", name: "Worm", price: 0, short: "Anything bites",
    text: "A worm on a hook. Every fish has a go.", bait: null },
  { id: "spinner", name: "Spinner", price: 35, short: "Trout, char, grayling",
    text: "A flashing blade for river water: trout, char and grayling take it twice as often.",
    bait: { odds: { "brown-trout": 2.2, "rainbow-trout": 2.2, "golden-trout": 2.5, char: 2.2, cutthroat: 2.2, grayling: 1.8, salmon: 1.5, dace: 0.5, perch: 0.7, boot: 0.5 } } },
  { id: "deadbait", name: "Deadbait", price: 45, short: "Pike, eels, the old one",
    text: "A dead dace on a big hook. Pike and eels love it, Old Ironjaw most of all, and bites come quicker at dusk and dawn.",
    bait: { odds: { pike: 2.5, "old-pike": 5, eel: 1.6, burbot: 1.6, perch: 0.4, dace: 0.4, grayling: 0.5, boot: 0.5 }, duskBite: 0.55 } },
  { id: "feather", name: "Sea Feather", price: 30, short: "Mackerel and bass",
    text: "Bright feathers for the sea: mackerel and sea bass come twice as often.",
    bait: { odds: { mackerel: 2.2, "sea-bass": 2, flounder: 0.5, boot: 0.5 } } },
];

export const CREEL_BIG = 10;
export const EXTRAS = [
  { id: "wicker-creel", name: "Wicker Creel", price: 80, short: `Carries ${CREEL_BIG} fish`,
    text: `A deep basket with a lid: carry ${CREEL_BIG} fish instead of 6, so a long session pays at the market.` },
];

// Boat paints: hull and trim colours (0..1). Cosmetic.
export const PAINTS = [
  { id: "heron", name: "Heron Grey", price: 25, hull: [0.55, 0.6, 0.64], trim: [0.94, 0.94, 0.9] },
  { id: "kingfisher", name: "Kingfisher", price: 45, hull: [0.1, 0.48, 0.72], trim: [0.95, 0.5, 0.15] },
  { id: "saltmouth", name: "Saltmouth Red", price: 40, hull: [0.92, 0.9, 0.86], trim: [0.78, 0.14, 0.12] },
  { id: "moss", name: "Moss and Brass", price: 50, hull: [0.2, 0.34, 0.2], trim: [0.86, 0.68, 0.24] },
  { id: "midnight", name: "Midnight", price: 60, hull: [0.1, 0.13, 0.26], trim: [0.78, 0.82, 0.88] },
];

const ALL = [...RODS.map((x) => ({ ...x, kind: "rod" })), ...LURES.map((x) => ({ ...x, kind: "lure" })), ...EXTRAS.map((x) => ({ ...x, kind: "extra" })), ...PAINTS.map((x) => ({ ...x, kind: "paint" }))];
export const ITEM = Object.fromEntries(ALL.map((x) => [x.id, x]));
const BUYABLE = new Set(ALL.filter((x) => x.price > 0).map((x) => x.id));

// Repairs a saved `tackle` field: non-strings, repeats and the free starters
// are dropped from `owned`; a rod or lure you don't own falls back to the
// starting one, an unowned paint to none. Ids this build doesn't know (bought
// in a newer build) stay in `owned` so a write here never loses them, and
// other unknown keys come back in `rest` to be written back as they were.
// Never throws. Returns a clean object.
const KNOWN_KEYS = new Set(["owned", "rod", "lure", "paint"]);
export function cleanTackle(d) {
  const out = { owned: [], rod: "hazel", lure: "worm", paint: null, rest: {} };
  if (d == null || typeof d !== "object" || Array.isArray(d)) return out;
  for (const [k, v] of Object.entries(d)) if (!KNOWN_KEYS.has(k) && v !== undefined) out.rest[k] = v;
  if (Array.isArray(d.owned)) out.owned = [...new Set(d.owned.filter((x) => typeof x === "string" && x.length > 0 && x.length <= 64 && ITEM[x]?.price !== 0))].slice(0, 200);
  const has = (id) => ITEM[id]?.price === 0 || out.owned.includes(id);
  if (typeof d.rod === "string" && ITEM[d.rod]?.kind === "rod" && has(d.rod)) out.rod = d.rod;
  if (typeof d.lure === "string" && ITEM[d.lure]?.kind === "lure" && has(d.lure)) out.lure = d.lure;
  if (typeof d.paint === "string" && ITEM[d.paint]?.kind === "paint" && has(d.paint)) out.paint = d.paint;
  // Equipped items this build doesn't know (a newer build's): played as the
  // default here, written back as they were until you choose something else.
  out.away = {};
  for (const k of ["rod", "lure", "paint"]) if (typeof d[k] === "string" && d[k].length <= 64 && !ITEM[d[k]] && out.owned.includes(d[k])) out.away[k] = d[k];
  return out;
}

// The next owned item of a kind after `cur` (dir +1 or -1), for A / D.
export function cycleId(list, owns, cur, dir = 1) {
  const mine = list.filter((x) => owns(x.id));
  if (mine.length < 2) return cur;
  const i = Math.max(0, mine.findIndex((x) => x.id === cur));
  return mine[(i + dir + mine.length) % mine.length].id;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const artOf = (x, size) => (x.kind === "rod" ? rodSvg(x.id, size) : x.kind === "lure" ? lureSvg(x.id, size) : x.kind === "paint" ? paintSvg(x, size) : creelSvg(size));

export class Tackle {
  constructor(game) {
    this.game = game;
    Object.assign(this, cleanTackle(null));
    this.prevSwap = { left: false, right: false };
    if (typeof document !== "undefined") { try { this.buildUi(); } catch (e) { console.warn("tackle: ui", e); } }
  }

  // --- save -------------------------------------------------------------
  restore(d) { Object.assign(this, cleanTackle(d)); this.repaint(); }
  data() { const a = this.away || {}; return { ...this.rest, owned: [...this.owned], rod: a.rod || this.rod, lure: a.lure || this.lure, paint: a.paint || this.paint }; }

  owns(id) { return !!ITEM[id] && (ITEM[id].price === 0 || this.owned.includes(id)); }
  rodDef() { return ITEM[this.rod] || RODS[0]; }
  lureDef() { return ITEM[this.lure] || LURES[0]; }

  // --- what the rest of the game asks -------------------------------------
  // For newCast: the rod's fight and the lure's bait (null for the starters).
  castOpts() { return { rod: this.rodDef().fight || null, lure: this.lureDef().bait || null }; }
  // How many fish the creel holds (base: ashore.js CREEL).
  creelSize(base) { return this.owns("wicker-creel") ? Math.max(base, CREEL_BIG) : base; }
  // The boat's colours when painted (an [r, g, b] with .trim), else null.
  paintColour() {
    const p = this.paint && ITEM[this.paint];
    if (!p) return null;
    const c = [...p.hull]; c.trim = [...p.trim];
    return c;
  }
  repaint() { const g = this.game; if (g.boat && g.bridge && typeof g.makeBoatMeshes === "function" && g.rig) g.makeBoatMeshes(g.boat.kind); }

  // --- buying and choosing ---------------------------------------------------
  buy(id) {
    const g = this.game, x = ITEM[id];
    if (!x || !BUYABLE.has(id) || this.owns(id)) return false;
    if ((g.journal?.pay || 0) < x.price) { g.hud?.toast?.(`The ${x.name} costs ${x.price} pay. You have ${g.journal?.pay || 0}.`); return false; }
    g.journal.pay -= x.price;
    this.owned.push(id);
    if (this.away) delete this.away[x.kind];   // your choice now
    if (x.kind === "rod") this.rod = id;
    if (x.kind === "lure") this.lure = id;
    if (x.kind === "paint") { this.paint = id; this.repaint(); }
    g.hud?.toast?.(x.kind === "paint" ? `Your boat is painted ${x.name}.` : x.kind === "extra" ? `You buy the ${x.name}. ${x.short}.` : `You buy the ${x.name}. It's on your line from your next cast.`, 3);
    g.audio?.play?.("unlock");
    if (x.kind === "paint") g.journal?.feat?.("fresh-paint");
    if ([...RODS, ...LURES].every((y) => this.owns(y.id))) g.journal?.feat?.("angler-kit");
    this.updateKit();
    g.save?.soon();
    return true;
  }

  equip(id) {
    const x = ITEM[id];
    if (!x || !this.owns(id) || (x.kind !== "rod" && x.kind !== "lure")) return false;
    this[x.kind] = id;
    if (this.away) delete this.away[x.kind];   // your choice now
    this.updateKit();
    this.game.save?.soon();
    return true;
  }

  // null: back to your own colour (the menu's picker).
  usePaint(id) {
    if (id != null && (ITEM[id]?.kind !== "paint" || !this.owns(id))) return false;
    if (this.away) delete this.away.paint;   // your choice now
    if (this.paint === id) return true;
    this.paint = id; this.repaint();
    this.game.save?.soon();
    return true;
  }

  // Swap rod or lure (dir: +1 / -1). Mid-cast, the change counts from the next cast.
  cycle(kind, dir = 1) {
    const list = kind === "rod" ? RODS : LURES, next = cycleId(list, (id) => this.owns(id), this[kind], dir);
    const g = this.game;
    if (next === this[kind]) { g.hud?.toast?.(`More ${kind === "rod" ? "rods" : "lures"} at the Saltmouth tackle shop.`, 2.4); return false; }
    this.equip(next);
    g.hud?.toast?.(`${ITEM[next].name}: ${ITEM[next].short.toLowerCase()}.${g.ashore?.cast && !g.ashore.cast.done ? " From your next cast." : ""}`, 2.4);
    return true;
  }

  // From ashore.tickCast: a fresh A / D (pad LB / RB, D-pad) swaps rod / lure.
  swapKeys(held) {
    const l = !!held?.has?.("left"), r = !!held?.has?.("right");
    if (l && !this.prevSwap.left) this.cycle("rod", 1);
    if (r && !this.prevSwap.right) this.cycle("lure", 1);
    this.prevSwap = { left: l, right: r };
  }

  // --- HUD (the fishing card) ------------------------------------------------
  buildUi() {
    if (!document.getElementById("tackle-css")) {
      const st = document.createElement("style"); st.id = "tackle-css"; st.textContent = CSS; document.head.appendChild(st);
    }
    const fish = document.getElementById("ash-fish");
    if (!fish) return;
    fish.insertAdjacentHTML("afterbegin", `<div class="tk-kit"><button class="tk-chip" id="tk-rod" aria-label="Rod: tap to change"></button><button class="tk-chip" id="tk-lure" aria-label="Lure: tap to change"></button></div>`);
    document.getElementById("tk-rod").onclick = () => this.cycle("rod", 1);
    document.getElementById("tk-lure").onclick = () => this.cycle("lure", 1);
    this.updateKit();
  }

  updateKit() {
    if (typeof document === "undefined") return;
    const r = document.getElementById("tk-rod"), l = document.getElementById("tk-lure");
    if (!r || !l) return;
    const rd = this.rodDef(), ld = this.lureDef();
    const key = `${rd.id}:${ld.id}:${this.game.input?.touch ? 1 : 0}`;
    if (this.kitKey === key) return;
    this.kitKey = key;
    const touch = this.game.input?.touch;
    r.innerHTML = `${rodSvg(rd.id, 30)}<span><b>${esc(rd.name)}</b><i>${touch ? "tap to change" : "<kbd>A</kbd> to change"}</i></span>`;
    l.innerHTML = `${lureSvg(ld.id, 30)}<span><b>${esc(ld.name)}</b><i>${touch ? "tap to change" : "<kbd>D</kbd> to change"}</i></span>`;
  }

  // From ashore.updateHud: the green band follows this cast's rod.
  updateHud(c) {
    this.updateKit();
    if (typeof document === "undefined" || !c) return;
    const z = (c.rod && c.rod.zone) || FIGHT.zone, el = document.querySelector("#ash-fish .ash-zone");
    if (!el) return;
    const key = z.join(",");
    if (el.dataset.z === key) return;
    el.dataset.z = key;
    el.style.left = `${z[0] * 100}%`; el.style.width = `${(z[1] - z[0]) * 100}%`;
  }

  // --- the fire card: the tackle shop at Saltmouth, the tackle box elsewhere --
  fireHtml(camp) {
    const g = this.game, shop = camp?.id === "town", pay = g.journal?.pay || 0;
    const tile = (x) => {
      const own = this.owns(x.id), using = this[x.kind] === x.id;
      if (!own && !shop) return `<div class="tile tk-tile locked" title="${esc(x.text)}">${artOf(x, 52)}<b>${esc(x.name)}</b><span class="small">At Saltmouth · ${x.price}</span></div>`;
      const label = using ? "on your line" : own ? "use it" : `${x.price} pay`;
      return `<button class="tile tk-tile ${using ? "sel" : ""} ${!own && pay < x.price ? "dear" : ""}" ${own ? `data-tk-use="${x.id}"` : `data-tk-buy="${x.id}"`} title="${esc(x.text)}">${artOf(x, 52)}<b>${esc(x.name)}</b><span class="small tk-short">${esc(x.short)}</span><span class="tk-price">${label}</span></button>`;
    };
    const creel = EXTRAS.map((x) => {
      const own = this.owns(x.id);
      if (!shop && !own) return "";
      return own ? `<div class="tile tk-tile sel" title="${esc(x.text)}">${creelSvg(52)}<b>${esc(x.name)}</b><span class="small tk-short">${esc(x.short)}</span><span class="tk-price">yours</span></div>`
        : `<button class="tile tk-tile ${pay < x.price ? "dear" : ""}" data-tk-buy="${x.id}" title="${esc(x.text)}">${creelSvg(52)}<b>${esc(x.name)}</b><span class="small tk-short">${esc(x.short)}</span><span class="tk-price">${x.price} pay</span></button>`;
    }).join("");
    const rd = this.rodDef(), ld = this.lureDef();
    return `<h3>${shop ? "The tackle shop" : "Tackle box"} <span class="small">${pay} pay</span></h3>
      <p class="small">${shop ? "Rods change the fight, lures change what bites. Tap one you own to use it." : "Rods and lures are sold at Saltmouth. Tap one you own to use it."} Using: <b>${esc(rd.name)}</b>, <b>${esc(ld.name)}</b>.</p>
      <div class="tiles tk-tiles">${RODS.map((x) => tile({ ...x, kind: "rod" })).join("")}</div>
      <div class="tiles tk-tiles">${LURES.map((x) => tile({ ...x, kind: "lure" })).join("")}${creel}</div>`;
  }

  bindFire(el, camp, rerender) {
    el.querySelectorAll("[data-tk-use]").forEach((b) => (b.onclick = () => { this.equip(b.dataset.tkUse); rerender(); }));
    el.querySelectorAll("[data-tk-buy]").forEach((b) => (b.onclick = () => { if (camp?.id === "town") this.buy(b.dataset.tkBuy); rerender(); }));
  }

  // --- the Gear tab: boat paint ------------------------------------------------
  paintHtml() {
    const g = this.game, pay = g.journal?.pay || 0;
    const own = g.colour || g.boat?.spec?.colour || [0.85, 0.24, 0.12];
    const plain = `<button class="tile tk-tile ${this.paint ? "" : "sel"}" data-tk-paint="" title="The colour you pick in the menu">${paintSvg({ hull: own }, 64)}<b>Your own colour</b><span class="tk-price">${this.paint ? "use it" : "on your boat"}</span></button>`;
    const tiles = PAINTS.map((p) => {
      const mine = this.owns(p.id), using = this.paint === p.id;
      return `<button class="tile tk-tile ${using ? "sel" : ""} ${!mine && pay < p.price ? "dear" : ""}" ${mine ? `data-tk-paint="${p.id}"` : `data-tk-buy="${p.id}"`}>${paintSvg(p, 64)}<b>${esc(p.name)}</b><span class="tk-price">${using ? "on your boat" : mine ? "use it" : `${p.price} pay`}</span></button>`;
    }).join("");
    return `<h3>Paint <span class="small">for every boat you own</span></h3><div class="tiles tk-tiles">${plain}${tiles}</div>`;
  }

  bindPaints(el, rerender) {
    el.querySelectorAll("[data-tk-paint]").forEach((b) => (b.onclick = () => { this.usePaint(b.dataset.tkPaint || null); rerender(); }));
    el.querySelectorAll("[data-tk-buy]").forEach((b) => (b.onclick = () => { if (ITEM[b.dataset.tkBuy]?.kind === "paint") this.buy(b.dataset.tkBuy); rerender(); }));
  }
}

const CSS = `
.tk-kit { display: flex; gap: 6px; justify-content: center; }
.tk-chip { display: flex; align-items: center; gap: 4px; flex: 1 1 0; min-width: 0; min-height: 40px; background: #0003; border: 1px solid var(--line); border-radius: 10px; padding: 2px 8px 2px 2px; color: var(--ink); font: 600 12px var(--font); cursor: pointer; text-align: left; }
.tk-chip span { min-width: 0; line-height: 1.15; }
.tk-chip b { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tk-chip i { display: block; font-style: normal; font-weight: 400; opacity: .65; font-size: 11px; }
.tk-chip kbd { background: #fff2; border: 1px solid #fff4; border-radius: 4px; padding: 0 4px; font-family: var(--font); font-size: 10px; }
.tk-chip .tackleart { flex: none; }
.tk-tiles { grid-template-columns: repeat(auto-fill, minmax(108px, 1fr)); margin-top: 8px; }
.tk-tile { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 8px 6px; }
.tk-tile .tackleart { display: block; margin: 0 auto 2px; }
.tk-tile b { font-size: 13px; }
.tk-short { opacity: .75; line-height: 1.2; }
.tk-price { margin-top: 2px; font-weight: 700; color: #ffd166; font-size: 12px; }
.tk-tile.sel .tk-price { color: #9be7c4; }
.tk-tile.dear .tk-price { color: #ff9a6a; }
`;
