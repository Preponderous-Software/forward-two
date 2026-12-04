// The coast past Saltmouth, in play (0.5.0): the tide, the swell, the sea
// caves, the seals, and Wren's coast errands. The coast itself is generated
// in world/coast.js; the errand rules are in game/coast-errands.js (pure).
//
// Each tick this sets world.tide (sea level, m) and world.seaT (the swell's
// clock), which waterAt() and the boat sim read. It also lifts the sea mesh
// with the tide, draws the surf at the tide line and swell on open water,
// and floats a boat the tide has left on the sand (or a closing cave has
// shut on) back to the nearest water.
//
// Hooks in shared code (each one line, marked "0.5.0 coast"): game.js
// creates it, ticks and draws it; save.js keeps data() under `coast`;
// hud.js shows hudSub() under the place name; places.js names the water
// (coastRegion) and places COAST_PLACES; ashore.js and journal.js ask
// seaAt(); panels.js shows journalHtml() and drawMap().
import { MeshBuilder } from "../render/meshes.js";
import { POINT_SOFT, PRIM } from "../render/bridge.js";
import { heightAt, waterAt } from "../world/terrain.js";
import { clamp, smoothstep } from "../world/noise.js";
import { mulberry32 } from "../world/rng.js";
import { tideLevel, tideState, caveOpenAt, hoursToOpen, caveAt, seaAt, coastRegion, swellAmp, nearestWet, toCoast, fromCoast, COAST_PLACES, CAVE_ROOF, CAVE_CLEAR, TIDE } from "../world/coast.js";
import { WREN_COAST, normalizeCoast, coastOthers, nextErrand, stepErrand, sealCount } from "./coast-errands.js";
import { ART } from "../ui/badges.js";

// Badge art for the coast's places and feats (journal tiles, found cards).
Object.assign(ART, {
  strand: '<path d="M12 40c8-3 14 3 20 0s12-3 20 0" stroke="#8be0ff"/><path d="M12 46h40" stroke="#f0d8a0"/><path d="M24 30a6 6 0 0 1 12 0z" stroke="#ffd1a8"/>',
  cove: '<path d="M14 44V30a18 18 0 0 1 36 0v14" stroke="#bbb"/><path d="M22 44c4-3 8 3 12 0s8-3 10 0" stroke="#8be0ff"/>',
  islet: '<path d="M18 40l8-14 6 6 6-10 8 18z" stroke="#bbb"/><path d="M12 46c8-4 32-4 40 0" stroke="#8be0ff"/>',
  seacave: '<path d="M12 44V28c0-10 40-10 40 0v16" stroke="#bbb"/><path d="M22 44V34a10 8 0 0 1 20 0v10" stroke="#ddd"/><path d="M14 46c6-3 12 3 18 0s12-3 18 0" stroke="#8be0ff"/>',
  tide: '<path d="M14 26c6-6 12 6 18 0s12 6 18 0" stroke="#8be0ff"/><path d="M14 40c6-6 12 6 18 0s12 6 18 0" stroke="#4cc3ff"/><path d="M32 12v8M28 16l4 4 4-4" stroke="#ffd166"/>',
});

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ROCK = [0.4, 0.38, 0.35], ROCK_D = [0.3, 0.28, 0.26];
const NAME = Object.fromEntries(COAST_PLACES.map((p) => [p.id, p.name]));

export class Tide {
  constructor(game) {
    this.game = game;
    const w = game.world;
    this.ok = !!(w.coast && w.tidal);
    this.restore(null);   // done, active, passed (the saved state)
    this.caves = [];      // the caves' layout (see layout())
    this.mat = new Float32Array(16); this.mat[0] = this.mat[5] = this.mat[10] = this.mat[15] = 1;
    this.dryFor = 0; this.near = {}; this.inCave = null; this.checkT = 0;
    if (!this.ok) return;
    this.tick(0);
    this.layout();
    try { this.build(); } catch (e) { console.warn("tide: meshes", e); }
    // The surf is drawn at the tide line here; game.js's fixed surf line
    // (render/effects.js surfLine) stood at mean sea level.
    game.surf = [];
  }

  days() { const g = this.game; return (g.dayCount || 0) + (g.clock || 0); }

  // Clock time (HH:MM) some game hours from now.
  at(hours) {
    const m = Math.round((((this.game.clock || 0) * 24 + hours) % 24) * 60) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  }

