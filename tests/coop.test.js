// Co-op on the river (0.5.0), the client: the party flow, the guide's calls,
// the fish gift and shared meal, the descent's gates and result, bad relay
// messages, and the optional `coop` save field. Net is driven with a fake
// socket, as in net.test.js; no DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Net, serverUrls } from "../web/src/net/net.js";
import { Party, normaliseCode, shareLink, cleanFire, SESSION_KEY } from "../web/src/net/party.js";
import { Coop, follows, padCall, teamResult, cleanCoop, screenBearing } from "../web/src/game/coop.js";
import { Save, KEY } from "../web/src/game/save.js";

class FakeWs {
  static all = [];
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; FakeWs.all.push(this); }
  send(t) { this.sent.push(JSON.parse(t)); }
  close() { this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.(); }
  msg(data) { this.onmessage?.({ data: typeof data === "string" ? data : JSON.stringify(data) }); }
  drop(code = 1006) { this.readyState = 3; this.onclose?.({ code }); }
  last(t) { return this.sent.filter((m) => m.t === t).at(-1); }
}
function withFakeWs(fn) {
  const had = globalThis.WebSocket;
  globalThis.WebSocket = FakeWs; FakeWs.all = [];
  try { return fn(); } finally { globalThis.WebSocket = had; }
}
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }

const boat = () => ({ x: 10, z: 10, y: 1, heading: 0, vx: 0, vz: 0, kind: "raft", swimming: false, flips: 0, spec: { colour: [1, 0, 0] } });
function connect(n, id = 1) {
  n.urls = serverUrls("http://relay.test");
  n.connect();
  const ws = FakeWs.all.at(-1);
  ws.open();
  ws.msg({ t: "welcome", id, now: Date.now(), players: [], races: [] });
  return ws;
}
const partyMsg = (over = {}) => ({ t: "party", code: "HERON-482", leader: 1, members: [{ id: 1, name: "Alder", colour: [0.2, 0.6, 0.9], boat: "kayak" }, { id: 2, name: "Birch", colour: [0.9, 0.5, 0.1], boat: "raft" }], plan: null, run: null, ...over });

// ------------------------------------------------------------ pure helpers

test("party codes are forgiving to type and links carry the code", () => {
  assert.equal(normaliseCode(" heron 482 "), "HERON-482");
  assert.equal(normaliseCode("heron482"), "HERON-482");
  assert.equal(normaliseCode("Heron_482"), "HERON-482");
  assert.equal(normaliseCode("HERON-482"), "HERON-482");
  for (const bad of ["", "482", "heron", "he-1", "<b>-123", null, 7, "HERON-4823"]) assert.equal(normaliseCode(bad), null, String(bad));
  const link = shareLink("https://f2.example/?world=small&new=1&server=ws://127.0.0.1:8884#x", "HERON-482");
  const u = new URL(link);
  assert.equal(u.searchParams.get("party"), "HERON-482");
  assert.equal(u.searchParams.get("world"), "small");
  assert.equal(u.searchParams.get("server"), "ws://127.0.0.1:8884");
  assert.equal(u.searchParams.get("new"), null, "one-off options are dropped");
  assert.equal(u.hash, "");
  assert.equal(shareLink("not a url", "HERON-482"), null);
});

