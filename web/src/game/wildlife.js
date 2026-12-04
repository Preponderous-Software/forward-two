// Wildlife: deer on the banks, herons in the shallows, otters in the calm
// water and eagles over the high ground. Simple meshes, placed by the river's
// character, that notice the player: deer bolt, herons lift off and flap
// downriver, otters dive, eagles circle. The first sighting of each kind goes
// in the field guide (trails.js).
import { MeshBuilder } from "../render/meshes.js";
import { boatMatrix } from "../render/boats.js";
import { heightAt, waterAt } from "../world/terrain.js";
import { clamp, lerp } from "../world/noise.js";
import { mulberry32 } from "../world/rng.js";

export const ANIMALS = {
  deer: { name: "Red Deer", blurb: "Grazes the river meadows at the forest's edge. Bolts if you come too close.", spot: 45, icon: "deer" },
  heron: { name: "Grey Heron", blurb: "Stands in the shallows like a post, then lifts off on slow grey wings.", spot: 40, icon: "heron" },
  otter: { name: "River Otter", blurb: "Plays in the calm stretches. Gone in a ripple the moment it sees you.", spot: 30, icon: "otter" },
  eagle: { name: "Golden Eagle", blurb: "Circles the crags above the gorge and the falls. Look up.", spot: 130, icon: "eagle" },
};
export const ANIMAL_KINDS = Object.keys(ANIMALS);

// Where the animals live. Pure: world + seed in, a list of {kind, x, z, ...} out.
export function placeWildlife(world, seed = 1) {
  const rnd = mulberry32((seed | 0) * 977 + 31);
  const out = [];
  const dry = (x, z) => x > 4 && z > 4 && x < world.size - 4 && z < world.size - 4 && Number.isNaN(waterAt(world, x, z));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const all = world.rivers.flatMap((r) => r.samples.map((p) => ({ p, r })));
  const calm = all.filter(({ p }) => p.cls <= 1 && p.width > 6 && p.width < 40 && !(world.lake?.inside?.(p.x, p.z)));
  const near = (x, z, d) => out.some((a) => Math.hypot(a.x - x, a.z - z) < d);
  // Deer: small herds on dry, gentle ground 14–40 m from a calm stretch.
  for (let tries = 0, herds = 0; tries < 400 && herds < 5; tries++) {
    const { p } = pick(calm), side = rnd() < 0.5 ? -1 : 1, off = p.width / 2 + 14 + rnd() * 26;
    const x = p.x - p.tz * side * off, z = p.z + p.tx * side * off;
    if (!dry(x, z) || near(x, z, 180)) continue;
    const h = heightAt(world, x, z), slope = Math.abs(heightAt(world, x + 4, z) - h) + Math.abs(heightAt(world, x, z + 4) - h);
    if (slope > 2.5 || h < p.level + 0.5) continue;
    const n = 2 + Math.floor(rnd() * 2);
    for (let k = 0; k < n; k++) {
      const a = rnd() * Math.PI * 2, r = 2 + rnd() * 5, dx = x + Math.cos(a) * r, dz = z + Math.sin(a) * r;
      if (dry(dx, dz)) out.push({ kind: "deer", x: dx, z: dz, heading: rnd() * Math.PI * 2, stag: k === 0 });
    }
    herds++;
  }
  // Herons: standing in shallow water by a calm bank.
  for (let tries = 0, n = 0; tries < 400 && n < 7; tries++) {
    const { p, r } = pick(calm), side = rnd() < 0.5 ? -1 : 1, off = p.width / 2 - 1.2;
    const x = p.x - p.tz * side * off, z = p.z + p.tx * side * off;
    if (Number.isNaN(waterAt(world, x, z)) || near(x, z, 150)) continue;
    out.push({ kind: "heron", x, z, heading: Math.atan2(p.tz, p.tx) + (rnd() - 0.5) * 2, river: r.id, side });
    n++;
  }
  // Otters: mid-stream in calm water, and one on the lake.
  for (let tries = 0, n = 0; tries < 400 && n < 4; tries++) {
    const { p, r } = pick(calm);
    if (near(p.x, p.z, 220)) continue;
    out.push({ kind: "otter", x: p.x, z: p.z, heading: 0, river: r.id });
    n++;
  }
  if (world.lake) { const L = world.lake; out.push({ kind: "otter", x: L.cx + L.R * 0.3, z: L.cz - L.R * 0.25, heading: 0, river: "lake" }); }
  // Eagles: over the steepest, highest stretches (falls, gorge, headwaters).
  const rough = all.filter(({ p }) => p.cls >= 3).sort((a, b) => b.p.level - a.p.level);
  for (const { p } of rough) {
    if (out.filter((a) => a.kind === "eagle").length >= 3) break;
    if (out.some((a) => a.kind === "eagle" && Math.hypot(a.x - p.x, a.z - p.z) < 500)) continue;
    out.push({ kind: "eagle", x: p.x, z: p.z, heading: rnd() * 6.28 });
  }
  return out;
}

