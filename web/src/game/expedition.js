// Source to sea: a multi-day expedition down the Long Water, from Tarn Hut to
// Saltmouth and the sea, camping every night. The rules are pure, in
// game/expedition-rules.js; the cards and the HUD are in ui/expedition-ui.js.
// This file watches the boat and the clock, draws the notice at Tarn Hut and
// any fire you light on a bank, and keeps the run in the save.
//
// Hooks in shared code (each one line, marked "expedition"):
// - game.js: created after Ashore; in the tick and draw lists; restAt() calls
//   onRest(camp, toMorning); shuttleTo() calls onShuttle().
// - save.js: `expedition` in normalizeSave's object list, apply() and data().
// - walker.js: tick() lets promptWalker(spot) own the prompt; interact() asks interact().
// - hud.js: action("interact") asks interactBoat() (land on a bank) before boat fishing.
// - journal.js: two FEATS (expedition, expedition-gold).
// - ui/panels.js: the journal shows journalHtml().
import { heightAt, waterAt } from "../world/terrain.js";
import { POINT_SOFT } from "../render/bridge.js";
import { BOATS } from "../sim/boat.js";
import {
  cleanExpedition, emptyExpedition, newRun, hoursBetween, drain, condition, weakSpec, eat, ateMeal, closeStage, lateCamp,
  finishLog, betterThan, routeStops, nextLine, packItem, RATIONS, PACK_MAX, MIN_RANK, START_CAMP, SEA_F, AUTO_EAT, EVENING_REST, ROUGH_NIGHT,
} from "./expedition-rules.js";

const NOTICE_REACH = 2.6, FIRE_REACH = 2.8, BOAT_REACH = 3.2;   // a landing puts you 3 m or more from the boat, so "Light a fire" comes first

export class Expedition {
  constructor(game) {
    this.game = game;
    this.state = emptyExpedition();
    const w = game.world;
    this.river = w?.rivers?.find((r) => r.id === "long") || null;
    this.length = this.river?.length || 1;
    this.stops = this.river && game.places ? routeStops(this.river, game.places.camps) : [];
    this.names = Object.fromEntries((game.places?.camps || []).map((c) => [c.id, c.name]));
    this.fire = null;          // a fire you lit on a bank: {x, y, z, camp}
    this.landAt = null;        // where the boat can land for a wild camp
    this.seen = null;          // counters the run watches (flips, fish, meals)
    this.lastClock = game.clock;
    this.prevRapid = null;
    this.ui = null;
    if (typeof document !== "undefined" && game.uiRoot) import("../ui/expedition-ui.js").then((m) => { this.ui = new m.ExpeditionUi(this); }).catch((e) => console.warn("expedition ui", e));
  }

  // --- save ----------------------------------------------------------------
  restore(d) {
    this.state = cleanExpedition(d); this.seen = null; this.lastClock = NaN;   // NaN: no time passes on the first tick
    // A pack left half-made when the page closed (the briefing was open):
    // give it all back, as closing the card would have.
    const draft = this.state.draft; delete this.state.draft;
    if (Array.isArray(draft)) for (const p of draft.slice(0, PACK_MAX)) this.refund(p);
  }
  data() {
    const d = { ...this.state }; delete d.draft;
    const draft = this.ui?.brief?.draft;   // packed but not set off: saved so it can be refunded
    if (Array.isArray(draft) && draft.length) d.draft = draft.map((p) => ({ ...p }));
    return d;
  }
  // One pack item back where it came from (oatcakes: their pay).
  refund(p) {
    const g = this.game, A = g.ashore;
    if (!p || typeof p !== "object") return;
    if (p.k === "oatcakes" && g.journal && Number.isFinite(g.journal.pay)) g.journal.pay += RATIONS.oatcakes.price;
    else if (p.k === "fish" && A && typeof p.id === "string" && Number.isFinite(p.kg)) A.creel.push({ id: p.id, kg: p.kg });
    else if (p.k === "forage" && A && typeof p.id === "string" && p.id.length <= 40) A.pantry[p.id] = (A.pantry[p.id] || 0) + 1;
  }
  get run() { return this.state.active; }

  // --- starting and stopping -------------------------------------------------
  rank() { return this.game.progress?.rank?.() ?? 0; }
  canStart() { return this.rank() >= MIN_RANK; }
  tarn() { return this.game.places?.camps?.find((c) => c.id === START_CAMP) || null; }
  atTarn() {
    const g = this.game;
    return g.walker?.active ? g.walker.camp?.id === START_CAMP : g.places?.near?.id === START_CAMP;
  }
  startS() { return this.stops.find((s) => s.id === START_CAMP)?.s ?? 0; }

