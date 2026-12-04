// Co-op on the river (0.5.0), the network half: a party inside the live room
// (create, share a code or link, join), the leader's regroup call, a co-op
// descent's plan, start, guide's calls and shared result, and the shared
// fire (who sits where with what catch, fish given, meals shared).
//
// It rides on Net (net/net.js): Net hands it every message type it does not
// know itself ("message" event), and tells it when the relay comes and goes.
// With no relay every action returns false and nothing else changes: solo
// play never waits on the party.
//
// The party code lives in sessionStorage ("f2.party"), per tab, so a reload
// or a dropped connection rejoins the same party; nothing here is saved in
// f2.save.v1.
import { cleanName } from "./net.js";

export const CODE_RE = /^[A-Z]{3,10}-[0-9]{3}$/;
export const CALLS = ["left", "right", "eddy", "stop"];
export const CALL_WORDS = { left: "Left!", right: "Right!", eddy: "Eddy out!", stop: "Stop!" };
export const SESSION_KEY = "f2.party";
// Party tag colours, by place in the party (the same on every screen), so two
// friends in the same red raft still tell their markers, chips and map dots apart.
export const PARTY_COLOURS = [[0.3, 0.76, 1], [1, 0.82, 0.3], [0.45, 0.92, 0.6], [1, 0.5, 0.78]];
const COURSE_RE = /^[a-z0-9-]{1,40}$/;
const CAMP_RE = /^[a-z0-9-]{1,24}$/;
const fin = (v) => typeof v === "number" && Number.isFinite(v);
const okId = (v) => Number.isInteger(v) && v > 0;

// "heron 482", "Heron482", " heron-482 " -> "HERON-482"; anything else -> null.
export function normaliseCode(s) {
  if (typeof s !== "string") return null;
  const t = s.trim().toUpperCase().replace(/[\s_.]+/g, "-").replace(/^([A-Z]+)-*([0-9]+)$/, "$1-$2");
  return CODE_RE.test(t) ? t : null;
}

// The link a friend opens to join: this page with ?party=CODE (keeping the
// world, room and relay), minus one-off options like ?new=1.
export function shareLink(href, code) {
  try {
    const u = new URL(href);
    for (const k of ["new", "nosave", "drive", "coach", "perf", "fps", "hour", "skip"]) u.searchParams.delete(k);
    u.searchParams.set("party", code);
    u.hash = "";
    return u.toString();
  } catch { return null; }
}

function cleanColour(c) {
  return Array.isArray(c) && c.length === 3 && c.every((v) => fin(v) && v >= 0 && v <= 1) ? c : [0.85, 0.24, 0.12];
}
// A fire as the relay relays it: {camp, creel:[{id, kg}]}, or null.
export function cleanFire(f) {
  if (!f || typeof f !== "object" || typeof f.camp !== "string" || !CAMP_RE.test(f.camp)) return null;
  const size = Number.isInteger(f.size) && f.size >= 6 && f.size <= 10 ? f.size : 6;   // 10 with the Wicker Creel
  const creel = Array.isArray(f.creel) ? f.creel.filter((x) => x && typeof x.id === "string" && x.id.length <= 40 && fin(x.kg)).slice(0, size).map((x) => ({ id: x.id, kg: x.kg })) : [];
  return { camp: f.camp, creel, size };
}

function sessionStore() { try { return globalThis.sessionStorage || null; } catch { return null; } }

export class Party {
  constructor(net, { storage = sessionStore(), want = null } = {}) {
    this.net = net; this.storage = storage;
    this.handlers = new Map();
    this.reset();
    this.code = this.read();             // rejoin this when the relay answers
    this.want = normaliseCode(want);     // ?party=CODE: join this once online
    this.lastError = null; this.fireKey = "";
    net.on?.("message", (m) => { try { this.handle(m); } catch (e) { console.warn("party message", e); } });
    net.on?.("online", () => this.onOnline());
    net.on?.("offline", () => this.onOffline());
    if (net.online) this.onOnline();
  }

  reset() {
    this.leader = 0; this.members = []; this.plan = null; this.run = null; this.regroupAt = null; this.fires = new Map();
  }

