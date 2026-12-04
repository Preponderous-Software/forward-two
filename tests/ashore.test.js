// Camp life: species by water and hour, the bite and the fight, forage and
// cooking, the cook's wish, and saves (0.2.1 saves without camp life load).
import { test } from "node:test";
import assert from "node:assert/strict";
import { SPECIES, SPECIES_BY_ID, WATERS, RECIPES, FIGHT, dayPart, catchable, pickSpecies, weightFor, newCast, stepCast, strike, isOver, canCook, useForage, cookWants, fishPrice, marketWants } from "../web/src/game/fishing.js";
import { Ashore, cleanAshore, campWater, CREEL } from "../web/src/game/ashore.js";
import { CREEL_BIG } from "../web/src/game/tackle.js";
import { fishSvg, dishSvg, FEAT_ART } from "../web/src/ui/fishart.js";
import { FEATS } from "../web/src/game/journal.js";
import { Save, KEY, normalizeSave } from "../web/src/game/save.js";
import { mulberry32 } from "../web/src/world/rng.js";
import { generateWorld } from "../web/src/world/terrain.js";

test("every water has fish by day, at dusk and at night", () => {
  for (const w of Object.keys(WATERS)) for (const h of [3, 6, 12, 20]) {
    const fish = catchable(w, h).filter((s) => !s.junk);
    assert.ok(fish.length >= 2, `${w} at ${h}h has ${fish.length}`);
  }
  assert.equal(dayPart(12), "day"); assert.equal(dayPart(20), "dusk"); assert.equal(dayPart(23), "night"); assert.equal(dayPart(6), "dusk");
  // Golden trout only at dusk; Ironjaw only in the lake.
  assert.ok(!catchable("bright", 12).some((s) => s.id === "golden-trout"));
  assert.ok(catchable("bright", 20).some((s) => s.id === "golden-trout"));
  assert.ok(!catchable("long", 20).some((s) => s.id === "old-pike"));
});

test("species ids are unique, every species has art and a weight range", () => {
  assert.equal(new Set(SPECIES.map((s) => s.id)).size, SPECIES.length);
  for (const s of SPECIES) {
    assert.ok(s.kg[0] <= s.kg[1] && s.waters.every((w) => WATERS[w]));
    assert.match(fishSvg(s, true), /^<svg/); assert.match(fishSvg(s, false), /^<svg/);
    const r = mulberry32(5);
    for (let k = 0; k < 20; k++) { const kg = weightFor(s, r); assert.ok(kg >= s.kg[0] - 1e-9 && kg <= s.kg[1] + 1e-9); }
  }
  for (const r of RECIPES) assert.match(dishSvg(r.id), /<path/);
});

test("pickSpecies is seeded and only picks fish of that water", () => {
  const a = mulberry32(9), b = mulberry32(9);
  for (let k = 0; k < 200; k++) {
    const s = pickSpecies("lake", 12, a);
    assert.equal(s, pickSpecies("lake", 12, b));
    assert.ok(s.waters.includes("lake"));
  }
});

// A sensible player: reel while the tension is below the middle of the zone.
const play = (c, policy, secs = 120) => {
  for (let t = 0; t < secs && !isOver(c); t += 1 / 60) stepCast(c, 1 / 60, policy(c));
  return c.state;
};
const hooked = (seed, water = "long") => {
  const c = newCast(mulberry32(seed), { water, hour: 12 });
  while (c.state !== "bite") stepCast(c, 1 / 60);
  assert.equal(strike(c), "hooked");
  return c;
};

test("the bite: wait, (nibbles), bite; striking early spooks, ignoring it misses", () => {
  const c = newCast(mulberry32(1), { water: "long", hour: 12 });
  assert.equal(c.state, "wait");
  const seen = new Set();
  while (c.state !== "bite") { stepCast(c, 1 / 60); seen.add(c.state); assert.ok(c.t < 10); }
  const t0 = c.t;
  while (c.state === "bite") stepCast(c, 1 / 60);
  assert.equal(c.state, "missed");
  assert.ok(Math.abs(c.t - t0 - FIGHT.window) < 0.05);
  const d = newCast(mulberry32(1), { water: "long", hour: 12 });
  assert.equal(strike(d), "spooked");
  assert.ok(isOver(d));
});

