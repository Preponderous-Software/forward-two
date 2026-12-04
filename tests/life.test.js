// A living valley: weather plans, keepers and passing paddlers, the keepers'
// errands (stars, pennants), and the save promise (a 0.2.1 save loads; the
// new `life` field round-trips and survives damage).
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateWorld } from "../web/src/world/terrain.js";
import { makeBoat } from "../web/src/sim/boat.js";
import { Places, CAMPS, LANDMARKS } from "../web/src/game/places.js";
import { Journal, FEATS } from "../web/src/game/journal.js";
import { Jobs } from "../web/src/game/jobs.js";
import { Save, normalizeSave } from "../web/src/game/save.js";
import { Progress } from "../web/src/game/progress.js";
import { dayPlan, weatherAt, swellAt, forecast, gust, effectsAllowed, Weather, fogFade } from "../web/src/game/weather.js";
import { KEEPERS, keeperLine, paddlerLine, trailPoint, dodgeLat, DODGE_BEAM, Folk } from "../web/src/game/folk.js";
import { errandBoard, normalizeErrands, addStar, MAX_STARS, PENNANT_AT, DUSK } from "../web/src/game/errands.js";
import { Life, normalizeLife } from "../web/src/game/life.js";

const world = generateWorld(1, "tiny");
const places = new Places({ world });

function fakeGame() {
  const log = { toasts: [], cards: [] };
  const g = {
    world, places, params: new URLSearchParams(""), clock: 9 / 24, dayCount: 1, time: 0, night: 0,
    placesDefs: { CAMPS, LANDMARKS }, log,
    hud: { toast: (t) => log.toasts.push(t), card: (h) => log.cards.push(h), discovery: () => {}, featCard: (f) => log.cards.push(f.name), action: () => {}, anyOpen: () => false },
    races: { best: {}, courses: [], run: null, restore() {}, data() { return {}; } },
    caller: { rapid: null },
    walker: { active: false },
    pos() { return this.boat; },
  };
  places.game = g;
  g.boat = makeBoat("raft", places.camps[0].x, places.camps[0].z, 0);
  g.boatsOwned = new Set(["raft"]);
  g.journal = new Journal(g);
  g.jobs = new Jobs(g);
  g.progress = new Progress(g);
  g.life = new Life(g);
  g.save = new Save(g, null);
  g.save.soon = () => {};
  return g;
}

// ------------------------------------------------------------ weather

test("weather plans are seeded: the same day gives the same weather, days differ", () => {
  assert.deepEqual(dayPlan(1, 5), dayPlan(1, 5));
  const plans = Array.from({ length: 30 }, (_, d) => dayPlan(1, d));
  assert.ok(plans.some((p) => p.rain) && plans.some((p) => !p.rain), "some days rain, some don't");
  assert.ok(plans.some((p) => p.fogEnd != null));
  assert.deepEqual(dayPlan(1, 0).rain, [15.5, 17.5], "the first afternoon has a shower");
  for (const p of plans) {
    if (p.rain) assert.ok(p.rain[0] >= 6 && p.rain[1] <= 23.5 && p.rain[1] > p.rain[0]);
    assert.ok(p.wind >= 0.35 && p.wind <= 1);
  }
});

test("weatherAt: rain inside its spell, fog only in the morning, everything 0..1", () => {
  const p = dayPlan(1, 0);
  assert.equal(weatherAt(p, 12).rain, 0);
  assert.equal(weatherAt(p, 16.5).rain, 1);
  assert.ok(weatherAt(p, 6).fog > 0.9);
  assert.equal(weatherAt(p, 14).fog, 0);
  for (let h = 0; h < 24; h += 0.25) for (const v of Object.values(weatherAt(p, h))) assert.ok(v >= 0 && v <= 1);
  for (let t = 0; t < 200; t += 0.7) { const g = gust(t); assert.ok(g >= 0 && g <= 1); }
});

test("the river rises in rain and falls back after", () => {
  const p = { rain: [10, 14] };
  assert.equal(swellAt(p, 9), 0);
  assert.ok(swellAt(p, 11) > 0 && swellAt(p, 11) < 1);
  assert.equal(swellAt(p, 13.5), 1);
  assert.ok(swellAt(p, 16) > 0 && swellAt(p, 16) < 1);
  assert.equal(swellAt(p, 19), 0);
  assert.equal(swellAt({ rain: null }, 12), 0);
});