  hoursToClose() {
    const d = this.days();
    for (let h = 0; h < TIDE.period; h += 0.05) if (!caveOpenAt(tideLevel(d + h / 24))) return h;
    return 0;
  }

  // Where things stand: cave mouths and rock spans, the float, the seals, the surf.
  layout() {
    const w = this.game.world, C = w.coast, rnd = mulberry32(w.seed * 71 + 5);
    this.caves = C.caves.map((cv) => {
      const len = Math.hypot(cv.bx - cv.ax, cv.bz - cv.az), dx = (cv.bx - cv.ax) / len, dz = (cv.bz - cv.az) / len;
      let t0 = 1, t1 = 0;
      for (let t = 0; t <= 1; t += Math.min(0.02, w.cell / len / 3)) {
        if (caveAt(w, cv.ax + dx * len * t, cv.az + dz * len * t)?.id === cv.id) { t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
      }
      if (t1 < t0) { t0 = 0.4; t1 = 0.6; }
      const P = (t) => ({ x: cv.ax + dx * len * t, z: cv.az + dz * len * t });
      return { ...cv, name: NAME[cv.id], len, dx, dz, t0, t1, mouthA: P(Math.max(0, t0 - 0.12)), mouthB: P(Math.min(1, t1 + 0.12)), mid: P((t0 + t1) / 2) };
    });
    const L = C.lagoon;
    this.float = fromCoast(C.size, L.y + L.R * 0.2, L.e + L.R * 0.45);
    this.light = this.game.places?.landmarks?.find((l) => l.id === "lighthouse") || null;
    // Seals: spots on Seal Isle's rocks a little above mean water; they lie
    // there at low tide and swim off it as the water comes up.
    const seal = C.islands.find((i) => i.id === "coast-seal");
    this.seals = [];
    if (seal) for (let k = 0; k < 40 && this.seals.length < 11; k++) {
      const a = rnd() * Math.PI * 2, r = 0.95 + rnd() * 0.25;
      const ua = Math.cos(a) * r * seal.ra, ub = Math.sin(a) * r * seal.rb, cr = Math.cos(seal.rot), sr = Math.sin(seal.rot);
      const p = fromCoast(C.size, seal.y + ua * cr + ub * sr, seal.e - ua * sr + ub * cr), h = heightAt(w, p.x, p.z);
      if (h > -0.9 && h < 1.4 && !caveAt(w, p.x, p.z)) this.seals.push({ ...p, h, ph: rnd() * 6.28, yaw: rnd() });
    }
    // Surf candidates: shore points between low and high water.
    const step = Math.max(6, w.cell), S = w.size;
    this.surf = [];
    for (let z = S * 0.55; z <= S; z += step) for (let x = S * 0.55; x <= S; x += step) {
      const h = heightAt(w, x, z);
      if (h < -1.3 || h > 1.3) continue;
      const i = Math.round(x / w.cell), j = Math.round(z / w.cell);
      if (!w.tidal[Math.min(w.n - 1, j) * w.n + Math.min(w.n - 1, i)]) continue;
      const g = Math.hypot(heightAt(w, x + step, z) - heightAt(w, x - step, z), heightAt(w, x, z + step) - heightAt(w, x, z - step)) / (2 * step);
      if (g < 0.004) continue;
      this.surf.push({ x, z, h, band: clamp(0.18 + g * step * 0.5, 0.18, 0.6), ph: (x * 0.013 + z * 0.011) % 6.28 });
    }
  }

  // The caves' roofs and the tide posts at their mouths.
  build() {
    const g = this.game, w = g.world, b = new MeshBuilder(), rnd = mulberry32(w.seed * 13 + 77);
    for (const cv of this.caves) {
      const yaw = Math.atan2(cv.dz, cv.dx), side = cv.w / 2 + w.cell * 0.7, nx = -cv.dz, nz = cv.dx;
      const ta = Math.max(0, cv.t0 - (w.cell * 0.6) / cv.len), tb = Math.min(1, cv.t1 + (w.cell * 0.6) / cv.len);
      const seg = Math.max(2.5, w.cell * 0.5) / cv.len;
      for (let t = ta; t < tb; t += seg) {
        const tm = Math.min(tb, t + seg), x = cv.ax + cv.dx * cv.len * (t + tm) / 2, z = cv.az + cv.dz * cv.len * (t + tm) / 2;
        const off = side + w.cell * 0.6;
        const top = Math.max(CAVE_ROOF + 2.2, Math.min(heightAt(w, x + nx * off, z + nz * off), heightAt(w, x - nx * off, z - nz * off)) + 0.4);
        const hy = (top - CAVE_ROOF) / 2;
        b.box(x, CAVE_ROOF + hy, z, (tm - t) * cv.len / 2 + 0.3, hy, side, ROCK_D, yaw, [0.3, 0.36, 0.2]);
      }
      // Craggy portals.
      for (const t of [ta, tb]) {
        const x = cv.ax + cv.dx * cv.len * t, z = cv.az + cv.dz * cv.len * t;
        for (let q = -2; q <= 2; q++) b.rock(x + nx * q * side * 0.45, CAVE_ROOF + 1.2 + (2 - Math.abs(q)) * 0.5, z + nz * q * side * 0.45, 1.4 + rnd() * 0.8, ROCK, rnd);
      }
      // A tide post by each mouth: white below the mark, red bands above.
      // While the water is below the red, a boat fits under the roof.
      for (const m of [cv.mouthA, cv.mouthB]) {
        const px = m.x + nx * (side + 1.2), pz = m.z + nz * (side + 1.2), mark = CAVE_ROOF - CAVE_CLEAR;
        b.box(px, (mark - 3.5) / 2, pz, 0.18, (mark + 3.5) / 2, 0.18, [0.92, 0.92, 0.88], yaw);
        for (let k = 0; k < 4; k++) b.box(px, mark + 0.35 + k * 0.7, pz, 0.19, 0.35, 0.19, k % 2 ? [0.95, 0.95, 0.92] : [0.85, 0.16, 0.12], yaw);
        b.box(px, mark + 3.0, pz, 0.32, 0.08, 0.32, [0.2, 0.2, 0.22], yaw);
      }
    }
    if (b.nv) g.bridge.mesh(b.build());
  }

  // --- each tick -----------------------------------------------------------
  tick(dt) {
    const g = this.game, w = g.world;
    if (!this.ok) return;
    const days = this.days();
    w.tide = tideLevel(days);
    w.seaT = g.time || 0;
    const b = g.boat;
    if (!b || dt <= 0) return;
    if (!g.walker?.active) {
      this.unstrand(b, dt);
      this.caveWatch(b);
    }
    this.errands(dt);
    if ((this.checkT -= dt) <= 0) {
      this.checkT = 1;
      const j = g.journal;
      if (j && COAST_PLACES.every((p) => j.has(p.id))) j.feat("coastwise");
    }
  }

  // Whether (x, z) is on or next to a cell the tide reaches (world.tidal).
  tidalNear(x, z) {
    const w = this.game.world, T = w.tidal;
    if (!T) return false;
    const i = Math.round(x / w.cell), j = Math.round(z / w.cell);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, c = j + dj;
      if (a >= 0 && c >= 0 && a < w.n && c < w.n && T[c * w.n + a]) return true;
    }
    return false;
  }

