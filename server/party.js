// Co-op on the river (0.5.0): parties inside a live room, co-op descents with
// a guide's calls, and the shared fire (catch shown together, fish given from
// creel to creel, shared meals). Rooms (server/rooms.js) hand every message
// whose type this owns to onMessage(), and call leave() and tick().
//
// Everything is session-only: a party lives while it has members. A client
// that drops and comes back sends party-join with rejoin: true, which makes
// the party again under the same code if it has gone (the relay restarted, or
// everyone dropped at once).
//
// The relay never trusts the client's word on anything another player sees:
// the regroup point is the leader's last relayed state, a gift must be a fish
// in the creel the giver declared at the same fire, a finish time cannot beat
// the server's clock, and each message type has its own pace on top of the
// connection's token bucket. Malformed messages are struck (Hub.strike);
// well-formed ones that arrive in the wrong state (latency) are ignored.
import {
  validCourse, validRaceMs, validPartyCode, validCall, validDish, validCamp, validPlayerId, validCount,
  cleanFish, cleanCreel, PARTY_WORDS, CREEL_MIN, validCreelSize,
} from "./validate.js";

export const PARTY_DEFAULTS = {
  partySize: 4,            // members per party
  maxParties: 64,          // parties per room
  coopLobbyMs: 5000,       // countdown once every member is ready
  gaps: {                  // per connection: the least time between two of each (ms)
    "party-create": 1000, "party-join": 1000, "party-regroup": 3000, "coop-plan": 1000,
    "coop-call": 600, gift: 1000, meal: 5000,   // fire is never paced: the relay must hold the latest creel (the 20/s bucket still applies)
  },
};

export const PARTY_TYPES = new Set([
  "party-create", "party-join", "party-leave", "party-regroup",
  "coop-plan", "coop-ready", "coop-cancel", "coop-call", "coop-finish",
  "fire", "gift", "meal",
]);

export class Parties {
  constructor(hub, opts = {}) {
    this.hub = hub;
    this.o = { ...PARTY_DEFAULTS, ...opts, gaps: { ...PARTY_DEFAULTS.gaps, ...(opts.gaps || {}) } };
    this.rand = opts.rand || Math.random;
  }

  handles(t) { return PARTY_TYPES.has(t); }

  // ---------------------------------------------------------- helpers

  partiesOf(room) { return room.parties || (room.parties = new Map()); }
  partyOf(c) { const code = c.player?.party; return code ? this.partiesOf(c.room).get(code) || null : null; }
  member(room, id) { return room.players.get(id) || null; }
  send(p, msg) { try { p.conn.send(JSON.stringify(msg)); } catch { /* a dead socket closes on its own */ } }
  toParty(room, party, msg, exceptId = 0) {
    const text = JSON.stringify(msg);
    for (const id of party.members) if (id !== exceptId) { const p = this.member(room, id); if (p) try { p.conn.send(text); } catch { /* ignore */ } }
  }
  // Too soon after the last message of this type: dropped quietly (like emotes).
  paced(c, t) {
    const gap = this.o.gaps[t] || 0, now = this.hub.now();
    c.partyAt ||= {};
    if (now - (c.partyAt[t] || -Infinity) < gap) return true;
    c.partyAt[t] = now;
    return false;
  }

  newCode(room) {
    const ps = this.partiesOf(room);
    for (let i = 0; i < 60; i++) {
      const code = `${PARTY_WORDS[Math.floor(this.rand() * PARTY_WORDS.length)]}-${String(100 + Math.floor(this.rand() * 900))}`;
      if (!ps.has(code)) return code;
    }
    return null;
  }

