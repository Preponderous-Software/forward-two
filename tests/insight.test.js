// Play stats: the wire schema, the opt-out (fails closed), batching, the
// relay endpoint (IP never written), the trace forwarder and the report.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkEvent, checkBatch, slug, coarse, GAME_VERSION, INSIGHT_PATH, MAX_EVENTS } from "../web/src/net/insight-schema.js";
import { pageAllows, readShare, writeShare, installId, randomUuid, sessionId, firstTime, deviceClass, Batcher, SHARE_KEY, INSTALL_KEY } from "../web/src/game/insight/consent.js";
import { deliver, insight } from "../web/src/game/insight/insight.js";
import { createApp } from "../server/app.js";
import { EventLog, TraceForwarder } from "../server/events.js";
import { summarize, report, loadEvents } from "../tools/insight/report.mjs";
import { syntheticEvents, writeFixture } from "../tools/insight/fixture.mjs";

const INSTALL = "0b6f3c1e-2d4a-4f5b-9c8d-7e6f5a4b3c2d";
const head = { v: 1, install: INSTALL, session: "abcdef123456", version: GAME_VERSION };
const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const throwing = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); }, removeItem() { throw new Error("SecurityError"); } };

// ------------------------------------------------------------ schema

test("version constant matches package.json", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(GAME_VERSION, pkg.version);
});

test("schema: each event type accepts its shape and rejects extras", () => {
  const ok = [
    { type: "session-start", t: 0, boat: "kayak", device: "phone", touch: true, preset: "small", returning: false },
    { type: "session-end", t: 900_000, dur: 900, furthest: "lookout", places: 3, last: "rapid" },
    { type: "session-end", t: 5, dur: 0, furthest: "", places: 0, last: "boot" },
    { type: "run-start", t: 10, course: "meadow-sprint" },
    { type: "run-finish", t: 10, course: "meadow-sprint", ms: 61_234, medal: "silver", pb: true },
    { type: "run-abandon", t: 10, course: "throat-run", ms: 0, gate: 1 },
    { type: "capsize", t: 10, rapid: "the-throat", cls: 5, x: 1250, z: 3100 },
    { type: "capsize", t: 10, rapid: "", cls: 0, x: 0, z: 50 },
    { type: "first-use", t: 10, feature: "fishing" },
    { type: "error", t: 10, code: "uncaught", detail: "TypeError: x is undefined" },
  ];
  for (const e of ok) assert.deepEqual(checkEvent(e), e, e.type);
  const bad = [
    null, [], "x", { type: "nope", t: 0 },
    { ...ok[0], name: "Wren" },                          // extra field
    { ...ok[0], boat: "yacht" }, { ...ok[0], t: -1 }, { ...ok[0], t: 1.5 },
    { type: "run-start", t: 1, course: "Meadow Sprint" },
    { type: "run-finish", t: 1, course: "x", ms: 500, medal: "gold", pb: true },
    { type: "capsize", t: 1, rapid: "x", cls: 2, x: 1234, z: 50 },   // not coarse
    { type: "capsize", t: 1, rapid: "x", cls: 2, x: 3150, z: 50 },   // outside the world
    { type: "first-use", t: 1, feature: "" }, { type: "first-use", t: 1, feature: "a".repeat(41) },
    { type: "error", t: 1, code: "uncaught", detail: "é" }, { type: "error", t: 1, code: "chat", detail: "" },
    { type: "error", t: 1, code: "boot", detail: "x".repeat(121) },
    { type: "session-end", t: 1, dur: 1, furthest: "x", places: 0 },  // missing field
    Object.assign(Object.create({ boat: "raft" }), { type: "run-start", t: 1, course: "x" }, { boat: undefined }),
  ];
  for (const e of bad) assert.equal(checkEvent(e), null, JSON.stringify(e));
});

test("schema: batch envelope is strict; bad events are dropped, not fatal", () => {
  assert.equal(checkBatch({ ...head, events: [] }).ok, false);
  assert.equal(checkBatch({ ...head, ip: "1.2.3.4", events: [{ type: "run-start", t: 0, course: "x" }] }).ok, false);
  assert.equal(checkBatch({ ...head, install: "Wren", events: [{ type: "run-start", t: 0, course: "x" }] }).reason, "bad install");
  assert.equal(checkBatch({ ...head, version: "latest", events: [{ type: "run-start", t: 0, course: "x" }] }).reason, "bad version");
  assert.equal(checkBatch({ ...head, events: Array(MAX_EVENTS + 1).fill({ type: "run-start", t: 0, course: "x" }) }).ok, false);
  const r = checkBatch({ ...head, events: [{ type: "run-start", t: 0, course: "x" }, { type: "run-start", t: 0, course: "BAD" }] });
  assert.equal(r.ok, true); assert.equal(r.events.length, 1); assert.equal(r.dropped, 1);
});

