// Play on the water: surfing the play waves below each rapid (tricks on the
// wave's surge, a combo that rewards chaining different tricks), the combat
// roll that can save a capsize before it becomes a swim, and the stamp a
// clean run through a named rapid earns. Pure: no DOM, no engine.
import { judgmentFor } from "./rapids.js";

// ---------------------------------------------------------------- play waves

export const SURGE = 1.0;          // seconds between the wave's surges (its beat)
export const DRAIN = 0.12;         // balance lost a second just sitting on the wave
export const ZONE = { along: 4.5, lateral: 0.38 };   // the foam pile you can catch
export const TRICKS = {
  left: { id: "spin-l", name: "Left spin", pts: 10 },
  right: { id: "spin-r", name: "Right spin", pts: 10 },
  back: { id: "ender", name: "Ender", pts: 20 },
  forward: { id: "blunt", name: "Blunt", pts: 15 },
};
export const FULL_SET_BONUS = 50;  // all four tricks in one chain
const JUDGE_MULT = { perfect: 1.5, good: 1, early: 0.7, late: 0.7 };
const BALANCE_GAIN = { perfect: 0.15, good: 0.08, early: 0.03, late: 0.03 };

export const comboMult = (combo) => Math.min(5, 1 + Math.max(0, combo - 1) * 0.5);

// One standing wave in the runout below every rapid (not below the falls):
// slower, friendlier water, out of the guide's way.
export function buildPlayWaves(world, rapids) {
  const out = [];
  for (const r of rapids) {
    if (r.falls) continue;
    const S = world.rivers[r.river]?.samples;
    if (!S) continue;
    // Only at the foot of a whitewater stretch (not between two rapids):
    // the first calm water 16-90 m below it, clear of the next rapid's guide.
    if (rapids.some((o) => o !== r && o.river === r.river && o.s0 > r.s1 && o.s0 < r.s1 + 40)) continue;
    const p = S.find((q) => q.s >= r.s1 + 16 && q.s <= r.s1 + 90 && q.cls < 2 &&
      !rapids.some((o) => o.river === r.river && q.s >= o.s0 - 14 && q.s <= o.s1 + 8));
    if (!p) continue;
    out.push({ id: `${world.rivers[r.river].id}:${r.name}`, name: `${r.name} Wave`, rapid: r.name, river: r.river, s: p.s, x: p.x, z: p.z, y: p.level, tx: p.tx, tz: p.tz, width: p.width });
  }
  return out;
}

// Is (x, z) on the wave's foam pile? Along the river and across it.
export function waveOffset(w, x, z) {
  const dx = x - w.x, dz = z - w.z;
  return { along: dx * w.tx + dz * w.tz, lat: dx * -w.tz + dz * w.tx };
}
export function inWaveZone(w, x, z, k = 1) {
  const o = waveOffset(w, x, z);
  return Math.abs(o.along) <= ZONE.along * k && Math.abs(o.lat) <= w.width * ZONE.lateral * k;
}

// A ride on one wave. press() a stroke to throw a trick on the surge;
// update() drains balance, and the ride ends ("flushed") when it runs out.
export class Surf {
  constructor(wave, now) {
    this.wave = wave; this.t0 = now + 0.5; this.start = now;
    this.balance = 1; this.score = 0; this.combo = 0; this.bestCombo = 0; this.tricks = 0;
    this.lastSurge = -9; this.lastTrick = null; this.chain = new Set(); this.busyUntil = now;
    this.lastHit = now; this.flushed = false;
  }

  // 0 just after a surge → 1 at the next one.
  phase(now) { return (((now - this.t0) / SURGE) % 1 + 1) % 1; }