test("follows, padCall, teamResult, screenBearing", () => {
  assert.ok(follows("left", "left") && follows("right", "right") && follows("eddy", "back") && follows("stop", "back"));
  assert.ok(!follows("left", "right") && !follows("stop", "forward") && !follows("bogus", "left"));
  let r = padCall([0, 0, -0.95, 0.1], true);
  assert.deepEqual(r, { call: "left", armed: false });
  assert.equal(padCall([0, 0, -0.95, 0], r.armed).call, null, "held: no repeat");
  r = padCall([0, 0, 0.1, 0.1], false);
  assert.equal(r.armed, true, "back to the middle re-arms");
  assert.equal(padCall([0, 0, 0, 0.9], true).call, "eddy");
  assert.equal(padCall([0, 0, 0, -0.9], true).call, "stop");
  assert.equal(padCall([0, 0, 0.9, 0], true).call, "right");
  assert.equal(padCall([0, 0, 0.5, 0], true).call, null, "a nudge is not a flick");
  assert.equal(padCall(undefined, true).call, null);
  const course = { medals: { gold: 60, silver: 70, bronze: 84 } };
  let t = teamResult([{ ms: 50_000, swims: 0 }, { ms: 58_000, swims: 1 }], course);
  assert.deepEqual([t.ms, t.medal, t.all, t.together, t.swims], [58_000, "gold", true, true, 1]);
  t = teamResult([{ ms: 50_000 }, { ms: null, left: true }], course);
  assert.deepEqual([t.ms, t.medal, t.all], [null, null, false]);
  t = teamResult([{ ms: 40_000 }, { ms: 80_000 }], course);
  assert.deepEqual([t.medal, t.together], ["bronze", false]);
  // The camera at yaw 0 looks toward -x: a point ahead is bearing 0.
  const cam = { yaw: 0, tx: 100, tz: 100 };
  assert.ok(Math.abs(screenBearing(cam, 50, 100)) < 1e-9);
  assert.ok(Math.abs(Math.abs(screenBearing(cam, 150, 100)) - Math.PI) < 1e-9);
});

// ------------------------------------------------------------ the party, over a fake socket

test("Party: join from a link once online, remember the code, rejoin after a drop, leave", () => withFakeWs(() => {
  const n = new Net({ world: { seed: 5 }, time: 0, boat: boat() });
  const store = new Mem();
  const P = new Party(n, { storage: store, want: "heron 482" });
  const seen = [];
  P.on("party", (e) => seen.push(e));
  assert.equal(P.create(), false, "offline: actions do nothing");
  assert.equal(P.active, false);
  let ws = connect(n, 1);
  assert.deepEqual(ws.last("party-join"), { t: "party-join", code: "HERON-482" });
  ws.msg(partyMsg());
  assert.equal(P.active, true);
  assert.equal(P.isLeader, true);
  assert.deepEqual(P.others.map((m) => m.name), ["Birch"]);
  assert.equal(store.getItem(SESSION_KEY), "HERON-482");
  assert.equal(seen.at(-1).fresh, true);
  // The relay drops: the party is gone from view, the code stays.
  ws.drop();
  assert.equal(P.active, false);
  assert.equal(P.code, "HERON-482");
  assert.equal(seen.at(-1).offline, true);
  // Back: rejoin (the relay remakes the party if it forgot it).
  ws = connect(n, 7);
  assert.deepEqual(ws.last("party-join"), { t: "party-join", code: "HERON-482", rejoin: true });
  ws.msg(partyMsg({ leader: 2, members: [{ id: 2, name: "Birch" }, { id: 7, name: "Alder" }] }));
  assert.equal(P.isLeader, false);
  assert.equal(P.regroup(), false, "only the leader regroups");
  // A fresh Party in this tab (a reload) rejoins from session storage.
  const P2 = new Party(n, { storage: store });
  assert.equal(P2.code, "HERON-482");
  // Leave: forgotten.
  P.leave();
  assert.deepEqual(ws.last("party-leave"), { t: "party-leave" });
  assert.equal(store.getItem(SESSION_KEY), null);
  assert.equal(P.active, false);
  assert.equal(P.join("not a code"), false);
  assert.match(P.lastError, /HERON-482/);
}));