test("forecasts read the plan", () => {
  assert.match(forecast({ rain: [15, 17], fogEnd: null, wind: 0.5 }, 9), /Rain coming about 15:00/);
  assert.match(forecast({ rain: [15, 17], fogEnd: null, wind: 0.5 }, 16), /clear by 17:00/);
  assert.match(forecast({ rain: null, fogEnd: 10.5, wind: 0.5 }, 7), /Fog on the lake till 10:30/);
  assert.match(forecast({ rain: null, fogEnd: null, wind: 0.4 }, 12), /Fair weather/);
});

test("weather never pushes the boat in a timed race, ashore or swimming", () => {
  const g = fakeGame();
  assert.equal(effectsAllowed(g), true);
  g.races.run = { course: {} }; assert.equal(effectsAllowed(g), false); g.races.run = null;
  g.walker.active = true; assert.equal(effectsAllowed(g), false); g.walker.active = false;
  g.boat.swimming = true; assert.equal(effectsAllowed(g), false); g.boat.swimming = false;
  // In a race, a full swell and wind change nothing.
  const w = new Weather(g);
  g.races.run = { course: {} };
  g.boat.current = { vx: 1, vz: 0, cls: 1, hit: {} };
  g.dayCount = 0; g.clock = 17 / 24;   // in the first day's shower
  const before = [g.boat.vx, g.boat.vz];
  for (let k = 0; k < 120; k++) w.tick(1 / 60);
  assert.deepEqual([g.boat.vx, g.boat.vz], before);
  // Out of the race the swollen river pushes along the current.
  g.races.run = null;
  for (let k = 0; k < 120; k++) w.tick(1 / 60);
  assert.ok(g.boat.vx > 0 && Math.abs(g.boat.vz) < 1e-9);
});

// ------------------------------------------------------------ folk

test("every camp has a keeper, and keepers talk about the weather, the board and you", () => {
  for (const c of CAMPS) assert.ok(KEEPERS[c.id]?.name, c.id);
  const plan = { rain: [15, 17], fogEnd: null, wind: 0.5 };
  const k = KEEPERS.fork;
  assert.match(keeperLine(k, { plan, hour: 9, errands: 2, visits: 0 }), /Rain/);
  assert.match(keeperLine(k, { plan, hour: 9, errands: 2, visits: 1 }), /2 errands/);
  assert.match(keeperLine(k, { plan, hour: 9, errands: 0, stars: 3, visits: 1 }), /one of ours/);
  assert.match(paddlerLine(0, { rain: 1 }), /wet/);
  assert.equal(typeof paddlerLine(3), "string");
});

test("trailPoint walks back along the wake", () => {
  const trail = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }];
  assert.deepEqual(trailPoint(trail, 5), { x: 10, z: 5 });
  assert.deepEqual(trailPoint(trail, 15), { x: 5, z: 0 });
  assert.deepEqual(trailPoint(trail, 99), { x: 0, z: 0 });
  assert.equal(trailPoint([], 3), null);
});

// ------------------------------------------------------------ errands

const ctx = (camp, extra = {}) => ({ seed: 1, day: 3, hour: 9, camp, camps: places.camps, landmarks: places.landmarks, ...extra });

test("errand boards are seeded per camp and day, two a day, never two of a kind", () => {
  for (const camp of places.camps) {
    const a = errandBoard(ctx(camp)), b = errandBoard(ctx(camp));
    assert.deepEqual(a, b);
    assert.ok(a.length >= 1 && a.length <= 2, `${camp.id}: ${a.length}`);
    assert.equal(new Set(a.map((e) => e.kind)).size, a.length);
    for (const e of a) {
      assert.equal(e.from, camp.id);
      assert.ok(e.pay > 0 && e.label);
      if (e.kind === "escort") assert.ok(places.camps.find((c) => c.id === e.to).level < camp.level, "escorts go downstream");
    }
  }
  const days = new Set(Array.from({ length: 6 }, (_, d) => errandBoard(ctx(places.camps[0], { day: d })).map((e) => e.label).join("|")));
  assert.ok(days.size > 1, "the board changes day to day");
});

