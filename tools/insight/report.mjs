#!/usr/bin/env node
// Play-stats report: reads the relay's events (<data>/events/*.jsonl) and its
// ghost boards (<data>/ghosts/*.json) and writes ONE self-contained HTML file
// (no scripts from anywhere, no network).
//
//   node tools/insight/report.mjs --data ./data [--out insight.html] [--seed 1]
//   node tools/insight/report.mjs --demo [--out insight-demo.html]   # synthetic data
//
// See docs/insight.md.
import { readdir, readFile, writeFile, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { buildSkeleton } from "../../web/src/world/terrain.js";
import { buildRapids } from "../../web/src/sim/rapids.js";
import { COURSES } from "../../web/src/game/courses.js";
import { CAMPS, LANDMARKS } from "../../web/src/game/places.js";
import { decode } from "../../web/src/net/ghost.js";
import { checkEvent, slug } from "../../web/src/net/insight-schema.js";

// ------------------------------------------------------------------ input

export async function loadEvents(dataDir) {
  const dir = join(dataDir, "events");
  let files = [];
  try { files = (await readdir(dir)).filter((f) => /^events-.*\.jsonl$/.test(f)).sort(); } catch { return { events: [], bad: 0, files: 0 }; }
  const events = []; let bad = 0;
  for (const f of files) {
    const text = await readFile(join(dir, f), "utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let j; try { j = JSON.parse(line); } catch { bad++; continue; }
      const { at, install, session, version, ...e } = j || {};
      const c = checkEvent(e);
      if (!c || !Number.isFinite(at) || typeof session !== "string") { bad++; continue; }
      events.push({ at, install, session, version, ...c });
    }
  }
  return { events, bad, files: files.length };
}

// Ghost paths only (times and positions); names are not carried into the report.
export async function loadGhosts(dataDir) {
  const dir = join(dataDir, "ghosts");
  let files = [];
  try { files = (await readdir(dir)).filter((f) => /^[a-z0-9-]+\.json$/.test(f)); } catch { return []; }
  const out = [];
  for (const f of files) {
    let list; try { list = JSON.parse(await readFile(join(dir, f), "utf8")); } catch { continue; }
    if (!Array.isArray(list)) continue;
    for (const e of list) {
      try { out.push({ course: f.slice(0, -5), ms: e.ms, samples: decode(e.ghost) }); } catch { /* skip */ }
    }
  }
  return out;
}

// ------------------------------------------------------------------ numbers

const LEN_BUCKETS = [[0, 60, "< 1 min"], [60, 300, "1–5 min"], [300, 900, "5–15 min"], [900, 1800, "15–30 min"], [1800, 3600, "30–60 min"], [3600, Infinity, "1 h +"]];

export function summarize(events, ghosts = []) {
  const sessions = new Map();
  const S = (e) => { let s = sessions.get(e.session); if (!s) { s = { id: e.session, install: e.install, run: false, finish: false, medal: false, end: null, start: null }; sessions.set(e.session, s); } return s; };
  const count = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
  const quits = new Map(), furthest = new Map(), capsizeByRapid = new Map(), firstUse = new Map(), errors = new Map(), versions = new Map(), devices = new Map(), boats = new Map();
  const courses = new Map(), capsizes = [];
  const C = (id) => { let c = courses.get(id); if (!c) { c = { id, starts: 0, finishes: 0, abandons: 0, gold: 0, silver: 0, bronze: 0, none: 0, abandonGates: [] }; courses.set(id, c); } return c; };
  let t0 = Infinity, t1 = -Infinity;
  for (const e of events) {
    const s = S(e);
    t0 = Math.min(t0, e.at); t1 = Math.max(t1, e.at);
    switch (e.type) {
      case "session-start": s.start = e; count(versions, e.version); count(devices, e.device); count(boats, e.boat); break;
      case "session-end": s.end = e; count(quits, e.last); if (e.furthest) count(furthest, e.furthest); break;
      case "run-start": s.run = true; C(e.course).starts++; break;
      case "run-finish": s.run = true; s.finish = true; if (e.medal !== "none") s.medal = true; C(e.course).finishes++; C(e.course)[e.medal]++; break;
      case "run-abandon": C(e.course).abandons++; C(e.course).abandonGates.push(e.gate); break;
      case "capsize": count(capsizeByRapid, e.rapid || "(flat water)"); capsizes.push(e); break;
      case "first-use": count(firstUse, e.feature); break;
      case "error": count(errors, `${e.code}${e.detail ? `: ${e.detail}` : ""}`); break;
    }
  }
  const all = [...sessions.values()];
  const lengths = all.filter((s) => s.end).map((s) => s.end.dur);
  const hist = LEN_BUCKETS.map(([lo, hi, label]) => ({ label, n: lengths.filter((d) => d >= lo && d < hi).length }));
  const sorted = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  const median = lengths.length ? lengths.slice().sort((a, b) => a - b)[Math.floor(lengths.length / 2)] : 0;
  return {
    range: events.length ? [t0, t1] : null,
    events: events.length,
    sessions: all.length,
    installs: new Set(all.map((s) => s.install)).size,
    medianSecs: median,
    funnel: [
      { label: "Sessions", n: all.length },
      { label: "Started a race", n: all.filter((s) => s.run).length },
      { label: "Finished a race", n: all.filter((s) => s.finish).length },
      { label: "Won a medal", n: all.filter((s) => s.medal).length },
    ],
    quits: sorted(quits), furthest: sorted(furthest), capsizeByRapid: sorted(capsizeByRapid), firstUse: sorted(firstUse),
    errors: sorted(errors), versions: sorted(versions), devices: sorted(devices), boats: sorted(boats),
    hist, courses: [...courses.values()].sort((a, b) => b.starts - a.starts), capsizes,
    ghosts: ghosts.length, ghostPaths: ghosts,
  };
}

// ------------------------------------------------------------------ html

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const QUIT_LABEL = { boot: "Still loading", title: "Title card", menu: "Pause menu", map: "Map", journal: "Journal", camp: "Camp panel", players: "Players", panel: "Another panel", ashore: "Walking ashore", race: "Mid-race", rapid: "In a rapid", swim: "Swimming", flat: "Flat water" };
const fmtSecs = (s) => (s >= 3600 ? `${(s / 3600).toFixed(1)} h` : s >= 60 ? `${Math.round(s / 60)} min` : `${s} s`);
const fmtMs = (ms) => { const t = ms / 1000, m = Math.floor(t / 60); return m ? `${m}:${(t - m * 60).toFixed(1).padStart(4, "0")}` : `${t.toFixed(1)} s`; };

// A horizontal bar list: label, bar, value. One hue; the value is text.
function bars(rows, { label = (k) => k, empty = "Nothing yet." } = {}) {
  if (!rows.length) return `<p class="empty">${esc(empty)}</p>`;
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return `<div class="bars">${rows.map(([k, n]) => `<div class="bar-row" title="${esc(label(k))}: ${n}"><span class="bl">${esc(label(k))}</span><span class="bt"><i style="width:${(n / max * 100).toFixed(1)}%"></i></span><span class="bv">${n}</span></div>`).join("")}</div>`;
}

function funnel(steps) {
  const top = Math.max(1, steps[0].n);
  return `<div class="funnel">${steps.map((s, i) => {
    const pct = s.n / top * 100, prev = i ? steps[i - 1].n : s.n;
    const drop = i && prev ? ` <small>${Math.round(s.n / prev * 100)}% of the step before</small>` : "";
    return `<div class="f-row" title="${esc(s.label)}: ${s.n}"><span class="bl">${esc(s.label)}</span><span class="bt"><i style="width:${pct.toFixed(1)}%"></i></span><span class="bv">${s.n}${drop}</span></div>`;
  }).join("")}</div>`;
}

function histogram(h) {
  const max = Math.max(1, ...h.map((b) => b.n)), W = 360, H = 200, bw = W / h.length;
  const cols = h.map((b, i) => {
    const bh = b.n / max * (H - 40), x = i * bw + 6, y = H - 24 - bh;
    return `<g><title>${esc(b.label)}: ${b.n} sessions</title><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(bw - 12).toFixed(1)}" height="${Math.max(0, bh).toFixed(1)}" rx="4" class="mark"/><text x="${(x + (bw - 12) / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" class="val">${b.n}</text><text x="${(x + (bw - 12) / 2).toFixed(1)}" y="${H - 6}" class="axis">${esc(b.label)}</text></g>`;
  }).join("");
  return `<svg class="hist" viewBox="0 0 ${W} ${H}" role="img" aria-label="Session length histogram"><line x1="0" x2="${W}" y1="${H - 24}" y2="${H - 24}" class="base"/>${cols}</svg>`;
}

// Top-down map: river outlines from the same seed, ghost-path heat, capsizes.
export function riverMap(sum, { seed = 1, preset = "small" } = {}) {
  const w = buildSkeleton(seed, preset), size = w.size, V = 900, k = V / size;
  const P = (x, z) => `${(x * k).toFixed(1)},${(z * k).toFixed(1)}`;
  const rivers = w.rivers.map((r) => {
    const S = r.samples, step = Math.max(1, Math.floor(S.length / 400));
    const pts = []; for (let i = 0; i < S.length; i += step) pts.push(S[i]);
    // Outline: left bank out, right bank back.
    const left = pts.map((p) => P(p.x - p.tz * p.width / 2, p.z + p.tx * p.width / 2));
    const right = pts.map((p) => P(p.x + p.tz * p.width / 2, p.z - p.tx * p.width / 2)).reverse();
    return `<polyline points="${pts.map((p) => P(p.x, p.z)).join(" ")}" class="thalweg"/><polygon points="${[...left, ...right].join(" ")}" class="water"/>`;
  }).join("");
  const lk = w.lake, lake = Array.from({ length: 72 }, (_, i) => { const a = i / 72 * Math.PI * 2, R = lk.radiusAt(a); return P(lk.cx + Math.cos(a) * R, lk.cz + Math.sin(a) * R); }).join(" ");
  // Heat: ghost samples binned on a 60 x 60 grid, log-scaled.
  const N = 60, cell = size / N, grid = new Map();
  for (const g of sum.ghostPaths) for (const s of g.samples) {
    const i = Math.floor(s.x / cell), j = Math.floor(s.z / cell);
    if (i < 0 || j < 0 || i >= N || j >= N) continue;
    grid.set(i + j * N, (grid.get(i + j * N) || 0) + 1);
  }
  const hmax = Math.max(1, ...grid.values());
  const heat = [...grid.entries()].map(([key, n]) => {
    const i = key % N, j = Math.floor(key / N), f = Math.log1p(n) / Math.log1p(hmax);
    const step = f > 0.8 ? 4 : f > 0.6 ? 3 : f > 0.4 ? 2 : f > 0.2 ? 1 : 0;
    return `<rect x="${(i * cell * k).toFixed(1)}" y="${(j * cell * k).toFixed(1)}" width="${(cell * k).toFixed(1)}" height="${(cell * k).toFixed(1)}" class="h${step}"><title>${n} ghost samples</title></rect>`;
  }).join("");
  // Capsizes: one dot per coarse position, sized by count.
  const spots = new Map();
  for (const c of sum.capsizes) { const key = `${c.x},${c.z}`; const s = spots.get(key) || { x: c.x, z: c.z, n: 0, rapid: c.rapid }; s.n++; spots.set(key, s); }
  const cmax = Math.max(1, ...[...spots.values()].map((s) => s.n));
  const dots = [...spots.values()].map((s) => `<circle cx="${(s.x * k).toFixed(1)}" cy="${(s.z * k).toFixed(1)}" r="${(4 + 10 * Math.sqrt(s.n / cmax)).toFixed(1)}" class="capsize"><title>${s.n} capsize${s.n === 1 ? "" : "s"}${s.rapid ? ` near ${esc(s.rapid)}` : ""}</title></circle>`).join("");
  // Places: camps and landmarks on their rivers (the lake's at its centre).
  const at = (p) => {
    const r = w.rivers.find((x) => x.id === p.river);
    if (!r) return { x: lk.cx, z: lk.cz };
    const s = r.samples[Math.round(p.f * (r.samples.length - 1))];
    return { x: s.x, z: s.z };
  };
  const labels = CAMPS.map((c) => {
    const q = at(c), right = q.x * k > V - 160;   // labels near the right edge read leftwards
    return `<g class="place"><circle cx="${(q.x * k).toFixed(1)}" cy="${(q.z * k).toFixed(1)}" r="4"/><text x="${(q.x * k + (right ? -7 : 7)).toFixed(1)}" y="${(q.z * k + 4).toFixed(1)}"${right ? ' text-anchor="end"' : ""}>${esc(c.name)}</text></g>`;
  }).join("");
  return `<svg class="map" viewBox="0 0 ${V} ${V}" role="img" aria-label="Map of the rivers with ghost paths and capsizes"><rect width="${V}" height="${V}" class="land"/>${rivers}<polygon points="${lake}" class="water"/>${heat}${dots}${labels}</svg>`;
}

export function renderHtml(sum, opts = {}) {
  const rapids = buildRapids(buildSkeleton(opts.seed || 1, opts.preset || "small"));
  const rapidName = new Map(rapids.map((r) => [slug(r.name), r.name]));
  const placeName = new Map([...CAMPS, ...LANDMARKS].map((p) => [slug(p.id), p.name]));
  const courseName = new Map(COURSES.map((c) => [c.id, c.name]));
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const range = sum.range ? `${day(sum.range[0])} to ${day(sum.range[1])}` : "no events yet";
  const tile = (label, value) => `<div class="tile"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  const courseRows = sum.courses.map((c) => `<tr><td>${esc(courseName.get(c.id) || c.id)}</td><td>${c.starts}</td><td>${c.finishes}</td><td>${c.abandons}</td><td>${c.gold} / ${c.silver} / ${c.bronze}</td><td>${c.abandonGates.length ? `gate ${c.abandonGates.slice().sort((a, b) => a - b)[Math.floor(c.abandonGates.length / 2)]}` : "–"}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Forward Two play stats</title>
<style>
:root{color-scheme:light;--bg:#f6f4ef;--surface:#fff;--ink:#191919;--dim:#666;--line:#e3ded4;--mark:#257de0;--land:#e9e4d6;--water:#9cc3e6;--thal:#5d93c7;--h0:#fde3c8;--h1:#fbbf86;--h2:#f4914c;--h3:#e2662a;--h4:#b8431a;--caps:#ec4647}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;--bg:#111;--surface:#191919;--ink:#efefef;--dim:#9c9c9c;--line:#2c2c2c;--mark:#338ced;--land:#23241f;--water:#24486b;--thal:#3c6f9e;--h0:#5a2e12;--h1:#86421a;--h2:#b85a22;--h3:#e2772f;--h4:#ffae6b;--caps:#eb6263}}
:root[data-theme=dark]{color-scheme:dark;--bg:#111;--surface:#191919;--ink:#efefef;--dim:#9c9c9c;--line:#2c2c2c;--mark:#338ced;--land:#23241f;--water:#24486b;--thal:#3c6f9e;--h0:#5a2e12;--h1:#86421a;--h2:#b85a22;--h3:#e2772f;--h4:#ffae6b;--caps:#eb6263}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 48px}h1{margin:0 0 4px;font-size:26px}h2{font-size:17px;margin:0 0 10px}.sub{color:var(--dim);margin:0 0 20px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:16px}.card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px;min-width:0}.wide{grid-column:1/-1}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px}.tile{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:12px 14px}.tile span{display:block;color:var(--dim);font-size:13px}.tile b{font-size:24px;font-variant-numeric:tabular-nums}
.bar-row,.f-row{display:grid;grid-template-columns:minmax(90px,38%) 1fr auto;gap:10px;align-items:center;padding:3px 0}.bl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.bt{height:12px}.bt i{display:block;height:100%;background:var(--mark);border-radius:0 4px 4px 0;min-width:2px}.bv{font-variant-numeric:tabular-nums;text-align:right}.bv small{color:var(--dim);display:block;font-size:11px}
.bar-row:hover .bt i,.f-row:hover .bt i{filter:brightness(1.15)}
.empty{color:var(--dim)}svg{width:100%;height:auto;display:block}.hist .mark{fill:var(--mark)}.hist .val{fill:var(--ink);font-size:13px;text-anchor:middle}.hist .axis{fill:var(--dim);font-size:10px;text-anchor:middle}.hist .base{stroke:var(--line)}
.map .land{fill:var(--land)}.map .water{fill:var(--water)}.map .thalweg{fill:none;stroke:var(--water);stroke-width:7;stroke-linecap:round;stroke-linejoin:round}.map .h0{fill:var(--h0);opacity:.75}.map .h1{fill:var(--h1);opacity:.8}.map .h2{fill:var(--h2);opacity:.85}.map .h3{fill:var(--h3);opacity:.9}.map .h4{fill:var(--h4)}
.map .capsize{fill:var(--caps);fill-opacity:.55;stroke:var(--surface);stroke-width:2}.map .place circle{fill:var(--ink)}.map .place text{fill:var(--ink);font-size:13px;paint-order:stroke;stroke:var(--surface);stroke-width:3px}
.legend{display:flex;flex-wrap:wrap;gap:14px;color:var(--dim);font-size:13px;margin-top:8px}.legend i{display:inline-block;width:12px;height:12px;border-radius:3px;vertical-align:-2px;margin-right:5px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}th{color:var(--dim);font-weight:600;font-size:13px}.scroll{overflow-x:auto}
footer{color:var(--dim);font-size:13px;margin-top:24px}
</style></head><body><main>
<h1>Forward Two play stats</h1>
<p class="sub">${esc(range)} · ${sum.events} events · made ${esc(new Date(opts.now ?? Date.now()).toISOString().slice(0, 16).replace("T", " "))} UTC${opts.demo ? " · <b>synthetic demo data</b>" : ""}</p>
<div class="tiles">${tile("Sessions", sum.sessions)}${tile("Devices (installs)", sum.installs)}${tile("Median session", fmtSecs(sum.medianSecs))}${tile("Ghost runs on boards", sum.ghosts)}</div>
<div class="grid">
<section class="card"><h2>Funnel</h2>${funnel(sum.funnel)}</section>
<section class="card"><h2>Where sessions ended</h2>${bars(sum.quits, { label: (k) => QUIT_LABEL[k] || k })}</section>
<section class="card"><h2>Session length</h2>${histogram(sum.hist)}</section>
<section class="card"><h2>Capsizes by rapid</h2>${bars(sum.capsizeByRapid, { label: (k) => rapidName.get(k) || k })}</section>
<section class="card"><h2>Features tried (first use per device)</h2>${bars(sum.firstUse, { empty: "No first-use events yet." })}</section>
<section class="card"><h2>Furthest place reached</h2>${bars(sum.furthest, { label: (k) => placeName.get(k) || k })}</section>
<section class="card wide"><h2>Where people paddle</h2>${riverMap(sum, opts)}
<div class="legend"><span><i style="background:var(--water)"></i>River and lake</span><span><i style="background:var(--h2)"></i>Ghost paths (darker = more runs)</span><span><i style="background:var(--caps);border-radius:50%"></i>Capsize (bigger = more)</span></div></section>
<section class="card wide"><h2>Races</h2>${courseRows ? `<div class="scroll"><table><thead><tr><th>Course</th><th>Starts</th><th>Finishes</th><th>Abandons</th><th>Gold / silver / bronze</th><th>Median abandon</th></tr></thead><tbody>${courseRows}</tbody></table></div>` : `<p class="empty">No races yet.</p>`}</section>
<section class="card"><h2>Boats at session start</h2>${bars(sum.boats)}</section>
<section class="card"><h2>Devices</h2>${bars(sum.devices)}</section>
<section class="card"><h2>Versions</h2>${bars(sum.versions)}</section>
<section class="card"><h2>Errors</h2>${bars(sum.errors, { empty: "No errors reported." })}</section>
</div>
<footer>Anonymous play stats from the Forward Two relay: random install ids, no names, no addresses. Generated by tools/insight/report.mjs.</footer>
</main></body></html>
`;
}

// ------------------------------------------------------------------ cli

export async function report({ data, out, seed = 1, preset = "small", demo = false, now } = {}) {
  const { events, bad, files } = await loadEvents(data);
  const ghosts = await loadGhosts(data);
  const sum = summarize(events, ghosts);
  const html = renderHtml(sum, { seed, preset, demo, now });
  if (out) await writeFile(out, html);
  return { html, sum, bad, files };
}

function args(argv) {
  const o = { data: "./data", out: "insight.html", seed: 1, preset: "small", demo: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === "--data") { o.data = v; i++; } else if (a === "--out") { o.out = v; i++; } else if (a === "--seed") { o.seed = Number(v) || 1; i++; }
    else if (a === "--preset") { o.preset = v; i++; } else if (a === "--demo") o.demo = true;
    else { console.log("usage: node tools/insight/report.mjs [--data ./data] [--out insight.html] [--seed 1] [--demo]"); process.exit(a === "--help" || a === "-h" ? 0 : 2); }
  }
  return o;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const o = args(process.argv.slice(2));
  if (o.demo) {
    const { writeFixture } = await import("./fixture.mjs");
    o.data = await mkdtemp(join(tmpdir(), "f2-insight-demo-"));
    await writeFixture(o.data, { seed: o.seed });
  }
  const r = await report(o);
  console.log(`${o.out}: ${r.sum.events} events (${r.files} files, ${r.bad} bad lines skipped), ${r.sum.sessions} sessions, ${r.sum.ghosts} ghosts`);
}
