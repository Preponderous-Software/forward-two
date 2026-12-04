// On foot, part two: portages, lookout trails and wildlife.
//
// - Portages: above the High Falls and the Throat a yellow sign marks a
//   take-out. Paddling past it, E (or the button) lands you there with the
//   boat on your shoulders; follow the posts down the bank and launch below.
//   Run it or carry it.
// - Lookouts: from four camps a trail of orange-topped posts climbs to a
//   cairn on the high ground. At the top the camera pulls back over the
//   valley, the fog lifts around you and the names of the places in view
//   appear. Add a stone to the cairn.
// - Wildlife (wildlife.js): the first sighting of each animal goes in the
//   field guide.
//
// The trail log is saved as `trails` in f2.save.v1 (optional; see
// normalizeTrails in trail-layout.js).
import { MeshBuilder, groundTop } from "../render/meshes.js";
import { boatMatrix } from "../render/boats.js";
import { POINT_SOFT } from "../render/bridge.js";
import { heightAt, waterAt } from "../world/terrain.js";
import { clamp, lerp } from "../world/noise.js";
import { mulberry32 } from "../world/rng.js";
import { ART, badge as badgeSvg } from "../ui/badges.js";
import { portageRoutes, lookoutRoutes, distToPath, normalizeTrails, steerAroundTrees, pathLength, dry } from "./trail-layout.js";
import { Wildlife, ANIMALS, ANIMAL_KINDS } from "./wildlife.js";
import { track } from "./insight/insight.js";   // first-use play stats (no-op when off)

// Badge art for the trail log (same 64×64 stroke style as ui/badges.js).
Object.assign(ART, {
  portage: '<path d="M14 26c8-6 28-6 36 0" stroke="#ffd166"/><circle cx="32" cy="34" r="4" stroke="#fff3d6"/><path d="M32 38v8M26 52l6-6 6 6M24 30l8 4 8-4" stroke="#fff3d6"/>',
  cairn: '<ellipse cx="32" cy="46" rx="13" ry="4" stroke="#bbb"/><ellipse cx="32" cy="37" rx="10" ry="4" stroke="#ccc"/><ellipse cx="32" cy="29" rx="7" ry="3.5" stroke="#ddd"/><circle cx="32" cy="21" r="3.5" stroke="#ffd166"/>',
  summit: '<path d="M10 48l16-24 8 10 6-8 14 22z" stroke="#bcd"/><path d="M26 24l4 6" stroke="#fff"/><circle cx="46" cy="18" r="4" stroke="#ffd166"/>',
  deer: '<path d="M18 30h20l4-8h6l-2 6-6 4v6l-2 12M22 30l-2 18M36 36l2 12M22 34l-2 0" stroke="#d9a066"/><path d="M44 22l-2-8M46 22l4-7M43 16l-4-3" stroke="#f0dcc0"/>',
  heron: '<path d="M26 50l2-14M30 50l1-14" stroke="#e8c070"/><path d="M20 34c4 4 14 4 16-2l2-10c0-4 4-6 6-4l8 2" stroke="#cfd6de"/><path d="M42 18l-4-4" stroke="#556"/>',
  otter: '<path d="M10 40c6-6 12 6 18 0s12 6 18 0 6 2 8 2" stroke="#8be0ff"/><path d="M22 36c2-8 12-10 18-6l4-2 2 4-4 2c-2 2-6 2-8 2" stroke="#c49a6c"/><circle cx="42" cy="30" r="1" fill="#fff" stroke="none"/>',
  eagle: '<path d="M8 30c8-4 16-2 20 4 2-4 6-4 8 0 4-6 12-8 20-4-8 0-14 6-18 10h-12c-4-4-10-10-18-10z" stroke="#c49a6c"/><circle cx="32" cy="32" r="2" fill="#fff" stroke="none"/>',
});

const POST = [0.36, 0.25, 0.15], ORANGE = [1, 0.45, 0.1], YELLOW = [1, 0.82, 0.1], STONE = [0.6, 0.58, 0.55];
const REACH = 3.2;   // metres from a spot to use it

