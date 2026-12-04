// The coast past Saltmouth (0.5.0): two bays either side of the river's
// last spit, cliffs, coves, a beach, three islands, a hidden lagoon and two
// sea caves you can only paddle through at low water. Plus the tide and the
// swell. Pure and deterministic for a seed: it runs in the world worker and
// in node (tests/coast.test.js), and never touches the DOM.
//
// The frame: the sea fills the south-east corner, so the coast is laid out
// in "coast coordinates" from that corner: e is the distance inland (metres,
// along the diagonal, 0 at the corner) and y the distance along the coast
// (+y toward the north-east edge, the lighthouse's side of the river; -y
// toward the south edge, Saltmouth town's side). The world's edges are the
// lines |y| = e, so a point is inside the world when |y| <= e.
//
// How it hooks in: terrain.js calls coastHeight() for every grid cell in the
// coast zone before the river carves its channel, and marks the tidal cells
// (world.tidal: 0 none, 1 sea or shore the tide covers, 2 + k cave k's
// passage). waterAt() then reads the sea level from world.tide (metres,
// set each tick by game/tide.js; 0 when unset), so the boat sim, the walker
// and everything else see the tide without knowing about it.
import { fbm, smoothstep, lerp, clamp } from "./noise.js";
import { mulberry32 } from "./rng.js";

// A semi-diurnal tide: two highs and two lows a game day (12.42 game hours,
// about 12 real minutes), a metre either side of mean sea level.
export const TIDE = { amp: 1.0, period: 12.42, phase: 0.62 };
export const TIDE_MAX = TIDE.amp;
// A cave's roof stands this high above mean sea level, and a boat needs this
// much clearance under it: open when the tide is at or below CAVE_ROOF -
// CAVE_CLEAR (-0.35 m), about 37% of each tide.
export const CAVE_ROOF = 1.5, CAVE_CLEAR = 1.85;
export const CAVE_FLOOR = -2.8;
export const SHORE0 = 470;          // mean shoreline, metres inland from the corner
const R2 = Math.SQRT1_2;

// Sea level (m) at a time in game days (dayCount + clock).
export function tideLevel(days) {
  return TIDE.amp * Math.cos(((days * 24) / TIDE.period + TIDE.phase) * Math.PI * 2);
}
// Rising or falling, and game hours to the next low and high water.
export function tideState(days) {
  const cyc = (days * 24) / TIDE.period + TIDE.phase, f = ((cyc % 1) + 1) % 1;   // 0 high, 0.5 low
  const toLow = ((0.5 - f + 1) % 1) * TIDE.period, toHigh = ((1 - f) % 1) * TIDE.period;
  return { level: tideLevel(days), rising: f > 0.5, toLow, toHigh };
}
export const caveOpenAt = (tide) => CAVE_ROOF - tide >= CAVE_CLEAR;
// Game hours until a cave next opens (0 if open now).
export function hoursToOpen(days) {
  if (caveOpenAt(tideLevel(days))) return 0;
  for (let h = 0.05; h < TIDE.period; h += 0.05) if (caveOpenAt(tideLevel(days + h / 24))) return h;
  return TIDE.period;
}

export const toCoast = (size, x, z) => ({ y: (x - z) * R2, e: (2 * size - x - z) * R2 });
export const fromCoast = (size, y, e) => ({ x: size + (y - e) * R2, z: size - (y + e) * R2 });

// The places on the coast. Ids are saved in the journal: never rename one.
export const COAST_PLACES = [
  { id: "coast-strand", name: "Shell Strand", kind: "strand", blurb: "A long pale beach south of Saltmouth. At low water the sand runs out to the rocks." },
  { id: "coast-bramble", name: "Bramble Cove", kind: "cove", blurb: "A deep cove between cliffs, calm when the open sea is not. Flounder lie on the sand." },
  { id: "coast-gull", name: "Gull Rock", kind: "islet", blurb: "A stack of white-streaked rock in Saltmouth Bay. The gulls own it." },
  { id: "coast-skerry", name: "Tern Skerry", kind: "islet", blurb: "A low reef that barely clears high water. Terns nest on it in summer." },
  { id: "coast-seal", name: "Seal Isle", kind: "islet", blurb: "A long island of pines in Lantern Bay. Seals haul out on its rocks at low water." },
  { id: "coast-gate", name: "The Seal Gate", kind: "seacave", blurb: "A tunnel through the middle of Seal Isle. At low water a boat fits under its roof." },
  { id: "coast-needle", name: "The Needle's Eye", kind: "seacave", blurb: "A sea cave through the headland east of the light. It opens only at low water." },
  { id: "coast-kettle", name: "Kettle Cove", kind: "cove", blurb: "A round pool inside the cliffs, reached only through the Needle's Eye. Still as a kettle." },
];

