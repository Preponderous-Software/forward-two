// Source to sea: the expedition's rules (food, stamina, stages, the medal,
// the NEXT line), the system on a real tiny world (start, nights, the finish,
// the shuttle), its drawn art, and the save promise: the new optional
// `expedition` field is repaired from garbage, keeps unknown keys, and
// round-trips through the real Save.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanExpedition, emptyExpedition, newRun, hoursBetween, drain, condition, weakSpec, eat, ateMeal, packItem, closeStage, lateCamp,
  stageWeather, score, medalFor, finishLog, styleOf, betterThan, routeStops, nextLine, fmtDist,
  PACK_MAX, RATIONS, FOOD_PER_HOUR, STAMINA_PER_HOUR, HUNGRY_TIRES, SEA_F, MIN_RANK,
} from "../web/src/game/expedition-rules.js";
import { Expedition } from "../web/src/game/expedition.js";
import { EXP_ART, dayTile, routeStrip, packSlot, icon } from "../web/src/ui/expedition-art.js";
import { FEATS } from "../web/src/game/journal.js";
import { Save, KEY, normalizeSave } from "../web/src/game/save.js";
import { generateWorld } from "../web/src/world/terrain.js";
import { Places } from "../web/src/game/places.js";
import { BOATS } from "../web/src/sim/boat.js";

const world = generateWorld(1, "tiny");
const places = new Places({ world });
const long = world.rivers.find((r) => r.id === "long");

// ---------------------------------------------------------------- rules

test("hours between clock readings: wraps at midnight, a rest's jump is not time on the water", () => {
  assert.ok(Math.abs(hoursBetween(10 / 24, 11 / 24) - 1) < 1e-9);
  assert.ok(Math.abs(hoursBetween(23.5 / 24, 0.25 / 24) - 0.75) < 1e-9);
  assert.equal(hoursBetween(19.5 / 24, 7 / 24), 0);   // a night's rest
  assert.equal(hoursBetween(NaN, 0.5), 0);
});

test("food runs down while awake; paddling tires, faster when hungry; both clamp at 0", () => {
  const r = newRun(0, 0);
  const a = drain(r, 2, true);
  assert.ok(Math.abs(a.food - (1 - 2 * FOOD_PER_HOUR)) < 1e-9);
  assert.ok(Math.abs(a.stamina - (1 - 2 * STAMINA_PER_HOUR)) < 1e-9);
  assert.equal(drain(r, 2, false).stamina, 1, "ashore does not tire you");
  const hungry = { ...r, food: 0 };
  assert.ok(Math.abs(drain(hungry, 1, true).stamina - (1 - STAMINA_PER_HOUR * HUNGRY_TIRES)) < 1e-9);
  const z = drain({ food: 0.01, stamina: 0.01 }, 50, true);
  assert.equal(z.food, 0); assert.equal(z.stamina, 0);
});

test("running out weakens the boat, never ends the run", () => {
  const spec = { ...BOATS.raft };
  assert.deepEqual(condition({ food: 0, stamina: 0.5 }), { hungry: true, weary: false });
  const h = weakSpec(spec, { hungry: true, weary: false });
  assert.ok(h.stroke < spec.stroke && h.stability === spec.stability && h.expKey === "h");
  const w = weakSpec(spec, { hungry: false, weary: true });
  assert.ok(w.stability < spec.stability && w.turn < spec.turn && w.stroke === spec.stroke && w.expKey === "w");
  assert.equal(spec.stroke, BOATS.raft.stroke, "the spec it was given is untouched");
});

test("the pack: six slots, eat the most filling first, a meal fills you up", () => {
  const r = newRun(0, 0);
  for (let i = 0; i < 8; i++) packItem(r, i % 2 ? { k: "oatcakes" } : { k: "forage", id: "berries" });
  assert.equal(r.pack.length, PACK_MAX);
  assert.equal(packItem(r, { k: "nonsense" }), false);
  r.food = 0.1;
  const p = eat(r);
  assert.equal(p.k, "oatcakes"); assert.ok(Math.abs(r.food - (0.1 + RATIONS.oatcakes.food)) < 1e-9);
  r.food = 0.95; eat(r); assert.equal(r.food, 1, "never above full");
  r.stamina = 0.5; ateMeal(r); assert.equal(r.food, 1); assert.ok(r.stamina > 0.5); assert.equal(r.meals, 1);
  assert.equal(eat({ pack: [], food: 0 }), null);
});

