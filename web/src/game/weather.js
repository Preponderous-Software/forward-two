// Weather: each in-game day has a plan drawn from the seed (morning fog on
// Mirror Lake, a spell of rain somewhere in the day, a sea wind at
// Saltmouth). The plan is pure, so the tests and the camp keepers'
// forecasts read the same weather the river gets.
//
// What it does in play, gently and never during a timed race:
// - rain greys the light, rings the water, and after a while raises the
//   rivers a touch (a small push along the current, gone a few hours after
//   the rain stops). Base flow constants and medal paces are untouched;
// - fog lies on Mirror Lake in the morning and hides the far shore;
// - the sea wind gusts across open water near Saltmouth and pushes the boat.
// Nothing here is saved except which kinds you have paddled through (the
// "Weathered" feat), kept by game/life.js.
import { mulberry32 } from "../world/rng.js";
import { POINT_SOFT } from "../render/bridge.js";
import { waterAt } from "../world/terrain.js";
import { track } from "./insight/insight.js";   // first-use play stats (no-op when off)

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ramp = (h, a, b, edge = 0.5) => (h <= a || h >= b ? 0 : Math.min(1, (h - a) / edge, (b - h) / edge));

// The day's plan: rain [from, to] in hours or null, lake fog until `fogEnd`
// (from 4:00) or null, the sea wind's strength (0..1) and the direction it blows toward.
export function dayPlan(seed, day) {
  day = Math.max(0, Math.floor(day || 0));
  const rnd = mulberry32((Number(seed) || 1) * 977 + day * 7919 + 13);
  let rain = null;
  if (day === 0) rain = [15.5, 17.5];   // the first afternoon brings a shower, so everyone sees rain
  else if (rnd() < 0.5) { const from = 6 + Math.floor(rnd() * 26) / 2; rain = [from, Math.min(23.5, from + 2 + Math.floor(rnd() * 8) / 2)]; }
  else rnd();
  const fogEnd = day === 0 || rnd() < 0.7 ? 9 + Math.floor(rnd() * 5) / 2 : null;
  const wind = 0.35 + rnd() * 0.65;
  const windDir = -Math.PI * 0.75 + (rnd() - 0.5) * 0.9;   // roughly onshore, off the sea up the delta
  return { day, rain, fogEnd, wind, windDir };
}

// How much of each kind is in the air at an hour (0..24), before place is
// taken into account: {rain, fog, wind} each 0..1.
export function weatherAt(plan, hour) {
  const rain = plan.rain ? ramp(hour, plan.rain[0], plan.rain[1], 0.5) : 0;
  const fog = plan.fogEnd != null ? ramp(hour, 4, plan.fogEnd, 1) : 0;
  // The sea wind builds through the day and drops at night.
  const wind = plan.wind * clamp(0.35 + 0.65 * Math.sin(clamp((hour - 7) / 14, 0, 1) * Math.PI), 0.25, 1);
  return { rain, fog, wind };
}

// How high the rivers are running (0..1): rises over three hours of rain and
// falls back over four after it stops.
export function swellAt(plan, hour) {
  if (!plan.rain) return 0;
  const [a, b] = plan.rain;
  if (hour <= a) return 0;
  const peak = Math.min(1, (Math.min(hour, b) - a) / 3);
  return hour <= b ? peak : Math.max(0, peak - (hour - b) / 4);
}

// The gust envelope at time t (seconds): long swells with sharper gusts on top.
export function gust(t) {
  return clamp(0.45 + 0.35 * Math.sin(t * 0.31) + 0.35 * Math.max(0, Math.sin(t * 1.13 + 1.7)) ** 3, 0, 1);
}

// A keeper's forecast in plain words, for the rest of today from `hour`.
export function forecast(plan, hour) {
  const r = plan.rain;
  if (r && hour < r[0] - 0.25) return `Rain coming about ${fmtHour(r[0])}, I'd say.`;
  if (r && hour < r[1]) return `This rain should clear by ${fmtHour(r[1])}.`;
  if (r && swellAt(plan, hour) > 0.15) return "The river's up after the rain. She'll run quick for a while.";
  if (plan.fogEnd != null && hour < plan.fogEnd) return `Fog on the lake till ${fmtHour(plan.fogEnd)} or so.`;
  if (plan.wind > 0.75) return "Strong wind on the sea today. Hold your line off Saltmouth.";
  return "Fair weather all day, by the look of it.";
}
export const fmtHour = (h) => `${String(Math.floor(h) % 24).padStart(2, "0")}:${h % 1 >= 0.5 ? "30" : "00"}`;

// Whether physics effects are allowed: never in a timed run, a race lobby or ashore.
export function effectsAllowed(g) {
  return !(g.races?.run || g.races?.lobby || g.walker?.active || g.boat?.moored || g.boat?.swimming);
}