  view(room, party) {
    const members = party.members.map((id) => this.member(room, id)).filter(Boolean)
      .map((p) => ({ ...this.hub.pub(p), fire: p.fire || null }));
    const plan = party.plan ? { course: party.plan.course, guide: party.plan.guide, ready: [...party.plan.ready] } : null;
    const run = party.run ? { course: party.run.course, at: party.run.at, guide: party.run.guide, crew: [...party.run.crew] } : null;
    return { t: "party", code: party.code, leader: party.leader, members, plan, run };
  }
  announce(room, party) { this.toParty(room, party, this.view(room, party)); }

  // ---------------------------------------------------------- messages

  onMessage(c, m) {
    const t = m.t;
    if (t !== "party-leave" && t !== "coop-ready" && t !== "coop-cancel" && t !== "coop-finish" && this.paced(c, t)) return;
    switch (t) {
      case "party-create": return this.create(c, m);
      case "party-join": return this.join(c, m);
      case "party-leave": return this.leaveParty(c, "left");
      case "party-regroup": return this.regroup(c);
      case "coop-plan": return this.plan(c, m);
      case "coop-ready": return this.ready(c);
      case "coop-cancel": return this.cancel(c);
      case "coop-call": return this.call(c, m);
      case "coop-finish": return this.finish(c, m);
      case "fire": return this.fire(c, m);
      case "gift": return this.gift(c, m);
      case "meal": return this.meal(c, m);
    }
  }

  // party-create {code?}: a new party with you as leader. A free, valid code
  // may be asked for (a rejoin after the relay forgot the party).
  create(c, m, asked = m.code) {
    if (asked !== undefined && !validPartyCode(asked)) return this.hub.strike(c, "bad party code");
    const room = c.room, ps = this.partiesOf(room);
    if (ps.size >= this.o.maxParties) return this.send(c.player, { t: "party-error", code: "busy", msg: "Too many parties on this stretch. Try again in a while." });
    let code = asked && !ps.has(asked) ? asked : null;
    if (!code) code = this.newCode(room);
    if (!code) return this.send(c.player, { t: "party-error", code: "busy", msg: "Too many parties on this stretch. Try again in a while." });
    if (c.player.party) this.leaveParty(c, "moved");
    const party = { code, leader: c.player.id, members: [c.player.id], plan: null, run: null };
    ps.set(code, party);
    c.player.party = code;
    this.announce(room, party);
  }

  // party-join {code, rejoin?}
  join(c, m) {
    if (!validPartyCode(m.code)) return this.hub.strike(c, "bad party code");
    const room = c.room, party = this.partiesOf(room).get(m.code);
    if (!party) {
      if (m.rejoin === true) return this.create(c, m, m.code);
      return this.send(c.player, { t: "party-error", code: "none", msg: "No party with that code on this stretch of river." });
    }
    if (party.members.includes(c.player.id)) return this.send(c.player, this.view(room, party));
    if (party.members.length >= this.o.partySize) return this.send(c.player, { t: "party-error", code: "full", msg: `That party is full (${this.o.partySize} paddlers).` });
    if (c.player.party) this.leaveParty(c, "moved");
    party.members.push(c.player.id);
    c.player.party = party.code;
    this.announce(room, party);
  }

  // Removes the player from their party (a leave, a move, or a dropped
  // connection). why: "left" | "moved" | "gone".
  leaveParty(c, why) {
    const p = c.player, room = c.room;
    if (!p || !room || !p.party) return;
    const party = this.partiesOf(room).get(p.party);
    p.party = null; p.fire = null;
    if (!party) return;
    party.members = party.members.filter((id) => id !== p.id);
    if (why !== "gone") this.send(p, { t: "party-left", code: party.code, why });
    if (!party.members.length) { this.partiesOf(room).delete(party.code); return; }
    if (party.leader === p.id) party.leader = party.members[0];
    if (party.plan) {
      party.plan.ready.delete(p.id);
      if (party.plan.guide === p.id || party.members.length < 2) { party.plan = null; this.toParty(room, party, { t: "coop-cancel", by: p.id, why: "left" }); }
    }
    if (party.run && party.run.crew.has(p.id) && !party.run.results.has(p.id)) {
      party.run.results.set(p.id, { id: p.id, name: p.name, ms: null, swims: 0, followed: 0, left: true });
      this.maybeResult(room, party);
    }
    this.announce(room, party);
  }