  // ---------------------------------------------------------- events
  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event).add(fn);
    return () => this.handlers.get(event)?.delete(fn);
  }
  emit(event, data) {
    for (const fn of this.handlers.get(event) || []) { try { fn(data); } catch (e) { console.warn("party handler", event, e); } }
  }

  // ---------------------------------------------------------- state
  get me() { return this.net.id; }
  get active() { return !!this.code && this.members.some((m) => m.id === this.me); }
  get isLeader() { return this.active && this.leader === this.me; }
  get others() { return this.members.filter((m) => m.id !== this.me); }
  member(id) { return this.members.find((m) => m.id === id) || null; }
  has(id) { return this.active && this.members.some((m) => m.id === id); }

  read() { try { return normaliseCode(this.storage?.getItem(SESSION_KEY)); } catch { return null; } }
  remember(code) { try { if (code) this.storage?.setItem(SESSION_KEY, code); else this.storage?.removeItem(SESSION_KEY); } catch { /* private window */ } }

  onOnline() {
    // Back after a drop (or a reload): rejoin; the relay remakes a party it forgot.
    if (this.code) this.send({ t: "party-join", code: this.code, rejoin: true });
    else if (this.want) { this.send({ t: "party-join", code: this.want }); }
  }
  onOffline() {
    const had = !!this.code && this.members.length > 0;   // net.id is already 0 here
    this.fireKey = "";   // "at no fire": a fire is told again after a reconnect
    this.reset();   // members and runs are the relay's; the code stays for the rejoin
    if (had) this.emit("party", { offline: true });
  }

  send(m) { return this.net.online ? this.net.send(m) : false; }

  // ---------------------------------------------------------- actions
  create() { return this.send({ t: "party-create" }); }
  join(raw) {
    const code = normaliseCode(raw);
    if (!code) { this.lastError = "That isn't a party code. It looks like HERON-482."; this.emit("error", { code: "format", msg: this.lastError }); return false; }
    this.want = code;
    return this.send({ t: "party-join", code });
  }
  leave() {
    const ok = this.send({ t: "party-leave" });
    this.code = null; this.want = null; this.remember(null); this.reset();
    this.emit("party", { left: true });
    return ok;
  }
  regroup() { return this.isLeader && this.send({ t: "party-regroup" }); }
  planRun(course, guide) { return this.isLeader && COURSE_RE.test(course) && okId(guide) && this.send({ t: "coop-plan", course, guide }); }
  ready() { return !!this.plan && this.send({ t: "coop-ready" }); }
  cancel() { return this.send({ t: "coop-cancel" }); }
  call(kind) { return CALLS.includes(kind) && this.run?.guide === this.me && this.send({ t: "coop-call", call: kind }); }
  finish(ms, swims = 0, followed = 0) {
    if (!this.run || !fin(ms)) return false;
    return this.send({ t: "coop-finish", ms: Math.round(ms), swims: Math.min(999, swims | 0), followed: Math.min(999, followed | 0) });
  }
  // size: the creel's size (6, or 10 with the Wicker Creel from the tackle shop).
  fire(camp, creel, size = 6) {
    if (camp !== null && (typeof camp !== "string" || !CAMP_RE.test(camp))) return false;
    size = Math.max(6, Math.min(10, size | 0));
    const key = camp === null ? "" : `${camp}|${size}|${JSON.stringify(creel)}`;
    if (key === this.fireKey) return false;   // unchanged: nothing to tell
    const sent = this.send(camp === null ? { t: "fire", camp: null } : { t: "fire", camp, size, creel: (creel || []).slice(0, size).map((f) => ({ id: f.id, kg: f.kg })) });
    if (sent) this.fireKey = key;   // only once the relay has it: otherwise the next tick tries again
    return sent;
  }
  gift(to, fish) { return this.has(to) && fish && this.send({ t: "gift", to, fish: { id: fish.id, kg: fish.kg } }); }
  meal(dish) { return this.active && typeof dish === "string" && this.send({ t: "meal", dish }); }

  // ---------------------------------------------------------- relay messages
  handle(m) {
    if (!m || typeof m !== "object") return;
    switch (m.t) {
      case "party": {
        const code = typeof m.code === "string" && CODE_RE.test(m.code) ? m.code : null;
        if (!code || !Array.isArray(m.members) || !okId(m.leader)) return;
        const fresh = this.code !== code || !this.active;
        if (fresh) this.fireKey = "";   // the new party hears where we sit
        this.code = code; this.want = null; this.remember(code);
        this.leader = m.leader;
        this.members = m.members.filter((x) => x && okId(x.id)).slice(0, 8)
          .map((x, i) => ({ id: x.id, name: cleanName(x.name), colour: PARTY_COLOURS[i % PARTY_COLOURS.length], boatColour: cleanColour(x.colour), boat: typeof x.boat === "string" ? x.boat : "raft" }));
        this.fires = new Map();
        for (const x of m.members) if (x && okId(x.id)) { const f = cleanFire(x.fire); if (f) this.fires.set(x.id, f); }
        this.plan = m.plan && COURSE_RE.test(m.plan.course) && okId(m.plan.guide) ? { course: m.plan.course, guide: m.plan.guide, ready: Array.isArray(m.plan.ready) ? m.plan.ready.filter(okId) : [] } : null;
        if (m.run && COURSE_RE.test(m.run.course) && fin(m.run.at) && okId(m.run.guide)) {
          this.run = { ...(this.run || {}), course: m.run.course, at: m.run.at, guide: m.run.guide, crew: Array.isArray(m.run.crew) ? m.run.crew.filter(okId) : [] };
        } else this.run = null;
        this.emit("party", { fresh });
        return;
      }
      case "party-left":
        if (m.why === "moved") return;
        this.code = null; this.remember(null); this.reset(); this.emit("party", { left: true });
        return;
      case "party-error":
        this.lastError = typeof m.msg === "string" ? m.msg.slice(0, 120) : "The party couldn't do that.";
        if (m.code === "none" && this.want) this.want = null;
        if (m.code === "none" && this.code && !this.active) { this.code = null; this.remember(null); }
        this.emit("error", { code: String(m.code || ""), msg: this.lastError });
        return;
      case "party-regroup":
        if (!okId(m.id) || !fin(m.x) || !fin(m.z)) return;
        this.regroupAt = { id: m.id, x: m.x, z: m.z, at: Date.now() };
        this.emit("regroup", { ...this.regroupAt, who: this.member(m.id) });
        return;
      case "coop-plan":
        if (!COURSE_RE.test(m.course) || !okId(m.guide)) return;
        this.plan = { course: m.course, guide: m.guide, ready: Array.isArray(m.ready) ? m.ready.filter(okId) : [] };
        this.emit("plan", { ...this.plan, by: m.by });
        return;
      case "coop-start":
        if (!COURSE_RE.test(m.course) || !fin(m.at) || !okId(m.guide) || !Array.isArray(m.crew)) return;
        this.plan = null;
        this.run = { course: m.course, at: m.at, guide: m.guide, crew: m.crew.filter(okId) };
        this.emit("start", { ...this.run, mine: this.run.crew.includes(this.me), guide: m.guide === this.me });
        return;
      case "coop-call":
        if (!CALLS.includes(m.call) || !okId(m.id)) return;
        this.emit("call", { call: m.call, id: m.id, who: this.member(m.id) });
        return;
      case "coop-result": {
        if (!COURSE_RE.test(m.course) || !Array.isArray(m.results)) return;
        const results = m.results.filter((r) => r && okId(r.id)).map((r) => ({ id: r.id, name: cleanName(r.name), ms: fin(r.ms) ? r.ms : null, swims: Number.isInteger(r.swims) ? r.swims : 0, followed: Number.isInteger(r.followed) ? r.followed : 0, left: !!r.left }));
        if (m.final) this.run = null;
        this.emit("result", { course: m.course, final: !!m.final, guide: okId(m.guide) ? m.guide : 0, calls: Number.isInteger(m.calls) ? m.calls : 0, results });
        return;
      }
      case "coop-cancel":
        this.plan = null; this.run = null;
        this.emit("cancel", { by: m.by, why: typeof m.why === "string" ? m.why : "" });
        return;
      case "party-fire":
        if (!okId(m.id)) return;
        { const f = cleanFire(m.fire); if (f) this.fires.set(m.id, f); else this.fires.delete(m.id); }
        this.emit("fire", { id: m.id });
        return;
      case "gift": {
        const fish = m.fish && typeof m.fish.id === "string" && fin(m.fish.kg) ? { id: m.fish.id, kg: m.fish.kg } : null;
        if (!fish || !okId(m.from) || !okId(m.to)) return;
        this.emit("gift", { from: m.from, to: m.to, fish, mine: m.to === this.me, gave: m.from === this.me, who: this.member(m.from), whom: this.member(m.to) });
        return;
      }
      case "party-meal":
        if (!okId(m.id) || typeof m.dish !== "string") return;
        this.emit("meal", { id: m.id, dish: m.dish, who: this.member(m.id) });
        return;
    }
  }
}
