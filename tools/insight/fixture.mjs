// Synthetic play stats for tests and `report.mjs --demo`: a few hundred
// sessions of events in the relay's JSONL layout, and ghost boards whose
// paths follow the real courses of the seed. Deterministic (seeded).
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildSkeleton } from "../../web/src/world/terrain.js";
import { buildRapids } from "../../web/src/sim/rapids.js";
import { buildCourses } from "../../web/src/game/courses.js";
import { CAMPS } from "../../web/src/game/places.js";
import { encode } from "../../web/src/net/ghost.js";
import { mulberry32 } from "../../web/src/world/rng.js";
import { GAME_VERSION, slug, coarse, checkEvent } from "../../web/src/net/insight-schema.js";

const hex = (r, n) => Array.from({ length: n }, () => Math.floor(r() * 16).toString(16)).join("");
const uuid = (r) => `${hex(r, 8)}-${hex(r, 4)}-4${hex(r, 3)}-a${hex(r, 3)}-${hex(r, 12)}`;

export function syntheticEvents({ seed = 1, sessions = 240, start = Date.UTC(2026, 11, 1) } = {}) {
  const r = mulberry32(seed * 7919 + 3);
  const sk = buildSkeleton(seed, "small");
  const rapids = buildRapids(sk), courses = buildCourses(sk.rivers);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const installs = Array.from({ length: Math.ceil(sessions * 0.6) }, () => uuid(r));
  const seen = new Set(), firsts = new Set();
  const out = [];
  const features = ["fishing", "campfire", "portage", "lookout", "photo", "playboating", "slalom", "roll", "weather", "notice-board"];
  for (let i = 0; i < sessions; i++) {
    const install = pick(installs), session = hex(r, 12), at0 = start + Math.floor(r() * 6 * 86400_000);
    const head = { install, session, version: GAME_VERSION };
    const push = (e) => { const c = checkEvent(e); if (!c) throw new Error(`fixture made a bad event: ${JSON.stringify(e)}`); out.push({ at: at0 + c.t, ...head, ...c }); };
    const touch = r() < 0.35;
    push({ type: "session-start", t: 0, boat: pick(["raft", "raft", "kayak", "canoe", "dory"]), device: touch ? (r() < 0.7 ? "phone" : "tablet") : "desktop", touch, preset: touch ? "small" : pick(["small", "full"]), returning: seen.has(install) });
    seen.add(install);
    const dur = Math.floor(Math.exp(2.5 + r() * 5.5));   // ~12 s to ~50 min
    let t = 5000;
    const raceKeen = r();
    while (t < dur * 1000 - 5000) {
      t += Math.floor(20_000 + r() * 240_000);
      if (t >= dur * 1000) break;
      const roll = r();
      if (roll < 0.35 * raceKeen + 0.1) {
        const c = pick(courses);
        push({ type: "run-start", t, course: c.id });
        const ms = Math.floor(c.medals.gold * 1000 * (0.95 + r() * 0.7));
        if (r() < 0.65) {
          const s = ms / 1000;
          push({ type: "run-finish", t: t + ms, course: c.id, ms, medal: s <= c.medals.gold ? "gold" : s <= c.medals.silver ? "silver" : s <= c.medals.bronze ? "bronze" : "none", pb: r() < 0.4 });
        } else push({ type: "run-abandon", t: t + Math.floor(ms / 2), course: c.id, ms: Math.floor(ms / 2), gate: 1 + Math.floor(r() * (c.gates.length - 1)) });
        t += ms;
      } else if (roll < 0.75) {
        // Harder rapids tip more people out.
        const rp = rapids[Math.floor(Math.pow(r(), 0.6) * rapids.length)];
        if (r() < rp.cls / 6) push({ type: "capsize", t, rapid: slug(rp.name), cls: rp.cls, x: coarse(rp.x + (r() - 0.5) * 60), z: coarse(rp.z + (r() - 0.5) * 60) });
      } else {
        const f = pick(features), k = install + f;
        if (!firsts.has(k)) { firsts.add(k); push({ type: "first-use", t, feature: f }); }
      }
    }
    if (r() < 0.03) push({ type: "error", t: Math.min(t, dur * 1000), code: pick(["uncaught", "crash", "network"]), detail: "synthetic" });
    const reached = CAMPS.filter(() => r() < Math.min(0.9, dur / 1800));
    push({ type: "session-end", t: dur * 1000, dur, furthest: reached.length ? reached[reached.length - 1].id : "", places: reached.length, last: pick(["flat", "flat", "flat", "rapid", "race", "menu", "title", "map", "ashore", "swim"]) });
  }
  return out.sort((a, b) => a.at - b.at);
}

// Ghosts that run each course's gates (enough for the heatmap).
export function syntheticGhosts({ seed = 1, perCourse = 8 } = {}) {
  const r = mulberry32(seed * 104729 + 11);
  const courses = buildCourses(buildSkeleton(seed, "small").rivers);
  const boards = {};
  for (const c of courses) {
    boards[c.id] = Array.from({ length: perCourse }, (_, n) => {
      const S = c.river.samples, i0 = S.findIndex((p) => p.s >= c.gates[0].s), samples = [];
      const speed = c.length / (c.medals.gold * (1 + r() * 0.5));
      const off = (r() - 0.5) * 0.6;
      let t = 0;
      for (let i = Math.max(0, i0); i < S.length && S[i].s <= c.gates[c.gates.length - 1].s + 5; i += 2) {
        const p = S[i];
        samples.push({ t: Math.round(t), x: p.x - p.tz * p.width * off * 0.5, z: p.z + p.tx * p.width * off * 0.5, h: Math.atan2(p.tz, p.tx) });
        t += ((S[Math.min(S.length - 1, i + 2)].s - p.s) / speed) * 1000;
      }
      return { name: `Synthetic ${n + 1}`, ms: Math.round(t), at: Date.UTC(2026, 11, 1), ghost: encode(samples) };
    });
  }
  return boards;
}

export async function writeFixture(dir, opts = {}) {
  const events = syntheticEvents(opts);
  await mkdir(join(dir, "events"), { recursive: true });
  const byDay = new Map();
  for (const e of events) { const d = new Date(e.at).toISOString().slice(0, 10); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(JSON.stringify(e)); }
  for (const [d, lines] of byDay) await writeFile(join(dir, "events", `events-${d}.jsonl`), lines.join("\n") + "\n");
  await mkdir(join(dir, "ghosts"), { recursive: true });
  for (const [id, list] of Object.entries(syntheticGhosts(opts))) await writeFile(join(dir, "ghosts", `${id}.json`), JSON.stringify(list));
  return { events: events.length };
}
