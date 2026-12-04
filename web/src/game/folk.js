// River folk: a keeper at every camp (stands by the notice board, turns to
// greet you, says a line about the weather or the board) and a few paddlers
// heading down the river (they pass you, call out, and carry lanterns after
// dark). An escort errand borrows one of them to follow your wake.
//
// The pure parts (KEEPERS, keeperLine, paddlerLine, trailPoint, dodgeLat) take plain
// data so the tests run them in node. The Folk class owns the meshes.
import { personMesh, BoatRig, boatMatrix } from "../render/boats.js";
import { POINT_SOFT } from "../render/bridge.js";
import { flowSpeed } from "../world/rivers.js";
import { heightAt, waterAt } from "../world/terrain.js";
import { mulberry32 } from "../world/rng.js";
import { forecast } from "./weather.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// One keeper per camp. Names are saved nowhere: safe to change.
export const KEEPERS = {
  fork: { name: "Maud", colour: [0.9, 0.45, 0.15], hello: "Morning, paddler. The board's by me." },
  tarn: { name: "Old Ivo", colour: [0.45, 0.6, 0.85], hello: "Cold up here. Good water, though." },
  lodge: { name: "Bea", colour: [0.95, 0.8, 0.25], hello: "Stove's on. Board's full." },
  lookout: { name: "Cal", colour: [0.85, 0.25, 0.2], hello: "Scout the gorge before you run it." },
  dock: { name: "Pim", colour: [0.3, 0.8, 0.7], hello: "Lake's like glass today. Mostly." },
  mill: { name: "Hob the miller", colour: [0.6, 0.45, 0.8], hello: "Wheel's turning. Work's waiting." },
  ferry: { name: "Joss", colour: [0.25, 0.45, 0.9], hello: "Ferry's on the far side. Board's here." },
  town: { name: "Nell", colour: [0.92, 0.92, 0.9], hello: "Welcome to Saltmouth. Mind the sea wind." },
};

// What a keeper says when you come near: the weather, then the board, then a hello.
export function keeperLine(keeper, { plan, hour, errands = 0, stars = 0, visits = 0 }) {
  const lines = [];
  if (plan) lines.push(forecast(plan, hour));
  if (errands > 0) lines.push(errands === 1 ? "One errand on the board today." : `${errands} errands on the board today.`);
  if (stars >= 3) lines.push("Good to see you. You're one of ours now.");
  else if (stars > 0) lines.push("Thanks for the help last time.");
  lines.push(keeper.hello);
  return lines[visits % lines.length];
}

const HELLOS = ["Morning!", "Lovely day for it.", "Mind the rocks below.", "See you at the sea!", "Race you to the lake!", "Hello there!"];
// What a passing paddler calls out.
export function paddlerLine(k, { rain = 0, fog = 0, wind = 0, night = 0 } = {}) {
  if (rain > 0.4) return ["Getting wet out here!", "The river's rising, enjoy it!"][k % 2];
  if (fog > 0.4) return ["Can't see a thing in this fog!", "Shore's that way, I think."][k % 2];
  if (wind > 0.4) return ["Hold on to your hat!", "This wind!"][k % 2];
  if (night > 0.5) return ["Evening! Lantern's lit.", "Late one, isn't it?"][k % 2];
  return HELLOS[k % HELLOS.length];
}

// A point `behind` metres back along a trail of {x, z} points (newest last).
export function trailPoint(trail, behind) {
  if (!trail.length) return null;
  let left = behind;
  for (let i = trail.length - 1; i > 0; i--) {
    const a = trail[i], b = trail[i - 1], d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d >= left) { const u = left / (d || 1); return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u }; }
    left -= d;
  }
  return { ...trail[0] };
}

// Where across the river a paddler should be, as a fraction of the half-width
// (-1 river-left bank .. +1 river-right), to pass the rocks ahead. `rocks` are
// {lateral (m, + river-right), r (m)}; `home` is the line the paddler likes.
// Picks the free line nearest home, keeping `beam` metres (half a boat plus
// some air) off each rock; with no free line it keeps `lat`.
export const DODGE_BEAM = 1.3;
export function dodgeLat(lat, home, half, rocks, beam = DODGE_BEAM) {
  if (!rocks.length || half <= 0) return home;
  const free = (f) => rocks.every((k) => Math.abs(f * half - k.lateral) >= k.r + beam);
  let best = null;
  for (let q = -8; q <= 8; q++) {
    const f = q / 10;
    if (free(f) && (best === null || Math.abs(f - home) < Math.abs(best - home))) best = f;
  }
  return best === null ? lat : best;
}

