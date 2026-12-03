// Play stats on the relay: POST /api/river-log (or /api/events). Every batch
// is checked against web/src/net/insight-schema.js; accepted events are
// appended to <data>/events/events-YYYY-MM-DD[.N].jsonl. The client's IP is
// used only by the in-memory rate limiter and is never written anywhere.
// Optionally forwards a coarse "session-start" (version + install id) to a
// trace server when F2_TRACE_URL and F2_TRACE_KEY are both set.
import { mkdir, appendFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { checkBatch } from "../web/src/net/insight-schema.js";

export const MAX_FILE_BYTES = 64 * 1024 * 1024;

const day = (t) => new Date(t).toISOString().slice(0, 10);

export class EventLog {
  constructor(dataDir, { maxBytes = MAX_FILE_BYTES, now = () => Date.now() } = {}) {
    this.dir = join(dataDir, "events");
    this.maxBytes = maxBytes; this.now = now;
    this.ready = mkdir(this.dir, { recursive: true });
    this.chain = Promise.resolve();
    this.cur = null; // {day, n, bytes}
  }

  file(d, n) { return join(this.dir, n ? `events-${d}.${n}.jsonl` : `events-${d}.jsonl`); }

  // Rotates by UTC day, and to .1, .2 ... when a file passes maxBytes.
  async target(len) {
    await this.ready;
    const d = day(this.now());
    if (!this.cur || this.cur.day !== d) {
      let n = 0, bytes = 0;
      for (;;) {
        try { bytes = (await stat(this.file(d, n))).size; } catch { bytes = 0; break; }
        if (bytes + len <= this.maxBytes) break;
        n++;
      }
      this.cur = { day: d, n, bytes };
    }
    if (this.cur.bytes > 0 && this.cur.bytes + len > this.maxBytes) { this.cur.n++; this.cur.bytes = 0; }
    return this.cur;
  }

  // head: {install, session, version}; events: clean events from checkBatch.
  append(head, events) {
    const at = this.now();
    const text = events.map((e) => JSON.stringify({ at, install: head.install, session: head.session, version: head.version, ...e })).join("\n") + "\n";
    const run = this.chain.then(async () => {
      const len = Buffer.byteLength(text);
      const cur = await this.target(len);
      await appendFile(this.file(cur.day, cur.n), text);
      cur.bytes += len;
    });
    this.chain = run.catch(() => {});
    return run;
  }
}

// A plain-JS port of trace-client-js's report(): POST {application, name,
// tags} to <url>/api/metrics with the program's write key. Bounded (64 in
// flight, 5 s timeout), never throws. Off when url or key is missing.
export class TraceForwarder {
  constructor({ url, key, application = "forward-two", fetchImpl = globalThis.fetch, timeoutMs = 5000, log = () => {} } = {}) {
    this.enabled = !!(url && key && String(url).trim() && String(key).trim() && fetchImpl);
    this.endpoint = this.enabled ? String(url).trim().replace(/\/+$/, "") + "/api/metrics" : null;
    this.key = key; this.application = application; this.fetch = fetchImpl; this.timeoutMs = timeoutMs; this.log = log;
    this.inFlight = 0;
  }
  report(name, tags) {
    if (!this.enabled || this.inFlight >= 64) return Promise.resolve();
    const body = JSON.stringify({ application: this.application, name, tags });
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.timeoutMs); timer.unref?.();
    this.inFlight++;
    return Promise.resolve().then(() => this.fetch(this.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + this.key, "User-Agent": `forward-two-relay (${this.application})` },
      body, signal: ctl.signal,
    })).then(async (r) => { if (!r.ok) this.log(`trace answered ${r.status}`); await r.arrayBuffer?.().catch(() => {}); })
      .catch((e) => this.log(`trace: ${e && e.message}`))
      .finally(() => { clearTimeout(timer); this.inFlight--; });
  }
  // Only the coarse bits: which version, and a count of distinct installs.
  sessionStarts(head, events) {
    for (const e of events) if (e.type === "session-start") this.report("session-start", { version: head.version, install: head.install });
  }
}

// The request half, called by app.js with the parsed body. Returns
// {status, body}. DNT / Sec-GPC on the request also means "don't keep it".
export async function acceptBatch({ log, trace }, headers, body) {
  if (headers["dnt"] === "1" || headers["sec-gpc"] === "1") return { status: 204, body: null };
  const r = checkBatch(body);
  if (!r.ok) return { status: 400, body: { error: r.reason } };
  if (r.events.length) {
    await log.append(r.head, r.events);
    trace?.sessionStarts(r.head, r.events);
  }
  return { status: 202, body: { ok: true, accepted: r.events.length, dropped: r.dropped } };
}
