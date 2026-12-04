// The coast past Saltmouth (0.5.0): generation, the tide, the caves, the
// swell. Pure world code, so it runs straight in node.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateWorld, heightAt, waterAt, buildSkeleton, PRESETS } from "../web/src/world/terrain.js";
import { TIDE, tideLevel, tideState, caveOpenAt, hoursToOpen, fromCoast, toCoast, coastRegion, seaAt, caveAt, swellAmp, swellAt, nearestWet, COAST_PLACES, CAVE_ROOF, CAVE_CLEAR } from "../web/src/world/coast.js";
import { makeBoat, stepBoat, stroke } from "../web/src/sim/boat.js";

const tiny = generateWorld(1, "tiny");
const small = generateWorld(1, "small");
const worlds = { tiny, small };

const wet = (w, x, z) => { const l = waterAt(w, x, z); return !Number.isNaN(l) && heightAt(w, x, z) < l - 0.15; };
const cellWet = (w, i, j) => { const l = waterAt(w, i * w.cell, j * w.cell); return !Number.isNaN(l) && w.heights[j * w.n + i] < l - 0.15; };

// Flood fill over wet cells (4-neighbours) from (x, z); returns a set of cell indices.
function flood(w, x, z) {
  const { n, cell } = w, seen = new Uint8Array(n * n), q = [];
  const i0 = Math.round(x / cell), j0 = Math.round(z / cell);
  if (!cellWet(w, i0, j0)) return seen;
  seen[j0 * n + i0] = 1; q.push(i0, j0);
  for (let h = 0; h < q.length; h += 2) {
    const i = q[h], j = q[h + 1];
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= n || b >= n || seen[b * n + a] || !cellWet(w, a, b)) continue;
      seen[b * n + a] = 1; q.push(a, b);
    }
  }
  return seen;
}
const reached = (w, seen, x, z) => !!seen[Math.round(z / w.cell) * w.n + Math.round(x / w.cell)];
const withTide = (w, t, fn) => { const old = w.tide; w.tide = t; try { return fn(); } finally { w.tide = old; } };
const place = (w, id) => w.coast.places.find((p) => p.id === id);
const offshore = (w) => fromCoast(w.size, 0, 60);   // open sea off the river's mouth

test("the tide rises and falls a metre either side of mean sea level, twice a game day", () => {
  let lo = Infinity, hi = -Infinity;
  for (let h = 0; h < 48; h += 0.05) { const t = tideLevel(h / 24); lo = Math.min(lo, t); hi = Math.max(hi, t); }
  assert.ok(Math.abs(hi - TIDE.amp) < 0.01 && Math.abs(lo + TIDE.amp) < 0.01, `range ${lo}..${hi}`);
  assert.ok(Math.abs(tideLevel(1.3) - tideLevel(1.3 + TIDE.period / 24)) < 1e-9, "periodic");
  const s = tideState(0.4);
  assert.ok(s.toLow >= 0 && s.toLow < TIDE.period && s.toHigh >= 0 && s.toHigh < TIDE.period);
  assert.ok(Math.abs(tideLevel(0.4 + s.toLow / 24) + TIDE.amp) < 0.01, "toLow lands on low water");
  assert.equal(s.rising, tideLevel(0.4 + 0.01 / 24) > tideLevel(0.4));
});

test("caves open only near low water, and say when they next open", () => {
  assert.ok(caveOpenAt(-TIDE.amp) && !caveOpenAt(0) && !caveOpenAt(TIDE.amp));
  assert.ok(CAVE_ROOF - -TIDE.amp >= CAVE_CLEAR);
  let open = 0;
  for (let h = 0; h < TIDE.period; h += 0.01) if (caveOpenAt(tideLevel(h / 24))) open++;
  const frac = open / (TIDE.period / 0.01);
  assert.ok(frac > 0.25 && frac < 0.5, `open ${Math.round(frac * 100)}% of the tide`);
  for (const d of [0, 0.2, 0.37, 0.9]) {
    const wait = hoursToOpen(d);
    assert.ok(caveOpenAt(tideLevel(d + wait / 24)), `open after ${wait} h`);
    if (wait > 0.1) assert.ok(!caveOpenAt(tideLevel(d + (wait - 0.1) / 24)));
  }
});

