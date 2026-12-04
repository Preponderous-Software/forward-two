// Camp life: fishing from the bank, foraging round the camps and cooking at
// the fire. A meal gives a perk on the river for a few minutes; each camp's
// cook wants one fish a day. The rules are in game/fishing.js (pure); this
// file is the part that touches the world, the HUD and the save.
//
// Hooks in shared code (all one line): game.js creates it and ticks/draws it
// and asks knockScale() in penalty(); walker.js asks busy/promptAshore() and
// interact(); save.js stores data() under `ashore`; the journal shows journalHtml().
import { MeshBuilder } from "../render/meshes.js";
import { POINT_SOFT } from "../render/bridge.js";
import { heightAt, waterAt } from "../world/terrain.js";
import { seaAt } from "../world/coast.js";
import { clamp, lerp } from "../world/noise.js";
import { mulberry32 } from "../world/rng.js";
import { SPECIES, SPECIES_BY_ID, WATERS, FORAGE, PERKS, RECIPES, FIGHT, newCast, stepCast, strike, isOver, canCook, useForage, cookWants, fishPrice, marketWants } from "./fishing.js";
import { fishSvg, dishSvg, forageSvg, FEAT_ART } from "../ui/fishart.js";
import { ART } from "../ui/badges.js";
import { track } from "./insight/insight.js";   // first-use play stats (no-op when off)
import { CREEL_BIG } from "./tackle.js";          // tackle (0.5.0): the Wicker Creel's size

Object.assign(ART, FEAT_ART);   // the camp-life feats' badge art

export const CREEL = 6;          // fish you can carry (more with the Wicker Creel: creelSize())
export const PANTRY_MAX = 9;     // of each forage kind
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fin = (v) => typeof v === "number" && Number.isFinite(v);
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);

// The camp's water, for the cook's wish.
export function campWater(c) { return c.river === "lake" ? "lake" : c.id === "town" ? "sea" : c.river; }

// Repairs saved camp-life data: unknown species and recipes are dropped,
// counts clamped. Never throws. Returns a clean object.
export function cleanAshore(d) {
  const out = { log: {}, creel: [], pantry: {}, meal: null, cooked: 0, waters: [], served: {}, sold: 0, takings: 0 };
  if (!isObj(d)) return out;
  if (isObj(d.log)) for (const [id, v] of Object.entries(d.log)) {
    if (!SPECIES_BY_ID[id] || !isObj(v)) continue;
    out.log[id] = { n: fin(v.n) && v.n > 0 ? Math.floor(v.n) : 1, best: fin(v.best) && v.best > 0 ? v.best : 0 };
  }
  if (Array.isArray(d.creel)) out.creel = d.creel.filter((f) => isObj(f) && SPECIES_BY_ID[f.id] && fin(f.kg)).slice(0, Math.max(CREEL, CREEL_BIG)).map((f) => ({ id: f.id, kg: f.kg }));
  if (isObj(d.pantry)) for (const k of Object.keys(FORAGE)) if (fin(d.pantry[k])) out.pantry[k] = clamp(Math.floor(d.pantry[k]), 0, PANTRY_MAX);
  if (isObj(d.meal) && RECIPES.some((r) => r.id === d.meal.id) && fin(d.meal.left) && d.meal.left > 0) out.meal = { id: d.meal.id, left: Math.min(d.meal.left, 3600) };
  if (fin(d.cooked) && d.cooked > 0) out.cooked = Math.floor(d.cooked);
  if (Array.isArray(d.waters)) out.waters = [...new Set(d.waters.filter((w) => WATERS[w]))];
  // 0.4.0: fish sold at Saltmouth, and what they fetched (optional; 0 when missing).
  if (fin(d.sold) && d.sold > 0) out.sold = Math.floor(d.sold);
  if (fin(d.takings) && d.takings > 0) out.takings = Math.floor(d.takings);
  if (isObj(d.served)) for (const [k, v] of Object.entries(d.served)) if (fin(v)) out.served[k] = v;
  return out;
}

export class Ashore {
  constructor(game) {
    this.game = game;
    Object.assign(this, cleanAshore(null));
    this.cast = null; this.act = null; this.nodes = []; this.rnd = Math.random;
    this.greeted = false; this.prevFwd = false; this.prevBack = false; this.touchReel = false; this.after = 0;
    try { this.layoutForage(); } catch (e) { console.warn("ashore: forage", e); }
    if (typeof document !== "undefined") this.buildUi();
  }

  // --- save -------------------------------------------------------------
  restore(d) { Object.assign(this, cleanAshore(d)); }
  data() {
    return { log: this.log, creel: this.creel, pantry: this.pantry, meal: this.meal ? { id: this.meal.id, left: Math.round(this.meal.left) } : null, cooked: this.cooked, waters: this.waters, served: this.served, sold: this.sold, takings: this.takings };
  }

  // tackle (0.5.0): how many fish the creel holds now.
  creelSize() { return this.game.tackle?.creelSize?.(CREEL) ?? CREEL; }

  // --- perks ------------------------------------------------------------
  perks() { const r = this.meal && RECIPES.find((x) => x.id === this.meal.id); return r ? r.perks : []; }
  has(p) { return this.perks().includes(p); }
  knockScale() { return this.has("hearty") ? 0.75 : 1; }

  tickMeal(dt) {
    const g = this.game, b = g.boat;
    if (!this.meal || g.walker?.active || !b || b.moored) return;   // wears off only while you paddle
    this.meal.left -= dt;
    if (this.meal.left <= 0) { this.meal = null; g.hud.toast("Your supper has worn off. Time for another fire.", 3.5); return; }
    const calm = !b.swimming && (b.current?.cls ?? 0) <= 1;
    if (calm && this.has("steady")) b.stability = Math.min(1, b.stability + dt * 0.08);
    if (calm && this.has("mend") && Math.hypot(b.vx, b.vz) > 0.4) b.hull = Math.min(1, b.hull + dt * 0.0025);
  }