// The coast's layout for a world (cheap: part of the skeleton). Everything
// is placed in coast coordinates with a little seeded jitter.
export function buildCoast(size, seed, cell) {
  const rnd = mulberry32(((Number(seed) || 1) * 7919 + 17) >>> 0);
  const j = (m) => (rnd() - 0.5) * 2 * m;
  const k = size / 3072;   // every preset is 3072 m today; keep proportions if that changes
  const at = (y, e) => ({ y: y * k, e: e * k });
  const coves = [{ id: "coast-bramble", ...at(-330 + j(10), 0), depth: 72 * k, w: 44 * k }];
  const heads = [{ ...at(300, 0), out: 42 * k, w: 58 * k }];
  const beaches = [{ id: "coast-strand", y0: (-250 + j(8)) * k, y1: (-140 + j(8)) * k }];
  const islands = [
    { id: "coast-gull", ...at(-232 + j(10), 335 + j(10)), ra: 27 * k, rb: 24 * k, h: 11 + j(1.5), rot: j(0.6) },
    { id: "coast-skerry", ...at(-176 + j(6), 262 + j(6)), ra: 15 * k, rb: 11 * k, h: 3.4, rot: j(0.8) },
    { id: "coast-seal", ...at(212 + j(6), 345 + j(6)), ra: 58 * k, rb: 25 * k, h: 14 + j(1.5), rot: j(0.15) },
  ];
  const lagoon = { id: "coast-kettle", ...at(300 + j(5), 505 + j(5)), R: 34 * k };
  const shoreAt = (y) => {
    let s = SHORE0 * k + 32 * k * fbm(y / (170 * k), 3.3, seed + 601, 3);
    for (const c of coves) s += c.depth * Math.exp(-(((y - c.y) / c.w) ** 2));
    for (const h of heads) s -= h.out * Math.exp(-(((y - h.y) / h.w) ** 2));
    return s;
  };
  const W = Math.max(9, cell * 2.3);   // cave width: at least two grid cells
  const seal = islands[2];
  const caves = [
    // Through the headland, from the open bay into Kettle Cove.
    { id: "coast-needle", y0: lagoon.y, e0: lagoon.e - lagoon.R * 0.5, y1: lagoon.y, e1: shoreAt(lagoon.y) - 20 * k, w: W },
    // Across the middle of Seal Isle, seaward side to landward side.
    { id: "coast-gate", y0: seal.y, e0: seal.e + seal.rb + 14 * k, y1: seal.y, e1: seal.e - seal.rb - 14 * k, w: W },
  ];
  for (const c of caves) {
    const a = fromCoast(size, c.y0, c.e0), b = fromCoast(size, c.y1, c.e1);
    Object.assign(c, { ax: a.x, az: a.z, bx: b.x, bz: b.z });
  }
  const coast = { size, seed, k, coves, heads, beaches, islands, lagoon, caves, shoreAt, zoneE: (SHORE0 + 32 + 72 + 260) * k };
  coast.places = placeCoast(coast);
  return coast;
}

// Where each coast place stands (x, z, level for its label).
function placeCoast(C) {
  const S = C.size, out = [];
  for (const def of COAST_PLACES) {
    let y, e, level = 0;
    const isl = C.islands.find((i) => i.id === def.id), cove = C.coves.find((c) => c.id === def.id), beach = C.beaches.find((b) => b.id === def.id), cave = C.caves.find((c) => c.id === def.id);
    if (isl) { y = isl.y; e = isl.e; level = isl.h; }
    else if (cove) { y = cove.y; e = C.shoreAt(cove.y) - cove.depth * 0.8; }
    else if (beach) { y = (beach.y0 + beach.y1) / 2; e = C.shoreAt(y) + 12 * C.k; level = 1.5; }
    else if (cave) { y = cave.y1; e = cave.e1 + 6 * C.k; level = 4; }
    else if (def.id === C.lagoon.id) { y = C.lagoon.y; e = C.lagoon.e; }
    else continue;
    const p = fromCoast(S, y, e);
    out.push({ ...def, x: p.x, z: p.z, level });
  }
  return out;
}
export const coastPlace = (world, id) => world.coast?.places.find((p) => p.id === id) || null;