  // From Hub.leave(): the connection is gone.
  leave(room, p) {
    if (!p.party) return;
    this.leaveParty({ player: p, room }, "gone");
  }

  // party-regroup: the leader calls everyone to where the leader is now.
  regroup(c) {
    const party = this.partyOf(c), p = c.player;
    if (!party || party.leader !== p.id || !p.state) return;
    this.toParty(c.room, party, { t: "party-regroup", id: p.id, x: p.state.x, z: p.state.z }, p.id);
  }

  // ---------------------------------------------------------- co-op descent

  // coop-plan {course, guide}: the leader picks a stretch and who guides.
  plan(c, m) {
    if (!validCourse(m.course) || (this.hub.o.courses && !this.hub.o.courses.has(m.course))) return this.hub.strike(c, "bad course");
    if (!validPlayerId(m.guide)) return this.hub.strike(c, "bad guide");
    const party = this.partyOf(c), p = c.player;
    if (!party || party.leader !== p.id || party.run || party.members.length < 2 || !party.members.includes(m.guide)) return;
    party.plan = { course: m.course, guide: m.guide, ready: new Set([p.id]) };
    this.toParty(c.room, party, { t: "coop-plan", course: m.course, guide: m.guide, ready: [p.id], by: p.id });
    this.announce(c.room, party);
  }

  // coop-ready: a member takes their role. Everyone ready: the countdown starts.
  ready(c) {
    const party = this.partyOf(c);
    if (!party || !party.plan || party.run) return;
    party.plan.ready.add(c.player.id);
    if (party.members.every((id) => party.plan.ready.has(id))) {
      const at = this.hub.now() + this.o.coopLobbyMs;
      party.run = { course: party.plan.course, guide: party.plan.guide, at, crew: new Set(party.members), results: new Map(), calls: 0 };
      party.plan = null;
      this.toParty(c.room, party, { t: "coop-start", course: party.run.course, at, guide: party.run.guide, crew: [...party.run.crew] });
    }
    this.announce(c.room, party);
  }

  // coop-cancel: the leader (or the guide) calls it off.
  cancel(c) {
    const party = this.partyOf(c), id = c.player.id;
    if (!party) return;
    const g = party.run?.guide ?? party.plan?.guide;
    if (party.leader !== id && g !== id) return;
    if (!party.plan && !party.run) return;
    party.plan = null; party.run = null;
    this.toParty(c.room, party, { t: "coop-cancel", by: id, why: "called off" });
    this.announce(c.room, party);
  }

  // coop-call {call}: the guide's short call, to everyone else in the run.
  call(c, m) {
    if (!validCall(m.call)) return this.hub.strike(c, "bad call");
    const party = this.partyOf(c), run = party?.run;
    if (!run || run.guide !== c.player.id || this.hub.now() < run.at - 1000) return;
    run.calls++;
    this.toParty(c.room, party, { t: "coop-call", id: c.player.id, call: m.call }, c.player.id);
  }

  // coop-finish {ms, swims, followed}
  finish(c, m) {
    if (!validRaceMs(m.ms)) return this.hub.strike(c, "bad time");
    if ((m.swims !== undefined && !validCount(m.swims)) || (m.followed !== undefined && !validCount(m.followed))) return this.hub.strike(c, "bad count");
    const party = this.partyOf(c), run = party?.run, p = c.player;
    if (!run || !run.crew.has(p.id) || run.results.has(p.id)) return;
    if (m.ms > this.hub.now() - run.at + 2000) return this.hub.strike(c, "time from the future");
    run.results.set(p.id, { id: p.id, name: p.name, ms: Math.round(m.ms), swims: m.swims || 0, followed: Math.min(m.followed || 0, run.calls) });
    this.maybeResult(c.room, party);
  }