  // --- forage -----------------------------------------------------------
  layoutForage() {
    const g = this.game, W = g.world, mb = new MeshBuilder();
    g.places.camps.forEach((c, ci) => {
      if (!c.P) return;
      const rnd = mulberry32((W.seed | 0) + 909 + ci * 31);
      const kinds = c.id === "town" ? ["samphire", "samphire", "herbs", "berries"] : ["berries", "berries", "mushrooms", "herbs"];
      for (const kind of kinds) {
        for (let k = 0; k < 40; k++) {
          const shore = kind === "samphire";
          const lx = shore ? 1 + rnd() * 3 : -6 - rnd() * 11, lz = (rnd() < 0.5 ? -1 : 1) * (shore ? 7 + rnd() * 6 : 3 + rnd() * 10);
          const [x, z] = c.P(lx, lz);
          if (!Number.isNaN(waterAt(W, x, z)) || !g.walker?.standable(x, z) || g.walker?.blocked(x, z)) continue;
          if ((c.spots || []).some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 1.2)) continue;
          if (this.nodes.some((n) => Math.hypot(n.x - x, n.z - z) < 3)) continue;
          const y = heightAt(W, x, z);
          const node = { kind, x, y, z, camp: c, picked: -1, seed: rnd() * 100 };
          this.buildNode(mb, node, rnd);
          this.nodes.push(node);
          break;
        }
      }
    });
    if (mb.indices.length) g.bridge.mesh(mb.build());
  }

  buildNode(b, n, rnd) {
    const { x, y, z } = n;
    if (n.kind === "berries") {
      b.rock(x, y + 0.35, z, 0.6, [0.16, 0.34, 0.14], rnd); b.rock(x + 0.45, y + 0.25, z + 0.2, 0.42, [0.2, 0.38, 0.16], rnd);
    } else if (n.kind === "mushrooms") {
      b.box(x, y + 0.16, z, 0.95, 0.16, 0.16, [0.36, 0.25, 0.15], n.seed);
    } else if (n.kind === "herbs") {
      for (let k = 0; k < 3; k++) b.frustum(x + Math.cos(k * 2.1) * 0.25, y, z + Math.sin(k * 2.1) * 0.25, 0.22, 0.05, 0.45, 5, [0.3, 0.5, 0.25]);
    } else if (n.kind === "samphire") {
      for (let k = 0; k < 4; k++) b.frustum(x + Math.cos(k * 1.6) * 0.3, y, z + Math.sin(k * 1.6) * 0.3, 0.12, 0.04, 0.5, 5, [0.35, 0.62, 0.28]);
    }
  }

  halfDay() { const g = this.game; return Math.floor(g.dayCount || 0) * 2 + ((g.clock || 0) >= 0.5 ? 1 : 0); }
  ripe(n) { return n.picked !== this.halfDay(); }   // regrows each half day (a rest skips to the next)

  nodeNear(x, z, r = 1.9) {
    let best = null, bd = r;
    for (const n of this.nodes) { if (!this.ripe(n)) continue; const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; } }
    return best;
  }

  pick(n) {
    track("first-use", { feature: "forage" });
    const g = this.game, f = FORAGE[n.kind];
    const have = this.pantry[n.kind] || 0;
    if (have >= PANTRY_MAX) { g.hud.toast(`Your bag can't hold more ${f.name.toLowerCase()}.`); return; }
    const got = Math.min(PANTRY_MAX - have, n.kind === "berries" ? 2 : 1);
    this.pantry[n.kind] = have + got;
    n.picked = this.halfDay();
    g.hud.toast(`You pick ${f.one}. Cook with it at the fire.`, 2.6);
    g.audio?.judgment?.("good");
    g.save?.soon();
  }

  // --- water ------------------------------------------------------------
  // Open water in front of the walker: where the bobber lands, or null.
  waterAhead() {
    const g = this.game, w = g.walker, W = g.world;
    if (!w?.active) return null;
    const hx = Math.cos(w.heading), hz = Math.sin(w.heading);
    for (let d = 1.2; d <= 9; d += 0.6) {
      const x = w.x + hx * d, z = w.z + hz * d, wl = waterAt(W, x, z);
      if (Number.isNaN(wl) || wl - heightAt(W, x, z) < 0.35) continue;
      let far = d;
      for (let e = d + 0.5; e <= d + 5; e += 0.5) { const q = waterAt(W, w.x + hx * e, w.z + hz * e); if (Number.isNaN(q) || q - heightAt(W, w.x + hx * e, w.z + hz * e) < 0.35) break; far = e; }
      const at = Math.min(far, d + 3.5);
      return { x: w.x + hx * at, z: w.z + hz * at, y: waterAt(W, w.x + hx * at, w.z + hz * at), d: at };
    }
    return null;
  }

  // Which water this is (for the species) and how rough.
  waterAt(x, z) {
    const W = this.game.world;
    if (W.lake?.inside?.(x, z)) return { kind: "lake", cls: 0 };
    if (seaAt(W, x, z) && heightAt(W, x, z) < (W.tide || 0) - 1) return { kind: "sea", cls: 0 };   // 0.5.0: the sea stands at the tide
    let best = null, bd = Infinity;
    for (const r of W.rivers || []) for (let i = 0; i < r.samples.length; i += 2) {
      const q = r.samples[i], d = (q.x - x) ** 2 + (q.z - z) ** 2;
      if (d < bd) { bd = d; best = { r, q }; }
    }
    if (!best || bd > 90 * 90) return { kind: "long", cls: 0 };
    const f = best.q.s / best.r.length;
    return { kind: best.r.id === "long" && f > 0.88 ? "sea" : WATERS[best.r.id] ? best.r.id : "long", cls: best.q.cls || 0 };
  }

  // --- fishing ----------------------------------------------------------
  get busy() { return !!this.cast; }

  startCast(spot, fromBoat = false) {
    track("first-use", { feature: fromBoat ? "boat-fishing" : "fishing" });
    const g = this.game, w = fromBoat ? g.boat : g.walker, water = this.waterAt(spot.x, spot.z);
    if (water.cls >= 3) { g.hud.toast("Too rough to fish here. Find a pool, an eddy or the lake.", 3); return; }
    const hour = (g.clock || 0) * 24;
    this.cast = newCast(this.rnd, { water: water.kind, hour, bonus: water.cls === 0 ? 0.3 : 0, ...this.game.tackle?.castOpts?.() });   // tackle: rod + lure
    Object.assign(this.cast, { bx: spot.x, bz: spot.z, by: spot.y, fly: 0, wiggle: 0, boat: fromBoat });
    const toward = Math.atan2(spot.z - w.z, spot.x - w.x);
    if (fromBoat) {
      // Drop the anchor stone: the boat holds still while you fish.
      const b = g.boat; b.moored = true; b.vx = b.vz = 0; b.spin = 0;
    } else w.heading = toward;
    const cam = g.kit.cam;
    cam.yaw = Math.atan2(-Math.sin(toward), -Math.cos(toward)); cam.pitch = 0.34; cam.dist = fromBoat ? 9 : 7.5;
    this.prevFwd = true;   // the press that cast is not a strike
    this.showHud(true);
    g.audio?.stroke?.("forward");
  }

  endCast() {
    if (this.cast?.boat && !this.game.walker?.active) this.game.boat.moored = false;   // up anchor
    this.cast = null; this.touchReel = false; this.showHud(false);
  }

  tickCast(dt) {
    const g = this.game, c = this.cast, held = g.input?.held;
    const fwd = !!held?.has("forward") || this.touchReel, back = !!held?.has("back");
    if (c.fly < 1) { c.fly = Math.min(1, c.fly + dt * 1.8); if (c.fly >= 1) g.audio?.splash?.(0.25); }
    if (back && !this.prevBack && !isOver(c)) { this.prevBack = back; this.endCast(); g.hud.toast("You reel in.", 1.6); return; }
    if (fwd && !this.prevFwd && c.fly >= 1 && c.state !== "fight") this.doStrike();
    g.tackle?.swapKeys?.(held);   // tackle: A / D swap rod / lure (from the next cast)
    this.prevFwd = fwd; this.prevBack = back;
    if (!this.cast) return;
    const before = c.state;
    if (c.fly >= 1) stepCast(c, dt, fwd && c.state === "fight");
    if (c.state !== before) {
      if (c.state === "bite") { g.audio?.splash?.(0.35); g.input?.haptic?.("perfect"); }
      if (c.state === "nibble") g.input?.haptic?.("early");
    }
    if (isOver(c)) {
      if (!c.done) { c.done = true; this.finish(c); this.after = 1.1; }
      else if ((this.after -= dt) <= 0) this.endCast();
    }
    this.updateHud();
  }

  doStrike() {
    const g = this.game, r = strike(this.cast);
    if (r === "hooked") { g.hud.flash("Fish on! Hold to reel.", 1.4); g.audio?.judgment?.("perfect"); g.input?.haptic?.("good"); }
  }

  finish(c) {
    const g = this.game, sp = c.sp;
    const said = { snapped: "Snap! Too much tension. The line broke.", lost: "Slack line. It threw the hook.", spooked: "Too soon. You struck at a nibble and spooked it.", missed: "It took the bait and went. Strike when the float goes under." };
    if (c.state !== "landed") { g.hud.toast(said[c.state] || "It got away.", 3); g.audio?.judgment?.("miss"); return; }
    const prev = this.log[sp.id], first = !prev, best = !first && c.kg > prev.best;
    this.log[sp.id] = { n: (prev?.n || 0) + 1, best: Math.max(prev?.best || 0, c.kg) };
    if (!sp.junk && !this.waters.includes(c.water)) this.waters.push(c.water);
    let kept = "";
    if (sp.junk) kept = "Into the log it goes.";
    else if (this.creel.length < this.creelSize()) { this.creel.push({ id: sp.id, kg: c.kg }); kept = `In the creel (${this.creel.length}/${this.creelSize()}). Cook it at a camp fire.`; }
    else kept = "Your creel is full, so you let it go.";
    g.hud.card(`${fishSvg(sp, true, 120)}<div class="kicker">${first ? "New in the catch log" : best ? "Your biggest yet" : "Caught"}</div><b>${esc(sp.name)}${sp.junk ? "" : ` · ${c.kg.toFixed(2)} kg`}</b><span>${esc(first ? sp.text : kept)}</span>`);
    if (first && !sp.junk) g.journal?.earn?.(8, `first ${sp.name}`);
    if (!first) g.hud.toast(kept, 2.6);
    g.audio?.judgment?.("perfect");
    g.journal?.feat?.("first-catch");
    if (c.boat && !sp.junk) g.journal?.feat?.("boat-catch");
    if (this.waters.length >= Object.keys(WATERS).length) g.journal?.feat?.("five-waters");
    if (sp.id === "old-pike") g.journal?.feat?.("ironjaw");
    g.save?.soon();
  }

  // --- interaction ------------------------------------------------------
  // Called from walker.tick: shows the camp-life prompt when there is one
  // (returns true so the walker's own prompt stays quiet).
  promptAshore(spot) {
    const g = this.game, w = g.walker;
    if (this.cast) return true;
    let act = null;
    const node = this.nodeNear(w.x, w.z);
    if (node) act = { kind: "forage", node, label: `Pick ${FORAGE[node.kind].name.toLowerCase()}` };
    else if (spot?.id === "fire") act = { kind: "fire", camp: spot.camp, label: "Sit by the fire" };
    else if (!spot) { const at = this.waterAhead(); if (at) act = { kind: "cast", at, label: "Cast a line" }; }
    this.act = act;
    if (!act) return false;
    const touch = g.input?.touch;
    g.hud.prompt(g.hud.anyOpen() ? null : touch ? `<button class="btn" id="p-ashore">${act.label}</button>` : `<kbd>E</kbd> ${act.label}`);
    const pb = typeof document !== "undefined" && document.getElementById("p-ashore");
    if (pb && !pb.onclick) pb.onclick = () => this.interact();
    return true;
  }

  // --- fishing from the boat (0.4.0) ----------------------------------------
  // Calm water, the boat nearly still, nothing else going on: you can cast
  // over the side. Returns where the float lands, or null.
  boatSpot() {
    const g = this.game, b = g.boat, W = g.world;
    if (!b || g.walker?.active || b.swimming || b.moored || b.capsized) return null;
    if (g.races?.run || g.races?.lobby || g.river?.surf || g.river?.roll || g.caller?.rapid || g.places?.near || g.trails?.prompt) return null;
    if ((b.current?.cls ?? 0) > 1 || Math.hypot(b.vx, b.vz) > 1.6) return null;
    // Off the right side, then the left, then ahead: the first open water 6 m out.
    for (const turn of [Math.PI / 2, -Math.PI / 2, 0]) {
      const h = b.heading + turn, x = b.x + Math.cos(h) * 6, z = b.z + Math.sin(h) * 6, wl = waterAt(W, x, z);
      if (Number.isNaN(wl) || wl - heightAt(W, x, z) < 0.5) continue;
      if (this.waterAt(x, z).cls > 1) continue;
      return { x, z, y: wl, d: 6 };
    }
    return null;
  }

  // On the water: the "cast a line" prompt once the boat has been still a moment.
  promptBoat(dt) {
    const g = this.game, spot = this.boatSpot();
    this.still = spot ? (this.still || 0) + dt : 0;
    this.boatAt = this.still > 1.2 ? spot : null;
    if (!this.boatAt || g.hud.anyOpen()) return;
    const touch = g.input?.touch;
    g.hud.prompt(touch ? `<button class="btn" id="p-boatcast">Cast a line</button>` : `<kbd>E</kbd> Cast a line over the side`);
    const pb = typeof document !== "undefined" && document.getElementById("p-boatcast");
    if (pb && !pb.onclick) pb.onclick = () => this.interactBoat();
  }

  // E on the water (hud.js asks after the camps and races). True when used.
  interactBoat() {
    if (this.game.walker?.active) return false;
    if (this.cast?.boat) {
      if (this.cast.state !== "fight" && !isOver(this.cast) && this.cast.fly >= 1) this.doStrike();
      return true;
    }
    if (!this.boatAt) return false;
    this.startCast(this.boatAt, true);
    this.boatAt = null; this.still = 0;
    return true;
  }

  // E (or the prompt's button) on foot. Returns true when camp life used it.
  interact() {
    const g = this.game;
    if (!g.walker?.active) return false;
    if (this.cast) {
      if (this.cast.state === "fight" || isOver(this.cast)) return true;
      if (this.cast.fly >= 1) this.doStrike();
      return true;
    }
    const a = this.act;
    if (!a) return false;
    if (a.kind === "forage") { if (this.ripe(a.node)) this.pick(a.node); return true; }
    if (a.kind === "fire") { track("first-use", { feature: "campfire" }); this.fire.openAt(a.camp); return true; }
    if (a.kind === "cast") { this.startCast(a.at); return true; }
    return false;
  }

  tick(dt) {
    const g = this.game, w = g.walker;
    this.tickMeal(dt);
    this.updateMealChip();
    if (!w?.active) {
      if (this.cast && !this.cast.boat) this.endCast();
      if (this.cast) {
        // A rapid or a capsize ends it: the anchor comes up.
        if (g.boat.swimming || g.boat.capsized) { this.endCast(); return; }
        g.hud.prompt(null); this.tickCast(dt);
      } else this.promptBoat(dt);
      return;
    }
    if (!this.greeted) {
      this.greeted = true;
      if (!Object.keys(this.log).length) setTimeout(() => g.hud.card(`${fishSvg(SPECIES_BY_ID["brown-trout"], true, 96)}<div class="kicker">Camp life</div><b>Fish, forage, cook</b><span>Walk to the water's edge and cast a line. Pick what grows round the camp, then cook at the fire for a perk on the river.</span>`), 1500);
    }
    if (this.cast) { g.hud.prompt(null); this.tickCast(dt); }
  }

  // --- 3D ---------------------------------------------------------------
  draw(R) {
    const g = this.game, t = g.time, w = g.walker, night = g.night || 0;
    // Ripe forage: berries, caps and flowers, and a slow glint so they're found.
    const px = w?.active ? w.x : g.boat.x, pz = w?.active ? w.z : g.boat.z;
    for (const n of this.nodes) {
      if (Math.abs(n.x - px) > 60 || Math.abs(n.z - pz) > 60 || !this.ripe(n)) continue;
      const col = FORAGE[n.kind].colour;
      const spots = n.kind === "berries" ? 9 : n.kind === "mushrooms" ? 4 : 6;
      for (let k = 0; k < spots; k++) {
        const a = k * 2.4 + n.seed, r = n.kind === "berries" ? 0.45 + (k % 3) * 0.12 : n.kind === "mushrooms" ? 0.2 + (k % 2) * 0.5 : 0.25;
        const yy = n.kind === "berries" ? 0.35 + (k % 4) * 0.13 : n.kind === "mushrooms" ? 0.36 : 0.5;
        const ox = n.kind === "mushrooms" ? Math.cos(n.seed) * (k - 1.5) * 0.45 : Math.cos(a) * r, oz = n.kind === "mushrooms" ? Math.sin(n.seed) * (k - 1.5) * 0.45 : Math.sin(a) * r;
        R.points.push(n.x + ox, n.y + yy, n.z + oz, 5, n.kind === "mushrooms" ? 0.17 : 0.1, col[0], col[1], col[2], 1, 0);
      }
      const glint = Math.max(0, Math.sin(t * 1.6 + n.seed));
      if (glint > 0.6) R.points.push(n.x, n.y + 1.1, n.z, 7, 0.16, 1, 0.95, 0.7, (glint - 0.6) * 2 * (0.6 + night * 0.4), POINT_SOFT);
    }
    // The rod, the line and the float.
    const c = this.cast;
    if (!c || (!w?.active && !c.boat)) return;
    // From the bank: the walker's hand. From the boat: over the side, toward the float.
    const at = c.boat ? g.boat : w, h = c.boat ? Math.atan2(c.bz - at.z, c.bx - at.x) : w.heading, hx = Math.cos(h), hz = Math.sin(h);
    const bend = c.state === "fight" ? 0.5 + c.tension * 0.6 : 0;
    const hand = c.boat ? [at.x + hx * 0.6, at.y + 0.75, at.z + hz * 0.6] : [w.x + hx * 0.35, w.y + 1.15, w.z + hz * 0.35];
    const tip = [at.x + hx * (2.2 - bend * 0.5), (c.boat ? at.y + 2.1 : at.y + 2.5) - bend * 0.9, at.z + hz * (2.2 - bend * 0.5)];
    R.wide.push(...hand, ...tip, 0.42, 0.28, 0.16, 1, 3, 0.05, 0);   // the rod
    const reach = c.state === "fight" || isOver(c) ? Math.max(0.12, c.dist) : 1;
    const sx = Math.sin(t * 9) * (c.surge > 0 ? 0.6 : 0.15) * (c.state === "fight" ? 1 : 0);
    let fx = lerp(tip[0], c.bx, reach) - hz * sx, fz = lerp(tip[2], c.bz, reach) + hx * sx;
    let fy = c.by + 0.06 + Math.sin(t * 2.2) * 0.03;
    if (c.fly < 1) { const u = c.fly; fx = lerp(tip[0], c.bx, u); fz = lerp(tip[2], c.bz, u); fy = lerp(tip[1], c.by, u) + Math.sin(u * Math.PI) * 2.2; }
    else if (c.state === "nibble") fy -= Math.abs(Math.sin(t * 30)) * 0.08;
    else if (c.state === "bite") fy -= 0.22;
    R.wide.push(...tip, fx, fy, fz, 0.95, 0.95, 0.9, 0.85, 1.5, 0.012, 0);   // the line
    R.points.push(fx, fy + 0.05, fz, 8, 0.14, 1, 0.25, 0.18, 1, 0);
    R.points.push(fx, fy + 0.17, fz, 6, 0.09, 1, 1, 1, 1, 0);
    // Rings on the water at a nibble or a bite; spray when it fights.
    if (c.state === "bite" || c.state === "nibble") for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2, rr = 0.3 + ((t * 1.5) % 1) * (c.state === "bite" ? 1.2 : 0.5); R.points.push(fx + Math.cos(a) * rr, c.by + 0.05, fz + Math.sin(a) * rr, 3, 0.05, 0.9, 0.95, 1, 0.7, POINT_SOFT); }
    if (c.state === "fight" && c.surge > 0) for (let k = 0; k < 4; k++) R.points.push(fx + (Math.random() - 0.5) * 0.8, c.by + Math.random() * 0.4, fz + (Math.random() - 0.5) * 0.8, 5, 0.12, 0.95, 0.97, 1, 0.8, POINT_SOFT);
    // A leap: the fish breaks the surface now and then mid-fight.
    if (c.state === "fight" && c.surge > 0.35 && c.sp.pull > 0.4) { const u = (t * 1.3) % 1; R.points.push(fx + hx * 0.5, c.by + Math.sin(u * Math.PI) * 0.9, fz + hz * 0.5, 6, 0.18 + c.kg * 0.02, 0.8, 0.85, 0.9, 1, 0); }
  }

  // --- HUD --------------------------------------------------------------
  buildUi() {
    const g = this.game, root = g.uiRoot;
    if (!root) return;
    if (!document.getElementById("ashore-css")) {
      const st = document.createElement("style"); st.id = "ashore-css"; st.textContent = CSS; document.head.appendChild(st);
    }
    root.insertAdjacentHTML("beforeend", `
      <div class="ash-fish" id="ash-fish" aria-live="polite">
        <div class="ash-state" id="ash-state">Waiting for a bite</div>
        <div class="ash-meter" title="Line tension"><div class="ash-zone" style="left:${FIGHT.zone[0] * 100}%;width:${(FIGHT.zone[1] - FIGHT.zone[0]) * 100}%"></div><i id="ash-needle"></i></div>
        <div class="ash-track" title="Line out"><svg viewBox="0 0 24 24" class="ash-reelicon"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/></svg><div class="ash-run"><i id="ash-fishdot"><svg viewBox="0 0 24 14"><path d="M2 7C5 2 13 2 17 7 13 12 5 12 2 7zM17 7l6-5v10z" fill="#c9d6dc" stroke="#0008" stroke-width="1.2"/><circle cx="6" cy="6" r="1.2" fill="#111"/></svg></i></div></div>
        <div class="ash-row"><button class="btn ash-btn" id="ash-btn">Strike</button><button class="btn ghost ash-stop" id="ash-stop">Stop</button></div>
        <div class="small ash-help" id="ash-help"></div>
      </div>
      <button class="ash-meal" id="ash-meal" aria-label="Your meal's perks"></button>`);
    this.el = document.getElementById("ash-fish");
    const btn = document.getElementById("ash-btn");
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (!this.cast) return;
      if (this.cast.state === "fight") this.touchReel = true; else if (this.cast.fly >= 1) this.doStrike();
      this.prevFwd = true;
    });
    const up = () => { this.touchReel = false; };
    btn.addEventListener("pointerup", up); btn.addEventListener("pointercancel", up); btn.addEventListener("pointerleave", up);
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
    document.getElementById("ash-stop").onclick = () => { if (this.cast && !isOver(this.cast)) { this.endCast(); g.hud.toast("You reel in.", 1.6); } };
    this.mealEl = document.getElementById("ash-meal");
    this.mealEl.onclick = () => { const r = RECIPES.find((x) => x.id === this.meal?.id); if (r) g.hud.toast(`${r.name}: ${r.perks.map((p) => `${PERKS[p].name} (${PERKS[p].text.toLowerCase().replace(/\.$/, "")})`).join(", ")}. ${Math.ceil(this.meal.left / 60)} min left.`, 4.5); };
    this.fire = new FirePanel(this, root);
    g.hud?.register?.("fire", this.fire);
  }

  showHud(on) { this.el?.classList.toggle("on", on); if (on) this.updateHud(); }

  updateHud() {
    const c = this.cast; if (!c || !this.el) return;
    const g = this.game, touch = g.input?.touch;
    const st = c.fly < 1 ? "Casting…" : { wait: "Waiting for a bite…", nibble: "A nibble… wait for it", bite: "Strike now!", fight: c.surge > 0 ? "It's running! Ease off" : "Fish on! Keep the line in the green", landed: `Landed: ${c.sp.name}`, snapped: "Snap!", lost: "It got away", spooked: "Spooked it", missed: "It stole the bait" }[c.state];
    const s = document.getElementById("ash-state");
    if (s.textContent !== st) s.textContent = st;
    this.el.dataset.state = c.state;
    this.el.classList.toggle("surge", c.surge > 0 && c.state === "fight");
    document.getElementById("ash-needle").style.left = `${(c.tension * 100).toFixed(1)}%`;
    document.getElementById("ash-fishdot").style.left = `${(c.dist * 100).toFixed(1)}%`;
    const fight = c.state === "fight";
    const btn = document.getElementById("ash-btn"), label = fight ? "Hold to reel" : "Strike";
    if (btn.textContent !== label) btn.textContent = label;
    const help = fight ? (touch ? "Hold the button (or ▲). Let go when the line is red." : "Hold <kbd>W</kbd> or <kbd>Space</kbd> to reel. Let go when the line is red.")
      : touch ? "Tap Strike when the float goes under." : "Press <kbd>E</kbd> or <kbd>Space</kbd> when the float goes under. <kbd>S</kbd> reels in.";
    const h = document.getElementById("ash-help");
    if (h.dataset.v !== help) { h.innerHTML = help; h.dataset.v = help; }
    g.tackle?.updateHud?.(c);   // tackle: the rod's green band, the rod and lure chips
  }

  updateMealChip() {
    const el = this.mealEl; if (!el) return;
    const on = !!this.meal;
    el.classList.toggle("on", on);
    if (!on) return;
    const m = Math.ceil(this.meal.left / 60), key = `${this.meal.id}:${m}`;
    if (el.dataset.k === key) return;
    el.dataset.k = key;
    el.innerHTML = `${dishSvg(this.meal.id, 34)}<span>${this.perks().map((p) => PERKS[p].name).join(" · ")}<i>${m} min</i></span>`;
  }

  // --- cooking ----------------------------------------------------------
  fishCount() { return this.creel.filter((f) => !SPECIES_BY_ID[f.id]?.junk).length; }

  cook(r) {
    track("first-use", { feature: "cooking" });
    const g = this.game;
    if (!canCook(r, this.pantry, this.fishCount())) return false;
    const p = useForage(r, this.pantry); if (!p) return false;
    this.pantry = p;
    // Cook the smallest fish first; keep the prize ones for the cooks.
    for (let k = 0; k < (r.need.fish || 0); k++) {
      let i = -1; this.creel.forEach((f, j) => { if (i < 0 || f.kg < this.creel[i].kg) i = j; });
      if (i >= 0) this.creel.splice(i, 1);
    }
    this.meal = { id: r.id, left: r.minutes * 60 };
    this.cooked++;
    g.hud.card(`${dishSvg(r.id, 96)}<div class="kicker">Supper by the fire</div><b>${esc(r.name)}</b><span>${r.perks.map((x) => `${PERKS[x].name}: ${PERKS[x].text}`).join(" ")} For ${r.minutes} minutes on the river.</span>`);
    g.audio?.judgment?.("perfect");
    g.journal?.feat?.("camp-cook");
    g.save?.soon();
    g.coop?.onCook?.(r);   // co-op: party members at this fire share the meal (game/coop.js)
    return true;
  }

  wish(c) {
    const g = this.game, i = g.places.camps.indexOf(c), day = Math.floor(g.dayCount || 0);
    const w = cookWants(i, day, campWater(c));
    return w && { ...w, sp: SPECIES_BY_ID[w.species], done: this.served[c.id] === day };
  }

  give(c) {
    const g = this.game, w = this.wish(c);
    if (!w || w.done) return false;
    const i = this.creel.findIndex((f) => f.id === w.species);
    if (i < 0) return false;
    this.creel.splice(i, 1);
    this.served[c.id] = Math.floor(g.dayCount || 0);
    g.journal?.earn?.(w.pay, `the cook at ${c.name} is delighted`);
    g.save?.soon();
    return true;
  }

  // --- the market at Saltmouth (0.4.0) ------------------------------------
  wanted() { return marketWants(Math.floor(this.game.dayCount || 0)); }
  price(f) { return fishPrice(SPECIES_BY_ID[f.id], f.kg, f.id === this.wanted()); }

  // Sell the creel's fish at index i (or every fish, i = "all"). Returns the pay.
  sell(i) {
    const g = this.game, pick = i === "all" ? this.creel.map((_, k) => k) : [i];
    let pay = 0, n = 0;
    for (const k of pick.sort((a, b) => b - a)) {
      const f = this.creel[k];
      if (!f) continue;
      pay += this.price(f); n++;
      this.creel.splice(k, 1);
    }
    if (!n) return 0;
    track("first-use", { feature: "market" });
    this.sold += n; this.takings += pay;
    g.journal?.earn?.(pay, n > 1 ? `${n} fish sold at Saltmouth` : "sold at Saltmouth");
    g.audio?.play?.("unlock");
    if (this.sold >= 10) g.journal?.feat?.("fishmonger");
    g.save?.soon();
    return pay;
  }

  // The catch log for the journal.
  journalHtml() {
    const fish = SPECIES.filter((s) => !s.junk), have = fish.filter((s) => this.log[s.id]).length;
    const tiles = SPECIES.map((s) => {
      const L = this.log[s.id];
      if (s.junk && !L) return "";
      const where = s.waters.map((w) => WATERS[w].name).join(", ");
      const when = s.when === "any" ? "" : ` · ${s.when === "dusk" ? "at dusk and dawn" : s.when === "night" ? "after dark" : "by day"}`;
      return `<div class="tile ${L ? "" : "locked"}" tabindex="0" title="${esc(L ? s.text : `Lives in ${where}${when}`)}">${fishSvg(s, !!L, 88)}<b>${L ? esc(s.name) : "Unknown"}</b><span class="small">${L ? (s.junk ? `${L.n} found` : `${L.n} caught · best ${L.best.toFixed(2)} kg`) : esc(cap(`${where}${when}`))}</span></div>`;
    }).join("");
    return `<h3>Catch log <span class="small">${have} of ${fish.length} fish · ${this.cooked} meals cooked${this.sold ? ` · ${this.sold} sold for ${this.takings}` : ""}</span></h3><div class="tiles">${tiles}</div>`;
  }
}

