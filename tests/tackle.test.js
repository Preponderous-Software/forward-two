// Tackle (0.5.0): rods change the fight, lures change what bites, the Wicker
// Creel carries more, paints colour the boat. Every rod lands every fish for a
// careful angler, and without tackle a cast is exactly what it was in 0.4.1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SPECIES, SPECIES_BY_ID, FIGHT, pickSpecies, newCast, stepCast, strike, isOver, weightFor, fightOf, catchable } from "../web/src/game/fishing.js";
import { RODS, LURES, PAINTS, EXTRAS, ITEM, CREEL_BIG, Tackle, cleanTackle, cycleId } from "../web/src/game/tackle.js";
import { Ashore, CREEL } from "../web/src/game/ashore.js";
import { FEATS } from "../web/src/game/journal.js";
import { ART } from "../web/src/ui/badges.js";
import { rodSvg, lureSvg, paintSvg, creelSvg } from "../web/src/ui/tackleart.js";
import { boatMesh } from "../web/src/render/boats.js";
import { mulberry32 } from "../web/src/world/rng.js";

const rodFight = (id) => RODS.find((r) => r.id === id).fight;
const bait = (id) => LURES.find((l) => l.id === id).bait;

// The same careful angler as tests/ashore.test.js: reels while the tension is
// under `light`, and lets go a quarter of a second after a surge starts.
function carefulFight(sp, seed, light, rod = null) {
  const r = mulberry32(seed), c = newCast(r, { water: sp.waters[0], hour: 12, rod });
  c.sp = sp; c.kg = weightFor(sp, r);
  c.state = "bite"; strike(c);
  const t0 = c.t;
  let surgeFor = 0;
  for (let k = 0; k < 30 * 240 && !isOver(c); k++) {
    surgeFor = c.surge > 0 ? surgeFor + 1 / 30 : 0;
    stepCast(c, 1 / 30, c.tension < light && surgeFor < 0.25);
  }
  return { state: c.state, secs: c.t - t0 };
}
const landed = (sp, light, rod, N = 30) => { let n = 0, t = 0; for (let s = 1; s <= N; s++) { const f = carefulFight(sp, s * 13 + 1, light, rod); if (f.state === "landed") { n++; t += f.secs; } } return { n, mean: n ? t / n : Infinity }; };

test("without tackle a cast is exactly 0.4.1's: same fish, same bite, same fight", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const a = newCast(mulberry32(seed), { water: "lake", hour: 20 }), b = newCast(mulberry32(seed), { water: "lake", hour: 20, rod: null, lure: null });
    assert.equal(a.sp.id, b.sp.id); assert.equal(a.kg, b.kg); assert.equal(a.biteAt, b.biteAt); assert.equal(a.nibbles, b.nibbles);
    assert.ok(!("rod" in a) && !("rod" in b));
    // The starting rod and worm carry no tuning: castOpts() for them is { rod: null, lure: null }.
    assert.equal(RODS[0].fight, null); assert.equal(LURES[0].bait, null);
  }
  assert.deepEqual(fightOf(newCast(mulberry32(1))), { zone: FIGHT.zone, snapAfter: FIGHT.snapAfter, slackAfter: FIGHT.slackAfter, surge: 1, reel: 1 });
  for (let seed = 1; seed <= 30; seed++) assert.equal(pickSpecies("long", 12, mulberry32(seed)).id, pickSpecies("long", 12, mulberry32(seed), null).id);
});

for (const rod of RODS) {
  test(`${rod.name}: every fish can be landed by letting go on its surges, anywhere in the green`, () => {
    for (const sp of SPECIES) {
      if (sp.id === "old-pike") continue;
      for (const light of [0.5, 0.75]) assert.equal(landed(sp, light, rod.fight).n, 30, `${sp.name} reeling up to ${light}`);
    }
  });
  test(`${rod.name}: Old Ironjaw lands for a light hand`, () => {
    assert.equal(landed(SPECIES_BY_ID["old-pike"], 0.5, rod.fight).n, 30);
  });
}

