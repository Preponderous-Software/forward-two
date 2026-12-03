// Errands: each camp keeper pins a few small jobs of their own on the notice
// board, fresh every in-game day (seeded by the world, the camp and the
// day). They pay a little and earn the camp's goodwill: a star each, up to
// five. At three stars the keeper gives you the camp's pennant, which you
// can fly from your boat.
//
// Kinds:
//   lost    find something lost near a landmark (it floats, glinting, when
//           you are close) and bring it back to the camp;
//   escort  a paddler follows your wake down to a camp downstream; don't
//           leave them behind;
//   dusk    get word to a place before dusk (19:30);
//   light   after dark, near the sea: run lamp oil to Saltmouth Light
//           before midnight.
//
// Pure: errandBoard() and the tables. The Errands class keeps state.
import { mulberry32 } from "../world/rng.js";
import { POINT_SOFT, PRIM } from "../render/bridge.js";
import { waterAt } from "../world/terrain.js";
import { track } from "./insight/insight.js";   // first-use play stats (no-op when off)

export const MAX_STARS = 5, PENNANT_AT = 3;
export const DUSK = 19.5;
const LOST = [
  { item: "a paddle", owner: "a kayaker" }, { item: "a straw hat", owner: "the schoolteacher" },
  { item: "a fishing creel", owner: "the miller's boy" }, { item: "a sketchbook", owner: "a painter" },
  { item: "a water bottle", owner: "two hikers" }, { item: "a dog's ball", owner: "the ferryman's dog" },
];
const ESCORTS = ["Rosa, new to the river", "young Tam", "Edda in her first canoe", "Finn, nervous of rapids", "Ula, who wants company"];
const NEWS = ["the dance is on tonight", "the post boat is late", "a heron has nested early", "the miller needs rope", "the bridge piers have shifted"];
// Landmarks a lost thing can be near (not the Throat, the Falls or the spring above them).
const LOST_AT = ["arch", "hotspring", "bridge", "isle", "wheel", "rookery", "lighthouse"];