test("coast generation is deterministic for a seed, and differs a little between seeds", () => {
  const again = generateWorld(1, "tiny");
  assert.deepEqual(again.tidal, tiny.tidal);
  assert.deepEqual(again.heights, tiny.heights);
  assert.deepEqual(again.coast.places.map((p) => [p.id, p.x, p.z]), tiny.coast.places.map((p) => [p.id, p.x, p.z]));
  const other = buildSkeleton(7, "tiny");
  assert.notDeepEqual(other.coast.places.map((p) => [p.x, p.z]), tiny.coast.places.map((p) => [p.x, p.z]));
  assert.deepEqual(other.coast.places.map((p) => p.id), COAST_PLACES.map((p) => p.id));
});

test("coast coordinates round-trip, and every coast place is inside the world", () => {
  for (const [y, e] of [[0, 0], [-120, 300], [250, 480]]) {
    const p = fromCoast(3072, y, e), c = toCoast(3072, p.x, p.z);
    assert.ok(Math.abs(c.y - y) < 1e-6 && Math.abs(c.e - e) < 1e-6);
  }
  for (const seed of [1, 2, 7, 12345]) {
    const sk = buildSkeleton(seed, "tiny");
    for (const p of sk.coast.places) assert.ok(p.x > 40 && p.z > 40 && p.x < sk.size - 40 && p.z < sk.size - 40, `${seed} ${p.id} at ${p.x | 0},${p.z | 0}`);
  }
});

for (const [name, w] of Object.entries(worlds)) {
  test(`islands are land at every tide, with water all round (${name})`, () => {
    for (const I of w.coast.islands) {
      // Off the middle (the Seal Gate runs through Seal Isle's).
      const c = fromCoast(w.size, I.y + I.ra * 0.45 * Math.cos(I.rot), I.e - I.ra * 0.45 * Math.sin(I.rot));
      for (const t of [-1, 0, 1]) withTide(w, t, () => {
        assert.ok(Number.isNaN(waterAt(w, c.x, c.z)), `${I.id} centre is water at tide ${t}`);
        assert.ok(heightAt(w, c.x, c.z) > t + 0.6, `${I.id} is awash at tide ${t}`);
      });
      // Water on every side at mean tide, a little way off the rocks.
      let around = 0;
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
        // A point 1.7 radii out on the island's own ellipse, back in coast coordinates.
        const ua = Math.cos(a) * 1.7 * I.ra + Math.cos(a) * w.cell, ub = Math.sin(a) * 1.7 * I.rb + Math.sin(a) * w.cell;
        const cr = Math.cos(I.rot), sr = Math.sin(I.rot), p = fromCoast(w.size, I.y + ua * cr + ub * sr, I.e - ua * sr + ub * cr);
        if (wet(w, p.x, p.z)) around++;
      }
      assert.ok(around >= 7, `${I.id}: only ${around} of 8 sides are open water`);
    }
  });

  test(`the river's mouth reaches the open sea at every tide (${name})`, () => {
    const S = w.rivers[0].samples, sea = offshore(w);
    for (const t of [-1, 0, 1]) withTide(w, t, () => {
      for (const f of [0.93, 0.96, 0.99]) {
        const p = S[Math.round(f * (S.length - 1))];
        const seen = flood(w, p.x, p.z);
        assert.ok(reached(w, seen, sea.x, sea.z), `tide ${t}: no way to sea from f ${f}`);
        // And both bays and every island's waters, from the river.
        for (const id of ["coast-bramble", "coast-gull", "coast-seal", "coast-skerry"]) {
          const q = place(w, id), I = w.coast.islands.find((i) => i.id === id);
          const at = I ? fromCoast(w.size, I.y, I.e - Math.max(I.ra, I.rb) * 1.9 - w.cell) : q;
          assert.ok(reached(w, seen, at.x, at.z), `tide ${t}: can't paddle to ${id} from f ${f}`);
        }
      }
    });
  });

  test(`Kettle Cove is reached only through the Needle's Eye, at low water (${name})`, () => {
    const L = place(w, "coast-kettle"), sea = offshore(w);
    for (const t of [-1, -0.6]) withTide(w, t, () => assert.ok(reached(w, flood(w, sea.x, sea.z), L.x, L.z), `closed at tide ${t}`));
    for (const t of [-0.2, 0, 0.5, 1]) withTide(w, t, () => assert.ok(!reached(w, flood(w, sea.x, sea.z), L.x, L.z), `open at tide ${t}`));
    // The passage is a cave cell all the way through the rock.
    const cv = w.coast.caves.find((c) => c.id === "coast-needle");
    let cells = 0;
    for (let t = 0; t <= 1; t += 0.02) { const x = cv.ax + (cv.bx - cv.ax) * t, z = cv.az + (cv.bz - cv.az) * t; if (caveAt(w, x, z)?.id === "coast-needle") cells++; }
    assert.ok(cells >= 3, `only ${cells} cave samples along the Needle`);
  });

  test(`the Seal Gate is a passage at low water and rock at high (${name})`, () => {
    const cv = w.coast.caves.find((c) => c.id === "coast-gate");
    const mid = { x: (cv.ax + cv.bx) / 2, z: (cv.az + cv.bz) / 2 };
    assert.equal(caveAt(w, mid.x, mid.z)?.id, "coast-gate");
    withTide(w, -1, () => {
      assert.ok(wet(w, mid.x, mid.z));
      const seen = flood(w, cv.ax, cv.az);
      assert.ok(reached(w, seen, cv.bx, cv.bz) && reached(w, seen, mid.x, mid.z));
    });
    withTide(w, 1, () => assert.ok(Number.isNaN(waterAt(w, mid.x, mid.z))));
  });
}

