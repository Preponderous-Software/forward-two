// The coast in play (0.5.0): game/tide.js (the tide system), Wren's coast
// errands (game/coast-errands.js), the `coast` save field, sea fishing from
// the boat, and the coast's places.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateWorld, heightAt, waterAt } from "../web/src/world/terrain.js";
import { fromCoast, COAST_PLACES, caveOpenAt, TIDE } from "../web/src/world/coast.js";
import { Tide } from "../web/src/game/tide.js";
import { WREN_COAST, normalizeCoast, nextErrand, stepErrand, sealCount } from "../web/src/game/coast-errands.js";
import { Save, KEY, normalizeSave } from "../web/src/game/save.js";
import { Ashore } from "../web/src/game/ashore.js";
import { FEATS } from "../web/src/game/journal.js";
import { ART } from "../web/src/ui/badges.js";
import { makeBoat } from "../web/src/sim/boat.js";
import { mulberry32 } from "../web/src/world/rng.js";
import { SPECIES_BY_ID } from "../web/src/game/fishing.js";

const W = generateWorld(1, "small");

class MemStorage {
  constructor(init = {}) { this.m = new Map(Object.entries(init)); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

// A game with just enough for the tide system: a world, a boat, a journal,
// a HUD that records what it says, and the lighthouse.
async function fakeGame({ world = W, clock = 0.3, day = 0 } = {}) {
  const said = [], cards = [], feats = [], earned = [];
  const { Places } = await import("../web/src/game/places.js");
  const g = {
    params: new URLSearchParams(""), world, clock, dayCount: day, time: 0,
    bridge: { mesh() { return 1; }, transform() {} }, seaSlot: 3,
    boat: makeBoat("kayak", world.size * 0.5, world.size * 0.5, 0),
    caller: { rapid: null }, boatsOwned: new Set(["raft"]),
    hud: { toast: (t) => said.push(t), card: (h) => cards.push(h), flash: (t) => said.push(t), anyOpen: () => false },
    journal: { found: new Set(), has(id) { return this.found.has(id); }, feat: (id) => feats.push(id), earn: (n) => earned.push(n), data() { return { found: [...this.found] }; }, restore() {} },
    save: { soon() {} },
  };
  g.pos = () => g.boat;
  g.places = new Places(g);
  g.said = said; g.cards = cards; g.feats = feats; g.earned = earned;
  g.tide = new Tide(g);
  return g;
}
const put = (g, x, z) => { Object.assign(g.boat, { x, z, vx: 0, vz: 0 }); g.boat.y = waterAt(g.world, x, z) || 0; };
const setTide = (g, level) => {
  // Find a clock time with the tide near `level` (searching a day).
  for (let h = 0; h < 24; h += 0.02) { const d = h / 24; if (Math.abs(TIDE.amp * Math.cos((h / TIDE.period + TIDE.phase) * Math.PI * 2) - level) < 0.03) { g.dayCount = 0; g.clock = d; g.tide.tick(1 / 60); return; } }
  throw new Error("no such tide");
};

test("coast errands: normalize keeps good parts, drops the rest, never throws", () => {
  assert.deepEqual(normalizeCoast(undefined), { done: [], active: null, caves: [] });
  for (const bad of [null, 3, "x", [], { done: "x", active: 7, caves: {} }]) assert.deepEqual(normalizeCoast(bad), { done: [], active: null, caves: [] });
  const n = normalizeCoast({ done: ["kettle-float", "nope", "kettle-float"], active: { id: "seal-count", stage: 1, seals: 6 }, caves: ["coast-needle", "coast-kettle", 4] });
  assert.deepEqual(n, { done: ["kettle-float"], active: { id: "seal-count", stage: 1, seals: 6 }, caves: ["coast-needle"] });
  assert.equal(normalizeCoast({ active: { id: "seal-count", stage: 5 } }).active, null);
  assert.equal(normalizeCoast({ done: ["seal-count"], active: { id: "seal-count", stage: 0 } }).active, null, "a done errand is not active");
});

test("coast errands: offered after the light is found, in order; each needs its cave, then home", () => {
  let s = normalizeCoast(null);
  assert.equal(nextErrand(s, false), null);
  assert.equal(nextErrand(s, true).id, "kettle-float");
  s = { ...s, active: { id: "kettle-float", stage: 0 } };
  assert.equal(stepErrand(s, { kind: "home" }).said, null, "not home before the float");
  assert.equal(stepErrand(s, { kind: "cave", id: "coast-gate" }).said, null);
  let r = stepErrand(s, { kind: "found" }); assert.equal(r.said, "step"); s = r.state;
  r = stepErrand(s, { kind: "home" }); assert.equal(r.said, "done"); s = r.state;
  assert.deepEqual(s.done, ["kettle-float"]); assert.equal(s.active, null);
  assert.equal(nextErrand(s, true).id, "seal-count");
  s = { ...s, active: { id: "seal-count", stage: 0 } };
  assert.equal(stepErrand(s, { kind: "cave", id: "coast-needle" }).said, null, "the wrong cave");
  r = stepErrand(s, { kind: "cave", id: "coast-gate" }, { seals: 9 }); assert.equal(r.said, "step"); assert.equal(r.state.active.seals, 9);
  s = stepErrand(r.state, { kind: "home" }).state;
  assert.equal(nextErrand(s, true), null, "all done");
  for (let d = 0; d < 30; d++) { const n = sealCount(1, d); assert.ok(n >= 4 && n <= 11); }
  assert.ok(WREN_COAST.every((e) => e.letter.length > 40 && e.steps.length === 2 && e.pay > 0));
});

test("the tide system sets the sea level from the clock and lifts the sea mesh", async () => {
  const g = await fakeGame();
  let moved = null; g.bridge.transform = (slot, m) => { moved = { slot, y: m[13] }; };
  setTide(g, -0.9);
  assert.ok(Math.abs(g.world.tide + 0.9) < 0.05);
  g.tide.draw({ points: { push() {} }, items: { push() {} } });
  assert.equal(moved.slot, 3); assert.ok(Math.abs(moved.y - g.world.tide) < 1e-6);
  assert.deepEqual(g.surf, [], "the fixed surf line is replaced by the tide's");
  assert.ok(g.tide.surf.length > 100, "surf points along the shore");
  delete g.world.tide; delete g.world.seaT;
});

test("a boat the tide leaves on the sand floats off to water; a shut cave pushes it out", async () => {
  const g = await fakeGame(), w = g.world;
  // Find a shore cell that is wet at high water and dry at low.
  setTide(g, 0.95);
  let spot = null;
  for (let c = 0; c < w.n * w.n && !spot; c++) {
    if (w.tidal[c] !== 1 || w.heights[c] < 0.2 || w.heights[c] > 0.6) continue;
    const x = (c % w.n) * w.cell, z = Math.floor(c / w.n) * w.cell;
    if (g.tide.wet(x, z)) spot = { x, z };
  }
  assert.ok(spot, "an intertidal spot");
  put(g, spot.x, spot.z);
  setTide(g, -0.95);
  assert.ok(!g.tide.wet(g.boat.x, g.boat.z), "dry at low water");
  for (let k = 0; k < 40; k++) g.tide.tick(1 / 60);
  assert.ok(g.tide.wet(g.boat.x, g.boat.z), "floated off");
  assert.ok(Math.hypot(g.boat.x - spot.x, g.boat.z - spot.z) < 160);
  assert.ok(g.said.some((t) => /tide ran out/.test(t)));
  // In a cave when the tide comes up: out to one end.
  const cv = g.tide.caves.find((c) => c.id === "coast-gate");
  setTide(g, -0.9); put(g, cv.mid.x, cv.mid.z); assert.ok(g.tide.wet(cv.mid.x, cv.mid.z));
  setTide(g, 0.4);
  for (let k = 0; k < 40; k++) g.tide.tick(1 / 60);
  assert.ok(g.tide.wet(g.boat.x, g.boat.z), "out of the shut cave");
  assert.ok(g.said.some((t) => /scrape back out/.test(t)));
  delete w.tide; delete w.seaT;
});

test("paddling through a cave counts once it is right through, and says whether it is open", async () => {
  const g = await fakeGame(), cv = g.tide.caves.find((c) => c.id === "coast-needle");
  setTide(g, -0.95);
  put(g, cv.mouthB.x + (cv.mouthB.x - cv.mid.x), cv.mouthB.z + (cv.mouthB.z - cv.mid.z));
  g.tide.tick(1 / 60);
  assert.ok(g.said.some((t) => /Needle's Eye is open/.test(t)), g.said.join(" | "));
  // Into the cave and back out the same way: no transit.
  put(g, cv.mid.x, cv.mid.z); g.tide.tick(1 / 60);
  put(g, cv.mouthB.x, cv.mouthB.z); g.tide.tick(1 / 60);
  assert.ok(!g.feats.includes("low-water"));
  // Right through.
  put(g, cv.mid.x, cv.mid.z); g.tide.tick(1 / 60);
  put(g, cv.mouthA.x, cv.mouthA.z); g.tide.tick(1 / 60);
  assert.ok(g.feats.includes("low-water"));
  assert.deepEqual(g.tide.data().caves, ["coast-needle"]);
  // Shut at high water: the toast says when it opens.
  g.said.length = 0; g.tide.near = {};
  setTide(g, 0.9);
  put(g, cv.mouthB.x + (cv.mouthB.x - cv.mid.x) * 1.5, cv.mouthB.z + (cv.mouthB.z - cv.mid.z) * 1.5);
  g.tide.tick(1 / 60);
  assert.ok(g.said.some((t) => /shut: the tide is too high.*opens about \d\d:\d\d/.test(t)), g.said.join(" | "));
  delete g.world.tide; delete g.world.seaT;
});

test("Wren's coast errands play through: the float from Kettle Cove, then the seal count", async () => {
  const g = await fakeGame(), T = g.tide, light = T.light;
  assert.ok(light, "the lighthouse");
  // Not before the light is found.
  put(g, light.x, light.z); T.tick(1 / 60);
  assert.equal(T.active, null);
  g.journal.found.add("lighthouse"); T.tick(1 / 60);
  assert.deepEqual(T.active, { id: "kettle-float", stage: 0 });
  assert.ok(/Kettle Float/.test(g.cards.at(-1)));
  assert.ok(/float/.test(T.hudSub() || "") || T.hudSub() === null);
  // The float, in Kettle Cove.
  setTide(g, -0.9);
  put(g, T.float.x, T.float.z); T.tick(1 / 60);
  assert.equal(T.active.stage, 1);
  put(g, light.x, light.z); T.tick(1 / 60);
  assert.equal(T.active, null); assert.deepEqual(T.done, ["kettle-float"]); assert.deepEqual(g.earned, [45]);
  // The next errand waits until you have been away from the light.
  T.tick(1 / 60); assert.equal(T.active, null);
  put(g, light.x + 300, light.z - 300); T.tick(1 / 60);
  put(g, light.x, light.z); T.tick(1 / 60);
  assert.equal(T.active?.id, "seal-count");
  const cv = T.caves.find((c) => c.id === "coast-gate");
  put(g, cv.mouthA.x, cv.mouthA.z); T.tick(1 / 60);
  put(g, cv.mid.x, cv.mid.z); T.tick(1 / 60);
  put(g, cv.mouthB.x, cv.mouthB.z); T.tick(1 / 60);
  assert.equal(T.active.stage, 1); assert.ok(T.active.seals >= 4);
  put(g, light.x, light.z); T.tick(1 / 60);
  assert.deepEqual(T.done, ["kettle-float", "seal-count"]);
  // The journal shows both.
  const html = T.journalHtml();
  assert.ok(/The coast/.test(html) && /Kettle Float/.test(html) && /Count the Seals/.test(html) && /low water \d\d:\d\d/.test(html));
  delete g.world.tide; delete g.world.seaT;
});

test("the HUD line on the sea gives the tide; inland it stays out of the way", async () => {
  const g = await fakeGame();
  setTide(g, 0.2);
  const seal = g.world.coast.islands.find((i) => i.id === "coast-seal"), p = fromCoast(g.world.size, seal.y, seal.e - 70);
  put(g, p.x, p.z);
  assert.match(g.tide.hudSub(), /Tide (rising · high|falling · low) \d\d:\d\d$/);
  const cv = g.tide.caves[0]; put(g, cv.mid.x + 60 * cv.dx, cv.mid.z + 60 * cv.dz);
  assert.match(g.tide.hudSub(), /^The (Needle.s Eye|Seal Gate) (open|shut) · /, "the cave first, for narrow screens");
  put(g, g.world.size * 0.4, g.world.size * 0.4);
  assert.equal(g.tide.hudSub(), null);
  delete g.world.tide; delete g.world.seaT;
});

test("sea fishing from the boat: on the bays at any tide the cast is the sea's", async () => {
  const g = await fakeGame();
  g.kit = { cam: {} };
  g.hud = { ...g.hud, prompt() {} };
  g.races = null; g.river = null; g.trails = null;
  const A = new Ashore(g);
  A.rnd = mulberry32(3);
  for (const level of [-0.9, 0, 0.9]) {
    setTide(g, level);
    for (const id of ["coast-gull", "coast-seal"]) {
      const I = g.world.coast.islands.find((i) => i.id === id), p = fromCoast(g.world.size, I.y, I.e - Math.max(I.ra, I.rb) * 2.2);
      put(g, p.x, p.z); g.boat.current = { cls: 0 }; g.boat.heading = 0.3;
      A.still = 0; A.boatAt = null; A.cast = null; g.boat.moored = false;
      A.promptBoat(2); A.promptBoat(1);
      assert.ok(A.boatAt, `a spot over the side near ${id} at tide ${level}`);
      assert.equal(A.waterAt(A.boatAt.x, A.boatAt.z).kind, "sea");
      A.startCast(A.boatAt, true);
      assert.equal(A.cast.water, "sea");
      assert.ok(SPECIES_BY_ID[A.cast.sp.id].waters.includes("sea"), A.cast.sp.id);
      A.endCast();
    }
  }
  delete g.world.tide; delete g.world.seaT;
});

test("the coast's places are landmarks with art, found by paddling near, and named on the water", async () => {
  const g = await fakeGame();
  for (const def of COAST_PLACES) {
    const l = g.places.landmarks.find((q) => q.id === def.id);
    assert.ok(l, def.id);
    assert.ok(Number.isFinite(l.x) && Number.isFinite(l.z) && l.x > 0 && l.z > 0 && l.x < g.world.size && l.z < g.world.size, def.id);
    assert.ok(ART[def.kind], `badge art for ${def.kind}`);
  }
  for (const id of ["low-water", "coastwise"]) { const f = FEATS.find((q) => q.id === id); assert.ok(f && ART[f.icon], id); }
  // Old landmarks keep their places.
  assert.ok(g.places.landmarks.find((q) => q.id === "lighthouse") && g.places.landmarks.find((q) => q.id === "isle"));
  const k = g.places.landmarks.find((q) => q.id === "coast-kettle");
  assert.equal(g.places.regionName(k.x, k.z), "Kettle Cove");
});

// ---- saves ----

const SAVE_041 = JSON.stringify({ v: 1, seed: 1, boat: "kayak", pos: { x: 2900, z: 2950, heading: 1 }, clock: 0.6, day: 4, hull: 0.9, boatsOwned: ["raft", "kayak"], colour: null,
  journal: { found: ["fork", "town", "lighthouse"], feats: [], visited: ["fork"], pay: 140, deliveries: 3, explored: "", fromSource: false, night: 0 }, jobs: { active: null, taken: [] }, races: { best: {} },
  progress: { gear: [], chapters: [], finds: [], light: 0 }, ashore: { log: {}, creel: [], sold: 2, takings: 30 }, at: 1000 });

function saveGame() {
  const g = {
    params: new URLSearchParams(""), world: { seed: 1, size: 3072 }, places: { camps: [] }, bridge: { mesh() { return 0; } },
    boat: { kind: "kayak", x: 2900, z: 2950, heading: 0, hull: 1, swimming: false }, caller: { rapid: null }, clock: 0.4, hud: { toast() {}, card() {} }, boatsOwned: new Set(["raft"]),
  };
  for (const k of ["journal", "jobs", "races", "progress", "ashore"]) g[k] = { got: undefined, restore(d) { this.got = d; }, data() { return this.got; } };
  g.tide = { got: null, restore(d) { this.got = normalizeCoast(d); }, data() { return this.got || normalizeCoast(null); } };
  return g;
}

test("a 0.4.1 save (no coast field) loads, and writes back with every old field kept plus `coast`", () => {
  const st = new MemStorage({ [KEY]: SAVE_041 });
  const g = saveGame(), s = new Save(g, st);
  s.apply(s.load());
  assert.deepEqual(g.tide.got, { done: [], active: null, caves: [] });
  g.tide.got.done = ["kettle-float"]; g.tide.got.active = { id: "seal-count", stage: 0 };
  assert.ok(s.write());
  const back = JSON.parse(st.getItem(KEY)), old = JSON.parse(SAVE_041);
  for (const k of Object.keys(old)) if (!["at", "pos", "hull", "boat", "clock"].includes(k)) assert.deepEqual(back[k], old[k], k);
  assert.deepEqual(back.coast, { done: ["kettle-float"], active: { id: "seal-count", stage: 0 }, caves: [] });
  const g2 = saveGame(), s2 = new Save(g2, st);
  s2.apply(s2.load());
  assert.deepEqual(g2.tide.got.active, { id: "seal-count", stage: 0 });
});

test("a damaged coast field is dropped or repaired, never the save", () => {
  const n = normalizeSave({ ...JSON.parse(SAVE_041), coast: "garbage" });
  assert.ok(n.ok && !("coast" in n.data) && n.fixed.includes("coast"));
  const g = saveGame(), s = new Save(g, new MemStorage({ [KEY]: JSON.stringify({ ...JSON.parse(SAVE_041), coast: { done: [1, "kettle-float"], active: { id: "x" }, caves: "y" } }) }));
  s.apply(s.load());
  assert.deepEqual(g.tide.got, { done: ["kettle-float"], active: null, caves: [] });
  // A build without the tide system keeps the field as it was.
  const keep = { ...JSON.parse(SAVE_041), coast: { done: ["seal-count"], active: null, caves: ["coast-gate"] } };
  const st = new MemStorage({ [KEY]: JSON.stringify(keep) });
  const g3 = saveGame(); g3.tide = null;
  const s3 = new Save(g3, st); s3.apply(s3.load()); assert.ok(s3.write());
  assert.deepEqual(JSON.parse(st.getItem(KEY)).coast, keep.coast);
});

test("old saves out on the sea still put the boat in water", () => {
  // Spots where 0.4.1 had sea (its corner below the river mouth), at every tide.
  const S = W.size;
  for (const [u, v] of [[0.99, 0.99], [0.985, 0.995], [0.97, 0.99], [0.995, 0.97]]) {
    for (const t of [-1, 0, 1]) {
      W.tide = t;
      const x = u * S, z = v * S, l = waterAt(W, x, z);
      assert.ok(!Number.isNaN(l) && heightAt(W, x, z) < l - 0.15, `(${u}, ${v}) dry at tide ${t}`);
    }
  }
  delete W.tide;
});