  wet(x, z) { const w = this.game.world, l = waterAt(w, x, z); return !Number.isNaN(l) && heightAt(w, x, z) < l - 0.15; }

  // A boat on dry ground (the tide went out under it, a cave shut on it, or
  // an old save's spot is now land) floats off to the nearest water.
  unstrand(b, dt) {
    if (!this.tidalNear(b.x, b.z) || this.wet(b.x, b.z)) { this.dryFor = 0; return; }   // only on the coast: rivers have their own banks
    if ((this.dryFor += dt) < 0.5) return;
    this.dryFor = 0;
    const p = nearestWet(this.game.world, b.x, b.z, 160, (x, z) => this.wet(x, z));
    if (!p) return;
    const g = this.game, inCave = !!caveAt(g.world, b.x, b.z);
    if (g.ashore?.cast?.boat) g.ashore.endCast?.();
    b.x = p.x; b.z = p.z; b.vx = b.vz = 0; b.spin = 0; b.moored = false;
    b.y = waterAt(g.world, p.x, p.z);
    g.hud?.toast?.(inCave ? "The tide is up to the roof: you scrape back out of the cave." : "The tide ran out under you. You push off the sand into deeper water.", 3.5);
  }

  // Approaching a cave: say whether it's open. Paddling right through one
  // counts for the feat and Wren's errands.
  caveWatch(b) {
    const g = this.game, w = g.world, open = caveOpenAt(w.tide || 0);
    for (const cv of this.caves) {
      const d = Math.min(Math.hypot(b.x - cv.mouthA.x, b.z - cv.mouthA.z), Math.hypot(b.x - cv.mouthB.x, b.z - cv.mouthB.z));
      if (d < 60 && !this.near[cv.id]) {
        this.near[cv.id] = true;
        g.hud?.toast?.(open ? `${cv.name} is open: low water. It shuts about ${this.at(this.hoursToClose())}.` : `${cv.name} is shut: the tide is too high for its roof. It opens about ${this.at(hoursToOpen(this.days()))}.`, 4.5);
      } else if (d > 140) this.near[cv.id] = false;
    }
    const cv = caveAt(w, b.x, b.z);
    // Which end of the rock a point is at; entering, the end it came from.
    const sideOf = (c, p) => Math.sign((p.x - c.mid.x) * c.dx + (p.z - c.mid.z) * c.dz) || 1;
    if (cv && !this.inCave) { const c = this.caves.find((q) => q.id === cv.id); this.inCave = { c, side: sideOf(c, this.lastOut || b) }; }
    else if (!cv && this.inCave) {
      const { c, side } = this.inCave;
      this.inCave = null;
      if (sideOf(c, b) !== side) this.throughCave(c);
    }
    if (!cv) this.lastOut = { x: b.x, z: b.z };
  }

