// Trails lane (0.3.0): portage and lookout layout, wildlife placement, and
// the optional `trails` save field (old saves load; bad values are repaired).
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateWorld, heightAt, waterAt } from "../web/src/world/terrain.js";
import { buildRapids } from "../web/src/sim/rapids.js";
import { Places } from "../web/src/game/places.js";
import { MeshBuilder, forestMeshes } from "../web/src/render/meshes.js";
import { featureIndex } from "../web/src/sim/boat.js";
import { portageRoutes, lookoutRoutes, distToPath, resample, pathLength, normalizeTrails, MIN_RISE, steerAroundTrees, TRAIL_CLEAR, dry } from "../web/src/game/trail-layout.js";
import { placeWildlife, startleDistance, ANIMAL_KINDS } from "../web/src/game/wildlife.js";
import { Save, KEY, normalizeSave } from "../web/src/game/save.js";

const world = generateWorld(1, "tiny");
const places = new Places({ world });
{ const b = new MeshBuilder(); for (const c of places.camps) places.buildCamp(b, c, () => 0.5); }
const rapids = buildRapids(world);
const isDry = (x, z) => Number.isNaN(waterAt(world, x, z));

test("resample and distToPath", () => {
  const p = resample([[0, 0], [10, 0], [10, 10]], 2);
  assert.ok(Math.abs(pathLength(p) - 20) < 0.01);
  assert.ok(p.every((q, i) => !i || Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) <= 2.0001));
  assert.equal(distToPath(p, 5, 3), 3);
  assert.equal(distToPath(p, 12, 5), 2);
});

test("portages go round the High Falls and the Throat on dry ground", () => {
  const P = portageRoutes(world, rapids);
  assert.deepEqual(P.map((p) => p.id), ["falls", "throat"]);
  for (const p of P) {
    const r = rapids.find((q) => q.name === p.rapid);
    assert.ok(p.take.s < r.s0 && p.put.s > r.s1, `${p.id}: take-out above, put-in below`);
    assert.ok(p.path.length > 5 && p.length > 40, `${p.id}: a real walk`);
    const wet = p.path.filter(([x, z]) => !isDry(x, z)).length;
    assert.ok(wet <= 2, `${p.id}: trail stays out of the river (${wet} wet points)`);
    assert.ok(!Number.isNaN(waterAt(world, p.put.boat.x, p.put.boat.z)), `${p.id}: the boat relaunches in water`);
    assert.ok(heightAt(world, ...p.path[0]) > heightAt(world, ...p.path[p.path.length - 1]), `${p.id}: the carry goes downhill`);
  }
});

test("lookouts climb from camps to high ground", () => {
  const L = lookoutRoutes(world, places.camps);
  assert.ok(L.length >= 3 && L.length <= 4);
  for (const l of L) {
    assert.ok(l.rise >= MIN_RISE);
    assert.ok(places.camps.some((c) => c.id === l.camp));
    assert.ok(l.path.every(([x, z]) => isDry(x, z)), `${l.id}: no water on the trail`);
    const end = l.path[l.path.length - 1];
    assert.ok(Math.hypot(end[0] - l.summit.x, end[1] - l.summit.z) < 1);
  }
  assert.equal(new Set(L.map((l) => l.name)).size, L.length);
});

