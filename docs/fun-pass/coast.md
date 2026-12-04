# Fun pass: the coast past Saltmouth (0.5.0)

Session: Tidemark · lane branch `worktree-agent-aa1fef912d1000ddc`

The Long Water used to end in a small triangle of sea in the world's corner.
Now it runs out along a low spit past Saltmouth to the light, with a bay on
each side, and the sea has a tide.

## What was built

### The coast (world/coast.js, generated in the world worker)
- **Two bays** either side of the river's last spit: **Saltmouth Bay** on the
  town's side (south-west) and **Lantern Bay** on the light's side
  (north-east). The open sea lies past the spit's tip and off the world's edge.
- **Cliffs and beaches**: the shore turns from beach to cliff along its
  length (seeded), with cliff tops 13–20 m. **Shell Strand** is a long beach
  in Saltmouth Bay; at low water its sand runs out 30 m.
- **Coves**: **Bramble Cove**, a deep cove between cliffs with a sandy head,
  calm water (little swell) and sand that dries at low tide.
- **Islands** (3): **Gull Rock** (a cliff-girt stack in Saltmouth Bay), **Tern
  Skerry** (a low reef that just clears high water) and **Seal Isle** (a long
  wooded island in Lantern Bay). Each has a shelf of shallows round it.
- **Kettle Cove**: a round pool inside a ring of cliffs east of the light. The
  only way in by boat is the **Needle's Eye**, a sea cave through the headland.
- **Sea caves** (2): the **Needle's Eye** (into Kettle Cove) and the **Seal
  Gate** (a tunnel through the middle of Seal Isle). Each is a flat-floored
  cut through the rock with a rock roof 1.5 m above mean sea level. A boat
  needs 1.85 m under it, so a cave is **open only when the tide is below
  -0.35 m** (about 37% of each tide, 4–5 real minutes in every 12).
- Deterministic for a seed; positions jitter a few metres between seeds; all
  three presets (tiny, small, full) build the same coast.

### Tides
- A semi-diurnal tide, **±1.0 m** round mean sea level, period **12.42 game
  hours** (about 12.4 real minutes: a game day is 24 real minutes). It follows
  the game clock (`dayCount + clock`), so rest and the shuttle move it too.
- `waterAt()` reads the sea level from `world.tide` (set by game/tide.js each
  tick; 0 when unset, which is exactly the old behaviour). The boat sim, the
  walker, fishing and everything else see the tide without knowing about it.
  Beaches and flats cover and uncover; the river's last 150 m rises with a
  high tide.
- The sea mesh rides the tide (a transform on its slot), and the surf is drawn
  where the water meets the shore *now*, not at a fixed line.
- **Tide posts** stand at both mouths of each cave: white below the mark, red
  bands above. Water below the red means the cave is open.
- A boat the tide leaves on the sand (or a cave shuts on, or an old save put on
  what is now land) floats off to the nearest water with a toast.
- **HUD**: on the coast the line under the place name reads e.g. "The Needle's
  Eye open · float 230 m · Tide falling · low 10:56": what you can act on
  comes first, since a phone cuts the line short. Nearing a cave, a toast
  says whether it is open and when it next opens or shuts.

### Swell
- Long waves roll in from the open sea (30 m and 19 m wavelengths): up to about
  0.4 m offshore, less in the bays, small in Bramble Cove, none in Kettle Cove,
  and reduced in the lee of the islands (`swellAmp`).
- The boat heaves, pitches and rolls on it (sim/boat.js); soft crests drift
  shoreward near the camera.

### Sea fishing from the boat
- 0.4.0's boat fishing works on the whole sea at every tide: the cast's water
  is "sea" (mackerel, sea bass, flounder, salmon at dusk). The old sea test
  (`waterAt === 0`) would have failed once the tide moved, so ashore.js now
  asks `seaAt()`.

### Places, journal, map
- Eight new landmarks (ids `coast-strand`, `coast-bramble`, `coast-gull`,
  `coast-skerry`, `coast-seal`, `coast-gate`, `coast-needle`,
  `coast-kettle`), found by paddling near like any landmark, with journal
  badge art and map labels. Cartographer now needs them too.
- The HUD names the water: Saltmouth Bay, Lantern Bay, Bramble Cove, Kettle
  Cove, the caves, The Open Sea.
- The map marks each found cave green (open) or red (shut) and rings Wren's
  current coast errand.
- Journal: a **The coast** section with the next low and high water, the caves'
  state, and Wren's coast errands.
- Feats: **Low Water** (paddle right through a sea cave) and **Coastwise**
  (find all eight coast places).

### Wren's coast errands (game/coast-errands.js)
Offered when you reach Saltmouth Light (once you have found it), one at a time;
the second waits until you have been away from the light and come back.
1. **The Kettle Float** (45 pay): through the Needle's Eye at low water, find
   her mother's cork float in Kettle Cove (it glints), bring it to the light.
2. **Count the Seals** (55 pay): through the Seal Gate at low water; the seals
   hauled out on Seal Isle are counted as you pass (4–11, seeded by the day);
   tell Wren.
Seals lie on Seal Isle's rocks at low water and swim off as it rises.

## How to try it
- `?world=small&hour=10.9&skip=1` starts at low water (10:56 on day 0);
  `hour=17.1` is high water.