test("no dusk errands late in the day; the lighthouse run only after dark", () => {
  for (const camp of places.camps) {
    assert.ok(!errandBoard(ctx(camp, { hour: 16 })).some((e) => e.kind === "dusk"));
    assert.ok(!errandBoard(ctx(camp, { hour: 12 })).some((e) => e.kind === "light"));
  }
  const town = places.camps.find((c) => c.id === "town");
  const night = errandBoard(ctx(town, { hour: 20 }));
  assert.ok(night.some((e) => e.kind === "light" && e.to === "lighthouse"));
});

test("stars cap at five; saved errand state is repaired field by field", () => {
  let n = 0; for (let k = 0; k < 9; k++) n = addStar(n);
  assert.equal(n, MAX_STARS);
  const d = normalizeErrands({ rep: { fork: 9, mill: "x", dock: 2.7 }, done: -1, taken: ["a", 3], pennant: 5, active: { kind: 1 } });
  assert.deepEqual(d.rep, { fork: 5, dock: 2 });
  assert.equal(d.done, 0); assert.deepEqual(d.taken, ["a"]); assert.equal(d.pennant, null); assert.equal(d.active, null);
  assert.deepEqual(normalizeErrands("junk"), { rep: {}, active: null, done: 0, taken: [], pennant: null });
  assert.deepEqual(normalizeLife(["x"]).weathered, []);
  assert.deepEqual(normalizeLife({ weathered: ["rain", "snow"] }).weathered, ["rain"]);
});

test("a lost-thing errand: take it, find the thing, bring it back, earn a star; three stars bring the pennant", () => {
  const g = fakeGame(), E = g.errands, camp = places.camps[0];
  const pay0 = g.journal.pay;
  for (let round = 0; round < PENNANT_AT; round++) {
    // Take a lost errand from this camp (searching days until one turns up).
    let e = null;
    for (let d = 0; d < 40 && !e; d++) { g.dayCount = d; e = E.board(camp).find((x) => x.kind === "lost"); }
    assert.ok(e, "a lost errand turns up");
    assert.ok(E.take(e));
    assert.equal(E.board(camp).includes(e), false, "a taken errand leaves the board");
    assert.match(E.hudLine(), /find/);
    g.boat.x = e.spot.x; g.boat.z = e.spot.z; E.tick(0.1);
    assert.equal(E.active.stage, "back");
    g.boat.x = camp.x; g.boat.z = camp.z; E.tick(0.1);
    assert.equal(E.active, null);
  }
  assert.equal(E.stars(camp.id), PENNANT_AT);
  assert.equal(E.pennant, camp.id, "the first pennant flies itself");
  assert.ok(g.journal.feats.has("pennant"));
  assert.ok(g.journal.pay > pay0);
  assert.ok(FEATS.find((f) => f.id === "pennant"));
});

test("a dusk errand reached late fails without a star", () => {
  const g = fakeGame(), E = g.errands;
  let e = null, camp = null;
  for (let d = 0; d < 40 && !e; d++) for (const c of places.camps) { g.dayCount = d; const x = E.board(c).find((q) => q.kind === "dusk"); if (x && !e) { e = x; camp = c; } }
  assert.ok(e);
  assert.ok(E.take(e));
  assert.ok(Math.abs(E.active.dueAt - (Math.floor(g.dayCount) + DUSK / 24)) < 1e-9);
  g.clock = 20 / 24; E.tick(0.1);
  assert.equal(E.active, null);
  assert.equal(E.stars(camp.id), 0);
  assert.match(g.log.toasts.at(-1), /dusk/);
});

