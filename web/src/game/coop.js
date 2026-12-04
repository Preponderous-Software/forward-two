// Co-op on the river (0.5.0), the game half: the party panel (start a party,
// share its code or link, join one), party members marked on the water and
// on the map, the leader's regroup call, the co-op descent (the guide calls
// "left", "right", "eddy out" and "stop"; everyone must finish; one result
// card for the party), and the shared fire (catch shown together, a fish
// given across, a meal shared). The network half is net/party.js.
//
// Hooks in shared code (each one line, marked "co-op"):
//   game.js   creates it after Ashore; ticks and draws it; playerStroke()
//             tells onStroke(kind) (a stroke that follows the guide's call).
//   save.js   stores data() under `coop` (optional; see cleanCoop).
//   ashore.js FirePanel.render() adds fireHtml(camp) and calls bindFire();
//             Ashore.cook() calls onCook(recipe) to share the meal.
//   panels.js MapPanel.draw() calls drawMap(ctx, k).
//   net.js    hands unknown relay messages on as a "message" event.
// Everything else (keys G, Y, Z X V Q; gamepad L3, R3 and the right stick;
// the HUD button, chips and call buttons) lives here. With no relay the
// panel says so and nothing else changes: solo play never waits on it.
import { Party, CALLS, CALL_WORDS, shareLink, normaliseCode } from "../net/party.js";
import { poseAt } from "../net/others.js";
import { crossed } from "./courses.js";
import { POINT_SOFT } from "../render/bridge.js";
import { heightAt, waterAt } from "../world/terrain.js";
import { SPECIES_BY_ID, RECIPES, PERKS } from "./fishing.js";
import { fishSvg, dishSvg } from "../ui/fishart.js";
import { medalArt } from "../ui/medal.js";

export const START_RANGE = 80;     // m from a course's start buoy to plan a run there
export const FOLLOW_S = 2.5;       // s after a call in which a stroke counts as following it
export const REGROUP_S = 60;       // s a regroup beacon stays up
export const REGROUP_DONE_M = 25;  // m from the beacon that counts as regrouped
export const CALL_KEYS = { KeyZ: "left", KeyX: "right", KeyV: "eddy", KeyQ: "stop" };
const DELAY_MS = 150;              // remote boats are drawn this far behind the server clock (net/others.js)
const fin = (v) => typeof v === "number" && Number.isFinite(v);
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hex = (c) => "#" + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");
const fmt = (s) => { const m = Math.floor(s / 60), r = s - m * 60; return m ? `${m}:${r.toFixed(1).padStart(4, "0")}` : `${r.toFixed(1)} s`; };
const dist = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

// Drawn icons (24x24, stroked like the rest of the HUD).
export const ICON = {
  party: '<circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="8" r="3"/><path d="M2 20c0-4 2.7-6.5 6-6.5s6 2.5 6 6.5M11.5 14.2c1.2-.5 3-.7 5-.7 3.3 0 5.5 2.5 5.5 6.5"/>',
  left: '<path d="M10 5L4 11l6 6"/><path d="M4 11h9a7 7 0 017 7v2"/>',
  right: '<path d="M14 5l6 6-6 6"/><path d="M20 11h-9a7 7 0 00-7 7v2"/>',
  eddy: '<path d="M19 15a7 7 0 11-3-9.5"/><path d="M16 2v4h4"/><path d="M12 12h.01"/>',
  stop: '<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8z"/><path d="M8 12h8"/>',
  regroup: '<path d="M6 21V4"/><path d="M6 4l12 4.5L6 13"/><path d="M3 21h6"/>',
  crown: '<path d="M3 18l1.5-10 5 4.5L12 5l2.5 7.5 5-4.5L21 18z"/>',
  guide: '<path d="M3 10v4h4l8 5V5L7 10z"/><path d="M18.5 8.5a5 5 0 010 7"/>',
  paddler: '<path d="M5 19L17 7"/><path d="M15 4.5l4.5 4.5-2.5 2-4-4z"/><path d="M3.5 17.5l3 3"/>',
  fire: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 01-10 0c0-2.2 1-3.6 2-4.6.3 1.8 1.2 2.6 2 2.6-1-3 0-6 1-8z"/><path d="M5 21h14"/>',
  gift: '<path d="M3 12c2.5-3.5 7.5-3.5 10 0-2.5 3.5-7.5 3.5-10 0zM13 12l3-2.5v5z"/><path d="M17 7l4 5-4 5"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  walker: '<circle cx="12" cy="5" r="2.2"/><path d="M12 8v6l-3 7M12 14l3 7M8 11l4-2 4 2"/>',
  boat: '<path d="M3 14h18l-3 4.5H6z"/><path d="M12 14V5l5 6"/>',
};
export const svg = (k, cls = "") => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true">${ICON[k] || ""}</svg>`;

// ------------------------------------------------------------ pure helpers (tested)

// Does a stroke follow the guide's call? Left and right want that stroke;
// "eddy out" and "stop" want a back stroke.
export function follows(call, stroke) {
  if (call === "left" || call === "right") return stroke === call;
  if (call === "eddy" || call === "stop") return stroke === "back";
  return false;
}

// A flick of the right stick (gamepad axes 2 and 3) as a guide's call. The
// stick must come back to the middle before the next flick counts.
// Returns {call|null, armed}.
export function padCall(axes, armed = true) {
  const x = axes?.[2] || 0, y = axes?.[3] || 0, m = Math.hypot(x, y);
  if (m < 0.3) return { call: null, armed: true };
  if (!armed || m < 0.8) return { call: null, armed };
  const call = Math.abs(x) >= Math.abs(y) ? (x < 0 ? "left" : "right") : (y > 0 ? "eddy" : "stop");
  return { call, armed: false };
}

// The party's result: the team's time is the last one home. Medal by the
// course's medal times; null when someone did not finish.
export function teamResult(results, course) {
  const done = results.filter((r) => fin(r.ms));
  const all = results.length > 0 && done.length === results.length;
  const ms = all ? Math.max(...done.map((r) => r.ms)) : null;
  const t = ms == null ? null : ms / 1000;
  const m = course?.medals;
  const medal = t == null || !m ? null : t <= m.gold ? "gold" : t <= m.silver ? "silver" : t <= m.bronze ? "bronze" : null;
  const spread = all && done.length > 1 ? (Math.max(...done.map((r) => r.ms)) - Math.min(...done.map((r) => r.ms))) / 1000 : 0;
  return { ms, medal, all, together: all && spread <= 20, swims: results.reduce((a, r) => a + (r.swims || 0), 0) };
}

// The saved co-op tally (the optional `coop` save field, 0.5.0): counts only.
// Missing or damaged fields come back as 0. Never throws.
export function cleanCoop(d) {
  const out = { descents: 0, guided: 0, gifts: 0, meals: 0 };
  if (!isObj(d)) return out;
  for (const k of Object.keys(out)) if (fin(d[k]) && d[k] > 0) out[k] = Math.min(1e6, Math.floor(d[k]));
  return out;
}
// Keys a newer build added to `coop`: kept as they are and written back.
export function coopOthers(d) {
  const out = {};
  if (isObj(d)) for (const [k, v] of Object.entries(d)) if (!["descents", "guided", "gifts", "meals"].includes(k) && v !== undefined) out[k] = v;
  return out;
}

// Screen bearing (radians, 0 = straight ahead, clockwise) from the camera to a point.
export function screenBearing(cam, x, z) {
  const fx = -Math.cos(cam.yaw), fz = -Math.sin(cam.yaw);   // the camera looks from (yaw) toward the target
  const dx = x - cam.tx, dz = z - cam.tz;
  return Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz);
}