test("slug and coarse", () => {
  assert.equal(slug("The High Falls"), "the-high-falls");
  assert.equal(slug("  Brightwater Rapid 3 "), "brightwater-rapid-3");
  assert.equal(coarse(1234), 1250); assert.equal(coarse(-5), 0); assert.equal(coarse(9999), 3100); assert.equal(coarse(NaN), 0);
});

// ------------------------------------------------------------ opt-out

test("page: DNT, GPC, local hosts, automation and offline all mean off", () => {
  const base = { hostname: "forward-two.example", server: "https://relay.example" };
  assert.equal(pageAllows(base).ok, true);
  for (const dnt of ["1", "yes", 1]) assert.equal(pageAllows({ ...base, doNotTrack: dnt }).why, "dnt");
  assert.equal(pageAllows({ ...base, doNotTrack: "0" }).ok, true);
  assert.equal(pageAllows({ ...base, doNotTrack: "unspecified" }).ok, true);
  assert.equal(pageAllows({ ...base, globalPrivacyControl: true }).why, "gpc");
  for (const h of ["localhost", "127.0.0.1", "[::1]", "0.0.0.0", "box.local", "game.localhost", ""]) assert.equal(pageAllows({ ...base, hostname: h }).why, "local", h);
  assert.equal(pageAllows({ ...base, webdriver: true }).why, "automated");
  assert.equal(pageAllows({ ...base, server: null }).why, "offline");
  // ?telemetry=force: local testing only. Never beats DNT, GPC or no relay.
  assert.equal(pageAllows({ ...base, hostname: "localhost", force: true }).ok, true);
  assert.equal(pageAllows({ ...base, webdriver: true, force: true }).ok, true);
  assert.equal(pageAllows({ ...base, hostname: "localhost", force: true, doNotTrack: "1" }).ok, false);
  assert.equal(pageAllows({ ...base, force: true, globalPrivacyControl: true }).ok, false);
  assert.equal(pageAllows({ ...base, force: true, server: null }).ok, false);
});

test("switch fails closed: only 'on' or never-asked is on; garbage and throwing storage are off", () => {
  assert.deepEqual(readShare(memStore()), { share: true, fresh: true, readable: true });
  assert.equal(readShare(memStore({ [SHARE_KEY]: "on" })).share, true);
  for (const v of ["off", "", "ON", "true", "1", "yes", "{\"on\":true}", " on", "null", "undefined"]) {
    assert.equal(readShare(memStore({ [SHARE_KEY]: v })).share, false, JSON.stringify(v));
  }
  assert.equal(readShare(throwing).share, false);
  assert.equal(readShare(null).share, false);
  assert.equal(readShare({ getItem: () => undefined }).share, false);
});

test("switch: off sticks, forgets the install id, and a failed write reads as off", () => {
  const s = memStore();
  assert.equal(writeShare(s, true), true);
  const id = installId(s, () => randomUuid());
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(installId(s, () => "ffffffff-ffff-4fff-bfff-ffffffffffff"), id, "kept across sessions");
  assert.equal(writeShare(s, false), false);
  assert.equal(s.getItem(SHARE_KEY), "off");
  assert.equal(s.getItem(INSTALL_KEY), null);
  assert.equal(readShare(s).share, false, "off survives a reload");
  // Storage that drops writes: never reports on.
  const deaf = { ...memStore(), setItem() {} };
  assert.equal(writeShare(deaf, true), false);
  assert.equal(writeShare(throwing, true), false);
  assert.equal(installId(throwing, () => randomUuid()), null);
  assert.equal(installId(memStore(), () => "not-a-uuid"), null);
  // A garbage install id is replaced, not sent.
  const g = memStore({ [INSTALL_KEY]: "Wren's laptop" });
  assert.match(installId(g, () => randomUuid()), /^[0-9a-f]{8}-/);
});