export class Trails {
  constructor(game) {
    this.game = game;
    const g = game, w = g.world;
    this.log = normalizeTrails(null);
    this.portages = portageRoutes(w, g.rapids || []);
    this.lookouts = lookoutRoutes(w, g.places?.camps || []);
    this.routes = [...this.portages, ...this.lookouts];
    // The forest was grown first: bend the paths round its trunks.
    for (const r of this.routes) {
      r.path = steerAroundTrees(r.path, g.treeIdx, (x, z) => dry(w, x, z));
      r.length = pathLength(r.path);
    }
    this.carry = null;          // the portage being carried
    this.reveal = null;         // the lookout camera moment
    this.prompt = null;         // html the HUD shows instead of its own prompt
    this.action = null;         // what E does now
    this.hinted = new Set();
    this.m = new Float32Array(16);
    this.wildlife = new Wildlife(g, (a) => this.spot(a));
    try { this.build(); } catch (e) { console.warn("trails: build", e); }
  }

  // ---------------------------------------------------------------- meshes

  build() {
    const g = this.game, w = g.world, b = new MeshBuilder(), rnd = mulberry32(w.seed + 77);
    const gy = (x, z) => heightAt(w, x, z);
    for (const r of this.routes) {
      const P = r.path, col = r.kind === "portage" ? YELLOW : ORANGE;
      // A trodden footpath: a strip of bare earth a little above the ground,
      // cut into pieces no longer than half a terrain cell and laid on the
      // highest of the grid's triangles across its width (level, like a path
      // cut into a hillside), so it never sinks into a bulge between path
      // points (it did on the 12 m tiny world).
      const piece = Math.min(2, w.cell / 2), top = (x, z) => groundTop(w, x, z) + 0.08;
      for (let i = 1; i < P.length; i++) {
        const [ax, az] = P[i - 1], [bx, bz] = P[i], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, nx = -dz / L * 0.75, nz = dx / L * 0.75;
        const k = Math.max(1, Math.ceil(L / piece));
        for (let q = 0; q < k; q++) {
          const x0 = ax + dx * q / k, z0 = az + dz * q / k, x1 = ax + dx * (q + 1) / k, z1 = az + dz * (q + 1) / k;
          const y0 = Math.max(top(x0 - nx, z0 - nz), top(x0, z0), top(x0 + nx, z0 + nz));
          const y1 = Math.max(top(x1 - nx, z1 - nz), top(x1, z1), top(x1 + nx, z1 + nz));
          b.poly([[x0 - nx, y0, z0 - nz], [x0 + nx, y0, z0 + nz], [x1 + nx, y1, z1 + nz], [x1 - nx, y1, z1 - nz]], [0.66, 0.54, 0.36]);
        }
      }
      // Marker posts every 12 m, painted at the top.
      for (let i = 2; i < P.length - 1; i += 3) {
        const [x, z] = P[i], [px, pz] = P[i - 1], ang = Math.atan2(z - pz, x - px), side = (i / 3) % 2 ? 1.3 : -1.3;
        const mx = x - Math.sin(ang) * side, mz = z + Math.cos(ang) * side, y = gy(mx, mz);
        if (!Number.isNaN(waterAt(w, mx, mz))) continue;
        if ((g.treeIdx?.near(mx, mz, 2) || []).some((t) => Math.hypot(t.x - mx, t.z - mz) < t.r + 0.25)) continue;   // not inside a trunk
        b.box(mx, y + 0.55, mz, 0.07, 0.55, 0.07, POST, ang);
        b.box(mx, y + 1.18, mz, 0.08, 0.1, 0.08, col, ang);
      }
    }
    for (const p of this.portages) {
      // Signs at both ends: a post with a yellow board and a canoe painted on.
      for (const end of [p.take, p.put]) {
        const y = gy(end.x, end.z), ang = Math.atan2(end.boat.z - end.z, end.boat.x - end.x);
        b.box(end.x, y + 1.1, end.z, 0.09, 1.1, 0.09, POST, ang);
        b.box(end.x, y + 2.05, end.z, 0.05, 0.42, 0.75, YELLOW, ang);
        b.box(end.x + Math.cos(ang) * 0.06, y + 2.05, end.z + Math.sin(ang) * 0.06, 0.02, 0.08, 0.55, [0.15, 0.15, 0.18], ang);
        // A log landing at the water's edge.
        b.box(end.bank.x, gy(end.bank.x, end.bank.z) + 0.12, end.bank.z, 0.15, 0.12, 1.4, POST, ang);
      }
    }
    for (const l of this.lookouts) {
      const { x, z } = l.summit, y = gy(x, z);
      l.summit.y = y;
      // The cairn: stones getting smaller toward the top.
      let h = y;
      for (let k = 0; k < 6; k++) { const r = 0.9 - k * 0.13; b.rock(x + (rnd() - 0.5) * 0.15, h + r * 0.4, z + (rnd() - 0.5) * 0.15, r, STONE, rnd); h += r * 0.75; }
      l.top = h;
      // A ring of flat stones round it.
      for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2; b.rock(x + Math.cos(a) * 3.2, gy(x + Math.cos(a) * 3.2, z + Math.sin(a) * 3.2) - 0.1, z + Math.sin(a) * 3.2, 0.35, [0.55, 0.53, 0.5], rnd); }
      const hx = l.head.x, hz = l.head.z, hy = gy(hx, hz);
      // Trailhead sign: an orange board on a post.
      b.box(hx, hy + 1.1, hz, 0.09, 1.1, 0.09, POST, 0);
      b.box(hx, hy + 2.0, hz, 0.6, 0.25, 0.05, ORANGE, Math.atan2(l.summit.z - hz, l.summit.x - hx) + Math.PI / 2);
    }
    this.slot = g.bridge.mesh(b.build());
    // Each cairn's top stone in your colour, shown once you've added it.
    const colour = g.colour || [1, 0.55, 0.2];
    for (const l of this.lookouts) {
      const s = new MeshBuilder();
      s.rock(l.summit.x, l.top + 0.12, l.summit.z, 0.28, colour, mulberry32(l.id.length + 9));
      l.stoneSlot = g.bridge.mesh(s.build());
      l.stoneShown = null;
    }
    this.wildlife.build();
  }

  // ---------------------------------------------------------------- saves

  restore(d) {
    this.log = normalizeTrails(d);
  }

  data() { return normalizeTrails(this.log); }

  add(list, id) {
    if (this.log[list].includes(id)) return false;
    this.log[list].push(id);
    this.game.save?.soon();
    return true;
  }

  // ---------------------------------------------------------------- portages

  // The portage whose take-out the boat is approaching, if any.
  portageAhead() {
    const b = this.game.boat, hit = b.current?.hit;
    if (!hit || b.swimming) return null;
    for (const p of this.portages) {
      if (hit.river.id !== p.river) continue;
      const s = hit.sample.s;
      if (s > p.take.s - 110 && s < p.take.s + 10) return p;
    }
    return null;
  }

  // Land at the take-out with the boat on your shoulders.
  startCarry(p, from = "take") {
    const g = this.game, wk = g.walker, b = g.boat;
    if (!wk || b.swimming) return false;
    const a = p[from], z = p[from === "take" ? "put" : "take"];
    wk.ensureMeshes();
    // The boat travels with you; in the save it already waits at the far end.
    b.x = z.boat.x; b.z = z.boat.z; b.y = z.boat.level; b.vx = b.vz = 0; b.spin = 0; b.heading = z.boat.heading; b.moored = true;
    wk.x = a.x; wk.z = a.z; wk.y = heightAt(g.world, a.x, a.z); wk.vx = wk.vz = 0;
    const [nx, nz] = p.path[from === "take" ? 1 : p.path.length - 2];
    wk.heading = Math.atan2(nz - a.z, nx - a.x);
    wk.camp = g.places?.campNear(a.x, a.z, 400) || null;
    wk.active = true; wk.setVisible(true);
    g.caller.reset();
    const cam = g.kit.cam;
    cam.yaw = Math.atan2(-Math.sin(wk.heading), -Math.cos(wk.heading)); cam.pitch = 0.35; cam.dist = 8;
    cam.tx = wk.x; cam.tz = wk.z; cam.ty = wk.y + 1.5;
    // A step further back while carrying, so the boat overhead doesn't fill the view.
    g.cameraOverride = (cm, dt) => { wk.camera(cm, dt); if (this.carry) { cm.dist = lerp(cm.dist, 11, clamp(dt * 2, 0, 1)); cm.pitch = Math.max(cm.pitch, lerp(cm.pitch, 0.42, clamp(dt * 2, 0, 1))); } };
    this.carry = { p, to: from === "take" ? "put" : "take", t: 0 };
    track("first-use", { feature: "portage" });
    g.rig?.crewVisible(false);
    g.hud.toast(`${p.name}: follow the yellow posts and launch below.`, 4.5);
    g.net?.sendHello?.();
    return true;
  }

  launch() {
    const g = this.game, c = this.carry, b = g.boat, end = c.p[c.to];
    b.x = end.boat.x; b.z = end.boat.z; b.y = end.boat.level; b.heading = end.boat.heading; b.vx = b.vz = 0;
    this.endCarry();
    g.walker.embark();
    if (c.to === "put" && this.add("portaged", c.p.id)) {
      g.journal?.earn(20, null);
      g.hud.card(`${this.badge("portage", true, "#ffd166")}<div class="kicker">Portage</div><b>${c.p.name}</b><span>Carried round ${c.p.rapid}. ${this.log.portaged.length} of ${this.portages.length} portages walked.</span>`);
    }
  }

  endCarry() {
    if (!this.carry) return;
    this.carry = null;
    this.game.rig?.crewVisible(true);
  }

  // ---------------------------------------------------------------- lookouts

  summitReached(l) {
    track("first-use", { feature: "lookout" });
    const g = this.game, w = g.world, j = g.journal, first = this.add("summits", l.id);
    // The fog lifts for a long way round.
    if (j?.explored) {
      const R = 760, N = 64, cell = w.size / N;
      for (let jj = 0; jj < N; jj++) for (let ii = 0; ii < N; ii++) {
        if (Math.hypot((ii + 0.5) * cell - l.summit.x, (jj + 0.5) * cell - l.summit.z) < R) j.explored[jj * N + ii] = 1;
      }
    }
    // Face the open side: the eye goes behind the cairn, looking out over the drop.
    this.reveal = { l, t: 0, dur: 6, prev: g.cameraOverride, yaw0: this.viewYaw(l) + Math.PI - 0.5 };
    g.cameraOverride = (cm, dt) => this.revealCamera(cm, dt);
    if (first) {
      j?.earn(15, null);
      g.hud.card(`${this.badge("summit", true, "#ff9a3c")}<div class="kicker">Lookout</div><b>${l.name}</b><span>The whole valley below. Add a stone to the cairn.</span>`);
      // Places in view are found from up here.
      const seen = [...(g.places?.camps || []), ...(g.places?.landmarks || [])].filter((p) => Math.hypot(p.x - l.summit.x, p.z - l.summit.z) < 1400 && !j?.has(p.id));
      seen.slice(0, 3).forEach((p, k) => setTimeout(() => j?.discover(p), 1600 + k * 400));
      const more = seen.slice(3);
      if (more.length) setTimeout(() => { for (const p of more) j?.found.add(p.id); g.hud.toast(`${more.length} more place${more.length > 1 ? "s" : ""} marked on your map from up here.`, 4); g.save?.soon(); }, 2600);
    }
  }

  // The direction from a summit with the biggest drop and the most places in it.
  viewYaw(l) {
    if (l.view != null) return l.view;
    const w = this.game.world, places = [...(this.game.places?.camps || []), ...(this.game.places?.landmarks || [])];
    let best = 0, bs = -Infinity;
    for (let k = 0; k < 24; k++) {
      const a = k / 24 * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      let s = 0;
      for (let r = 60; r <= 600; r += 60) s += l.summit.y - heightAt(w, clamp(l.summit.x + ca * r, 0, w.size), clamp(l.summit.z + sa * r, 0, w.size));
      for (const p of places) {
        const d = Math.hypot(p.x - l.summit.x, p.z - l.summit.z); if (d < 200 || d > 2400) continue;
        let da = Math.atan2(p.z - l.summit.z, p.x - l.summit.x) - a; da = Math.atan2(Math.sin(da), Math.cos(da));
        if (Math.abs(da) < 0.5) s += 60;
      }
      if (s > bs) { bs = s; best = a; }
    }
    return (l.view = best);
  }

  revealCamera(cam, dt) {
    const r = this.reveal, l = r.l, u = clamp(r.t / r.dur, 0, 1), e = Math.sin(u * Math.PI);
    cam.tx = lerp(cam.tx, l.summit.x, clamp(dt * 3, 0, 1));
    cam.tz = lerp(cam.tz, l.summit.z, clamp(dt * 3, 0, 1));
    cam.ty = lerp(cam.ty, l.summit.y + 2, clamp(dt * 3, 0, 1));
    cam.dist = lerp(cam.dist, 7.5 + e * 38, clamp(dt * 2.5, 0, 1));
    cam.pitch = lerp(cam.pitch, 0.18 + e * 0.12, clamp(dt * 2, 0, 1));
    cam.yaw = r.yaw0 + (u * (2 - u)) * 1.0;   // a slow pan across the view, easing out
    // Keep the eye out of the hillside.
    const w = this.game.world, cp = Math.cos(cam.pitch), ex = cam.tx + cam.dist * cp * Math.cos(cam.yaw), ez = cam.tz + cam.dist * cp * Math.sin(cam.yaw);
    const ground = heightAt(w, clamp(ex, 0, w.size), clamp(ez, 0, w.size)) + 2;
    if (cam.ty + cam.dist * Math.sin(cam.pitch) < ground) cam.pitch = Math.min(1.2, Math.asin(clamp((ground - cam.ty) / cam.dist, -1, 1)));
  }

  // ---------------------------------------------------------------- wildlife

  spot(a) {
    track("first-use", { feature: "wildlife" });
    if (!this.add("spotted", a.kind)) return;
    const A = ANIMALS[a.kind], g = this.game;
    g.journal?.earn(5, null);
    g.hud.card(`${this.badge(A.icon, true, "#9be7c4")}<div class="kicker">Spotted</div><b>${A.name}</b><span>${A.blurb} In your journal's field guide.</span>`);
  }

  badge(icon, on, ring) { return badgeSvg(icon, on, { ring }); }

  // ---------------------------------------------------------------- per tick

  // On a marked trail the walker climbs any slope and squeezes past trees.
  easy(x, z) {
    for (const r of this.routes) {
      const b = r.box || (r.box = r.path.reduce((a, [px, pz]) => [Math.min(a[0], px), Math.min(a[1], pz), Math.max(a[2], px), Math.max(a[3], pz)], [Infinity, Infinity, -Infinity, -Infinity]));
      if (x < b[0] - 3 || z < b[1] - 3 || x > b[2] + 3 || z > b[3] + 3) continue;
      if (distToPath(r.path, x, z) < 2.2) return true;
    }
    return false;
  }

  // E: whatever is on offer right now. Returns true when it did something.
  interact() {
    const a = this.action;
    if (!a) return false;
    a();
    return true;
  }

  tick(dt) {
    const g = this.game, wk = g.walker, me = g.pos();
    this.wildlife.tick(dt);
    if (this.carry && !wk?.active) this.endCarry();   // shuttled or embarked at a camp
    if (this.reveal) {
      this.reveal.t += dt;
      if (this.reveal.t >= this.reveal.dur || !wk?.active) {
        if (wk?.active && g.cameraOverride && this.reveal.prev) g.cameraOverride = this.reveal.prev;
        this.reveal = null;
      }
    }
    let html = null, act = null;
    const touch = g.input?.touch, btn = (label) => (touch ? `<button class="btn" id="p-trail">${label}</button>` : `<kbd>E</kbd> ${label}`);
    if (g.hud?.anyOpen?.()) { this.set(null, null); return; }
    if (wk?.active) {
      if (this.carry) {
        const end = this.carry.p[this.carry.to], back = this.carry.p[this.carry.to === "put" ? "take" : "put"];
        if (Math.hypot(end.x - me.x, end.z - me.z) < REACH + 2) { html = `<b>${this.carry.p.name}</b> · ${btn("Launch here")}`; act = () => this.launch(); }
        else if (Math.hypot(back.x - me.x, back.z - me.z) < REACH + 2 && this.carry.t > 3) { html = btn("Put back in up here"); act = () => { this.carry.to = this.carry.to === "put" ? "take" : "put"; this.launch(); }; }
        else html = `<span class="small">Carrying the boat · follow the <b style="color:#ffd166">yellow posts</b> · ${Math.round(Math.hypot(end.x - me.x, end.z - me.z))} m to the put-in</span>`;
        this.carry.t += dt;
      } else {
        for (const l of this.lookouts) {
          const d = Math.hypot(l.summit.x - me.x, l.summit.z - me.z);
          if (d < 4.5) {
            if (!this.log.summits.includes(l.id)) this.summitReached(l);
            if (!this.log.stones.includes(l.id)) { html = `<b>${l.name}</b> · ${btn("Add a stone to the cairn")}`; act = () => this.addStone(l); }
          }
          const dh = Math.hypot(l.head.x - me.x, l.head.z - me.z);
          if (dh < 30 && !this.hinted.has(l.id)) {
            this.hinted.add(l.id);
            if (!this.log.summits.includes(l.id)) g.hud.toast(`A trail climbs from here to ${l.name}. Follow the orange posts.`, 5);
          }
        }
        // Portage ends on foot (walked here from a camp): pick the boat up.
        for (const p of this.portages) for (const k of ["take", "put"]) {
          if (!html && Math.hypot(p[k].x - me.x, p[k].z - me.z) < REACH) { html = btn(`Fetch the boat and launch at the ${k === "take" ? "top" : "foot"} of ${p.rapid}`); act = () => { this.carry = { p, to: k, t: 0 }; g.rig?.crewVisible(false); this.launch(); }; }
        }
      }
    } else {
      const p = this.portageAhead();
      if (p) {
        html = `<b style="color:#ffd166">Portage</b> · ${p.rapid} ahead · ${btn("Land and carry round")} <span class="small">or run it</span>`;
        act = () => this.startCarry(p, "take");
      }
    }
    this.set(html, act);
  }

  set(html, act) {
    this.prompt = html; this.action = act;
    if (html) {
      this.game.hud?.prompt?.(html);
      const pb = document.getElementById("p-trail");
      if (pb && !pb.onclick) pb.onclick = () => this.interact();
    }
  }

  addStone(l) {
    if (!this.add("stones", l.id)) return;
    const g = this.game;
    g.audio?.play?.("cairn");
    g.hud.card(`${this.badge("cairn", true, "#ffd166")}<div class="kicker">Cairn</div><b>${l.name}</b><span>Your stone is on top. ${this.log.stones.length} of ${this.lookouts.length} cairns.</span>`);
  }

  // ---------------------------------------------------------------- per frame

  draw(R, labels) {
    const g = this.game, me = g.pos(), wk = g.walker, night = g.night || 0;
    this.wildlife.draw();
    // The boat on your shoulders, upside down.
    if (this.carry && wk?.active && g.rig?.hull != null) {
      const h = wk.heading, bob = Math.abs(Math.sin(wk.phase)) * 0.05, big = g.boat.kind === "raft" || g.boat.kind === "dory";
      // Upside down over your head; the big boats ride a little higher and tilted, like a shell on your back.
      boatMatrix(wk.x - Math.cos(h) * (big ? 0.4 : 0.1), wk.y + (big ? 2.2 : 1.95) + bob, wk.z - Math.sin(h) * (big ? 0.4 : 0.1), h, big ? -0.12 : 0.05, Math.PI, 1, this.m);
      g.bridge.transform(g.rig.hull, this.m);
    }
    const label = (x, y, z, size, c, a, text) => { R.labels.push(x, y, z, size, c[0], c[1], c[2], a); labels.push(text); };
    for (const p of this.portages) {
      const d = Math.hypot(p.take.x - me.x, p.take.z - me.z);
      if (d < 240 && d > 4) label(p.take.x, heightAt(g.world, p.take.x, p.take.z) + 3.2, p.take.z, d < 80 ? 15 : 12, [1, 0.85, 0.25], clamp((240 - d) / 60, 0, 1), this.carry ? "Take-out" : "Portage");
      const dp = Math.hypot(p.put.x - me.x, p.put.z - me.z);
      if (this.carry && dp < 400 && dp > 4) label(p.put.x, heightAt(g.world, p.put.x, p.put.z) + 3.2, p.put.z, 15, [1, 0.85, 0.25], 1, "Put-in");
      // Glowing post tops so the trail reads at dusk.
      if (night > 0.3 && d < 400) for (let i = 2; i < p.path.length - 1; i += 3) { const [x, z] = p.path[i]; R.points.push(x, heightAt(g.world, x, z) + 1.25, z, 8, 0.25, 1, 0.85, 0.3, night * 0.8, POINT_SOFT); }
    }
    for (const l of this.lookouts) {
      // Your stone: parked far below the world until it's on the cairn.
      const placed = this.log.stones.includes(l.id);
      if (l.stoneSlot >= 0 && l.stoneShown !== placed) { l.stoneShown = placed; g.bridge.transform(l.stoneSlot, boatMatrix(0, placed ? 0 : -5000, 0, 0, 0, 0, 1, this.m)); }
      const dh = Math.hypot(l.head.x - me.x, l.head.z - me.z), ds = Math.hypot(l.summit.x - me.x, l.summit.z - me.z);
      if (wk?.active && dh < 90 && ds > 20) label(l.head.x, l.head.y + 3, l.head.z, 14, [1, 0.6, 0.25], clamp((90 - dh) / 30, 0, 1), `Trail to ${l.name}`);
      if (ds < 600 && ds > 6) label(l.summit.x, l.top + 2.5, l.summit.z, ds < 120 ? 14 : 12, [1, 0.7, 0.35], clamp((600 - ds) / 150, 0, 1) * (wk?.active ? 1 : 0.6), l.name);
      if (night > 0.3 && wk?.active && dh < 300) for (let i = 2; i < l.path.length - 1; i += 3) { const [x, z] = l.path[i]; R.points.push(x, heightAt(g.world, x, z) + 1.25, z, 8, 0.25, 1, 0.55, 0.2, night * 0.8, POINT_SOFT); }
      // The view: every place in sight gets its name while you stand at the top.
      if (wk?.active && ds < 22) {
        const fade = this.reveal?.l === l ? clamp(this.reveal.t / 1.5, 0, 1) : 1;
        for (const p of [...(g.places?.camps || []), ...(g.places?.landmarks || [])]) {
          const d = Math.hypot(p.x - l.summit.x, p.z - l.summit.z);
          if (d < 260 || d > 2400) continue;
          if (!g.journal?.has(p.id)) continue;   // (the label font has no middle dot)
          label(p.x, (p.y || p.level) + 14, p.z, 15, p.kind ? [0.86, 0.95, 1] : [1, 0.85, 0.55], fade, `${p.name} - ${d < 1000 ? Math.round(d / 10) * 10 + " m" : (d / 1000).toFixed(1) + " km"}`);
        }
      }
    }
  }

  // ---------------------------------------------------------------- journal and map

  journalHtml(badge) {
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const tile = (on, art, name, text) => `<div class="tile ${on ? "" : "locked"}" tabindex="0" title="${esc(text)}">${art}<b>${esc(name)}</b><span class="small">${esc(text)}</span></div>`;
    const L = this.log;
    const routes = [
      ...this.portages.map((p) => tile(L.portaged.includes(p.id), badge("portage", L.portaged.includes(p.id), { ring: "#ffd166" }), p.name, L.portaged.includes(p.id) ? p.blurb : `Land above ${p.rapid} and carry round.`)),
      ...this.lookouts.map((l) => { const top = L.summits.includes(l.id), st = L.stones.includes(l.id); return tile(top, badge(st ? "cairn" : "summit", top, { ring: "#ff9a3c" }), top ? l.name : "Unknown lookout", top ? (st ? `Your stone is on the cairn above ${l.campName}.` : "Add a stone to the cairn.") : `A trail climbs from ${l.campName}.`); }),
    ].join("");
    const guide = ANIMAL_KINDS.map((k) => { const on = L.spotted.includes(k), A = ANIMALS[k]; return tile(on, badge(A.icon, on, { ring: "#9be7c4" }), on ? A.name : "Not seen yet", on ? A.blurb : "Keep your eyes open, on the water and ashore."); }).join("");
    return `<h3>Trails</h3><div class="tiles">${routes}</div><h3>Field guide</h3><div class="tiles">${guide}</div>`;
  }

  drawMap(ctx, k) {
    const g = this.game;
    ctx.save();
    ctx.lineCap = "round"; ctx.setLineDash([6, 6]);
    for (const r of this.routes) {
      const known = r.kind === "portage" ? true : g.journal?.has(r.camp);
      if (!known) continue;
      ctx.strokeStyle = r.kind === "portage" ? "#ffd166" : "#ff9a3c"; ctx.lineWidth = 3;
      ctx.beginPath(); r.path.forEach(([x, z], i) => (i ? ctx.lineTo(x * k, z * k) : ctx.moveTo(x * k, z * k))); ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const l of this.lookouts) {
      if (!g.journal?.has(l.camp)) continue;
      const x = l.summit.x * k, y = l.summit.z * k, on = this.log.summits.includes(l.id);
      ctx.beginPath(); ctx.moveTo(x, y - 9); ctx.lineTo(x + 8, y + 6); ctx.lineTo(x - 8, y + 6); ctx.closePath();
      ctx.fillStyle = on ? "#ff9a3c" : "#ff9a3c66"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#0008"; ctx.stroke();
      if (on) { ctx.font = "14px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "#fff"; ctx.strokeStyle = "#000a"; ctx.lineWidth = 3; ctx.strokeText(l.name, x, y + 22); ctx.fillText(l.name, x, y + 22); }
    }
    ctx.restore();
  }
}