  start(pack = []) {
    const g = this.game;
    if (this.run || !this.canStart()) return false;
    this.state.active = newRun(this.startS(), Math.floor(g.dayCount || 0), pack);
    this.seen = null; this.lastClock = g.clock;
    g.hud?.toast?.("The expedition begins. Camp every night; the sea is waiting.", 4);
    g.save?.soon?.();
    return true;
  }

  abandon(why = "You give up the expedition. The river will be here.") {
    if (!this.run) return false;
    this.state.active = null; this.fire = null;
    this.refit();
    this.game.hud?.toast?.(why, 4.5);
    this.game.save?.soon?.();
    return true;
  }

  onShuttle() { if (this.run) this.abandon("The shuttle truck ends the expedition: the run has to be paddled."); }

  // --- the pack (at Tarn Hut, before setting off) -------------------------------
  // The briefing card packs into a draft list; buying oatcakes costs pay at once
  // and unpacking gives it back. Fish and forage move out of the creel and pantry.
  packAdd(draft, kind) {
    const g = this.game, A = g.ashore;
    if (draft.length >= PACK_MAX) return false;
    if (kind === "oatcakes") {
      if ((g.journal?.pay || 0) < RATIONS.oatcakes.price) { g.hud?.toast?.(`Oatcakes cost ${RATIONS.oatcakes.price} pay.`); return false; }
      g.journal.pay -= RATIONS.oatcakes.price; draft.push({ k: "oatcakes" }); return true;
    }
    if (kind === "fish" && A) {
      const i = A.creel.findIndex((f) => f.id !== "boot");
      if (i < 0) return false;
      const [f] = A.creel.splice(i, 1); draft.push({ k: "fish", id: f.id, kg: f.kg }); return true;
    }
    if (kind === "forage" && A) {
      const k = Object.keys(A.pantry).find((x) => A.pantry[x] > 0);
      if (!k) return false;
      A.pantry[k]--; draft.push({ k: "forage", id: k }); return true;
    }
    return false;
  }
  packRemove(draft, i) {
    const [p] = draft.splice(i, 1);
    this.refund(p);
  }

  eatNow(i = null) {
    const r = this.run, g = this.game;
    if (!r) return null;
    const p = eat(r, i);
    if (p) { g.hud?.toast?.(`You eat ${RATIONS[p.k].name.toLowerCase()} from the pack.`, 2.6); g.save?.soon?.(); }
    return p;
  }

  // --- nights ------------------------------------------------------------------
  // game.restAt() calls this after it moves the clock (the camp is a Places
  // camp or the wild camp). A rest until morning closes the day's stage.
  onRest(camp, toMorning) {
    const r = this.run, g = this.game;
    if (!r) return;
    const kind = camp?.wild ? "wild" : camp?.id || "wild";
    const day = Math.floor(g.dayCount || 0);
    this.lastClock = g.clock;
    if (!toMorning) { r.stamina = Math.min(1, r.stamina + EVENING_REST); return; }
    r.stamina = 1;
    if (day > r.lastDay) {
      const st = closeStage(r, kind); r.lastDay = day;
      g.hud?.toast?.(`Day ${st.day} logged: ${Math.round(st.m)} m${st.rapids ? `, ${st.rapids} rapids` : ""}${st.swims ? `, ${st.swims} swims` : ""}.`, 4);
    } else lateCamp(r, kind);
    g.save?.soon?.();
  }