test("the fight: steady reeling in the zone lands fish; cranking snaps; slack loses them", () => {
  let landed = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const c = hooked(seed);
    if (play(c, (f) => f.tension < (FIGHT.zone[0] + FIGHT.zone[1]) / 2) === "landed") landed++;
  }
  assert.ok(landed >= 27, `a careful player lands most fish (${landed}/30)`);
  // Holding the reel down the whole time breaks the line on a fighter.
  let snapped = 0;
  for (let seed = 1; seed <= 20; seed++) if (play(hooked(seed, "lake"), () => true) === "snapped") snapped++;
  assert.ok(snapped >= 15, `cranking snaps the line (${snapped}/20)`);
  assert.equal(play(hooked(3), () => false), "lost");
});

test("a landed fight takes a few seconds, longer for heavy fish", () => {
  const c = hooked(4), t0 = c.t;
  play(c, (f) => f.tension < 0.55);
  assert.equal(c.state, "landed");
  assert.ok(c.t - t0 > 3 && c.t - t0 < 40, `${(c.t - t0).toFixed(1)} s`);
});

test("cooking: recipes check fish and forage, take named kinds first", () => {
  const stick = RECIPES.find((r) => r.id === "stick-fish"), stew = RECIPES.find((r) => r.id === "forager-stew"), tea = RECIPES.find((r) => r.id === "bramble-tea");
  assert.ok(canCook(stick, {}, 1)); assert.ok(!canCook(stick, {}, 0));
  assert.ok(!canCook(stew, { mushrooms: 1, berries: 1 }, 0));
  assert.ok(canCook(stew, { mushrooms: 1, berries: 2 }, 0));
  assert.deepEqual(useForage(stew, { mushrooms: 2, berries: 1, herbs: 1 }), { berries: 0, mushrooms: 0, herbs: 1, samphire: 0 });
  assert.ok(!canCook(tea, { berries: 3 }, 2));
  assert.equal(useForage(tea, { berries: 3 }), null);
  for (const r of RECIPES) assert.ok(r.perks.length && r.minutes > 0);
});

test("the cook's wish is fixed for the day and is a fish of the camp's water", () => {
  for (let i = 0; i < 8; i++) for (const w of Object.keys(WATERS)) {
    const a = cookWants(i, 3, w), b = cookWants(i, 3, w);
    assert.deepEqual(a, b);
    assert.ok(SPECIES_BY_ID[a.species].waters.includes(w) && a.pay > 0);
  }
  assert.equal(campWater({ id: "town", river: "long" }), "sea");
  assert.equal(campWater({ id: "dock", river: "lake" }), "lake");
});

test("camp-life feats exist with badge art", () => {
  for (const id of ["first-catch", "camp-cook", "five-waters", "ironjaw"]) {
    const f = FEATS.find((x) => x.id === id);
    assert.ok(f && FEAT_ART[f.icon], id);
  }
});

test("cleanAshore repairs damaged camp-life data and never throws", () => {
  assert.deepEqual(cleanAshore(undefined).creel, []);
  const d = cleanAshore({ log: { "brown-trout": { n: 2, best: 1.5 }, "sea-dragon": { n: 1 }, perch: "x" }, creel: [{ id: "perch", kg: 0.4 }, { id: "nope", kg: 1 }, null, ...Array(10).fill({ id: "dace", kg: 0.1 })], pantry: { berries: 40, mushrooms: -2, herbs: "x" }, meal: { id: "stick-fish", left: 99999 }, waters: ["lake", "moon", "lake"], cooked: "x", served: { fork: 2, x: "y" } });
  assert.deepEqual(d.log, { "brown-trout": { n: 2, best: 1.5 } });
  // 0.5.0: up to the Wicker Creel's size is kept (the creel you can fill is still CREEL without it).
  assert.equal(d.creel.length, CREEL_BIG); assert.ok(CREEL_BIG > CREEL); assert.equal(d.creel[0].id, "perch");
  assert.deepEqual(d.pantry, { berries: 9, mushrooms: 0 });
  assert.equal(d.meal.left, 3600);
  assert.deepEqual(d.waters, ["lake"]); assert.equal(d.cooked, 0); assert.deepEqual(d.served, { fork: 2 });
  for (const junk of [null, 1, "x", [], { log: [] }, { creel: {} }, { meal: { id: "x", left: 5 } }]) assert.doesNotThrow(() => cleanAshore(junk));
});