const NPC_KINDS = [["kayak", [0.85, 0.2, 0.15]], ["canoe", [0.2, 0.55, 0.35]], ["kayak", [0.95, 0.75, 0.15]]];
const NAMES = ["Rosa", "Tam", "Edda", "Finn", "Ula", "Bram", "Ines", "Kit"];

export class Folk {
  constructor(game) {
    this.game = game;
    this.keepers = [];
    this.paddlers = [];   // {rig, active, river, s, lat, push, name, line, said}
    this.spawnAcc = 0;
    this.m = new Float32Array(16);
    this.says = [];       // {x, y, z, text, until}
    this.escort = null;   // {npc, name, trail}
  }

  build() {
    const g = this.game, b = g.bridge;
    for (const c of g.places.camps) {
      const def = KEEPERS[c.id];
      if (!def || !c.P) continue;
      const [x, z] = c.P(0.2, -6.2);
      const y = Math.max(c.y, heightAt(g.world, x, z));
      const slot = b?.mesh(personMesh(def.colour));
      const k = { camp: c, def, x, z, y, heading: c.yaw, base: c.yaw, slot, visits: 0, saidAt: -99, shown: true };
      this.keepers.push(k);
      c.obstacles?.push({ x, z, r: 0.45 });
      // Talking to the keeper opens the board (errands first).
      c.spots?.push({ id: "keeper", x, z, r: 2.0, label: `Talk to ${def.name}`, tab: "jobs" });
    }
  }

  keeperAt(campId) { return this.keepers.find((k) => k.camp.id === campId) || null; }

  say(x, y, z, text, secs = 5) { this.says = this.says.filter((s) => s.until > this.game.time && Math.hypot(s.x - x, s.z - z) > 3); this.says.push({ x, y, z, text, until: this.game.time + secs }); }

  tick(dt) {
    const g = this.game, p = g.pos(), w = g.weather;
    // Keepers turn to face you and greet you once per visit.
    for (const k of this.keepers) {
      const d = Math.hypot(k.x - p.x, k.z - p.z);
      const want = d < 25 ? Math.atan2(p.z - k.z, p.x - k.x) : k.base;
      let dh = want - k.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      k.heading += dh * clamp(dt * 3, 0, 1);
      if (d < 22 && !k.near) {
        k.near = true;
        const line = keeperLine(k.def, { plan: w?.today?.(), hour: (g.clock || 0) * 24, errands: g.errands?.board?.(k.camp).length || 0, stars: g.errands?.stars?.(k.camp.id) || 0, visits: k.visits++ });
        this.say(k.x, k.y + 2.3, k.z, `${k.def.name}: ${line}`, 6);
      } else if (d > 40) k.near = false;
    }
    this.tickPaddlers(dt);
    this.tickEscort(dt);
  }

  // ------------------------------------------------------------ paddlers

  rig(i) {
    const g = this.game;
    let n = this.paddlers[i];
    if (!n) {
      const [kind, colour] = NPC_KINDS[i % NPC_KINDS.length];
      let rig = null;
      try { rig = new BoatRig(g.bridge, kind, colour, { level: "lite", seed: 3 + i * 2.3 }); } catch (_) { rig = null; }
      if (!rig || rig.slots.some((s) => s == null || s < 0)) { rig?.dispose?.(); return null; }
      rig.setVisible(false);
      n = this.paddlers[i] = { rig, kind, active: false, lantern: false };
    }
    return n;
  }