  throughCave(c) {
    const g = this.game;
    if (!this.passed.includes(c.id)) { this.passed.push(c.id); g.save?.soon?.(); }
    g.hud?.flash?.(`Through ${c.name}!`, 1.6);
    g.journal?.feat?.("low-water");
    this.event({ kind: "cave", id: c.id });
  }

  // --- Wren's errands --------------------------------------------------------
  state() { return { done: this.done, active: this.active, caves: this.passed }; }
  setState(s) { this.done = s.done; this.active = s.active; this.passed = s.caves; }

  event(ev) {
    const g = this.game, before = this.active;
    const extra = { seals: sealCount(g.world.seed, g.dayCount || 0) };
    const r = stepErrand(this.state(), ev, extra);
    if (!r.said) return;
    this.setState(r.state);
    const def = WREN_COAST.find((e) => e.id === before.id);
    if (r.said === "step") {
      const what = def.id === "kettle-float" ? `<b>Wren's cork float</b><span>Wedged in the rocks, just as she said. Take it back to the light.</span>`
        : `<b>${this.active.seals} seals</b><span>Hauled out on the rocks of Seal Isle, watching you go by. Tell Wren at the light.</span>`;
      g.hud?.card?.(`<div class="kicker">${esc(def.title)}</div>${what}`);
      g.audio?.judgment?.("good");
    } else {
      this.away = false;
      g.journal?.earn?.(def.pay, null);
      g.hud?.card?.(`<div class="kicker">Wren's errand done · +${def.pay} pay</div><b>${esc(def.title)}</b><span>${def.id === "kettle-float" ? "Wren turns the old float over in her hands and doesn't say anything for a while. Then she puts the kettle on." : "Wren writes the number in her log, in her careful hand, under last year's."}</span>`);
      g.audio?.judgment?.("perfect");
    }
    g.save?.soon?.();
  }

  errands() {
    const g = this.game, p = g.pos?.() || g.boat, j = g.journal;
    if (!this.light || !p) return;
    const dl = Math.hypot(p.x - this.light.x, p.z - this.light.z), atLight = dl < 50;
    if (dl > 120) this.away = true;   // the next errand waits until you have been away and come back
    if (atLight && !this.active && this.away !== false) {
      const next = nextErrand(this.state(), j?.has?.("lighthouse"));
      if (next && !g.hud?.anyOpen?.()) {
        this.active = { id: next.id, stage: 0 };
        g.hud?.card?.(`<div class="kicker">Wren, at the light</div><b>${esc(next.title)}</b><span>${esc(next.letter)}</span>`);
        g.save?.soon?.();
      }
      return;
    }
    const a = this.active;
    if (!a) return;
    if (a.id === "kettle-float" && a.stage === 0 && !g.walker?.active && Math.hypot(p.x - this.float.x, p.z - this.float.z) < 9) this.event({ kind: "found" });
    else if (a.stage === 1 && atLight) this.event({ kind: "home" });
  }

