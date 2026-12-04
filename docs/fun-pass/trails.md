# Fun pass: trails (Session: Portage)

Lane focus: exploring on foot. Three features, all in new files
(`web/src/game/trails.js`, `trail-layout.js`, `wildlife.js`).

## What was added

### Portages: run it or carry it
- A yellow sign and a "Portage" label stand on the bank above **The High Falls**
  and **The Throat**. From about 110 m upstream of the take-out, the prompt reads
  "Portage: <rapid> ahead · Land and carry round, or run it".
- Choosing to carry lands you at the take-out with the boat upside down over your
  head (the camera steps back so you can still see). Yellow-topped posts and a
  bare-earth path lead down the bank; the prompt counts the metres to the put-in.
  "Put-in" is labelled while you carry.
- At the put-in, "Launch here" puts you back in the boat below the drop. You can
  also turn round and "Put back in up here" at the take-out.
- First carry on each: a "Portage" card and +20 pay. The save already has the
  boat at the far end, so a reload during a carry continues below the drop.

### Lookout trails and cairns
- Four camps (the ones with the most climb nearby; on seed 1: Tarn Hut, Brightwater
  Lodge, Gorge Lookout, Coldwater Mill) get a trail of orange-topped posts up to a
  cairn: Cloud Crag, Bright Knob, Gorge Rim, Miller's Hill.
- Ashore at those camps a toast points to the trail and an orange sign plus a
  "Trail to <name>" label marks the trailhead. The summit name shows from 600 m.
- Marked trails are walkable at any slope and past trees (the walker otherwise
  stops on steep ground).
- Reaching the top the first time: the camera pulls back and pans across the
  most open view, the map fog lifts for about 760 m round, up to three unfound
  places in view are discovered, and every place within 2.4 km gets a floating
  name with its distance while you stand there. +15 pay.
- "Add a stone to the cairn": a stone in your boat colour goes on top (saved).

### Wildlife and the field guide
- Red deer herds on calm-river meadows, grey herons in the shallows, otters in
  calm water (and one on Mirror Lake), golden eagles circling over the falls,
  gorge and headwaters. Simple low-poly meshes, posed per frame, only near the
  player.
- They react: deer bolt away from you (steering clear of water), herons lift off
  and fly 50-120 m along the river to another shallow, otters dive and surface
  elsewhere (and dive now and then for fun), eagles soar. A boat spooks herons
  from further away than a quiet walker.
- First sighting of each kind: a "Spotted" card with an illustrated badge, +5 pay.

### Journal and map
- Journal: new "Trails" tiles (portages, lookouts; cairn badge once your stone is
  on) and a "Field guide" with the four animals (locked until seen).
- Map: portage trails (yellow dashes) and lookout trails (orange dashes) for known
  camps, a summit triangle, named once climbed.

## Touch and gamepad
Every action is the HUD prompt: on touch it is a button (`#p-trail`), on keyboard
E, on gamepad X (the existing interact action). Walking uses the existing on-foot
pad.

## Save fields
`trails: { portaged: [], summits: [], stones: [], spotted: [] }` (string ids),
optional. `normalizeSave` drops a non-object value; `normalizeTrails` defaults and
repairs the lists and keeps unknown keys. `Save.data()` only writes it when the
Trails system loaded, so a build where it failed keeps the saved log. Tested with
a 0.2.1-shaped save (`tests/trails.test.js`).

## Shared hubs touched (exact)
- `web/src/game/game.js`: one init line after the coach; `this.trails?.tick(dt)`
  after the systems tick loop; `this.trails?.draw(...)` after the systems draw loop.
- `web/src/ui/hud.js`: `g.trails?.interact() ||` at the front of the interact
  action; one line at the top of `prompt()` letting a trails prompt win.
- `web/src/game/walker.js`: one line in `tick()`'s `step` (marked trails are walkable).
- `web/src/game/save.js`: `"trails"` in the object-check list, `trails` in `data()`,
  one `step("trails", ...)` in `apply()`.
- `web/src/ui/panels.js`: journal section line, map `drawMap` line.
- `ui/badges.js` is not edited: trails.js adds its badge art to `ART` at import.

## Known gaps
- (0.3.1) Trails bend round tree trunks (`steerAroundTrees`), and the strip
  is laid on the highest terrain triangle across its width, so it no longer
  dips into coarse terrain. On steep side slopes it reads as a level cut path.
- Carry speed is the normal walk/run speed.
- (0.3.1) Animals call as they bolt, fly or dive, and the cairn clacks when
  you add a stone (`audio/sfx.js`).

## Screenshots
`docs/playtests/0.3.0/trails/`: tiny world 01, 04-06 (portage ahead, put-in, relaunch, trailhead); small world a1 (carrying a canoe), a2-a4 (summit reveal and named view), a5 (your stone on the cairn), a6-* (deer, heron, otter, eagle), a7 (heron in flight).