// How far an animal lets the player come before it reacts (metres). On foot
// you can creep closer to a heron than a boat can drift.
export function startleDistance(kind, onFoot) {
  return { deer: onFoot ? 20 : 16, heron: onFoot ? 14 : 22, otter: 12, eagle: 0 }[kind] ?? 0;
}

// ------------------------------------------------------------------ meshes

const BROWN = [0.55, 0.36, 0.2], BELLY = [0.82, 0.7, 0.55], DARK = [0.18, 0.13, 0.1], GREY = [0.62, 0.65, 0.7], WHITE = [0.94, 0.94, 0.92];

// Faces +x, origin at the feet.
function deerMesh(stag) {
  const b = new MeshBuilder();
  b.box(0, 1.0, 0, 0.55, 0.22, 0.2, BROWN, 0, BROWN);
  b.box(0, 0.83, 0, 0.45, 0.06, 0.17, BELLY);
  for (const [x, z] of [[0.42, 0.12], [0.42, -0.12], [-0.42, 0.12], [-0.42, -0.12]]) { b.box(x, 0.42, z, 0.05, 0.42, 0.05, BROWN); b.box(x, 0.03, z, 0.06, 0.03, 0.06, DARK); }
  b.box(0.58, 1.22, 0, 0.1, 0.12, 0.09, BROWN); b.box(0.66, 1.42, 0, 0.08, 0.13, 0.08, BROWN);
  b.box(0.8, 1.56, 0, 0.16, 0.08, 0.08, BROWN); b.box(0.97, 1.53, 0, 0.04, 0.04, 0.05, DARK);
  for (const s of [-1, 1]) b.box(0.7, 1.68, 0.09 * s, 0.03, 0.07, 0.05, BROWN, 0.4 * s);
  b.box(-0.58, 1.1, 0, 0.05, 0.08, 0.06, WHITE);
  if (stag) for (const s of [-1, 1]) { b.box(0.72, 1.85, 0.1 * s, 0.02, 0.18, 0.02, BELLY); b.box(0.76, 1.95, 0.18 * s, 0.02, 0.1, 0.02, BELLY, 0.8); b.box(0.82, 1.9, 0.1 * s, 0.06, 0.02, 0.02, BELLY); }
  return b.build();
}

function heronStanding() {
  const b = new MeshBuilder();
  for (const s of [-1, 1]) b.box(0, 0.42, 0.05 * s, 0.018, 0.42, 0.018, [0.75, 0.6, 0.3]);
  b.box(0, 0.95, 0, 0.26, 0.13, 0.11, GREY, 0, [0.7, 0.72, 0.76]);
  b.box(-0.3, 0.9, 0, 0.1, 0.05, 0.08, [0.45, 0.47, 0.52]);
  b.box(0.2, 1.15, 0, 0.04, 0.12, 0.04, WHITE); b.box(0.16, 1.35, 0, 0.04, 0.1, 0.04, WHITE); b.box(0.22, 1.5, 0, 0.04, 0.07, 0.04, WHITE);
  b.box(0.27, 1.58, 0, 0.07, 0.05, 0.05, WHITE); b.box(0.21, 1.6, 0, 0.08, 0.015, 0.03, DARK);
  b.box(0.43, 1.57, 0, 0.11, 0.015, 0.018, [0.95, 0.7, 0.15]);
  return b.build();
}

function heronFlying() {
  const b = new MeshBuilder();
  b.box(0, 0, 0, 0.3, 0.1, 0.1, GREY);
  b.box(0.36, 0.03, 0, 0.08, 0.06, 0.05, WHITE); b.box(0.5, 0.04, 0, 0.1, 0.012, 0.015, [0.95, 0.7, 0.15]);
  for (const s of [-1, 1]) b.box(-0.6, -0.02, 0.04 * s, 0.32, 0.015, 0.015, [0.75, 0.6, 0.3]);
  return b.build();
}