const hourOf = (clock) => clock * 24;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// The errands a camp offers today. ctx: {seed, day, hour, camp, camps,
// landmarks, reachable(p), lostSpot(landmark, rnd) -> {x, z} | null}.
export function errandBoard(ctx) {
  const { seed = 1, day = 0, hour = 9, camp, camps = [], landmarks = [] } = ctx;
  const reachable = ctx.reachable || (() => true);
  const ci = Math.max(0, camps.indexOf(camp));
  const rnd = mulberry32((Number(seed) || 1) * 313 + ci * 41 + Math.floor(day) * 6007 + 5);
  const base = `e:${camp.id}:${Math.floor(day)}`;
  const out = [];
  const lostOK = landmarks.filter((l) => LOST_AT.includes(l.id) && reachable(l) && dist(l, camp) < 2600);
  const downstream = camps.filter((c) => c !== camp && c.level < camp.level - 2 && dist(c, camp) > 250 && dist(c, camp) < 2600 && reachable(c));
  const places = [...camps, ...landmarks.filter((l) => LOST_AT.includes(l.id))].filter((p) => p !== camp && reachable(p) && dist(p, camp) > 300 && dist(p, camp) < 2200);
  // Two errands a day, never two of a kind: the day's order of kinds, keeping
  // only the ones this camp can offer now.
  const can = { lost: lostOK.length > 0, escort: downstream.length > 0, dusk: hour < 15 && places.length > 0 };
  const order = ["lost", "escort", "dusk"];
  const first = Math.floor(rnd() * 3), flip = rnd() < 0.5;
  const kinds = [order[first], order[(first + (flip ? 1 : 2)) % 3], order[(first + (flip ? 2 : 1)) % 3]].filter((k) => can[k]).slice(0, 2);
  for (const kind of kinds) {
    // Each kind draws from its own stream, so an errand reads the same all day.
    const id = `${base}:${kind}`, rnd = mulberry32((Number(seed) || 1) * 313 + ci * 41 + Math.floor(day) * 6007 + order.indexOf(kind) * 101 + 9);
    if (kind === "lost" && lostOK.length) {
      const lm = lostOK[Math.floor(rnd() * lostOK.length)], what = LOST[Math.floor(rnd() * LOST.length)];
      const spot = ctx.lostSpot ? ctx.lostSpot(lm, rnd) : { x: lm.x, z: lm.z };
      if (!spot) continue;
      out.push({ id, kind, from: camp.id, fromName: camp.name, to: lm.id, toName: lm.name, toKind: "landmark", item: what.item, spot, pay: 20 + Math.round(dist(lm, camp) / 200) * 5, label: `Find ${what.owner}'s ${what.item.replace(/^an? /, "")} near ${lm.name}` });
    } else if (kind === "escort") {
      downstream.sort((a, b) => dist(a, camp) - dist(b, camp));
      const to = downstream[Math.floor(rnd() * Math.min(2, downstream.length))], who = ESCORTS[Math.floor(rnd() * ESCORTS.length)];
      out.push({ id, kind, from: camp.id, fromName: camp.name, to: to.id, toName: to.name, toKind: "camp", who, pay: 25 + Math.round(dist(to, camp) / 150) * 5, label: `Paddle with ${who} down to ${to.name}` });
    } else if (kind === "dusk") {
      const to = places[Math.floor(rnd() * places.length)], news = NEWS[Math.floor(rnd() * NEWS.length)];
      out.push({ id, kind, from: camp.id, fromName: camp.name, to: to.id, toName: to.name, toKind: to.flag ? "camp" : "landmark", news, by: DUSK, pay: 20 + Math.round(dist(to, camp) / 150) * 5, label: `Tell ${to.name} ${news}, before dusk` });
    }
  }
  // After dark, near the sea: the lighthouse run.
  const light = landmarks.find((l) => l.id === "lighthouse");
  if (light && (hour >= 18 || hour < 2) && dist(light, camp) < 2600 && dist(light, camp) > 150) {
    out.push({ id: `${base}:light`, kind: "light", from: camp.id, fromName: camp.name, to: "lighthouse", toName: light.name, toKind: "landmark", by: 24, pay: 40, label: `Lighthouse run: lamp oil to ${light.name} before midnight` });
  }
  return out;
}

// Stars after one more errand for a camp.
export const addStar = (n) => Math.min(MAX_STARS, (n || 0) + 1);

// Normalise saved errand state (save field `life.errands`): every part optional.
export function normalizeErrands(d) {
  const o = d && typeof d === "object" && !Array.isArray(d) ? d : {};
  const rep = {};
  if (o.rep && typeof o.rep === "object" && !Array.isArray(o.rep)) for (const [k, v] of Object.entries(o.rep)) if (typeof v === "number" && Number.isFinite(v)) rep[k] = Math.max(0, Math.min(MAX_STARS, Math.floor(v)));
  const a = o.active, fin = (v) => typeof v === "number" && Number.isFinite(v);
  const okActive = a && typeof a === "object" && !Array.isArray(a) && ["lost", "escort", "dusk", "light"].includes(a.kind) && typeof a.from === "string" && typeof a.to === "string"
    && (a.kind !== "lost" || (a.spot && fin(a.spot.x) && fin(a.spot.z) && typeof a.item === "string"))
    && (a.kind !== "escort" || typeof a.who === "string")
    && (a.dueAt == null || fin(a.dueAt)) && fin(a.pay);
  const active = okActive ? a : null;
  return {
    rep, active,
    done: typeof o.done === "number" && o.done >= 0 ? Math.floor(o.done) : 0,
    taken: Array.isArray(o.taken) ? o.taken.filter((x) => typeof x === "string").slice(-40) : [],
    pennant: typeof o.pennant === "string" ? o.pennant : null,
  };
}

