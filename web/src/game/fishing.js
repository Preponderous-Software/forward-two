// Camp life, the pure part: which fish live in which water, the bite and the
// fight (a small state machine the tests drive with a seeded random), what
// grows by the camps, and what the fire can cook. No DOM, no imports.

export const WATERS = {
  long: { name: "the Long Water" },
  bright: { name: "the Brightwater" },
  cold: { name: "the Coldwater" },
  lake: { name: "Mirror Lake" },
  sea: { name: "the sea at Saltmouth" },
};

// when: "any", "day", "dusk" (dusk and dawn), "night". odds: relative chance.
// kg: [min, max]. pull: how hard it surges (0..1). art: body, belly, fin, spots, shape.
// Ids are saved: never rename one.
export const SPECIES = [
  { id: "brown-trout", name: "Brown Trout", waters: ["long", "bright"], when: "any", odds: 5, kg: [0.3, 2.2], pull: 0.5, art: { body: "#9a7a3c", belly: "#f1dca0", fin: "#6b5326", spots: "#3b2a14", shape: "trout" }, text: "Speckled and wary. Takes a fly at the edge of the current." },
  { id: "grayling", name: "Grayling", waters: ["long"], when: "day", odds: 4, kg: [0.2, 1.2], pull: 0.35, art: { body: "#8c97a6", belly: "#dfe4ea", fin: "#7b4fa0", spots: "#2b3240", shape: "sail" }, text: "The lady of the stream, with a sail for a fin." },
  { id: "eel", name: "Silver Eel", waters: ["long", "lake"], when: "night", odds: 3, kg: [0.4, 2.0], pull: 0.7, art: { body: "#5d6a4a", belly: "#c9cfb4", fin: "#4a5538", spots: null, shape: "eel" }, text: "Comes out after dark. Fights to the last inch." },
  { id: "rainbow-trout", name: "Rainbow Trout", waters: ["bright"], when: "any", odds: 5, kg: [0.3, 2.5], pull: 0.55, art: { body: "#7f9a7a", belly: "#f3e7d8", fin: "#c96b7c", spots: "#2f3a2a", shape: "trout", stripe: "#e0607a" }, text: "A pink stripe from gill to tail. Loves the riffles." },
  { id: "dace", name: "Dace", waters: ["bright", "long"], when: "day", odds: 4, kg: [0.05, 0.35], pull: 0.15, art: { body: "#b7c3c8", belly: "#eef2f3", fin: "#c9b48a", spots: null, shape: "minnow" }, text: "Small, quick and silver. A good bait, a better supper." },
  { id: "golden-trout", name: "Golden Trout", waters: ["bright"], when: "dusk", odds: 0.8, kg: [0.4, 1.6], pull: 0.6, art: { body: "#e0a52a", belly: "#f6d05c", fin: "#d2502c", spots: "#5b3a10", shape: "trout", stripe: "#d2502c" }, text: "Rare as sunlight in a gorge. Rises only at dusk." },
  { id: "char", name: "Arctic Char", waters: ["cold"], when: "any", odds: 5, kg: [0.4, 3.0], pull: 0.5, art: { body: "#4f6a73", belly: "#e2683a", fin: "#e2683a", spots: "#f2d9c2", shape: "trout" }, text: "Red-bellied, cold-blooded, glad of the Coldwater." },
  { id: "cutthroat", name: "Cutthroat Trout", waters: ["cold", "long"], when: "any", odds: 3, kg: [0.3, 2.0], pull: 0.5, art: { body: "#8f8a52", belly: "#efe2b2", fin: "#b84a3a", spots: "#2f2a14", shape: "trout", throat: "#d63b2c" }, text: "A red slash under the jaw, like a dare." },
  { id: "burbot", name: "Burbot", waters: ["cold", "lake"], when: "night", odds: 2, kg: [0.6, 3.5], pull: 0.45, art: { body: "#6a5d3e", belly: "#c7b98d", fin: "#4f452d", spots: "#3c331f", shape: "eel" }, text: "The freshwater cod. Bites in the dark and the cold." },
  { id: "perch", name: "Perch", waters: ["lake"], when: "day", odds: 6, kg: [0.1, 1.0], pull: 0.3, art: { body: "#8aa04a", belly: "#efe8b8", fin: "#e0662c", spots: null, bars: "#3d4a1c", shape: "perch" }, text: "Striped and greedy. Bites at anything that moves." },
  { id: "pike", name: "Pike", waters: ["lake"], when: "any", odds: 3, kg: [1.5, 7.0], pull: 0.8, art: { body: "#5d7a3c", belly: "#e6e2b0", fin: "#8a6a2a", spots: "#e6e2a0", shape: "pike" }, text: "A long green ambush. Mind your fingers." },
  { id: "old-pike", name: "Old Ironjaw", waters: ["lake"], when: "dusk", odds: 0.35, kg: [9, 14], pull: 1, surge: 0.12, art: { body: "#3f5530", belly: "#cfc890", fin: "#6b5326", spots: "#d8d290", shape: "pike", scar: true }, text: "The pike of Mirror Lake. Older than the dock, and twice as stubborn." },
  { id: "mackerel", name: "Mackerel", waters: ["sea"], when: "day", odds: 6, kg: [0.2, 0.9], pull: 0.4, art: { body: "#3a8a8c", belly: "#e8eef0", fin: "#2c5a66", spots: null, bars: "#123c48", shape: "minnow" }, text: "Tiger-striped and in a hurry. They come in shoals." },
  { id: "sea-bass", name: "Sea Bass", waters: ["sea"], when: "any", odds: 4, kg: [0.6, 4.0], pull: 0.65, art: { body: "#8e9aa4", belly: "#eef0f2", fin: "#5e6a74", spots: null, shape: "perch" }, text: "Silver and stubborn. Hunts the surf by the light." },
  { id: "flounder", name: "Flounder", waters: ["sea"], when: "any", odds: 3, kg: [0.3, 1.8], pull: 0.3, art: { body: "#8a7a5a", belly: "#efe6d0", fin: "#6e5f40", spots: "#d07a3a", shape: "flat" }, text: "A flat fish that lies on the sand and looks up." },
  { id: "salmon", name: "Silver Salmon", waters: ["sea", "long"], when: "dusk", odds: 1.4, kg: [2.5, 8.0], pull: 0.9, art: { body: "#8fa3b4", belly: "#f4f6f8", fin: "#5a6c7c", spots: "#2c3a48", shape: "trout" }, text: "Home from the sea, running up the river it was born in." },
  { id: "boot", name: "Old Boot", waters: ["long", "bright", "cold", "lake", "sea"], when: "any", odds: 0.6, kg: [0.8, 0.8], pull: 0.05, junk: true, art: { body: "#4a3626", belly: "#2c1f14", fin: "#8a6a48", spots: null, shape: "boot" }, text: "Somebody's. Not yours. It stays in the log anyway." },
];
export const SPECIES_BY_ID = Object.fromEntries(SPECIES.map((s) => [s.id, s]));