test("stages: a night closes the day with its tallies; a late camp turns a rough night into a camped one", () => {
  const r = newRun(100, 3);
  r.far = 1600; r.cur.rapids = 4; r.cur.clean = 2; r.cur.swims = 1; r.cur.fish = 3; r.cur.wx.rain = 200; r.cur.wx.fog = 40;
  const s = closeStage(r, "fork");
  assert.deepEqual(s, { day: 1, m: 1500, rapids: 4, clean: 2, swims: 1, fish: 3, wx: "rain", camp: "fork", hungry: false });
  assert.equal(r.stageFrom, 1600); assert.equal(r.cur.rapids, 0);
  r.far = 2000; closeStage(r, null);
  assert.equal(r.rough, 1);
  assert.ok(lateCamp(r, "wild"));
  assert.equal(r.rough, 0); assert.equal(r.wild, 1); assert.equal(r.stages[1].camp, "wild");
  assert.equal(lateCamp(r, "wild"), false, "only a rough night can be upgraded");
  assert.equal(stageWeather({ rain: 10, fog: 20, wind: 29 }), "clear");
  assert.equal(stageWeather({ wind: 400, rain: 100 }), "wind");
});

test("the medal: two clean days is gold; extra days, swims and nights on the water cost; style earns back", () => {
  const run = (days, opts = {}) => {
    const r = newRun(0, 0);
    for (let d = 0; d < days; d++) { r.far += 2000; r.cur.swims = d === 0 ? opts.swims || 0 : 0; r.cur.clean = opts.clean || 0; r.cur.rapids = opts.clean || 0; closeStage(r, d === days - 1 ? "sea" : opts.rough ? null : "fork"); }
    return r;
  };
  assert.equal(medalFor(score(run(2))), "gold");
  assert.equal(medalFor(score(run(3))), "gold", "three days with no swims is still gold");
  assert.equal(medalFor(score(run(4))), "silver");
  assert.equal(medalFor(score(run(3, { swims: 3 }))), "silver");
  assert.equal(medalFor(score(run(6, { swims: 2 }))), "bronze");
  assert.ok(score(run(3, { swims: 3, clean: 3 })) > score(run(3, { swims: 3 })), "clean lines earn style");
  assert.ok(score(run(3, { rough: true })) < score(run(3)), "a night on the water costs");
  const big = run(2, { clean: 50 });
  assert.equal(styleOf(big), 30, "style tops out");
  const log = finishLog(run(2));
  assert.equal(log.medal, "gold"); assert.equal(log.days, 2); assert.ok(log.pay >= 150);
  assert.ok(betterThan({ medal: "gold", score: 90 }, { medal: "silver", score: 99 }));
  assert.ok(!betterThan({ medal: "silver", score: 60 }, { medal: "gold", score: 85 }));
  assert.ok(betterThan({ medal: "silver", score: 60 }, null));
});