// How much of a label or a rapid call `d` metres away still shows through
// fog of strength `fog` (0..1): all of it in clear air; in thick fog, full
// within about 22 m and gone by 45 m (in light fog the range is far longer).
export function fogFade(d, fog) {
  if (!(fog > 0.02)) return 1;
  const range = 45 + (1 - fog) ** 2 * 900;
  return clamp(2 - 2 * d / range, 0, 1);
}

export class Weather {
  constructor(game) {
    this.game = game;
    this.plan = null;
    this.local = { rain: 0, fog: 0, wind: 0 };   // what the player feels where they are
    this.swell = 0;
    this.announced = {};
    this.drops = null;
  }

  hour() { return (this.game.clock || 0) * 24; }
  today() {
    const g = this.game, day = Math.floor(g.dayCount || 0);
    if (!this.plan || this.plan.day !== day) this.plan = dayPlan(g.world?.seed ?? 1, day);
    return this.plan;
  }

  // How strongly the lake fog and the sea wind reach (x, z).
  fogReach(x, z) {
    const L = this.game.world?.lake;
    if (!L) return 0;
    const d = Math.hypot(x - L.cx, z - L.cz) - (L.R || 200);
    return clamp(1 - (d - 60) / 260, 0, 1);
  }
  windReach(x, z) {
    const lh = this.game.places?.landmarks?.find((l) => l.id === "lighthouse");
    if (!lh) return 0;
    return clamp(1 - (Math.hypot(x - lh.x, z - lh.z) - 450) / 450, 0, 1);
  }

  // Fog hides what is far off: game.js fades labels and rapid calls by this
  // (from where you are). Not during a lookout's reveal, where the fog lifts.
  fade(x, z) {
    const g = this.game, me = g.pos?.() || g.boat;
    if (!me || g.trails?.reveal) return 1;
    return fogFade(Math.hypot(x - me.x, z - me.z), this.local.fog);
  }
  // Labels are rows of 8 (x, y, z, size, r, g, b, alpha): fade their alpha.
  fadeLabels(rows) {
    if (!(this.local.fog > 0.02) || this.game.trails?.reveal) return;
    const v = rows.view();
    for (let o = 0; o < v.length; o += 8) v[o + 7] *= this.fade(v[o], v[o + 2]);
  }

  // Greys the light (game.js scales the sun and tints the clouds by this).
  overcast() { return clamp(this.local.rain * 0.85 + this.local.fog * 0.45, 0, 1); }

  tick(dt) {
    const g = this.game, b = g.pos?.() || g.boat;
    if (!b) return;
    const plan = this.today(), h = this.hour(), w = weatherAt(plan, h);
    const target = { rain: w.rain, fog: w.fog * this.fogReach(b.x, b.z), wind: w.wind * this.windReach(b.x, b.z) };
    for (const k of ["rain", "fog", "wind"]) this.local[k] += (target[k] - this.local[k]) * clamp(dt * 0.5, 0, 1);
    this.swell = swellAt(plan, h);
    this.announce();
    if (!effectsAllowed(g)) return;
    const boat = g.boat, cur = boat.current;
    // The sea wind: gusts across open water (not in the river's channel).
    if (this.local.wind > 0.05 && cur && cur.cls <= 1) {
      const open = cur.hit ? 0.4 : 1, a = this.local.wind * gust(g.time) * 0.85 * open;
      boat.vx += Math.cos(plan.windDir) * a * dt; boat.vz += Math.sin(plan.windDir) * a * dt;
      if (a > 0.45) g.life?.felt?.("wind");
    }
    // High water: the current pushes a little harder for a few hours after rain.
    if (this.swell > 0.02 && cur?.hit) {
      const k = 0.05 * this.swell;
      boat.vx += cur.vx * k * dt; boat.vz += cur.vz * k * dt;
    }
    if (this.local.rain > 0.5) g.life?.felt?.("rain");
    if (this.local.fog > 0.5) g.life?.felt?.("fog");
  }

  // One toast when a spell starts where you are (contextual, then gone).
  announce() {
    track("first-use", { feature: "weather" });
    const g = this.game, a = this.announced, day = this.plan.day, say = (k, text) => {
      if (a[k] === day) return; a[k] = day; g.hud?.toast?.(text, 4.5);
    };
    if (this.local.rain > 0.3) say("rain", "Rain sets in. The rivers will rise a little.");
    if (this.local.fog > 0.35) say("fog", "Fog lies on Mirror Lake. Keep the shore close.");
    if (this.local.wind > 0.35) say("wind", "A sea wind gusts in. It pushes hard on open water.");
    if (this.swell > 0.5) say("swell", "The river is up after the rain: quicker water for a while.");
  }

