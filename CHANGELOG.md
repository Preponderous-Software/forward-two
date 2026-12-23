# Changelog

## Unreleased

- The page announces five play milestones (`arcade:reached` events) for the
  arcade to count: first rapid, first time ashore, first delivery, reaching
  Saltmouth Light and restoring it. Play and saves are unchanged.
- The loading screen shows its river backdrop: the picture it asked for
  (`media/poster.jpg`) was never in the game's files.

## 0.5.0 (2026-12-04)

A big one: spend your fish money on tackle, paddle the whole river as an
expedition, explore the coast past Saltmouth on the tide, and paddle with
friends. 0.4.x saves load as they are; the new progress lives in new,
optional save fields (`tackle`, `expedition`, `coast`, `coop`).

### Tackle and paint
- A tackle shop at Saltmouth's fire, next to the fishmonger: four rods
  (Hazel, Willow Wand, Stout, Greenheart) that change the fight, and four
  lures (Worm, Spinner, Deadbait, Sea Feather) that change what bites. Swap
  them with A and D (pad bumpers, or tap the chips) while fishing.
- The Wicker Creel carries ten fish instead of six.
- Two-tone boat paints at any camp's Gear tab.
- Feats: Well Kitted Angler, Fresh Paint.

### Source to sea
- At Deckhand rank a notice at Tarn Hut offers the Long Water as an
  expedition: pack food (oatcakes, smoked fish, forage), then paddle to
  Saltmouth, camping each night.
- Food and stamina run down; going hungry or weary weakens the boat, it never
  ends the run. Make a wild camp on any bank: land, light a fire, cook, rest.
- Each night closes a day in the logbook; the finish gives a medal, a drawn
  logbook card and pay. Feats: Expedition, Gold Expedition.

### The coast
- Past Saltmouth the sea opens into two bays with cliffs, beaches and three
  islands: Gull Rock, Tern Skerry and Seal Isle.
- A tide rises and falls a metre either way. At low water the Needle's Eye
  opens into Kettle Cove, and the Seal Gate runs through Seal Isle; tide
  posts and a HUD line tell you when.
- Swell on the open sea, calmer in coves; seals haul out at low water; fish
  for mackerel, sea bass and flounder from the boat.
- Wren at Saltmouth Light has two coast errands. Feats: Low Water, Coastwise.

### Co-op
- Start a party (a code like WREN-477, or a link) and paddle with up to three
  friends: coloured rings and name tags, the party on the map, and a regroup
  call to the leader.
- Co-op descents: one of you guides and sends calls (Left, Right, Eddy out,
  Stop) that pop on the paddlers' screens; one shared result card.
- Sit at the same fire to see each other's catch, give a fish, and share a
  meal's perk.

### Fixes
- Resting at a camp from 19:00 now rests until morning (in summer it rested
  "until evening" and did nothing).
- The Source to Sea feat can be earned (reaching the sea was never detected).
- A colour picked in the menu is applied to the boat on load.

## 0.4.1 (2026-12-03)

A fishing fix. No save changes.

### Fixes
- Pike, eels and sea bass can be landed: letting go of the reel when a fish
  surges now holds the line, where a surge used to climb to a snap from
  anywhere in the green. A pike takes about half a minute, a salmon under a
  minute.
- Old Ironjaw is hard but possible: keep the line in the lower green and it
  comes in after about two minutes; ride it near the red and it breaks free.

## 0.4.0 (2026-12-03)

Fish for a living. 0.3.x saves load as they are; two new optional save fields.

### Fish
- The fishmonger at Saltmouth: sell your catch by the fire there. Rarer and
  heavier fish fetch more, and one fish a day is wanted at double the price.
- Fish from the boat: on calm water, hold still a moment and cast a line over
  the side. The boat anchors while you fish.
- Two new feats: Fishmonger (sell ten fish) and Over the Side (land a fish
  from your boat).
- New optional save fields `ashore.sold` and `ashore.takings`; older saves load
  with 0.