test("a boat paddles through the Needle's Eye at low water and is stopped at high water (small world)", () => {
  const w = small, cv = w.coast.caves.find((c) => c.id === "coast-needle");
  const run = (tide) => withTide(w, tide, () => {
    // From the sea end, bow toward Kettle Cove.
    const hd = Math.atan2(cv.az - cv.bz, cv.ax - cv.bx);
    const b = makeBoat("kayak", cv.bx, cv.bz, hd);
    b.y = waterAt(w, b.x, b.z);
    let best = Infinity;
    for (let s = 0; s < 60 * 30; s++) {
      if (s % 30 === 0) stroke(b, "forward", 1, s / 60);
      b.heading = hd; stepBoat(w, b, 1 / 60);
      best = Math.min(best, Math.hypot(b.x - cv.ax, b.z - cv.az));
    }
    return best;   // how close it got to Kettle Cove's end of the cave
  });
  assert.ok(run(-1) < 10, "did not get through at low water");
  assert.ok(run(1) > 30, "got through at high water");
});

test("the sea is named: bays, coves, caves and the open sea; inland is not", () => {
  const w = small;
  assert.equal(coastRegion(w, place(w, "coast-kettle").x, place(w, "coast-kettle").z), "Kettle Cove");
  assert.equal(coastRegion(w, place(w, "coast-bramble").x, place(w, "coast-bramble").z), "Bramble Cove");
  const seal = w.coast.islands.find((i) => i.id === "coast-seal"), off = fromCoast(w.size, seal.y, seal.e - 60);
  assert.equal(coastRegion(w, off.x, off.z), "Lantern Bay");
  const gull = w.coast.islands.find((i) => i.id === "coast-gull"), off2 = fromCoast(w.size, gull.y, gull.e - 50);
  assert.equal(coastRegion(w, off2.x, off2.z), "Saltmouth Bay");
  const cv = w.coast.caves[0];
  assert.equal(coastRegion(w, (cv.ax + cv.bx) / 2, (cv.az + cv.bz) / 2), "The Needle's Eye");
  assert.equal(coastRegion(w, offshore(w).x, offshore(w).z), "The Open Sea");
  assert.equal(coastRegion(w, w.size * 0.4, w.size * 0.4), null);
  assert.ok(seaAt(w, off.x, off.z) && !seaAt(w, w.size * 0.4, w.size * 0.4));
});