  draw(R) {
    const g = this.game, cam = g.kit?.cam, t = g.time, w = g.world;
    if (!cam) return;
    const night = g.night || 0, lvl = g.detailLevel ?? 2;
    // Rain: streaks falling round the camera, rings on the water near the boat.
    const rain = this.local.rain;
    if (rain > 0.02) {
      const N = Math.round((60 + 80 * lvl) * rain), box = 34;
      if (!this.drops) { const rnd = mulberry32(77); this.drops = Array.from({ length: 260 }, () => [rnd(), rnd(), rnd()]); }
      const shade = 0.9 - night * 0.5;
      for (let k = 0; k < N; k++) {
        const [u, v, p] = this.drops[k];
        const x = cam.tx + (u - 0.5) * box * 2, z = cam.tz + (v - 0.5) * box * 2;
        const fall = (t * 1.6 + p) % 1, y = cam.ty + 16 - fall * 22;
        for (let s = 0; s < 5; s++) R.points.push(x, y + s * 0.22, z, 2.5, 0.05, shade * 0.82, shade * 0.88, shade, 0.65 * rain * (1 - s * 0.15), 0);
      }
      // A low grey deck over the sky.
      const deck = this.overcast();
      for (let k = 0; k < 28; k++) {
        const a = k * 2.399, r = 120 + (k * 53.3) % 260;
        R.points.push(cam.tx + Math.cos(a) * r, cam.ty + 70 + (k % 4) * 18, cam.tz + Math.sin(a) * r, 200, 90, 0.55 - night * 0.4, 0.57 - night * 0.4, 0.6 - night * 0.4, 0.45 * deck, POINT_SOFT);
      }
      const b = g.boat;
      for (let k = 0; k < Math.round(30 * rain); k++) {
        const [u, v, p] = this.drops[k + 100];
        const x = b.x + (u - 0.5) * 30, z = b.z + (v - 0.5) * 30, wl = waterAt(w, x, z);
        if (Number.isNaN(wl)) continue;
        const life = (t * 0.9 + p) % 1;
        for (let q = 0; q < 6; q++) {
          const a = q / 6 * Math.PI * 2, r = 0.1 + life * 0.7;
          R.points.push(x + Math.cos(a) * r, wl + 0.05, z + Math.sin(a) * r, 2, 0.07, 0.85, 0.92, 1, 0.55 * (1 - life) * rain, POINT_SOFT);
        }
      }
    }
    // Fog: soft banks drifting low over the water round the camera.
    const fog = this.local.fog;
    if (fog > 0.02) {
      const L = w.lake, base = L ? L.level : cam.ty - 2;
      const tone = 0.86 - night * 0.6;
      for (let k = 0; k < 110; k++) {
        const nearBank = k < 40, a = k * 2.399 + t * 0.01;
        const r = nearBank ? 8 + (k * 13.7) % 55 : 70 + (k * 37.7) % 170;
        const x = cam.tx + Math.cos(a) * r + Math.sin(t * 0.05 + k) * 6, z = cam.tz + Math.sin(a) * r;
        // Near wisps stay thin; the far banks build a wall that hides the far shore.
        R.points.push(x, base + 1 + (k % 5) * (nearBank ? 0.8 : 4), z, nearBank ? 80 : 220, nearBank ? 7 + (k % 5) * 2 : 40 + (k % 7) * 6, tone, tone + 0.02, tone + 0.04, (nearBank ? 0.22 : 0.62) * fog, POINT_SOFT);
      }
    }
    // Wind: whitecaps and spindrift on open water, blowing downwind.
    const wind = this.local.wind;
    if (wind > 0.05) {
      const b = g.boat, gu = gust(t), dir = this.plan.windDir, dx = Math.cos(dir), dz = Math.sin(dir);
      for (let k = 0; k < 70; k++) {
        const h = Math.sin(k * 12.9898) * 43758.5453, r = h - Math.floor(h);
        const life = (t * (0.35 + r * 0.3) + r * 5) % 1;
        const ox = (r - 0.5) * 70, oz = (((h * 7) % 1 + 1) % 1 - 0.5) * 70;
        const x = b.x + ox + dx * life * 8, z = b.z + oz + dz * life * 8, wl = waterAt(w, x, z);
        if (Number.isNaN(wl)) continue;
        R.points.push(x, wl + 0.1 + life * 0.5 * gu, z, 5, 0.35 + gu * 0.5, 0.95, 0.97, 1, 0.8 * wind * gu * Math.sin(life * Math.PI), POINT_SOFT);
        if (k % 3 === 0) R.points.push(x - dx * 0.8, wl + 0.06, z - dz * 0.8, 4, 0.6 + gu * 0.6, 0.92, 0.96, 1, 0.45 * wind * gu, POINT_SOFT);
      }
    }
  }

  // The HUD's small weather chip, shown only when there is weather.
  chip() {
    const L = this.local;
    if (L.rain > 0.3) return { icon: "rain", title: "Rain" };
    if (L.fog > 0.3) return { icon: "fog", title: "Fog" };
    if (L.wind > 0.3) return { icon: "wind", title: "Sea wind" };
    if (this.swell > 0.3) return { icon: "swell", title: "High water" };
    return null;
  }
}