  // Where the active errand points: {x, z, y, name} or null.
  dest() {
    const a = this.active;
    if (!a) return null;
    if (a.stage === 1) return this.light ? { x: this.light.x, z: this.light.z, y: 1, name: "Saltmouth Light" } : null;
    if (a.id === "kettle-float") return { ...this.float, y: this.game.world.tide || 0, name: "Kettle Cove", float: true };
    const c = this.caves.find((q) => q.id === "coast-gate");
    return c ? { x: c.mid.x, z: c.mid.z, y: 0, name: c.name } : null;
  }

  // --- HUD, journal, map, save --------------------------------------------------
  // The line under the place name on the coast: the tide, a cave nearby, the errand.
  hudSub() {
    const g = this.game, w = g.world, b = g.boat;
    if (!this.ok || !b || g.walker?.active || g.caller?.rapid) return null;
    if (!coastRegion(w, b.x, b.z) && !seaAt(w, b.x, b.z)) return null;
    // Most useful first: on a phone the line is cut short after ~25 letters.
    const s = tideState(this.days()), parts = [];
    const open = caveOpenAt(w.tide || 0);
    for (const cv of this.caves) {
      if (Math.hypot(b.x - cv.mid.x, b.z - cv.mid.z) > 220) continue;
      parts.push(`${cv.name} ${open ? "open" : "shut"}`);
      break;
    }
    const d = this.dest();
    if (d) parts.push(`${d.float ? "float" : d.name} ${Math.round(Math.hypot(d.x - b.x, d.z - b.z))} m`);
    parts.push(s.rising ? `Tide rising · high ${this.at(s.toHigh)}` : `Tide falling · low ${this.at(s.toLow)}`);
    return parts.join(" · ");
  }

  journalHtml() {
    if (!this.ok) return "";
    const s = tideState(this.days()), open = caveOpenAt(this.game.world.tide || 0);
    const rows = WREN_COAST.map((e) => {
      const done = this.done.includes(e.id), now = this.active?.id === e.id;
      if (!done && !now) return "";
      return `<details class="item" ${now ? "open" : ""}><summary><b>${esc(e.title)}</b> <span class="tag">${done ? "done" : "now"}</span></summary><p class="small">${esc(e.letter)}</p>${now ? `<p><b>Goal:</b> ${esc(e.steps[this.active.stage])}</p>` : ""}</details>`;
    }).join("");
    const hint = !this.game.journal?.has?.("lighthouse") ? "Find Saltmouth Light: Wren has errands along the coast." : !this.active && this.done.length < WREN_COAST.length ? "Call in at Saltmouth Light: Wren has another errand." : "";
    return `<h3>The coast</h3><div class="list"><div class="item"><span><b>${s.rising ? "Rising" : "Falling"}</b> · low water ${this.at(s.toLow)} · high water ${this.at(s.toHigh)}<br><span class="small">The sea caves open near low water (about ${Math.round(((CAVE_ROOF - CAVE_CLEAR + TIDE.amp) / (2 * TIDE.amp)) * 100)}% of each tide); ${open ? "they are open now" : `next at ${this.at(hoursToOpen(this.days()))}`}. The red bands on the tide posts mean shut.</span></span></div>${rows}${hint ? `<div class="item"><span class="small">${esc(hint)}</span></div>` : ""}</div>`;
  }

  drawMap(ctx, k) {
    if (!this.ok) return;
    const open = caveOpenAt(this.game.world.tide || 0), j = this.game.journal;
    for (const cv of this.caves) {
      if (!j?.has?.(cv.id)) continue;
      ctx.beginPath(); ctx.arc(cv.mid.x * k, cv.mid.z * k, 7, 0, Math.PI * 2);
      ctx.fillStyle = open ? "#5ec26a" : "#c8432c"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#000a"; ctx.stroke();
    }
    const d = this.dest();
    if (d) { ctx.strokeStyle = "#8be0ff"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(d.x * k, d.z * k, 16 + Math.sin((this.game.time || 0) * 4) * 3, 0, Math.PI * 2); ctx.stroke(); }
  }

  restore(d) { const n = normalizeCoast(d); this.done = n.done; this.active = n.active; this.passed = n.caves; this.others = coastOthers(d); }
  data() {
    const o = this.others || { keys: {}, done: [], caves: [], active: null };   // a newer build's, handed back
    return { ...o.keys, done: [...this.done, ...o.done], active: this.active ? { ...this.active } : o.active, caves: [...this.passed, ...o.caves] };
  }