test("Party: plan, start, guide's calls, results; fire, gift and meal events", () => withFakeWs(() => {
  const n = new Net({ world: { seed: 5 }, time: 0, boat: boat() });
  const P = new Party(n, { storage: new Mem() });
  const ws = connect(n, 1);
  ws.msg(partyMsg());
  const ev = {};
  for (const k of ["plan", "start", "call", "result", "fire", "gift", "meal", "regroup", "cancel"]) P.on(k, (e) => { ev[k] = e; });
  assert.equal(P.planRun("throat-run", 2), true);
  assert.deepEqual(ws.last("coop-plan"), { t: "coop-plan", course: "throat-run", guide: 2 });
  ws.msg({ t: "coop-plan", course: "throat-run", guide: 2, ready: [1], by: 1 });
  assert.equal(ev.plan.guide, 2);
  assert.equal(P.ready(), true);
  ws.msg({ t: "coop-start", course: "throat-run", at: 5000, guide: 2, crew: [1, 2] });
  assert.deepEqual([ev.start.mine, ev.start.guide], [true, false]);
  assert.equal(P.call("left"), false, "only the guide calls");
  ws.msg({ t: "coop-call", id: 2, call: "eddy" });
  assert.deepEqual([ev.call.call, ev.call.who.name], ["eddy", "Birch"]);
  assert.equal(P.finish(61_234.4, 1, 3), true);
  assert.deepEqual(ws.last("coop-finish"), { t: "coop-finish", ms: 61_234, swims: 1, followed: 3 });
  ws.msg({ t: "coop-result", course: "throat-run", final: true, guide: 2, calls: 4, results: [{ id: 1, name: "Alder", ms: 61234, swims: 1, followed: 3 }, { id: 2, name: "Birch", ms: null, left: true }] });
  assert.equal(ev.result.final, true);
  assert.equal(ev.result.results[1].left, true);
  assert.equal(P.run, null);
  // The fire: sending is deduplicated; others' fires are kept.
  assert.equal(P.fire("fork", [{ id: "pike", kg: 3.2 }]), true);
  assert.equal(P.fire("fork", [{ id: "pike", kg: 3.2 }]), false, "unchanged: not sent again");
  assert.equal(P.fire("../x", []), false);
  ws.msg({ t: "party-fire", id: 2, fire: { camp: "fork", creel: [{ id: "dace", kg: 0.1 }] } });
  assert.equal(P.fires.get(2).creel.length, 1);
  assert.equal(P.gift(9, { id: "pike", kg: 3.2 }), false, "not in the party");
  assert.equal(P.gift(2, { id: "pike", kg: 3.2 }), true);
  ws.msg({ t: "gift", from: 1, to: 2, fish: { id: "pike", kg: 3.2 } });
  assert.deepEqual([ev.gift.gave, ev.gift.mine], [true, false]);
  ws.msg({ t: "party-meal", id: 2, dish: "fish-feast" });
  assert.equal(ev.meal.who.name, "Birch");
  ws.msg({ t: "party-regroup", id: 2, x: 400, z: 500 });
  assert.deepEqual([ev.regroup.x, ev.regroup.z], [400, 500]);
}));

test("Party ignores malformed relay messages without throwing", () => withFakeWs(() => {
  const n = new Net({ world: { seed: 5 }, time: 0, boat: boat() });
  const P = new Party(n, { storage: new Mem() });
  const ws = connect(n, 1);
  const junk = [
    { t: "party" }, { t: "party", code: "<x>", leader: 1, members: [] }, { t: "party", code: "HERON-482", leader: "1", members: [] },
    { t: "party", code: "HERON-482", leader: 1, members: "x" }, { t: "party-regroup", id: 2, x: "1", z: 2 }, { t: "party-regroup" },
    { t: "coop-plan", course: "BAD!", guide: 1 }, { t: "coop-start", course: "c", at: "soon", guide: 1, crew: [] }, { t: "coop-call", id: 2, call: "jump" },
    { t: "coop-result", course: "c" }, { t: "party-fire", id: "2" }, { t: "gift", from: 1, to: 2 }, { t: "gift", from: 1, to: 2, fish: { id: 3, kg: 1 } },
    { t: "party-meal", id: 2 }, { t: "party-error" }, { t: "coop-cancel" }, "garbage", { t: "party-left" },
  ];
  for (const j of junk) assert.doesNotThrow(() => ws.msg(j), JSON.stringify(j));
  assert.equal(P.active, false);
  ws.msg(partyMsg({ members: [{ id: 1, name: "\u0007bad", colour: [5, 5, 5] }, null, { id: -3 }] }));
  assert.equal(P.members.length, 1);
  assert.equal(P.members[0].name, "Paddler");
  assert.ok(P.members[0].colour.every((v) => v >= 0 && v <= 1));
  assert.equal(cleanFire({ camp: "fork", creel: [{ id: "pike", kg: 1 }, { id: 5 }, null] }).creel.length, 1);
  assert.equal(cleanFire({ camp: "../" }), null);
}));

