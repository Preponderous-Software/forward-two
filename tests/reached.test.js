// The play milestones the arcade counts: each at its moment, not before, and
// never again from a loaded save.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Journal } from "../web/src/game/journal.js";
import { Jobs } from "../web/src/game/jobs.js";
import { Walker } from "../web/src/game/walker.js";
import { SHARE_KEY } from "../web/src/game/insight/consent.js";
import { CAMPS, LANDMARKS } from "../web/src/game/places.js";

const got = [];
globalThis.window = new EventTarget();
window.addEventListener("arcade:reached", (e) => got.push(e.detail));
const stored = new Map();
globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null };
beforeEach(() => { got.length = 0; stored.clear(); });

function game() {
  const g = {
    placesDefs: { CAMPS, LANDMARKS }, clock: 0.35, dayCount: 0, night: 0,
    hud: { toast() {}, discovery() {}, featCard() {} },
  };
  g.journal = new Journal(g);
  return g;
}

test("feats and finds: first rapid, Saltmouth Light and its restoration", () => {
  const g = game();
  g.journal.feat("swim");
  g.journal.discover({ id: "town" });
  assert.deepEqual(got, []);
  g.journal.feat("first-rapid");
  g.journal.discover({ id: "lighthouse" });
  g.journal.feat("lightkeeper");
  assert.deepEqual(got, ["first-rapid", "reached-saltmouth", "light-restored"]);
});

test("a loaded save announces nothing, then or when the moment repeats", () => {
  const g = game();
  g.journal.restore({ found: ["lighthouse"], feats: ["first-rapid", "lightkeeper"], deliveries: 3 });
  g.journal.feat("first-rapid");
  g.journal.discover({ id: "lighthouse" });
  assert.deepEqual(got, []);
});

test("only the first delivery ever is announced, when it arrives", () => {
  const g = game();
  let at = { x: 500, z: 500 };
  g.pos = () => at;
  const jobs = new Jobs(g);
  jobs.dest = () => ({ x: 0, z: 0 });
  const job = () => ({ kind: "delivery", to: "lodge", toName: "Lodge", value: 10, pay: 10, dueClock: 9, shuttled: true });
  jobs.active = job(); jobs.tick();
  assert.deepEqual(got, []);
  at = { x: 0, z: 0 };
  jobs.tick();
  jobs.active = job(); jobs.tick();
  assert.equal(g.journal.deliveries, 2);
  assert.deepEqual(got, ["first-delivery"]);
});

test("going ashore is announced, but not when the boat is swimming", () => {
  const g = { boat: { swimming: true } };
  const w = new Walker(g);
  assert.equal(w.disembark({}), false);
  assert.deepEqual(got, []);
  Object.assign(g, {
    boat: { swimming: false }, world: {}, caller: { reset() {} }, kit: { cam: {} }, hud: { toast() {} },
  });
  w.ensureMeshes = () => {};
  w.setVisible = () => {};
  w.standable = () => true;
  g.world = { size: 100, n: 2, cell: 100, heights: new Float32Array(16), water: new Float32Array(16).fill(NaN) };
  w.disembark({ P: () => [10, 10], yaw: 0 });
  assert.deepEqual(got, ["went-ashore"]);
});

test("a player who turned the play stats off is not announced", () => {
  const g = game();
  for (const value of ["off", "garbage"]) {
    stored.set(SHARE_KEY, value);
    g.journal.feat("first-rapid");
    g.journal.discover({ id: "lighthouse" });
  }
  assert.deepEqual(got, []);
  stored.set(SHARE_KEY, "on");
  g.journal.feat("lightkeeper");
  assert.deepEqual(got, ["light-restored"]);
});
