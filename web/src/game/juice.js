// Game feel: the small reactions that make the river physical. Spray off a
// paddle blade as it bites, a plume at the foot of a drop, a burst over the
// bow when the boat punches a wave or a hole, a shower off a rock, confetti
// for a medal; the camera kicks on a drop and shakes on a hit; while the
// title card is up the camera drifts round the boat.
//
// Everything here is cosmetic: it never changes the sim, the clock or the
// save. The player's "Reduce motion" setting (game/settings.js) turns the
// camera shake, kicks and title drift off; particles stay (they are not motion
// of the view).
//
// Reusable from other systems (documented in docs/fun-pass/juice.md):
//   game.juice.burst(x, y, z, opts)   a particle burst (render/particles.js)
//   game.juice.splash(x, y, z, size)  a ready-made water splash, size 0..2
//   game.juice.kick(amount)           a camera punch, 0..1
//   game.juice.shake(amount)          a camera shake, 0..1
//   game.juice.celebrate(kind, x?, z?) confetti + fanfare ("gold", "silver", "bronze", "feat", "find")
import { Particles } from "../render/particles.js";
import { POINT_SOFT } from "../render/bridge.js";
import { waterAt } from "../world/terrain.js";
import { loadSettings, saveSettings } from "./settings.js";

// ---------- pure helpers (tested in node) ----------

// A smooth, deterministic shake: two incommensurate sines per axis, so it
// never repeats visibly and needs no random state. amp 0..1.
export function shakeOffset(t, amp) {
  if (!(amp > 0)) return { yaw: 0, pitch: 0, y: 0 };
  const a = Math.min(1, amp);
  return {
    yaw: a * 0.022 * (Math.sin(t * 47.3) * 0.6 + Math.sin(t * 29.1 + 1.3) * 0.4),
    pitch: a * 0.016 * (Math.sin(t * 41.7 + 2.1) * 0.6 + Math.sin(t * 23.9) * 0.4),
    y: a * 0.35 * Math.sin(t * 37.1 + 0.7),
  };
}

// How a kick of `amount` decays: fast in, eased out. Returns the new amount.
export const decay = (amount, dt, rate) => Math.max(0, amount - dt * rate * (0.35 + amount));

// A splash's burst options by size (0..2): a paddle bite is ~0.3, a wave
// over the bow ~1, the foot of a drop 2.
export function splashOpts(size, dir = null) {
  const s = Math.min(2, Math.max(0.05, size));
  return {
    n: Math.round(4 + s * 26), speed: 0.7 + s * 2.2, up: 1.3 + s * 3.2, spread: 0.15 + s * 0.6,
    size: 0.18 + s * 0.3, life: 0.5 + s * 0.45, alpha: 0.9, dir, px: 4,
  };
}

const MEDAL_COLOURS = {
  gold: [[1, 0.84, 0.3], [1, 0.95, 0.6], [1, 0.7, 0.2], [1, 1, 1]],
  silver: [[0.85, 0.9, 0.95], [1, 1, 1], [0.7, 0.78, 0.86]],
  bronze: [[0.85, 0.55, 0.3], [1, 0.75, 0.5], [0.7, 0.42, 0.22]],
  feat: [[1, 0.82, 0.4], [0.4, 0.85, 1], [1, 0.48, 0.18], [0.5, 1, 0.55]],
  find: [[1, 0.9, 0.55], [1, 1, 1]],
};

// ---------- the system ----------

export class Juice {
  constructor(game) {
    this.game = game;
    this.settings = loadSettings();
    this.particles = new Particles();
    this.particles.scale = [0.45, 0.75, 1][game.detailLevel ?? 2] ?? 1;
    this.kickAmt = 0; this.shakeAmt = 0; this.t = 0;
    this.applied = { yaw: 0, pitch: 0, dist: 0, ty: 0 };
    this.crests = new Map();     // feature -> time it last threw spray
    this.floorAt = (x, z) => waterAt(game.world, x, z);
    this.css();
    this.invertLook(game.canvas);
  }