export class Errands {
  constructor(game) {
    this.game = game;
    Object.assign(this, normalizeErrands(null));
    this.takenSet = new Set();
    this.cache = new Map();
  }

  restore(d) { const n = normalizeErrands(d); Object.assign(this, n); this.takenSet = new Set(n.taken); if (this.active?.kind === "escort") this.resumeEscort = true; }
  data() { return { rep: { ...this.rep }, done: this.done, taken: [...this.takenSet].slice(-40), pennant: this.pennant, active: this.active }; }

  stars(campId) { return this.rep[campId] || 0; }
  pennants() { return this.game.places.camps.filter((c) => this.stars(c.id) >= PENNANT_AT); }

  // A floating spot on the water near a landmark (seeded).
  lostSpot(lm, rnd) {
    const w = this.game.world;
    for (let k = 0; k < 24; k++) {
      const a = rnd() * Math.PI * 2, r = 15 + rnd() * 55, x = lm.x + Math.cos(a) * r, z = lm.z + Math.sin(a) * r;
      if (!Number.isNaN(waterAt(w, x, z))) return { x, z };
    }
    return null;
  }

  board(camp) {
    const g = this.game, day = Math.floor(g.dayCount || 0), hour = hourOf(g.clock || 0);
    const key = `${camp.id}:${day}:${hour >= 18 || hour < 2 ? "n" : hour >= 15 ? "l" : "d"}`;
    let list = this.cache.get(key);
    if (!list) {
      const reachable = (p) => g.journal?.has?.(p.id) !== false || p.level <= camp.level + 4;
      list = errandBoard({ seed: g.world.seed, day, hour, camp, camps: g.places.camps, landmarks: g.places.landmarks || [], reachable, lostSpot: (lm, rnd) => this.lostSpot(lm, rnd) });
      this.cache.set(key, list);
    }
    return list.filter((e) => !this.takenSet.has(e.id));
  }

  take(e) {
    track("first-use", { feature: "errand" });
    const g = this.game;
    if (this.active) { g.hud.toast("Finish the errand you have first."); return false; }
    if (e.kind === "escort" && !g.folk?.startEscort?.(e.who.split(",")[0])) { g.hud.toast("Nobody is ready to set off just now."); return false; }
    this.takenSet.add(e.id);
    const now = (g.dayCount || 0) + (g.clock || 0);
    // Dusk today; the light run by midnight (or 03:00 if taken in the small hours).
    const day = Math.floor(g.dayCount || 0), small = hourOf(g.clock || 0) < 2;
    const due = e.by == null ? null : e.kind === "light" && small ? day + 3 / 24 : day + e.by / 24;
    this.active = { ...e, stage: "out", takenAt: now, ...(due != null ? { dueAt: due } : {}) };
    const who = (e.who || "").split(",")[0];
    const say = e.kind === "lost" ? `Look for ${e.item} on the water near ${e.toName}. It glints when you're close.` : e.kind === "escort" ? `${who} follows your wake to ${e.toName}. Don't leave them behind.` : e.kind === "dusk" ? `Get to ${e.toName} before dusk (19:30).` : `Get the oil to ${e.toName} before midnight.`;
    g.hud.toast(say, 5);
    g.save?.soon();
    return true;
  }

  abandon(why) {
    const a = this.active; if (!a) return;
    const g = this.game;
    if (a.kind === "escort") g.folk?.endEscort?.();
    this.active = null;
    g.hud.toast(why || "You give up the errand.", 4);
    g.save?.soon();
  }

  dest() {
    const a = this.active; if (!a) return null;
    const P = this.game.places;
    if (a.kind === "lost" && a.stage === "out") return { ...a.spot, y: waterAt(this.game.world, a.spot.x, a.spot.z) || 0, spot: true };
    const id = a.kind === "lost" ? a.from : a.to;
    return [...P.camps, ...(P.landmarks || [])].find((p) => p.id === id) || null;
  }

