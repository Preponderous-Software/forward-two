// Where the footpaths go: portage trails round the big drops and lookout
// trails from camps up to high ground. Pure (world in, paths out), so the
// tests can check them without a page.
import { heightAt, waterAt } from "../world/terrain.js";

// Portages: carry round these rapids (by name, from sim/rapids.js).
export const PORTAGES = [
  { id: "falls", rapid: "The High Falls", name: "High Falls Portage", blurb: "A muddy track round the sixteen-metre drop. Slower than the falls, but you keep your teeth." },
  { id: "throat", rapid: "The Throat", name: "Throat Portage", blurb: "The long carry round the Class V. Paddlers who skip it have a story; paddlers who walk it have a boat." },
];

// Lookouts: a trail from a camp up to the highest ground near it, with a cairn on top.
export const LOOKOUT_NAMES = {
  tarn: "Cloud Crag", lodge: "Bright Knob", mill: "Miller's Hill", lookout: "Gorge Rim",
  ferry: "Ferryman's Bluff", fork: "Meadow Hill", dock: "Mirror Rise", town: "Salt Hill",
};
export const MAX_LOOKOUTS = 4, MIN_RISE = 20;

export const dry = (w, x, z) => x > 4 && z > 4 && x < w.size - 4 && z < w.size - 4 && Number.isNaN(waterAt(w, x, z));

// A polyline resampled every `step` metres.
export function resample(pts, step) {
  if (pts.length < 2) return pts.slice();
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az);
    let d = step - carry;
    while (d <= L) { const t = d / L; out.push([ax + (bx - ax) * t, az + (bz - az) * t]); d += step; }
    carry = L - (d - step);
  }
  const last = pts[pts.length - 1], tail = out[out.length - 1];
  if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > step * 0.3) out.push(last);
  return out;
}

// Moving-average smoothing that keeps the ends.
export function smooth(pts, k = 2) {
  return pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    let sx = 0, sz = 0, n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(pts.length - 1, i + k); j++) { sx += pts[j][0]; sz += pts[j][1]; n++; }
    return [sx / n, sz / n];
  });
}

export function pathLength(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }

// Distance from (x, z) to a polyline.
export function distToPath(pts, x, z) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < best) best = d;
  }
  return best;
}