// ------------------------------------------------------------ the game half (no DOM)

function coopGame(id) {
  const toasts = [], cards = [];
  const gates = [{ x: 0, z: 0, tx: 1, tz: 0, half: 10 }, { x: 20, z: 0, tx: 1, tz: 0, half: 10 }, { x: 40, z: 0, tx: 1, tz: 0, half: 10 }];
  const g = {
    world: { seed: 5 }, time: 0, params: new URLSearchParams(""), boat: { ...boat(), x: -5, z: 0 },
    hud: { toast: (t) => toasts.push(t), card: (h) => cards.push(h), flash() {}, panels: { fire: { open: false, camp: { id: "fork", name: "Meadow Fork" }, isOpen() { return this.open; }, render() { this.renders = (this.renders || 0) + 1; } } } },
    ashore: { creel: [{ id: "pike", kg: 3.2 }, { id: "dace", kg: 0.12 }], meal: null, updateMealChip() {} },
    races: { courses: [{ id: "meadow-sprint", name: "Meadow Sprint", gates, length: 40, medals: { gold: 60, silver: 70, bronze: 84 } }] },
    journal: { earned: 0, earn(n) { this.earned += n; } },
    save: { soons: 0, soon() { this.soons++; } },
    pos() { return this.boat; },
  };
  g.net = new Net(g);
  g.toasts = toasts; g.cards = cards;
  const ws = connect(g.net, id);
  g.coop = new Coop(g);
  ws.msg(partyMsg());
  return { g, ws };
}

test("Coop: the shared fire tells the relay, a gift moves a fish, a shared meal gives the perk", () => withFakeWs(() => {
  const { g, ws } = coopGame(1);
  const C = g.coop, fire = g.hud.panels.fire;
  C.frame(0.016);
  assert.equal(ws.last("fire"), undefined, "not at a fire: nothing to say");
  fire.open = true;
  C.frame(0.016);
  assert.deepEqual(ws.last("fire"), { t: "fire", camp: "fork", size: 6, creel: [{ id: "pike", kg: 3.2 }, { id: "dace", kg: 0.12 }] });
  // Birch sits down at the same fire: the card re-renders with them in it.
  ws.msg({ t: "party-fire", id: 2, fire: { camp: "fork", creel: [] } });
  assert.ok(fire.renders >= 1);
  assert.equal(C.atFire(fire.camp).length, 1);
  // Give the pike: it leaves the creel only when the relay confirms.
  assert.equal(C.party.gift(2, g.ashore.creel[0]), true);
  assert.equal(g.ashore.creel.length, 2);
  ws.msg({ t: "gift", from: 1, to: 2, fish: { id: "pike", kg: 3.2 }, camp: "fork" });
  assert.deepEqual(g.ashore.creel, [{ id: "dace", kg: 0.12 }]);
  assert.equal(C.gifts, 1);
  // A gift to us lands in the creel.
  ws.msg({ t: "gift", from: 2, to: 1, fish: { id: "grayling", kg: 0.5 }, camp: "fork" });
  assert.deepEqual(g.ashore.creel.at(-1), { id: "grayling", kg: 0.5 });
  assert.match(g.cards.at(-1), /A gift by the fire/);
  // A full creel refuses quietly.
  g.ashore.creel = Array(6).fill({ id: "dace", kg: 0.1 });
  ws.msg({ t: "gift", from: 2, to: 1, fish: { id: "grayling", kg: 0.6 } });
  assert.equal(g.ashore.creel.length, 6);
  assert.deepEqual(ws.last("gift"), { t: "gift", to: 2, fish: { id: "grayling", kg: 0.6 } }, "a gift to a full creel is handed back, not lost");
  // Cooking with Birch at the fire shares it; their supper gives us the perk.
  C.onCook({ id: "stick-fish", name: "Fish on a stick" });
  assert.deepEqual(ws.last("meal"), { t: "meal", dish: "stick-fish" });
  ws.msg({ t: "party-meal", id: 2, dish: "river-supper" });
  assert.deepEqual(g.ashore.meal, { id: "river-supper", left: 600 });
  // Up from the fire.
  fire.open = false;
  C.frame(0.016);
  assert.deepEqual(ws.last("fire"), { t: "fire", camp: null });
}));