test("the swell is biggest offshore, smaller in the coves and the islands' lee, nothing inland", () => {
  const w = small, sea = offshore(w);
  const open = swellAmp(w, sea.x, sea.z), kettle = place(w, "coast-kettle"), cove = place(w, "coast-bramble");
  assert.ok(open > 0.3, `open sea ${open}`);
  assert.ok(swellAmp(w, kettle.x, kettle.z) < 0.05);
  assert.ok(swellAmp(w, cove.x, cove.z) < open * 0.5, `cove ${swellAmp(w, cove.x, cove.z)}`);
  const seal = w.coast.islands.find((i) => i.id === "coast-seal");
  const lee = fromCoast(w.size, seal.y, seal.e + seal.rb + 25), weather = fromCoast(w.size, seal.y, seal.e - seal.rb - 25);
  assert.ok(swellAmp(w, lee.x, lee.z) < swellAmp(w, weather.x, weather.z) * 0.6);
  assert.equal(swellAmp(w, w.size * 0.4, w.size * 0.4), 0);
  // Heights stay within the amplitude and the waves move.
  const a = swellAt(w, sea.x, sea.z, 0).h, b = swellAt(w, sea.x, sea.z, 2).h;
  assert.notEqual(a, b);
  for (let t = 0; t < 20; t += 0.7) assert.ok(Math.abs(swellAt(w, sea.x, sea.z, t).h) <= open * 1.36);
});

test("a boat rides the swell at sea, and lies flat on the river", () => {
  const w = small, sea = offshore(w);
  withTide(w, 0, () => {
    const b = makeBoat("raft", sea.x, sea.z, 0);
    w.seaT = 0; b.y = 0;
    let lo = Infinity, hi = -Infinity, pitch = 0;
    for (let s = 0; s < 600; s++) { w.seaT = s / 60; stepBoat(w, b, 1 / 60); if (s > 60) { lo = Math.min(lo, b.y); hi = Math.max(hi, b.y); pitch = Math.max(pitch, Math.abs(b.pitch)); } }
    assert.ok(hi - lo > 0.3, `heave ${hi - lo}`);
    assert.ok(pitch > 0.02 && pitch < 0.3, `pitch ${pitch}`);
  });
  delete w.seaT;
});

test("nearestWet finds water near a stranded boat", () => {
  const w = small, I = w.coast.islands.find((i) => i.id === "coast-gull"), c = fromCoast(w.size, I.y, I.e);
  const p = nearestWet(w, c.x, c.z, 150, (x, z) => wet(w, x, z));
  assert.ok(p && wet(w, p.x, p.z));
  assert.ok(Math.hypot(p.x - c.x, p.z - c.z) < Math.max(I.ra, I.rb) * 1.6 + 2 * w.cell);
  assert.equal(nearestWet(w, w.size * 0.3, w.size * 0.3, 20, (x, z) => wet(w, x, z)), null);
});

test("presets: every world size builds a coast with all its places", () => {
  for (const preset of Object.keys(PRESETS)) {
    const sk = buildSkeleton(1, preset);
    assert.equal(sk.coast.places.length, COAST_PLACES.length, preset);
    assert.equal(sk.coast.caves.length, 2);
  }
});

test("at mean sea level the old rules hold: sea cells are at 0 and land is dry", () => {
  const w = tiny;
  let sea = 0;
  for (let c = 0; c < w.n * w.n; c++) {
    if (!w.tidal[c]) continue;
    const x = (c % w.n) * w.cell, z = Math.floor(c / w.n) * w.cell, l = waterAt(w, x, z);
    if (w.tidal[c] === 1 && w.water[c] === 0) { assert.equal(l, 0); sea++; }
    if (Number.isNaN(w.water[c]) && w.tidal[c] === 1) assert.ok(Number.isNaN(l));
  }
  assert.ok(sea > 500, `${sea} sea cells`);
});