  get reduceMotion() { return !!this.settings.reduceMotion; }

  set(key, value) {
    this.settings[key] = value;
    saveSettings(this.settings);
    if (key === "volume") this.game.audio?.setVolume?.(value);
    if (key === "reduceMotion" && value) { this.kickAmt = 0; this.shakeAmt = 0; }
  }

  // ---------- reusable effects ----------

  burst(x, y, z, opts) { return this.particles.burst(x, y, z, opts); }

  splash(x, y, z, size = 1, dir = null) { return this.particles.burst(x, y, z, splashOpts(size, dir)); }

  kick(amount) { if (!this.reduceMotion) this.kickAmt = Math.min(1, this.kickAmt + amount); }

  shake(amount) { if (!this.reduceMotion) this.shakeAmt = Math.min(1, this.shakeAmt + amount); }

  celebrate(kind, x, z) {
    const g = this.game, b = g.pos?.() || g.boat;
    const px = x ?? b.x, pz = z ?? b.z, py = (b.y || 0) + 1.6;
    const colours = MEDAL_COLOURS[kind] || MEDAL_COLOURS.feat;
    const big = kind === "gold" || kind === "feat" ? 1 : 0.7;
    this.particles.burst(px, py, pz, { n: Math.round(70 * big), speed: 3.2, up: 6.5, spread: 0.5, size: 0.3, px: 5, life: 2.6, gravity: 3.2, drag: 1.6, alpha: 1, colours, floor: false });
    g.audio?.play?.(kind === "find" ? "discover" : kind === "feat" ? "feat" : "medal-" + kind);
  }

  // ---------- game events (one call each from game.js) ----------

  // A drop: a plume at the foot, a kick of the camera, a heavy splash.
  onDrop(height) {
    const b = this.game.boat, k = Math.min(1, height / 4);
    this.splash(b.x, b.y + 0.2, b.z, 1.2 + k * 0.8);
    this.particles.burst(b.x, b.y + 0.1, b.z, { n: 30, speed: 4.5, up: 1.2, spread: 1.2, size: 0.65, life: 0.9, alpha: 0.75 });
    this.kick(0.45 + k * 0.5); this.shake(0.35 + k * 0.4);
  }

  // A hit on a rock or the bank (game.penalty): spray off the bow, a shake.
  onHit(amount) {
    const b = this.game.boat;
    if (!(amount > 0) || !b) return;
    const L = b.spec?.len ?? 3;
    const bx = b.x + Math.cos(b.heading) * L * 0.45, bz = b.z + Math.sin(b.heading) * L * 0.45;
    this.splash(bx, b.y + 0.3, bz, 0.5 + Math.min(1, amount * 4));
    this.shake(Math.min(0.8, 0.2 + amount * 2.5));
    this.game.audio?.play?.("thud", Math.min(1, amount * 4));
  }

  onFlip() {
    const b = this.game.boat;
    this.splash(b.x, b.y + 0.3, b.z, 1.8);
    this.kick(0.6); this.shake(0.6);
  }

  // ---------- per tick / frame ----------

  tick(dt) {
    const g = this.game, b = g.boat;
    this.t += dt;
    if (!b || b.moored || g.walker?.active || b.swimming || !g.featureIdx) return;
    // Punching a wave, hole or pour-over: spray over the bow, a little kick.
    const sp = Math.hypot(b.vx, b.vz);
    for (const f of g.featureIdx.near(b.x, b.z, 4)) {
      if (f.kind === "rock") continue;
      const d = Math.hypot(f.x - b.x, f.z - b.z);
      if (d > 2.6) continue;
      const last = this.crests.get(f);
      if (last != null && this.t - last < 4) continue;
      this.crests.set(f, this.t);
      const size = (f.kind === "hole" ? 1.1 : f.kind === "pour" ? 1.4 : 0.8) * Math.min(1.3, 0.5 + sp / 4);
      const L = b.spec?.len ?? 3;
      this.splash(b.x + Math.cos(b.heading) * L * 0.5, b.y + 0.35, b.z + Math.sin(b.heading) * L * 0.5, size, [b.vx * 0.6, b.vz * 0.6]);
      this.kick(0.12 * size); this.shake(0.08 * size);
      g.audio?.splash?.(0.25 + size * 0.3);
    }
    if (this.crests.size > 64) for (const [f, t] of this.crests) if (this.t - t > 8) this.crests.delete(f);
  }

