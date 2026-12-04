# Fun pass: ashore (camp life)

Session: Creel · branch `fun/ashore`

Going ashore used to mean walking to a menu. Now there are three things to do on land, and they feed back into the river.

## What's new

- **Bank fishing.** Walk to the water's edge anywhere (at a camp or along the bank) and face the water. "Cast a line" appears. The float lands, may twitch at a nibble (striking then spooks the fish) and goes under at a bite. Strike within about 0.85 s, then hold to reel: tension has to stay in the green band. Fish surge now and then, and holding the reel through a surge snaps the line; letting go rides it out (since 0.4.1, for every fish; before that a pike's surge snapped the line whatever you did). Old Ironjaw surges harder: keep the line in the lower green and it comes in after about two minutes. `tests/ashore.test.js` plays every species as a careful angler to keep this true. Slack for two seconds and the fish throws the hook. The rod bends, the float drifts in as you reel, and rings and spray mark the bite and the fight.
- **17 species** across five waters (Long Water, Brightwater, Coldwater, Mirror Lake, the sea at Saltmouth), by time of day: dusk-only golden trout and silver salmon, eels and burbot after dark, a rare legendary pike ("Old Ironjaw", Mirror Lake at dusk) and an old boot. Weights skew light, so a big one is an event. Rough water (class III+) refuses the cast: "find a pool, an eddy or the lake".
- **Catch log** in the River Journal: drawn fish tiles (silhouettes until caught; the hint says where and when to look), count and best weight. There is a catch card with the fish's drawing on each landing, and the first of each species pays 8.
- **Foraging.** Four plants grow round every camp: blackberries, chanterelles, wild thyme, and samphire on the Saltmouth shore. Ripe ones glint, and they regrow each half day (a rest skips to the next one).
- **The fire.** "Sit by the fire" opens the fire card: your creel, your forage, five recipes with drawings, the cook's wish, Rest and Camp menu. Cooking gives a perk on the river that wears off only while you paddle (6–12 min): **Steady** (balance comes back twice as fast on calm water), **Hearty** (knocks cost a quarter less) or **Mending** (the hull patches slowly on flat water). A chip under the HUD shows the active meal. Tap it for details.
- **The cook's wish:** each camp's cook wants one species of that camp's water per day, for 18–45 pay. This gives the species a purpose and a reason to visit other waters.
- **Feats:** First Catch, Camp Cook, Five Waters, Ironjaw.
- The first time you step ashore with an empty log, a "Camp life" card explains all three.

## Controls / touch path

| | Keyboard | Touch | Pad |
|---|---|---|---|
| Cast, pick, sit by the fire | E | prompt button | X (interact) |
| Strike | E / W / Space | **Strike** button | A |
| Reel | hold W / Space | hold **Hold to reel** (or ▲) | hold A / RT |
| Stop fishing | S | **Stop** | B |

## Shared hubs touched (all one-line hooks)

- `web/src/game/game.js`: create `this.ashore` after the Walker; add `this.ashore` to the tick and draw system lists; `penalty()` scales `amount` by `this.ashore?.knockScale?.()`.
- `web/src/game/walker.js`: `tick()` returns early while `g.ashore?.busy`; `tick()` lets `g.ashore?.promptAshore?.(s)` own the prompt; `interact()` asks `ashore.interact()` first.
- `web/src/game/save.js`: `ashore` added to the object-or-drop list in `normalizeSave`, `apply()` step, `data()` field.
- `web/src/game/journal.js`: four FEATS appended.
- `web/src/ui/panels.js`: JournalPanel renders `g.ashore?.journalHtml?.()` after progress.

New files: `web/src/game/fishing.js` (pure rules), `web/src/game/ashore.js` (system, fire card, HUD, injected CSS), `web/src/ui/fishart.js` (SVG fish, dishes, forage, feat badge art), `tests/ashore.test.js`.

## Save

One new optional field, `ashore: { log, creel, pantry, meal, cooked, waters, served }`. A missing field loads with defaults. A non-object is dropped by `normalizeSave`. Bad contents are repaired piece by piece (`cleanAshore`). There is a test that loads a 0.2.1-shaped save, writes it back with every old field intact, and reloads it. Forage ripeness is not saved (it regrows on reload).

## Known gaps

- (0.4.0) Fishing from the boat: on calm water (class 0-1), hold the boat still for about a second and "Cast a line over the side" appears (E, the prompt button, or pad X). The boat anchors while you fish (strokes reel instead of paddling; S or Stop ends it, and the anchor comes up). A capsize ends the cast. Feat: Over the Side.
- There is no lighting-a-fire step: camp fires already burn.
- (0.4.0) The fishmonger at Saltmouth: the Saltmouth fire card leads with the market. Every fish in the creel has a price (`fishPrice`: rarer and heavier is worth more; the boot fetches 1), one species a day is wanted and fetches double (`marketWants`), and "Sell the lot" sells the creel. Pay goes to the journal. Saved as optional `ashore.sold` and `ashore.takings` (0 when missing). Feat: Fishmonger (ten fish sold).
- The fishing HUD and fire card are DOM. The walker has no casting pose (the rod and line are drawn as lines from the hand).

## Screenshots

`docs/playtests/0.4.0/fish/`: boat-cast.jpg (casting over the side on Mirror Lake, small world), market-390.jpg (the Saltmouth market on a phone).


`docs/playtests/0.3.0/ashore/`: forage.jpg, cast.jpg, bite.jpg, fight.jpg (3D, tiny world, 09:30), ui-fire-1280.jpg, ui-fire-390.jpg, ui-fight-1280.jpg, ui-bite-390.jpg, ui-log-1280.jpg (DOM-only harness). The 3D landed-card still timed out on the busy box, but the same run logged the dace landing in the creel.
