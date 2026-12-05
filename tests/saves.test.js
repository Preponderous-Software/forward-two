// Released saves keep loading. Each fixture in tests/fixtures/saves/ is what localStorage held (key ->
// the stored string) after a released build wrote it: that release's web download (0.1.0, 0.3.0) or
// main at 0.5.0, booted in headless Chromium (?quality=1&server=off), a few values set on
// window.__f2 (the day, the boats owned, the paint), and saved by the game's own Save.write():
//   v1-0.1.0-start.json   0.1.0, a new game (no day, progress or trails yet)
//   v1-0.3.0-kayak.json   0.3.0, day 2, a kayak bought
//   v1-0.5.0-canoe.json   0.5.0, day 5, a canoe bought and the boat painted (tackle, coast,
//                         expedition and co-op fields)
// Every one is loaded here through web/src/game/save.js (Save.load, then Save.apply), the path the game
// loads with, and must come back whole: nothing repaired, nothing dropped, nothing read-only.
//
// Contract (save.js): released fixtures never change. A new save format bumps VERSION, keeps
// normalizeSave reading every older format, and adds a v<VERSION>-<name>.json fixture, listed below.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { Save, KEY, VERSION, parseSave } from "../web/src/game/save.js";

const FIXTURES = [
  "v1-0.1.0-start.json",
  "v1-0.3.0-kayak.json",
  "v1-0.5.0-canoe.json",
];
const DIR = new URL("./fixtures/saves/", import.meta.url);
const SIZE = 3072;   // both world presets (terrain.js PRESETS: (n - 1) * cell)

function fixture(name) {
  const data = JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
  for (const [k, v] of Object.entries(data)) assert.equal(typeof v, "string", `${name}: ${k} must hold the stored string`);
  return data;
}
class MemStorage {
  constructor(init) { this.m = new Map(Object.entries(init)); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
// A game whose systems record what Save.apply hands them.
function recordingGame() {
  const sys = () => ({ got: undefined, restore(d) { this.got = d; } });
  return {
    params: new URLSearchParams(""), world: { seed: 1, size: SIZE },
    boat: { kind: "raft", x: 0, z: 0, heading: 0, hull: 1 }, clock: 0, dayCount: 0, colour: null, boatsOwned: new Set(["raft"]),
    journal: sys(), jobs: sys(), races: sys(), river: sys(), ashore: sys(), life: sys(), trails: sys(), tackle: sys(), tide: sys(),
    expedition: sys(), coop: sys(), progress: { ...sys(), fit() {} },
  };
}
function boot(name) {
  const data = fixture(name);
  const storage = new MemStorage(data);
  const game = recordingGame();
  const save = new Save(game, storage);
  const loaded = save.load();
  if (loaded) save.apply(loaded);
  return { data, storage, game, save, loaded };
}

test("every fixture is listed, and every listed fixture exists", () => {
  assert.deepEqual(readdirSync(DIR).sort(), [...FIXTURES].sort());
});

test("there is a fixture for every save format up to VERSION", () => {
  assert.equal(VERSION, 1);
  for (let v = 1; v <= VERSION; v++) assert.ok(FIXTURES.some((f) => f.startsWith(`v${v}-`)), `no fixture for format ${v}`);
  for (const f of FIXTURES) assert.match(f, /^v\d+-[a-z0-9.-]+\.json$/);
});

test("every fixture loads whole: nothing repaired, nothing read-only, nothing written", () => {
  for (const name of FIXTURES) {
    const { data, storage, save, loaded } = boot(name);
    const p = parseSave(data[KEY], { size: SIZE });
    assert.ok(p.ok, `${name}: ${p.reason}`);
    assert.deepEqual(p.fixed, [], `${name}: repaired ${p.fixed}`);
    assert.ok(loaded, `${name}: loaded`);
    assert.equal(save.readOnly, null, name);
    assert.equal(save.recovered, null, name);
    assert.equal(save.notice(), null, name);
    assert.deepEqual([...storage.m.keys()].sort(), Object.keys(data).sort(), `${name}: loading writes nothing`);
    assert.equal(storage.getItem(KEY), data[KEY], name);
  }
});

test("every field a fixture holds reaches the game", () => {
  for (const name of FIXTURES) {
    const { data, game } = boot(name);
    const raw = JSON.parse(data[KEY]);
    assert.ok(Math.abs(game.clock - raw.clock) < 1e-12, `${name}: clock`);   // normalizeSave wraps it into [0, 1)
    assert.deepEqual([...game.boatsOwned], raw.boatsOwned, name);
    assert.deepEqual(game.journal.got, raw.journal, `${name}: journal`);
    for (const [field, sys] of [["jobs", "jobs"], ["races", "races"], ["river", "river"], ["ashore", "ashore"], ["progress", "progress"],
      ["life", "life"], ["trails", "trails"], ["tackle", "tackle"], ["coast", "tide"], ["expedition", "expedition"], ["coop", "coop"]]) {
      assert.deepEqual(game[sys].got, raw[field], `${name}: ${field}`);
    }
    if (raw.day !== undefined) assert.equal(game.dayCount, raw.day, name);
  }
});

test("v1-0.1.0-start.json: a 0.1.0 new game, before days, progress and trails existed", () => {
  const raw = JSON.parse(fixture("v1-0.1.0-start.json")[KEY]);
  for (const k of ["day", "progress", "trails", "tackle", "coast", "expedition", "coop"]) assert.equal(k in raw, false, k);
  const { game, loaded } = boot("v1-0.1.0-start.json");
  assert.equal(loaded.boat, "raft");
  assert.deepEqual([...game.boatsOwned], ["raft"]);
  assert.equal(game.dayCount, 0);
});

test("v1-0.3.0-kayak.json: day 2 with a kayak", () => {
  const { game, loaded } = boot("v1-0.3.0-kayak.json");
  assert.equal(game.dayCount, 2);
  assert.deepEqual([...game.boatsOwned], ["raft", "kayak"]);
  assert.ok(loaded.trails && !loaded.tackle);
});

test("v1-0.5.0-canoe.json: day 5, a canoe and a painted boat", () => {
  const { game, loaded } = boot("v1-0.5.0-canoe.json");
  assert.equal(game.dayCount, 5);
  assert.deepEqual([...game.boatsOwned], ["raft", "kayak", "canoe"]);
  assert.deepEqual(game.colour, [0.8, 0.3, 0.1]);
  assert.ok(loaded.tackle && loaded.coast && loaded.expedition && loaded.coop);
});