// ------------------------------------------------------------ the system

export class Coop {
  constructor(game) {
    this.game = game;
    Object.assign(this, cleanCoop(null));
    this.run = null;          // our part of a co-op descent
    this.result = null;       // the last shared result shown
    this.regroupAt = null;    // {x, z, until, who}
    this.lastCall = null;     // {call, t, counted}
    this.padPrev = {}; this.padArmed = true;
    this.uiAcc = 1;
    const want = (() => { try { return game.params?.get?.("party") ?? null; } catch { return null; } })();
    this.party = game.net ? new Party(game.net, { want }) : null;
    this.subscribe();
    if (typeof document !== "undefined" && game.uiRoot) this.buildUi();
  }

  // ---------------------------------------------------------- save
  restore(d) { Object.assign(this, cleanCoop(d)); this.others = coopOthers(d); }
  data() { return { ...this.others, descents: this.descents, guided: this.guided, gifts: this.gifts, meals: this.meals }; }

  // ---------------------------------------------------------- relay events
  subscribe() {
    const P = this.party, g = this.game;
    if (!P) return;
    P.on("party", (e) => {
      if (e.left) g.hud?.toast?.("You left the party.");
      else if (e.offline) g.hud?.toast?.("Lost the river relay. Your party will rejoin when it answers.", 4);
      else if (e.fresh) {
        g.hud?.toast?.(P.others.length ? `In ${P.others.length === 1 ? P.others[0].name + "'s" : "a"} party: ${P.code}` : `Party ${P.code} is ready. Share the code or the link.`, 4);
        if (!P.others.length && !this.panel?.isOpen()) g.hud?.action?.("party");
      }
      this.changed();
    });
    P.on("error", (e) => { g.hud?.toast?.(e.msg, 4); this.changed(); });
    P.on("regroup", (e) => {
      this.regroupAt = { x: e.x, z: e.z, until: g.time + REGROUP_S, who: e.who?.name || "The leader", colour: e.who?.colour || [1, 0.82, 0.3] };
      g.hud?.toast?.(`${this.regroupAt.who} calls a regroup. Follow the beacon.`, 4);
      this.whistle([1568, 2093, 1568]);
      g.input?.haptic?.("good");
      this.changed();
    });
    P.on("plan", (e) => {
      const c = this.course(e.course), guide = P.member(e.guide)?.name || "someone";
      if (e.by !== P.me) g.hud?.toast?.(`Run ${c?.name || "a stretch"} together, with ${e.guide === P.me ? "you" : guide} as guide? Open the party (G) to say you're ready.`, 6);
      this.changed();
    });
    P.on("start", (e) => this.startRun(e));
    P.on("call", (e) => this.hearCall(e.call, e.who));
    P.on("result", (e) => this.onResult(e));
    P.on("cancel", (e) => {
      if (this.run && !this.run.done) g.hud?.toast?.(`The co-op run is off (${e.why || "called off"}).`, 4);
      this.endRun();
      this.changed();
    });
    P.on("fire", () => { this.refreshFire(); this.changed(); });
    P.on("gift", (e) => this.onGift(e));
    P.on("meal", (e) => this.onMeal(e));
  }

  changed() { this.dirty = true; }
  course(id) { return this.game.races?.courses?.find((c) => c.id === id) || null; }
  serverNow() { const n = this.game.net; return n?.serverNow ?? Date.now(); }

  // ---------------------------------------------------------- the descent
  startRun(e) {
    const g = this.game, c = this.course(e.course);
    if (!e.mine || !c) return;
    this.run = { course: c, at: e.at, guide: e.guide, guideId: e.guide ? this.party.me : this.party.run?.guide, started: false, next: 1, prev: null, flips0: g.boat?.flips || 0, followed: 0, done: false };
    this.result = null;
    const b = g.boat, gt = c.gates[0], far = Math.hypot(gt.x - b.x, gt.z - b.z);
    g.hud?.card?.(`${svg(e.guide ? "guide" : "paddler", "coop-cardicon")}<div class="kicker">Co-op descent</div><b>${esc(c.name)}</b><span>${e.guide ? "You guide: watch the calls and tell your crew what's coming." : "Your guide calls the line. Listen, and stroke on the call."}${far > START_RANGE ? ` The clock starts in a moment, ${dist(far)} from the start buoy.` : ""}</span>`, null);
    this.whistle([1318, 1760]);
    this.changed();
  }

  endRun() {
    this.run = null; this.lastCall = null; this.partial = null;   // no "waiting for the others" left behind
    this.laneEl?.classList.remove("coop-listen");
  }

  tickRun() {
    const g = this.game, r = this.run, b = g.boat;
    if (!r || r.done || !b) return;
    const now = this.serverNow();
    if (!r.started) {
      if (now < r.at) { r.prev = { x: b.x, z: b.z }; return; }
      r.started = true;
      g.hud?.flash?.(`${r.course.name}: go together!`);
      g.audio?.judgment?.("perfect");
    }
    const gate = r.course.gates[r.next];
    if (gate && crossed(gate, b, r.prev)) {
      r.next++;
      if (r.next >= r.course.gates.length) this.finishRun(now - r.at);
    }
    r.prev = { x: b.x, z: b.z };
    if (now - r.at > 30 * 60_000) { g.hud?.toast?.("The co-op run timed out."); this.endRun(); }
  }

  finishRun(ms) {
    const g = this.game, r = this.run;
    r.done = true; r.ms = ms;
    const swims = Math.max(0, (g.boat?.flips || 0) - r.flips0);
    r.swims = swims;
    this.laneEl?.classList.remove("coop-listen");
    const sent = this.party?.finish(ms, swims, r.followed);
    g.audio?.judgment?.("perfect");
    if (!sent) {
      // No relay: our own time, on our own card.
      this.onResult({ course: r.course.id, final: true, guide: r.guide ? this.party?.me : 0, calls: 0, results: [{ id: this.party?.me || 1, name: g.net?.profile?.name || "You", ms, swims, followed: r.followed }], local: true });
    } else g.hud?.flash?.(`Home in ${fmt(ms / 1000)}. Waiting for the others…`, 2.5);
    this.changed();
  }

  onResult(e) {
    const g = this.game, P = this.party;
    if (!e.final) { this.partial = e; this.changed(); return; }
    const mine = e.results.find((x) => x.id === P?.me) || (e.local ? e.results[0] : null);
    if (!mine) return;
    this.partial = null;
    this.result = e;
    const c = this.course(e.course);
    if (fin(mine.ms)) {
      this.descents++;
      if (e.guide === P?.me) this.guided++;
      g.journal?.earn?.(15, `co-op descent of ${c?.name || "a stretch"}`);
      g.save?.soon?.();
    }
    this.endRun();
    this.showResult(e, c);
    this.changed();
  }

  hearCall(call, who) {
    const g = this.game, r = this.run;
    if (!r || r.done || r.guide) return;
    this.lastCall = { call, t: g.time, counted: false };
    this.popCall(call, who?.name, who?.colour);
    this.callSound(call);
    g.input?.haptic?.(call === "stop" ? "miss" : "perfect");
  }

  // A guide's call from this player (keys, buttons or the stick).
  sendCall(call) {
    const r = this.run, P = this.party;
    if (!r || !r.guide || r.done || !CALLS.includes(call)) return false;
    if (!P?.call(call)) return false;
    this.popCall(call, "You", null, true);
    this.callSound(call, true);
    return true;
  }