test("the Stout Rod rides higher tension: Old Ironjaw comes in even ridden near the red", () => {
  const sp = SPECIES_BY_ID["old-pike"];
  assert.equal(landed(sp, 0.75, null).n, 0, "the hazel rod snaps");
  assert.equal(landed(sp, 0.82, rodFight("stout")).n, 30, "the stout rod holds");
  const f = fightOf({ rod: rodFight("stout"), kg: 5 });
  assert.ok(f.zone[1] > FIGHT.zone[1] && f.snapAfter > FIGHT.snapAfter);
});

test("the Willow Wand lands small fish much faster, but snaps sooner in the red", () => {
  for (const id of ["dace", "perch", "mackerel"]) {
    const hazel = landed(SPECIES_BY_ID[id], 0.5, null).mean, wand = landed(SPECIES_BY_ID[id], 0.5, rodFight("wand")).mean;
    assert.ok(wand < hazel * 0.7, `${id}: ${wand.toFixed(1)} s vs ${hazel.toFixed(1)} s`);
  }
  assert.ok(fightOf({ rod: rodFight("wand"), kg: 3 }).snapAfter < FIGHT.snapAfter);
  assert.equal(fightOf({ rod: rodFight("wand"), kg: 3 }).reel, 1, "no help with big fish");
});

test("the Greenheart Rod lands big fish faster and the legend in the upper green", () => {
  for (const id of ["pike", "salmon", "sea-bass"]) {
    const hazel = landed(SPECIES_BY_ID[id], 0.5, null).mean, green = landed(SPECIES_BY_ID[id], 0.5, rodFight("greenheart")).mean;
    assert.ok(green < hazel * 0.8, `${id}: ${green.toFixed(1)} s vs ${hazel.toFixed(1)} s`);
  }
  assert.equal(landed(SPECIES_BY_ID["old-pike"], 0.75, rodFight("greenheart")).n, 30);
});

const share = (water, hour, lure, ids, N = 6000) => { const r = mulberry32(99); let n = 0; for (let i = 0; i < N; i++) if (ids.includes(pickSpecies(water, hour, r, lure).id)) n++; return n / N; };

test("lures change what bites: spinner for trout, deadbait for pike, feather for mackerel", () => {
  const trout = ["brown-trout", "rainbow-trout", "golden-trout", "char", "cutthroat", "grayling"];
  for (const w of ["long", "bright"]) assert.ok(share(w, 12, bait("spinner"), trout) > share(w, 12, null, trout) * 1.25, w);
  assert.ok(share("cold", 12, bait("spinner"), ["boot"]) < share("cold", 12, null, ["boot"]) * 0.5, "the Coldwater is all char and trout anyway: fewer boots");
  assert.ok(share("lake", 20, bait("deadbait"), ["pike", "old-pike"]) > share("lake", 20, null, ["pike", "old-pike"]) * 1.3);
  assert.ok(share("lake", 20, bait("deadbait"), ["old-pike"]) > share("lake", 20, null, ["old-pike"]) * 2, "the old one likes it best");
  assert.ok(share("sea", 12, bait("feather"), ["mackerel", "sea-bass"]) > share("sea", 12, null, ["mackerel", "sea-bass"]) * 1.2);
  // A lure never brings a fish to the wrong water or hour.
  for (const l of LURES) for (const w of ["long", "lake", "sea"]) for (const h of [3, 6, 12]) {
    const ok = new Set(catchable(w, h).map((s) => s.id)); const r = mulberry32(5);
    for (let i = 0; i < 200; i++) assert.ok(ok.has(pickSpecies(w, h, r, l.bait).id));
  }
});

test("deadbait bites sooner at dusk and dawn, not by day", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const worm = newCast(mulberry32(seed), { water: "lake", hour: 20 }), dead = newCast(mulberry32(seed), { water: "lake", hour: 20, lure: bait("deadbait") });
    assert.ok(Math.abs(dead.biteAt - worm.biteAt * 0.55) < 1e-9);
    const day = newCast(mulberry32(seed), { water: "lake", hour: 12, lure: bait("deadbait") }), dayW = newCast(mulberry32(seed), { water: "lake", hour: 12 });
    assert.equal(day.biteAt, dayW.biteAt);
  }
});