test("Coop: a descent counts gates, followed calls and swims, and shows the shared result", () => withFakeWs(() => {
  const { g, ws } = coopGame(1);
  const C = g.coop;
  ws.msg({ t: "coop-start", course: "meadow-sprint", at: g.net.serverNow - 10, guide: 2, crew: [1, 2] });
  assert.ok(C.run && !C.run.guide);
  C.tick(1 / 60);
  assert.equal(C.run.started, true);
  // The guide calls left; a left stroke follows it, a second does not count twice.
  ws.msg({ t: "coop-call", id: 2, call: "left" });
  C.onStroke("right"); C.onStroke("left"); C.onStroke("left");
  assert.equal(C.run.followed, 1);
  // Too late to follow.
  ws.msg({ t: "coop-call", id: 2, call: "stop" });
  g.time += 3; C.onStroke("back");
  assert.equal(C.run.followed, 1);
  // A swim on the way down, then paddle through the gates.
  g.boat.flips = 1;
  for (const x of [5, 15, 25, 35, 45]) { g.boat.x = x; C.tick(1 / 60); }
  assert.equal(C.run.done, true);
  const fin = ws.last("coop-finish");
  assert.equal(fin.swims, 1);
  assert.equal(fin.followed, 1);
  ws.msg({ t: "coop-result", course: "meadow-sprint", final: true, guide: 2, calls: 2, results: [{ id: 1, name: "Alder", ms: fin.ms, swims: 1, followed: 1 }, { id: 2, name: "Birch", ms: fin.ms + 900, swims: 0, followed: 0 }] });
  assert.equal(C.run, null);
  assert.equal(C.descents, 1);
  assert.equal(C.guided, 0);
  assert.equal(g.journal.earned, 15);
  assert.equal(C.result.final, true);
}));

test("Coop: the relay drops mid-run; the run finishes with a local result and solo play is untouched", () => withFakeWs(() => {
  const { g, ws } = coopGame(1);
  const C = g.coop;
  ws.msg({ t: "coop-start", course: "meadow-sprint", at: g.net.serverNow - 10, guide: 1, crew: [1, 2] });
  assert.equal(C.run.guide, true);
  assert.equal(C.sendCall("right"), true);
  assert.deepEqual(ws.last("coop-call"), { t: "coop-call", call: "right" });
  ws.drop();
  assert.equal(C.party.active, false);
  assert.equal(C.sendCall("left"), false, "no relay: the call goes nowhere");
  for (const x of [5, 15, 25, 35, 45]) { g.boat.x = x; C.tick(1 / 60); }
  assert.equal(C.result?.local, true);
  assert.equal(C.descents, 1);
  assert.equal(C.guided, 1);
  // Regroup without a party just says so.
  assert.equal(C.regroup(), false);
}));

