// River play (sim/play.js, game/river.js): surfing play waves, the combat
// roll, rapid stamps, and their save field.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Surf, SURGE, DRAIN, FULL_SET_BONUS, comboMult, Roll, ROLL_SETUP, ROLL_WINDOW, rapidGrade, betterGrade, buildPlayWaves, inWaveZone } from "../web/src/sim/play.js";
import { River, RIVER_FEATS } from "../web/src/game/river.js";
import { FEATS } from "../web/src/game/journal.js";
import { Save, KEY, normalizeSave } from "../web/src/game/save.js";
import { generateWorld } from "../web/src/world/terrain.js";
import { buildRapids } from "../web/src/sim/rapids.js";

const wave = { id: "w", x: 0, z: 0, tx: 1, tz: 0, width: 20, y: 0 };
// The time of surge n for a ride caught at t=0.
const surge = (s, n) => s.t0 + n * SURGE;

test("surf: a trick on the surge scores; perfect beats late; off the surge is sloppy", () => {
  const s = new Surf(wave, 0);
  const a = s.press("left", surge(s, 1));
  assert.equal(a.result, "trick"); assert.equal(a.judgment, "perfect"); assert.equal(a.points, 15);   // 10 x 1.5
  const b = s.press("back", surge(s, 2) + 0.3);
  assert.equal(b.judgment, "late"); assert.equal(b.combo, 2);
  assert.equal(b.points, Math.round(20 * 0.7 * comboMult(2)));
  const c = s.press("right", surge(s, 3) + 0.5);
  assert.equal(c.result, "sloppy");
  assert.equal(s.combo, 0);
});

test("surf: a press while the last trick is still turning is ignored, a second press on one surge is sloppy", () => {
  const s = new Surf(wave, 0);
  s.press("left", surge(s, 1));
  assert.equal(s.press("right", surge(s, 1) + 0.1).result, "busy");
  s.busyUntil = 0;
  assert.equal(s.press("right", surge(s, 1) + 0.12).result, "sloppy");
});

test("surf: chaining different tricks builds the combo; repeats score half; all four pay the full-set bonus once", () => {
  const s = new Surf(wave, 0);
  const r = ["left", "right", "back", "forward"].map((k, i) => s.press(k, surge(s, i + 1)));
  assert.deepEqual(r.map((x) => x.combo), [1, 2, 3, 4]);
  assert.equal(r[3].bonus, FULL_SET_BONUS);
  const again = s.press("forward", surge(s, 5));
  assert.ok(again.repeat); assert.equal(again.bonus, 0);
  assert.equal(again.points, Math.round(15 * 1.5 * 0.5 * comboMult(5)));
  // Skipping one surge keeps the chain; skipping two breaks it.
  assert.equal(s.press("left", surge(s, 7)).combo, 6);
  assert.equal(s.press("right", surge(s, 10)).combo, 1);
  assert.ok(comboMult(99) <= 5);
});

test("surf: balance drains while idle and the wave flushes you", () => {
  const s = new Surf(wave, 0);
  let t = 0, out = null;
  while (!out && t < 60) { t += 1 / 60; out = s.update(t, 1 / 60); }
  assert.equal(out, "flushed");
  assert.ok(Math.abs(t - 1 / DRAIN) < 0.2, `idle ride lasts ~${(1 / DRAIN).toFixed(1)} s (got ${t.toFixed(1)})`);
});

test("surf: steady perfect tricks keep a ride going", () => {
  const s = new Surf(wave, 0);
  const keys = ["left", "right", "back", "forward"];
  for (let n = 1; n <= 40; n++) {
    s.update(surge(s, n), SURGE);
    if (s.flushed) break;
    s.press(keys[n % 4], surge(s, n));
  }
  assert.ok(!s.flushed, "a rider who keeps the beat stays on");
  assert.ok(s.score > 1000);
});

test("roll: press as the rings meet; early, late or no press is a swim; kayaks get the widest window", () => {
  const ok = new Roll("kayak", 10).press(10 + ROLL_SETUP + 0.05);
  assert.ok(ok.ok); assert.equal(ok.judgment, "perfect");
  assert.equal(new Roll("kayak", 10).press(10 + ROLL_SETUP - 0.2).judgment, "good");
  const early = new Roll("raft", 10).press(10 + ROLL_SETUP - 0.2);
  assert.ok(!early.ok); assert.equal(early.judgment, "early");
  const r = new Roll("canoe", 0);
  assert.equal(r.update(ROLL_SETUP), null);
  assert.equal(r.update(ROLL_SETUP + ROLL_WINDOW.canoe + 0.01), "fail");
  assert.equal(r.press(5), null, "one try");
  assert.ok(ROLL_WINDOW.kayak > ROLL_WINDOW.canoe && ROLL_WINDOW.canoe > ROLL_WINDOW.dory);
});