test("prices: a few catches for a lure, a dusk session for the best rod", () => {
  for (const x of [...RODS, ...LURES, ...EXTRAS, ...PAINTS]) assert.ok(Number.isInteger(x.price) && x.price >= 0 && x.price <= 200, x.id);
  for (const l of LURES.filter((x) => x.price)) assert.ok(l.price >= 25 && l.price <= 60, l.id);
  const best = Math.max(...RODS.map((r) => r.price));
  assert.ok(best >= 120 && best <= 200);
  assert.equal(RODS.filter((r) => r.price === 0).length, 1); assert.equal(LURES.filter((r) => r.price === 0).length, 1);
  assert.equal(new Set(Object.keys(ITEM)).size, RODS.length + LURES.length + EXTRAS.length + PAINTS.length, "ids are unique");
});

test("cleanTackle repairs damaged saves and never throws", () => {
  assert.deepEqual(cleanTackle(undefined), { owned: [], rod: "hazel", lure: "worm", paint: null, rest: {} });
  for (const junk of [null, 1, "x", [], { owned: "x" }, { owned: [null, 3, {}] }, { rod: 5 }, { paint: [] }]) {
    assert.doesNotThrow(() => cleanTackle(junk));
    const c = cleanTackle(junk); assert.equal(c.rod, "hazel"); assert.equal(c.lure, "worm"); assert.equal(c.paint, null);
  }
  const d = cleanTackle({ owned: ["stout", "stout", "hazel", "dragon-rod", "spinner", "heron"], rod: "greenheart", lure: "spinner", paint: "midnight", extra: 1 });
  assert.deepEqual(d.owned, ["stout", "dragon-rod", "spinner", "heron"], "free and repeated ids dropped; a newer build's ids kept");
  assert.deepEqual(d.rest, { extra: 1 }, "unknown keys kept to write back");
  assert.equal(d.rod, "hazel", "a rod you don't own falls back");
  assert.equal(d.lure, "spinner");
  assert.equal(d.paint, null, "a paint you don't own falls back");
  assert.equal(cleanTackle({ owned: ["heron"], paint: "heron", rod: "spinner" }).paint, "heron");
  assert.equal(cleanTackle({ owned: ["spinner"], rod: "spinner" }).rod, "hazel", "a lure is not a rod");
});

function fakeGame(pay = 500) {
  const toasts = [], feats = [];
  const g = {
    params: new URLSearchParams(""), world: { seed: 1, size: 3072, rivers: [] }, places: { camps: [] }, bridge: { mesh() { return 0; } },
    boat: { kind: "raft", x: 900, z: 900, heading: 0, hull: 1, swimming: false }, clock: 0.4,
    hud: { toast(t) { toasts.push(t); }, card() {} },
    journal: { pay, feat(id) { feats.push(id); }, earn(n) { this.pay += n; } },
  };
  g.toasts = toasts; g.feats = feats;
  g.ashore = new Ashore(g); g.tackle = new Tackle(g);
  return g;
}

test("buying: pay comes off the journal, the new rod or lure is used, too dear is refused", () => {
  const g = fakeGame(100), T = g.tackle;
  assert.equal(T.buy("greenheart"), false); assert.equal(g.journal.pay, 100); assert.ok(/160/.test(g.toasts.at(-1)));
  assert.ok(T.buy("spinner")); assert.equal(g.journal.pay, 65); assert.equal(T.lure, "spinner");
  assert.equal(T.buy("spinner"), false, "only once");
  assert.equal(T.buy("hazel"), false, "the starters are not for sale");
  assert.equal(T.buy("nonsense"), false);
  assert.deepEqual(T.castOpts(), { rod: null, lure: bait("spinner") });
  assert.ok(T.buy("wand")); assert.equal(T.rod, "wand"); assert.equal(T.castOpts().rod, rodFight("wand"));
  assert.ok(T.equip("hazel")); assert.equal(T.rod, "hazel");
  assert.equal(T.equip("stout"), false, "not owned");
  assert.equal(T.equip("heron"), false, "a paint is not tackle");
});

