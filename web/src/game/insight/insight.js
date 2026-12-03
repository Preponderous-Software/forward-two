// Play stats, the browser half: decides once whether this page may report,
// watches the game for a handful of moments (session, runs, capsizes, first
// uses, errors, where a session ended), and sends them in batches to the
// game's own relay. Reporting never makes the game wait and never throws.
//
//   import { track } from "./game/insight/insight.js";
//   track("first-use", { feature: "fishing" });   // once per device, ever
//
// What is sent and what isn't: docs/insight.md. The switch: Menu > Settings.
import { INSIGHT_PATH, slug, coarse } from "../../net/insight-schema.js";
import { pageAllows, readShare, writeShare, installId, randomUuid, sessionId, firstTime, deviceClass, Batcher, LEARN_MORE } from "./consent.js";
import { serverUrls } from "../../net/net.js";

const storage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

// fetch with keepalive first: a beacon is a "ping" request that content
// blockers drop while sendBeacon() still answers true (Forward One,
// 2026-09-20). text/plain keeps it a simple request: no CORS preflight.
export function deliver(url, body, env = globalThis) {
  try {
    if (typeof env.fetch === "function") {
      env.fetch(url, { method: "POST", body, keepalive: true, mode: "cors", credentials: "omit", headers: { "Content-Type": "text/plain" } }).catch(() => {});
      return true;
    }
    if (typeof env.navigator?.sendBeacon === "function") return env.navigator.sendBeacon(url, body);
  } catch { /* never the thing that throws */ }
  return false;
}

class Insight {
  constructor() { this.batcher = null; this.game = null; this.page = { ok: false, why: "not started" }; this.errorsSeen = new Set(); this.pending = []; }

  // Called first thing in main.js, before the world builds, so boot errors count.
  boot(params = new URLSearchParams(globalThis.location?.search || "")) {
    if (this.started) return this;
    this.started = true; this.t0 = Date.now();
    let server = null;
    try {
      let raw = params.get("server");
      if (raw === "off") raw = null;
      else if (!raw) raw = globalThis.document?.querySelector('meta[name="f2-server"]')?.getAttribute("content") || "";
      server = raw ? serverUrls(raw, globalThis.location?.protocol)?.http || null : null;
    } catch { server = null; }
    const nav = globalThis.navigator || {};
    this.url = server ? server + INSIGHT_PATH : null;
    this.page = pageAllows({
      hostname: globalThis.location?.hostname, doNotTrack: nav.doNotTrack ?? globalThis.doNotTrack, globalPrivacyControl: nav.globalPrivacyControl,
      webdriver: nav.webdriver, force: params.get("telemetry") === "force", server,
    });
    globalThis.__f2ReportError = (code, detail) => this.error(code, detail);   // ui/errors.js
    this.consent = readShare(storage());
    this.returning = !this.consent.fresh;
    if (this.page.ok && this.consent.share) this.startBatcher();
    try {
      globalThis.addEventListener?.("error", (e) => this.error("uncaught", e?.message || ""));
      globalThis.addEventListener?.("unhandledrejection", (e) => this.error("rejection", (e?.reason && (e.reason.message || String(e.reason))) || ""));
      globalThis.addEventListener?.("pagehide", () => this.pagehide());
      globalThis.document?.addEventListener?.("visibilitychange", () => { if (globalThis.document.visibilityState === "hidden") this.batcher?.flush(); });
    } catch { /* no window */ }
    return this;
  }

  startBatcher() {
    const s = storage();
    const install = s && installId(s, () => randomUuid());
    if (!install) { this.consent = { ...this.consent, share: false }; return; }
    this.batcher = new Batcher({ send: (body) => deliver(this.url, body), head: { install, session: sessionId() } });
    this.timer = setInterval(() => { try { this.watch(); this.batcher?.tick(); } catch { /* keep playing */ } }, 500);
  }

  active() { return !!(this.page.ok && this.consent.share && this.batcher?.enabled); }
  // For the menu: what the switch shows, and whether it can change.
  status() { return { on: this.active(), locked: !this.page.ok ? this.page.why : null }; }