  // game.js playerStroke(): a stroke soon after the guide's call that matches it.
  onStroke(kind) {
    const c = this.lastCall, r = this.run;
    if (!c || !r || c.counted || this.game.time - c.t > FOLLOW_S) return;
    if (!follows(c.call, kind)) return;
    c.counted = true; r.followed++;
    this.callEl?.classList.add("followed");
  }

  // ---------------------------------------------------------- regroup
  regroup() {
    const P = this.party, g = this.game;
    if (!P?.active) { g.hud?.toast?.("Start or join a party first (G)."); return false; }
    if (!P.isLeader) { g.hud?.toast?.("Only the party's leader can call a regroup."); return false; }
    if (!P.others.length) { g.hud?.toast?.("Nobody to call yet. Share your party code."); return false; }
    if (!P.regroup()) return false;
    g.hud?.toast?.("Regroup called: your party is coming to you.");
    this.whistle([1568, 2093]);
    return true;
  }

  tickRegroup() {
    const g = this.game, r = this.regroupAt;
    if (!r) return;
    const me = g.pos?.() || g.boat;
    if (g.time > r.until) { this.regroupAt = null; this.changed(); return; }
    if (me && Math.hypot(me.x - r.x, me.z - r.z) < REGROUP_DONE_M) { this.regroupAt = null; g.hud?.toast?.("Regrouped."); this.changed(); }
  }

  // ---------------------------------------------------------- the shared fire
  // Which fire this player sits at (the fire card is open), or null.
  fireCamp() { const f = this.game.hud?.panels?.fire; return f?.isOpen?.() && f.camp ? f.camp : null; }

  syncFire() {
    const P = this.party, A = this.game.ashore;
    if (!P?.active) return;
    const c = this.fireCamp();
    P.fire(c ? c.id : null, c ? (A?.creel || []) : null, A?.creelSize?.() ?? 6);
  }

  refreshFire() { const f = this.game.hud?.panels?.fire; if (f?.isOpen?.()) f.render(); }

  // Party members at the same fire as `camp`: [{member, fire}].
  atFire(camp) {
    const P = this.party;
    if (!P?.active || !camp) return [];
    return P.others.map((m) => ({ m, f: P.fires.get(m.id) })).filter((x) => x.f && x.f.camp === camp.id);
  }

  // ashore.js FirePanel.render(): the party round this fire.
  fireHtml(camp) {
    const P = this.party, A = this.game.ashore;
    if (!P?.active || !P.others.length) return "";
    const here = this.atFire(camp);
    const away = P.others.filter((m) => !here.some((x) => x.m.id === m.id));
    const mini = (f, btn = "") => { const s = SPECIES_BY_ID[f.id]; return s ? `<div class="ash-mini">${fishSvg(s, true, 48)}<span>${esc(s.name)}<i>${f.kg.toFixed(2)} kg</i></span>${btn}</div>` : ""; };
    const rows = here.map(({ m, f }) => {
      const theirs = f.creel.length ? f.creel.map((x) => mini(x)).join("") : `<p class="small">Nothing in the creel.</p>`;
      const cap = f.size || 6, room = f.creel.length < cap;
      const give = (A?.creel || []).filter((x) => !SPECIES_BY_ID[x.id]?.junk).map((x) => {
        const i = A.creel.indexOf(x), s = SPECIES_BY_ID[x.id];
        return `<button class="tile coop-give" data-coop-give="${m.id}:${i}" ${room ? "" : "disabled"} aria-label="Give ${esc(m.name)} your ${esc(s.name)}">${fishSvg(s, true, 44)}<span class="small">${x.kg.toFixed(2)} kg</span></button>`;
      }).join("");
      return `<div class="coop-seat"><div class="coop-who"><i style="background:${hex(m.colour)}"></i><b>${esc(m.name)}</b><span class="small">by the fire · creel ${f.creel.length}/${cap}</span></div>
        <div class="ash-creel">${theirs}</div>
        ${give ? `<div class="coop-givehead small">${svg("gift")} Give ${esc(m.name)} a fish${room ? "" : " (their creel is full)"}</div><div class="coop-gives">${give}</div>` : ""}</div>`;
    }).join("");
    const awayHtml = away.length ? `<p class="small">${away.map((m) => esc(m.name)).join(", ")} ${away.length === 1 ? "is" : "are"} not at this fire. Meals and gifts are shared with whoever sits here.</p>` : "";
    return `<div class="coop-fire"><h3>${svg("fire")} Round the fire</h3>${rows || `<p class="small">Nobody from your party is at this fire yet.</p>`}${awayHtml}${here.length ? `<p class="small">Cook now and ${here.length === 1 ? esc(here[0].m.name) + " eats" : "they eat"} too.</p>` : ""}</div>`;
  }

  // ashore.js FirePanel.render(): wire the give buttons.
  bindFire(el) {
    el.querySelectorAll("[data-coop-give]").forEach((b) => (b.onclick = () => {
      const [to, i] = b.dataset.coopGive.split(":").map(Number);
      const f = this.game.ashore?.creel?.[i];
      if (f && this.party?.gift(to, f)) { b.disabled = true; b.classList.add("sent"); }
    }));
  }

  // Ashore.cook(): the meal is shared with party members at this fire.
  onCook(r) {
    const camp = this.fireCamp(), here = this.atFire(camp);
    if (!here.length || !this.party?.meal(r.id)) return;
    this.meals++;
    this.game.hud?.toast?.(`You share the ${r.name.toLowerCase()} with ${here.map((x) => x.m.name).join(" and ")}.`, 4);
  }

  onGift(e) {
    const g = this.game, A = g.ashore;
    if (!A) return;
    if (e.gave) {
      const i = A.creel.findIndex((f) => f.id === e.fish.id && Math.abs(f.kg - e.fish.kg) <= 0.005);
      if (i >= 0) A.creel.splice(i, 1);
      this.gifts++;
      g.hud?.toast?.(`You give ${e.whom?.name || "your friend"} a ${SPECIES_BY_ID[e.fish.id]?.name || "fish"}.`);
      g.save?.soon?.();
    } else if (e.mine) {
      const sp = SPECIES_BY_ID[e.fish.id];
      if (sp && A.creel.length < (A.creelSize?.() ?? 6)) {
        A.creel.push({ id: sp.id, kg: e.fish.kg });
        g.hud?.card?.(`${fishSvg(sp, true, 96)}<div class="kicker">A gift by the fire</div><b>${esc(sp.name)}</b><span>${esc(e.who?.name || "A friend")} gives you a ${e.fish.kg.toFixed(2)} kg ${esc(sp.name.toLowerCase())}. It's in your creel.</span>`, "unlock");
        g.save?.soon?.();
      } else if (sp && e.who?.id) {
        // Full (the relay's copy of our creel was a moment behind): hand it back
        // rather than lose it. The relay put it in our creel, so we can give it.
        this.party?.gift?.(e.who.id, e.fish);
        g.hud?.toast?.(`Your creel is full, so you hand ${e.who.name || "your friend"}'s ${sp.name.toLowerCase()} back.`);
      }
    }
    this.refreshFire();
  }

  onMeal(e) {
    const g = this.game, A = g.ashore, r = RECIPES.find((x) => x.id === e.dish);
    if (!A || !r) return;
    A.meal = { id: r.id, left: r.minutes * 60 };
    A.updateMealChip?.();
    g.hud?.card?.(`${dishSvg(r.id, 96)}<div class="kicker">A shared supper</div><b>${esc(r.name)}</b><span>${esc(e.who?.name || "A friend")} cooked for the fire. ${r.perks.map((x) => `${PERKS[x].name}: ${PERKS[x].text}`).join(" ")}</span>`, "unlock");
    g.save?.soon?.();
    this.refreshFire();
  }