test("Coop: no relay at all is a quiet no-op", () => {
  const g = { world: { seed: 5 }, time: 0, boat: boat(), hud: { toast() {}, panels: {} }, pos() { return this.boat; } };
  g.net = new Net(g);   // no server configured
  const C = new Coop(g);
  assert.doesNotThrow(() => { C.tick(0.016); C.frame(0.016); C.onStroke("left"); C.onCook({ id: "stick-fish", name: "x" }); });
  assert.equal(C.fireHtml({ id: "fork" }), "");
  const rows = () => ({ rows: [], push(...v) { this.rows.push(v); } });
  const R = { points: rows(), labels: rows(), lights: rows() };
  C.draw(R, []);
  assert.equal(R.points.rows.length, 0);
});

// ------------------------------------------------------------ the save field

test("save: the optional coop tally is written, restored, defaulted when missing and repaired when damaged", () => {
  assert.deepEqual(cleanCoop(null), { descents: 0, guided: 0, gifts: 0, meals: 0 });
  assert.deepEqual(cleanCoop({ descents: 3.7, guided: -1, gifts: "9", meals: NaN, extra: 1 }), { descents: 3, guided: 0, gifts: 0, meals: 0 });
  const st = new Mem();
  const mk = () => {
    const coop = { got: undefined, restore(d) { this.got = cleanCoop(d); }, data: () => ({ descents: 2, guided: 1, gifts: 4, meals: 1 }) };
    return { params: new URLSearchParams(""), world: { seed: 1, size: 3072 }, boat: { kind: "raft", x: 100, z: 100, heading: 0, hull: 1 }, caller: { rapid: null }, clock: 0.3,
      journal: { data: () => ({}), restore() {} }, hud: { toast() {} }, coop };
  };
  const g1 = mk(); const s1 = new Save(g1, st); s1.load();
  assert.equal(s1.write(), true);
  assert.deepEqual(JSON.parse(st.getItem(KEY)).coop, { descents: 2, guided: 1, gifts: 4, meals: 1 });
  const g2 = mk(); const s2 = new Save(g2, st); s2.apply(s2.load());
  assert.deepEqual(g2.coop.got, { descents: 2, guided: 1, gifts: 4, meals: 1 });
  // A 0.4.x save without the field loads with zeros.
  const old = new Mem(); old.setItem(KEY, JSON.stringify({ v: 1, seed: 1, boat: "raft" }));
  const g3 = mk(); const s3 = new Save(g3, old); s3.apply(s3.load());
  assert.deepEqual(g3.coop.got, { descents: 0, guided: 0, gifts: 0, meals: 0 });
  // A damaged field (not an object) is dropped, the rest of the save kept.
  const bad = new Mem(); bad.setItem(KEY, JSON.stringify({ v: 1, seed: 1, boat: "canoe", coop: "lots" }));
  const s4 = new Save(mk(), bad); const d = s4.load();
  assert.equal(d.coop, undefined);
  assert.equal(d.boat, "canoe");
  // A build without co-op keeps the field it does not know.
  const g5 = mk(); delete g5.coop;
  const s5 = new Save(g5, st); s5.load(); s5.write();
  assert.deepEqual(JSON.parse(st.getItem(KEY)).coop, { descents: 2, guided: 1, gifts: 4, meals: 1 });
});

test("cleanFire keeps a Wicker Creel's size and its ten fish", () => {
  const f = cleanFire({ camp: "fork", size: 10, creel: Array(8).fill({ id: "dace", kg: 0.1 }) });
  assert.deepEqual([f.size, f.creel.length], [10, 8]);
  assert.equal(cleanFire({ camp: "fork", creel: Array(8).fill({ id: "dace", kg: 0.1 }) }).size, 6);
  assert.equal(cleanFire({ camp: "fork", size: 99, creel: [] }).size, 6);
});