  // --- the run, every tick -------------------------------------------------------
  tick(dt) {
    const g = this.game, r = this.run, b = g.boat;
    if (!r || !b) { this.landAt = null; this.refit(); this.ui?.update(); this.lastClock = g.clock; return; }
    const A = g.ashore;
    const fish = A ? Object.values(A.log).reduce((n, x) => n + (x.n || 0), 0) : 0;
    if (!this.seen) this.seen = { flips: b.flips || 0, fish, cooked: A?.cooked || 0 };
    // Time: food runs down while you're awake; paddling tires you.
    const onWater = !g.walker?.active && !b.moored;
    const hours = g.paused ? 0 : hoursBetween(this.lastClock, g.clock);
    this.lastClock = g.clock;
    if (hours > 0) Object.assign(r, drain(r, hours, onWater));
    if (r.food < AUTO_EAT && r.pack.length) this.eatNow();
    if (r.food <= 0) r.cur.hungry = true;
    // What the day brings.
    const L = g.weather?.local;
    if (L && !g.paused) for (const k of ["rain", "fog", "wind"]) if (L[k] > 0.3) r.cur.wx[k] += dt;
    const hit = !g.walker?.active && b.current?.hit;
    if (hit && hit.river.id === "long" && hit.sample.s > r.far) r.far = hit.sample.s;
    const rapid = g.caller?.rapid || null;
    if (this.prevRapid && !rapid) {
      r.cur.rapids++;
      if ((g.caller?.stats?.miss ?? 1) === 0 && (b.flips || 0) === this.seenFlipsAtEntry) r.cur.clean++;
    }
    if (rapid && !this.prevRapid) this.seenFlipsAtEntry = b.flips || 0;
    this.prevRapid = rapid;
    if ((b.flips || 0) > this.seen.flips) { r.cur.swims += b.flips - this.seen.flips; this.seen.flips = b.flips; }
    if (fish > this.seen.fish) { r.cur.fish += fish - this.seen.fish; this.seen.fish = fish; }
    if (A && A.cooked > this.seen.cooked) { this.seen.cooked = A.cooked; ateMeal(r); g.hud?.toast?.("A hot meal: you're full, and a little less tired.", 3); }
    // Midnight on the water, without a camp: a rough night.
    const day = Math.floor(g.dayCount || 0);
    if (day > r.lastDay) {
      const st = closeStage(r, null); r.lastDay = day;
      r.stamina = Math.max(0, r.stamina - ROUGH_NIGHT);
      g.hud?.toast?.(`Midnight, and no camp. Day ${st.day} is logged as a night on the water.`, 4.5);
    }
    this.refit();
    if (r.far >= this.length * SEA_F) { this.finish(); return; }
    this.promptLanding(dt);
    this.ui?.update();
  }

  // The boat's spec follows hunger and weariness (gear stays: Progress.fit
  // builds the geared spec, this weakens a copy of it).
  refit() {
    const b = this.game.boat;
    if (!b?.spec) return;
    const cond = condition(this.run), key = (cond.hungry ? "h" : "") + (cond.weary ? "w" : "");
    if ((b.spec.expKey || "") === key) return;
    if (this.game.progress?.fit) this.game.progress.fit(b); else b.spec = { ...(BOATS[b.kind] || BOATS.raft) };
    if (key) b.spec = weakSpec(b.spec, cond);
  }

  finish() {
    const g = this.game, r = this.run;
    closeStage(r, "sea");
    const log = finishLog(r);
    this.state.active = null; this.state.done++; this.state.last = log;
    if (betterThan(log, this.state.best)) this.state.best = { medal: log.medal, days: log.days, score: log.score };
    this.fire = null; this.landAt = null;
    this.refit();
    g.journal?.earn?.(log.pay, `the expedition, ${log.medal}`);
    g.journal?.feat?.("expedition");
    if (log.medal === "gold") g.journal?.feat?.("expedition-gold");
    g.juice?.celebrate?.(log.medal);
    this.ui?.logbook(log);
    g.save?.soon?.();
  }

  // --- on the water: land on a bank for a wild camp ------------------------------
  // Late in the day (or worn out), with the boat nearly still by a bank and no
  // camp near, "Land here and make camp" appears.
  findLanding() {
    const g = this.game, b = g.boat, w = g.walker, W = g.world;
    if (!w || g.walker.active || b.swimming || b.moored || g.caller?.rapid || g.places?.near || g.races?.run || g.races?.lobby || g.ashore?.cast) return null;
    if ((b.current?.cls ?? 0) > 1 || Math.hypot(b.vx, b.vz) > 1.2) return null;
    for (const turn of [Math.PI / 2, -Math.PI / 2, 0]) {
      const h = b.heading + turn;
      for (let d = 3.6; d <= 10.6; d += 1) {
        const x = b.x + Math.cos(h) * d, z = b.z + Math.sin(h) * d;
        if (!Number.isNaN(waterAt(W, x, z))) continue;            // still water (or shallows): look further
        if (!w.standable(x, z) || w.blocked(x, z) || heightAt(W, x, z) - b.y > 3) break;   // a cliff or a tree
        return { x, z };
      }
    }
    return null;
  }

  promptLanding(dt) {
    const g = this.game, r = this.run, hour = (g.clock || 0) * 24;
    const want = hour >= 15 || hour < 6 || r.stamina < 0.35 || r.food <= 0;
    const at = want ? this.findLanding() : null;
    this.still = at ? (this.still || 0) + dt : 0;
    this.landAt = this.still > 0.6 ? at : null;
    if (!this.landAt || g.hud?.anyOpen?.()) return;
    const touch = g.input?.touch;
    g.hud.prompt(touch ? `<button class="btn" id="p-expland">Land here and make camp</button>` : `<kbd>E</kbd> Land here and make camp`);
    const pb = typeof document !== "undefined" && document.getElementById("p-expland");
    if (pb && !pb.onclick) pb.onclick = () => this.interactBoat();
  }