// The part of the day: "night", "dusk" (dawn or dusk) or "day". hour 0..24.
export function dayPart(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h < 5 || h >= 21.5) return "night";
  if (h < 7.5 || h >= 19) return "dusk";
  return "day";
}

// Who might bite here and now, with their odds.
export function catchable(water, hour) {
  const part = dayPart(hour);
  return SPECIES.filter((s) => s.waters.includes(water) && (s.when === "any" || s.when === part || (s.when === "night" && part === "dusk" && s.odds >= 2)));
}

// lure (0.5.0, optional; game/tackle.js LURES): { odds: { speciesId: factor } }
// scales each species' odds. Without one the odds are exactly as before.
export function pickSpecies(water, hour, rnd = Math.random, lure = null) {
  const pool = catchable(water, hour);
  if (!pool.length) return SPECIES_BY_ID.boot;
  const odds = (s) => s.odds * (lure?.odds?.[s.id] ?? 1);
  const total = pool.reduce((a, s) => a + odds(s), 0);
  let r = rnd() * total;
  for (const s of pool) { r -= odds(s); if (r < 0) return s; }
  return pool[pool.length - 1];
}

// Heavier fish are rarer: weight skews toward the light end.
export function weightFor(sp, rnd = Math.random) {
  const [a, b] = sp.kg, u = rnd();
  return Math.round((a + (b - a) * u * u) * 100) / 100;
}

// The bite and the fight.
//   wait   bobber out; a bite comes after a few seconds
//   nibble the bobber twitches (striking now spooks the fish)
//   bite   the bobber goes under: strike within the window
//   fight  hold to reel; keep the tension in the zone
//   landed / snapped / lost / spooked / missed: over
export const FIGHT = {
  zone: [0.32, 0.78],     // the sweet spot of the tension meter
  window: 0.85,           // seconds to strike once the bobber dips
  snapAfter: 0.3,         // seconds at full tension before the line goes
  slackAfter: 2.2,        // seconds of slack line before the fish throws the hook
};