## 0.3.1 (2026-12-03)

Polish. No save changes.

### Fixes
- Rapids run open: flat shelves no longer lie across the channel at the
  steps of narrow rapids (#3). River cells are now measured to the river's
  line rather than to a sample several metres along it, and the bank's first
  cell rises gently, so the water's edge sits at the real bank.
- Trees no longer stand on portage and lookout trails: the paths bend round
  the trunks, and no marker post stands inside one. The trail strip follows
  the ground and no longer sinks into it between posts.
- Passing paddlers ease round rocks instead of paddling through them, and an
  escort keeps to your wake instead of cutting bends across the bank.

### Feel
- Sounds for deer, herons, otters and eagles as they bolt, fly or dive, for a
  stone set on a cairn, for each trick on a play wave (brighter as the combo
  grows) and for rolling back up.
- Fog hides what is far off: in thick fog, place names, wave names and the
  guide's rapid calls fade out beyond about 40 m (not on a lookout, where the
  fog lifts).

## 0.3.0 (2026-12-03)

A "more to do" release: life ashore, play on the water, a valley with weather
and neighbours, and more feel in every stroke. 0.2.x saves load as they are;
the new progress lives in new, optional save fields.

### Ashore: camp life
- Fish from the bank: walk to the water's edge and cast a line (E, the touch
  button, or pad X). Watch the float, strike when it goes under, then reel
  while keeping the tension in the green. 17 species across the three rivers,
  Mirror Lake and the sea, by time of day, plus a legendary pike.
- Forage blackberries, chanterelles, wild thyme and samphire near the camps;
  ripe ones glint and regrow every half day.
- Sit by the fire: cook catch and forage into meals that give a perk on the
  river (Steady, Hearty, Mending), rest until morning, and serve the camp
  cook's daily wish. A catch log with drawn fish tiles in the River Journal.

### On foot: portages, lookouts and wildlife
- Portages at the High Falls and the Throat: land above, carry the boat along
  the yellow posts and launch below, or run it.
- Lookout trails climb from four camps to Cloud Crag, Bright Knob, Gorge Rim
  and Miller's Hill. Reaching the top pans the view, lifts the map fog and
  names the places in sight; add a stone to the cairn.
- Deer, herons, otters and eagles that bolt, fly or dive as you come near, with
  a field guide in the journal.

### On the water: play waves, the roll and rapid stamps
- A standing wave sits at the foot of each whitewater stretch. Back-paddle
  onto the foam to surf it, then stroke on the surge for spins, enders and
  blunts; chain them for a combo up to x5.
- Combat roll: after a capsize, stroke (or tap) as the rings meet to roll back
  up instead of swimming.
- Every rapid you leave is stamped S to D, with your best grade kept.

### A living valley
- Weather: rain showers that slowly raise the river, morning fog on Mirror
  Lake and sea wind at Saltmouth. Timed races are never affected.
- A named keeper at every camp, and paddlers travelling the rivers with
  lanterns after dark.
- Two errands a day on each camp's board (find, escort, get word somewhere,
  the lighthouse run at night). Errands earn camp stars; three stars earn the
  camp's pennant for your boat.

### Feel
- Spray off every stroke, over the bow in waves and big splashes on drops;
  camera kicks and shake on drops and knocks (reduced-motion setting).
- Rapids are heard before they are seen, gulls by the sea, chimes for finds
  and feats, and a fanfare and confetti for medals.
- The title card sits over the live valley; dusk and low-sun water are easier
  on the eye.
- Settings: volume, motion full/reduced, look normal/inverted.

### Anonymous play stats
- To learn where the game is fun and where people get stuck, the game sends a
  few anonymous events (session length, runs, capsizes per rapid, first use of
  each activity, errors) to the Forward Two relay. No names, no addresses, no
  text. A one-time notice explains it, and Menu > Settings > "Share anonymous
  play stats" turns it off at once. It is off under Do Not Track or Global
  Privacy Control. Details: https://danielstephenson.dev/usage-reporting.