// Keep trunks off a footpath. The forest is grown before the trails are laid
// (in the world worker), so the path bends round it instead: an inner point
// that stands in a trunk is pushed out of it, and a segment that brushes one
// gets a detour point beside the tree. The ends (bank landings, trailhead,
// summit) never move. `trees` is a featureIndex of {x, z, r}; `ok(x, z)`
// says whether a detour point may go there (dry ground).
export const TRAIL_CLEAR = 0.95;   // the strip's half-width (0.75 m) plus a little air
export function steerAroundTrees(path, trees, ok, clear = TRAIL_CLEAR) {
  if (!trees || path.length < 2) return path;
  const blocker = (x, z, extra) => {
    let best = null, bd = Infinity;
    for (const t of trees.near(x, z, extra + 3)) {
      const d = Math.hypot(t.x - x, t.z - z) - t.r - clear;
      if (d < 0 && d < bd) { bd = d; best = t; }
    }
    return best;
  };
  const away = (t, x, z, fx, fz) => {
    let ux = x - t.x, uz = z - t.z, L = Math.hypot(ux, uz);
    if (L < 1e-3) { ux = fx; uz = fz; L = Math.hypot(ux, uz) || 1; }
    const R = t.r + clear + 0.05;
    return [t.x + ux / L * R, t.z + uz / L * R];
  };
  let P = path.map((q) => [q[0], q[1]]);
  for (let pass = 0; pass < 3; pass++) {
    // Points standing in a trunk step out of it.
    for (let i = 1; i < P.length - 1; i++) {
      const t = blocker(P[i][0], P[i][1], 0);
      if (!t) continue;
      const [px, pz] = P[i - 1], [nx, nz] = P[i + 1];
      const q = away(t, P[i][0], P[i][1], -(nz - pz), nx - px);
      if (ok(q[0], q[1])) P[i] = q;
    }
    // Segments that pass a trunk get a detour point beside it.
    const out = [P[0]];
    let changed = false;
    for (let i = 1; i < P.length; i++) {
      const [ax, az] = P[i - 1], [bx, bz] = P[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      let worst = null, wd = Infinity, wt = 0;
      for (const t of trees.near((ax + bx) / 2, (az + bz) / 2, Math.sqrt(L2) / 2 + 3)) {
        const u = Math.max(0, Math.min(1, ((t.x - ax) * dx + (t.z - az) * dz) / L2));
        const d = Math.hypot(ax + dx * u - t.x, az + dz * u - t.z) - t.r - clear;
        if (d < 0 && d < wd && u > 0.02 && u < 0.98) { wd = d; worst = t; wt = u; }
      }
      if (worst) {
        const q = away(worst, ax + dx * wt, az + dz * wt, -dz, dx);
        if (ok(q[0], q[1])) { out.push(q); changed = true; }
      }
      out.push(P[i]);
    }
    P = out;
    if (!changed) break;
  }
  return P;
}

// A point on the bank beside river sample p, on side `side` (+1 river-right,
// -1 river-left), stepped out until the ground is dry.
function bankPoint(w, p, side, extra) {
  const nx = -p.tz * side, nz = p.tx * side;
  let off = p.width / 2 + extra, x = p.x + nx * off, z = p.z + nz * off;
  for (let k = 0; k < 40 && !dry(w, x, z); k++) { off += 1.5; x = p.x + nx * off; z = p.z + nz * off; }
  return { x, z, off, ok: dry(w, x, z) };
}

// The portage routes: for each named rapid, a take-out above it, a put-in
// below and a bankside trail between them on the easier side.
export function portageRoutes(world, rapids) {
  const out = [];
  for (const def of PORTAGES) {
    const r = rapids.find((q) => q.name === def.rapid);
    if (!r) continue;
    const river = world.rivers.find((q) => q.id === r.riverId) || world.rivers[r.river];
    if (!river) continue;
    const S = river.samples;
    const sTake = Math.max(S[0].s, r.s0 - 24), sPut = Math.min(S[S.length - 1].s, r.s1 + 26);
    const span = S.filter((p) => p.s >= sTake && p.s <= sPut);
    if (span.length < 3) continue;
    // The side with less climbing and fewer detours wins.
    let best = null;
    for (const side of [-1, 1]) {
      const pts = span.map((p) => bankPoint(world, p, side, 5));
      if (pts.some((q) => !q.ok)) continue;
      let climb = 0, detour = 0;
      for (let i = 1; i < pts.length; i++) climb += Math.abs(heightAt(world, pts[i].x, pts[i].z) - heightAt(world, pts[i - 1].x, pts[i - 1].z));
      for (const q of pts) detour += q.off;
      const cost = climb + detour * 0.05;
      if (!best || cost < best.cost) best = { side, pts, cost };
    }
    if (!best) continue;
    const path = resample(smooth(smooth(best.pts.map((q) => [q.x, q.z]), 3), 3), 4);
    // Smoothing can cut a corner into the water: step those points back out, away from the river.
    for (const q of path) {
      if (dry(world, q[0], q[1])) continue;
      let near = span[0], nd = Infinity;
      for (const p of span) { const d = Math.hypot(p.x - q[0], p.z - q[1]); if (d < nd) { nd = d; near = p; } }
      const ux = (q[0] - near.x) / (nd || 1), uz = (q[1] - near.z) / (nd || 1);
      for (let k = 0; k < 30 && !dry(world, q[0], q[1]); k++) { q[0] += ux; q[1] += uz; }
    }
    const end = (p, at) => {
      const bp = bankPoint(world, p, best.side, 2);
      const inset = Math.max(1.5, p.width * 0.25);   // the boat sits in the water near this bank
      return { s: p.s, x: at[0], z: at[1], bank: { x: bp.x, z: bp.z },
        boat: { x: p.x - p.tz * best.side * (p.width / 2 - inset), z: p.z + p.tx * best.side * (p.width / 2 - inset), heading: Math.atan2(p.tz, p.tx), level: p.level } };
    };
    out.push({ ...def, kind: "portage", river: river.id, riverIndex: world.rivers.indexOf(river), side: best.side, cls: r.cls,
      take: end(span[0], path[0]), put: end(span[span.length - 1], path[path.length - 1]), path, length: pathLength(path) });
  }
  return out;
}

// Lookouts: from each camp, the highest dry ground within a short walk that a
// straight-ish path reaches without crossing water. The best few camps get one.
export function lookoutRoutes(world, camps, max = MAX_LOOKOUTS) {
  const cands = [];
  for (const c of camps) {
    if (!c.P) continue;
    const [hx, hz] = c.P(-7, 10);   // trailhead: inland, past the boat rack
    if (!dry(world, hx, hz)) continue;
    const y0 = heightAt(world, hx, hz);
    let best = null;
    for (let r = 70; r <= 220; r += 10) for (let a = 0; a < 36; a++) {
      const ang = a / 36 * Math.PI * 2, x = hx + Math.cos(ang) * r, z = hz + Math.sin(ang) * r;
      if (!dry(world, x, z)) continue;
      const h = heightAt(world, x, z), score = h - r * 0.06;
      if (best && score <= best.score) continue;
      // No water on the way, and none right by the top.
      let wet = false;
      for (let t = 0; t <= 1 && !wet; t += 4 / r) if (!dry(world, hx + (x - hx) * t, hz + (z - hz) * t)) wet = true;
      for (let k = 0; k < 8 && !wet; k++) if (!dry(world, x + Math.cos(k) * 14, z + Math.sin(k) * 14)) wet = true;
      if (!wet) best = { x, z, h, r, score };
    }
    if (!best || best.h - y0 < MIN_RISE) continue;
    // A gentle S between trailhead and top, so it reads as a footpath.
    const dx = best.x - hx, dz = best.z - hz, L = Math.hypot(dx, dz), px = -dz / L, pz = dx / L, bend = Math.min(18, L * 0.12);
    const raw = [];
    for (let k = 0; k <= 24; k++) {
      const t = k / 24, o = Math.sin(t * Math.PI * 2) * bend * Math.sin(t * Math.PI);
      let x = hx + dx * t + px * o, z = hz + dz * t + pz * o;
      if (!dry(world, x, z)) { x = hx + dx * t; z = hz + dz * t; }
      raw.push([x, z]);
    }
    const path = resample(raw, 4);
    cands.push({ id: c.id, kind: "lookout", camp: c.id, campName: c.name, name: LOOKOUT_NAMES[c.id] || `${c.name} Hill`,
      blurb: `A cairn above ${c.name}. Add a stone and look out over the valley.`,
      head: { x: hx, z: hz, y: y0 }, summit: { x: best.x, z: best.z, y: best.h }, rise: best.h - y0, path, length: pathLength(path) });
  }
  return cands.sort((a, b) => b.rise - a.rise).slice(0, max).sort((a, b) => camps.findIndex((c) => c.id === a.id) - camps.findIndex((c) => c.id === b.id));
}

// The trail log saved in f2.save.v1 as `trails` (added in 0.3.0; optional).
export function normalizeTrails(raw) {
  const list = (v) => (Array.isArray(v) ? [...new Set(v.filter((s) => typeof s === "string" && s.length < 64))] : []);
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return { ...r, portaged: list(r.portaged), summits: list(r.summits), stones: list(r.stones), spotted: list(r.spotted) };
}