// A tiny game for the Save: the real Ashore (no DOM, no camps).
class MemStorage {
  constructor(init = {}) { this.m = new Map(Object.entries(init)); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
function fakeGame() {
  const g = {
    params: new URLSearchParams(""), world: { seed: 1, size: 3072, rivers: [] }, places: { camps: [] }, bridge: { mesh() { return 0; } },
    boat: { kind: "raft", x: 900, z: 900, heading: 0, hull: 1, swimming: false }, caller: { rapid: null }, clock: 0.4,
    hud: { toast() {}, card() {} }, boatsOwned: new Set(["raft"]),
  };
  // Systems that hand back exactly what they were given.
  for (const k of ["journal", "jobs", "races", "progress"]) g[k] = { got: undefined, restore(d) { this.got = d; }, data() { return this.got; } };
  g.ashore = new Ashore(g);
  return g;
}
// What 0.2.1 wrote: no `ashore` field.
const SAVE_021 = JSON.stringify({ v: 1, seed: 1, boat: "canoe", pos: { x: 500, z: 600, heading: 1 }, clock: 0.25, day: 3, hull: 0.5, boatsOwned: ["raft", "canoe"], colour: null,
  journal: { found: ["fork"], feats: ["first-rapid"], visited: ["fork"], pay: 40, deliveries: 1, explored: "", fromSource: false, night: 0 }, jobs: { active: null, taken: [] }, races: { best: {} }, progress: { gear: [], claimed: [], finds: [], light: 0 }, at: 1000 });

test("a 0.2.1 save (no camp life) loads, plays and writes back with every old field kept", () => {
  const st = new MemStorage({ [KEY]: SAVE_021 });
  const g = fakeGame(), s = new Save(g, st);
  const d = s.load();
  assert.ok(d && d.journal.pay === 40);
  s.apply(d);
  assert.deepEqual(g.ashore.log, {}); assert.equal(g.ashore.meal, null);
  g.ashore.log.perch = { n: 1, best: 0.5 }; g.ashore.pantry.berries = 2; g.ashore.meal = { id: "stick-fish", left: 120 };
  assert.ok(s.write());
  const back = JSON.parse(st.getItem(KEY)), old = JSON.parse(SAVE_021);
  for (const k of Object.keys(old)) if (!["at", "pos", "hull", "boat"].includes(k)) assert.deepEqual(back[k], old[k], k);
  assert.deepEqual(back.ashore.log, { perch: { n: 1, best: 0.5 } });
  // And it loads again into a new session.
  const g2 = fakeGame(), s2 = new Save(g2, st);
  s2.apply(s2.load());
  assert.equal(g2.ashore.pantry.berries, 2); assert.equal(g2.ashore.meal.id, "stick-fish");
});

test("a damaged ashore field is dropped, not the save", () => {
  const n = normalizeSave({ ...JSON.parse(SAVE_021), ashore: "garbage" });
  assert.ok(n.ok && !("ashore" in n.data) && n.fixed.includes("ashore"));
  const g = fakeGame(), s = new Save(g, new MemStorage({ [KEY]: JSON.stringify({ ...JSON.parse(SAVE_021), ashore: { creel: "x", log: { perch: { n: "x" } } } }) }));
  s.apply(s.load());
  assert.deepEqual(g.ashore.creel, []); assert.equal(g.ashore.log.perch.n, 1);
});

test("perks: hearty softens knocks; a meal wears off only on the water", () => {
  const g = fakeGame(), A = g.ashore;
  assert.equal(A.knockScale(), 1);
  A.meal = { id: "river-supper", left: 2 };
  assert.equal(A.knockScale(), 0.75);
  g.boat = { ...g.boat, stability: 0.5, vx: 0, vz: 0, current: { cls: 0 } };
  g.walker = { active: true }; A.tickMeal(5); assert.equal(A.meal.left, 2);
  g.walker.active = false; A.tickMeal(1); assert.ok(g.boat.stability > 0.5);
  A.tickMeal(2); assert.equal(A.meal, null);
});

// ---- 0.4.0: the fishmonger at Saltmouth and fishing from the boat ----

test("fish prices: rarer and heavier fetch more, the boot a coin, wanted fish double", () => {
  const S = SPECIES_BY_ID;
  assert.ok(fishPrice(S["golden-trout"], 1) > fishPrice(S["brown-trout"], 1), "rarer");
  assert.ok(fishPrice(S.pike, 5) > fishPrice(S.pike, 2), "heavier");
  assert.equal(fishPrice(S.boot, 0.8), 1);
  assert.ok(Math.abs(fishPrice(S.perch, 0.5, true) - 2 * fishPrice(S.perch, 0.5)) <= 1, "about double");
  assert.ok(fishPrice(S.dace, 0.05) >= 2);
  const top = fishPrice(S["old-pike"], 14);
  assert.ok(top > 60 && top < 200, `Ironjaw is a prize, not a fortune (${top})`);
});

test("the market's wanted fish is fixed for a day, a real catchable fish, and changes", () => {
  assert.equal(marketWants(4), marketWants(4));
  const seen = new Set();
  for (let d = 0; d < 30; d++) { const sp = SPECIES_BY_ID[marketWants(d)]; assert.ok(sp && !sp.junk && sp.odds >= 1); seen.add(sp.id); }
  assert.ok(seen.size >= 5);
});

test("0.4.0 feats exist with badge art", () => {
  for (const id of ["fishmonger", "boat-catch"]) { const f = FEATS.find((x) => x.id === id); assert.ok(f && FEAT_ART[f.icon], id); }
});

test("selling: pay goes to the journal, the creel empties, sold and takings are saved", () => {
  const g = fakeGame(), A = g.ashore, paid = [], feats = [];
  g.journal = { ...g.journal, earn(n) { paid.push(n); }, feat(id) { feats.push(id); } };
  g.dayCount = 2;
  A.creel = [{ id: "perch", kg: 0.4 }, { id: marketWants(2), kg: 1 }, { id: "boot", kg: 0.8 }];
  const want = A.price(A.creel[1]);
  assert.equal(A.sell(1), want);
  assert.deepEqual(A.creel.map((f) => f.id), ["perch", "boot"]);
  const rest = A.sell("all");
  assert.equal(rest, fishPrice(SPECIES_BY_ID.perch, 0.4) + 1);
  assert.equal(A.creel.length, 0);
  assert.equal(A.sell("all"), 0, "nothing left to sell");
  assert.deepEqual(paid, [want, rest]);
  assert.equal(A.data().sold, 3); assert.equal(A.data().takings, want + rest);
  A.sold = 9; A.creel = [{ id: "perch", kg: 0.3 }]; A.sell(0);
  assert.ok(feats.includes("fishmonger"));
});

test("sold and takings are optional: a 0.3.0 camp-life save loads with 0, bad values are repaired", () => {
  const old = cleanAshore({ log: {}, creel: [{ id: "perch", kg: 0.4 }], cooked: 2 });
  assert.equal(old.sold, 0); assert.equal(old.takings, 0); assert.equal(old.creel.length, 1); assert.equal(old.cooked, 2);
  assert.deepEqual([cleanAshore({ sold: "lots", takings: -4 }).sold, cleanAshore({ sold: "lots", takings: -4 }).takings], [0, 0]);
  assert.deepEqual([cleanAshore({ sold: 7.6, takings: 120 }).sold, cleanAshore({ sold: 7.6, takings: 120 }).takings], [7, 120]);
  // Round trip through the save.
  const st = new MemStorage({ [KEY]: SAVE_021 });
  const g = fakeGame(), s = new Save(g, st);
  s.apply(s.load());
  g.ashore.sold = 4; g.ashore.takings = 60;
  s.write();
  const g2 = fakeGame(), s2 = new Save(g2, st);
  s2.apply(s2.load());
  assert.equal(g2.ashore.sold, 4); assert.equal(g2.ashore.takings, 60);
});

test("fishing from the boat: still on calm water you can cast; the boat anchors, strokes reel, and it lets go after", () => {
  const W = generateWorld(1, "tiny");
  const g = fakeGame();
  g.world = W; g.kit = { cam: {} };
  const prompts = [];
  g.hud = { ...g.hud, prompt(h) { prompts.push(h); }, anyOpen: () => false, flash() {} };
  const feats = []; g.journal = { ...g.journal, earn() {}, feat(id) { feats.push(id); } };
  const A = g.ashore;
  // In the middle of Mirror Lake, drifting slowly.
  Object.assign(g.boat, { x: W.lake.cx, z: W.lake.cz, y: W.lake.level, vx: 0.2, vz: 0, heading: 0, current: { cls: 0 } });
  A.tick(0.5); assert.equal(A.boatAt, null, "not until the boat has been still a moment");
  A.tick(1); assert.ok(A.boatAt, "then a spot over the side");
  assert.ok(prompts.at(-1) && /Cast a line/.test(prompts.at(-1)));
  A.rnd = mulberry32(6);   // seeded before the cast, which picks the fish (a perch) and its fight
  assert.ok(A.interactBoat());
  assert.ok(A.cast?.boat && g.boat.moored, "anchored while fishing");
  assert.equal(A.cast.water, "lake");
  // Land it: wait for the bite, strike, reel in the zone.
  const c = A.cast; c.fly = 1; c.nibbles = 0; c.biteAt = 0.1;
  stepCast(c, 0.2); assert.equal(c.state, "bite");
  assert.ok(A.interactBoat()); assert.equal(c.state, "fight");
  for (let k = 0; k < 4000 && !isOver(c); k++) stepCast(c, 0.02, c.tension < 0.55);
  assert.equal(c.state, "landed");
  A.finish(c);
  if (!c.sp.junk) assert.ok(feats.includes("boat-catch"));
  A.endCast();
  assert.equal(g.boat.moored, false, "the anchor comes up");
  // Rough water or speed: no prompt.
  A.still = 0; A.boatAt = null;
  g.boat.current = { cls: 3 }; A.tick(2); assert.equal(A.boatAt, null);
  g.boat.current = { cls: 0 }; g.boat.vx = 3; A.tick(2); assert.equal(A.boatAt, null);
});

// A careful angler: reels while the tension is under `light`, and lets go a
// quarter of a second after a surge starts (the meter flashes). Before 0.4.1
// a surge kept climbing with the reel let go, so pike, eels and Old Ironjaw
// snapped the line whatever the angler did.
function carefulFight(sp, seed, light) {
  const r = mulberry32(seed), c = newCast(r, { water: sp.waters[0], hour: 12 });
  c.sp = sp; c.kg = weightFor(sp, r);
  c.state = "bite"; strike(c);
  let surgeFor = 0;
  for (let k = 0; k < 30 * 240 && !isOver(c); k++) {
    surgeFor = c.surge > 0 ? surgeFor + 1 / 30 : 0;
    stepCast(c, 1 / 30, c.tension < light && surgeFor < 0.25);
  }
  return c.state;
}
const landedOf = (sp, light, N = 30) => { let n = 0; for (let s = 1; s <= N; s++) if (carefulFight(sp, s * 13 + 1, light) === "landed") n++; return n; };
test("every fish can be landed by letting go on its surges, anywhere in the green", () => {
  for (const sp of SPECIES) {
    if (sp.id === "old-pike") continue;
    for (const light of [0.5, 0.75]) assert.equal(landedOf(sp, light), 30, `${sp.name} reeling up to ${light}`);
  }
});
test("Old Ironjaw lands for a light hand and snaps the line for a heavy one", () => {
  const sp = SPECIES_BY_ID["old-pike"];
  assert.equal(landedOf(sp, 0.5), 30, "kept in the lower green, the legend comes in");
  assert.equal(landedOf(sp, 0.75), 0, "ridden near the red, it breaks the line");
});