// The fire: cook, give the cook their fish, rest, or open the camp menu.
class FirePanel {
  constructor(ashore, root) {
    this.ashore = ashore; this.game = ashore.game;
    this.el = document.createElement("div");
    this.el.className = "panel ash-firepanel";
    this.el.addEventListener("pointerdown", (e) => { if (e.target === this.el) this.close(); });
    root.appendChild(this.el);
  }
  isOpen() { return this.el.classList.contains("open"); }
  openAt(c) { this.camp = c; this.render(); this.el.classList.add("open"); this.game.paused = true; this.el.querySelector(".btn")?.focus(); }
  open() { if (this.camp) this.openAt(this.camp); }
  close() { this.el.classList.remove("open"); this.game.paused = false; this.game.canvas?.focus?.(); }
  render() {
    const A = this.ashore, g = this.game, c = this.camp;
    const fish = A.fishCount(), w = A.wish(c);
    const creel = A.creel.length ? A.creel.map((f) => { const s = SPECIES_BY_ID[f.id]; return `<div class="ash-mini">${fishSvg(s, true, 54)}<span>${esc(s.name)}<i>${f.kg.toFixed(2)} kg</i></span></div>`; }).join("") : `<p class="small">Empty. Walk to the water's edge and cast a line.</p>`;
    const pantry = Object.keys(FORAGE).map((k) => `<span class="ash-chip ${A.pantry[k] ? "" : "none"}" title="${FORAGE[k].name}">${forageSvg(k)}<b>${A.pantry[k] || 0}</b></span>`).join("");
    const FISH = '<svg viewBox="0 0 24 14" style="width:22px;height:13px"><path d="M2 7C5 2 13 2 17 7 13 12 5 12 2 7zM17 7l6-5v10z" fill="#c9a26a"/></svg>';
    const needs = (r) => Object.entries(r.need).map(([k, n]) => `<span class="ash-need" title="${k === "fish" ? `${n} fish` : k === "forage" ? `${n} more of anything foraged` : `${n} ${FORAGE[k].name.toLowerCase()}`}">${k === "fish" ? FISH : k === "forage" ? '<i>any</i>' : forageSvg(k, 18)}<b>${n}</b></span>`).join("");
    const recipes = RECIPES.map((r) => {
      const ok = canCook(r, A.pantry, fish);
      return `<button class="tile ${ok ? "" : "locked"}" data-cook="${r.id}" ${ok ? "" : "disabled"}>${dishSvg(r.id)}<b>${esc(r.name)}</b><span class="ash-needs">${needs(r)}</span><span class="small ash-perks">${r.perks.map((p) => PERKS[p].name).join(" · ")} · ${r.minutes} min</span></button>`;
    }).join("");
    const meal = A.meal ? `<p class="small">You've eaten: <b>${esc(RECIPES.find((r) => r.id === A.meal.id)?.name || "")}</b>, ${Math.ceil(A.meal.left / 60)} min left. A new meal replaces it.</p>` : `<p class="small">A meal gives you a perk on the river. It wears off after a few minutes of paddling.</p>`;
    const wishHtml = w ? `<div class="ash-wish">${fishSvg(w.sp, true, 64)}<div><b>The cook wants a ${esc(w.sp.name)}</b><br><span class="small">${w.done ? "Served today. Come back tomorrow." : `${w.pay} pay. ${esc(w.sp.text)}`}</span></div>${w.done ? "" : (A.creel.some((f) => f.id === w.species) ? `<button class="btn" id="ash-give">Give</button>` : `<span class="small">Catch one first</span>`)}</div>` : "";
    // Saltmouth has a market: sell what you carry (today's wanted fish fetches double).
    let market = "";
    if (c.id === "town") {
      const want = SPECIES_BY_ID[A.wanted()];
      const rows = A.creel.map((f, i) => { const s = SPECIES_BY_ID[f.id], p = A.price(f); return `<div class="ash-mini">${fishSvg(s, true, 54)}<span>${esc(s.name)}<i>${f.kg.toFixed(2)} kg${f.id === want.id ? " · wanted" : ""}</i></span><button class="btn ghost" data-sell="${i}">Sell · ${p}</button></div>`; }).join("");
      const total = A.creel.reduce((a, f) => a + A.price(f), 0);
      market = `<h3>The fishmonger <span class="small">creel ${A.creel.length}/${A.creelSize()}</span></h3><div class="ash-wish">${fishSvg(want, true, 64)}<div><b>Wanted today: ${esc(want.name)}</b><br><span class="small">Fetches double. The rest sell at the going rate.</span></div></div>
        ${A.creel.length ? `<div class="ash-creel ash-market">${rows}</div><div class="row"><button class="btn" id="ash-sellall">Sell the lot · ${total}</button></div>` : `<p class="small">Nothing to sell. Bring fish from any water.</p>`}`;
    }
    const tackle = g.tackle?.fireHtml?.(c) || "";   // tackle (0.5.0): the shop at Saltmouth (under the market), the tackle box elsewhere
    this.el.innerHTML = `<div class="card"><button class="btn ghost close" data-x>Done</button><h2>By the fire · ${esc(c.name)}</h2>
      ${meal}
      ${market || `<h3>Creel <span class="small">${A.creel.length}/${A.creelSize()}</span></h3><div class="ash-creel">${creel}</div>`}
      ${market ? tackle : ""}
      <div class="ash-pantry">${pantry}</div>
      <h3>Cook</h3><div class="tiles">${recipes}</div>
      ${wishHtml}
      ${market ? "" : tackle}
      ${g.coop?.fireHtml?.(c) || ""}
      <div class="row" style="margin-top:12px"><button class="btn ghost" id="ash-rest">Rest until ${g.restUntil?.() ?? (g.night > 0.5 ? "morning" : "evening")}</button><button class="btn ghost" id="ash-camp">Camp menu</button></div></div>`;
    this.el.querySelector("[data-x]").onclick = () => this.close();
    g.coop?.bindFire?.(this.el);   // co-op: give a fish to a party member at this fire (game/coop.js)
    this.el.querySelectorAll("[data-cook]").forEach((b) => (b.onclick = () => { A.cook(RECIPES.find((r) => r.id === b.dataset.cook)); this.render(); }));
    this.el.querySelectorAll("[data-sell]").forEach((b) => (b.onclick = () => { A.sell(+b.dataset.sell); this.render(); }));
    const all = this.el.querySelector("#ash-sellall"); if (all) all.onclick = () => { A.sell("all"); this.render(); };
    g.tackle?.bindFire?.(this.el, c, () => this.render());   // tackle: the shop / tackle box
    const give = this.el.querySelector("#ash-give"); if (give) give.onclick = () => { A.give(c); this.render(); };
    this.el.querySelector("#ash-rest").onclick = () => { g.restAt(c); this.render(); };
    this.el.querySelector("#ash-camp").onclick = () => { this.close(); g.hud.panels.camp?.openAt(c, "camp"); };
  }
}