  // --- each frame ------------------------------------------------------------
  draw(R) {
    const g = this.game, w = g.world;
    if (!this.ok) return;
    const tide = w.tide || 0, t = g.time || 0, night = g.night || 0;
    // The sea rides the tide.
    if (g.seaSlot != null) { this.mat[13] = tide; g.bridge.transform(g.seaSlot, this.mat); }
    const cam = g.kit?.cam, cx = cam ? cam.tx : g.boat.x, cz = cam ? cam.tz : g.boat.z, lit = 1 - night * 0.55;
    // Surf where the water meets the shore now.
    for (const p of this.surf) {
      const dx = p.x - cx, dz = p.z - cz;
      if (dx * dx + dz * dz > 260 * 260 || Math.abs(p.h - tide) > p.band) continue;
      const k = 0.5 + 0.5 * Math.sin(t * 0.9 + p.ph), edge = 1 - Math.abs(p.h - tide) / p.band;
      R.points.push(p.x, tide + 0.12, p.z, 3, 1.2 + k * 1.8, 0.95 * lit, 0.97 * lit, lit, (0.06 + 0.24 * k * k) * edge, POINT_SOFT);
    }
    // Swell: soft crests rolling in toward the shore, near the camera.
    const C = w.coast, here = toCoast(C.size, cx, cz), A0 = swellAmp(w, cx, cz);
    if (A0 > 0.08) {
      const k1 = (Math.PI * 2) / 30, w1 = (Math.PI * 2) / 7.5, step = g.detailLevel >= 1 ? 7 : 12;
      for (let m = Math.ceil(((here.e - 90) * k1 + t * w1 - Math.PI / 2) / (Math.PI * 2)); ; m++) {
        const e = (Math.PI / 2 + Math.PI * 2 * m + t * w1) / k1;
        if (e > here.e + 90) break;
        for (let y = here.y - 90; y <= here.y + 90; y += step) {
          const p = fromCoast(C.size, y, e);
          if (!seaAt(w, p.x, p.z)) continue;
          const A = swellAmp(w, p.x, p.z);
          if (A < 0.08) continue;
          R.points.push(p.x, tide + A + 0.05, p.z, 3, 2.6, 0.9 * lit, 0.95 * lit, lit, smoothstep(0.08, 0.4, A) * 0.22, POINT_SOFT);
        }
      }
    }
    // Seals: hauled out on the rocks above the water, or bobbing beside them.
    const bx = g.boat.x, bz = g.boat.z;
    for (const s of this.seals) {
      const d = Math.hypot(s.x - bx, s.z - bz);
      if (d > 220) continue;
      const out = s.h > tide + 0.05, bob = Math.sin(t * 1.3 + s.ph) * 0.06;
      if (out) {
        const lift = Math.sin(t * 0.4 + s.ph) > 0.85 ? 0.12 : 0;   // a head comes up now and then
        R.items.push(PRIM.SPHERE, s.x, s.h + 0.28, s.z, 0.85, 0.3, 0.38, 0.36, 0.33, 0.3);
        R.items.push(PRIM.SPHERE, s.x + Math.cos(s.yaw) * 0.85, s.h + 0.42 + lift, s.z + Math.sin(s.yaw) * 0.85, 0.22, 0.2, 0.2, 0.3, 0.28, 0.26);
      } else R.items.push(PRIM.SPHERE, s.x + Math.sin(t * 0.2 + s.ph) * 2, tide + 0.12 + bob, s.z + Math.cos(t * 0.2 + s.ph) * 2, 0.2, 0.2, 0.22, 0.3, 0.28, 0.26);
    }
    // The errand: the float glints in Kettle Cove; a beacon over the light.
    const d = this.dest();
    if (d) {
      const dd = Math.hypot(d.x - bx, d.z - bz);
      if (d.float) {
        const bob = Math.sin(t * 2) * 0.08;
        if (dd < 200) R.items.push(PRIM.SPHERE, d.x, tide + 0.15 + bob, d.z, 0.35, 0.3, 0.35, 0.85, 0.25, 0.2);
        if (dd < 120) R.points.push(d.x, tide + 0.9 + bob, d.z, 30, 1, 0.6, 1, 0.75, 0.6 + 0.4 * Math.sin(t * 4), POINT_SOFT);
      } else if (dd > 30) for (let k = 0; k < 8; k++) R.points.push(d.x, (d.y || 0) + 6 + k * 4 + Math.sin(t * 2 + k) * 0.5, d.z, 16 - k, 2.2, 0.55, 0.85, 1, 0.7 - k * 0.06, POINT_SOFT);
    }
  }
}