  press(kind, now) {
    const T = TRICKS[kind];
    if (!T || this.flushed) return null;
    if (now < this.busyUntil) return { result: "busy" };
    const n = Math.round((now - this.t0) / SURGE), dt = now - (this.t0 + n * SURGE);
    const j = judgmentFor(dt, 1.2);
    if (j === "miss" || n === this.lastSurge) {
      this.balance = Math.max(0, this.balance - 0.25);
      this.combo = 0; this.chain.clear(); this.lastTrick = null;
      return { result: "sloppy", judgment: "miss", dt };
    }
    this.combo = this.lastSurge >= n - 2 ? this.combo + 1 : 1;
    if (this.combo === 1) this.chain.clear();
    const repeat = this.lastTrick === T.id;
    let pts = Math.round(T.pts * JUDGE_MULT[j] * (repeat ? 0.5 : 1) * comboMult(this.combo));
    this.chain.add(T.id);
    let bonus = 0;
    if (this.chain.size === 4 && !this.chain.paid) { bonus = FULL_SET_BONUS; this.chain.paid = true; }
    pts += bonus;
    this.score += pts; this.tricks++;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.balance = Math.min(1, this.balance + BALANCE_GAIN[j]);
    this.lastSurge = n; this.lastTrick = T.id; this.busyUntil = now + SURGE * 0.6; this.lastHit = now;
    return { result: "trick", trick: T, judgment: j, points: pts, combo: this.combo, repeat, bonus, dt };
  }

  update(now, dt) {
    if (this.flushed) return null;
    this.balance = Math.max(0, this.balance - DRAIN * dt);
    // A chain needs a trick at least every other surge.
    if (this.combo && now - this.lastHit > SURGE * 2.5) { this.combo = 0; this.chain.clear(); }
    if (this.balance <= 0) { this.flushed = true; return "flushed"; }
    return null;
  }
}

// ---------------------------------------------------------------- combat roll

export const ROLL_SETUP = 1.0;     // seconds from the capsize to the hip snap
export const ROLL_WINDOW = { kayak: 0.24, canoe: 0.18, dory: 0.15, raft: 0.15 };
export const ROLL_COOLDOWN = 4;    // a second capsize this soon after a roll is a swim

export class Roll {
  constructor(kind, now) {
    this.kind = kind; this.t0 = now; this.at = now + ROLL_SETUP;
    this.win = ROLL_WINDOW[kind] ?? 0.15; this.done = null;
  }
  // The ring: 0 at the capsize, 1 when it closes on the hip snap.
  progress(now) { return Math.min(1.2, (now - this.t0) / ROLL_SETUP); }
  press(now) {
    if (this.done) return null;
    const dt = now - this.at, a = Math.abs(dt);
    const judgment = a <= this.win * 0.4 ? "perfect" : a <= this.win ? "good" : dt < 0 ? "early" : "late";
    const ok = judgment === "perfect" || judgment === "good";
    this.done = ok ? "up" : "fail";
    return { ok, judgment, dt };
  }
  update(now) {
    if (!this.done && now > this.at + this.win) { this.done = "fail"; return "fail"; }
    return null;
  }
}

// ---------------------------------------------------------------- rapid stamps

export const GRADES = ["S", "A", "B", "C", "D"];
export const GRADE_WORD = { S: "Spotless", A: "Clean", B: "Ran it", C: "Rough", D: "Swam it" };
export const betterGrade = (a, b) => (!a ? b : !b ? a : GRADES.indexOf(a) <= GRADES.indexOf(b) ? a : b);

// The stamp for one run through a rapid, from the guide's stats and what
// happened to the boat. null when the guide called nothing.
export function rapidGrade(stats, extra = {}) {
  const p = stats.perfect || 0, g = stats.good || 0, m = stats.miss || 0, d = stats.drive || 0, x = stats.dropped || 0;
  if (!(p + g + m)) return null;
  if ((extra.flips || 0) > 0) return { grade: "D", acc: 0 };
  const acc = (p + 0.75 * g + 0.5 * d) / Math.max(1, p + g + m + 0.5 * (d + x));
  let grade = acc >= 0.9 && !m && !x ? "S" : acc >= 0.75 && !m ? "A" : acc >= 0.5 && m <= 2 ? "B" : "C";
  if ((extra.rolls || 0) > 0 && (grade === "S" || grade === "A")) grade = "B";
  return { grade, acc };
}
