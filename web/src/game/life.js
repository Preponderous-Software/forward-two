// A living valley: weather (game/weather.js), river folk (game/folk.js) and
// the keepers' errands (game/errands.js), wired to the game in one place.
// game.js makes one Life after the camps are built and calls its tick and
// draw with the other systems; save.js stores data() under `life`.
//
// Save field `life` (optional; a save without it loads with defaults):
//   { errands: {rep: {campId: stars}, done, taken: [ids], pennant: campId|null, active: errand|null},
//     weathered: ["rain"|"fog"|"wind", ...] }
import { Weather } from "./weather.js";
import { Folk } from "./folk.js";
import { Errands } from "./errands.js";
import { MeshBuilder } from "../render/meshes.js";
import { boatMatrix } from "../render/boats.js";
import { ART } from "../ui/badges.js";

// Badge art for the new feats.
Object.assign(ART, {
  cloud: '<path d="M20 36a7 7 0 010-14 9 9 0 0117 2 6 6 0 013 12z" stroke="#cfe"/><path d="M24 42l-2 6M32 42l-2 6M40 42l-2 6" stroke="#8be0ff"/>',
  pennant: '<path d="M22 14v36" stroke="#ddd"/><path d="M24 16l22 7-22 8z" stroke="#ff7a2f"/>',
});

const KINDS = ["rain", "fog", "wind"];

export function normalizeLife(d) {
  const o = d && typeof d === "object" && !Array.isArray(d) ? d : {};
  return { errands: o.errands, weathered: Array.isArray(o.weathered) ? o.weathered.filter((k) => KINDS.includes(k)) : [] };
}

const WICON = {
  rain: '<path d="M6 13a4 4 0 010-8 5 5 0 019.6 1.5A3.5 3.5 0 0117 13z"/><path d="M8 16l-1 3M12 16l-1 3M16 16l-1 3"/>',
  fog: '<path d="M4 9h16M2 13h18M5 17h14"/>',
  wind: '<path d="M3 9h11a3 3 0 10-3-3M3 14h15a3 3 0 11-3 3"/>',
  swell: '<path d="M3 15c3-3 6 3 9 0s6 3 9 0"/><path d="M12 11V4M9 7l3-3 3 3"/>',
};

export class Life {
  constructor(game) {
    this.game = game;
    this.weather = game.weather = new Weather(game);
    this.folk = game.folk = new Folk(game);
    this.errands = game.errands = new Errands(game);
    this.weathered = new Set();
    this.m = new Float32Array(16);
    this.hudAcc = 0;
  }

  build() { try { this.folk.build(); } catch (e) { console.warn("life: folk", e); } }

  restore(d) {
    const n = normalizeLife(d);
    this.errands.restore(n.errands);
    this.weathered = new Set(n.weathered);
    this.pennantChanged();
  }
  data() { return { errands: this.errands.data(), weathered: [...this.weathered] }; }

  // A kind of weather paddled through (for the Weathered feat).
  felt(kind) {
    if (this.weathered.has(kind)) return;
    this.weathered.add(kind);
    if (KINDS.every((k) => this.weathered.has(k))) this.game.journal?.feat?.("weathered");
    this.game.save?.soon?.();
  }

  onShuttle() { this.folk.onShuttle(); this.errands.onShuttle(); }

  tick(dt) {
    this.weather.tick(dt);
    this.folk.tick(dt);
    this.errands.tick(dt);
    this.hudAcc -= dt;
    if (this.hudAcc <= 0) { this.hudAcc = 0.5; this.hud(); }
  }

  draw(R, labels, dt) {
    this.weather.draw(R);
    this.folk.draw(R, labels, dt);
    this.errands.draw(R);
    this.drawPennant();
  }

  // ------------------------------------------------------------ the pennant

  pennantChanged() {
    const g = this.game, B = g.bridge;
    if (!B?.mesh) return;
    const camp = g.places?.camps?.find((c) => c.id === this.errands.pennant);
    if (this.pennantSlot != null) { B.removeMesh(this.pennantSlot); this.pennantSlot = null; }
    if (!camp) return;
    const b = new MeshBuilder();
    // A tall whip pole with a white hoist and a swallow-tailed pennant in the camp's colour.
    const col = camp.flag || [1, 1, 1], W = [0.96, 0.95, 0.9];
    b.frustum(0, 0, 0, 0.04, 0.025, 2.9, 5, [0.85, 0.85, 0.82]);
    for (const [p, c] of [[[[0, 2.85, 0], [0, 2.15, 0], [-0.3, 2.2, 0], [-0.3, 2.8, 0]], W], [[[-0.3, 2.8, 0], [-0.3, 2.2, 0], [-1.5, 2.35, 0], [-1.15, 2.5, 0], [-1.5, 2.66, 0]], col]]) {
      b.poly2(p, c);
    }
    this.pennantSlot = B.mesh(b.build());
  }

  drawPennant() {
    const g = this.game, b = g.boat;
    if (this.pennantSlot == null || this.pennantSlot < 0 || !b) return;
    const show = !b.swimming;
    if (show !== this.pennantShown) { this.pennantShown = show; g.bridge.visible?.(this.pennantSlot, show); }
    if (!show) return;
    const back = (b.spec?.len || 4) * 0.42, h = b.heading, t = g.time;
    const x = b.x - Math.cos(h) * back, z = b.z - Math.sin(h) * back;
    // The pennant streams astern, flutters, and swings with the sea wind.
    const wind = this.weather.local.wind, wd = this.weather.plan?.windDir ?? h;
    let yaw = h + Math.sin(t * 6) * 0.12 + Math.sin(t * 2.3) * 0.08;
    if (wind > 0.1) { let d = wd + Math.PI - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw += d * Math.min(1, wind); }
    boatMatrix(x, b.y + 0.35, z, yaw, 0, (b.roll || 0), 1, this.m);
    g.bridge.transform(this.pennantSlot, this.m);
  }

  // ------------------------------------------------------------ HUD

  // A weather chip by the clock and the errand line under the goal; both
  // appear only when there is something to say.
  hud() {
    if (typeof document === "undefined") return;
    const g = this.game;
    if (!this.chipEl) {
      const clock = document.getElementById("h-clock");
      if (!clock) return;
      this.chipEl = document.createElement("div");
      this.chipEl.className = "clock life-weather"; this.chipEl.hidden = true;
      clock.before(this.chipEl);
      const sub = document.getElementById("h-goal") || document.getElementById("h-sub");
      this.lineEl = document.createElement("div");
      this.lineEl.className = "where-goal life-errand"; this.lineEl.hidden = true;
      this.lineEl.style.color = "#7dffcf";
      sub?.after(this.lineEl);
    }
    const c = this.weather.chip(), key = c ? c.icon : "";
    if (key !== this.chipKey) {
      this.chipKey = key; this.chipEl.hidden = !c;
      if (c) { this.chipEl.title = c.title; this.chipEl.setAttribute("aria-label", c.title); this.chipEl.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="vertical-align:-4px">${WICON[c.icon]}</svg> ${c.title}`; }
    }
    const busy = g.caller?.rapid || g.races?.run;
    const line = !busy && this.errands.active ? `◆ ${this.errands.hudLine()}` : "";
    if (line !== this.lineText) { this.lineText = line; this.lineEl.textContent = line; this.lineEl.hidden = !line; }
  }
}