  maybeResult(room, party, force = false) {
    const run = party.run;
    if (!run) return;
    const done = [...run.crew].every((id) => run.results.has(id));
    if (!done && !force) {
      this.toParty(room, party, this.result(run, false));
      return;
    }
    for (const id of run.crew) if (!run.results.has(id)) run.results.set(id, { id, name: this.member(room, id)?.name || "Paddler", ms: null, swims: 0, followed: 0, left: true });
    this.toParty(room, party, this.result(run, true));
    party.run = null;
    this.announce(room, party);
  }

  result(run, final) {
    return { t: "coop-result", course: run.course, final, guide: run.guide, calls: run.calls, results: [...run.results.values()] };
  }

  // ---------------------------------------------------------- the shared fire

  // fire {camp|null, creel}: sitting at a camp's fire (or getting up), with
  // what is in the creel. The party sees it.
  fire(c, m) {
    const p = c.player;
    if (m.camp === null) {
      if (!p.fire) return;
      p.fire = null;
    } else {
      if (!validCamp(m.camp)) return this.hub.strike(c, "bad camp");
      // size: 6, or 10 with the Wicker Creel (0.5.0 tackle); older clients send none.
      const size = m.size === undefined ? CREEL_MIN : m.size;
      if (!validCreelSize(size)) return this.hub.strike(c, "bad creel size");
      const creel = cleanCreel(m.creel, size);
      if (!creel) return this.hub.strike(c, "bad creel");
      p.fire = { camp: m.camp, creel, size };
    }
    const party = this.partyOf(c);
    if (party) this.toParty(c.room, party, { t: "party-fire", id: p.id, fire: p.fire }, p.id);
  }

  // gift {to, fish}: one fish from your creel to a party member at the same fire.
  gift(c, m) {
    if (!validPlayerId(m.to)) return this.hub.strike(c, "bad gift");
    const fish = cleanFish(m.fish);
    if (!fish) return this.hub.strike(c, "bad fish");
    const party = this.partyOf(c), p = c.player;
    if (!party || m.to === p.id || !party.members.includes(m.to)) return;
    const q = this.member(c.room, m.to);
    if (!q || !p.fire || !q.fire || p.fire.camp !== q.fire.camp) return this.send(p, { t: "party-error", code: "fire", msg: "You both need to be at the same fire." });
    const i = p.fire.creel.findIndex((f) => f.id === fish.id && Math.abs(f.kg - fish.kg) <= 0.005);
    if (i < 0) return this.hub.strike(c, "fish not in creel");
    if (q.fire.creel.length >= (q.fire.size || CREEL_MIN)) return this.send(p, { t: "party-error", code: "creel", msg: `${q.name}'s creel is full.` });
    const [moved] = p.fire.creel.splice(i, 1);
    q.fire.creel.push(moved);
    this.toParty(c.room, party, { t: "gift", from: p.id, to: q.id, fish: moved, camp: p.fire.camp });
  }

  // meal {dish}: you cooked; party members at the same fire eat too.
  meal(c, m) {
    if (!validDish(m.dish)) return this.hub.strike(c, "bad dish");
    const party = this.partyOf(c), p = c.player;
    if (!party || !p.fire) return;
    const msg = JSON.stringify({ t: "party-meal", id: p.id, dish: m.dish, camp: p.fire.camp });
    for (const id of party.members) {
      if (id === p.id) continue;
      const q = this.member(c.room, id);
      if (q?.fire?.camp === p.fire.camp) try { q.conn.send(msg); } catch { /* ignore */ }
    }
  }

  // ---------------------------------------------------------- per tick

  tick(room, t) {
    if (!room.parties) return;
    for (const party of room.parties.values()) {
      if (party.run && t - party.run.at > this.hub.o.raceMaxMs) this.maybeResult(room, party, true);
    }
  }
}
