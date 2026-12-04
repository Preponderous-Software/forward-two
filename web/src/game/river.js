// River play: the game side of sim/play.js. Play waves below the rapids
// (surf, tricks on the surge, combos), the combat roll after a capsize, and
// the stamp each named rapid gives for the run you just made. Owns its own
// small HUD (a contextual chip, the surf meter, the roll ring) so it never
// fights the shared prompt line.
import { POINT_SOFT } from "../render/bridge.js";
import { buildPlayWaves, inWaveZone, waveOffset, Surf, Roll, SURGE, TRICKS, ROLL_COOLDOWN, rapidGrade, betterGrade, GRADE_WORD, comboMult } from "../sim/play.js";
import { FEATS } from "./journal.js";
import { ART, badge } from "../ui/badges.js";
import { track } from "./insight/insight.js";   // first-use play stats (no-op when off)

// Feats for this lane: ids are saved, never rename one. Added here so the
// journal lists them without journal.js changing.
export const RIVER_FEATS = [
  { id: "combat-roll", name: "Combat Roll", text: "Roll back up after a capsize.", icon: "roll" },
  { id: "wave-rider", name: "Wave Rider", text: "Score 250 in one ride on a play wave.", icon: "surf" },
  { id: "full-set", name: "Full Set", text: "Chain all four tricks on one wave.", icon: "surf" },
  { id: "spotless", name: "Spotless", text: "Earn an S stamp on a class III+ rapid.", icon: "stamp" },
  { id: "stamp-book", name: "Stamp Book", text: "Earn an A or better on every rapid.", icon: "stamp" },
];
for (const f of RIVER_FEATS) if (!FEATS.some((x) => x.id === f.id)) FEATS.push(f);
Object.assign(ART, {
  roll: '<path d="M18 36a14 14 0 1 1 6 10" stroke="#8be0ff"/><path d="M18 44l0-8 8 1" stroke="#8be0ff"/><path d="M24 30h16l-3 4H27z" stroke="#ffd166"/>',
  surf: '<path d="M12 42c8-2 10-18 22-18 8 0 12 6 18 6" stroke="#8be0ff"/><path d="M22 34h16l-3 4H25z" stroke="#ffd166"/><path d="M16 48c6-3 12 3 18 0s12 3 18 0" stroke="#fff"/>',
  stamp: '<circle cx="32" cy="32" r="16" stroke="#ff7a2f" stroke-dasharray="3 2"/><path d="M26 32l4 4 9-10" stroke="#ff7a2f"/>',
});