- Shuttle to Saltmouth, paddle down the river past the light, and turn left
  (east) along Lantern Bay for Seal Isle and the Needle's Eye, or right
  (south-west) into Saltmouth Bay for Shell Strand, Gull Rock, Tern Skerry
  and Bramble Cove.

## Build time
`generateWorld(1, preset)` medians, interleaved with the 0.4.1 world code in
one process on a loaded box (so absolute numbers are noisy; compare columns):

| preset | 0.4.1 | 0.5.0 coast | change |
|---|---|---|---|
| tiny  | 643 ms  | 607 ms  | -6% (noise) |
| small | 1876 ms | 1697 ms | -10% (noise) |
| full  | 5817 ms | 6361 ms | +9% |

The coast's y-only work (shore line, cliffiness, cliff tops) is looked up
per grid diagonal (`coastGrid`), and islands far from a cell are skipped.

## Save
One new optional field, `coast: { done: [errand ids], active: {id, stage,
seals?} | null, caves: [cave ids paddled through] }`. Missing loads as empty;
a non-object is dropped by `normalizeSave`; bad contents are repaired piece by
piece (`normalizeCoast`). A build without the tide system keeps the field as
it was. Tested in tests/tide.test.js (a 0.4.1-shaped save loads and writes
back with every old field intact; damaged fields; old sea positions still
float at every tide). No place ids or saved positions changed; the old sea
corner is still sea at every tide.

## Shared-file hooks (all marked "0.5.0")
- `game/game.js`: create `this.tide` (after Trails, before `save.apply`);
  `this.tide?.tick(dt)` after `this.trails?.tick(dt)`;
  `this.tide?.draw(R, this.labelText, dt)` after `this.trails?.draw(...)`.
  Tide sets `game.surf = []` in its constructor (it draws the surf itself).
- `game/save.js`: `"coast"` in the object-or-drop list; `step("coast", ...)`
  in `apply()`; `...(g.tide ? { coast: g.tide.data() } : {})` in `data()`.
- `ui/hud.js` `update()`: `const sub = g.tide?.hudSub?.() || (...old...)`.
- `game/places.js`: import from world/coast.js; `...COAST_PLACES.map(...)`
  appended to LANDMARKS; one line in `layout().at()` for `river === "coast"`;
  `regionName()` asks `coastRegion()` first and uses `seaAt()` for "The Sea".
- `game/ashore.js` `waterAt()`: the sea test uses `seaAt()` and the tide.
- `game/journal.js`: two FEATS appended; the Source to Sea check uses `seaAt()`.
- `ui/panels.js`: `g.tide?.journalHtml?.()` in the journal,
  `g.tide?.drawMap?.(ctx, k)` in the map.
- Not in the shared list, small: `world/terrain.js` (coast shaping before the
  river carve, the `tidal` grid, tide-aware `waterAt`), `sim/boat.js` (swell),
  `render/meshes.js` (sea cells by a high river are the sea mesh's, thinner
  baked surf).

## Fixed on the way
- **Source to Sea could never be earned** in 0.4.1: it needed "no river under
  the boat", but every grid cell has a nearest river sample, so
  `b.current.hit` was never null. It now checks `seaAt()`.

## Known gaps
- The caves are cuts in the height map with a box roof: inside, the walls are
  the terrain's slope, and there is no darkness or echo. On the tiny world
  (12 m cells) the passage is 28 m wide, so it reads more as a rock arch.
- The sea mesh is one plane: the tide lifts it, but its colours (shallow,
  surf) stay baked at mean sea level. The swell is drawn as soft crests and
  felt in the boat; the sea surface itself does not move in waves.
- The river's own water mesh does not rise with the tide; at high water the
  sea plane covers its last stretch instead.
- On foot, the walker is not moved by the tide: you can stand on sand the tide
  covers (it does not drown you).
- Remote boats (multiplayer) take the water level from their own position, so
  their tide is your tide (each client keeps its own clock).
- Seals are simple shapes; no sound for the sea or the seals. They are too
  small to make out in the stills at these camera distances.
- On the tiny world Kettle Cove's ring of cliffs is a few big flat facets
  (12 m cells), and a close camera can sit inside the wall
  (`kettle-cove.jpg`). Small and full are smoother. The cave roof boxes read
  as boxes from close up.
- Headless checks covered tiny and small only (a full world in SwiftShader
  is too slow on this box). Not played by hand with touch; the phone stills
  are a 390x844 emulated viewport.

## Stills (docs/playtests/0.5.0/coast/)
- `needle-low.jpg` / `needle-high.jpg` (small world, desktop): the Needle's
  Eye at low water (open, tide post showing) and at high water (shut).
- `seal-isle-low.jpg`: Seal Isle and the Seal Gate at low water.
- `bramble-cove.jpg`: Bramble Cove from Saltmouth Bay at half tide.
- `kettle-cove.jpg`: inside Kettle Cove at low water.
- `needle-low-phone.jpg`, `needle-high-phone.jpg`, `seal-isle-low-phone.jpg`
  and `needle-low-phone-page.jpg` (with the HUD): phone, tiny world. The page
  shot shows the old HUD line cut short, which is why the cave state now
  comes first.