test("an escort waits for the companion, and fails if you leave them far behind", () => {
  const g = fakeGame(), E = g.errands;
  let gap = 10;
  g.folk = { startEscort: () => true, endEscort: () => {}, escortGap: () => gap, keeperAt: () => null };
  let e = null;
  for (let d = 0; d < 40 && !e; d++) for (const c of places.camps) { g.dayCount = d; e ||= E.board(c).find((q) => q.kind === "escort"); }
  assert.ok(e);
  assert.ok(E.take(e));
  const to = places.camps.find((c) => c.id === e.to);
  g.boat.x = to.x; g.boat.z = to.z; gap = 100; E.tick(0.1);
  assert.ok(E.active, "waits while the companion is far back");
  gap = 10; E.tick(0.1);
  assert.equal(E.active, null);
  assert.equal(E.stars(e.from), 1);
  // Leaving them behind.
  g.dayCount += 1;
  const e2 = E.board(places.camps.find((c) => c.id === e.from)).find((q) => q.kind === "escort") || e;
  E.takenSet.delete(e2.id); E.take(e2);
  g.boat.x = 0; g.boat.z = 0; gap = 300;
  for (let k = 0; k < 40; k++) E.tick(1);
  assert.equal(E.active, null);
  assert.match(g.log.toasts.at(-1), /turned back/);
});

test("weathered: rain, fog and wind each count once; all three earn the feat", () => {
  const g = fakeGame();
  g.life.felt("rain"); g.life.felt("rain"); g.life.felt("fog");
  assert.equal(g.journal.feats.has("weathered"), false);
  g.life.felt("wind");
  assert.ok(g.journal.feats.has("weathered"));
});

// ------------------------------------------------------------ saves

// What Save.data() wrote in 0.2.1 (no `life`).
const SAVE_021 = {
  v: 1, seed: 1, boat: "kayak", pos: { x: 1200, z: 1300, heading: 0.5 }, clock: 0.4, day: 3, hull: 0.9,
  boatsOwned: ["raft", "kayak"], colour: null,
  journal: { found: ["fork", "lodge"], feats: ["first-rapid"], visited: ["fork"], pay: 80, deliveries: 2, explored: btoa("\x00".repeat(64)), fromSource: false, night: 10 },
  jobs: { active: null, taken: ["fork:2:0:0"] },
  races: { best: {} },
  progress: { gear: ["patch-kit"], chapters: ["first-water"], finds: [], rivers: ["long"], rank: 1, light: 0 },
  at: 1764000000000,
};

test("a 0.2.1 save (no life field) loads with life at its defaults", () => {
  const g = fakeGame();
  const n = normalizeSave(JSON.parse(JSON.stringify(SAVE_021)), { size: world.size });
  assert.ok(n.ok); assert.deepEqual(n.fixed, []);
  g.save.apply(n.data);
  assert.equal(g.dayCount, 3);
  assert.equal(g.journal.pay, 80);
  assert.deepEqual(g.errands.rep, {});
  assert.equal(g.errands.active, null);
  assert.equal(g.errands.pennant, null);
  assert.equal(g.life.weathered.size, 0);
  const out = g.save.data();
  assert.deepEqual(out.life, { errands: { rep: {}, done: 0, taken: [], pennant: null, active: null }, weathered: [] });
});

test("life round-trips through a save, and a damaged life field is dropped, not fatal", () => {
  const g = fakeGame();
  g.errands.rep = { fork: 3, mill: 1 }; g.errands.done = 4; g.errands.pennant = "fork"; g.errands.takenSet.add("e:fork:1:0");
  g.life.weathered.add("fog");
  const text = JSON.stringify({ ...SAVE_021, life: g.life.data() });
  const g2 = fakeGame();
  const n = normalizeSave(JSON.parse(text), { size: world.size });
  g2.save.apply(n.data);
  assert.deepEqual(g2.errands.rep, { fork: 3, mill: 1 });
  assert.equal(g2.errands.done, 4); assert.equal(g2.errands.pennant, "fork");
  assert.ok(g2.errands.takenSet.has("e:fork:1:0"));
  assert.ok(g2.life.weathered.has("fog"));
  for (const bad of ["x", 7, [1, 2], null]) {
    const m = normalizeSave({ ...SAVE_021, life: bad }, { size: world.size });
    assert.ok(m.ok);
    const g3 = fakeGame();
    g3.save.apply(m.data);
    assert.deepEqual(g3.errands.rep, {});
    assert.equal(g3.journal.pay, 80, "the rest of the save is untouched");
  }
});

test("a saved errand missing what it needs is dropped rather than left to throw", () => {
  assert.equal(normalizeErrands({ active: { kind: "escort", from: "fork", to: "ferry", pay: 30 } }).active, null);
  assert.equal(normalizeErrands({ active: { kind: "lost", from: "fork", to: "arch", item: "a hat", pay: 20, spot: { x: "1" } } }).active, null);
  assert.ok(normalizeErrands({ active: { kind: "dusk", from: "fork", to: "ferry", pay: 30, dueAt: 3.8 } }).active);
});