// rod and lure (0.5.0, optional; see game/tackle.js). rod: the fight's
// tuning, kept on the cast as `c.rod` for stepCast: { zone: [lo, hi],
// snapAfter, slackAfter, surge (scales how hard a surge lifts the tension),
// reel (scales reeling speed), reelSmall (reel for fish under 1 kg) }; any
// key left out keeps the FIGHT default. lure: { odds, duskBite } (duskBite
// scales the wait for a bite at dusk and dawn). Without them a cast is
// exactly what it was in 0.4.1: the same random numbers, the same fight.
export function newCast(rnd = Math.random, { water = "long", hour = 12, bonus = 0, rod = null, lure = null } = {}) {
  const sp = pickSpecies(water, hour, rnd, lure);
  const dusk = lure?.duskBite && dayPart(hour) === "dusk" ? lure.duskBite : 1;
  return {
    state: "wait", t: 0, sp, kg: weightFor(sp, rnd), water,
    biteAt: (2.2 + rnd() * 4.5 * (1 - bonus * 0.4)) * dusk, nibbles: rnd() < 0.6 ? 1 + Math.floor(rnd() * 2) : 0,
    tension: 0.3, dist: 1, hot: 0, slack: 0, surge: 0, nextSurge: 1.2 + rnd() * 1.5, rnd,
    ...(rod ? { rod } : {}),
  };
}

// The tension band, snap and slack times, surge and reel scales for this
// cast's rod (the FIGHT defaults when it has none).
export function fightOf(c) {
  const r = c?.rod || {};
  return {
    zone: r.zone || FIGHT.zone, snapAfter: r.snapAfter ?? FIGHT.snapAfter, slackAfter: r.slackAfter ?? FIGHT.slackAfter,
    surge: r.surge ?? 1, reel: (c && c.kg < 1 ? r.reelSmall ?? r.reel : r.reel) ?? 1,
  };
}

// Advance by dt. reeling: the reel button is held. Returns the cast.
export function stepCast(c, dt, reeling = false) {
  if (isOver(c)) return c;
  c.t += dt;
  if (c.state === "wait") {
    if (c.nibbles > 0 && c.t >= c.biteAt - 0.9 * c.nibbles) { c.state = "nibble"; c.nibbleEnd = c.t + 0.5; }
    else if (c.t >= c.biteAt) { c.state = "bite"; c.biteEnd = c.t + FIGHT.window; }
  } else if (c.state === "nibble") {
    if (c.t >= c.nibbleEnd) { c.nibbles--; c.state = "wait"; }
  } else if (c.state === "bite") {
    if (c.t >= c.biteEnd) c.state = "missed";
  } else if (c.state === "fight") {
    const sp = c.sp, heavy = 0.6 + Math.min(1.2, c.kg / 4), F = fightOf(c);
    // The fish surges now and then; harder fish more often.
    if (c.surge > 0) c.surge -= dt;
    else if ((c.nextSurge -= dt) <= 0) { c.surge = 0.5 + c.rnd() * 0.7 * (0.5 + sp.pull); c.nextSurge = 1.0 + c.rnd() * 2.2 * (1.2 - sp.pull * 0.6); }
    const surging = c.surge > 0;
    // A surge lifts the tension; letting go of the reel must still bring it
    // down (or nearly), so a careful angler can ride out any surge. Before
    // 0.4.1 a pike's surge (pull 0.8) climbed +0.52/s with the reel let go and
    // snapped the line from anywhere in the green. `sp.surge` is a legend's
    // extra: Old Ironjaw comes in only if the line is kept in the lower green.
    // A rod (0.5.0) scales the surge by F.surge and the reel by F.reel (1 without one).
    c.tension += dt * ((reeling ? 0.85 : -0.75) + (surging ? (0.45 + sp.pull * 0.45 + (sp.surge || 0)) * F.surge : 0.05));
    c.tension = Math.max(0, Math.min(1, c.tension));
    const inZone = c.tension >= F.zone[0] && c.tension <= F.zone[1];
    if (reeling) c.dist -= dt * (inZone ? 0.24 : 0.07) / heavy * (surging ? 0.3 : 1) * F.reel;
    if (surging && !reeling) c.dist = Math.min(1, c.dist + dt * 0.05 * sp.pull);
    c.hot = c.tension >= 0.995 ? c.hot + dt : 0;
    c.slack = c.tension <= 0.06 ? c.slack + dt : 0;
    if (c.dist <= 0) { c.dist = 0; c.state = "landed"; }
    else if (c.hot >= F.snapAfter) c.state = "snapped";
    else if (c.slack >= F.slackAfter) c.state = "lost";
  }
  return c;
}

// The player strikes (E, the button, or a fresh press of reel).
export function strike(c) {
  if (c.state === "bite") { c.state = "fight"; c.tension = 0.45; c.t0 = c.t; return "hooked"; }
  if (c.state === "nibble" || c.state === "wait") { c.state = "spooked"; return "spooked"; }
  return null;
}

