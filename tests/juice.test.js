// Fun pass (juice): particles, camera shake and kicks, the feel settings,
// the rapid's roar ahead, the synthesised one-shots, and that none of it
// touches the save.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Particles } from "../web/src/render/particles.js";
import { Juice, shakeOffset, decay, splashOpts } from "../web/src/game/juice.js";
import { SETTINGS_KEY, defaultSettings, normalizeSettings, loadSettings, saveSettings } from "../web/src/game/settings.js";
import { approachRoar, ROAR_REACH, Audio } from "../web/src/audio/audio.js";
import { SFX, SFX_NAMES } from "../web/src/audio/sfx.js";
import { medalArt } from "../web/src/ui/medal.js";
import { Save, KEY } from "../web/src/game/save.js";

class MemStorage {
  constructor(init = {}) { this.m = new Map(Object.entries(init)); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };
class Pts { constructor() { this.rows = []; } push(...v) { this.rows.push(v); } }

test("a burst adds particles that arc up, fall and die in the water", () => {
  const P = new Particles(100, seq([0.1, 0.5, 0.9, 0.3]));
  assert.equal(P.burst(0, 1, 0, { n: 10, up: 4, life: 2 }), 10);
  assert.equal(P.count, 10);
  P.step(0.05, () => 0);
  for (let i = 0; i < P.count; i++) assert.ok(P.y[i] > 1, "rising at first");
  for (let k = 0; k < 120 && P.count; k++) P.step(1 / 30, () => 0);
  assert.equal(P.count, 0, "all fell back below the water");
});

test("particles die when their life runs out, and floor:false ignores the water", () => {
  const P = new Particles(50, seq([0.5]));
  P.burst(0, 0, 0, { n: 5, up: 0, gravity: 0, life: 0.5, floor: false });
  P.step(0.2, () => 100);
  assert.equal(P.count, 5, "floor:false: not killed by water above");
  P.step(0.4, () => 100);
  assert.equal(P.count, 0);
});

test("the pool never grows past its cap and a full pool still shows new bursts", () => {
  const P = new Particles(20, seq([0.2, 0.7]));
  P.burst(0, 0, 0, { n: 15, life: 5 });
  P.burst(9, 0, 9, { n: 15, life: 5 });
  assert.equal(P.count, 20);
  let fresh = 0;
  for (let i = 0; i < P.count; i++) if (P.x[i] > 8) fresh++;
  assert.ok(fresh >= 15, "the new burst took the weakest slots");
});

test("the device tier scales each burst", () => {
  const P = new Particles(100, seq([0.5]));
  P.scale = 0.5;
  assert.equal(P.burst(0, 0, 0, { n: 10 }), 5);
});

test("draw pushes one point row of 10 values per particle, fading near the end", () => {
  const P = new Particles(10, seq([0.5]));
  P.burst(1, 2, 3, { n: 2, life: 1, alpha: 0.8, gravity: 0, up: 0 });
  const R = new Pts();
  P.draw(R, 1);
  assert.equal(R.rows.length, 2);
  assert.equal(R.rows[0].length, 10);
  assert.ok(R.rows[0][8] > 0.5);
  P.step(P.life[0] - 0.01);
  const R2 = new Pts(); P.draw(R2, 1);
  assert.ok(R2.rows[0][8] < 0.1, "faded out at the end of life");
});

test("splash options grow with size and stay within bounds", () => {
  const a = splashOpts(0.3), b = splashOpts(2), c = splashOpts(99);
  assert.ok(b.n > a.n && b.up > a.up && b.life > a.life);
  assert.deepEqual(c, b, "clamped at 2");
  assert.ok(splashOpts(-1).n >= 4);
});

test("shake is zero at rest, bounded, and decays to nothing", () => {
  assert.deepEqual(shakeOffset(3, 0), { yaw: 0, pitch: 0, y: 0 });
  for (let t = 0; t < 5; t += 0.013) {
    const s = shakeOffset(t, 5);
    assert.ok(Math.abs(s.yaw) <= 0.023 && Math.abs(s.pitch) <= 0.017 && Math.abs(s.y) <= 0.36);
  }
  let a = 1, steps = 0;
  while (a > 0 && steps < 1000) { a = decay(a, 1 / 60, 2.5); steps++; }
  assert.equal(a, 0);
  assert.ok(steps < 60, `gone within a second (${steps} frames)`);
});

test("settings: defaults, repair of every bad field, unknown fields kept", () => {
  assert.deepEqual(defaultSettings(), { volume: 0.8, reduceMotion: false, invertY: false });
  assert.equal(defaultSettings(true).reduceMotion, true, "follows the OS's reduced-motion preference");
  const s = normalizeSettings({ volume: 7, reduceMotion: "yes", invertY: true, future: 1 });
  assert.deepEqual(s, { volume: 1, reduceMotion: false, invertY: true, future: 1 });
  assert.equal(normalizeSettings({ volume: "x" }).volume, 0.8);
  for (const bad of [null, 3, "x", [], undefined]) assert.deepEqual(normalizeSettings(bad), defaultSettings());
});

test("settings round-trip through their own key; damaged or blocked storage gives defaults", () => {
  const st = new MemStorage();
  assert.equal(saveSettings({ volume: 0.3, reduceMotion: true, invertY: true }, st), true);
  assert.deepEqual(JSON.parse(st.getItem(SETTINGS_KEY)), { volume: 0.3, reduceMotion: true, invertY: true });
  assert.equal(loadSettings(st).volume, 0.3);
  assert.equal(loadSettings(new MemStorage({ [SETTINGS_KEY]: "{oops" })).volume, 0.8);
  const blocked = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); } };
  assert.equal(loadSettings(blocked).volume, 0.8);
  assert.equal(saveSettings(defaultSettings(), blocked), false);
});