test("randomUuid without crypto.randomUUID, session ids, first use, device class", () => {
  const id = randomUuid({ getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = i * 17; return a; } });
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(sessionId(), /^[a-z0-9]{12}$/);
  const s = memStore();
  assert.equal(firstTime(s, "fishing"), true);
  assert.equal(firstTime(s, "fishing"), false);
  assert.equal(firstTime(s, "Fishing!"), false);
  assert.equal(firstTime(memStore({ "f2.stats.firsts.v1": "{garbage" }), "photo"), true);
  assert.equal(deviceClass({ touch: false, width: 400, height: 800 }), "desktop");
  assert.equal(deviceClass({ touch: true, width: 390, height: 844 }), "phone");
  assert.equal(deviceClass({ touch: true, width: 1024, height: 768 }), "tablet");
});

// ------------------------------------------------------------ batching

test("batcher: at most one send per interval, flush on pagehide, invalid dropped, stop forgets", () => {
  let now = 0; const sent = [];
  const b = new Batcher({ send: (body) => sent.push(JSON.parse(body)), now: () => now, every: 30_000, head: { install: INSTALL, session: "abcdef123456" } });
  assert.equal(b.add({ type: "run-start", t: 1, course: "x" }), true);
  assert.equal(b.add({ type: "run-start", t: 1, course: "x", name: "Wren" }), false);
  b.tick(); assert.equal(sent.length, 0, "not before 30 s");
  now = 29_999; b.tick(); assert.equal(sent.length, 0);
  now = 30_000; b.tick(); assert.equal(sent.length, 1);
  assert.equal(checkBatch(sent[0]).ok, true);
  assert.equal(sent[0].version, GAME_VERSION);
  b.add({ type: "run-start", t: 2, course: "y" });
  now = 31_000; b.tick(); assert.equal(sent.length, 1);
  b.flush(); assert.equal(sent.length, 2, "pagehide sends at once");
  for (let i = 0; i < 120; i++) b.add({ type: "first-use", t: i, feature: "f" + i });
  b.flush(); assert.equal(sent.length, 5, "split into batches of 50");
  assert.ok(sent.slice(2).every((x) => x.events.length <= MAX_EVENTS));
  b.add({ type: "run-start", t: 3, course: "z" });
  b.stop(); b.flush();
  assert.equal(sent.length, 5, "nothing after the switch goes off");
  assert.equal(b.add({ type: "run-start", t: 3, course: "z" }), false);
  const small = new Batcher({ send: () => {}, max: 3, head: {} });
  for (let i = 0; i < 5; i++) small.add({ type: "run-start", t: i, course: "x" });
  assert.equal(small.queue.length, 3); assert.equal(small.queue[0].t, 2);
});

test("deliver: fetch keepalive as text/plain first, beacon only without fetch, never throws", () => {
  const calls = [];
  deliver("https://r.example/api/river-log", "{}", { fetch: (u, o) => { calls.push(["fetch", u, o]); return Promise.resolve(); }, navigator: { sendBeacon: () => calls.push(["beacon"]) } });
  assert.equal(calls.length, 1); assert.equal(calls[0][0], "fetch");
  assert.equal(calls[0][2].keepalive, true); assert.equal(calls[0][2].headers["Content-Type"], "text/plain"); assert.equal(calls[0][2].credentials, "omit");
  deliver("u", "{}", { navigator: { sendBeacon: (u, b) => calls.push(["beacon", u, b]) } });
  assert.equal(calls[1][0], "beacon");
  assert.doesNotThrow(() => deliver("u", "{}", { fetch: () => { throw new Error("blocked"); } }));
  assert.equal(deliver("u", "{}", {}), false);
});

test("insight: no page (Node) means nothing is tracked, and helpers never throw", () => {
  insight.boot(new URLSearchParams("telemetry=force"));
  assert.equal(insight.active(), false, "no relay, no storage: off");
  assert.equal(insight.track("first-use", { feature: "fishing" }), false);
  assert.doesNotThrow(() => insight.error("uncaught", "x"));
  assert.doesNotThrow(() => insight.pagehide());
});

// ------------------------------------------------------------ relay

async function withApp(opts, fn) {
  const dir = await mkdtemp(join(tmpdir(), "f2-insight-test-"));
  const app = createApp({ data: dir, ...opts });
  const port = await app.listen(0, "127.0.0.1");
  try { await fn({ dir, port, app, url: `http://127.0.0.1:${port}` }); } finally { await app.close(); await rm(dir, { recursive: true, force: true }); }
}
const post = (url, body, headers = {}) => fetch(url, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "Content-Type": "text/plain", ...headers } });
async function readAll(dir) {
  const files = await readdir(join(dir, "events")).catch(() => []);
  let text = "";
  for (const f of files) text += await readFile(join(dir, "events", f), "utf8");
  return text;
}