// The peninsula the river runs out along: its half-width (m) at e.
const spitHalf = (C, e) => (60 + 0.18 * e / C.k) * C.k;
const gauss = (t) => Math.exp(-t * t);

// How cliffy the shore is at y: 0 a beach, 1 a cliff.
function cliffiness(C, y) {
  let c = smoothstep(-0.15, 0.35, fbm(y / (140 * C.k), 9.1, C.seed + 602, 2));
  for (const b of C.beaches) { const m = 18 * C.k; c *= 1 - smoothstep(b.y0 - m, b.y0 + m, y) * smoothstep(b.y1 + m, b.y1 - m, y); }
  for (const cv of C.coves) {
    c = Math.max(c, gauss((Math.abs(y - cv.y) - cv.w * 0.95) / (cv.w * 0.45)));   // cliff sides
    c *= 1 - gauss((y - cv.y) / (cv.w * 0.4));                                   // a sandy head
  }
  for (const h of C.heads) c = Math.max(c, gauss((y - h.y) / (h.w * 1.6)));
  return clamp(c, 0, 1);
}
const cliffTop = (C, y) => 13 + 7 * (fbm(y / (90 * C.k), 4.2, C.seed + 603, 2) * 0.5 + 0.5);

// The y-only parts of the coast for every diagonal (i - j) of an n x n grid
// of `cell` metres: terrain.js builds this once before its cell loop.
export function coastGrid(C, n, cell) {
  const m = 2 * n - 1, shore = new Float64Array(m), cliff = new Float64Array(m), top = new Float64Array(m);
  for (let q = 0; q < m; q++) {
    const y = (q - (n - 1)) * cell * R2;
    shore[q] = C.shoreAt(y); cliff[q] = cliffiness(C, y); top[q] = cliffTop(C, y);
  }
  return { n, cell, shore, cliff, top };
}