  // E on the water (hud.js). True when used.
  interactBoat() {
    if (!this.landAt || this.game.walker?.active) return false;
    this.landWild(this.landAt);
    this.landAt = null; this.still = 0;
    return true;
  }

  // Step ashore on a bank: like Walker.disembark at a camp, but the "camp" is
  // just where you stand, and the boat stays where it is, pulled in to the bank.
  landWild(at) {
    const g = this.game, w = g.walker, b = g.boat;
    const yaw = Math.atan2(b.z - at.z, b.x - at.x);   // local +x faces the water
    const camp = { id: "wild", wild: true, name: "your wild camp", x: at.x, z: at.z, yaw, spots: [], obstacles: [],
      P: (lx, lz) => [at.x + Math.cos(yaw) * lx - Math.sin(yaw) * lz, at.z + Math.sin(yaw) * lx + Math.cos(yaw) * lz] };
    w.ensureMeshes();
    b.vx = b.vz = 0; b.spin = 0; b.moored = true;
    w.x = at.x; w.z = at.z; w.y = heightAt(g.world, at.x, at.z); w.vx = w.vz = 0;
    w.heading = yaw + Math.PI; w.camp = camp; w.active = true;
    w.setVisible(true);
    g.caller?.reset?.();
    const cam = g.kit.cam;
    cam.yaw = Math.atan2(-Math.sin(w.heading), -Math.cos(w.heading)); cam.pitch = 0.36; cam.dist = 8;
    cam.tx = w.x; cam.tz = w.z; cam.ty = w.y + 1.5;
    g.cameraOverride = (cm, dt) => w.camera(cm, dt);
    g.hud.toast("You pull the boat up on the bank. Light a fire on dry ground, then rest until morning.", 4.5);
    g.net?.sendHello?.();
  }

  // --- on foot ---------------------------------------------------------------------
  // What E does here, or null: read the notice at Tarn Hut, light a fire at
  // a wild camp, sit by it, or get back in the boat.
  walkerAct() {
    const g = this.game, w = g.walker;
    if (!w?.active) return null;
    const n = this.noticeAt();
    if (n && Math.hypot(n.x - w.x, n.z - w.z) < NOTICE_REACH) return { kind: "notice", label: this.run ? "The expedition notice" : "Read the expedition notice" };
    if (this.fire && Math.hypot(this.fire.x - w.x, this.fire.z - w.z) < FIRE_REACH) return { kind: "fire", label: "Sit by your fire" };
    if (!w.camp?.wild) return null;
    const b = g.boat;
    if (Math.hypot(b.x - w.x, b.z - w.z) < BOAT_REACH) return { kind: "boat", label: "Back in the boat" };
    if (this.run && !this.fire && w.standable(w.x, w.z) && Number.isNaN(waterAt(g.world, w.x, w.z))) return { kind: "light", label: "Light a fire" };
    return null;
  }

  // walker.tick: shows our prompt when there is one (true keeps the walker's own quiet).
  promptWalker() {
    const g = this.game, a = this.act = this.walkerAct();
    if (!a) return false;
    const touch = g.input?.touch;
    g.hud.prompt(g.hud.anyOpen() ? null : touch ? `<button class="btn" id="p-exp">${a.label}</button>` : `<kbd>E</kbd> ${a.label}`);
    const pb = typeof document !== "undefined" && document.getElementById("p-exp");
    if (pb && !pb.onclick) pb.onclick = () => this.interact();
    return true;
  }

  // E on foot (walker.interact, after camp life). True when used.
  interact() {
    const g = this.game, a = this.act || this.walkerAct();
    if (!a || !g.walker?.active) return false;
    if (a.kind === "notice") { this.ui?.briefing(); return true; }
    if (a.kind === "fire") { this.ui?.fire(this.fire.camp); return true; }
    if (a.kind === "boat") { this.fire = null; g.walker.embark(); return true; }
    if (a.kind === "light") { this.lightFire(); return true; }
    return false;
  }