  tick(dt) {
    const g = this.game, a = this.active;
    if (!a) return;
    if (this.resumeEscort) { this.resumeEscort = false; if (!g.folk?.startEscort?.(a.who?.split(",")[0] || "Your companion")) { this.abandon("Your companion went on alone."); return; } }
    const now = (g.dayCount || 0) + (g.clock || 0);
    if (a.dueAt != null && now > a.dueAt) { this.abandon(a.kind === "light" ? "Midnight: the keeper lit the lamp with the last of the old oil." : `Too late: dusk has fallen before you reached ${a.toName}.`); return; }
    if (a.kind === "escort") {
      const gap = g.folk?.escortGap?.();
      this.farFor = gap != null && gap > 140 && !g.walker?.active ? (this.farFor || 0) + dt : 0;
      if (this.farFor > 6 && !this.warned) { this.warned = true; g.hud.toast(`${a.who.split(",")[0]} is falling behind. Ease off.`, 4); }
      if (this.farFor < 1) this.warned = false;
      if (this.farFor > 30) { this.abandon(`${a.who.split(",")[0]} lost sight of you and turned back.`); return; }
    }
    const d = this.dest(), p = g.pos();
    if (!d) return;
    const r = d.spot ? 8 : d.kind ? 45 : 32;
    if (Math.hypot(d.x - p.x, d.z - p.z) > r) return;
    if (a.kind === "lost" && a.stage === "out") {
      a.stage = "back";
      g.hud.card(`<div class="kicker">Errand</div><b>You found ${a.item}</b><span>Take it back to ${a.fromName}.</span>`);
      g.audio?.judgment?.("good");
      g.save?.soon();
      return;
    }
    if (a.kind === "escort" && (g.folk?.escortGap?.() ?? 0) > 70) return;   // wait for them
    this.complete(a);
  }

  // Riding the shuttle with an errand on: it still pays, but goodwill is for paddling.
  onShuttle() {
    const a = this.active; if (!a || a.shuttled) return;
    a.shuttled = true;
    this.game.hud?.toast?.("The keeper will hear you took the truck: no star for this errand.", 4);
  }

  complete(a) {
    const g = this.game, before = this.stars(a.from);
    this.rep[a.from] = a.shuttled ? before : addStar(before);
    this.done++;
    this.active = null;
    if (a.kind === "escort") g.folk?.endEscort?.();
    const stars = this.rep[a.from], camp = g.places.camps.find((c) => c.id === a.from);
    g.journal?.earn?.(a.pay, null);
    const what = a.kind === "lost" ? `${a.item} back with ${a.fromName}` : a.kind === "escort" ? `${(a.who || "").split(",")[0]} safe at ${a.toName}` : a.kind === "dusk" ? `word reached ${a.toName} in time` : `the lamp at ${a.toName} is lit`;
    g.hud.card(`${starsSvg(stars)}<div class="kicker">Errand done · +${a.pay} pay</div><b>${cap(what)}</b><span>${camp ? camp.name : ""} ${stars} of ${MAX_STARS} stars.</span>`);
    if (a.kind === "light") { this.flare = g.time; g.journal?.feat?.("light-runner"); }
    if (this.done >= 5) g.journal?.feat?.("good-neighbour");
    if (before < PENNANT_AT && stars >= PENNANT_AT && camp) {
      g.hud.card(`${pennantSvg(camp.flag)}<div class="kicker">A gift</div><b>${camp.name}'s pennant</b><span>Fly it from your boat. Change it on any errand board.</span>`);
      if (!this.pennant) this.pennant = camp.id;
      g.life?.pennantChanged?.();
      g.journal?.feat?.("pennant");
    }
    g.save?.soon();
  }