- The relay stores accepted events in daily files and never stores IP
  addresses; `tools/insight/report.mjs` turns them into one HTML page.

## 0.2.1 (2026-11-24)

### Feel
- Whitewater runs faster: class II water is about 45% quicker, class III 60%,
  class IV 45% and class V 30%, so a named rapid goes by at a run, not a drift. Gorge
  Gate (class III, 320 m) takes about 1:25 instead of 2:07 with every call
  hit. Flat water and Mirror Lake are unchanged.
- Race medal times are rescaled to match, so a medal is as hard to earn as
  before. Board times set in 0.2.0 on courses with rapids were run on slower
  water, so they are easier to beat.
- The relay accepts ghosts up to 16 m/s (was 12), since a kayak at full stroke
  down the fastest water now passes 12.

## 0.2.0 (2026-11-24)

A polish release: the boat steers the right way, the river looks like a river,
the crew are people, and there is more to do between rapids. 0.1.0 saves load
and catch up on what you had already earned.

### Feel and controls
- Fixed mirrored steering: left strokes (A, ←, ◀) now turn the boat left, and
  D walks right on foot. Panning the camera follows your finger.
- Rapids keep the beat: between features the guide calls drive strokes
  (Forward!) on the tempo. A dropped one costs flow, not the boat.
- A clean stroke on a rock call takes a visible line round the rock, and a
  missed rock costs you once, not twice.
- Rapids are called every time you run them, not only the first time. Early
  and late strokes are labelled separately.
- A coach for the first five minutes: stroke, steer, ride to the Sunken
  Bridge, run your first rapid (with a forgiving window), go ashore.
  Afterwards, a nudge toward the next place downstream when the river goes
  quiet (`?coach=0` turns it off).
- Camera: a smooth follow; in rapids it frames the water downstream with the
  boat mid-screen. Ashore it no longer ends up inside trees or the truck.
- Phones: a signals button (wave, flare, bell), hold ▲ to run on foot,
  haptics on the beat, and a layout for phones held sideways. Gamepad: D-pad,
  a stick deadzone, and the right stick looks around. H shows the controls.
- Gorge Lookout sits on the flat water above Gorge Gate, as its card says.

### Looks
- Rivers that look like rivers: depth colour toward the banks, flow lines and
  sun glints, foam-streaked whitewater on class III and up, a foam line along
  the banks, and water tinted by the hour (golden at dusk, moonlit at night).
- Smooth river banks: a foam line and wet margin along every bank replace the
  old saw-toothed water edge, and the water texture no longer smears near the
  camera.
- The sea has shallows and surf; drifting clouds; stars after dark.
- Varied ground (dry patches, gravel bars, banded cliffs), grass, wild
  flowers and reeds by the water, and trees of many shapes and tints.
- Camps read as places: a landing arch in the camp's colours, lanterns and
  festoon lights, boats on the bank, a cabin, smoke by day; fishing boats at
  Saltmouth. A lantern on your boat at night.
- The River Journal as illustrated badges (details on tap), a boat rack with
  pictures and stat pips, and a softer, clearer map.

### Boats and people
- New hulls for every boat: a tube raft with kicked-up ends, grab line and
  thwarts; a decked kayak with spray deck and bungees; a wooden-gunwaled canoe
  with seats and cargo; a high-sheer dory with hatches, oarlocks and two
  passengers.
- Paddlers are people (helmet, PFD, arms, legs) in five looks, and they paddle
  with your strokes: a raft turns with one side forward and one back, kayak
  strokes alternate, the dory pivots on its oars.
- Boats heave and pitch with the water (more in rapids), the crew leans into
  turns, and the bow throws spray and a wake. A swim is a swimmer, feet
  downstream, beside a raft floating bottom up.
- Other paddlers and ghosts use the same boats; ghosts are pale and
  translucent.