  lightFire() {
    const g = this.game, w = g.walker, h = w.heading;
    const x = w.x + Math.cos(h) * 1.4, z = w.z + Math.sin(h) * 1.4;
    const ok = w.standable(x, z) && Number.isNaN(waterAt(g.world, x, z));
    const fx = ok ? x : w.x, fz = ok ? z : w.z;
    this.fire = { x: fx, z: fz, y: heightAt(g.world, fx, fz), camp: w.camp, t: g.time };
    g.audio?.splash?.(0.15);
    g.hud.toast("Kindling, a spark, and a fire. Sit by it to cook, eat and rest.", 3.5);
    this.act = null;
  }

  // The notice post at Tarn Hut, beside the path up from the dock.
  noticeAt() {
    if (this._notice !== undefined) return this._notice;
    const c = this.tarn();
    if (!c?.P) return (this._notice = null);
    const [x, z] = c.P(1.2, -3.2);
    return (this._notice = { x, z, y: heightAt(this.game.world, x, z) });
  }

  // --- 3D ----------------------------------------------------------------------------
  draw(R, labels) {
    const g = this.game, t = g.time, me = g.pos?.() || g.boat, night = g.night || 0;
    const n = this.noticeAt();
    if (n && Math.hypot(n.x - me.x, n.z - me.z) < 220 && this.canStart()) {
      const c = this.tarn(), lx = -Math.sin(c.yaw) * 0.55, lz = Math.cos(c.yaw) * 0.55;
      R.wide.push(n.x, n.y, n.z, n.x, n.y + 2.1, n.z, 0.36, 0.24, 0.14, 1, 3, 0.07, 0);                       // the post
      R.wide.push(n.x - lx, n.y + 1.75, n.z - lz, n.x + lx, n.y + 1.75, n.z + lz, 0.86, 0.78, 0.6, 1, 3, 0.36, 0); // the board
      R.wide.push(n.x - lx * 0.7, n.y + 1.82, n.z - lz * 0.7, n.x + lx * 0.6, n.y + 1.7, n.z + lz * 0.6, 0.2, 0.45, 0.75, 1, 2, 0.03, 0);   // a river on it
      if (!this.run) {
        const glint = 0.5 + 0.5 * Math.sin(t * 2.4);
        R.points.push(n.x, n.y + 2.45, n.z, 9, 0.22, 1, 0.82, 0.4, 0.5 + glint * 0.5, POINT_SOFT);
      }
      const d = Math.hypot(n.x - me.x, n.z - me.z);
      if (d < 40) { R.labels.push(n.x, n.y + 2.8, n.z, 13, 1, 0.85, 0.45, Math.min(1, (40 - d) / 15)); labels.push("Source to sea"); }
    }
    const f = this.fire;
    if (f && Math.hypot(f.x - me.x, f.z - me.z) < 400) {
      const flick = 0.85 + Math.sin(t * 13 + f.x) * 0.08 + Math.sin(t * 7.3) * 0.07;
      R.wide.push(f.x - 0.4, f.y + 0.08, f.z - 0.2, f.x + 0.4, f.y + 0.12, f.z + 0.2, 0.32, 0.2, 0.1, 1, 3, 0.08, 0);
      R.wide.push(f.x - 0.3, f.y + 0.12, f.z + 0.35, f.x + 0.3, f.y + 0.08, f.z - 0.35, 0.3, 0.19, 0.1, 1, 3, 0.08, 0);
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; R.points.push(f.x + Math.cos(a) * 0.55, f.y + 0.06, f.z + Math.sin(a) * 0.55, 6, 0.13, 0.5, 0.48, 0.45, 1, 0); }   // a ring of stones
      for (let k = 0; k < 4; k++) {
        const u = (t * 0.9 + k / 4 + f.x) % 1;
        R.points.push(f.x + Math.sin(t * 3 + k) * 0.12, f.y + 0.2 + u * 1.1, f.z + Math.cos(t * 2 + k) * 0.12, 7 * (1 - u) + 2, 0.18, 1, 0.6, 0.2, 1 - u, POINT_SOFT);
      }
      R.points.push(f.x, f.y + 0.3, f.z, 18, 0.7, 1, 0.5, 0.15, 0.8, POINT_SOFT);
      R.lights.push(f.x, f.y + 0.6, f.z, 9, 1, 0.6, 0.25, 1.6 * flick * (0.35 + night), 1, 0, 0, 0);
    }
  }

  // --- journal ---------------------------------------------------------------------------
  journalHtml() { return this.ui?.journalHtml?.() || ""; }

  // Facts the HUD and cards read.
  hudLine() { const r = this.run; return r ? nextLine(r, { hour: (this.game.clock || 0) * 24, length: this.length, stops: this.stops }) : ""; }
  campName(id) { return this.names[id] || ""; }
}

export { MIN_RANK, PACK_MAX, packItem };
