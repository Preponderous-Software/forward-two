// Co-op on the river (0.5.0), against a real relay on an ephemeral port with
// raw WebSocket clients (node:net + hand-built frames), like server.test.js.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { connect as tcp } from "node:net";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import { frame, FrameParser, acceptKey } from "../server/ws.js";
import { cleanFish, cleanCreel, validPartyCode, validCall, validDish, validCamp, validCreelSize } from "../server/validate.js";

const T = { timeout: 60_000 };
let app, port, dataDir;

before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "f2-coop-test-"));
  app = createApp({
    data: dataDir, maxConnsPerIp: 1000,
    hub: { tickMs: 50, strikes: 1000, party: { coopLobbyMs: 300, gaps: { "party-regroup": 200, "coop-call": 100, gift: 0, meal: 0, fire: 0, "party-create": 0, "party-join": 0, "coop-plan": 0 } } },
  });
  port = await app.listen(0, "127.0.0.1");
});
after(async () => { await app.close(); await rm(dataDir, { recursive: true, force: true }); });

class RawClient {
  static open(path = "/ws?seed=7&room=coop") {
    return new Promise((ok, fail) => {
      const key = randomBytes(16).toString("base64");
      const sock = tcp(port, "127.0.0.1");
      const c = new RawClient(sock);
      let head = Buffer.alloc(0), upgraded = false;
      sock.on("error", fail);
      sock.on("data", (d) => {
        if (upgraded) return c.parser.push(d);
        head = Buffer.concat([head, d]);
        const end = head.indexOf("\r\n\r\n");
        if (end < 0) return;
        const text = head.subarray(0, end).toString();
        if (!/^HTTP\/1.1 101/.test(text) || !text.includes(`Sec-WebSocket-Accept: ${acceptKey(key)}`)) return fail(new Error(text));
        upgraded = true;
        const rest = head.subarray(end + 4);
        if (rest.length) c.parser.push(rest);
        ok(c);
      });
      sock.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
  }
  constructor(sock) {
    this.sock = sock; this.inbox = []; this.waiters = []; this.closed = null;
    this.parser = new FrameParser({
      requireMask: false, maxFrame: 1 << 20,
      onFrame: ({ opcode, payload }) => {
        if (opcode === 1) { this.inbox.push(JSON.parse(payload.toString())); this.flush(); }
        else if (opcode === 8) { this.closed = payload.length >= 2 ? payload.readUInt16BE(0) : 1005; this.flush(); }
      },
      onError: (code) => { this.closed = code; },
    });
    sock.on("close", () => { if (this.closed == null) this.closed = 1006; this.flush(); });
  }
  send(msg) { this.sock.write(frame(1, typeof msg === "string" ? msg : JSON.stringify(msg), randomBytes(4))); }
  flush() { for (const w of [...this.waiters]) w(); }
  next(pred = () => true, ms = 8000) {
    return new Promise((ok, fail) => {
      const check = () => {
        const i = this.inbox.findIndex(pred);
        if (i >= 0) { done(); ok(this.inbox.splice(i, 1)[0]); return; }
        if (this.closed != null) { done(); fail(new Error(`closed ${this.closed}`)); }
      };
      const timer = setTimeout(() => { done(); fail(new Error(`timeout waiting for ${pred.label || "message"}; inbox: ${this.inbox.map((m) => m.t).join(",")}`)); }, ms);
      const done = () => { clearTimeout(timer); this.waiters = this.waiters.filter((w) => w !== check); };
      this.waiters.push(check);
      check();
    });
  }
  none(pred, ms = 250) { return new Promise((r) => setTimeout(() => r(!this.inbox.some(pred)), ms)); }
  end() { this.sock.destroy(); }
}
const type = (t, extra = () => true) => Object.assign((m) => m.t === t && extra(m), { label: t });

async function player(name, room = "coop") {
  const c = await RawClient.open(`/ws?seed=7&room=${room}`);
  c.send({ t: "hello", name });
  c.id = (await c.next(type("welcome"))).id;
  return c;
}
const state = (x, z) => ({ t: "state", x, z, y: 5, h: 0, vx: 0, vz: 0 });

// A leader and a friend in one party.
async function pair(room) {
  const a = await player("Alder", room), b = await player("Birch", room);
  a.send({ t: "party-create" });
  const pa = await a.next(type("party"));
  b.send({ t: "party-join", code: pa.code });
  await b.next(type("party", (m) => m.members.length === 2));
  await a.next(type("party", (m) => m.members.length === 2));
  return { a, b, code: pa.code };
}

test("validators: party codes, calls, dishes, camps, fish and creels", () => {
  assert.equal(validPartyCode("HERON-482"), true);
  for (const bad of ["heron-482", "HERON482", "HE-482", "HERON-48", "HERON-4821", 5, null, "X".repeat(40)]) assert.equal(validPartyCode(bad), false, String(bad));
  assert.equal(validCall("eddy"), true);
  assert.equal(validCall("jump"), false);
  assert.equal(validDish("fish-feast"), true);
  assert.equal(validDish("cake"), false);
  assert.equal(validCamp("fork"), true);
  assert.equal(validCamp("../x"), false);
  assert.deepEqual(cleanFish({ id: "pike", kg: 3.456 }), { id: "pike", kg: 3.46 });
  assert.equal(cleanFish({ id: "pike", kg: 40 }), null, "no 40 kg pike");
  assert.equal(cleanFish({ id: "pike", kg: 0.1 }), null);
  assert.equal(cleanFish({ id: "whale", kg: 3 }), null);
  assert.equal(cleanFish({ id: "__proto__", kg: 1 }), null);
  assert.equal(cleanFish({ id: "pike", kg: NaN }), null);
  assert.equal(cleanFish(null), null);
  assert.deepEqual(cleanCreel([]), []);
  assert.equal(cleanCreel(Array(7).fill({ id: "dace", kg: 0.1 }), 6), null, "a plain creel holds six");
  assert.equal(cleanCreel(Array(10).fill({ id: "dace", kg: 0.1 }), 10).length, 10, "the Wicker Creel holds ten (0.5.0 tackle)");
  assert.equal(cleanCreel(Array(11).fill({ id: "dace", kg: 0.1 }), 10), null);
  assert.equal(cleanCreel(Array(11).fill({ id: "dace", kg: 0.1 }), 99), null, "never more than CREEL_MAX");
  assert.ok(validCreelSize(6) && validCreelSize(10) && !validCreelSize(5) && !validCreelSize(11) && !validCreelSize("10") && !validCreelSize(7.5));
  assert.equal(cleanCreel([{ id: "dace", kg: 0.1 }, { id: "dace", kg: 99 }]), null);
  assert.equal(cleanCreel("fish"), null);
});

test("party: create, join by code, see each other, leader hand-over, leave", T, async () => {
  const a = await player("Alder"), b = await player("Birch"), c = await player("Cedar");
  a.send({ t: "party-create" });
  const pa = await a.next(type("party"));
  assert.match(pa.code, /^[A-Z]{3,10}-\d{3}$/);
  assert.equal(pa.leader, a.id);
  assert.deepEqual(pa.members.map((m) => m.name), ["Alder"]);
  // A wrong code is answered, not struck.
  b.send({ t: "party-join", code: "NOBODY-000" });
  assert.equal((await b.next(type("party-error"))).code, "none");
  b.send({ t: "party-join", code: pa.code });
  const pb = await b.next(type("party", (m) => m.members.length === 2));
  assert.deepEqual(pb.members.map((m) => m.id), [a.id, b.id]);
  await a.next(type("party", (m) => m.members.length === 2));
  // Not in the party: Cedar hears nothing of it.
  assert.ok(await c.none((m) => m.t === "party"));
  // The leader leaves: Birch leads.
  a.send({ t: "party-leave" });
  assert.equal((await a.next(type("party-left"))).why, "left");
  const after = await b.next(type("party", (m) => m.members.length === 1));
  assert.equal(after.leader, b.id);
  // A full party says so.
  for (const p of [a, c]) { p.send({ t: "party-join", code: pa.code }); await p.next(type("party", (m) => m.members.some((x) => x.id === p.id))); }
  const d = await player("Dogwood"), e = await player("Elm");
  d.send({ t: "party-join", code: pa.code });
  await d.next(type("party", (m) => m.members.length === 4));
  e.send({ t: "party-join", code: pa.code });
  assert.equal((await e.next(type("party-error"))).code, "full");
  for (const p of [a, b, c, d, e]) p.end();
});

test("party: a dropped member's place is freed; a rejoin remakes a party the relay forgot", T, async () => {
  const { a, b, code } = await pair("coop-rejoin");
  b.end();
  const left = await a.next(type("party", (m) => m.members.length === 1));
  assert.equal(left.leader, a.id);
  a.end();
  await new Promise((r) => setTimeout(r, 150));
  // Everyone gone: the party went with them. A rejoin makes it again, same code.
  const a2 = await player("Alder", "coop-rejoin");
  a2.send({ t: "party-join", code, rejoin: true });
  const p = await a2.next(type("party"));
  assert.equal(p.code, code);
  assert.equal(p.leader, a2.id);
  const b2 = await player("Birch", "coop-rejoin");
  b2.send({ t: "party-join", code, rejoin: true });
  assert.equal((await b2.next(type("party", (m) => m.members.length === 2))).leader, a2.id);
  a2.end(); b2.end();
});

test("regroup: only the leader, at the leader's relayed position", T, async () => {
  const { a, b } = await pair("coop-regroup");
  b.send({ t: "party-regroup" });   // not the leader: ignored
  a.send({ t: "party-regroup" });   // no position yet: ignored
  assert.ok(await a.none((m) => m.t === "party-regroup") && await b.none((m) => m.t === "party-regroup"));
  a.send(state(1234, 987));
  await new Promise((r) => setTimeout(r, 120));
  a.send({ t: "party-regroup", x: 1, z: 1 });   // the client's own x/z are not used
  const g = await b.next(type("party-regroup"));
  assert.deepEqual([g.id, g.x, g.z], [a.id, 1234, 987]);
  a.end(); b.end();
});

test("co-op descent: plan, roles, start, calls only from the guide, shared result", T, async () => {
  const { a, b } = await pair("coop-run");
  a.send({ t: "coop-plan", course: "throat-run", guide: b.id });
  const plan = await b.next(type("coop-plan"));
  assert.deepEqual([plan.course, plan.guide, plan.ready], ["throat-run", b.id, [a.id]]);
  // Calls before the start do nothing.
  b.send({ t: "coop-call", call: "left" });
  b.send({ t: "coop-ready" });
  const s1 = await a.next(type("coop-start")), s2 = await b.next(type("coop-start"));
  assert.equal(s1.at, s2.at);
  assert.deepEqual(s1.crew.sort(), [a.id, b.id].sort());
  assert.equal(s1.guide, b.id);
  await new Promise((r) => setTimeout(r, 400));
  // The guide calls; the paddler hears it. The paddler cannot call.
  b.send({ t: "coop-call", call: "eddy" });
  const call = await a.next(type("coop-call"));
  assert.deepEqual([call.id, call.call], [b.id, "eddy"]);
  a.send({ t: "coop-call", call: "left" });
  assert.ok(await b.none((m) => m.t === "coop-call"));
  // Finishes: a time from the future is refused, then a real one.
  a.send({ t: "coop-finish", ms: 999_999 });
  a.send({ t: "coop-finish", ms: 1000, swims: 1, followed: 50 });
  const partial = await b.next(type("coop-result"));
  assert.equal(partial.final, false);
  assert.equal(partial.results[0].followed, 1, "followed is capped at the calls made");
  b.send({ t: "coop-finish", ms: 1100 });
  const res = await a.next(type("coop-result", (m) => m.final));
  assert.equal(res.calls, 1);
  assert.deepEqual(res.results.map((r) => r.ms).sort(), [1000, 1100]);
  await b.next(type("coop-result", (m) => m.final));
  a.end(); b.end();
});

test("co-op descent: a member who drops out ends the run with a shared result", T, async () => {
  const { a, b } = await pair("coop-drop");
  a.send({ t: "coop-plan", course: "meadow-sprint", guide: a.id });
  b.send({ t: "coop-ready" });
  await a.next(type("coop-start"));
  b.end();
  const part = await a.next(type("coop-result"));
  assert.equal(part.final, false, "the one still paddling can finish");
  await new Promise((r) => setTimeout(r, 1100));
  a.send({ t: "coop-finish", ms: 1000 });
  const res = await a.next(type("coop-result", (m) => m.final));
  assert.equal(res.results.find((r) => r.id === b.id).left, true);
  a.end();
});

test("shared fire: catch shown together, a fish moves creel to creel, a meal is shared", T, async () => {
  const { a, b } = await pair("coop-fire");
  const pike = { id: "pike", kg: 3.2 }, dace = { id: "dace", kg: 0.12 };
  a.send({ t: "fire", camp: "fork", creel: [pike, dace] });
  const seen = await b.next(type("party-fire"));
  assert.deepEqual([seen.id, seen.fire.camp, seen.fire.creel.length], [a.id, "fork", 2]);
  // Not at the same fire yet: refused with a reason.
  a.send({ t: "gift", to: b.id, fish: pike });
  assert.equal((await a.next(type("party-error"))).code, "fire");
  b.send({ t: "fire", camp: "fork", creel: [] });
  await a.next(type("party-fire"));
  // A fish the giver does not have is struck; a real one moves.
  a.send({ t: "gift", to: b.id, fish: { id: "salmon", kg: 5 } });
  a.send({ t: "gift", to: b.id, fish: pike });
  const g1 = await a.next(type("gift")), g2 = await b.next(type("gift"));
  assert.deepEqual([g1.from, g1.to, g1.fish], [a.id, b.id, pike]);
  assert.deepEqual(g2, g1);
  // The same pike cannot be given twice.
  a.send({ t: "gift", to: b.id, fish: pike });
  assert.ok(await b.none((m) => m.t === "gift"));
  // A meal by the fire is shared with whoever sits there.
  b.send({ t: "meal", dish: "fish-feast" });
  const meal = await a.next(type("party-meal"));
  assert.deepEqual([meal.id, meal.dish, meal.camp], [b.id, "fish-feast", "fork"]);
  // Getting up from the fire: no more gifts.
  b.send({ t: "fire", camp: null });
  await a.next(type("party-fire", (m) => m.fire === null));
  a.send({ t: "gift", to: b.id, fish: dace });
  assert.equal((await a.next(type("party-error"))).code, "fire");
  a.end(); b.end();
});

test("shared fire: the Wicker Creel (0.5.0 tackle) holds ten, a plain creel six", T, async () => {
  const { a, b } = await pair("coop-creel");
  const dace = { id: "dace", kg: 0.12 }, pike = { id: "pike", kg: 3.2 };
  // Two quick updates: the relay keeps the latest (fire is not paced).
  a.send({ t: "fire", camp: "fork", size: 10, creel: [dace] });
  await b.next(type("party-fire"));
  a.send({ t: "fire", camp: "fork", size: 10, creel: [...Array(7).fill(dace), pike] });
  const seen = await b.next(type("party-fire"));
  assert.deepEqual([seen.fire.creel.length, seen.fire.size], [8, 10]);
  // A plain creel that is full refuses a gift...
  b.send({ t: "fire", camp: "fork", creel: Array(6).fill(dace) });
  await a.next(type("party-fire"));
  a.send({ t: "gift", to: b.id, fish: pike });
  assert.equal((await a.next(type("party-error"))).code, "creel");
  // ...and a Wicker Creel with seven in it takes one more.
  await new Promise((r) => setTimeout(r, 1100));
  b.send({ t: "fire", camp: "fork", size: 10, creel: Array(7).fill(dace) });
  await a.next(type("party-fire"));
  a.send({ t: "gift", to: b.id, fish: pike });
  assert.deepEqual((await b.next(type("gift"))).fish, pike);
  a.end(); b.end();
});

test("co-op messages are validated: bad ones are struck, never crash the relay", T, async () => {
  const { a, b, code } = await pair("coop-bad");
  const junk = [
    { t: "party-join" }, { t: "party-join", code: 7 }, { t: "party-join", code: "<script>" }, { t: "party-create", code: "lower-123" },
    { t: "coop-plan" }, { t: "coop-plan", course: "nowhere", guide: b.id }, { t: "coop-plan", course: "throat-run", guide: "b" },
    { t: "coop-call", call: "jump" }, { t: "coop-call" }, { t: "coop-finish", ms: "fast" }, { t: "coop-finish", ms: 5000, swims: -1 },
    { t: "fire", camp: "../../etc", creel: [] }, { t: "fire", camp: "fork", creel: "lots" }, { t: "fire", camp: "fork", creel: [{ id: "pike", kg: 1e9 }] },
    { t: "fire", camp: "fork", creel: Array(9).fill({ id: "dace", kg: 0.1 }) }, { t: "fire", camp: "fork", size: 99, creel: [] },
    { t: "fire", camp: "fork", size: "10", creel: [] }, { t: "fire", camp: "fork", size: 10, creel: Array(11).fill({ id: "dace", kg: 0.1 }) },
    { t: "gift", to: "x", fish: { id: "pike", kg: 3 } }, { t: "gift", to: b.id, fish: { id: "constructor", kg: 1 } }, { t: "gift", to: b.id },
    { t: "meal", dish: "cake" }, { t: "meal" }, { t: "party-regroup", x: "far" },
  ];
  for (const j of junk) a.send(j);
  a.send({ t: "time", c: 1 });
  await a.next(type("time"));
  // Still in the party and still relaying.
  b.send({ t: "emote", kind: "wave" });
  await a.next(type("emote"));
  a.send(state(500, 500));
  await b.next(type("states"));
  assert.equal(a.closed, null);
  // Party messages need a hello first.
  const raw = await RawClient.open("/ws?seed=7&room=coop-bad");
  raw.send({ t: "party-join", code });
  raw.send({ t: "hello", name: "Late" });
  const w = await raw.next(type("welcome"));
  assert.ok(w.id > 0);
  assert.ok(await raw.none((m) => m.t === "party"));
  a.end(); b.end(); raw.end();
});

test("co-op messages are paced per type", T, async () => {
  const strict = createApp({ data: dataDir, maxConnsPerIp: 1000, hub: { tickMs: 50 } });
  const p2 = await strict.listen(0, "127.0.0.1");
  const old = port; port = p2;
  try {
    const { a, b } = await pair("coop-pace");
    a.send(state(100, 100));
    await new Promise((r) => setTimeout(r, 120));
    for (let i = 0; i < 5; i++) a.send({ t: "party-regroup" });
    await b.next(type("party-regroup"));
    assert.ok(await b.none((m) => m.t === "party-regroup", 400), "one regroup per three seconds");
    a.end(); b.end();
  } finally { port = old; await strict.close(); }
});