// The coast's ground at (x, z): `h` is the inland ground (terrain.js's base
// height), `d` the distance to the nearest river sample and `level`, `half`
// that sample's water level and half-width. Writes into `out` {h, reach,
// cave} (cave: 0, or 1 + the index of the cave cut here) and returns it.
// `reach` is how far the river raises low ground around it: 600 m inland,
// the spit's half-width on the coast, so the bays stay open.
export function coastHeight(C, x, z, h, d, out, level = Infinity, half = 0) {
  out.h = h; out.reach = 600; out.cave = 0;
  const S = C.size, y = (x - z) * R2, e = (2 * S - x - z) * R2;
  if (e > C.zoneE) return out;
  // The shore, its cliffs and their tops depend on y alone: on the grid
  // (coastGrid) they are looked up per diagonal, not worked out per cell.
  const G = C.grid, gi = G ? (x - z) / G.cell + G.n - 1 : -1;
  const exact = G && gi === Math.round(gi);
  const shore = exact ? G.shore[gi] : C.shoreAt(y), s = shore - e;          // > 0 out to sea
  const c = exact ? G.cliff[gi] : cliffiness(C, y);
  let p, w;
  if (s > 0) {
    p = Math.max(-16, lerp(-s * 0.035, -3.5 - s * 0.045, c));
    w = 1;
  } else {
    const q = -s, top = (exact ? G.top[gi] : cliffTop(C, y)) * Math.min(1, 0.4 + q / 30);
    p = lerp(q * 0.035, lerp(-3.5, top, smoothstep(0, 7 * C.k, q)) + q * 0.02, c);
    w = 1 - smoothstep(60 * C.k, 240 * C.k, q);
    h = Math.max(h, 4 + q * 0.05);   // never a hollow below the sea behind the coast
  }
  if (w <= 0) return out;
  // The spit: low ground either side of the river's last stretch, out to
  // the light, so Saltmouth and the light stand on land.
  const P = spitHalf(C, e);
  if (d < P * 1.5) p = Math.max(p, lerp(3, -9, smoothstep(P * 0.35, P * 1.5, d)) * smoothstep(95 * C.k, 130 * C.k, e) + (1 - smoothstep(95 * C.k, 130 * C.k, e)) * -9);
  // Where the river meets the sea terrain.js does not carve it (low ground
  // by sea-level water is left alone): keep its last channel open to the
  // sea at low water.
  if (level <= 0.7 && d < half + 1.5) p = Math.min(p, -3);
  // Islands: cliff-girt domes with a shelf of shallows round them.
  for (const I of C.islands) {
    const dy = y - I.y, de = e - I.e, reach = 2 * Math.max(I.ra, I.rb);
    if (dy > reach || dy < -reach || de > reach || de < -reach) continue;
    const cr = Math.cos(I.rot), sr = Math.sin(I.rot);
    const ua = (dy * cr - de * sr) / I.ra, ub = (dy * sr + de * cr) / I.rb, r0 = Math.hypot(ua, ub);
    if (r0 > 2) continue;
    const rho = r0 / (1 + 0.16 * fbm(Math.atan2(ub, ua) * 1.3 + I.y * 0.01, 2.2, C.seed + 604, 2));
    const isl = rho < 1 ? -2.5 + (I.h + 2.5) * smoothstep(1.0, 0.68, rho) + 1.2 * fbm(x / 9, z / 9, C.seed + 605, 2) * smoothstep(1, 0.5, rho)
      : lerp(-2.5, -9, smoothstep(1, 1.9, rho));
    p = Math.max(p, isl);
  }
  // Kettle Cove: a round pool inside a ring of cliffs.
  const L = C.lagoon, lr = Math.hypot(y - L.y, e - L.e);
  if (lr < L.R) { p = -0.6 - 3.2 * (1 - (lr / L.R) ** 2); w = 1; }
  else if (lr < L.R + 36 * C.k) {
    const ring = lr < L.R + 26 * C.k ? lerp(-0.6, 15, smoothstep(L.R, L.R + 7 * C.k, lr)) : lerp(15, -4, smoothstep(L.R + 26 * C.k, L.R + 36 * C.k, lr));
    p = Math.max(p, ring);
    w = Math.max(w, 1);
  }
  // The caves: a flat-floored cut through the rock (the roof is a mesh, see
  // game/tide.js). Rock it cuts through is the passage the tide gates.
  for (let i = 0; i < C.caves.length; i++) {
    const cv = C.caves[i], ex = cv.bx - cv.ax, ez = cv.bz - cv.az, l2 = ex * ex + ez * ez;
    const t = ((x - cv.ax) * ex + (z - cv.az) * ez) / l2;
    if (t < -0.05 || t > 1.05) continue;
    const dl = Math.hypot(x - cv.ax - ex * t, z - cv.az - ez * t);
    if (dl > cv.w / 2) continue;
    const before = lerp(h, p, w);
    if (before > -0.2) out.cave = i + 1;
    p = Math.min(p, CAVE_FLOOR); w = 1;
  }
  out.h = lerp(h, p, w);
  out.reach = lerp(600, P, w);
  if (out.cave) out.h = Math.min(out.h, CAVE_FLOOR);
  return out;
}

// Is (x, z) on the sea (or a tidal shore the sea covers now)? Off the grid
// is the open sea.
export function seaAt(world, x, z) {
  const { n, cell, tidal, heights } = world;
  const gx = x / cell, gz = z / cell;
  if (gx < 0 || gz < 0 || gx > n - 1 || gz > n - 1) return true;
  if (!tidal) return false;
  const c = Math.round(gz) * n + Math.round(gx);
  return tidal[c] > 0 && heights[c] < (world.tide || 0) && !(tidal[c] >= 2 && !caveOpenAt(world.tide || 0));
}

// Which cave's passage (x, z) is in, or null.
export function caveAt(world, x, z) {
  const { n, cell, tidal } = world;
  if (!tidal || !world.coast) return null;
  const i = clamp(Math.round(x / cell), 0, n - 1), j = clamp(Math.round(z / cell), 0, n - 1), t = tidal[j * n + i];
  return t >= 2 ? world.coast.caves[t - 2] || null : null;
}