test("settings never touch the save, and a 0.2.1-shaped save still loads and round-trips", () => {
  const v021 = { v: 1, seed: 1, boat: "kayak", pos: { x: 640, z: 820, heading: 1.2 }, clock: 0.41, day: 3, hull: 0.9,
    boatsOwned: ["raft", "kayak"], colour: [0.9, 0.3, 0.1], journal: { found: ["meadow-fork", "tarn-hut"], feats: ["first-rapid"], pay: 55, deliveries: 2 },
    jobs: { active: [] }, races: { best: { "meadow-sprint": { ms: 70500, medal: "silver" } } }, progress: { gear: ["drybag"] }, at: 1764000000000 };
  const st = new MemStorage({ [KEY]: JSON.stringify(v021) });
  saveSettings({ volume: 0.5, reduceMotion: true, invertY: false }, st);
  const g = { params: new URLSearchParams(""), world: { seed: 1, size: 3072 }, boat: { kind: "kayak", x: 1, z: 1, heading: 0, hull: 1 }, caller: { rapid: null }, clock: 0,
    boatsOwned: new Set(["raft"]), journal: { data: () => ({}), restore(d) { this.got = d; } }, jobs: { data: () => ({}), restore() {} }, races: { data: () => ({}), restore() {} }, hud: { toast() {} } };
  const s = new Save(g, st);
  const d = s.load();
  assert.equal(d.boat, "kayak");
  assert.deepEqual(d.journal.found, ["meadow-fork", "tarn-hut"]);
  assert.deepEqual(d.progress, { gear: ["drybag"] }, "fields kept as they were");
  assert.equal(JSON.parse(st.getItem(KEY)).boat, "kayak", "the save text is untouched by settings");
});

test("the rapid's roar swells as it nears, is loudest inside, and is silent far off or on easy water", () => {
  assert.equal(approachRoar(ROAR_REACH + 1, 4), 0);
  assert.equal(approachRoar(50, 1), 0, "class I has no roar");
  assert.ok(approachRoar(40, 3) > approachRoar(120, 3));
  assert.ok(approachRoar(40, 5) > approachRoar(40, 3));
  assert.ok(approachRoar(-5, 5) <= 0.4 && approachRoar(-5, 5) >= approachRoar(10, 5));
  assert.equal(approachRoar(NaN, 3), 0);
});

test("roarAhead picks the next rapid down the boat's own river", () => {
  const a = new Audio({});
  const g = { rapids: [{ riverId: "long", s0: 500, s1: 700, cls: 4 }, { riverId: "cold", s0: 410, s1: 500, cls: 5 }, { riverId: "long", s0: 100, s1: 200, cls: 5 }] };
  const b = (s) => ({ current: { hit: { river: { id: "long" }, sample: { s } } } });
  assert.equal(a.roarAhead(g, b(300)), 0, "200 m off: silent");
  assert.ok(a.roarAhead(g, b(420)) > 0);
  assert.equal(a.roarAhead(g, b(420)), approachRoar(80, 4), "not the other river's nearer rapid, not the one behind");
  assert.equal(a.roarAhead(g, { current: null }), 0);
});