  // The player's switch. Takes effect at once: off drops the queue.
  setShare(on) {
    const now = writeShare(storage(), !!on);
    this.consent = readShare(storage());
    if (!now) { this.batcher?.stop(); this.batcher = null; clearInterval(this.timer); this.timer = null; return false; }
    if (this.page.ok && !this.batcher) { this.startBatcher(); if (this.game) this.sessionStart(); }
    return this.active();
  }

  t() { return Math.min(24 * 3600_000, Math.max(0, Date.now() - this.t0)); }

  track(type, fields = {}) {
    if (!this.active()) return false;
    if (type === "first-use" && !firstTime(storage(), fields.feature)) return false;
    return this.batcher.add({ type, t: this.t(), ...fields });
  }

  error(code, detail) {
    const d = String(detail || "").replace(/[^\x20-\x7e]/g, "?").slice(0, 120);
    const k = code + "|" + d;
    if (this.errorsSeen.has(k) || this.errorsSeen.size > 20) return;
    this.errorsSeen.add(k);
    this.track("error", { code, detail: d });
  }

  // Called once the game is running.
  attach(game) {
    this.game = game;
    this.start = { x: game.boat.x, z: game.boat.z };
    this.places = new Set(); this.furthest = ""; this.furthestD = 0;
    this.boat = game.boat; this.flips = game.boat.flips || 0; this.run = null;
    this.wrapRaces(game.races);
    if (this.active()) this.sessionStart();
    if (this.page.ok && this.consent.fresh) this.noticeDue = true;
  }

  sessionStart() {
    const g = this.game, touch = !!g.input?.touch;
    this.track("session-start", {
      boat: ["raft", "kayak", "canoe", "dory"].includes(g.boat.kind) ? g.boat.kind : "raft",
      device: deviceClass({ touch, width: globalThis.innerWidth, height: globalThis.innerHeight }), touch,
      preset: g.world.preset, returning: this.returning,
    });
  }

  // Finish is wrapped (exact time and medal); a run that ends any other way
  // is an abandon, seen in watch().
  wrapRaces(races) {
    if (!races || typeof races.finish !== "function" || races.__insight) return;
    races.__insight = true;
    const orig = races.finish.bind(races);
    races.finish = (t) => {
      try {
        const r = races.run, c = r?.course;
        if (c) {
          const ms = Math.round(t * 1000), best = races.best?.[c.id];
          const medal = t <= c.medals.gold ? "gold" : t <= c.medals.silver ? "silver" : t <= c.medals.bronze ? "bronze" : "none";
          this.track("run-finish", { course: c.id, ms: Math.max(1000, Math.min(3600_000, ms)), medal, pb: !best || ms < best.ms });
          this.run = null;
        }
      } catch { /* the race goes on */ }
      return orig(t);
    };
  }

  watch() {
    const g = this.game; if (!g) return;
    if (this.noticeDue && !g.hud?.anyOpen?.()) { this.noticeDue = false; showNotice(this); }
    // Runs.
    const run = g.races?.run || null;
    if (run !== this.run) {
      const prev = this.run;
      if (prev && prev.next < prev.course.gates.length) this.track("run-abandon", { course: prev.course.id, ms: Math.max(0, Math.min(4 * 3600_000, Math.round((g.time - prev.t0) * 1000))), gate: prev.next });
      if (run) this.track("run-start", { course: run.course.id });
      this.run = run;
    }
    // Capsizes (the boat object changes when the player swaps boats).
    const b = g.boat;
    if (b !== this.boat) { this.boat = b; this.flips = b.flips || 0; }
    if ((b.flips || 0) > this.flips) {
      this.flips = b.flips;
      const rapid = g.caller?.rapid;
      this.track("capsize", { rapid: rapid ? slug(rapid.name) : "", cls: Math.max(0, Math.min(6, (rapid?.cls ?? b.current?.cls ?? 0) | 0)), x: coarse(b.x), z: coarse(b.z) });
    }
    // Places reached; the furthest from where the session started.
    const p = g.pos?.() || b;
    for (const pl of [...(g.places?.camps || []), ...(g.places?.landmarks || [])]) {
      if (this.places.has(pl.id) || Math.hypot(pl.x - p.x, pl.z - p.z) > 60) continue;
      this.places.add(pl.id);
      const d = Math.hypot(pl.x - this.start.x, pl.z - this.start.z);
      if (d >= this.furthestD) { this.furthestD = d; this.furthest = slug(pl.id); }
    }
  }