test("relay: accepts a batch on both paths, stores events without any address", async () => {
  await withApp({ trustProxy: true }, async ({ dir, url }) => {
    const batch = { ...head, events: [{ type: "session-start", t: 0, boat: "raft", device: "desktop", touch: false, preset: "small", returning: false }, { type: "capsize", t: 5, rapid: "bad rapid", cls: 2, x: 0, z: 0 }] };
    let r = await post(url + INSIGHT_PATH, batch, { "X-Forwarded-For": "203.0.113.77" });
    assert.equal(r.status, 202);
    assert.deepEqual(await r.json(), { ok: true, accepted: 1, dropped: 1 });
    assert.equal(r.headers.get("access-control-allow-origin"), "*");
    r = await post(url + "/api/events", { ...head, events: [{ type: "run-start", t: 9, course: "meadow-sprint" }] }, { "X-Forwarded-For": "203.0.113.77" });
    assert.equal(r.status, 202);
    const text = await readAll(dir);
    const lines = text.trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(lines.length, 2);
    assert.deepEqual(Object.keys(lines[0]).sort(), ["at", "boat", "device", "install", "preset", "returning", "session", "t", "touch", "type", "version"]);
    assert.ok(!/203\.0\.113|127\.0\.0\.1|::1|::ffff/.test(text), "no address in the data");
    const files = await readdir(join(dir, "events"));
    assert.match(files[0], /^events-\d{4}-\d{2}-\d{2}\.jsonl$/);
  });
});

test("relay: rejects bad batches, honours DNT/GPC headers, rate-limits per client", async () => {
  await withApp({ eventsPerMin: 3 }, async ({ dir, url }) => {
    const ev = [{ type: "run-start", t: 0, course: "x" }];
    assert.equal((await post(url + INSIGHT_PATH, "not json")).status, 400);
    assert.equal((await post(url + INSIGHT_PATH, { ...head, name: "Wren", events: ev })).status, 400);
    assert.equal((await fetch(url + INSIGHT_PATH)).status, 405);
    assert.equal((await post(url + INSIGHT_PATH, { ...head, events: ev, pad: "x".repeat(20_000) })).status, 413);
    assert.equal((await post(url + INSIGHT_PATH, { ...head, events: ev })).status, 429, "fourth post this minute");
    assert.equal(await readAll(dir), "");
  });
  await withApp({}, async ({ dir, url }) => {
    const ev = [{ type: "run-start", t: 0, course: "x" }];
    assert.equal((await post(url + INSIGHT_PATH, { ...head, events: ev }, { DNT: "1" })).status, 204);
    assert.equal((await post(url + INSIGHT_PATH, { ...head, events: ev }, { "Sec-GPC": "1" })).status, 204);
    assert.equal(await readAll(dir), "", "nothing kept");
    const pre = await fetch(url + INSIGHT_PATH, { method: "OPTIONS" });
    assert.equal(pre.status, 204);
  });
});

