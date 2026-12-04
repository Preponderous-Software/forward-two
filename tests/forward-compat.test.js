// 0.5.0: what a newer build adds inside the new save fields survives a session
// in this build (save.js's promise: an older build never strips what a newer
// one added). Each system keeps the unknown parts aside and writes them back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Coop, cleanCoop, coopOthers } from "../web/src/game/coop.js";
import { normalizeCoast, coastOthers } from "../web/src/game/coast-errands.js";
import { Tide } from "../web/src/game/tide.js";
import { cleanExpedition } from "../web/src/game/expedition-rules.js";
import { cleanTackle, Tackle } from "../web/src/game/tackle.js";

test("coop: a newer build's keys are written back", () => {
  const saved = { descents: 2, guided: 1, gifts: 0, meals: 3, rescues: 5, crews: ["a"] };
  const me = Object.assign(Object.create(Coop.prototype), cleanCoop(saved), { others: coopOthers(saved) });
  assert.deepEqual(me.data(), saved);
});

test("coast: a newer build's errands, caves and keys are written back", () => {
  const saved = { done: ["kettle-float", "lantern-run"], active: { id: "lantern-run-2", stage: 3, buoys: 2 }, caves: ["coast-needle", "coast-arch"], season: 2 };
  const n = normalizeCoast(saved);
  assert.deepEqual(n.done, ["kettle-float"], "this build plays only what it knows");
  const me = Object.assign(Object.create(Tide.prototype), { done: n.done, active: n.active, passed: n.caves, others: coastOthers(saved) });
  assert.deepEqual(me.data(), saved);
});

test("expedition: a newer build's rations and run keys are kept aside and written back", () => {
  const run = cleanExpedition({ active: { food: 0.5, pack: [{ k: "oatcakes" }, { k: "pemmican", n: 2 }], storms: 3 } }).active;
  assert.deepEqual(run.pack, [{ k: "oatcakes" }], "only known rations are eaten here");
  assert.deepEqual(run.packOther, [{ k: "pemmican", n: 2 }]);
  assert.equal(run.storms, 3);
  const again = cleanExpedition({ active: JSON.parse(JSON.stringify(run)) }).active;
  assert.deepEqual([again.packOther, again.storms], [[{ k: "pemmican", n: 2 }], 3], "and they survive another round trip");
  assert.equal(cleanExpedition({ active: { pack: [] } }).active.packOther, undefined, "no empty field on an ordinary save");
});

test("tackle: an equipped rod from a newer build is written back until you choose another", () => {
  const saved = { owned: ["stout", "carbon"], rod: "carbon", lure: "worm", paint: null };
  const t = Object.assign(Object.create(Tackle.prototype), { game: { save: null } }, cleanTackle(saved));
  t.updateKit = () => {};
  assert.equal(t.rod, "hazel", "played with the default rod here");
  assert.deepEqual(t.data(), saved);
  t.equip("stout");
  assert.equal(t.data().rod, "stout", "your own choice wins");
});
