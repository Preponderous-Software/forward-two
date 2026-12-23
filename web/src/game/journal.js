// The River Journal: places found, feats done, pay earned, and the map's
// explored cells. Saved through Save.
import { seaAt } from "../world/coast.js";
import { reached } from "./reached.js";
export const FEATS = [
  { id: "first-rapid", name: "First Rapid", text: "Run any rapid.", icon: "wave" },
  { id: "clean-line", name: "Clean Line", text: "Run a class III+ rapid with no misses.", icon: "line" },
  { id: "throat", name: "Through the Throat", text: "Run the Throat without swimming.", icon: "throat" },
  { id: "falls", name: "Over the Falls", text: "Go over the High Falls in your boat.", icon: "falls" },
  { id: "swim", name: "Swimmer", text: "Swim a rapid. Everyone does.", icon: "swim" },
  { id: "flow", name: "In the Line", text: "Fill the flow meter.", icon: "flow" },
  { id: "night", name: "Night Paddler", text: "Paddle for two minutes after dark.", icon: "moon" },
  { id: "camps", name: "Every Camp", text: "Visit all eight camps.", icon: "tent" },
  { id: "landmarks", name: "Cartographer", text: "Find every landmark.", icon: "map" },
  { id: "courier", name: "Courier", text: "Deliver five loads.", icon: "crate" },
  { id: "gold", name: "Gold Medal", text: "Win gold on any race course.", icon: "medal" },
  { id: "sea", name: "Source to Sea", text: "Reach the sea after starting at Tarn Spring.", icon: "sea" },
  // 0.2.0: ids are saved, so never rename one.
  { id: "gentle", name: "Gentle Hands", text: "Deliver a fragile load on time without a scratch.", icon: "egg" },
  { id: "uphill", name: "Against the Current", text: "Deliver an upstream load on time.", icon: "upstream" },
  { id: "rush", name: "Beat the Clock", text: "Deliver a rush job on time.", icon: "clock" },
  { id: "night-run", name: "Lantern Run", text: "Finish a job on time after dark.", icon: "lantern" },
  { id: "passenger", name: "Ferryman", text: "Get a passenger to their stop on time and happy.", icon: "person" },
  { id: "survey", name: "Surveyor", text: "Sketch a landmark and bring it back.", icon: "sketch" },
  { id: "three-rivers", name: "Three Rivers", text: "Paddle the Long Water, the Brightwater and the Coldwater.", icon: "rivers" },
  { id: "fleet", name: "Full Fleet", text: "Own all four boats.", icon: "boats" },
  { id: "kitted", name: "Well Kitted", text: "Fit every piece of gear.", icon: "patch" },
  { id: "descent", name: "The Long Way Down", text: "Finish the Descent race.", icon: "descent" },
  { id: "podium", name: "On the Podium", text: "Win a medal on every race course.", icon: "podium" },
  { id: "golden", name: "Golden Water", text: "Win gold on every race course.", icon: "medal" },
  { id: "beachcomber", name: "Beachcomber", text: "Pick up every river find.", icon: "bottle" },
  { id: "keeper", name: "Keeper of the Long Water", text: "Finish Wren's letters.", icon: "lighthouse" },
  { id: "lightkeeper", name: "Lightkeeper", text: "Restore Saltmouth Light, every stage.", icon: "lantern" },
  // 0.3.0: weather and the keepers' errands (game/life.js).
  { id: "weathered", name: "Weathered", text: "Paddle through rain, lake fog and the sea wind.", icon: "cloud" },
  { id: "good-neighbour", name: "Good Neighbour", text: "Run five errands for the camp keepers.", icon: "person" },
  { id: "pennant", name: "Flying Colours", text: "Earn a camp's pennant: three stars of goodwill.", icon: "pennant" },
  { id: "light-runner", name: "Light Runner", text: "Get lamp oil to Saltmouth Light before midnight.", icon: "lighthouse" },
  // 0.3.0 camp life (game/ashore.js; badge art in ui/fishart.js).
  { id: "first-catch", name: "First Catch", text: "Land a fish.", icon: "rod" },
  { id: "camp-cook", name: "Camp Cook", text: "Cook a meal at a camp fire.", icon: "pot" },
  { id: "five-waters", name: "Five Waters", text: "Catch a fish in all three rivers, Mirror Lake and the sea.", icon: "fishes" },
  { id: "ironjaw", name: "Ironjaw", text: "Land the old pike of Mirror Lake.", icon: "ironjaw" },
  // 0.4.0: the fishmonger and fishing from the boat.
  { id: "fishmonger", name: "Fishmonger", text: "Sell ten fish at the Saltmouth market.", icon: "scales" },
  { id: "boat-catch", name: "Over the Side", text: "Land a fish from your boat.", icon: "boatrod" },
  // 0.5.0: tackle and boat paint (game/tackle.js; badge art in ui/tackleart.js).
  { id: "angler-kit", name: "Well Kitted Angler", text: "Own every rod and every lure.", icon: "tacklebox" },
  { id: "fresh-paint", name: "Fresh Paint", text: "Paint your boat at a boat rack.", icon: "paintpot" },
  // 0.5.0: the coast past Saltmouth (game/tide.js; badge art there too).
  { id: "low-water", name: "Low Water", text: "Paddle right through a sea cave at low tide.", icon: "seacave" },
  { id: "coastwise", name: "Coastwise", text: "Find every cove, island and cave on the coast.", icon: "tide" },
  // 0.5.0: the source-to-sea expedition (game/expedition.js; badge art in ui/expedition-art.js).
  { id: "expedition", name: "Expedition", text: "Paddle source to sea as an expedition, camping each night.", icon: "pack" },
  { id: "expedition-gold", name: "Gold Expedition", text: "Finish an expedition with a gold medal.", icon: "compass" },
];