test("A / D cycle through what you own; with only the starters they say where to buy more", () => {
  const g = fakeGame(1000), T = g.tackle;
  T.swapKeys(new Map([["left", 1]])); assert.equal(T.rod, "hazel"); assert.ok(/Saltmouth/.test(g.toasts.at(-1)));
  T.swapKeys(new Map());
  T.buy("wand"); T.buy("stout"); T.equip("hazel");
  T.swapKeys(new Map([["left", 1]])); assert.equal(T.rod, "wand");
  T.swapKeys(new Map([["left", 1]])); assert.equal(T.rod, "wand", "held, not pressed again");
  T.swapKeys(new Map()); T.swapKeys(new Map([["left", 1]])); assert.equal(T.rod, "stout");
  T.swapKeys(new Map()); T.swapKeys(new Map([["left", 1]])); assert.equal(T.rod, "hazel", "wraps round");
  T.buy("feather"); T.equip("worm");
  T.swapKeys(new Map([["right", 1]])); assert.equal(T.lure, "feather");
  assert.equal(cycleId(LURES, () => true, "feather", -1), "deadbait");
});

test("the Wicker Creel carries more fish, and the fish it carries survive a reload", () => {
  const g = fakeGame(1000), A = g.ashore;
  const land = () => A.finish({ state: "landed", sp: SPECIES_BY_ID.perch, kg: 0.4, water: "lake" });
  for (let i = 0; i < CREEL + 2; i++) land();
  assert.equal(A.creel.length, CREEL, "the old creel is full at 6");
  assert.equal(A.creelSize(), CREEL);
  g.tackle.buy("wicker-creel");
  assert.equal(A.creelSize(), CREEL_BIG);
  for (let i = 0; i < 10; i++) land();
  assert.equal(A.creel.length, CREEL_BIG);
  const back = new Ashore(fakeGame()); back.restore(JSON.parse(JSON.stringify(A.data())));
  assert.equal(back.creel.length, CREEL_BIG);
});

test("paint: a bought paint colours the hull and trim; your own colour comes back", () => {
  const g = fakeGame(200), T = g.tackle;
  assert.equal(T.paintColour(), null);
  assert.equal(T.usePaint("kingfisher"), false, "not bought");
  assert.ok(T.buy("kingfisher")); assert.equal(T.paint, "kingfisher");
  const c = T.paintColour(), p = PAINTS.find((x) => x.id === "kingfisher");
  assert.deepEqual([...c], p.hull); assert.deepEqual(c.trim, p.trim);
  assert.ok(g.feats.includes("fresh-paint"));
  assert.ok(T.usePaint(null)); assert.equal(T.paintColour(), null);
  // The trim reaches the hull's mesh on every boat.
  const has = (m, col) => { for (let i = 0; i < m.colors.length; i += 3) if (Math.abs(m.colors[i] - col[0]) < 1e-3 && Math.abs(m.colors[i + 1] - col[1]) < 1e-3 && Math.abs(m.colors[i + 2] - col[2]) < 1e-3) return true; return false; };
  for (const kind of ["raft", "kayak", "canoe", "dory"]) {
    assert.ok(has(boatMesh(kind, c), p.trim), `${kind} shows the trim`);
    assert.ok(!has(boatMesh(kind, [...p.hull]), p.trim), `${kind} unpainted has no trim`);
  }
});

test("Well Kitted Angler: own every rod and lure; tackle feats have badge art", () => {
  const g = fakeGame(5000), T = g.tackle;
  for (const x of [...RODS, ...LURES]) if (x.price) T.buy(x.id);
  assert.ok(g.feats.includes("angler-kit"));
  for (const id of ["angler-kit", "fresh-paint"]) { const f = FEATS.find((x) => x.id === id); assert.ok(f && ART[f.icon], id); }
  for (const r of RODS) assert.ok(/<svg/.test(rodSvg(r.id)));
  for (const l of LURES) assert.ok(/<svg/.test(lureSvg(l.id)));
  for (const p of PAINTS) assert.ok(/<svg/.test(paintSvg(p)));
  assert.ok(/<svg/.test(creelSvg()));
});

test("the shop sells only at Saltmouth; the tackle box elsewhere only lets you choose", () => {
  const g = fakeGame(300), T = g.tackle;
  const town = T.fireHtml({ id: "town" }), fork = T.fireHtml({ id: "fork" });
  assert.ok(/data-tk-buy="greenheart"/.test(town) && /data-tk-buy="wicker-creel"/.test(town));
  assert.ok(!/data-tk-buy/.test(fork) && /data-tk-use="hazel"/.test(fork));
  assert.ok(/The tackle shop/.test(town) && /Tackle box/.test(fork));
  const paints = T.paintHtml();
  assert.ok(/data-tk-buy="midnight"/.test(paints) && /Your own colour/.test(paints));
});