### Reasons to keep paddling
- Ranks, from Greenhorn to River Master, earned from your journal: places,
  feats, deliveries, medals and finds. Each opens new work and gear.
- Gear from the Gear tab at any camp: Patch Kit, Dry Bags, Long Paddle, Chart Case,
  Spray Deck.
- Wren's letters: eleven goals round the valley from the keeper of Saltmouth
  Light, with an errand for her on every job board.
- Restore Saltmouth Light in four stages, each one visible at the light: the
  Keeper's Dock, Signal Flags, the Keeper's Cottage and a New Lens.
- Twelve river finds glinting in calm water, among them Abel's letters in
  bottles.
- New jobs: rush deliveries, passengers who love a clean line and hate a swim,
  and landmark surveys. Fifteen new feats.
- A "what next" line under the place name that takes turns between your job
  and Wren's letter, and journal sections for What next, Standing, Letters and
  Finds.

### Robustness and performance
- Saves are checked when they load and repaired field by field. The save from
  the start of each session is backed up, a damaged save is restored from that
  backup, and unreadable saves are kept aside rather than deleted. "Start
  over" keeps the old save. The game saves when the page is hidden, and other
  seeds get their own slot. A save from a newer version of the game is never
  overwritten: the game plays from the backup, if there is one, and saves
  nothing that session.
- Friendly error screens with Try again for download, engine, WebAssembly and
  world failures, instead of a blank page.
- The relay drops connections that never say hello, caps connections per
  address, rooms and open races, and survives malformed messages. The client
  reconnects with backoff and retries when the page or network comes back.
- Runs finished offline are kept and sent to the online board when the relay
  is back. A group start the relay can't deliver falls back to a solo start.
- The world and detail are picked from the device, and a device that was too
  slow starts lighter next time (`?detail=0-2`, `?perf=1`).
- The forest is built in the world worker while the engine downloads, and the
  engine no longer keeps a second copy of it (about half the memory).

### Fixes
- Group race times no longer include the relay delay read as seconds.
- Job boards no longer send you upstream to camps you haven't found, hand out
  each job once a day, and the shuttle takes half the pay of a job it hauls.
- The in-game day is saved, so deadlines survive a reload.
- Cards queue instead of stacking.

## 0.1.0 (2026-11-22)

The first release of Forward Two, the open-world sequel to
[Forward One](https://github.com/McElyea/forward-one).

### The world
- The Long Water: a seeded 3 km valley with three rivers (the Long Water,
  the Brightwater and the Coldwater), Mirror Lake, a delta and the sea,
  drawn by Strata 0.10.0's web kit. A lighter world on phones (`?world=small`).
- Named rapids from class II to V (the Throat, Ferry Rapids and more), and
  the sixteen-metre High Falls.
- Eight camps and ten landmarks, with campfires, lanterns, fireflies and a
  turning lighthouse at night; a full day lasts 24 minutes.

### Paddling
- Raft, kayak, canoe and dory, each with its own speed, turning, steadiness
  and cargo space.
- In rapids the guide calls Forward, Back, Left and Right on the beat, voiced
  with Kokoro. Hit the call at the gate to keep the line and fill the flow
  meter; miss and the river hits back. A flip means a swim and two strokes to
  climb back in.
- Keyboard, touch and gamepad controls.

### Things to do
- Go ashore at any camp and walk anywhere on land: rest by the fire, take jobs
  from the board, change boats at the rack, ride the shuttle truck.
- Deliveries between camps (upstream and fragile loads pay more).
- Six race courses with medals, ghosts of your best runs and online boards.
- The River Journal (places and feats as illustrated badges) and a map with
  fog that lifts where you have paddled. Saves on the device.

### Together
- Live multiplayer through the relay at forward-two-api.play.danielstephenson.dev:
  other paddlers' boats (or paddlers on foot), waves, flares and bells, group
  race starts, and a list of who is on the river.
- Ghost boards check that a run passed every gate of its course in order.
- Offline, ghosts and times stay on the device (`?server=off`).