export class Journal {
  constructor(game) {
    this.game = game;
    this.found = new Set();
    this.feats = new Set();
    this.visited = new Set();
    this.pay = 0;
    this.deliveries = 0;
    this.nightTime = 0;
    this.explored = new Uint8Array(64 * 64);
    this.fromSource = false;
  }

  has(id) { return this.found.has(id); }

  restore(data) {
    if (!data) return;
    (data.found || []).forEach((id) => this.found.add(id));
    (data.feats || []).forEach((id) => this.feats.add(id));
    (data.visited || []).forEach((id) => this.visited.add(id));
    this.pay = data.pay || 0; this.deliveries = data.deliveries || 0;
    if (data.explored) { try { const s = atob(data.explored); for (let i = 0; i < s.length && i < this.explored.length; i++) this.explored[i] = s.charCodeAt(i); } catch (_) { /* keep blank */ } }
    this.fromSource = !!data.fromSource;
    if (typeof data.night === "number" && data.night >= 0) this.nightTime = data.night;
  }

  data() {
    let s = ""; for (const v of this.explored) s += String.fromCharCode(v);
    return { found: [...this.found], feats: [...this.feats], visited: [...this.visited], pay: this.pay, deliveries: this.deliveries, explored: btoa(s), fromSource: this.fromSource, night: Math.round(this.nightTime) };
  }

  discover(p) {
    if (this.found.has(p.id)) return;
    this.found.add(p.id);
    if (p.id === "lighthouse") reached("reached-saltmouth");
    const g = this.game;
    g.hud.discovery(p);
    this.earn(p.kind ? 15 : 10, null);
    if (p.id === "spring") this.fromSource = true;
    const { CAMPS, LANDMARKS } = g.placesDefs;
    if (LANDMARKS.every((l) => this.found.has(l.id))) this.feat("landmarks");
    if (CAMPS.every((c) => this.found.has(c.id))) this.feat("camps");
    g.save?.soon();
  }

  visitCamp(c) { this.visited.add(c.id); }

  feat(id) {
    if (this.feats.has(id)) return;
    this.feats.add(id);
    if (id === "first-rapid") reached("first-rapid");
    if (id === "lightkeeper") reached("light-restored");
    const f = FEATS.find((x) => x.id === id);
    if (f) { this.game.hud.featCard(f); this.earn(25, null); this.game.audio?.bark?.("clean"); }
    this.game.save?.soon();
  }

  earn(n, why) { this.pay += n; if (why) this.game.hud.toast(`+${n} pay · ${why}`); }

  onRapid(rapid, stats, boat) {
    this.feat("first-rapid");
    if (rapid.cls >= 3 && stats.miss === 0 && stats.perfect + stats.good >= 3) { this.feat("clean-line"); this.game.audio?.bark?.("clean"); }
    if (rapid.name === "The Throat" && boat.flips === (this.throatFlips ?? boat.flips)) this.feat("throat");
    this.throatFlips = boat.flips;
    this.game.jobs?.onRapid?.(rapid, stats);
  }
  onDrop(h) { if (h > 8) this.feat("falls"); }
  onFlow() { this.feat("flow"); }
  onFlip() { this.feat("swim"); }

  tick(dt) {
    const g = this.game, b = g.pos(), w = g.world;
    const i = Math.floor(b.x / w.size * 64), j = Math.floor(b.z / w.size * 64);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, jj = j + dj;
      if (ii >= 0 && jj >= 0 && ii < 64 && jj < 64) this.explored[jj * 64 + ii] = 1;
    }
    if (g.night > 0.6 && !g.walker?.active && Math.hypot(b.vx, b.vz) > 0.5) { this.nightTime += dt; if (this.nightTime > 120) this.feat("night"); }
    // 0.5.0: on the sea (seaAt). The old test (no river under the boat) never passed: every cell has a nearest river sample.
    if (this.fromSource && !g.walker?.active && w.water && w.tidal && seaAt(w, b.x, b.z) && b.x + b.z > w.size * 1.82) { this.feat("sea"); }
    if (!g.walker?.active && b.current?.hit?.river.id === "long" && b.current.hit.sample.s < 40) this.fromSource = true;
  }
}