  // ---------------------------------------------------------- per tick (sim)
  tick() {
    this.tickRun();
    this.tickRegroup();
  }

  // ---------------------------------------------------------- per frame (UI; runs while paused too)
  frame(dt) {
    this.syncFire();
    this.gamepad();
    this.uiAcc += dt;
    if (this.uiAcc >= 0.25 || this.dirty) {
      this.uiAcc = 0;
      this.updateHud();
      if (this.dirty && this.panel?.isOpen()) this.panel.render();
      this.dirty = false;
    }
    if (this.panel?.isOpen()) { this.panel.t = (this.panel.t || 0) + dt; if (this.panel.t > 1) { this.panel.t = 0; this.panel.render(true); } }
  }

  gamepad() {
    const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
    const p = pads && [...pads].find((x) => x && x.connected);
    if (!p) return;
    const down = (i) => !!(p.buttons[i] && p.buttons[i].pressed);
    const rise = (i) => { const on = down(i), was = this.padPrev[i]; this.padPrev[i] = on; return on && !was; };
    if (rise(10)) this.game.hud?.action?.("party");   // L3: the party
    if (rise(11)) this.regroup();                      // R3: regroup on me
    // The party card: the D-pad moves between buttons, A presses.
    if (this.panel?.isOpen()) {
      const els = [...this.panel.el.querySelectorAll("button:not([disabled]), input")];
      const at = els.indexOf(document.activeElement);
      if (rise(13) || rise(15)) els[(at + 1) % els.length]?.focus();
      if (rise(12) || rise(14)) els[(at - 1 + els.length) % els.length]?.focus();
      if (rise(0) && at >= 0 && els[at].tagName === "BUTTON") els[at].click();
      if (rise(1)) this.panel.close();
      return;
    }
    // The guide flicks the right stick to call.
    if (this.run?.guide && !this.run.done) {
      const r = padCall(p.axes, this.padArmed);
      this.padArmed = r.armed;
      if (r.call) this.sendCall(r.call);
    }
  }