  tickPaddlers(dt) {
    const g = this.game, b = g.boat, hit = !g.walker?.active && b.current?.hit;
    const want = (g.night || 0) > 0.6 ? 1 : g.detailLevel === 0 ? 1 : 3;
    this.spawnAcc -= dt;
    if (this.spawnAcc <= 0) {
      this.spawnAcc = 4;
      const busy = this.paddlers.filter((n) => n.active && n !== this.escort?.npc).length;
      if (hit && busy < want) this.spawn(hit);
    }
    for (const n of this.paddlers) {
      if (!n.active || n === this.escort?.npc) continue;
      const S = n.river.samples, i = Math.floor(n.s), p = S[i], q = S[Math.min(S.length - 1, i + 1)];
      if (!p || i >= S.length - 2 || Math.hypot(p.x - b.x, p.z - b.z) > 520) { this.retire(n); continue; }
      const speed = flowSpeed(p) * 0.85 + n.push, gap = Math.max(0.5, Math.hypot(q.x - p.x, q.z - p.z));
      n.s += speed * dt / gap;
      // Look ahead for rocks and ease across to a clear line, then back home.
      const ahead = [];
      for (const f of g.featureIdx?.near(p.x, p.z, 18) || []) {
        if (f.kind === "rock" && f.river === S[0].river && f.s > p.s - 2 && f.s < p.s + 16) ahead.push(f);
      }
      n.home ??= n.lat;
      const want = dodgeLat(n.lat, n.home, p.width / 2, ahead);
      n.lat += clamp(want - n.lat, -0.9 * dt, 0.9 * dt);
      const u = n.s - i, lat = n.lat * p.width * 0.5;
      const x = p.x + (q.x - p.x) * u - p.tz * lat, z = p.z + (q.z - p.z) * u + p.tx * lat;
      const y = p.level + (q.level - p.level) * u;
      n.pose = { x, y, z, heading: Math.atan2(p.tz, p.tx) + Math.sin(g.time * 0.4 + n.lat * 9) * 0.12, vx: p.tx * speed, vz: p.tz * speed, current: { vx: p.tx * flowSpeed(p) * 0.85, vz: p.tz * flowSpeed(p) * 0.85, cls: p.cls } };
      const d = Math.hypot(x - b.x, z - b.z);
      if (d < 20 && !n.said) { n.said = true; const w = g.weather?.local || {}; this.say(x, y + 2.2, z, `${n.name}: ${paddlerLine(n.k, { ...w, night: g.night || 0 })}`, 4.5); }
    }
  }

  spawn(hit) {
    const g = this.game, S = hit.river.samples, i0 = hit.sample.i;
    const i = this.paddlers.length < 3 ? this.paddlers.length : this.paddlers.findIndex((n) => !n.active);
    if (i < 0) return;
    const rnd = mulberry32(Math.floor(g.time * 10) + i * 31);
    // Upstream of you (they come past) or downstream (you catch them up).
    const off = rnd() < 0.6 ? -(25 + Math.floor(rnd() * 30)) : 30 + Math.floor(rnd() * 40);
    const s = i0 + off;
    if (s < 2 || s > S.length - 10) return;
    const p = S[s];
    if (p.cls >= 3 || Math.hypot(p.x - g.boat.x, p.z - g.boat.z) < 60) return;
    if (this.paddlers.some((n) => n.active && n.river === hit.river && Math.abs(n.s - s) < 12)) return;
    const n = this.rig(i);
    if (!n) return;
    Object.assign(n, { active: true, river: hit.river, s, lat: (rnd() - 0.5) * 0.9, home: null, push: 0.4 + rnd() * 0.6, name: NAMES[Math.floor(rnd() * NAMES.length)], k: Math.floor(rnd() * 12), said: false });
    n.rig.setVisible(true);
  }

  retire(n) { n.active = false; n.pose = null; n.rig.setVisible(false); }

  // ------------------------------------------------------------ escort

  // An escort errand: a paddler who follows your wake to a camp.
  startEscort(name) {
    const i = this.paddlers.findIndex((n) => !n.active);
    const n = i >= 0 ? this.rig(i) : this.paddlers.length < 3 ? this.rig(this.paddlers.length) : this.paddlers[0];
    if (!n) return false;
    const b = this.game.boat;
    if (n.active) this.retire(n);
    n.active = true; n.name = name; n.said = true;
    n.rig.setVisible(true);
    n.pose = { x: b.x - Math.cos(b.heading) * 8, y: b.y, z: b.z - Math.sin(b.heading) * 8, heading: b.heading, vx: 0, vz: 0, current: null };
    // The trail starts at the escort, so it follows your wake from the first metre.
    this.escort = { npc: n, name, trail: [{ x: n.pose.x, z: n.pose.z }, { x: b.x, z: b.z }], behind: 8, far: 0 };
    return true;
  }
  endEscort() { const e = this.escort; if (!e) return; this.escort = null; this.retire(e.npc); }
  // How far behind the escort is (metres), or null.
  escortGap() { const e = this.escort, b = this.game.boat; return e?.npc.pose ? Math.hypot(e.npc.pose.x - b.x, e.npc.pose.z - b.z) : null; }

  // After the shuttle: the escort's boat rides on the truck too.
  onShuttle() {
    const e = this.escort; if (!e) return;
    const b = this.game.boat;
    Object.assign(e.npc.pose, { x: b.x - Math.cos(b.heading) * 8, z: b.z - Math.sin(b.heading) * 8 });
    e.trail = [{ x: e.npc.pose.x, z: e.npc.pose.z }, { x: b.x, z: b.z }];
    e.behind = 8;
  }