test("every sfx recipe plays against a stub audio graph without throwing; play is a no-op with no context and survives the sfx bus", () => {
  const param = () => ({ setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} });
  const calls = [];
  const stub = { ambBus: {}, _tone(t, f) { calls.push(f); return { frequency: param() }; }, _noise() { return { frequency: param() }; } };
  for (const n of SFX_NAMES) { SFX[n](stub, 0, 0.5); }
  assert.ok(calls.length > SFX_NAMES.length);
  assert.ok(calls.every((f) => f > 20 && f < 20000));
  const a = new Audio({});
  assert.doesNotThrow(() => a.play("medal-gold"));
  assert.doesNotThrow(() => a.play("nope"));
  a.sfx = { gain: {} };   // build() makes this.sfx the effects bus: the one-shot method must not share its name
  assert.equal(typeof a.play, "function");
  a.setVolume(3); assert.equal(a._vol, 1);
  a.setVolume(-1); assert.equal(a._vol, 0);
});

test("medal art for each medal, nothing for no medal", () => {
  for (const m of ["gold", "silver", "bronze"]) assert.match(medalArt(m), new RegExp(`<svg class="medal-art ${m}"`));
  assert.equal(medalArt(null), "");
});

test("Juice reacts to hits, drops and waves without touching the sim, and reduced motion stills the camera", () => {
  const sounds = [], feats = [{ kind: "hole", x: 11, z: 10 }, { kind: "rock", x: 10, z: 10 }];
  const g = {
    detailLevel: 2, world: { n: 4, cell: 10, water: new Float32Array(16).fill(0) }, paused: false,
    boat: { x: 10, z: 10, y: 0, vx: 2, vz: 0, heading: 0, spec: { len: 4 } },
    featureIdx: { near: () => feats },
    audio: { play: (n) => sounds.push(n), splash: () => sounds.push("splash") },
    camState: {}, hud: { panels: {} },
  };
  g.pos = () => g.boat;
  const j = new Juice(g);
  j.settings = defaultSettings();
  const before = JSON.stringify(g.boat);
  j.onHit(0.2); j.onDrop(3); j.tick(1 / 60); j.tick(1 / 60);
  assert.equal(JSON.stringify(g.boat), before, "cosmetic only");
  assert.ok(j.particles.count > 40);
  assert.deepEqual(sounds, ["thud", "splash"], "one crest splash per feature, not every tick");
  const cam = { yaw: 1, pitch: 0.3, dist: 15, ty: 2 };
  j.preCamera(cam); j.postCamera(cam, 1 / 60);
  assert.ok(cam.dist < 15, "kicked in");
  j.preCamera(cam);
  // Random shake offsets come off to within float rounding (0.9999999999999999 is fine).
  for (const [k, v] of Object.entries({ yaw: 1, pitch: 0.3, dist: 15, ty: 2 })) assert.ok(Math.abs(cam[k] - v) < 1e-9, `offset ${k} comes off (${cam[k]})`);
  j.settings.reduceMotion = true;
  const still = { ...cam };
  j.postCamera(cam, 1 / 60);
  assert.deepEqual(cam, still, "reduced motion: no shake or kick");
  j.celebrate("gold");
  assert.equal(sounds.at(-1), "medal-gold");
  const R = { points: new Pts() };
  j.draw(R, 1 / 60);
  assert.equal(R.points.rows.length, j.particles.count);
});

test("0.3.1: animals, the cairn and river tricks have sounds of their own", () => {
  for (const n of ["deer", "heron", "otter", "eagle", "cairn", "trick", "rollup"]) assert.ok(SFX_NAMES.includes(n), n);
  // Animal calls go on the ambience bus, under the river.
  const buses = [];
  const param = () => ({ setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const amb = {}, stub = { ambBus: amb, sfx: {}, _tone(t, f, d, p, ty, bus) { buses.push(bus); return { frequency: param() }; }, _noise(t, d, ty, f, q, p, at, bus) { buses.push(bus); return { frequency: param() }; } };
  for (const n of ["deer", "heron", "otter", "eagle"]) { buses.length = 0; SFX[n](stub, 0, 1); assert.ok(buses.length && buses.every((b) => b === amb), `${n} on the ambience bus`); }
});