  // ---------------------------------------------------------- 3D
  draw(R, labelText) {
    const g = this.game, P = this.party, net = g.net, t = g.time;
    if (P?.active && net?.players) {
      const me = g.pos?.() || g.boat;
      const now = (net.serverNow ?? Date.now()) - DELAY_MS;
      for (const m of P.others) {
        const p = net.players.get(m.id);
        const pose = p && poseAt(p.samples || [], now);
        if (!pose) continue;
        const c = m.colour, y = pose.y ?? 0;
        // A slow ring on the water and a pennant diamond above: party, not stranger.
        for (let k = 0; k < 10; k++) {
          const a = k / 10 * Math.PI * 2 + t * 0.8;
          R.points.push(pose.x + Math.cos(a) * 2.7, y + 0.25, pose.z + Math.sin(a) * 2.7, 10, 0.4, c[0], c[1], c[2], 0.95, POINT_SOFT);
        }
        R.points.push(pose.x, y + 4.3 + Math.sin(t * 2) * 0.15, pose.z, 18, 0.55, c[0], c[1], c[2], 1, 0);
        R.points.push(pose.x, y + 4.3 + Math.sin(t * 2) * 0.15, pose.z, 9, 0.25, 1, 1, 1, 0.9, 0);
        const d = me ? Math.hypot(pose.x - me.x, pose.z - me.z) : 0;
        if (d > 240) {   // the usual name tag is gone this far out: keep the friend findable
          R.labels.push(pose.x, y + 6, pose.z, 15, 0.6 + c[0] * 0.4, 0.6 + c[1] * 0.4, 0.6 + c[2] * 0.4, 1);
          labelText.push(`${m.name} · ${dist(d)}`.replace(/[^\x20-\x7e]/g, "?"));
        }
      }
    }
    const r = this.regroupAt;
    if (r) {
      let y = g.boat?.y ?? 0;
      try { if (g.world) { const wl = waterAt(g.world, r.x, r.z); y = Number.isNaN(wl) ? heightAt(g.world, r.x, r.z) : wl; } } catch { /* keep the boat's height */ }
      const c = r.colour, pulse = 0.6 + 0.4 * Math.sin(t * 4);
      for (let k = 0; k < 30; k++) R.points.push(r.x, y + k * 1.5, r.z, 30 - k * 0.6, 1.8 - k * 0.04, c[0], c[1], c[2], (1 - k / 34) * pulse, POINT_SOFT);
      for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2 + t; R.points.push(r.x + Math.cos(a) * 4, y + 0.3, r.z + Math.sin(a) * 4, 12, 0.5, c[0], c[1], c[2], 0.9, POINT_SOFT); }
      R.lights.push(r.x, y + 6, r.z, 40, c[0], c[1], c[2], 2.5 * pulse, 2, 0, 0, 0);
      R.labels.push(r.x, y + 42, r.z, 16, 1, 0.92, 0.6, 1);
      labelText.push(`Regroup: ${r.who}`.replace(/[^\x20-\x7e]/g, "?"));
    }
    // The planned run's start buoy, for the whole party.
    const plan = P?.plan || (this.run && !this.run.started ? { course: this.run.course.id } : null);
    const c = plan && this.course(plan.course);
    if (c) {
      const gt = c.gates[0];
      for (let k = 0; k < 10; k++) R.points.push(gt.x, gt.y + 3 + k * 1.6, gt.z, 14 - k, 0.6, 0.35, 1, 0.5, 0.8 - k * 0.07, POINT_SOFT);
    }
  }

  // panels.js MapPanel.draw(): the party in their colours, the beacon, the start.
  drawMap(ctx, k) {
    const g = this.game, P = this.party, net = g.net;
    if (!P?.active) return;
    ctx.save();
    ctx.font = "bold 18px system-ui, sans-serif"; ctx.textAlign = "center";
    for (const m of P.others) {
      const s = net?.players?.get(m.id)?.samples?.at?.(-1);
      if (!s) continue;
      const x = s.x * k, y = s.z * k;
      ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fillStyle = hex(m.colour); ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = "#fff"; ctx.stroke();
      ctx.lineWidth = 4; ctx.strokeStyle = "#000a"; ctx.fillStyle = "#fff";
      ctx.strokeText(m.name, x, y - 16); ctx.fillText(m.name, x, y - 16);
    }
    const r = this.regroupAt;
    if (r) {
      const rr = 14 + ((g.time * 20) % 18);
      ctx.beginPath(); ctx.arc(r.x * k, r.z * k, rr, 0, Math.PI * 2); ctx.lineWidth = 4; ctx.strokeStyle = "#ffd166"; ctx.stroke();
      ctx.fillStyle = "#ffd166"; ctx.fillText("Regroup", r.x * k, r.z * k + 34);
    }
    const plan = P.plan || (this.run ? { course: this.run.course.id } : null), c = plan && this.course(plan.course);
    if (c) { const gt = c.gates[0]; ctx.beginPath(); ctx.arc(gt.x * k, gt.z * k, 12, 0, Math.PI * 2); ctx.lineWidth = 4; ctx.strokeStyle = "#5be37d"; ctx.stroke(); }
    ctx.restore();
  }

  // ---------------------------------------------------------- sound
  whistle(freqs) {
    const a = this.game.audio;
    try { if (a?._ok?.()) { const t = a.ctx.currentTime; freqs.forEach((f, i) => a._tone(t + i * 0.13, f, 0.16, 0.06)); } } catch { /* ignore */ }
  }
  callSound(call, own = false) {
    this.whistle(call === "stop" ? [1760, 1320] : call === "eddy" ? [1320, 1760, 1320] : call === "left" ? [1568, 1760] : [1760, 1568]);
    if (!own && (call === "left" || call === "right")) try { this.game.audio?.call?.(call, 0.35); } catch { /* the guide's voice */ }
  }

  // ---------------------------------------------------------- HUD
  buildUi() {
    const g = this.game, root = g.uiRoot;
    if (!document.getElementById("coop-css")) {
      const st = document.createElement("style"); st.id = "coop-css"; st.textContent = COOP_CSS; document.head.appendChild(st);
    }
    // The party button sits with the map and journal.
    const right = root.querySelector(".hud-right"), mapBtn = root.querySelector("#h-map");
    const btn = document.createElement("button");
    btn.className = "iconbtn coop-btn"; btn.id = "h-party"; btn.setAttribute("aria-label", "Party (G)"); btn.title = "Paddle together (G)";
    btn.innerHTML = `${svg("party")}<b class="coop-count"></b>`;
    btn.onclick = () => g.hud?.action?.("party");
    if (right) right.insertBefore(btn, mapBtn || null); else root.appendChild(btn);
    this.btn = btn;
    root.insertAdjacentHTML("beforeend", `
      <div class="coop-strip" id="coop-strip"></div>
      <div class="coop-callpop" id="coop-callpop" role="status" aria-live="assertive"></div>
      <div class="coop-calls" id="coop-calls" aria-label="Guide's calls">
        ${CALLS.map((c) => `<button class="coop-callbtn" data-call="${c}" aria-label="Call ${CALL_WORDS[c].replace("!", "")}">${svg(c)}<span>${CALL_WORDS[c].replace("!", "")}</span><kbd>${Object.keys(CALL_KEYS).find((k) => CALL_KEYS[k] === c).slice(3)}</kbd></button>`).join("")}
      </div>
      <div class="coop-result" id="coop-result"></div>`);
    this.strip = document.getElementById("coop-strip");
    this.callEl = document.getElementById("coop-callpop");
    this.callsEl = document.getElementById("coop-calls");
    this.resultEl = document.getElementById("coop-result");
    this.laneEl = root.querySelector("#h-lane");
    this.callsEl.querySelectorAll("[data-call]").forEach((b) => b.addEventListener("pointerdown", (e) => { e.preventDefault(); this.sendCall(b.dataset.call); }));
    this.callsEl.querySelectorAll("[data-call]").forEach((b) => b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.sendCall(b.dataset.call); } }));
    this.panel = new PartyPanel(this, root);
    g.hud?.register?.("party", this.panel);
    addEventListener("keydown", (e) => this.key(e));
  }

  key(e) {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    const g = this.game;
    if (e.code === "KeyG") { e.preventDefault(); g.hud?.action?.("party"); return; }
    if (g.hud?.anyOpen?.() && !this.panel?.isOpen()) return;
    if (e.code === "KeyY") { e.preventDefault(); this.regroup(); return; }
    const call = CALL_KEYS[e.code];
    if (call && this.run?.guide && !this.run.done) { e.preventDefault(); this.sendCall(call); }
  }

  popCall(call, who, colour, own = false) {
    const el = this.callEl;
    if (!el) return;
    el.innerHTML = `<div class="coop-calltile c-${call}">${svg(call)}</div><b>${CALL_WORDS[call]}</b><span>${own ? "You call it" : esc(who || "Your guide")}</span>`;
    el.style.setProperty("--who", colour ? hex(colour) : "#ffd166");
    el.className = `coop-callpop on${own ? " own" : ""}`;
    clearTimeout(this.callTimer);
    this.callTimer = setTimeout(() => el.classList.remove("on"), own ? 1000 : 2600);
  }

  updateHud() {
    const g = this.game, P = this.party;
    if (!this.strip) return;
    const me = g.pos?.() || g.boat, net = g.net;
    // The button's count: party size.
    const n = P?.active ? P.members.length : 0;
    const cnt = this.btn.querySelector(".coop-count");
    const ct = n > 1 ? String(n) : "";
    if (cnt.textContent !== ct) cnt.textContent = ct;
    this.btn.classList.toggle("live", !!P?.active);
    // The strip: party chips, the regroup arrow, the run.
    const chips = [];
    if (P?.active) for (const m of P.others) {
      const s = net?.players?.get(m.id)?.samples?.at?.(-1);
      const d = s && me ? Math.hypot(s.x - me.x, s.z - me.z) : null;
      const where = P.fires.get(m.id) ? "fire" : (net?.players?.get(m.id)?.boat === "walker" ? "walker" : "boat");
      chips.push(`<button class="coop-chip" data-open title="${esc(m.name)}"><i style="background:${hex(m.colour)}"></i>${P.leader === m.id ? svg("crown", "coop-crown") : ""}<span>${esc(m.name)}</span>${svg(where, "coop-where")}<em>${d == null ? "" : dist(d)}</em></button>`);
    }
    const r = this.regroupAt;
    if (r && me && g.kit?.cam) {
      const a = screenBearing(g.kit.cam, r.x, r.z), d = Math.hypot(r.x - me.x, r.z - me.z);
      chips.push(`<button class="coop-chip coop-regroup" data-clear><svg viewBox="0 0 24 24" class="coop-arrow" style="transform:rotate(${a.toFixed(2)}rad)"><path d="M12 3l6 14-6-3-6 3z"/></svg><span>Regroup: ${esc(r.who)}</span><em>${dist(d)}</em></button>`);
    }
    const run = this.run;
    if (run && !run.done) {
      const now = this.serverNow();
      const t = run.started ? `${run.next - 1}/${run.course.gates.length - 1} gates · ${fmt((now - run.at) / 1000)}` : `starts in ${Math.max(0, Math.ceil((run.at - now) / 1000))} s`;
      chips.push(`<div class="coop-chip coop-run">${svg(run.guide ? "guide" : "paddler")}<span>${esc(run.course.name)} · ${run.guide ? "you guide" : "listen for calls"}</span><em>${t}</em></div>`);
    } else if (run?.done || this.partial) {
      const left = this.partial ? this.partial.results.length : 0;
      chips.push(`<div class="coop-chip coop-run">${svg("paddler")}<span>Home. Waiting for the others${left ? ` (${left} in)` : ""}…</span></div>`);
    } else if (P?.plan) {
      const c = this.course(P.plan.course), ready = P.plan.ready.includes(P.me);
      chips.push(`<button class="coop-chip coop-run" data-open>${svg("guide")}<span>${esc(c?.name || "A run")}: ${ready ? "ready, waiting for the crew" : "are you ready? Open the party"}</span></button>`);
    }
    const html = chips.join("");
    if (html !== this.stripHtml) {
      this.stripHtml = html;
      this.strip.innerHTML = html;
      this.strip.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => g.hud?.action?.("party")));
      this.strip.querySelectorAll("[data-clear]").forEach((b) => (b.onclick = () => { this.regroupAt = null; this.changed(); }));
    }
    this.strip.hidden = !!g.hud?.anyOpen?.();   // under a card the chips would sit on top of it
    // Guide's call buttons, and the paddler's dimmed lane.
    const guiding = !!(run && run.guide && !run.done);
    this.callsEl.classList.toggle("on", guiding);
    this.laneEl?.classList.toggle("coop-listen", !!(run && !run.guide && !run.done && run.started));
  }

  showResult(e, c) {
    const el = this.resultEl;
    if (!el) return;
    const P = this.party, team = teamResult(e.results, c);
    const rows = e.results.map((r) => {
      const m = P?.member(r.id), col = m ? hex(m.colour) : "#cfd8dc", guide = r.id === e.guide;
      return `<div class="coop-row"><i style="background:${col}"></i>${svg(guide ? "guide" : "paddler", "coop-role")}<b>${esc(r.id === P?.me ? "You" : r.name)}</b><span>${fin(r.ms) ? fmt(r.ms / 1000) : "dropped out"}</span><span class="small">${r.swims ? `${r.swims} swim${r.swims > 1 ? "s" : ""}` : "dry"}${!guide && e.calls ? ` · followed ${r.followed}/${e.calls}` : ""}</span></div>`;
    }).join("");
    const head = team.medal ? medalArt(team.medal, 72) : svg("party", "coop-bigicon");
    const line = team.all ? `Team time ${fmt(team.ms / 1000)}${team.medal ? ` · ${team.medal}` : ""}${team.together ? " · home together" : ""}` : "Not everyone made it down.";
    el.innerHTML = `<div class="card coop-resultcard">${head}<div class="kicker">Co-op descent${e.local ? " · relay lost, your time only" : ""}</div><h2>${esc(c?.name || "The run")}</h2><p><b>${line}</b></p>
      <div class="coop-rows">${rows}</div>${e.calls ? `<p class="small">The guide made ${e.calls} call${e.calls > 1 ? "s" : ""}.</p>` : ""}
      <div class="row"><button class="btn" id="coop-result-ok">Back to the river</button></div></div>`;
    el.classList.add("on");
    if (team.medal) this.game.juice?.celebrate?.(team.medal); else this.game.audio?.play?.("rank");
    const ok = el.querySelector("#coop-result-ok");
    ok.onclick = () => el.classList.remove("on");
    clearTimeout(this.resultTimer);
    this.resultTimer = setTimeout(() => el.classList.remove("on"), 20_000);
  }
}

