// Source to sea: the expedition's rules, pure (no DOM, no world), so the tests
// can run them in Node. game/expedition.js is the part that watches the boat,
// draws the fire and the notice, and talks to the HUD and the save.
//
// The run: start at Tarn Hut, paddle the Long Water to Saltmouth and the sea,
// camping every night. Food runs down through the day (rations from the pack,
// or a meal cooked at any fire); paddling tires you (a night's camp restores
// you). Running out never ends the run: a hungry paddler pulls weaker, a
// weary one wobbles. Each night closes a stage with a line in the logbook.

const fin = (v) => typeof v === "number" && Number.isFinite(v);
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const int = (v, lo = 0, hi = 1e6) => (fin(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : lo);

export const PACK_MAX = 6;              // slots in the pack
export const MIN_RANK = 1;              // Deckhand: the notice at Tarn Hut opens
export const START_CAMP = "tarn";       // where the run begins
export const SEA_F = 0.925;             // fraction of the Long Water: Saltmouth's landing and the sea
export const FOOD_PER_HOUR = 0.09;      // of a full belly, per in-game hour awake
export const STAMINA_PER_HOUR = 0.07;   // per in-game hour on the water
export const HUNGRY_TIRES = 1.8;        // a hungry paddler tires this much faster
export const AUTO_EAT = 0.12;           // eat from the pack when food falls below this
export const EVENING_REST = 0.3;        // stamina back from resting until evening
export const ROUGH_NIGHT = 0.3;         // stamina lost to a night on the water without a camp
export const MAX_STAGES = 30;

// What goes in the pack. Oatcakes are bought at Tarn Hut; fish are smoked
// from the creel; forage is anything picked round the camps.
export const RATIONS = {
  oatcakes: { name: "Oatcakes", food: 0.4, price: 4, text: "Bought at Tarn Hut. Dry, filling, keeps for ever." },
  fish: { name: "Smoked fish", food: 0.55, price: 0, text: "A fish from your creel, smoked over the hut's stove." },
  forage: { name: "Trail forage", food: 0.2, price: 0, text: "Something picked round a camp. A snack, not a meal." },
};

export const WX = ["clear", "rain", "fog", "wind"];
export const MEDALS = ["gold", "silver", "bronze"];
export const MEDAL_PAY = { gold: 150, silver: 100, bronze: 60 };

// ---------------------------------------------------------------- state

export function emptyStage() { return { rapids: 0, clean: 0, swims: 0, fish: 0, wx: { rain: 0, fog: 0, wind: 0 }, hungry: false }; }

// A new run, starting at `from` metres along the Long Water on game day `day`.
export function newRun(from, day, pack = []) {
  return { food: 1, stamina: 1, pack: pack.slice(0, PACK_MAX), far: from, from, stageFrom: from, startDay: day, lastDay: day, stages: [], cur: emptyStage(), rough: 0, wild: 0, meals: 0 };
}

// What the save keeps: the run in progress (or null), how many finished, the
// best finish and the last logbook.
export function emptyExpedition() { return { active: null, done: 0, best: null, last: null }; }

const okId = (s) => typeof s === "string" && /^[a-z0-9-]{1,24}$/.test(s);

export function cleanPackItem(p) {
  if (!isObj(p) || !RATIONS[p.k]) return null;
  if (p.k === "fish") return okId(p.id) ? { k: "fish", id: p.id, kg: fin(p.kg) && p.kg > 0 ? Math.min(p.kg, 50) : 0.5 } : null;
  if (p.k === "forage") return okId(p.id) ? { k: "forage", id: p.id } : null;
  return { k: p.k };
}

export function cleanStage(s) {
  if (!isObj(s)) return null;
  return {
    day: int(s.day, 1, 999), m: Math.round(fin(s.m) && s.m > 0 ? Math.min(s.m, 1e5) : 0),
    rapids: int(s.rapids, 0, 999), clean: int(s.clean, 0, 999), swims: int(s.swims, 0, 999), fish: int(s.fish, 0, 999),
    wx: WX.includes(s.wx) ? s.wx : "clear", camp: okId(s.camp) ? s.camp : null, hungry: !!s.hungry,
  };
}

function cleanStages(a) { return Array.isArray(a) ? a.map(cleanStage).filter(Boolean).slice(0, MAX_STAGES) : []; }

function cleanRun(r) {
  if (!isObj(r)) return null;
  const far = fin(r.far) && r.far >= 0 ? r.far : 0;
  const from = fin(r.from) && r.from >= 0 ? Math.min(r.from, far) : 0;
  const c = isObj(r.cur) ? r.cur : {};
  const wx = isObj(c.wx) ? c.wx : {};
  const out = {
    food: fin(r.food) ? clamp01(r.food) : 1, stamina: fin(r.stamina) ? clamp01(r.stamina) : 1,
    pack: Array.isArray(r.pack) ? r.pack.map(cleanPackItem).filter(Boolean).slice(0, PACK_MAX) : [],
    far, from, stageFrom: fin(r.stageFrom) ? Math.min(far, Math.max(from, r.stageFrom)) : far,
    startDay: int(r.startDay), lastDay: int(r.lastDay, int(r.startDay)),
    stages: cleanStages(r.stages),
    cur: { rapids: int(c.rapids, 0, 999), clean: int(c.clean, 0, 999), swims: int(c.swims, 0, 999), fish: int(c.fish, 0, 999),
      wx: { rain: fin(wx.rain) ? Math.max(0, wx.rain) : 0, fog: fin(wx.fog) ? Math.max(0, wx.fog) : 0, wind: fin(wx.wind) ? Math.max(0, wx.wind) : 0 }, hungry: !!c.hungry },
    rough: int(r.rough, 0, 999), wild: int(r.wild, 0, 999), meals: int(r.meals, 0, 999),
    // A newer build's rations, kept aside (not eaten here) and written back.
  };
  const other = [...(Array.isArray(r.pack) ? r.pack.filter((p) => isObj(p) && !RATIONS[p.k]) : []), ...(Array.isArray(r.packOther) ? r.packOther.filter(isObj) : [])].slice(0, PACK_MAX);
  if (other.length) out.packOther = other;
  for (const [k, v] of Object.entries(r)) if (!(k in out) && k !== "packOther" && v !== undefined) out[k] = v;   // a newer build's keys
  return out;
}

function cleanLog(l) {
  if (!isObj(l) || !MEDALS.includes(l.medal)) return null;
  return { medal: l.medal, days: int(l.days, 1, 999), swims: int(l.swims, 0, 999), score: fin(l.score) ? Math.round(l.score) : 0, style: int(l.style, 0, 999), pay: int(l.pay, 0, 9999), stages: cleanStages(l.stages) };
}

// Repairs a saved `expedition` field piece by piece. Never throws. Keys this
// build does not know are kept, so a newer build's additions survive.
export function cleanExpedition(d) {
  const out = emptyExpedition();
  if (!isObj(d)) return out;
  for (const [k, v] of Object.entries(d)) if (!(k in out)) out[k] = v;
  out.active = cleanRun(d.active);
  out.done = int(d.done, 0, 9999);
  out.best = isObj(d.best) && MEDALS.includes(d.best.medal) ? { medal: d.best.medal, days: int(d.best.days, 1, 999), score: fin(d.best.score) ? Math.round(d.best.score) : 0 } : null;
  out.last = cleanLog(d.last);
  return out;
}

// ---------------------------------------------------------------- the day

// The hours that passed between two clock readings (fractions of a day). A
// jump of more than an hour is a rest or a shuttle, not time on the water.
export function hoursBetween(a, b) {
  if (!fin(a) || !fin(b)) return 0;
  const h = ((b - a + 1) % 1) * 24;
  return h > 1 ? 0 : h;
}

// Food and stamina over `hours` of play. onWater: paddling (or drifting).
// Returns {food, stamina} (the run is not changed).
export function drain(run, hours, onWater) {
  const food = clamp01(run.food - FOOD_PER_HOUR * hours);
  const tire = onWater ? STAMINA_PER_HOUR * hours * (run.food <= 0 ? HUNGRY_TIRES : 1) : 0;
  return { food, stamina: clamp01(run.stamina - tire) };
}

// Hungry: no food left. Weary: no stamina left. Both weaken the boat.
export function condition(run) { return { hungry: !!run && run.food <= 0, weary: !!run && run.stamina <= 0 }; }

// The boat's spec with hunger and weariness applied (a fresh object). A
// hungry crew pulls weaker; a weary one is slower to steer and easier to knock over.
export function weakSpec(spec, cond) {
  const s = { ...spec };
  if (cond.hungry) s.stroke *= 0.82;
  if (cond.weary) { s.stability *= 0.8; s.turn *= 0.9; }
  s.expKey = (cond.hungry ? "h" : "") + (cond.weary ? "w" : "");
  return s;
}

// Eat the most filling thing in the pack (or item i). Returns the item eaten or null.
export function eat(run, i = null) {
  if (!run.pack.length) return null;
  if (i == null) { let best = 0; run.pack.forEach((p, k) => { if (RATIONS[p.k].food > RATIONS[run.pack[best].k].food) best = k; }); i = best; }
  const [p] = run.pack.splice(i, 1);
  if (!p) return null;
  run.food = clamp01(run.food + RATIONS[p.k].food);
  return p;
}

// A meal cooked at any fire fills you up and lifts your spirits a little.
export function ateMeal(run) { run.food = 1; run.stamina = clamp01(run.stamina + 0.15); run.meals++; }

export function packItem(run, item) {
  const p = cleanPackItem(item);
  if (!p || run.pack.length >= PACK_MAX) return false;
  run.pack.push(p); return true;
}

// The weather the stage mostly had (seconds spent in each, over 30 s counts).
export function stageWeather(wx) {
  let best = "clear", bs = 30;
  for (const k of ["rain", "fog", "wind"]) if ((wx?.[k] || 0) > bs) { bs = wx[k]; best = k; }
  return best;
}

// Close the day's stage with a logbook line. camp: a camp id, "wild" for a
// fire on a bank, "sea" for the finish, or null for a night on the water.
export function closeStage(run, camp) {
  const c = run.cur;
  const st = cleanStage({ day: run.stages.length + 1, m: run.far - run.stageFrom, rapids: c.rapids, clean: c.clean, swims: c.swims, fish: c.fish, wx: stageWeather(c.wx), camp, hungry: c.hungry });
  run.stages.push(st);
  run.stageFrom = run.far; run.cur = emptyStage();
  if (camp === "wild") run.wild++;
  if (camp == null) run.rough++;
  return st;
}

// A late camp (after midnight, before morning) turns a rough night into a camped one.
export function lateCamp(run, camp) {
  const last = run.stages[run.stages.length - 1];
  if (!last || last.camp != null) return false;
  last.camp = camp; run.rough = Math.max(0, run.rough - 1);
  if (camp === "wild") run.wild++;
  return true;
}

// ---------------------------------------------------------------- the finish

export function totals(stages) {
  const t = { m: 0, rapids: 0, clean: 0, swims: 0, fish: 0 };
  for (const s of stages) for (const k of Object.keys(t)) t[k] += s[k];
  return t;
}

// Style: clean rapids, wild camps, fish and meals, up to 30.
export function styleOf(run) {
  const t = totals(run.stages);
  return Math.min(30, t.clean * 2 + run.wild * 3 + Math.min(8, t.fish) + Math.min(4, run.meals) * 2);
}

// The medal: two days is the pace; each extra day, swim and night on the
// water costs, and style earns some of it back.
export function score(run) {
  const days = run.stages.length, t = totals(run.stages);
  return 100 - 15 * Math.max(0, days - 2) - 8 * t.swims - 10 * run.rough + styleOf(run);
}
export function medalFor(points) { return points >= 85 ? "gold" : points >= 55 ? "silver" : "bronze"; }

// The logbook for a finished run (stages must include the last day).
export function finishLog(run) {
  const pts = score(run), medal = medalFor(pts), style = styleOf(run), t = totals(run.stages);
  return { medal, days: run.stages.length, swims: t.swims, score: pts, style, pay: MEDAL_PAY[medal] + style * 2, stages: run.stages.map((s) => ({ ...s })) };
}

export function betterThan(a, b) { return !b || MEDALS.indexOf(a.medal) < MEDALS.indexOf(b.medal) || (a.medal === b.medal && a.score > b.score); }

// ---------------------------------------------------------------- the route

// The stops along the Long Water (camps on its banks and Mirror Dock),
// as {id, name, s} in metres from the source, in order. camps: Places.camps.
export function routeStops(river, camps) {
  const S = river.samples, out = [];
  for (const c of camps) {
    let best = null, bd = Infinity;
    for (let i = 0; i < S.length; i += 2) { const d = (S[i].x - c.x) ** 2 + (S[i].z - c.z) ** 2; if (d < bd) { bd = d; best = S[i]; } }
    if (best && bd < 160 * 160) out.push({ id: c.id, name: c.name, s: best.s });
  }
  return out.sort((a, b) => a.s - b.s);
}

export function fmtDist(m) { return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`; }

// The NEXT line under the goal while a run is on. ctx: {hour, length, stops}.
export function nextLine(run, ctx) {
  const day = run.stages.length + 1, h = ctx.hour;
  const cond = condition(run);
  if (cond.hungry) return `Day ${day} · Hungry: eat from your pack or cook at a fire`;
  const sea = ctx.length * SEA_F;
  const stop = (ctx.stops || []).find((s) => s.s > run.far + 40 && s.s < sea - 40);
  const left = sea - run.far;
  if (h >= 21 || h < 5) return `Day ${day} · Night: camp at a camp's fire, or land on a bank and light one`;
  if (cond.weary) return `Day ${day} · Weary: make camp and rest until morning`;
  if (h >= 17.5) return `Day ${day} · Make camp before dark${stop ? `: ${stop.name}, ${fmtDist(stop.s - run.far)}` : ""}, or a wild camp on any bank`;
  return `Day ${day} · ${stop ? `${stop.name} in ${fmtDist(stop.s - run.far)} · ` : ""}the sea in ${fmtDist(Math.max(0, left))}`;
}
