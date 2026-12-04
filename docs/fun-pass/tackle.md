# Fun pass: tackle and boat upgrades (0.5.0 lane)

Lane: Tackle shop + upgrades · branch `worktree-agent-ab9eb8f3f57289fce`

Coins from the fishmonger (0.4.0) now buy things that change how you fish. Everything is paid from the journal's pay, the same as gear and boats. There is no second currency.

## What's new

- **The tackle shop at Saltmouth.** The Saltmouth fire card has a tackle shop under the fishmonger. It sells rods, lures and the Wicker Creel. Each one is a drawn tile with its price (orange when you can't afford it yet). Tap a tile you own to use it. Every other camp's fire card has a **tackle box** showing the same tiles: you can change what you use anywhere, but you can only buy at Saltmouth.
- **Rods** change the fight (`RODS` in `web/src/game/tackle.js`):
  | Rod | Price | What it does |
  |---|---|---|
  | Hazel Rod | starts with you | as before (0.4.1 fight, unchanged) |
  | Willow Wand | 55 | fish under 1 kg come in about 1.7x faster; it snaps after 0.2 s in the red (not 0.3) |
  | Stout Rod | 95 | wider green (to 0.88), surges pull 20% less, 0.6 s in the red before a snap; reels 15% slower. Old Ironjaw comes in even ridden near the red |
  | Greenheart Rod | 160 | reels 30% faster (40% for small fish), surges 12% softer, slack line held 3 s; Old Ironjaw comes in from the upper green |
- **Lures** change what bites (`LURES`):
  | Lure | Price | What it does |
  |---|---|---|
  | Worm | starts with you | as before |
  | Spinner | 35 | trout, char and grayling about twice as often in rivers; fewer dace and boots |
  | Deadbait | 45 | pike x2.5, Old Ironjaw x5, eels and burbot x1.6; bites come in 0.55x the wait at dusk and dawn |
  | Sea Feather | 30 | mackerel and sea bass about twice as often |
- **Wicker Creel** (80, Saltmouth): carry 10 fish instead of 6, so a long session pays at the market.
- **The fishing HUD** shows the rod and lure in use as two drawn chips above the state line. The green band on the tension meter follows the rod. Changing rod or lure mid-cast counts from your next cast, and a toast says so.
- **Boat paint** at any camp's boat rack (the Gear tab, under gear and Saltmouth Light): five two-tone paints (Heron Grey 25, Saltmouth Red 40, Kingfisher 45, Moss and Brass 50, Midnight 60). Each has a hull colour and a trim stripe at the sheer (a raft's rub strip, a kayak's deck, a canoe's top band, a dory's upper band and transom). "Your own colour" goes back to the colour from the menu, and picking a colour in the menu does the same. Paints are cosmetic and fit every boat.
- **Feats:** Well Kitted Angler (own every rod and lure) and Fresh Paint (paint your boat), with badge art.

Prices are set against the market's 14 to 42 pay a fish: a lure is two or three catches, a rod three to six, and the Greenheart about a dusk session's takings.

## Controls

| | Keyboard | Touch | Pad |
|---|---|---|---|
| Next rod (while fishing) | A / Left | tap the rod chip | LB / D-pad left |
| Next lure (while fishing) | D / Right | tap the lure chip | RB / D-pad right |
| Buy / use in the shop, tackle box, paint | Tab + Enter, or click | tap | (see gaps) |

## How to try it

`?world=tiny&nosave=1&skip=1&server=off`, then in the console: `__f2.journal.pay = 500`, walk to the Saltmouth fire (or `__f2.ashore.fire.openAt(__f2.places.camps.find(c => c.id === "town"))`). For paint, open any camp's Gear tab.

## Rules and tests

- `web/src/game/fishing.js`: `pickSpecies(water, hour, rnd, lure)` and `newCast(rnd, { …, rod, lure })` take optional tackle. `stepCast` reads the cast's `c.rod` through `fightOf(c)`. Without tackle, every number is what it was in 0.4.1. A test compares casts with and without the options for the same seed.
- `tests/tackle.test.js` (22 tests): every rod lands every species for the careful angler at 0.5 and 0.75 (the same test as `tests/ashore.test.js`), and Old Ironjaw at 0.5. Also: stout lands Ironjaw at 0.82 where hazel snaps at 0.75; the wand lands dace, perch and mackerel in under 0.7x the time; the greenheart lands pike, salmon and sea bass in under 0.8x the time; the lure odds; deadbait's dusk bite; prices; `cleanTackle` repair; buying, cycling and the creel; the paint trim reaching all four hull meshes; feats and art; the shop only at Saltmouth.
- `tests/save.test.js`: three tackle tests (a pre-0.5.0 save loads with defaults; a round trip; garbage dropped or repaired, ids and keys from a newer build kept, and an older build keeps the field).
- One existing assertion changed: `cleanAshore` now keeps up to 10 creel fish (was 6), so a full Wicker Creel survives a reload. It is in `tests/ashore.test.js`.

## Save

A new optional **top-level** field: `tackle: { owned: [ids], rod, lure, paint }`.
- Missing: the Hazel Rod, the Worm, no paint, nothing owned.
- Not an object: dropped by `normalizeSave` (like `ashore`), and the rest of the save loads.
- Bad contents are repaired by `cleanTackle`. Non-strings and repeats leave `owned`. A rod, lure or paint you don't own falls back to the default.
- Ids and keys this build doesn't know (from a newer build) are kept and written back.
- It is top level, not inside `progress`. 0.4.x `Progress.data()` rewrites `progress` from scratch, so a nested field would be lost if the save went back to an older build. `Save.write` keeps unknown top-level fields.
- `ashore.creel` may now hold up to 10 fish. A 0.4.x build loading such a save trims the creel to 6, which loses up to 4 fish on a downgrade only.

## Shared-file hooks (for merging)

- `web/src/game/game.js`: one line after the Ashore line creates `this.tackle` (`import("./tackle.js")`, in try/catch). `makeBoatMeshes()`: `const colour = this.tackle?.paintColour?.() || this.colour || BOATS[kind].colour;`.
- `web/src/game/save.js`: `"tackle"` added to the object-or-drop list in `normalizeSave`; `step("tackle", () => g.tackle?.restore(d.tackle))` last in `apply()`; `...(g.tackle ? { tackle: g.tackle.data() } : {})` in `data()` after `trails`.
- `web/src/game/ashore.js`:
  - an `import { CREEL_BIG } from "./tackle.js"`;
  - `cleanAshore` slices the creel to `Math.max(CREEL, CREEL_BIG)`;
  - a new `creelSize()` method, used where `CREEL` was in `finish()` and both creel counts on the fire card;
  - `startCast` spreads `...this.game.tackle?.castOpts?.()` into `newCast`;
  - `tickCast` calls `g.tackle?.swapKeys?.(held)` after the strike line;
  - `updateHud` calls `g.tackle?.updateHud?.(c)` at its end;
  - `FirePanel.render` builds `const tackle = g.tackle?.fireHtml?.(c)` and places it under the market at Saltmouth or after the cook's wish elsewhere, then calls `g.tackle?.bindFire?.(this.el, c, …)`.
- `web/src/ui/panels.js`: the Gear tab body appends `g.tackle?.paintHtml?.()` and binds with `g.tackle?.bindPaints?.(…)`. The menu's colour picker calls `g.tackle?.usePaint?.(null)`.
- `web/src/game/journal.js`: two FEATS appended (`angler-kit`, `fresh-paint`).
- `web/src/render/boats.js`: `trim(c, k) = c.trim || scale(c, k)` replaces the shaded secondary band in each hull (raft rub strip, kayak band and deck, canoe top band, dory band and transom). An unpainted colour has no `.trim`, so it renders exactly as before.

New files: `web/src/game/tackle.js`, `web/src/ui/tackleart.js`, `tests/tackle.test.js`, this note.

## Screenshots

`docs/playtests/0.5.0/tackle/` (tiny world, headless, DOM over the canvas):
- shop-1280.jpg, shop-390.jpg: the Saltmouth tackle shop under the market.
- paint-1280.jpg, paint-390.jpg: the Gear tab's paints, just after buying Kingfisher (the Fresh Paint feat card is showing).
- fight-1280.jpg, fight-390.jpg: fishing over the side of the dory on Mirror Lake with the Stout Rod and Deadbait. The green band runs to 0.88, and the rod and lure chips sit at the top of the fishing card.

None of these runs reported a page error.

## Known gaps

- There is no 3D still of a painted hull. The boat was teleported to the lake for the fight still, and the camera hadn't settled, so the view looks down into the water. `tests/tackle.test.js` checks that the trim colour reaches all four hull meshes, but nobody has looked at a painted boat in the 3D view.
- The rod art was thickened after the stills were taken, so the rods in the stills are drawn slightly thinner than in the game now.

- Paint is local: other players still see your profile colour (the co-op lane could send `paintColour()` with the trim).
- The shop and Gear tab, like every panel in the game, have no gamepad focus navigation; a pad can swap rod and lure while fishing but buying needs touch, mouse or keyboard.
- Changing rod or lure applies from the next cast; there is no re-cast button.
- The saved boat colour from the menu was not applied to the boat at load before this lane. A tackle restore now rebuilds the boat meshes, which also fixes that.
- "What next" doesn't suggest tackle to save up for.
