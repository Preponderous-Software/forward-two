// Play stats: the wire format, shared by the game (web/src/game/insight/) and
// the relay (server/events.js), so both check the same bounds. Pure: no DOM,
// no Node. An event the relay rejects is dropped; keep the two halves in step
// by keeping them here.
//
// What a batch can say, and nothing else: which boat, which preset, which
// course, how long, which medal, which rapid tipped you out (to 50 m), which
// feature you tried first, which error screen you saw. No names, no chat, no
// free text from players, no IP address (the relay never stores one).

// The game's version. tests/insight.test.js checks it matches package.json.
// Written as `const VERSION` so quartermaster's release bump moves it together
// with package.json (it rewrites exactly one `const VERSION = "…"` per file).
const VERSION = "0.5.0";
export const GAME_VERSION = VERSION;

// Not /api/events: EasyPrivacy carries `/api/events|$ping,~third-party`, and
// Forward One's beacons to that path never left browsers with uBlock Origin
// (2026-09-20). The relay accepts both paths; the game posts to this one.
export const INSIGHT_PATH = "/api/river-log";
export const INSIGHT_PATHS = ["/api/events", INSIGHT_PATH];

export const MAX_EVENTS = 50;          // per batch
export const MAX_BODY = 16 * 1024;     // bytes per batch
export const MAX_T = 24 * 3600 * 1000; // ms since session start

export const EVENT_TYPES = ["session-start", "session-end", "run-start", "run-finish", "run-abandon", "capsize", "first-use", "error"];
export const BOATS = ["raft", "kayak", "canoe", "dory"];
export const DEVICES = ["phone", "tablet", "desktop"];
export const PRESETS = ["tiny", "small", "full"];
export const MEDALS = ["gold", "silver", "bronze", "none"];
// Where a session was when the page went away.
export const QUIT_POINTS = ["boot", "title", "menu", "map", "journal", "camp", "players", "panel", "ashore", "race", "rapid", "swim", "flat"];
export const ERROR_CODES = ["no-webgl2", "no-wasm", "network", "engine", "world", "crash", "boot", "uncaught", "rejection"];

export const SLUG_RE = /^[a-z0-9-]{1,40}$/;
export const INSTALL_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const SESSION_RE = /^[a-z0-9]{8,16}$/;
export const VERSION_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}(-[a-z0-9.]{1,20})?$/;
export const COARSE = 50;              // capsize positions are rounded to 50 m
export const WORLD_MAX = 3100;

// "The High Falls" -> "the-high-falls". Rapid and place ids come from the
// world's own names, never from a player.
export function slug(s) {
  return String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

export const coarse = (v) => Math.max(0, Math.min(WORLD_MAX, Math.round((Number(v) || 0) / COARSE) * COARSE));

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isBool = (v) => typeof v === "boolean";
const oneOf = (list) => (v) => typeof v === "string" && list.includes(v);
const slugOr = (empty) => (v) => typeof v === "string" && (SLUG_RE.test(v) || (empty && v === ""));
const detail = (v) => typeof v === "string" && v.length <= 120 && /^[\x20-\x7e]*$/.test(v);

// type -> {field: check}. Every field is required; no other field is allowed.
export const SCHEMA = {
  "session-start": { boat: oneOf(BOATS), device: oneOf(DEVICES), touch: isBool, preset: oneOf(PRESETS), returning: isBool },
  "session-end": { dur: (v) => isInt(v, 0, 86400), furthest: slugOr(true), places: (v) => isInt(v, 0, 64), last: oneOf(QUIT_POINTS) },
  "run-start": { course: slugOr(false) },
  "run-finish": { course: slugOr(false), ms: (v) => isInt(v, 1000, 3600_000), medal: oneOf(MEDALS), pb: isBool },
  "run-abandon": { course: slugOr(false), ms: (v) => isInt(v, 0, 4 * 3600_000), gate: (v) => isInt(v, 0, 500) },
  "capsize": { rapid: slugOr(true), cls: (v) => isInt(v, 0, 6), x: (v) => isInt(v, 0, WORLD_MAX) && v % COARSE === 0, z: (v) => isInt(v, 0, WORLD_MAX) && v % COARSE === 0 },
  "first-use": { feature: slugOr(false) },
  "error": { code: oneOf(ERROR_CODES), detail },
};

// One event: {type, t, ...fields}. Returns a clean copy (own keys only, in
// schema order) or null.
export function checkEvent(e) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return null;
  const spec = Object.hasOwn(SCHEMA, e.type) ? SCHEMA[e.type] : null;
  if (!spec) return null;
  if (!isInt(e.t, 0, MAX_T)) return null;
  const keys = Object.keys(e);
  if (keys.length !== Object.keys(spec).length + 2) return null;
  const out = { type: e.type, t: e.t };
  for (const [k, ok] of Object.entries(spec)) {
    if (!Object.hasOwn(e, k) || !ok(e[k])) return null;
    out[k] = e[k];
  }
  return out;
}

// A batch: {v:1, install, session, version, events:[...]}. Returns
// {ok:false, reason} for a bad envelope, else {ok:true, head, events, dropped}
// with each bad event dropped (counted, never fatal).
export function checkBatch(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return { ok: false, reason: "bad body" };
  const keys = Object.keys(b).sort().join(",");
  if (keys !== "events,install,session,v,version") return { ok: false, reason: "bad fields" };
  if (b.v !== 1) return { ok: false, reason: "bad v" };
  if (typeof b.install !== "string" || !INSTALL_RE.test(b.install)) return { ok: false, reason: "bad install" };
  if (typeof b.session !== "string" || !SESSION_RE.test(b.session)) return { ok: false, reason: "bad session" };
  if (typeof b.version !== "string" || !VERSION_RE.test(b.version)) return { ok: false, reason: "bad version" };
  if (!Array.isArray(b.events) || b.events.length < 1 || b.events.length > MAX_EVENTS) return { ok: false, reason: "bad events" };
  const events = [];
  for (const e of b.events) { const c = checkEvent(e); if (c) events.push(c); }
  return { ok: true, head: { install: b.install, session: b.session, version: b.version }, events, dropped: b.events.length - events.length };
}