test("event log rotates by day and by size", async () => {
  const dir = await mkdtemp(join(tmpdir(), "f2-evlog-"));
  try {
    let now = Date.UTC(2026, 11, 1, 23, 59);
    const log = new EventLog(dir, { maxBytes: 400, now: () => now });
    const h = { install: INSTALL, session: "abcdef123456", version: GAME_VERSION };
    for (let i = 0; i < 6; i++) await log.append(h, [{ type: "run-start", t: i, course: "meadow-sprint" }]);
    now += 3600_000;
    await log.append(h, [{ type: "run-start", t: 99, course: "meadow-sprint" }]);
    const files = (await readdir(join(dir, "events"))).sort();
    assert.ok(files.includes("events-2026-12-01.jsonl") && files.includes("events-2026-12-01.1.jsonl") && files.includes("events-2026-12-02.jsonl"), files.join());
    const { events } = await loadEvents(dir);
    assert.equal(events.length, 7);
    // A restarted relay continues the day's numbering rather than overwrite.
    const again = new EventLog(dir, { maxBytes: 400, now: () => Date.UTC(2026, 11, 1, 23, 59, 30) });
    await again.append(h, [{ type: "run-start", t: 100, course: "meadow-sprint" }]);
    assert.equal((await loadEvents(dir)).events.length, 8);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("trace forwarder: off without url+key; sends only version + install for session-start; never throws", async () => {
  const calls = [];
  const fake = async (u, o) => { calls.push([u, o]); return { ok: true, status: 202, arrayBuffer: async () => new ArrayBuffer(0) }; };
  assert.equal(new TraceForwarder({ url: "https://t.example", fetchImpl: fake }).enabled, false);
  assert.equal(new TraceForwarder({ key: "k", fetchImpl: fake }).enabled, false);
  assert.equal(new TraceForwarder({ url: " ", key: "k", fetchImpl: fake }).enabled, false);
  const t = new TraceForwarder({ url: "https://t.example/", key: "secret", fetchImpl: fake });
  t.sessionStarts({ install: INSTALL, session: "abcdef123456", version: "0.2.1" }, [{ type: "run-start", t: 0, course: "x" }, { type: "session-start", t: 0, boat: "raft", device: "phone", touch: true, preset: "small", returning: true }]);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "https://t.example/api/metrics");
  assert.equal(calls[0][1].headers.Authorization, "Bearer secret");
  assert.deepEqual(JSON.parse(calls[0][1].body), { application: "forward-two", name: "session-start", tags: { version: "0.2.1", install: INSTALL } });
  const boom = new TraceForwarder({ url: "https://t.example", key: "k", fetchImpl: () => { throw new Error("down"); } });
  await assert.doesNotReject(boom.report("x", {}));
  const rejecting = new TraceForwarder({ url: "https://t.example", key: "k", fetchImpl: () => Promise.reject(new Error("down")) });
  await assert.doesNotReject(rejecting.report("x", {}));
  assert.equal(rejecting.inFlight, 0);
});

test("relay forwards session-start to trace when configured", async () => {
  const seen = [];
  const { createServer } = await import("node:http");
  const traceSrv = createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { seen.push({ auth: req.headers.authorization, body: JSON.parse(b) }); res.writeHead(202); res.end(); }); });
  await new Promise((r) => traceSrv.listen(0, "127.0.0.1", r));
  try {
    await withApp({ trace: { url: `http://127.0.0.1:${traceSrv.address().port}`, key: "k1" } }, async ({ url }) => {
      await post(url + INSIGHT_PATH, { ...head, events: [{ type: "session-start", t: 0, boat: "raft", device: "desktop", touch: false, preset: "small", returning: false }] });
      for (let i = 0; i < 50 && !seen.length; i++) await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].auth, "Bearer k1");
    assert.deepEqual(seen[0].body.tags, { version: GAME_VERSION, install: INSTALL });
  } finally { traceSrv.close(); }
});

// ------------------------------------------------------------ report

test("report: synthetic fixture renders one self-contained HTML file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "f2-insight-report-"));
  try {
    await writeFixture(dir, { seed: 1, sessions: 80 });
    await writeFile(join(dir, "events", "events-2026-12-09.jsonl"), "not json\n{\"at\":1,\"type\":\"run-start\"}\n");
    const out = join(dir, "insight.html");
    const r = await report({ data: dir, out, now: Date.UTC(2026, 11, 2) });
    assert.equal(r.sum.sessions, 80);
    assert.equal(r.bad, 2, "bad lines skipped");
    const html = await readFile(out, "utf8");
    for (const h of ["Funnel", "Where sessions ended", "Capsizes by rapid", "Features tried", "Session length", "Where people paddle"]) assert.ok(html.includes(h), h);
    assert.ok(!/<script|https?:\/\/(?!www\.w3)/.test(html.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, "")), "no scripts, no external URLs");
    assert.ok(html.includes('class="map"') && html.includes('class="water"') && /class="h\d"/.test(html), "map with rivers and heat");
    assert.ok(!html.includes("Synthetic 1"), "ghost names stay out of the report");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("report: works with zero data", async () => {
  const dir = await mkdtemp(join(tmpdir(), "f2-insight-empty-"));
  try {
    const r = await report({ data: dir });
    assert.equal(r.sum.sessions, 0);
    assert.ok(r.html.includes("no events yet"));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("summarize: funnel counts sessions, not events", () => {
  const s = summarize(syntheticEvents({ seed: 2, sessions: 50 }));
  const [a, b, c, d] = s.funnel.map((f) => f.n);
  assert.equal(a, 50);
  assert.ok(a >= b && b >= c && c >= d, s.funnel.map((f) => f.n).join());
  assert.equal(s.hist.reduce((n, h) => n + h.n, 0), 50);
});