test("an errand finished by shuttle pays but earns no star", () => {
  const g = fakeGame(), E = g.errands;
  let e = null, camp = null;
  for (let d = 0; d < 40 && !e; d++) for (const c of places.camps) { g.dayCount = d; const x = E.board(c).find((q) => q.kind === "dusk"); if (x && !e) { e = x; camp = c; } }
  g.clock = 8 / 24;
  assert.ok(E.take(e));
  const pay = g.journal.pay;
  g.life.onShuttle();
  const d = E.dest(); g.boat.x = d.x; g.boat.z = d.z; E.tick(0.1);
  assert.equal(E.active, null);
  assert.equal(E.stars(camp.id), 0);
  assert.equal(g.journal.pay, pay + e.pay);
});

// Polish 0.3.1: paddlers ease round rocks; the escort keeps to your wake.
test("dodgeLat picks the clear line nearest home", () => {
  assert.equal(dodgeLat(0.2, 0.2, 5, []), 0.2);                        // no rocks: home
  const rock = [{ lateral: 1, r: 1 }];                                  // on river-right of centre
  const f = dodgeLat(0.1, 0.1, 5, rock);
  assert.ok(Math.abs(f * 5 - 1) >= 1 + DODGE_BEAM, "clear of the rock");
  assert.ok(f < 0, "goes round the open side");
  assert.equal(dodgeLat(0.3, 0.3, 2, [{ lateral: 0, r: 5 }]), 0.3);     // no gap anywhere: hold the line
});

test("the escort follows your wake round a bend, not across the bank", () => {
  const boat = { x: 0, z: 0, vx: 4, vz: 0, heading: 0 };
  const g = { boat, world: { n: 2, cell: 1000, water: new Float32Array(4).fill(10) } };
  const f = Object.create(Folk.prototype);
  f.game = g;
  const npc = { pose: { x: -8, y: 10, z: 0, heading: 0, vx: 0, vz: 0 } };
  f.escort = { npc, trail: [{ x: -8, z: 0 }, { x: 0, z: 0 }], behind: 8 };
  // You paddle 40 m east, then 40 m south: an L-shaped bend.
  const path = [];
  for (let t = 0; t < 20; t += 1 / 30) {
    if (t < 10) { boat.x = 4 * t; boat.vx = 4; boat.vz = 0; } else { boat.x = 40; boat.z = 4 * (t - 10); boat.vx = 0; boat.vz = 4; }
    f.tickEscort(1 / 30);
    path.push([npc.pose.x, npc.pose.z]);
  }
  // Every escort position lies on your line (the bank is the inside of the L).
  const offLine = path.filter(([x, z]) => Math.min(Math.abs(z), Math.abs(x - 40) + Math.max(0, -z)) > 2.1).length;
  assert.equal(offLine, 0);
  const gap = Math.hypot(npc.pose.x - boat.x, npc.pose.z - boat.z);
  assert.ok(gap > 5 && gap < 14, `keeps about 9 m back (${gap.toFixed(1)})`);
});

test("fog hides far labels and rapid calls, near ones stay", async () => {
  assert.equal(fogFade(500, 0), 1);                       // clear air
  assert.equal(fogFade(10, 1), 1);                         // close by in thick fog
  assert.equal(fogFade(60, 1), 0);                         // gone past 45 m
  assert.ok(fogFade(300, 0.3) > fogFade(300, 0.8));        // thinner fog, further sight
  const { Rows } = await import("../web/src/render/bridge.js");
  const g = { boat: { x: 0, z: 0 }, pos() { return this.boat; } };
  const w = new Weather(g);
  w.local.fog = 1;
  const R = new Rows(8);
  R.push(10, 0, 0, 14, 1, 1, 1, 1); R.push(200, 0, 0, 14, 1, 1, 1, 1);
  w.fadeLabels(R);
  assert.deepEqual([R.view()[7], R.view()[15]], [1, 0]);
  g.trails = { reveal: {} };                               // the lookout lifts the fog
  assert.equal(w.fade(200, 0), 1);
});