// The party card: start or join a party, share it, see who's in it, regroup,
// and plan a co-op descent at a race start.
class PartyPanel {
  constructor(coop, root) {
    this.coop = coop; this.game = coop.game;
    this.el = document.createElement("div");
    this.el.className = "panel coop-panel";
    this.el.addEventListener("pointerdown", (e) => { if (e.target === this.el) this.close(); });
    root.appendChild(this.el);
    this.guide = null; this.courseId = null;
  }
  isOpen() { return this.el.classList.contains("open"); }
  open() { this.render(); this.el.classList.add("open"); this.game.paused = true; this.el.querySelector("[autofocus], .btn, .tile")?.focus(); }
  close() { this.el.classList.remove("open"); this.game.paused = false; this.game.canvas?.focus?.(); }
  update(dt) { this.coop.frame(dt); }

  // quiet: a periodic refresh (distances); skipped while typing a code.
  render(quiet = false) {
    if (quiet && this.el.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;
    const C = this.coop, P = C.party, g = this.game, net = g.net;
    const focusId = document.activeElement && this.el.contains(document.activeElement) ? (document.activeElement.id || document.activeElement.dataset?.key) : null;
    let body;
    if (!P || !net?.urls) {
      body = `<p>Parties need the river relay, and this game is playing offline. Everything else works as normal.</p>`;
    } else if (!net.online) {
      body = `<p>${svg("party", "coop-inline")} The river relay isn't answering right now. Solo play carries on as normal${P.code ? `, and you'll rejoin party <b>${esc(P.code)}</b> when it's back` : ""}.</p>`;
    } else if (!P.active) {
      body = `<p class="small">Paddle with friends: they see your boat marked in your colour, can regroup on the leader, run a stretch together on the guide's calls, and share a fire.</p>
        <div class="coop-start">
          <button class="tile coop-tile" id="cp-create" data-key="create">${svg("party", "coop-tileicon")}<b>Start a party</b><span class="small">Get a code to share</span></button>
          <div class="tile coop-tile coop-join">${svg("link", "coop-tileicon")}<b>Join a party</b>
            <input id="cp-code" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="16" placeholder="HERON-482" aria-label="Party code" value="${esc(P.want || "")}">
            <button class="btn" id="cp-join">Join</button></div>
        </div>${P.want ? `<p class="small">Joining ${esc(P.want)}…</p>` : ""}`;
    } else {
      const me = g.pos?.() || g.boat;
      const link = shareLink(globalThis.location?.href || "", P.code);
      const tiles = P.members.map((m) => {
        const s = m.id === P.me ? me : net.players.get(m.id)?.samples?.at?.(-1);
        const d = m.id === P.me || !s || !me ? null : Math.hypot(s.x - me.x, s.z - me.z);
        const at = P.fires.get(m.id) || (m.id === P.me && C.fireCamp() ? { camp: C.fireCamp().id } : null);
        const camp = at && g.places?.camps?.find((c) => c.id === at.camp);
        return `<div class="tile coop-member${m.id === P.me ? " me" : ""}"><span class="coop-swatch" style="background:${hex(m.colour)}">${P.leader === m.id ? svg("crown") : ""}</span><b>${esc(m.id === P.me ? `${m.name} (you)` : m.name)}</b><span class="small">${camp ? `by the fire at ${esc(camp.name)}` : d == null ? (P.leader === m.id ? "leader" : "") : dist(d) + " away"}</span></div>`;
      }).join("");
      body = `<div class="coop-code"><div><span class="small">Party code</span><b>${esc(P.code)}</b></div>
          <button class="btn ghost" id="cp-copy" data-key="copy">${svg("link")} Copy link</button>${typeof navigator !== "undefined" && navigator.share ? `<button class="btn ghost" id="cp-share" data-key="share">Share</button>` : ""}</div>
        <p class="small coop-linkline">${link ? esc(link) : ""}</p>
        <div class="tiles coop-members">${tiles}</div>
        <div class="row coop-actions">${P.isLeader ? `<button class="btn" id="cp-regroup" data-key="regroup" ${P.others.length ? "" : "disabled"}>${svg("regroup")} Regroup on me <kbd>Y</kbd></button>` : `<span class="small">${svg("crown", "coop-inline")} ${esc(P.member(P.leader)?.name || "The leader")} leads. Follow their regroup beacon.</span>`}
          <button class="btn ghost" id="cp-leave" data-key="leave">Leave party</button></div>
        <h3>${svg("guide", "coop-inline")} Run a stretch together</h3>${this.runHtml()}`;
    }
    this.el.innerHTML = `<div class="card coop-card"><button class="btn ghost close" data-x>Close</button><h2>${svg("party", "coop-h2icon")} Paddle together</h2>${body}
      ${g.input?.touch ? `<p class="small coop-keys">The party button opens this card. In a co-op run the guide gets four call buttons on the right.</p>` : `<p class="small coop-keys"><kbd>G</kbd> party · <kbd>Y</kbd> regroup · guide's calls <kbd>Z</kbd> <kbd>X</kbd> <kbd>V</kbd> <kbd>Q</kbd> · pad: L3 party, R3 regroup, flick the right stick to call</p>`}</div>`;
    this.wire();
    if (focusId) (this.el.querySelector(`#${globalThis.CSS?.escape ? globalThis.CSS.escape(focusId) : focusId}`) || this.el.querySelector(`[data-key="${focusId}"]`))?.focus?.();
  }

  runHtml() {
    const C = this.coop, P = C.party, g = this.game;
    if (C.run && !C.run.done) return `<p>Under way: <b>${esc(C.run.course.name)}</b>. ${C.run.guide ? "You guide." : "Listen for your guide."}</p>${P.isLeader || C.run.guide ? `<button class="btn ghost" id="cp-cancel" data-key="cancel">Call it off</button>` : ""}`;
    if (P.plan) {
      const c = C.course(P.plan.course), gname = P.plan.guide === P.me ? "You" : P.member(P.plan.guide)?.name || "Someone";
      const ready = P.plan.ready.includes(P.me);
      const waiting = P.members.filter((m) => !P.plan.ready.includes(m.id)).map((m) => (m.id === P.me ? "you" : m.name));
      const role = P.plan.guide === P.me ? "guide" : "paddler";
      return `<div class="coop-plan">${svg(role, "coop-tileicon")}<div><b>${esc(c?.name || "A stretch")}</b><br><span class="small">${esc(gname)} ${gname === "You" ? "guide" : "guides"}; everyone else paddles on the calls. ${waiting.length ? `Waiting for ${esc(waiting.join(", "))}.` : "Starting…"}</span></div></div>
        <div class="row">${ready ? `<span class="small">You're ready as ${role}.</span>` : `<button class="btn" id="cp-ready" data-key="ready" autofocus>I'm ready to ${role === "guide" ? "guide" : "paddle"}</button>`}${P.isLeader ? `<button class="btn ghost" id="cp-cancel" data-key="cancel">Call it off</button>` : ""}</div>`;
    }
    if (!P.others.length) return `<p class="small">Once a friend joins, the leader can start a co-op descent at any race start buoy.</p>`;
    if (!P.isLeader) return `<p class="small">${esc(P.member(P.leader)?.name || "The leader")} picks a stretch at a race start buoy and who guides.</p>`;
    const me = g.boat, courses = (g.races?.courses || []).map((c) => ({ c, d: Math.hypot(c.gates[0].x - me.x, c.gates[0].z - me.z) })).sort((a, b) => a.d - b.d);
    const near = courses.filter((x) => x.d < START_RANGE);
    if (!near.length) return `<p class="small">Paddle to a race start buoy (the green ones; nearest: ${esc(courses[0]?.c.name || "none")}, ${courses[0] ? dist(courses[0].d) : ""}) to run that stretch together.</p>`;
    if (!near.some((x) => x.c.id === this.courseId)) this.courseId = near[0].c.id;
    if (!P.members.some((m) => m.id === this.guide)) this.guide = P.me;
    const cTiles = near.map(({ c }) => `<button class="tile coop-tile${c.id === this.courseId ? " sel" : ""}" data-course="${c.id}" data-key="c-${c.id}"><b>${esc(c.name)}</b><span class="small">${dist(c.length)}</span></button>`).join("");
    const gTiles = P.members.map((m) => `<button class="tile coop-tile${m.id === this.guide ? " sel" : ""}" data-guide="${m.id}" data-key="g-${m.id}">${svg("guide", "coop-tileicon")}<b>${esc(m.id === P.me ? "I guide" : `${m.name} guides`)}</b></button>`).join("");
    const far = P.others.map((m) => { const s = g.net?.players?.get(m.id)?.samples?.at?.(-1), c = C.course(this.courseId); return s && c ? { m, d: Math.hypot(s.x - c.gates[0].x, s.z - c.gates[0].z) } : null; }).filter((x) => x && x.d > START_RANGE);
    return `<div class="tiles coop-choose">${cTiles}</div><p class="small">Who guides? The guide sees the rapid calls and calls the line; the others paddle on those calls.</p><div class="tiles coop-choose">${gTiles}</div>
      ${far.length ? `<p class="small">${esc(far.map((x) => `${x.m.name} is ${dist(x.d)} from the start`).join("; "))}. Regroup first?</p>` : ""}
      <div class="row"><button class="btn" id="cp-plan" data-key="plan">Plan the run</button></div>`;
  }

  wire() {
    const C = this.coop, P = C.party, g = this.game, $ = (id) => this.el.querySelector("#" + id);
    this.el.querySelector("[data-x]").onclick = () => this.close();
    const on = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
    on("cp-create", () => { P.create(); });
    const join = () => { const v = $("cp-code")?.value || ""; if (P.join(v)) g.hud?.toast?.(`Looking for party ${normaliseCode(v)}…`); else this.render(); };
    on("cp-join", join);
    const input = $("cp-code");
    if (input) input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") join(); if (e.key === "Escape") this.close(); });
    on("cp-copy", async () => {
      const link = shareLink(globalThis.location?.href || "", P.code);
      let ok = false;
      try { await navigator.clipboard.writeText(link); ok = true; } catch { /* no clipboard */ }
      g.hud?.toast?.(ok ? "Link copied. Send it to a friend." : `The code is ${P.code}. Friends type it in their party card.`, 4);
    });
    on("cp-share", () => { try { navigator.share({ title: "Paddle with me", text: `Join my party on Forward Two: ${P.code}`, url: shareLink(globalThis.location?.href || "", P.code) }).catch(() => {}); } catch { /* ignore */ } });
    on("cp-regroup", () => { C.regroup(); });
    on("cp-leave", () => {
      P.leave(); C.endRun();
      try { const u = new URL(globalThis.location.href); if (u.searchParams.has("party")) { u.searchParams.delete("party"); globalThis.history.replaceState(globalThis.history.state, "", u); } } catch { /* not in a browser */ }
      this.render();
    });
    on("cp-ready", () => { P.ready(); });
    on("cp-cancel", () => { P.cancel(); });
    on("cp-plan", () => { if (P.planRun(this.courseId, this.guide)) g.hud?.toast?.("Run planned. Waiting for the crew to say they're ready."); });
    this.el.querySelectorAll("[data-course]").forEach((b) => (b.onclick = () => { this.courseId = b.dataset.course; this.render(); }));
    this.el.querySelectorAll("[data-guide]").forEach((b) => (b.onclick = () => { this.guide = Number(b.dataset.guide); this.render(); }));
  }
}

const COOP_CSS = `
.coop-btn { position: relative; }
.coop-btn.live { border-color: #5be37d88; color: #9be7c4; }
.coop-count { position: absolute; right: -4px; top: -4px; min-width: 18px; height: 18px; border-radius: 9px; background: #5be37d; color: #04210f; font: 800 11px/18px var(--font); text-align: center; padding: 0 4px; }
.coop-count:empty { display: none; }
.coop-strip { position: absolute; left: max(12px, env(safe-area-inset-left)); top: calc(max(12px, env(safe-area-inset-top)) + 168px); display: grid; gap: 6px; justify-items: start; max-width: min(320px, 56vw); }
/* On an expedition its day chip and NEXT line sit here (and the meal chip below them): the strip goes under both. */
body.exp-on .coop-strip { top: calc(max(12px, env(safe-area-inset-top)) + 262px); }
.coop-strip[hidden] { display: none; }
.coop-chip { display: flex; align-items: center; gap: 6px; background: var(--panel); border: 1px solid var(--line); color: var(--ink); border-radius: 999px; padding: 4px 12px 4px 6px; font: 600 13px var(--font); cursor: pointer; max-width: 100%; text-align: left; }
.coop-chip > i { width: 14px; height: 14px; border-radius: 50%; border: 2px solid #fff; flex: none; }
.coop-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.coop-chip em { font-style: normal; font-weight: 400; color: var(--ink-dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
.coop-chip svg { width: 16px; height: 16px; flex: none; }
.coop-crown { color: #ffd166; }
.coop-where { opacity: .75; }
.coop-regroup { border-color: #ffd16699; }
.coop-arrow { width: 20px !important; height: 20px !important; fill: #ffd166; stroke: none; transition: transform .2s linear; }
.coop-run { border-color: #5be37d77; cursor: default; }
button.coop-run { cursor: pointer; }
.coop-callpop { position: absolute; left: 50%; top: calc(max(12px, env(safe-area-inset-top)) + 70px); transform: translate(-50%, -10px) scale(.9); opacity: 0; transition: .18s; display: grid; justify-items: center; gap: 2px; text-align: center; pointer-events: none; text-shadow: 0 3px 12px #000b; }
.coop-callpop.on { opacity: 1; transform: translate(-50%, 0) scale(1); }
.coop-callpop.own { transform: translate(-50%, -10px) scale(.7); }
.coop-callpop.own.on { transform: translate(-50%, 0) scale(.75); }
.coop-callpop b { font-size: clamp(28px, 6vw, 46px); font-weight: 900; }
.coop-callpop span { font-size: 14px; color: var(--ink-dim); }
.coop-calltile { width: 92px; height: 92px; border-radius: 22px; display: grid; place-items: center; background: var(--panel-solid); border: 4px solid var(--who, #ffd166); box-shadow: 0 8px 30px #0009; }
.coop-calltile svg { width: 60px; height: 60px; stroke-width: 2.4; }
.coop-calltile.c-left { color: var(--left); } .coop-calltile.c-right { color: var(--right); }
.coop-calltile.c-eddy { color: #9be7c4; } .coop-calltile.c-stop { color: var(--back); }
.coop-callpop.followed .coop-calltile { box-shadow: 0 0 0 6px #5be37d88, 0 8px 30px #0009; }
.coop-calls { position: absolute; right: max(12px, env(safe-area-inset-right)); top: 34%; display: none; grid-template-columns: 1fr 1fr; gap: 8px; }
.coop-calls.on { display: grid; }
.coop-callbtn { width: 78px; height: 78px; border-radius: 18px; border: 2px solid var(--line); background: rgba(10,22,30,.72); color: var(--ink); display: grid; place-items: center; align-content: center; gap: 0; font: 700 12px var(--font); position: relative; touch-action: none; cursor: pointer; }
.coop-callbtn svg { width: 30px; height: 30px; }
.coop-callbtn[data-call=left] { border-color: var(--left); color: var(--left); } .coop-callbtn[data-call=right] { border-color: var(--right); color: var(--right); }
.coop-callbtn[data-call=eddy] { border-color: #9be7c4; color: #9be7c4; } .coop-callbtn[data-call=stop] { border-color: var(--back); color: var(--back); }
.coop-callbtn:active { transform: scale(.94); background: rgba(255,255,255,.2); }
.coop-callbtn kbd { position: absolute; top: 4px; right: 6px; font: 600 10px var(--font); opacity: .7; }
#ui:has(.pad.on) .coop-callbtn kbd { display: none; }
.lane.coop-listen { opacity: .32 !important; }
.coop-result { position: absolute; inset: 0; display: none; align-items: center; justify-content: center; padding: 16px; background: rgba(3,10,14,.45); }
.coop-result.on { display: flex; }
.coop-resultcard { width: min(480px, 100%); text-align: center; }
.coop-resultcard .kicker { color: var(--accent-2); font-size: 11px; font-weight: 800; letter-spacing: .18em; text-transform: uppercase; }
.coop-resultcard h2 { margin: 4px 0; }
.coop-resultcard .row { justify-content: center; }
.coop-rows { display: grid; gap: 6px; margin: 10px 0; text-align: left; }
.coop-row { display: grid; grid-template-columns: 14px 20px 1fr auto; align-items: center; gap: 8px; background: #ffffff0a; border-radius: 10px; padding: 6px 10px; }
.coop-row > i { width: 14px; height: 14px; border-radius: 50%; border: 2px solid #fff; }
.coop-row .small { grid-column: 3 / 5; margin-top: -4px; }
.coop-role { width: 18px; height: 18px; }
.coop-bigicon { width: 56px; height: 56px; color: #9be7c4; }
.coop-cardicon { width: 56px; height: 56px; justify-self: center; color: #9be7c4; }
.coop-h2icon { width: 26px; height: 26px; vertical-align: -5px; color: #9be7c4; }
.coop-inline { width: 18px; height: 18px; vertical-align: -4px; }
.coop-tileicon { width: 40px; height: 40px; display: block; margin: 4px auto 6px; color: #9be7c4; }
.coop-start { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.coop-join { display: grid; gap: 8px; justify-items: center; cursor: default; }
.coop-join input { width: 100%; max-width: 220px; font: 700 18px var(--font); letter-spacing: .06em; text-align: center; padding: 10px; border-radius: 10px; border: 1px solid var(--line); background: #0006; color: var(--ink); text-transform: uppercase; }
.coop-code { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; background: #ffffff0a; border: 1px dashed #9be7c466; border-radius: 14px; padding: 10px 14px; }
.coop-code > div { flex: 1; min-width: 150px; }
.coop-code b { display: block; font-size: 30px; letter-spacing: .08em; color: #9be7c4; }
.coop-code .btn svg { width: 18px; height: 18px; vertical-align: -4px; }
.coop-linkline { word-break: break-all; opacity: .7; margin: 6px 2px; user-select: text; -webkit-user-select: text; }
.coop-members { margin-top: 8px; }
.coop-member { cursor: default; }
.coop-member.me { border-color: #9be7c466; }
.coop-swatch { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; margin: 2px auto 6px; border: 3px solid #fff; color: #222; }
.coop-swatch svg { width: 22px; height: 22px; fill: #ffd166; stroke: #6b4a00; }
.coop-actions { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-top: 10px; }
.coop-actions .btn svg { width: 18px; height: 18px; vertical-align: -4px; }
.coop-plan { display: flex; align-items: center; gap: 10px; background: #ffffff0a; border-radius: 12px; padding: 8px 12px; margin-bottom: 8px; }
.coop-plan .coop-tileicon { margin: 0; }
.coop-choose { margin-bottom: 6px; }
.coop-keys { margin-top: 14px; opacity: .75; }
.coop-fire { margin-top: 12px; border-top: 1px solid var(--line); padding-top: 4px; }
.coop-fire h3 svg { width: 18px; height: 18px; vertical-align: -3px; color: #ffb366; }
.coop-seat { background: #ffffff08; border-radius: 12px; padding: 8px 10px; margin-bottom: 8px; display: grid; gap: 6px; }
.coop-who { display: flex; align-items: center; gap: 8px; }
.coop-who > i { width: 14px; height: 14px; border-radius: 50%; border: 2px solid #fff; }
.coop-givehead svg { width: 16px; height: 16px; vertical-align: -3px; }
.coop-gives { display: flex; gap: 6px; flex-wrap: wrap; }
.coop-give { padding: 4px 8px; min-width: 72px; }
.coop-give.sent { opacity: .4; }
.coop-give span { display: block; }
@media (max-width: 560px) {
  .coop-strip { top: calc(max(12px, env(safe-area-inset-top)) + 166px); max-width: 60vw; }
  .coop-chip { font-size: 12px; padding: 3px 10px 3px 5px; }
  .coop-start { grid-template-columns: 1fr; }
  .coop-calls { top: 30%; }
  .coop-callpop { top: 31%; }
  .coop-callbtn { width: 66px; height: 66px; }
  .coop-code b { font-size: 24px; }
  .hud-right { gap: 6px; }
  /* One more button in the top bar: keep the place name on one line and the online chip short. */
  .hud-right .online-chip { white-space: nowrap; max-width: 72px; overflow: hidden; text-overflow: ellipsis; }
  .where-main { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 44vw; }
}
@media (max-height: 500px) {
  .coop-strip, body.exp-on .coop-strip { top: calc(max(12px, env(safe-area-inset-top)) + 64px); left: auto; right: max(12px, env(safe-area-inset-right)); justify-items: end; }
  .coop-calls { top: 22%; }
  .coop-callbtn { width: 58px; height: 58px; }
}
@media (prefers-reduced-motion: reduce) { .coop-callpop, .coop-arrow { transition: none; } }
`;