export const isOver = (c) => ["landed", "snapped", "lost", "spooked", "missed"].includes(c.state);
export const inZone = (t, zone = FIGHT.zone) => t >= zone[0] && t <= zone[1];

// Forage: what grows by the camps. Saltmouth's shore gives samphire.
export const FORAGE = {
  berries: { name: "Blackberries", one: "a handful of blackberries", colour: [0.42, 0.1, 0.32] },
  mushrooms: { name: "Chanterelles", one: "chanterelles", colour: [0.96, 0.7, 0.2] },
  herbs: { name: "Wild thyme", one: "wild thyme", colour: [0.7, 0.55, 0.95] },
  samphire: { name: "Samphire", one: "samphire", colour: [0.45, 0.8, 0.35] },
};

// Perks a meal gives on the river. Effects live in game/ashore.js.
export const PERKS = {
  steady: { name: "Steady", text: "Balance comes back twice as fast." },
  hearty: { name: "Hearty", text: "Knocks cost a quarter less." },
  mend: { name: "Mending", text: "The hull patches slowly on flat water." },
};

// need: { fish: n, berries: n, ... }; "forage" counts any forage.
// minutes: how long the perks last, in real minutes of play.
export const RECIPES = [
  { id: "stick-fish", name: "Fish on a stick", need: { fish: 1 }, perks: ["steady"], minutes: 6, text: "Charred skin, flaky inside." },
  { id: "bramble-tea", name: "Bramble tea", need: { berries: 1, herbs: 1 }, perks: ["mend"], minutes: 6, text: "Sweet and sharp. Warms the hands." },
  { id: "forager-stew", name: "Forager's stew", need: { mushrooms: 1, forage: 2 }, perks: ["hearty"], minutes: 7, text: "Whatever the woods gave, in one pot." },
  { id: "river-supper", name: "River supper", need: { fish: 1, forage: 2 }, perks: ["steady", "hearty"], minutes: 10, text: "Fish, greens and berries. Paddlers sing after this one." },
  { id: "fish-feast", name: "Fisher's feast", need: { fish: 3 }, perks: ["steady", "hearty", "mend"], minutes: 12, text: "A fire, three fish and nowhere to be." },
];

const FORAGE_KINDS = Object.keys(FORAGE);

// Can these supplies make the recipe? pantry: {berries: n, ...}; fish: count.
export function canCook(r, pantry, fish) {
  return (r.need.fish || 0) <= fish && useForage(r, pantry) !== null;
}

// Takes what the recipe needs from the pantry (named kinds first, then the
// most plentiful). Returns the new pantry, or null if it can't be cooked.
export function useForage(r, pantry) {
  const p = Object.fromEntries(FORAGE_KINDS.map((k) => [k, pantry[k] || 0]));
  let named = 0;
  for (const k of FORAGE_KINDS) { const n = r.need[k] || 0; if (p[k] < n) return null; p[k] -= n; named += n; }
  let more = r.need.forage || 0;   // "forage": that many more, of any kind
  while (more > 0) {
    const k = FORAGE_KINDS.reduce((a, b) => (p[b] > p[a] ? b : a));
    if (p[k] <= 0) return null;
    p[k]--; more--;
  }
  return p;
}

// Each camp's cook wants one fish a day. Deterministic by camp and day.
export function cookWants(campIndex, day, water) {
  const pool = SPECIES.filter((s) => !s.junk && s.odds >= 1 && s.waters.includes(water));
  if (!pool.length) return null;
  const h = ((campIndex + 1) * 2654435761 + (day + 7) * 40503) >>> 0;
  const sp = pool[h % pool.length];
  return { species: sp.id, pay: 18 + Math.round(12 / Math.max(0.5, sp.odds) + sp.pull * 10) };
}

// ---- the fishmonger at Saltmouth (0.4.0) ----
// What a fish fetches: rarer species are worth more, and bigger ones more
// again (by the square root of the weight, so a monster pike is a prize, not
// a fortune). The old boot fetches a coin out of pity. `wanted` doubles it.
export function fishPrice(sp, kg, wanted = false) {
  if (!sp) return 0;
  if (sp.junk) return 1;
  const base = 3 + 12 / Math.sqrt(Math.max(0.3, sp.odds));
  return Math.max(2, Math.round(base * (1 + Math.sqrt(Math.max(0, kg))) * (wanted ? 2 : 1)));
}

// The fish the market is short of today (any water, not junk, not legendary):
// it fetches double. Changes each day; the same for every player.
export function marketWants(day) {
  const pool = SPECIES.filter((s) => !s.junk && s.odds >= 1);
  const h = ((day + 3) * 2246822519 + 3266489917) >>> 0;
  return pool[h % pool.length].id;
}