test("the route: every Long Water camp in order, Tarn Hut first and Saltmouth last", () => {
  const stops = routeStops(long, places.camps);
  const ids = stops.map((s) => s.id);
  assert.equal(ids[0], "tarn"); assert.equal(ids[ids.length - 1], "town");
  for (const id of ["fork", "lookout", "dock", "ferry"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("lodge") && !ids.includes("mill"), "side rivers are off the route");
  for (let i = 1; i < stops.length; i++) assert.ok(stops[i].s >= stops[i - 1].s);
  assert.ok(stops.at(-1).s < long.length * SEA_F + 60, "Saltmouth sits at the finish");
});

test("the NEXT line: the next stop by day, make camp at dusk, camp at night, hunger first", () => {
  const stops = routeStops(long, places.camps), r = newRun(stops[0].s, 0), ctx = (hour) => ({ hour, length: long.length, stops });
  assert.match(nextLine(r, ctx(9)), /^Day 1 · Meadow Fork in [\d.]+ k?m · the sea in [\d.]+ km$/);
  assert.match(nextLine(r, ctx(18)), /Make camp before dark: Meadow Fork/);
  assert.match(nextLine(r, ctx(22)), /Night: camp at a camp's fire, or land on a bank/);
  assert.match(nextLine({ ...r, stamina: 0 }, ctx(10)), /Weary/);
  assert.match(nextLine({ ...r, food: 0 }, ctx(22)), /Hungry/);
  assert.equal(fmtDist(1234), "1.2 km"); assert.equal(fmtDist(234), "230 m"); assert.equal(fmtDist(2), "10 m");
});

// ---------------------------------------------------------------- the save field

test("cleanExpedition: garbage of every kind becomes a clean field; it never throws", () => {
  for (const g of [null, undefined, 3, "x", [], true]) assert.deepEqual(cleanExpedition(g), emptyExpedition());
  const d = cleanExpedition({
    active: { food: "lots", stamina: 7, pack: [{ k: "oatcakes" }, { k: "fish", id: "perch", kg: -1 }, { k: "fish", id: "<script>" }, { k: "gold" }, 5, null, ...Array(10).fill({ k: "oatcakes" })],
      far: -5, from: "x", stageFrom: 9e9, startDay: -3, lastDay: "y", stages: [{ day: "1", m: -1, wx: "hail", camp: "<b>" }, "junk", { day: 2, m: 500, rapids: 2.7, camp: "fork", wx: "rain" }], cur: { rapids: "x", wx: { rain: -5, fog: "y" } }, rough: NaN },
    done: -1, best: { medal: "platinum" }, last: { medal: "gold", days: "z", stages: "no" }, future: { kept: true },
  });
  const a = d.active;
  assert.equal(a.food, 1); assert.equal(a.stamina, 1);
  assert.equal(a.pack.length, PACK_MAX);
  assert.deepEqual(a.pack.slice(0, 2), [{ k: "oatcakes" }, { k: "fish", id: "perch", kg: 0.5 }]);
  assert.equal(a.far, 0); assert.equal(a.from, 0); assert.equal(a.stageFrom, 0);
  assert.equal(a.startDay, 0); assert.equal(a.lastDay, 0); assert.equal(a.rough, 0);
  assert.equal(a.stages.length, 2);
  assert.deepEqual(a.stages[0], { day: 1, m: 0, rapids: 0, clean: 0, swims: 0, fish: 0, wx: "clear", camp: null, hungry: false });
  assert.equal(a.stages[1].rapids, 2); assert.equal(a.stages[1].camp, "fork");
  assert.deepEqual(a.cur.wx, { rain: 0, fog: 0, wind: 0 });
  assert.equal(d.done, 0); assert.equal(d.best, null);
  assert.equal(d.last.days, 1); assert.deepEqual(d.last.stages, []);
  assert.deepEqual(d.future, { kept: true }, "unknown keys survive");
  // Clean data passes through unchanged.
  const r = newRun(120, 4, [{ k: "oatcakes" }]); r.far = 900; closeStage(r, "wild");
  const ok = { active: r, done: 2, best: { medal: "silver", days: 3, score: 70 }, last: null };
  assert.deepEqual(cleanExpedition(JSON.parse(JSON.stringify(ok))), JSON.parse(JSON.stringify(ok)));
});

class MemStorage {
  constructor(init = {}) { this.m = new Map(Object.entries(init)); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

// A game with the real places on a tiny world, the real Expedition and simple stand-ins.
function fakeGame({ rank = 2 } = {}) {
  const log = { toasts: [], feats: [], earned: [], celebrated: [] };
  const g = {
    world, places, params: new URLSearchParams(""), clock: 9 / 24, dayCount: 0, time: 0, night: 0, log, paused: false,
    hud: { toast: (t) => log.toasts.push(t), card() {}, prompt() {}, anyOpen: () => false },
    boat: { kind: "raft", x: 0, z: 0, y: 0, heading: 0, vx: 0, vz: 0, hull: 1, stability: 1, flips: 0, swimming: false, moored: false, spec: { ...BOATS.raft }, current: null },
    caller: { rapid: null, stats: { miss: 0 } },
    walker: { active: false },
    progress: { rank: () => rank, fit(b) { b.spec = { ...BOATS[b.kind] }; }, restore(d) { this.got = d; }, data() { return this.got; } },
    journal: { pay: 50, earn(n, why) { this.pay += n; log.earned.push([n, why]); }, feat: (id) => log.feats.push(id), restore(d) { this.got = d; }, data() { return this.got; } },
    juice: { celebrate: (k) => log.celebrated.push(k) },
    ashore: { log: {}, creel: [{ id: "perch", kg: 0.4 }], pantry: { berries: 2 }, cooked: 0, restore(d) { this.got = d; }, data() { return this.got; } },
    save: { soon() {} },
    boatsOwned: new Set(["raft"]),
  };
  g.pos = () => g.boat;
  for (const k of ["jobs", "races"]) g[k] = { got: undefined, restore(d) { this.got = d; }, data() { return this.got; } };
  g.expedition = new Expedition(g);
  return g;
}
// Put the boat on the Long Water at s metres from the source.
function at(g, s) {
  const q = long.samples.find((p) => p.s >= s) || long.samples.at(-1);
  Object.assign(g.boat, { x: q.x, z: q.z, current: { cls: q.cls, hit: { river: long, sample: q } } });
}
const step = (g, hours = 0, ticks = 1) => { for (let i = 0; i < ticks; i++) { g.clock = (g.clock + hours / 24 / ticks) % 1; g.expedition.tick(1 / 60); } };

test("starting: the notice wants some rank; the pack is drawn from pay, creel and pantry", () => {
  const low = fakeGame({ rank: MIN_RANK - 1 });
  assert.equal(low.expedition.start(), false);
  const g = fakeGame(), X = g.expedition, draft = [];
  assert.ok(X.packAdd(draft, "oatcakes")); assert.equal(g.journal.pay, 50 - RATIONS.oatcakes.price);
  assert.ok(X.packAdd(draft, "fish")); assert.equal(g.ashore.creel.length, 0);
  assert.ok(X.packAdd(draft, "forage")); assert.equal(g.ashore.pantry.berries, 1);
  assert.equal(X.packAdd(draft, "fish"), false, "no fish left");
  X.packRemove(draft, 0); assert.equal(g.journal.pay, 50, "oatcakes refunded");
  X.packRemove(draft, 0); assert.deepEqual(g.ashore.creel, [{ id: "perch", kg: 0.4 }]);
  assert.ok(X.start(draft));
  assert.equal(X.run.pack.length, 1);
  assert.equal(X.run.far, X.stops[0].s);
  assert.equal(X.start(), false, "one run at a time");
});

test("a run: progress downstream, rapids, swims and fish are tallied; nights close stages; the sea finishes it", () => {
  const g = fakeGame(), X = g.expedition;
  X.start([{ k: "oatcakes" }, { k: "oatcakes" }]);
  const s0 = X.run.far;
  at(g, s0 + 900); step(g, 3, 30);
  assert.ok(X.run.far >= s0 + 880, "downstream progress counts");
  at(g, s0 + 100); step(g);
  assert.ok(X.run.far >= s0 + 880, "paddling back up does not undo it");
  assert.ok(X.run.food < 1 && X.run.stamina < 1, "the day wears on");
  g.caller.rapid = { name: "Test" }; step(g); g.caller.rapid = null; step(g);
  assert.equal(X.run.cur.rapids, 1); assert.equal(X.run.cur.clean, 1);
  g.boat.flips = 1; step(g); assert.equal(X.run.cur.swims, 1);
  g.ashore.log.perch = { n: 2 }; step(g); assert.equal(X.run.cur.fish, 2);
  g.ashore.cooked = 1; X.run.food = 0.3; step(g); assert.equal(X.run.food, 1, "a meal at a fire fills you");
  // Night one at Meadow Fork: rest crosses midnight.
  g.dayCount = 1; g.clock = 7 / 24; X.onRest({ id: "fork", name: "Meadow Fork" }, true);
  assert.equal(X.run.stages.length, 1); assert.equal(X.run.stages[0].camp, "fork"); assert.equal(X.run.stamina, 1);
  assert.equal(X.run.stages[0].rapids, 1);
  // Day two: no camp before midnight.
  g.clock = 23.9 / 24; step(g); g.dayCount = 2; g.clock = 0.1 / 24; step(g);
  assert.equal(X.run.stages.length, 2); assert.equal(X.run.stages[1].camp, null); assert.equal(X.run.rough, 1);
  // ...but a fire at 1 a.m. still counts as a camp.
  X.onRest({ id: "wild", wild: true, name: "your wild camp" }, true);
  assert.equal(X.run.stages[1].camp, "wild"); assert.equal(X.run.rough, 0);
  // The sea.
  at(g, long.length * SEA_F + 5); step(g);
  assert.equal(X.run, null);
  assert.equal(X.state.done, 1);
  assert.equal(X.state.last.days, 3);
  assert.equal(X.state.last.stages.at(-1).camp, "sea");
  assert.ok(g.log.feats.includes("expedition"));
  assert.ok(g.log.earned.some(([n, why]) => n >= 60 && /expedition/.test(why)));
  assert.equal(g.log.celebrated[0], X.state.last.medal);
  assert.deepEqual(X.state.best, { medal: X.state.last.medal, days: 3, score: X.state.last.score });
});

test("hunger and weariness weaken the boat while they last; gear is refitted after", () => {
  const g = fakeGame(), X = g.expedition;
  X.start([]);
  at(g, X.run.far + 10);
  X.run.food = 0.001; X.run.stamina = 0.001; step(g, 0.5, 5);
  assert.ok(g.boat.spec.stroke < BOATS.raft.stroke && g.boat.spec.stability < BOATS.raft.stability);
  X.run.food = 1; X.run.stamina = 1; step(g);
  assert.equal(g.boat.spec.stroke, BOATS.raft.stroke); assert.equal(g.boat.spec.stability, BOATS.raft.stability);
  X.run.food = 0; X.run.pack = [{ k: "oatcakes" }]; step(g);
  assert.ok(X.run.food > 0.3, "eats from the pack when hungry");
});

test("the shuttle ends a run; abandoning from the journal does too", () => {
  const g = fakeGame(), X = g.expedition;
  X.start([]); X.onShuttle();
  assert.equal(X.run, null); assert.match(g.log.toasts.at(-1), /shuttle/);
  X.start([]); assert.ok(X.abandon()); assert.equal(X.run, null); assert.equal(X.abandon(), false);
});

// What 0.4.1 wrote: no `expedition` field.
const SAVE_041 = JSON.stringify({ v: 1, seed: 1, boat: "raft", pos: { x: 500, z: 600, heading: 1 }, clock: 0.4, day: 2, hull: 0.8, boatsOwned: ["raft"], colour: null,
  journal: { found: ["fork"], feats: [], visited: ["fork"], pay: 40, deliveries: 0, explored: "", fromSource: false, night: 0 }, jobs: { active: null, taken: [] }, races: { best: {} },
  ashore: { log: {}, creel: [], pantry: {}, meal: null, cooked: 0, waters: [], served: {}, sold: 0, takings: 0 }, mystery: [1, 2, 3], at: 1000 });

test("a 0.4.1 save (no expedition) loads; a run in progress round-trips through the Save; old and unknown fields kept", () => {
  const st = new MemStorage({ [KEY]: SAVE_041 });
  const g = fakeGame(), s = new Save(g, st);
  const d = s.load();
  s.apply(d);
  assert.equal(g.expedition.run, null);
  g.expedition.start([{ k: "oatcakes" }, { k: "fish", id: "perch", kg: 0.4 }]);
  at(g, g.expedition.run.far + 500); step(g, 1, 10);
  g.dayCount += 1; g.expedition.onRest({ id: "lookout" }, true);
  g.expedition.state.future = { kept: 1 };
  assert.ok(s.write());
  const back = JSON.parse(st.getItem(KEY)), old = JSON.parse(SAVE_041);
  for (const k of ["journal", "jobs", "races", "ashore", "mystery", "seed", "boatsOwned"]) assert.deepEqual(back[k], old[k], k);
  assert.equal(back.expedition.active.stages.length, 1);
  const g2 = fakeGame(), s2 = new Save(g2, st);
  s2.apply(s2.load());
  const a = g.expedition.run, b = g2.expedition.run;
  assert.deepEqual(JSON.parse(JSON.stringify(b)), JSON.parse(JSON.stringify(a)));
  assert.deepEqual(g2.expedition.state.future, { kept: 1 });
});

test("a damaged expedition field is dropped or repaired, never the save", () => {
  const n = normalizeSave({ ...JSON.parse(SAVE_041), expedition: "garbage" });
  assert.ok(n.ok && !("expedition" in n.data) && n.fixed.includes("expedition"));
  const st = new MemStorage({ [KEY]: JSON.stringify({ ...JSON.parse(SAVE_041), expedition: { active: { pack: "x", food: "y", stages: [7] }, done: "z" } }) });
  const g = fakeGame(), s = new Save(g, st);
  s.apply(s.load());
  assert.deepEqual(g.expedition.run.pack, []); assert.equal(g.expedition.run.food, 1); assert.equal(g.expedition.state.done, 0);
  assert.equal(s.load().journal.pay, 40, "the rest of the save is untouched");
  assert.ok(s.write());
});

// ---------------------------------------------------------------- art

test("drawn art: feats have badges, tiles and the route strip render", () => {
  for (const id of ["expedition", "expedition-gold"]) { const f = FEATS.find((x) => x.id === id); assert.ok(f && EXP_ART[f.icon], id); }
  const stops = routeStops(long, places.camps);
  const svg = routeStrip(long, stops, { days: [{ from: 100, to: 1500 }], at: 1500 });
  assert.match(svg, /^<svg/); assert.match(svg, /Meadow Fork/); assert.ok(!/NaN/.test(svg));
  const tile = dayTile({ day: 2, m: 1234, rapids: 3, clean: 1, swims: 1, fish: 0, wx: "rain", camp: "wild", hungry: true });
  assert.match(tile, /Day 2/); assert.match(tile, /1\.2 km/); assert.match(tile, /Wild camp/);
  assert.match(dayTile({ day: 1, m: 0, rapids: 0, clean: 0, swims: 0, fish: 0, wx: "clear", camp: null }, {}), /No camp/);
  assert.match(packSlot({ k: "fish", id: "perch" }), /Smoked fish/);
  assert.match(icon("wind", 20, "Sea wind"), /aria-label="Sea wind"/);
});

test("resting from 19:00 goes to the next morning, even under a summer sun (so a night's camp is always possible)", async () => {
  const { Game } = await import("../web/src/game/game.js");
  const at = (h, night) => Game.prototype.restUntil.call({ clock: h / 24, night });
  assert.equal(at(14, 0), "evening");
  assert.equal(at(19.5, 0), "morning");
  assert.equal(at(2, 1), "morning");
  const g = { clock: 19.5 / 24, night: 0, dayCount: 1, boat: { hull: 0.5, stability: 0.5 }, hud: { toast() {} }, save: { write() {} }, restUntil: Game.prototype.restUntil };
  Game.prototype.restAt.call(g, { name: "Tarn Hut" });
  assert.equal(g.clock, 7 / 24); assert.equal(g.dayCount, 2);
});

test("a pack half-made when the page closes is saved and given back on the next load", () => {
  const g = fakeGame(), X = g.expedition, draft = [];
  X.ui = { brief: { draft } };   // the briefing card is open
  X.packAdd(draft, "oatcakes"); X.packAdd(draft, "fish"); X.packAdd(draft, "forage");
  assert.deepEqual([g.journal.pay, g.ashore.creel.length, g.ashore.pantry.berries], [50 - RATIONS.oatcakes.price, 0, 1]);
  const saved = JSON.parse(JSON.stringify(X.data()));   // the pagehide write
  assert.equal(saved.draft.length, 3);
  // The tab is killed; the next session loads that save.
  const h = fakeGame(); h.journal.pay = g.journal.pay; h.ashore.creel = []; h.ashore.pantry = { berries: 1 };
  h.expedition.restore(saved);
  assert.deepEqual([h.journal.pay, h.ashore.creel, h.ashore.pantry.berries], [50, [{ id: "perch", kg: 0.4 }], 2], "everything packed is back");
  assert.equal(h.expedition.run, null);
  assert.equal(h.expedition.data().draft, undefined, "and the draft is not written again");
});