  // What the player was doing when the page went away.
  quitPoint() {
    const g = this.game;
    if (!g) return "boot";
    const open = Object.entries(g.hud?.panels || {}).find(([, p]) => p.isOpen?.());
    if (open) return ["title", "menu", "map", "journal", "camp", "players"].includes(open[0]) ? open[0] : "panel";
    if (g.walker?.active) return "ashore";
    if (g.races?.run) return "race";
    if (g.boat?.swimming) return "swim";
    if (g.caller?.rapid) return "rapid";
    return "flat";
  }

  pagehide() {
    if (!this.active()) return;
    if (!this.ended) {
      this.ended = true;
      try { this.watch(); } catch { /* still send what we have */ }
      this.track("session-end", { dur: Math.min(86400, Math.round(this.t() / 1000)), furthest: this.furthest || "", places: Math.min(64, this.places?.size || 0), last: this.quitPoint() });
    }
    this.batcher.flush();
  }
}

// The one-time notice: small, bottom-left, two buttons and a link. Shown
// once the title card is closed; "OK" stores the choice so it never returns.
function showNotice(ins) {
  const doc = globalThis.document, ui = doc?.getElementById("ui");
  if (!ui) return;
  if (!doc.getElementById("stats-notice-css")) {
    const st = doc.createElement("style"); st.id = "stats-notice-css";
    st.textContent = `.stats-notice{position:absolute;left:50%;top:calc(max(12px,env(safe-area-inset-top)) + 58px);transform:translateX(-50%);width:min(460px,calc(100vw - 32px));box-sizing:border-box;display:grid;grid-template-columns:34px 1fr;gap:4px 12px;align-items:start;background:var(--panel-solid);border:1px solid var(--line);border-left:4px solid var(--accent-2);border-radius:14px;padding:12px 14px;font-size:14px;line-height:1.4;pointer-events:auto;z-index:5;box-shadow:0 10px 30px rgba(0,0,0,.5);transition:opacity .4s,transform .4s}
.stats-notice svg{width:34px;height:34px;fill:none;stroke:var(--accent-2);stroke-width:2.2;stroke-linecap:round}
.stats-notice p{margin:0}.stats-notice a{color:var(--accent-2)}
.stats-notice .row{grid-column:2;display:flex;gap:8px;margin-top:6px}.stats-notice .btn{min-height:40px;padding:8px 18px}
.stats-notice.gone{opacity:0;transform:translate(-50%,-10px)}`;
    doc.head.appendChild(st);
  }
  const el = doc.createElement("div");
  el.className = "stats-notice";
  el.setAttribute("role", "status");
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>
    <p>Forward Two shares <b>anonymous play stats</b> (which rapids tip people out, how far they paddle) so the river can get better. No names, no chat, nothing about you. <a href="${LEARN_MORE}" target="_blank" rel="noopener">What's shared</a></p>
    <div class="row"><button class="btn" data-ok>OK</button><button class="btn ghost" data-off>Turn off</button></div>`;
  const done = (on) => { ins.setShare(on); el.classList.add("gone"); setTimeout(() => el.remove(), 400); if (!on) ins.game?.hud?.toast("Play stats off. Turn them back on in Menu, Settings.", 4); };
  el.querySelector("[data-ok]").onclick = () => done(true);
  el.querySelector("[data-off]").onclick = () => done(false);
  ui.appendChild(el);
}

export const insight = new Insight();
// For other features: track("first-use", {feature: "fishing"}).
export const track = (type, fields) => { try { return insight.track(type, fields); } catch { return false; } };
export const reportError = (code, detail) => { try { insight.error(code, detail); } catch { /* never throws */ } };