  draw(R, dt) {
    const g = this.game, step = g.paused ? 0 : dt;
    // Paddle bites: a short throw of drops off each blade as it goes in.
    const rig = g.rig;
    if (rig && !g.paused && !g.walker?.active && !g.boat?.swimming) {
      const hx = Math.cos(g.boat.heading), hz = Math.sin(g.boat.heading);
      for (const tp of rig.tips || []) if (tp.entered) this.splash(tp.at[0], (rig.water ?? g.boat.y) + 0.1, tp.at[2], 0.28, [-hx * 0.9, -hz * 0.9]);
    }
    if (step > 0) this.particles.step(step, this.floorAt);
    this.particles.draw(R.points, POINT_SOFT);
  }

  // Camera: call before game.camera() to take off last frame's offsets, and
  // after it to add this frame's, so the chase camera never chases the shake.
  preCamera(cam) {
    const a = this.applied;
    cam.yaw -= a.yaw; cam.pitch -= a.pitch; cam.dist -= a.dist; cam.ty -= a.ty;
    a.yaw = a.pitch = a.dist = a.ty = 0;
  }

  postCamera(cam, dt) {
    const g = this.game;
    // The title card: drift slowly round the boat while it is up.
    if (g.hud?.panels?.title?.isOpen?.() && !this.reduceMotion) {
      g.camState.freeUntil = performance.now() + 600;
      cam.yaw += dt * 0.06;
      cam.dist += (24 - cam.dist) * Math.min(1, dt * 0.5);
      cam.pitch += (0.28 - cam.pitch) * Math.min(1, dt * 0.5);
    }
    this.kickAmt = decay(this.kickAmt, dt, 2.2);
    this.shakeAmt = decay(this.shakeAmt, dt, 2.6);
    if (this.reduceMotion || (!this.kickAmt && !this.shakeAmt)) return;
    const s = shakeOffset(this.t + performance.now() / 1000, this.shakeAmt), a = this.applied;
    // A kick: pulled in and down hard, then eased back (decay above).
    a.dist = -this.kickAmt * cam.dist * 0.22; a.pitch = s.pitch - this.kickAmt * 0.07; a.yaw = s.yaw; a.ty = s.y - this.kickAmt * 0.6;
    cam.yaw += a.yaw; cam.pitch += a.pitch; cam.dist += a.dist; cam.ty += a.ty;
  }

  // Inverted drag-to-look: the kit pitches the camera with the drag; with
  // invertY, undo its pitch change and apply the opposite one. A capture
  // listener sees the pitch before the kit's handler, a bubble one after.
  invertLook(canvas) {
    if (!canvas?.addEventListener) return;
    let before = null;
    canvas.addEventListener("pointermove", () => { before = this.game.kit?.cam?.pitch ?? null; }, true);
    canvas.addEventListener("pointermove", () => {
      const cam = this.game.kit?.cam;
      if (!this.settings.invertY || before == null || !cam) return;
      const d = cam.pitch - before;
      if (d) { cam.pitch = before - d; this.game.kit.clampCam?.(); }
      before = null;
    });
  }

  css() {
    if (typeof document === "undefined" || document.getElementById("f2-juice-css")) return;
    const l = document.createElement("link");
    l.id = "f2-juice-css"; l.rel = "stylesheet"; l.href = new URL("../ui/juice.css", import.meta.url).href;
    document.head.appendChild(l);
  }
}
