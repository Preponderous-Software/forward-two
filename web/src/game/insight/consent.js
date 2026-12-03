// Play stats, the pure half: whether this page may report at all, the
// player's switch (fail closed), the install id, first-use bookkeeping and the
// batcher. No DOM: storage, clock and delivery are passed in, so the tests
// reach every branch. insight.js is the half that touches the browser.
import { GAME_VERSION, INSTALL_RE, SLUG_RE, MAX_EVENTS, checkEvent } from "../../net/insight-schema.js";

export const SHARE_KEY = "f2.stats.v1";          // "on" | "off"; missing = never asked
export const INSTALL_KEY = "f2.stats.install.v1"; // random UUID, only while sharing
export const FIRSTS_KEY = "f2.stats.firsts.v1";   // JSON list of features already reported
export const LEARN_MORE = "https://danielstephenson.dev/usage-reporting";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1", "0.0.0.0", ""]);

// Should this page report at all? Do Not Track and Global Privacy Control
// always win. Local and .local hosts are a developer, not a player, and so is
// an automated browser (navigator.webdriver), unless ?telemetry=force (local
// testing only: it never overrides DNT, GPC or the player's switch). No relay
// (offline play) means nowhere to send anything.
export function pageAllows({ hostname = "", doNotTrack = null, globalPrivacyControl = false, webdriver = false, force = false, server = null } = {}) {
  if (doNotTrack === "1" || doNotTrack === "yes" || doNotTrack === 1) return { ok: false, why: "dnt" };
  if (globalPrivacyControl === true) return { ok: false, why: "gpc" };
  if (!server) return { ok: false, why: "offline" };
  if (force) return { ok: true, why: "forced" };
  const h = String(hostname).toLowerCase();
  if (LOCAL_HOSTS.has(h) || h.endsWith(".local") || h.endsWith(".localhost")) return { ok: false, why: "local" };
  if (webdriver === true) return { ok: false, why: "automated" };
  return { ok: true, why: "ok" };
}

// The player's switch. Fails closed: only the exact stored "on" keeps
// sharing on, a missing value (never asked) defaults to on with the notice,
// and anything else (garbage, storage that throws) is off. A value we can't
// read is never written over: the menu switch is the only writer.
export function readShare(storage) {
  let v;
  try { v = storage ? storage.getItem(SHARE_KEY) : undefined; } catch { return { share: false, fresh: false, readable: false }; }
  if (v === undefined) return { share: false, fresh: false, readable: false };
  if (v === null) return { share: true, fresh: true, readable: true };
  if (v === "on") return { share: true, fresh: false, readable: true };
  return { share: false, fresh: false, readable: true };
}

// Write the switch and read it back; returns what is now in effect (off when
// the write did not stick). Turning off also forgets the install id.
export function writeShare(storage, on) {
  try {
    storage.setItem(SHARE_KEY, on ? "on" : "off");
    if (!on) { storage.removeItem(INSTALL_KEY); storage.removeItem(FIRSTS_KEY); }
  } catch { /* falls through to the read-back */ }
  const r = readShare(storage);
  return r.share && !r.fresh;
}

// A random per-device id, made only while sharing. Not derived from
// anything. Returns null when it can't be kept (then nothing is sent).
export function installId(storage, uuid) {
  try {
    const v = storage.getItem(INSTALL_KEY);
    if (typeof v === "string" && INSTALL_RE.test(v)) return v;
    const id = String(uuid()).toLowerCase();
    if (!INSTALL_RE.test(id)) return null;
    storage.setItem(INSTALL_KEY, id);
    return storage.getItem(INSTALL_KEY) === id ? id : null;
  } catch { return null; }
}

export function randomUuid(cryptoObj = globalThis.crypto) {
  if (cryptoObj?.randomUUID) return cryptoObj.randomUUID();
  const b = cryptoObj.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function sessionId(rand = Math.random) {
  let s = ""; while (s.length < 12) s += Math.floor(rand() * 36).toString(36);
  return s;
}

// First use of a feature: true the first time on this device, false after
// (and for a bad feature id). Unreadable bookkeeping starts again from empty.
export function firstTime(storage, feature) {
  if (typeof feature !== "string" || !SLUG_RE.test(feature)) return false;
  let seen = [];
  try { const j = JSON.parse(storage.getItem(FIRSTS_KEY) || "[]"); if (Array.isArray(j)) seen = j.filter((x) => typeof x === "string").slice(0, 200); } catch { seen = []; }
  if (seen.includes(feature)) return false;
  try { storage.setItem(FIRSTS_KEY, JSON.stringify([...seen, feature])); } catch { /* still report once this session */ }
  return true;
}

export function deviceClass({ touch = false, width = 1280, height = 800 } = {}) {
  const short = Math.min(width, height);
  if (!touch) return "desktop";
  return short < 600 ? "phone" : "tablet";
}

// Queues events and sends them as one batch at most every `every` ms, or at
// once on flush(true) (pagehide). Invalid events are dropped here, so the
// relay only sees what it will accept. send(body) does the delivery.
export class Batcher {
  constructor({ send, now = () => Date.now(), every = 30_000, max = 200, head }) {
    this.send = send; this.now = now; this.every = every; this.max = max; this.head = head;
    this.queue = []; this.last = now(); this.sent = 0; this.dropped = 0; this.enabled = true;
  }
  add(e) {
    if (!this.enabled) return false;
    const c = checkEvent(e);
    if (!c) { this.dropped++; return false; }
    if (this.queue.length >= this.max) { this.queue.shift(); this.dropped++; }
    this.queue.push(c);
    return true;
  }
  // Called often; sends when the interval has passed (or `now` is true).
  tick(now = false) {
    if (!this.enabled || !this.queue.length) return 0;
    if (!now && this.now() - this.last < this.every) return 0;
    let n = 0;
    while (this.queue.length) {
      const events = this.queue.splice(0, MAX_EVENTS);
      try { this.send(JSON.stringify({ v: 1, ...this.head, version: GAME_VERSION, events })); } catch { /* never the thing that throws */ }
      n += events.length;
    }
    this.sent += n; this.last = this.now();
    return n;
  }
  flush() { return this.tick(true); }
  // The switch went off: forget everything queued, send nothing more.
  stop() { this.enabled = false; this.queue.length = 0; }
}