function eagleBody() {
  const b = new MeshBuilder();
  b.box(0, 0, 0, 0.32, 0.12, 0.13, [0.32, 0.2, 0.1]);
  b.box(0.38, 0.04, 0, 0.09, 0.08, 0.08, [0.85, 0.75, 0.45]); b.box(0.5, 0.02, 0, 0.05, 0.03, 0.03, [0.95, 0.8, 0.1]);
  b.poly2([[-0.3, 0.02, 0], [-0.62, 0.02, 0.2], [-0.62, 0.02, -0.2]], [0.3, 0.19, 0.1]);
  return b.build();
}

// One wing from the shoulder, out along +z (s=1) or -z (s=-1).
function wingMesh(span, chord, col, tip, s) {
  const b = new MeshBuilder();
  b.poly2([[chord * 0.5, 0, 0], [-chord * 0.5, 0, 0], [-chord * 0.4, 0, span * 0.6 * s], [chord * 0.35, 0, span * 0.6 * s]], col);
  b.poly2([[chord * 0.35, 0, span * 0.6 * s], [-chord * 0.4, 0, span * 0.6 * s], [-chord * 0.1, 0, span * s], [chord * 0.25, 0, span * 0.95 * s]], tip);
  return b.build();
}

function otterMesh() {
  const b = new MeshBuilder(), O = [0.36, 0.24, 0.14];
  b.box(0, 0, 0, 0.36, 0.11, 0.12, O, 0, [0.42, 0.29, 0.17]);
  b.box(0.42, 0.06, 0, 0.1, 0.08, 0.08, O); b.box(0.52, 0.05, 0, 0.03, 0.04, 0.05, [0.7, 0.62, 0.5]);
  for (const s of [-1, 1]) b.box(0.44, 0.15, 0.06 * s, 0.02, 0.02, 0.02, DARK);
  b.box(-0.5, -0.02, 0, 0.18, 0.04, 0.05, O);
  return b.build();
}

// ------------------------------------------------------------------ live animals

const SCALE = { deer: 1.15, heron: 1.6, otter: 1.5, eagle: 2.0 };

export class Wildlife {
  constructor(game, onSpot) {
    this.game = game; this.onSpot = onSpot;
    const w = game.world;
    this.list = placeWildlife(w, w.seed).map((a, i) => ({ ...a, id: i, home: { x: a.x, z: a.z }, state: "idle", t: 0, y: 0, vx: 0, vz: 0, phase: i * 1.7, shown: null, ang: i * 2.1 }));
    this.m = new Float32Array(16);
    this.built = false;
  }

  build() {
    if (this.built) return;
    this.built = true;
    const B = this.game.bridge, protos = {};
    const once = (k, f) => (protos[k] ||= f());
    for (const a of this.list) {
      const s = [];
      if (a.kind === "deer") a.body = B.mesh(deerMesh(a.stag));
      else if (a.kind === "heron") {
        a.body = B.mesh(once("hs", heronStanding)); a.fly = B.mesh(once("hf", heronFlying));
        a.wings = [-1, 1].map((sd) => B.mesh(once("hw" + sd, () => wingMesh(0.85, 0.42, GREY, [0.25, 0.27, 0.32], sd))));
      } else if (a.kind === "otter") a.body = B.mesh(once("o", otterMesh));
      else if (a.kind === "eagle") {
        a.body = B.mesh(once("e", eagleBody));
        a.wings = [-1, 1].map((sd) => B.mesh(once("ew" + sd, () => wingMesh(1.0, 0.45, [0.34, 0.22, 0.12], [0.18, 0.12, 0.08], sd))));
      }
      for (const k of [a.body, a.fly, ...(a.wings || [])]) if (k != null && k >= 0) { s.push(k); B.visible(k, false); }
      a.slots = s; a.shown = false;
    }
  }

  show(a, v) {
    if (a.shown === v) return;
    a.shown = v;
    for (const s of a.slots) this.game.bridge.visible(s, v);
    if (v) this.pose(a);
  }

  tick(dt) {
    const g = this.game, me = g.pos(), onFoot = !!g.walker?.active, w = g.world;
    for (const a of this.list) {
      const d = Math.hypot(a.x - me.x, a.z - me.z);
      if (d > 420 && a.kind !== "eagle") { a.near = false; continue; }
      if (a.kind === "eagle" && d > 900) { a.near = false; continue; }
      a.near = true; a.t += dt; a.phase += dt;
      const startle = startleDistance(a.kind, onFoot);
      const was = a.state, under = a.hidden;
      if (a.kind === "deer") this.deer(a, dt, me, d < startle, w);
      else if (a.kind === "heron") this.heron(a, dt, me, d < startle, w);
      else if (a.kind === "otter") this.otter(a, dt, me, d < startle, w);
      else this.eagle(a, dt, w);
      // Calls: when a deer bolts, a heron lifts off or an otter dives, and
      // now and then from an eagle overhead. Quieter with distance.
      const loud = clamp(1 - d / (a.kind === "eagle" ? 260 : 90), 0, 1);
      if (loud > 0) {
        const bolted = a.state !== was && (a.state === "flee" || a.state === "fly");
        const dived = a.kind === "otter" && a.hidden && !under;
        if (bolted || dived) g.audio?.play?.(a.kind, loud);
        if (a.kind === "eagle" && (a.cryT = (a.cryT ?? 6 + a.id % 9) - dt) <= 0) { a.cryT = 18 + Math.random() * 20; g.audio?.play?.("eagle", loud); }
      }
      // Spotting: close enough, and not under water.
      if (!a.hidden && d < ANIMALS[a.kind].spot) this.onSpot?.(a);
    }
  }