  hudLine() {
    const a = this.active; if (!a) return "";
    const g = this.game, d = this.dest(), p = g.pos();
    const m = d ? Math.round(Math.hypot(d.x - p.x, d.z - p.z)) : 0;
    const what = a.kind === "lost" ? (a.stage === "out" ? `find ${a.item} near ${a.toName}` : `${a.item} → ${a.fromName}`) : a.kind === "escort" ? `${a.who.split(",")[0]} → ${a.toName}` : `→ ${a.toName}`;
    let left = "";
    if (a.dueAt != null) { const h = (a.dueAt - ((g.dayCount || 0) + (g.clock || 0))) * 24; left = ` · ${Math.max(0, Math.floor(h))}h ${Math.max(0, Math.floor((h % 1) * 60))}m`; }
    return `${what} · ${m} m${left}`;
  }

  draw(R) {
    const g = this.game, t = g.time, b = g.pos(), night = g.night || 0;
    const a = this.active, d = this.dest();
    if (d) {
      if (d.spot) {
        // The lost thing, bobbing, with a glint you see only when near.
        const dd = Math.hypot(d.x - b.x, d.z - b.z), bob = Math.sin(t * 2) * 0.1;
        if (dd < 220) R.items.push(PRIM.CAPSULE, d.x, d.y + 0.2 + bob, d.z, 0.25, 0.6, 0.25, 0.85, 0.6, 0.3);
        if (dd < 90) R.points.push(d.x, d.y + 1 + bob, d.z, 30, 1, 0.6, 1, 0.75, 0.6 + 0.4 * Math.sin(t * 4), POINT_SOFT);
        // A loose ring of teal sparks over the landmark to search near.
        const lm = (g.places.landmarks || []).find((l) => l.id === a.to);
        if (lm && dd > 60) for (let k = 0; k < 10; k++) { const an = k / 10 * Math.PI * 2 + t * 0.3; R.points.push(lm.x + Math.cos(an) * 60, (lm.level || 0) + 14, lm.z + Math.sin(an) * 60, 16, 1.6, 0.4, 1, 0.8, 0.6, POINT_SOFT); }
      } else {
        const y = d.y || d.level || 0;
        for (let k = 0; k < 10; k++) R.points.push(d.x, y + 5 + k * 4 + Math.sin(t * 2 + k) * 0.5, d.z, 16 - k, 2.2, 0.4, 1, 0.8, 0.7 - k * 0.05, POINT_SOFT);
      }
    }
    // Goodwill shows at the camp: a gold star over the landing arch for each one.
    for (const c of g.places.camps) {
      const n = this.stars(c.id);
      if (!n || !c.P || Math.hypot(c.x - b.x, c.z - b.z) > 220) continue;
      for (let k = 0; k < n; k++) {
        const [sx, sz] = c.P(3.6, (k - (n - 1) / 2) * 0.55);
        R.points.push(sx, c.y + 5.6 + Math.sin(t * 2 + k) * 0.05, sz, 9, 0.22, 1, 0.82, 0.25, 0.95, POINT_SOFT);
      }
    }
    // The lamp flares when the oil arrives.
    if (this.flare != null && t - this.flare < 6) {
      const lh = (g.places.landmarks || []).find((l) => l.id === "lighthouse");
      if (lh?.lamp) { const u = (t - this.flare) / 6; R.points.push(lh.lamp.x, lh.lamp.y, lh.lamp.z, 120, 6 + u * 30, 1, 0.92, 0.6, (1 - u) * Math.max(0.5, night), POINT_SOFT); }
    }
  }

