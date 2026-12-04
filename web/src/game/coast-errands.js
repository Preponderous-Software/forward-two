// Wren's coast errands (0.5.0): once you have found Saltmouth Light, Wren
// sends you along the coast, one errand at a time, each needing low water.
// Pure: the table, the save field's repair and the step rules, so the tests
// run them in node. game/tide.js wires them to the game.
//
// Save field `coast` (optional): {done: [errand ids], active: {id, stage} |
// null, caves: [cave ids paddled through]}. Missing or damaged parts load as
// empty; unknown ids are dropped.
import { COAST_PLACES } from "../world/coast.js";

// Ids are saved: never rename one.
export const WREN_COAST = [
  {
    id: "kettle-float", title: "The Kettle Float", pay: 45, place: "coast-kettle", cave: "coast-needle",
    letter: "When I was a girl we slipped through the Needle's Eye at low water, east of the light, into Kettle Cove. My mother kept her lobster pots in there. Her cork float should still be wedged in the rocks. Bring it home for me? Mind the tide: the cave shuts when the water comes up. — W.",
    steps: ["Paddle through the Needle's Eye at low water and find the cork float in Kettle Cove.", "Take the float back to Saltmouth Light."],
  },
  {
    id: "seal-count", title: "Count the Seals", pay: 55, place: "coast-seal", cave: "coast-gate",
    letter: "The seals haul out on Seal Isle when the tide is low. I count them every spring for my log, and this year my knees say no. Go through the Seal Gate at low water, count them as you pass, and come and tell me. — W.",
    steps: ["Paddle through the Seal Gate on Seal Isle at low water and count the seals.", "Tell Wren at Saltmouth Light how many you counted."],
  },
];
const IDS = new Set(WREN_COAST.map((e) => e.id));
const CAVES = new Set(COAST_PLACES.filter((p) => p.kind === "seacave").map((p) => p.id));
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);

// A saved `coast` block (or nothing) made safe to use. Never throws.
export function normalizeCoast(d) {
  const out = { done: [], active: null, caves: [] };
  if (!isObj(d)) return out;
  if (Array.isArray(d.done)) out.done = [...new Set(d.done.filter((x) => IDS.has(x)))];
  if (Array.isArray(d.caves)) out.caves = [...new Set(d.caves.filter((x) => CAVES.has(x)))];
  const a = d.active;
  if (isObj(a) && IDS.has(a.id) && !out.done.includes(a.id) && Number.isInteger(a.stage) && a.stage >= 0 && a.stage < 2) {
    out.active = { id: a.id, stage: a.stage };
    if (Number.isInteger(a.seals) && a.seals > 0 && a.seals < 100) out.active.seals = a.seals;
  }
  return out;
}

// What a newer build added to `coast` (keys, errand and cave ids, an errand
// this build doesn't know): kept so a save written here hands it back.
export function coastOthers(d) {
  const out = { keys: {}, done: [], caves: [], active: null };
  if (!isObj(d)) return out;
  const str = (x) => typeof x === "string" && x.length > 0 && x.length <= 64;
  for (const [k, v] of Object.entries(d)) if (!["done", "active", "caves"].includes(k) && v !== undefined) out.keys[k] = v;
  if (Array.isArray(d.done)) out.done = [...new Set(d.done.filter((x) => str(x) && !IDS.has(x)))].slice(0, 64);
  if (Array.isArray(d.caves)) out.caves = [...new Set(d.caves.filter((x) => str(x) && !CAVES.has(x)))].slice(0, 64);
  if (isObj(d.active) && str(d.active.id) && !IDS.has(d.active.id)) out.active = d.active;
  return out;
}

// The next errand Wren has for you, or null: none until you have found the
// light, then each in turn.
export function nextErrand(state, foundLight) {
  if (!foundLight || state.active) return null;
  return WREN_COAST.find((e) => !state.done.includes(e.id)) || null;
}

// How many seals are hauled out today (a small seeded count, 4 to 11).
export const sealCount = (seed, day) => 4 + ((Math.imul((Number(seed) || 1) + 31, 2654435761) ^ Math.imul(Math.floor(day) + 7, 40503)) >>> 0) % 8;

// One step of an errand. `ev` is what happened: {kind: "found"} (reached
// the float), {kind: "cave", id} (paddled through a cave), {kind: "home"}
// (at the light). Returns {state, said} where said is "step", "done" or null.
export function stepErrand(state, ev, extra = {}) {
  const a = state.active;
  if (!a) return { state, said: null };
  const def = WREN_COAST.find((e) => e.id === a.id);
  if (!def) return { state: { ...state, active: null }, said: null };
  if (a.stage === 0) {
    const ok = def.id === "kettle-float" ? ev.kind === "found" : ev.kind === "cave" && ev.id === def.cave;
    if (!ok) return { state, said: null };
    return { state: { ...state, active: { ...a, stage: 1, ...(def.id === "seal-count" ? { seals: extra.seals || 7 } : {}) } }, said: "step" };
  }
  if (a.stage === 1 && ev.kind === "home") return { state: { ...state, active: null, done: [...state.done, def.id] }, said: "done" };
  return { state, said: null };
}