  // The escort keeps to your wake: it moves along the trail of points you
  // paddled (a distance behind you, measured along the trail), never in a
  // straight line toward you, so it can't cut a bend across the land.
  tickEscort(dt) {
    const e = this.escort; if (!e) return;
    const g = this.game, b = g.boat, n = e.npc, P = n.pose;
    // e.behind: how far back along the trail from its newest point.
    const last = e.trail[e.trail.length - 1];
    let head = Math.hypot(b.x - last.x, b.z - last.z);
    if (head > 2) { e.trail.push({ x: b.x, z: b.z }); e.behind = (e.behind ?? 9) + head; head = 0; if (e.trail.length > 400) e.trail.shift(); }
    if (!P || g.walker?.active) { if (P) { P.vx = 0; P.vz = 0; } return; }
    // Close the gap to 9 m behind you, a little faster than you when far back.
    const gap = Math.max(0, e.behind + head - 9);
    const sp = Math.min(gap * 0.9, Math.max(3.2, Math.hypot(b.vx, b.vz) * 1.1), 7);
    e.behind = Math.max(0, e.behind - sp * dt);
    const tgt = trailPoint(e.trail, e.behind);
    if (!tgt) return;
    const dx = tgt.x - P.x, dz = tgt.z - P.z, d = Math.hypot(dx, dz);
    P.x = tgt.x; P.z = tgt.z;
    const wl = waterAt(g.world, P.x, P.z);
    if (!Number.isNaN(wl)) P.y = P.y + (wl - P.y) * clamp(dt * 8, 0, 1);
    if (d > 0.01) {
      let dh = Math.atan2(dz, dx) - P.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      P.heading += dh * clamp(dt * 3, 0, 1);
      P.vx = dx / Math.max(dt, 1e-3); P.vz = dz / Math.max(dt, 1e-3);
    } else { P.vx = 0; P.vz = 0; }
    P.current = b.current ? { vx: b.current.vx, vz: b.current.vz, cls: b.current.cls } : null;
  }

  // ------------------------------------------------------------ drawing

  draw(R, labels, dt) {
    const g = this.game, b = g.boat, cam = g.kit?.cam, night = g.night || 0, B = g.bridge;
    const cx = cam ? cam.tx : b.x, cz = cam ? cam.tz : b.z;
    for (const k of this.keepers) {
      const near = Math.hypot(k.x - cx, k.z - cz) < 400;
      if (near !== k.shown) { k.shown = near; B.visible?.(k.slot, near); }
      if (!near) continue;
      boatMatrix(k.x, k.y + Math.sin(g.time * 1.4 + k.x) * 0.01, k.z, k.heading, 0, 0, 1, this.m);
      B.transform(k.slot, this.m);
      if (night > 0.3) R.points.push(k.x + Math.cos(k.heading) * 0.35, k.y + 1.0, k.z + Math.sin(k.heading) * 0.35, 10, 0.25, 1, 0.8, 0.45, night, POINT_SOFT);
    }
    for (const n of this.paddlers) {
      if (!n.active || !n.pose) continue;
      n.rig.drive(n.pose, dt || 0);
      if (Math.hypot(n.pose.x - b.x, n.pose.z - b.z) < 120) n.rig.fx(R.points, POINT_SOFT);
      if (night > 0.2) {
        const lx = n.pose.x - Math.cos(n.pose.heading) * 1.3, lz = n.pose.z - Math.sin(n.pose.heading) * 1.3;
        R.points.push(lx, n.pose.y + 1.3, lz, 16, 0.7, 1, 0.8, 0.45, 0.85 * night, POINT_SOFT);
      }
      if (this.escort?.npc === n) {   // a green pennant over the boat you are looking after
        R.points.push(n.pose.x, n.pose.y + 3.2 + Math.sin(g.time * 3) * 0.15, n.pose.z, 12, 0.35, 0.4, 1, 0.55, 0.9, POINT_SOFT);
      }
    }
    // Speech: a line over the speaker's head that fades.
    for (const s of this.says) {
      const left = s.until - g.time;
      if (left <= 0) continue;
      const d = Math.hypot(s.x - cx, s.z - cz);
      if (d > 90) continue;
      R.labels.push(s.x, s.y, s.z, 15, 1, 0.97, 0.85, clamp(left, 0, 1));
      labels.push(s.text);
    }
  }
}