  // The errands block at the top of a camp's Jobs tab.
  boardHtml(c) {
    track("first-use", { feature: "notice-board" });
    const g = this.game, list = this.board(c), a = this.active, k = g.folk?.keeperAt?.(c.id);
    const n = this.stars(c.id);
    const head = `<div class="row life-errands-head">${starsSvg(n)}<span><b>${esc(k ? `${k.def.name}'s errands` : "Errands")}</b><br><span class="small">${n >= PENNANT_AT ? "You fly with this camp's blessing." : `${PENNANT_AT - Math.min(n, PENNANT_AT)} more for ${esc(c.name)}'s pennant.`}</span></span></div>`;
    const cur = a ? `<div class="item"><span>${ICON[a.kind]} ${esc(this.hudLine())}</span><button class="btn ghost" data-errand-drop>Give up</button></div>` : "";
    const rows = list.map((e, i) => `<div class="item"><span>${ICON[e.kind]} <b>${esc(e.label)}</b><br><span class="small">${e.by ? `by ${e.by === 24 ? "midnight" : "19:30"} · ` : ""}${e.pay} pay · +1 star</span></span><button class="btn" data-errand="${i}" ${a ? "disabled" : ""}>Take</button></div>`).join("");
    const pen = this.pennants();
    const flags = pen.length ? `<div class="row" style="margin-top:8px"><span class="small">Pennant:</span>${pen.map((p) => `<button class="btn ${this.pennant === p.id ? "" : "ghost"}" data-pennant="${p.id}" title="${esc(p.name)}" aria-label="Fly ${esc(p.name)}'s pennant">${pennantSvg(p.flag, 22)}</button>`).join("")}${this.pennant ? '<button class="btn ghost" data-pennant="">None</button>' : ""}</div>` : "";
    return `<div class="list life-errands">${head}${cur}${rows || (a ? "" : '<div class="item"><span class="small">Nothing more today. Come back tomorrow.</span></div>')}</div>${flags}<h3 style="margin:12px 0 4px">Jobs</h3>`;
  }

  bindBoard(el, c, rerender) {
    const g = this.game, list = this.board(c);
    el.querySelectorAll("[data-errand]").forEach((b) => (b.onclick = () => { this.take(list[+b.dataset.errand]); rerender(); }));
    const drop = el.querySelector("[data-errand-drop]"); if (drop) drop.onclick = () => { this.abandon(); rerender(); };
    el.querySelectorAll("[data-pennant]").forEach((b) => (b.onclick = () => { this.pennant = b.dataset.pennant || null; g.life?.pennantChanged?.(); g.save?.soon(); rerender(); }));
  }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const hex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
export function starsSvg(n, size = 64) {
  const star = (x, on) => `<path transform="translate(${x} 0)" d="M6 1l1.5 3.3 3.6.4-2.7 2.4.8 3.5L6 8.8 2.8 10.6l.8-3.5L.9 4.7l3.6-.4z" fill="${on ? "#ffd166" : "none"}" stroke="${on ? "#ffd166" : "#fff6"}" stroke-width="0.8"/>`;
  return `<svg class="badge" viewBox="0 0 62 12" width="${size}" height="${size * 12 / 62}" aria-label="${n} of ${MAX_STARS} stars">${[0, 1, 2, 3, 4].map((i) => star(i * 12.5, i < n)).join("")}</svg>`;
}
export function pennantSvg(col = [1, 1, 1], size = 56) {
  return `<svg class="badge" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><path d="M18 10v46" stroke="#ddd" stroke-width="3"/><path d="M20 12l30 8-30 10z" fill="${hex(col)}" stroke="#0006" stroke-width="1.5"/></svg>`;
}
const ICON = {
  lost: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="vertical-align:-4px"><circle cx="10" cy="10" r="6" fill="none" stroke="#8be0ff" stroke-width="2"/><path d="M14.5 14.5L20 20" stroke="#8be0ff" stroke-width="2"/></svg>',
  escort: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="vertical-align:-4px"><path d="M2 15h9l-2 3H4zM13 15h9l-2 3h-5z" fill="#6f6" /></svg>',
  dusk: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="vertical-align:-4px"><path d="M4 17a8 8 0 0116 0z" fill="#ff9a3c"/><path d="M2 20h20" stroke="#fff" stroke-width="2"/></svg>',
  light: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="vertical-align:-4px"><path d="M10 22l1-14h2l1 14z" fill="#f66"/><path d="M14 8l8-3M14 9l8 3" stroke="#ffd166" stroke-width="2"/></svg>',
};