  deer(a, dt, me, scared, w) {
    if (scared && a.state !== "flee") {
      a.state = "flee"; a.t = 0;
      const dx = a.x - me.x, dz = a.z - me.z, l = Math.hypot(dx, dz) || 1;
      a.vx = dx / l; a.vz = dz / l;
    }
    if (a.state === "flee") {
      const sp = 8.5 * (1 - clamp((a.t - 2.2) / 0.8, 0, 1));
      let hx = a.vx, hz = a.vz;
      // Veer away from water and the edge of the world.
      for (let k = 0; k < 8; k++) {
        const nx = a.x + hx * 3, nz = a.z + hz * 3;
        if (Number.isNaN(waterAt(w, nx, nz)) && nx > 8 && nz > 8 && nx < w.size - 8 && nz < w.size - 8) break;
        const r = (k % 2 ? 1 : -1) * 0.5 * (k + 1), c = Math.cos(r), s = Math.sin(r);
        [hx, hz] = [a.vx * c - a.vz * s, a.vx * s + a.vz * c];
      }
      a.vx = hx; a.vz = hz;
      a.x += hx * sp * dt; a.z += hz * sp * dt;
      a.heading = Math.atan2(hz, hx);
      if (a.t > 3) { a.state = "idle"; a.t = 0; }
    } else {
      // Graze; drift slowly back toward home.
      const hd = Math.hypot(a.home.x - a.x, a.home.z - a.z);
      if (hd > 10 && a.t > 6) {
        const dx = (a.home.x - a.x) / hd, dz = (a.home.z - a.z) / hd;
        a.x += dx * 1.2 * dt; a.z += dz * 1.2 * dt;
        let dh = Math.atan2(dz, dx) - a.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); a.heading += dh * clamp(dt * 2, 0, 1);
        a.walking = true;
      } else a.walking = false;
    }
    a.y = heightAt(w, a.x, a.z);
  }

  heron(a, dt, me, scared, w) {
    if (scared && a.state === "idle") {
      // Lift off and fly 70–120 m along the river to another shallow.
      const r = w.rivers.find((q) => q.id === a.river), S = r?.samples;
      let best = null;
      if (S) {
        let i0 = 0, bd = Infinity;
        for (let i = 0; i < S.length; i += 2) { const d = Math.hypot(S[i].x - a.x, S[i].z - a.z); if (d < bd) { bd = d; i0 = i; } }
        const away = Math.sign(((a.x - me.x) * S[i0].tx + (a.z - me.z) * S[i0].tz) || 1);
        for (let k = 30; k < 60 && !best; k++) {
          const p = S[clamp(i0 + away * k * 2, 0, S.length - 1)];
          const x = p.x - p.tz * a.side * (p.width / 2 - 1.2), z = p.z + p.tx * a.side * (p.width / 2 - 1.2);
          if (p.cls <= 2 && !Number.isNaN(waterAt(w, x, z)) && Math.hypot(x - a.x, z - a.z) > 50) best = { x, z };
        }
      }
      if (!best) best = { x: a.x + (a.x - me.x) * 4, z: a.z + (a.z - me.z) * 4 };
      a.state = "fly"; a.t = 0; a.from = { x: a.x, z: a.z, y: a.y }; a.to = best;
      a.dur = Math.hypot(best.x - a.x, best.z - a.z) / 7;
      a.heading = Math.atan2(best.z - a.z, best.x - a.x);
      this.show(a, false); a.shown = null;
    }
    if (a.state === "fly") {
      const u = clamp(a.t / a.dur, 0, 1);
      a.x = lerp(a.from.x, a.to.x, u); a.z = lerp(a.from.z, a.to.z, u);
      const wl = waterAt(w, a.x, a.z), base = Number.isNaN(wl) ? heightAt(w, a.x, a.z) : wl;
      a.y = base + Math.sin(u * Math.PI) * 9 + 1.1 * (1 - Math.sin(u * Math.PI));
      if (u >= 1) { a.state = "idle"; a.t = 0; a.heading += Math.PI * 0.6; a.shown = null; }
    } else {
      const wl = waterAt(w, a.x, a.z);
      a.y = (Number.isNaN(wl) ? heightAt(w, a.x, a.z) : wl) - 0.25;
    }
  }

  otter(a, dt, me, scared, w) {
    if (scared && !a.hidden) { a.hidden = 3 + Math.random() * 2; a.jump = true; }
    if (a.hidden) {
      a.hidden = Math.max(0, a.hidden - dt);
      if (a.jump) {   // resurface well away from the player, in water
        a.jump = false;
        for (let k = 0; k < 12; k++) {
          const ang = Math.atan2(a.z - me.z, a.x - me.x) + (k % 2 ? 1 : -1) * k * 0.3, x = a.x + Math.cos(ang) * 25, z = a.z + Math.sin(ang) * 25;
          if (!Number.isNaN(waterAt(w, x, z))) { a.home = { x, z }; break; }
        }
      }
    } else if (a.t > 9 + (a.id % 5)) { a.hidden = 2.5; a.t = 0; }   // a playful dive now and then
    a.ang += dt * 0.5;
    const tx = a.home.x + Math.cos(a.ang) * 5, tz = a.home.z + Math.sin(a.ang) * 5;
    if (Number.isNaN(waterAt(w, tx, tz))) a.ang += 1;
    else { a.heading = Math.atan2(tz - a.z, tx - a.x); a.x = tx; a.z = tz; }
    const wl = waterAt(w, a.x, a.z);
    a.y = (Number.isNaN(wl) ? heightAt(w, a.x, a.z) : wl) - 0.06;
  }

  eagle(a, dt, w) {
    a.ang += dt * 0.22;
    const r = 55 + Math.sin(a.phase * 0.1) * 12;
    a.x = a.home.x + Math.cos(a.ang) * r; a.z = a.home.z + Math.sin(a.ang) * r;
    a.heading = a.ang + Math.PI / 2;
    a.y = Math.max(heightAt(w, a.x, a.z), heightAt(w, a.home.x, a.home.z)) + 38 + Math.sin(a.phase * 0.3) * 6;
  }

  draw() {
    for (const a of this.list) {
      if (!a.near) { this.show(a, false); continue; }
      const vis = !a.hidden;
      if (a.shown !== vis) this.show(a, vis);
      if (vis) this.pose(a);
    }
  }

  pose(a) {
    const B = this.game.bridge, m = this.m, s = SCALE[a.kind], h = a.heading;
    if (a.kind === "deer") {
      const bound = a.state === "flee" ? Math.abs(Math.sin(a.phase * 9)) * 0.55 : 0;
      const pitch = a.state === "flee" ? Math.cos(a.phase * 9) * 0.18 : a.walking ? 0 : Math.max(0, Math.sin(a.phase * 0.7)) * 0.12;
      B.transform(a.body, boatMatrix(a.x, a.y + bound, a.z, h, -pitch, 0, s, m));
    } else if (a.kind === "otter") {
      B.transform(a.body, boatMatrix(a.x, a.y + Math.sin(a.phase * 3) * 0.04, a.z, h, Math.sin(a.phase * 2) * 0.08, 0, s, m));
    } else if (a.kind === "heron" && a.state !== "fly") {
      B.visible(a.fly, false); for (const wsl of a.wings) B.visible(wsl, false);
      B.transform(a.body, boatMatrix(a.x, a.y, a.z, h, 0, 0, s, m));
    } else {
      const flying = a.kind === "eagle" || a.state === "fly";
      if (a.kind === "heron") { B.visible(a.body, false); B.visible(a.fly, true); for (const wsl of a.wings) B.visible(wsl, true); }
      const flap = a.kind === "eagle" ? (Math.sin(a.phase * 0.5) > 0.85 ? Math.sin(a.phase * 7) * 0.5 : 0.08) : Math.sin(a.phase * 5.5) * 0.6;
      const bank = a.kind === "eagle" ? -0.3 : 0;
      const body = a.kind === "heron" ? a.fly : a.body;
      B.transform(body, boatMatrix(a.x, a.y, a.z, h, 0, bank, s, m));
      if (flying) a.wings.forEach((wsl, i) => B.transform(wsl, boatMatrix(a.x, a.y + 0.05, a.z, h, 0, bank + (i ? -flap : flap), s, m)));
    }
  }
}