const ICON = {
  forward: '<path d="M5 15l7-7 7 7"/>', back: '<path d="M5 9l7 7 7-7"/>',
  left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const GRADE_COLOUR = { S: "#ffd166", A: "#5be37d", B: "#8be0ff", C: "#b9c3c4", D: "#ff6262" };

// An ink stamp for a rapid: the grade in a ring with the rapid's name.
export function stampSvg(grade, name = "") {
  const c = GRADE_COLOUR[grade] || "#fff", id = "rp" + Math.random().toString(36).slice(2, 7);
  return `<svg class="rp-stamp" viewBox="0 0 100 100" aria-label="${grade} stamp"><defs><path id="${id}" d="M50 50m-34 0a34 34 0 1 1 68 0a34 34 0 1 1 -68 0"/></defs>
    <circle cx="50" cy="50" r="46" fill="none" stroke="${c}" stroke-width="4"/><circle cx="50" cy="50" r="25" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="4 3"/>
    <text font-size="9" font-weight="800" fill="${c}" letter-spacing="1.5"><textPath href="#${id}" startOffset="2%">${name.toUpperCase().replace(/[<&]/g, "")} · ${GRADE_WORD[grade].toUpperCase()}</textPath></text>
    <text x="50" y="61" text-anchor="middle" font-size="32" font-weight="900" fill="${c}">${grade}</text></svg>`;
}

const CSS = `
.rp-chip { position: absolute; left: 50%; bottom: calc(max(16px, env(safe-area-inset-bottom)) + 250px); transform: translateX(-50%); display: none; align-items: center; gap: 10px; padding: 8px 14px 8px 8px; border-radius: 999px; background: var(--panel); border: 1px solid var(--line); color: var(--ink); font: 700 15px var(--font); cursor: pointer; pointer-events: auto; }
.rp-chip.on { display: flex; animation: rp-in .3s; }
.rp-chip .rp-ico { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: #12384d; border: 2px solid var(--left); }
.rp-chip .rp-ico svg { width: 26px; height: 26px; fill: none; stroke: #8be0ff; stroke-width: 3; stroke-linecap: round; }
.rp-chip kbd { background: #fff2; border: 1px solid #fff4; border-bottom-width: 3px; border-radius: 6px; padding: 1px 7px; font: 600 13px var(--font); }
.rp-chip small { color: var(--ink-dim); font-weight: 500; }
.rp-surf { position: absolute; left: 50%; bottom: calc(max(16px, env(safe-area-inset-bottom)) + 110px); transform: translateX(-50%); display: none; align-items: center; gap: 14px; padding: 10px 16px; border-radius: 18px; background: var(--panel); border: 1px solid var(--line); pointer-events: none; }
.rp-surf.on { display: flex; animation: rp-in .3s; }
.rp-pulse { position: relative; width: 64px; height: 64px; }
.rp-pulse .core { position: absolute; inset: 18px; border-radius: 50%; background: #8be0ff; box-shadow: 0 0 16px #8be0ff; }
.rp-pulse .ring { position: absolute; inset: 0; border-radius: 50%; border: 3px solid #fff; }
.rp-pulse.hit .core { background: var(--accent-2); box-shadow: 0 0 24px var(--accent-2); }
.rp-score { min-width: 92px; text-align: center; }
.rp-score b { display: block; font-size: 30px; font-variant-numeric: tabular-nums; line-height: 1; }
.rp-score span { font-size: 12px; color: var(--ink-dim); }
.rp-combo { font-size: 26px; font-weight: 900; color: var(--accent-2); min-width: 54px; text-align: center; text-shadow: 0 2px 10px #000; }
.rp-combo.pop { animation: rp-pop .25s; }
.rp-tricks { display: grid; grid-template-columns: repeat(2, auto); gap: 4px 10px; font-size: 12px; color: var(--ink-dim); }
.rp-tricks i { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 6px; border: 1.5px solid currentColor; vertical-align: middle; margin-right: 4px; font-style: normal; }
.rp-tricks i svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 3; }
.rp-tricks .l { color: var(--left); } .rp-tricks .r { color: var(--right); } .rp-tricks .f { color: var(--fwd); } .rp-tricks .b { color: var(--back); }
.rp-tricks .used { opacity: .35; }
.rp-bal { width: 8px; height: 56px; border-radius: 6px; background: rgba(0,0,0,.45); border: 1px solid var(--line); position: relative; overflow: hidden; }
.rp-bal i { position: absolute; left: 0; right: 0; bottom: 0; background: var(--good); }
.rp-bal.low i { background: var(--bad); }
.rp-roll { position: absolute; left: 50%; top: 48%; transform: translate(-50%, -50%); width: 168px; height: 168px; border-radius: 50%; display: none; place-items: center; background: rgba(10,22,30,.55); border: 0; color: #fff; pointer-events: auto; cursor: pointer; touch-action: none; }
.rp-roll.on { display: grid; }
.rp-roll .target { position: absolute; inset: 44px; border-radius: 50%; border: 5px solid var(--accent-2); box-shadow: 0 0 20px rgba(255,209,102,.6); }
.rp-roll .closing { position: absolute; inset: 0; border-radius: 50%; border: 4px solid #8be0ff; }
.rp-roll b { position: relative; font: 900 22px var(--font); text-shadow: 0 2px 8px #000; }
.rp-roll small { position: absolute; bottom: -26px; white-space: nowrap; font: 600 13px var(--font); color: var(--ink-dim); text-shadow: 0 1px 6px #000; }
.rp-trick { position: absolute; left: 50%; top: 40%; transform: translateX(-50%); font: 900 clamp(20px, 3.4vw, 32px) var(--font); color: var(--accent-2); text-shadow: 0 3px 12px #000; pointer-events: none; opacity: 0; white-space: nowrap; }
.rp-trick.on { animation: rp-trick .9s forwards; }
.rp-trick.bad { color: var(--bad); }
.cardpop .rp-stamp { width: 96px; height: 96px; transform: rotate(-8deg); }
@keyframes rp-in { from { opacity: 0; transform: translate(-50%, 8px); } }
@keyframes rp-pop { 50% { transform: scale(1.35); } }
@keyframes rp-trick { 0% { opacity: 0; transform: translate(-50%, 10px) scale(.8); } 20% { opacity: 1; transform: translate(-50%, 0) scale(1.08); } 75% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -16px); } }
@media (pointer: coarse) { .rp-chip { bottom: calc(max(16px, env(safe-area-inset-bottom)) + 120px); } .rp-surf { bottom: calc(max(16px, env(safe-area-inset-bottom)) + 120px); } .rp-tricks { display: none; } }
`;

export class River {
  constructor(game) {
    this.game = game;
    this.waves = buildPlayWaves(game.world, game.rapids || []);
    this.stamps = {};        // rapid name -> best grade
    this.surfBest = {};      // wave id -> best ride score
    this.rolls = 0;          // combat rolls made
    this.surf = null; this.roll = null; this.anim = null;
    this.rollAnim = 0;       // the boat's extra roll (radians) while capsized
    this.cooldownUntil = -Infinity;
    this.runFlips = 0; this.runRolls = 0;
    this.near = null;
    this.buildUi(game.uiRoot);
  }

  // ---- save (river: {stamps, surf, rolls}; optional, defaults when missing)
  restore(d) {
    if (!isObj(d)) return;
    if (isObj(d.stamps)) for (const [k, v] of Object.entries(d.stamps)) if (GRADE_WORD[v]) this.stamps[k] = v;
    if (isObj(d.surf)) for (const [k, v] of Object.entries(d.surf)) if (Number.isFinite(v) && v >= 0) this.surfBest[k] = Math.round(v);
    if (Number.isFinite(d.rolls) && d.rolls >= 0) this.rolls = Math.floor(d.rolls);
  }
  data() { return { stamps: { ...this.stamps }, surf: { ...this.surfBest }, rolls: this.rolls }; }

  // While surfing or rolling every press is deliberate (no held-key repeat).
  get busy() { return !!(this.surf || this.roll); }

  buildUi(root) {
    if (!root || typeof document === "undefined") return;
    if (!document.getElementById("rp-style")) {
      const st = document.createElement("style"); st.id = "rp-style"; st.textContent = CSS; document.head.appendChild(st);
    }
    root.insertAdjacentHTML("beforeend", `
      <button class="rp-chip" id="rp-chip" type="button"><span class="rp-ico">${svg("back")}</span><span id="rp-chip-t"></span></button>
      <div class="rp-surf" id="rp-surf" aria-live="polite">
        <div class="rp-bal" title="Balance"><i id="rp-bal"></i></div>
        <div class="rp-pulse" id="rp-pulse"><div class="ring" id="rp-ring"></div><div class="core"></div></div>
        <div class="rp-score"><b id="rp-score">0</b><span id="rp-best"></span></div>
        <div class="rp-combo" id="rp-combo"></div>
        <div class="rp-tricks" id="rp-tricks">
          <span class="l" data-t="spin-l"><i>${svg("left")}</i>spin</span><span class="r" data-t="spin-r"><i>${svg("right")}</i>spin</span>
          <span class="f" data-t="blunt"><i>${svg("forward")}</i>blunt</span><span class="b" data-t="ender"><i>${svg("back")}</i>ender</span>
        </div>
      </div>
      <button class="rp-roll" id="rp-roll" type="button" aria-label="Roll up"><div class="closing" id="rp-closing"></div><div class="target"></div><b id="rp-roll-t">Roll!</b><small id="rp-roll-s"></small></button>
      <div class="rp-trick" id="rp-trick"></div>`);
    const $ = (id) => root.querySelector("#" + id);
    this.el = { chip: $("rp-chip"), chipT: $("rp-chip-t"), surf: $("rp-surf"), bal: $("rp-bal"), pulse: $("rp-pulse"), ring: $("rp-ring"), score: $("rp-score"), best: $("rp-best"), combo: $("rp-combo"), tricks: $("rp-tricks"), roll: $("rp-roll"), closing: $("rp-closing"), rollT: $("rp-roll-t"), rollS: $("rp-roll-s"), trick: $("rp-trick") };
    this.el.chip.addEventListener("click", () => this.tryCatch());
    this.el.roll.addEventListener("pointerdown", (e) => { e.preventDefault(); this.pressRoll(); });
  }

  trickText(text, bad = false) {
    const el = this.el?.trick; if (!el) return;
    el.textContent = text; el.classList.remove("on", "bad"); void el.offsetWidth;
    el.classList.add("on"); el.classList.toggle("bad", bad);
  }

  // ---- strokes: returns true when this system used the stroke.
  stroke(kind) {
    if (this.roll) { this.pressRoll(); return true; }
    if (this.surf) { this.pressTrick(kind); return true; }
    if (kind === "back" && this.near && this.catchable()) { this.startSurf(this.near); return true; }
    return false;
  }

  catchable() {
    const g = this.game, b = g.boat;
    return !!this.near && !g.caller?.rapid && !b.swimming && !b.moored && !g.walker?.active && inWaveZone(this.near, b.x, b.z);
  }
  tryCatch() { if (this.catchable()) this.startSurf(this.near); }

  startSurf(w) {
    track("first-use", { feature: "playboating" });
    const g = this.game, b = g.boat;
    this.surf = new Surf(w, g.time);
    this.up = Math.atan2(-w.tz, -w.tx);
    // Turn the bow upstream the short way, then hold it there.
    let d = this.up - b.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.swing = { from: this.up - d, t: 0 };
    this.anim = null;
    b.line = null;
    const best = this.surfBest[w.id];
    this.el && (this.el.best.textContent = best ? `best ${best}` : "first ride");
    this.trickText("Surfing!");
    g.audio?.splash?.(0.6);
    // A view from the bank, looking across the wave at the boat.
    this.prevCam = g.cameraOverride;
    g.cameraOverride = (cam, dt) => this.surfCamera(cam, dt);
    if (!this.surfBest[w.id] && !this.toldSurf) { this.toldSurf = true; g.hud.toast(g.input?.touch ? "Tap a stroke as the wave surges: ◀ ▶ spin, ▲ blunt, ▼ ender. Mix them up to build the combo." : "Stroke as the wave surges: A/D spin, W blunt, S ender. Mix them up to build the combo.", 6); }
  }

  pressTrick(kind) {
    const g = this.game, s = this.surf, r = s.press(kind, g.time);
    if (!r || r.result === "busy") return;
    if (r.result === "sloppy") { this.trickText("Sloppy!", true); g.audio?.judgment?.("miss"); g.input?.haptic?.("miss"); g.hud.shake(0.12); return; }
    g.audio?.judgment?.(r.judgment); g.audio?.play?.("trick", s.combo || 1); g.input?.haptic?.(r.judgment);
    this.trickText(`${r.trick.name}${r.judgment === "perfect" ? " ✦" : ""} +${r.points}${r.bonus ? " · Full set!" : ""}${r.repeat ? " (again?)" : ""}`);
    this.anim = { kind: r.trick.id, t: 0, dur: SURGE * 0.6 };
    this.el?.pulse.classList.add("hit"); setTimeout(() => this.el?.pulse.classList.remove("hit"), 160);
    if (this.el) { this.el.combo.classList.remove("pop"); void this.el.combo.offsetWidth; this.el.combo.classList.add("pop"); }
    if (r.bonus) g.journal?.feat("full-set");
    this.splash(10);
  }

  endSurf(why) {
    const g = this.game, b = g.boat, s = this.surf, w = s.wave;
    this.surf = null; this.anim = null;
    if (g.cameraOverride && !g.walker?.active) g.cameraOverride = this.prevCam || null;
    // The wave lets go: a shove downstream, bow upstream.
    b.heading = this.up; b.spin = 0; b.vx = w.tx * 2.2; b.vz = w.tz * 2.2;
    b.x = w.x + w.tx * (6.5); b.z = w.z + w.tz * 6.5;
    const prev = this.surfBest[w.id] || 0, pb = s.score > prev;
    if (pb) this.surfBest[w.id] = s.score;
    if (s.score >= 250) g.journal?.feat("wave-rider");
    if (s.score > 0) {
      g.hud.card(`${badge("surf", true)}<div class="kicker">${w.name}${why === "flushed" ? " · flushed" : ""}</div><b>${s.score} points</b><span>${s.tricks} tricks · best combo x${s.bestCombo}${pb ? " · new best!" : ` · best ${prev}`}</span>`);
      g.journal?.earn(Math.min(30, Math.floor(s.score / 15)), null);
    } else g.hud.toast("The wave flushes you out. Stroke on the surge to throw tricks.", 4);
    g.save?.soon();
  }

  surfCamera(cam, dt) {
    const s = this.surf, b = this.game.boat;
    if (!s) return;
    const w = s.wave, yaw = Math.atan2(w.tz, w.tx) + 0.95;
    let d = yaw - cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    const k = Math.min(1, dt * 2.5);
    cam.yaw += d * k;
    cam.pitch += (0.32 - cam.pitch) * k;
    cam.dist += ((b.kind === "kayak" ? 10 : 12) - cam.dist) * k;
    cam.tx += (b.x - cam.tx) * k; cam.tz += (b.z - cam.tz) * k; cam.ty += (b.y + 1.2 - cam.ty) * k;
  }

  // ---- combat roll. Game.flip() asks first; true means "not a swim yet".
  offerRoll() {
    const g = this.game, b = g.boat;
    if (this.roll) return true;
    if (g.time < this.cooldownUntil || b.swimming || g.walker?.active) return false;
    if (this.surf) { this.surf.flushed = true; this.endSurf("flushed"); }
    this.roll = new Roll(b.kind, g.time);
    b.capsized = true; b.line = null;
    if (g.caller) g.caller.calls = [];
    g.hud.flash(b.kind === "raft" ? "Over! Right it!" : "Capsized! Roll!", 1.2);
    g.audio?.splash?.(0.8);
    if (this.el) {
      this.el.rollT.textContent = b.kind === "raft" ? "Right it!" : "Roll!";
      this.el.rollS.textContent = g.input?.touch ? "tap as the rings meet" : "any stroke as the rings meet";
      this.el.roll.classList.add("on");
    }
    return true;
  }

  pressRoll() {
    const g = this.game, r = this.roll;
    if (!r) return;
    const v = r.press(g.time);
    if (!v) return;
    g.hud.judgment?.(v.judgment, "forward");
    if (v.ok) this.rollUp(v.judgment); else this.rollFail(v.judgment === "early" ? "Too early!" : "Too late!");
  }

  rollUp(j) {
    track("first-use", { feature: "roll" });
    const g = this.game, b = g.boat;
    this.roll = null; b.capsized = false;
    g.audio?.play?.("rollup");
    b.stability = j === "perfect" ? 0.55 : 0.4;
    this.rolls++; this.runRolls++;
    this.cooldownUntil = g.time + ROLL_COOLDOWN;
    this.rollBack = { t: 0 };
    this.el?.roll.classList.remove("on");
    g.hud.flash(j === "perfect" ? "Perfect roll!" : "Combat roll!", 1.6);
    g.audio?.judgment?.("perfect");
    g.journal?.feat("combat-roll");
    this.splash(16);
  }

  rollFail(text) {
    const g = this.game, b = g.boat;
    this.roll = null; b.capsized = false; this.rollAnim = 0;
    this.el?.roll.classList.remove("on");
    this.trickText(text, true);
    this.runFlips++;
    g.flip(true);
  }

  // ---- the guide's events: a stamp for every rapid run.
  onCaller(e) {
    const g = this.game, b = g.boat;
    if (e.type === "enter") { this.runFlips = 0; this.runRolls = 0; this.runStartFlips = b.flips; return; }
    if (e.type !== "leave") return;
    const flips = Math.max(this.runFlips, b.flips - (this.runStartFlips ?? b.flips));
    const r = rapidGrade(e.stats || {}, { flips, rolls: this.runRolls });
    if (!r) return;
    const name = e.rapid.name, prev = this.stamps[name], best = betterGrade(prev, r.grade);
    const improved = best !== prev;
    this.stamps[name] = best;
    const have = Object.values(this.stamps).filter((x) => x === "S" || x === "A").length;
    const total = new Set((g.rapids || []).map((x) => x.name)).size;
    g.hud.card(`${stampSvg(r.grade, name)}<div class="kicker">${name}</div><b>${GRADE_WORD[r.grade]}</b><span>${improved && prev ? `Better than your ${prev}! ` : !prev ? "First stamp here. " : `Best here: ${prev}. `}${have}/${total} rapids stamped A or better</span>`);
    if (r.grade === "S" && e.rapid.cls >= 3) g.journal?.feat("spotless");
    if (total && have >= total) g.journal?.feat("stamp-book");
    g.save?.soon();
  }

  splash(n) {
    this.splashes = this.splashes || [];
    const b = this.game.boat;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 2;
      this.splashes.push({ x: b.x, y: b.y + 0.3, z: b.z, vx: Math.cos(a) * v, vy: 2 + Math.random() * 2.5, vz: Math.sin(a) * v, t: 0 });
    }
  }

  // ---- per tick, after the boat has moved.
  tick(dt) {
    const g = this.game, b = g.boat, now = g.time;
    // Which wave is near (cheap: a handful of waves).
    this.near = null;
    if (!g.walker?.active && !b.swimming) {
      let bd = 60;
      for (const w of this.waves) { const d = Math.hypot(w.x - b.x, w.z - b.z); if (d < bd) { bd = d; this.near = w; } }
    }
    if (this.surf) this.tickSurf(dt, now);
    if (this.roll) {
      this.rollAnim = Math.min(Math.PI, this.rollAnim + dt * Math.PI / 0.3);
      b.stability = 0;
      if (this.roll.update(now) === "fail") this.rollFail("Swim!");
    } else if (this.rollBack) {
      this.rollBack.t += dt;
      this.rollAnim = Math.PI + ease(this.rollBack.t / 0.5) * Math.PI;
      if (this.rollBack.t >= 0.5) { this.rollBack = null; this.rollAnim = 0; }
    }
    if (this.rollAnim) b.roll += this.rollAnim;
    if (this.splashes?.length) {
      for (const p of this.splashes) { p.t += dt; p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt; p.vy -= 9 * dt; }
      this.splashes = this.splashes.filter((p) => p.t < 0.9);
    }
    this.updateUi(now);
  }

  tickSurf(dt, now) {
    const g = this.game, b = g.boat, s = this.surf, w = s.wave;
    if (s.update(now, dt) === "flushed") { this.endSurf("flushed"); return; }
    if (g.caller?.rapid || b.swimming || b.moored || g.walker?.active) { this.endSurf("left"); return; }
    // The wave holds the boat on its face: a spring to a spot just upstream
    // of the crest that bobs with the surge.
    const ph = s.phase(now), bob = Math.sin(ph * Math.PI * 2) * 0.6;
    const tx = w.x - w.tx * (1 + bob), tz = w.z - w.tz * (1 + bob);
    const o = waveOffset(w, b.x, b.z);
    const sway = Math.sin(now * 0.7) * Math.min(1.5, w.width * 0.12);
    const ax = tx + -w.tz * sway, az = tz + w.tx * sway;
    b.vx = (ax - b.x) * 3; b.vz = (az - b.z) * 3; b.spin = 0;
    void o;
    // Heading: swing to upstream, then the trick's offset on top.
    let off = 0, pitch = 0, roll = 0;
    if (this.swing) {
      this.swing.t += dt;
      const k = ease(this.swing.t / 0.5);
      let d = this.up - this.swing.from; d = Math.atan2(Math.sin(d), Math.cos(d));
      off = -d * (1 - k);
      if (k >= 1) this.swing = null;
    }
    if (this.anim) {
      const a = this.anim; a.t += dt;
      const k = Math.min(1, a.t / a.dur), e = ease(k);
      if (a.kind === "spin-l") off -= e * Math.PI * 2;
      else if (a.kind === "spin-r") off += e * Math.PI * 2;
      else if (a.kind === "ender") pitch = Math.sin(k * Math.PI) * 1.15;
      else if (a.kind === "blunt") { off += Math.sin(k * Math.PI) * Math.PI * 0.9; pitch = Math.sin(k * Math.PI) * 0.6; roll = Math.sin(k * Math.PI) * 0.35; }
      if (k >= 1) this.anim = null;
    }
    b.heading = this.up + off;
    b.pitch = (b.pitch || 0) + pitch - 0.12 + Math.sin(ph * Math.PI * 2) * 0.05;
    b.roll = (b.roll || 0) + roll + Math.sin(now * 1.3) * 0.05;
  }

  updateUi(now) {
    const el = this.el; if (!el) return;
    const g = this.game, b = g.boat;
    // The chip: near a play wave, not surfing, nothing else going on.
    let chip = null;
    if (!this.surf && !this.roll && this.near && !g.caller?.rapid && !b.moored && !g.hud?.anyOpen?.()) {
      const w = this.near, best = this.surfBest[w.id];
      const zone = inWaveZone(w, b.x, b.z);
      const tail = best ? ` <small>best ${best}</small>` : "";
      if (zone) chip = g.input?.touch ? `Tap to surf <small>${w.name}</small>${tail}` : `<kbd>S</kbd> back-paddle to surf ${w.name}${tail}`;
      else if (Math.hypot(w.x - b.x, w.z - b.z) < 40 && waveOffset(w, b.x, b.z).along < 0) chip = `Play wave ahead <small>· back-paddle on the foam</small>${tail}`;
    }
    if (chip !== this.chipHtml) { this.chipHtml = chip; el.chip.classList.toggle("on", !!chip); if (chip) el.chipT.innerHTML = chip; }
    el.surf.classList.toggle("on", !!this.surf);
    if (this.surf) {
      const s = this.surf, ph = s.phase(now);
      // The ring closes on the core at each surge.
      el.ring.style.transform = `scale(${(1 - ph) * 0.75 + 0.42})`;
      el.ring.style.opacity = String(0.35 + ph * 0.65);
      el.score.textContent = String(s.score);
      el.combo.textContent = s.combo > 1 ? `x${comboMult(s.combo)}` : "";
      el.bal.style.height = (s.balance * 100).toFixed(0) + "%";
      el.bal.parentNode.classList.toggle("low", s.balance < 0.3);
      for (const sp of el.tricks.children) sp.classList.toggle("used", s.chain.has(sp.dataset.t));
    }
    if (this.roll) {
      const p = this.roll.progress(now);
      // The outer ring shrinks onto the target (scale 80/168) as the snap comes.
      el.closing.style.transform = `scale(${Math.max(0.3, 1 - p * (1 - 80 / 168))})`;
    }
  }

  draw(R, labels) {
    const g = this.game, b = g.boat, t = g.time;
    for (const w of this.waves) {
      const d = Math.hypot(w.x - b.x, w.z - b.z);
      if (d > 220) continue;
      const surfing = this.surf?.wave === w;
      const ph = surfing ? this.surf.phase(t) : (t / SURGE) % 1;
      const surge = 0.25 + Math.max(0, Math.cos(ph * Math.PI * 2)) * 0.35;
      // A foam crest across the channel, piling up on each surge.
      const half = w.width * ZONE_DRAW, n = 9;
      for (let i = 0; i < n; i++) {
        const u = (i / (n - 1) - 0.5) * 2 * half;
        const x = w.x - w.tz * u, z = w.z + w.tx * u;
        R.points.push(x, w.y + surge + Math.sin(t * 5 + i) * 0.08, z, 12, 0.9, 0.95, 0.98, 1, 0.8, POINT_SOFT);
        R.points.push(x - w.tx * 1.2, w.y + 0.12, z - w.tz * 1.2, 8, 0.6, 0.8, 0.92, 1, 0.55, POINT_SOFT);
      }
      if (!surfing && d < 120 && !g.caller?.rapid) {
        // A soft beacon over the crest so the spot reads from upstream.
        R.points.push(w.x, w.y + 2.2 + Math.sin(t * 2) * 0.15, w.z, 16, 0.6, 0.55, 0.88, 1, 0.85, POINT_SOFT);
        if (d < 80) { R.labels.push(w.x, w.y + 3.4, w.z, 13, 0.55, 0.9, 1, 1); labels.push(this.surfBest[w.id] ? `${w.name}: best ${this.surfBest[w.id]}` : w.name); }
      }
    }
    for (const p of this.splashes || []) R.points.push(p.x, p.y, p.z, 7, 0.5, 0.95, 0.98, 1, Math.max(0, 0.9 - p.t), POINT_SOFT);
  }
}
const ZONE_DRAW = 0.36;
void TRICKS;