// Polish 0.3.1: the forest is grown before the trails, so trunks stood on
// the footpaths. The paths now bend round them.
test("trails bend round tree trunks and keep their ends", () => {
  const { trees } = forestMeshes(generateWorld(1, "tiny"), 1, 2);
  const idx = featureIndex(trees, 12);
  const touches = (P) => {
    let n = 0;
    for (let i = 1; i < P.length; i++) for (const t of trees) {
      const [ax, az] = P[i - 1], [bx, bz] = P[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const u = Math.max(0, Math.min(1, ((t.x - ax) * dx + (t.z - az) * dz) / L2));
      if (Math.hypot(ax + dx * u - t.x, az + dz * u - t.z) < t.r + 0.75) n++;   // the strip is 1.5 m wide
    }
    return n;
  };
  let before = 0, after = 0;
  for (const r of [...portageRoutes(world, rapids), ...lookoutRoutes(world, places.camps)]) {
    const P = steerAroundTrees(r.path, idx, (x, z) => dry(world, x, z));
    before += touches(r.path); after += touches(P);
    assert.deepEqual(P[0], r.path[0]); assert.deepEqual(P.at(-1), r.path.at(-1));
    assert.ok(pathLength(P) < r.length * 1.3, `${r.id}: a bend, not a new route`);
  }
  assert.ok(before > 0, "the tiny world has trunks on its trails to steer round");
  assert.equal(after, 0);
  // A lone tree on a straight path: the path goes round it, clear of the trunk.
  const one = featureIndex([{ x: 10, z: 0.2, r: 0.5 }], 12);
  const P = steerAroundTrees([[0, 0], [20, 0]], one, () => true);
  assert.ok(P.length > 2 && distToPath(P, 10, 0.2) >= 0.5 + TRAIL_CLEAR - 0.01);
});

test("wildlife is placed by habitat, deterministically", () => {
  const A = placeWildlife(world, 1), B = placeWildlife(world, 1);
  assert.deepEqual(A, B);
  for (const k of ANIMAL_KINDS) assert.ok(A.some((a) => a.kind === k), `has ${k}`);
  for (const a of A) {
    if (a.kind === "deer") assert.ok(isDry(a.x, a.z), "deer on land");
    if (a.kind === "heron" || a.kind === "otter") assert.ok(!isDry(a.x, a.z), `${a.kind} in water`);
  }
  assert.ok(startleDistance("heron", false) > startleDistance("heron", true), "a boat spooks herons sooner than a quiet walker");
  assert.equal(startleDistance("eagle", true), 0);
});

test("normalizeTrails defaults and repairs", () => {
  assert.deepEqual(normalizeTrails(undefined), { portaged: [], summits: [], stones: [], spotted: [] });
  const t = normalizeTrails({ portaged: ["falls", "falls", 7], summits: "tarn", spotted: ["heron"], later: { keep: 1 } });
  assert.deepEqual(t.portaged, ["falls"]);
  assert.deepEqual(t.summits, []);
  assert.deepEqual(t.spotted, ["heron"]);
  assert.deepEqual(t.later, { keep: 1 }, "unknown fields survive");
});

class MemStorage {
  constructor(init = {}) { this.m = new Map(Object.entries(init)); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

function fakeGame(trails) {
  return {
    params: new URLSearchParams(""), world: { seed: 1, size: 3072 },
    boat: { kind: "canoe", x: 1200, z: 900, heading: 0.5, hull: 0.8, swimming: false }, caller: { rapid: null }, clock: 0.4, colour: null,
    boatsOwned: new Set(["raft", "canoe"]),
    journal: { d: null, data() { return this.d; }, restore(d) { this.d = d; } },
    jobs: { data: () => ({ active: [] }), restore() {} }, races: { data: () => ({ best: {} }), restore() {} },
    hud: { toast() {} }, trails,
  };
}

// A save exactly as 0.2.1 wrote it: no `trails` field.
const SAVE_021 = JSON.stringify({ v: 1, seed: 1, boat: "canoe", pos: { x: 1141, z: 1300, heading: 1 }, clock: 0.3, day: 2, hull: 0.9,
  boatsOwned: ["raft", "canoe"], colour: null, journal: { found: ["fork"], feats: ["first-rapid"], visited: ["fork"], pay: 55, deliveries: 1, explored: "", fromSource: false, night: 0 },
  jobs: { active: [] }, races: { best: {} }, progress: { claimed: [] }, future: { keep: true }, at: 1000 });

test("a 0.2.1 save loads with an empty trail log and keeps everything else", () => {
  let got = "unset";
  const trails = { restore(d) { got = normalizeTrails(d); }, data: () => got };
  const st = new MemStorage({ [KEY]: SAVE_021 });
  const g = fakeGame(trails), s = new Save(g, st);
  const d = s.load();
  assert.ok(d);
  s.apply(d);
  assert.deepEqual(got, { portaged: [], summits: [], stones: [], spotted: [] });
  got.portaged.push("falls");
  assert.ok(s.write());
  const saved = JSON.parse(st.getItem(KEY));
  assert.deepEqual(saved.trails.portaged, ["falls"]);
  assert.deepEqual(saved.journal.found, ["fork"]);
  assert.deepEqual(saved.future, { keep: true }, "fields this build does not know survive");
  assert.equal(st.getItem(`${KEY}.bak`), SAVE_021, "the 0.2.1 save is backed up first");
});

test("a bad trails field is dropped, not fatal; a build without trails keeps the saved log", () => {
  const r = normalizeSave({ v: 1, trails: "oops" }, { size: 3072 });
  assert.equal(r.ok, true);
  assert.equal(r.data.trails, undefined);
  const withLog = JSON.stringify({ ...JSON.parse(SAVE_021), trails: { portaged: ["throat"], summits: [], stones: [], spotted: ["deer"] } });
  const st = new MemStorage({ [KEY]: withLog });
  const s = new Save(fakeGame(undefined), st);
  s.apply(s.load());
  assert.ok(s.write());
  assert.deepEqual(JSON.parse(st.getItem(KEY)).trails.spotted, ["deer"]);
});