const CSS = `
.ash-fish { position: absolute; left: 50%; bottom: calc(max(16px, env(safe-area-inset-bottom)) + 96px); transform: translate(-50%, 10px); width: min(360px, calc(100vw - 32px)); background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 10px 14px 12px; display: grid; gap: 8px; opacity: 0; pointer-events: none; transition: .25s; text-align: center; }
.ash-fish.on { opacity: 1; pointer-events: auto; transform: translate(-50%, 0); }
#ui:has(.pad.on) .ash-fish { bottom: calc(max(16px, env(safe-area-inset-bottom)) + 150px); }
.ash-state { font-weight: 700; font-size: 16px; }
.ash-fish[data-state="bite"] .ash-state { color: #ffd166; animation: ash-pulse .3s infinite alternate; }
.ash-fish[data-state="landed"] .ash-state { color: #9be7c4; }
.ash-fish.surge .ash-state { color: #ff9a6a; }
@keyframes ash-pulse { to { transform: scale(1.12); } }
.ash-meter { position: relative; height: 14px; border-radius: 7px; background: linear-gradient(90deg, #4b6a7a 0%, #36505e 30%, #36505e 80%, #c8432c 100%); overflow: hidden; }
.ash-zone { position: absolute; top: 0; bottom: 0; background: #5ec26a; opacity: .85; }
#ash-needle { position: absolute; top: -3px; bottom: -3px; width: 4px; margin-left: -2px; background: #fff; border-radius: 2px; box-shadow: 0 0 6px #000a; transition: left .05s linear; }
.ash-fish:not([data-state="fight"]) .ash-meter { opacity: .35; }
.ash-track { display: flex; align-items: center; gap: 6px; }
.ash-reelicon { width: 20px; height: 20px; fill: none; stroke: var(--ink); stroke-width: 2; flex: none; }
.ash-run { position: relative; flex: 1; height: 4px; background: repeating-linear-gradient(90deg, #fff6 0 6px, transparent 6px 10px); border-radius: 2px; }
#ash-fishdot { position: absolute; top: -8px; width: 30px; height: 18px; margin-left: -8px; }
#ash-fishdot svg { width: 30px; height: 18px; display: block; }
.ash-fish.surge #ash-fishdot { animation: ash-wag .12s infinite alternate; }
@keyframes ash-wag { to { transform: translateY(-3px) rotate(-8deg); } }
.ash-help kbd { background: #fff2; border: 1px solid #fff4; border-bottom-width: 3px; border-radius: 6px; padding: 0 6px; font-family: var(--font); font-size: 12px; }
.ash-firepanel .tile .small { display: block; }
.ash-row { display: flex; gap: 8px; justify-content: center; }
.ash-btn { min-width: 150px; min-height: 48px; font-size: 16px; touch-action: none; user-select: none; -webkit-user-select: none; }
.ash-fish[data-state="bite"] .ash-btn { background: #ffd166; color: #222; }
.ash-help { opacity: .8; }
.ash-meal { position: absolute; left: max(12px, env(safe-area-inset-left)); top: 128px; display: none; align-items: center; gap: 6px; background: var(--panel); border: 1px solid #ffd16655; color: var(--ink); border-radius: 999px; padding: 2px 12px 2px 4px; font: 600 12px var(--font); cursor: pointer; }
.ash-meal.on { display: flex; }
.ash-meal i { display: block; font-style: normal; font-weight: 400; opacity: .7; }
.ash-meal span { text-align: left; line-height: 1.2; }
.ash-creel { display: flex; flex-wrap: wrap; gap: 8px; }
.ash-market { margin-top: 8px; }
.ash-market .ash-mini { flex-direction: column; align-items: flex-start; }
.ash-market .ash-mini .btn { padding: 4px 10px; min-height: 36px; }
.ash-mini { display: flex; align-items: center; gap: 4px; background: #0003; border-radius: 10px; padding: 2px 10px 2px 4px; font-size: 13px; }
.ash-mini i { display: block; font-style: normal; opacity: .7; font-size: 12px; }
.ash-pantry { display: flex; gap: 8px; margin: 10px 0 2px; flex-wrap: wrap; }
.ash-chip { display: flex; align-items: center; gap: 2px; background: #0003; border-radius: 999px; padding: 2px 10px 2px 4px; }
.ash-chip.none { opacity: .45; }
.ash-wish { display: flex; align-items: center; gap: 10px; margin-top: 12px; padding: 8px 12px; border: 1px dashed #ffd16655; border-radius: 12px; }
.ash-wish > div { flex: 1; }
.ash-perks { color: #ffd166; }
.ash-needs { display: flex; gap: 4px; justify-content: center; flex-wrap: wrap; margin: 2px 0; }
.ash-need { display: inline-flex; align-items: center; gap: 1px; background: #0004; border-radius: 999px; padding: 1px 7px 1px 3px; font-size: 12px; }
.ash-need i { font-style: normal; font-size: 11px; opacity: .8; padding: 0 2px; }
.cardpop .fishart, .cardpop .dishart { justify-self: center; }
`;