test("rapid stamps: grades from the guide's stats, a swim is D, a roll caps at B", () => {
  assert.equal(rapidGrade({ perfect: 0, good: 0, miss: 0 }), null);
  assert.equal(rapidGrade({ perfect: 8, good: 0, miss: 0, drive: 6, dropped: 0 }).grade, "S");
  assert.equal(rapidGrade({ perfect: 0, good: 8, miss: 0, drive: 6, dropped: 0 }).grade, "A");
  assert.equal(rapidGrade({ perfect: 5, good: 2, miss: 1, drive: 4, dropped: 1 }).grade, "B");
  assert.equal(rapidGrade({ perfect: 1, good: 1, miss: 5 }).grade, "C");
  assert.equal(rapidGrade({ perfect: 8, good: 0, miss: 0 }, { flips: 1 }).grade, "D");
  assert.equal(rapidGrade({ perfect: 8, good: 0, miss: 0 }, { rolls: 1 }).grade, "B");
  assert.equal(betterGrade("B", "S"), "S"); assert.equal(betterGrade("A", "C"), "A"); assert.equal(betterGrade(undefined, "D"), "D");
});

test("play waves: one below most rapids, in calm water, never below the falls", () => {
  const world = generateWorld(1, "tiny");
  const rapids = buildRapids(world);
  const waves = buildPlayWaves(world, rapids);
  assert.ok(waves.length >= 1, "at least one play wave");
  assert.equal(new Set(waves.map((w) => w.id)).size, waves.length, "ids are unique");
  for (const w of waves) {
    const r = rapids.find((x) => x.name === w.rapid);
    assert.ok(!r.falls); assert.ok(w.s > r.s1);
    assert.ok(inWaveZone(w, w.x, w.z));
    assert.ok(!inWaveZone(w, w.x + w.tx * 20, w.z + w.tz * 20));
  }
});

test("river feats are listed in the journal once", () => {
  for (const f of RIVER_FEATS) assert.equal(FEATS.filter((x) => x.id === f.id).length, 1);
});

// Saves: the river field is optional and validated.
const fakeGame = () => {
  const g = {
    params: new URLSearchParams(""), world: { seed: 1, size: 3072, rivers: [] }, rapids: [],
    boat: { kind: "kayak", x: 1200, z: 900, heading: 0.5, hull: 0.8, swimming: false, flips: 0 },
    caller: { rapid: null }, clock: 0.4, colour: null, boatsOwned: new Set(["raft"]),
    journal: { data: () => ({}), restore() {} }, hud: { toast() {}, card() {} },
  };
  g.river = new River(g);
  return g;
};
class Mem { constructor(o = {}) { this.m = new Map(Object.entries(o)); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }

test("a 0.2.1 save (no river field) loads; the river starts empty and the next write adds it", () => {
  const old = { v: 1, seed: 1, boat: "canoe", pos: { x: 500, z: 600, heading: 1 }, clock: 0.25, day: 2, hull: 0.5, boatsOwned: ["raft", "canoe"], colour: null,
    journal: { found: ["meadow-fork"], feats: ["first-rapid"], visited: [], pay: 40, deliveries: 0, explored: "", fromSource: false, night: 0 },
    jobs: { active: [] }, races: { best: {} }, progress: {}, at: 1000 };
  const st = new Mem({ [KEY]: JSON.stringify(old) });
  const g = fakeGame(), s = new Save(g, st);
  const d = s.load();
  assert.ok(d); s.apply(d);
  assert.deepEqual(g.river.data(), { stamps: {}, surf: {}, rolls: 0 });
  g.river.stamps["Tarn Steps"] = "A"; g.river.surfBest["long:Tarn Steps"] = 120; g.river.rolls = 2;
  assert.ok(s.write());
  const back = JSON.parse(st.getItem(KEY));
  assert.deepEqual(back.river, { stamps: { "Tarn Steps": "A" }, surf: { "long:Tarn Steps": 120 }, rolls: 2 });
  for (const k of Object.keys(old)) if (k !== "at" && k !== "pos" && k !== "hull" && k !== "clock" && k !== "boat" && k !== "journal" && k !== "jobs" && k !== "races" && k !== "progress") assert.deepEqual(back[k], old[k], k);
  // And it loads again in a fresh session.
  const g2 = fakeGame(), s2 = new Save(g2, st); s2.apply(s2.load());
  assert.deepEqual(g2.river.data(), back.river);
});

test("a bad river field is dropped or cleaned, never fatal", () => {
  assert.equal(normalizeSave({ river: [1, 2] }).data.river, undefined);
  assert.equal(normalizeSave({ river: "x" }).data.river, undefined);
  const g = fakeGame();
  g.river.restore({ stamps: { a: "S", b: "Z", c: 3 }, surf: { w: 50, x: -1, y: "9", z: NaN }, rolls: -4 });
  assert.deepEqual(g.river.data(), { stamps: { a: "S" }, surf: { w: 50 }, rolls: 0 });
  g.river.restore(null); g.river.restore({ stamps: [] });
});