// Named water on the coast at (x, z), or null (inland, or on land).
export function coastRegion(world, x, z) {
  const C = world.coast;
  if (!C) return null;
  const { y, e } = toCoast(C.size, x, z);
  if (e > C.shoreAt(y) + 40 * C.k && Math.hypot(y - C.lagoon.y, e - C.lagoon.e) > C.lagoon.R + 4) return null;
  const cv = caveAt(world, x, z);
  if (cv) return COAST_PLACES.find((p) => p.id === cv.id).name;
  if (Math.hypot(y - C.lagoon.y, e - C.lagoon.e) < C.lagoon.R + 4) return "Kettle Cove";
  for (const c of C.coves) if (Math.abs(y - c.y) < c.w * 1.1 && e > C.shoreAt(y) - c.depth * 0.9) return "Bramble Cove";
  if (e < 90 * C.k || Math.abs(y) > e - 20 * C.k) return "The Open Sea";
  if (Math.abs(y) < spitHalf(C, e) * 0.6) return null;   // the river's own mouth
  return y < 0 ? "Saltmouth Bay" : "Lantern Bay";
}

// The swell's height (m) and slope at (x, z) and time t (seconds): long
// waves rolling in from the open sea toward the shore, smaller in the bays,
// small in the coves, gone in Kettle Cove and behind the islands.
export function swellAmp(world, x, z) {
  const C = world.coast;
  if (!C) return 0;
  const { y, e } = toCoast(C.size, x, z);
  const s = C.shoreAt(y) - e;
  if (s < -20) return Math.hypot(y - C.lagoon.y, e - C.lagoon.e) < C.lagoon.R + 2 ? 0.02 : 0;
  let a = 0.12 + 0.3 * smoothstep(20, 260, s);
  for (const cv of C.coves) a *= 1 - 0.75 * gauss((y - cv.y) / (cv.w * 1.2)) * smoothstep(cv.depth * 0.1 - 40, cv.depth * 0.1 + 10, -s + cv.depth);
  for (const I of C.islands) {
    if (e <= I.e) continue;   // the lee is landward of an island
    a *= 1 - 0.7 * gauss((y - I.y) / (I.ra * 1.3)) * Math.exp(-(e - I.e) / 220);
  }
  return a;
}

export function swellAt(world, x, z, t, out = { h: 0, dx: 0, dz: 0 }) {
  const A = swellAmp(world, x, z);
  out.h = 0; out.dx = 0; out.dz = 0;
  if (A <= 0) return out;
  const C = world.coast, { y, e } = toCoast(C.size, x, z);
  const k1 = (Math.PI * 2) / 30, w1 = (Math.PI * 2) / 7.5, k2 = (Math.PI * 2) / 19, w2 = (Math.PI * 2) / 5.3;
  // Rolling toward the shore (growing e), and a smaller cross-swell.
  const ph1 = e * k1 - t * w1, ph2 = (e * 0.8 + y * 0.6) * k2 - t * w2;
  out.h = A * (Math.sin(ph1) + 0.35 * Math.sin(ph2));
  // d/de and d/dy, then to world x, z (de/dx = de/dz = -R2; dy/dx = R2, dy/dz = -R2).
  const he = A * (k1 * Math.cos(ph1) + 0.35 * 0.8 * k2 * Math.cos(ph2)), hy = A * 0.35 * 0.6 * k2 * Math.cos(ph2);
  out.dx = (-he + hy) * R2; out.dz = (-he - hy) * R2;
  return out;
}

// The nearest water a boat can float in (from the cell centres), within
// `range` metres, or null. For a boat the tide has left on the sand, and
// for old saves whose spot is now land.
export function nearestWet(world, x, z, range = 120, wetAt) {
  const { cell } = world;
  for (let r = 0; r <= range; r += cell) {
    let best = null, bd = Infinity;
    const steps = Math.max(8, Math.ceil((2 * Math.PI * r) / cell));
    for (let q = 0; q < (r ? steps : 1); q++) {
      const a = (q / steps) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (wetAt(px, pz)) { const dd = Math.hypot(px - x, pz - z); if (dd < bd) { bd = dd; best = { x: px, z: pz }; } }
    }
    if (best) return best;
  }
  return null;
}
