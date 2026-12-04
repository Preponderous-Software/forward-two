# Fun pass: lane "life" (a living valley)

Session: Almanack. Branch `fun/life`.

## What was added

1. **Weather** (`web/src/game/weather.js`). Each in-game day gets a seeded plan
   (`dayPlan(seed, day)`): sometimes a spell of rain, often fog on Mirror Lake in
   the morning, and a sea wind near Saltmouth that builds through the day. Day 0
   always has a shower from 15:30 to 17:30, so a new player sees rain in their first session.
   - Rain: falling streaks round the camera and rings on the water. The sun dims
     and the clouds and water go grey. After about three hours of rain the rivers
     run a little higher: a small push along the current that dies away about four
     hours after the rain stops.
   - Fog: soft banks lie low over the water near Mirror Lake and hide the far shore.
   - Sea wind: gusts push the boat on open water near Saltmouth. You see
     whitecaps and spindrift, and your pennant swings downwind.
   - None of these effects touches `FLOW_BASE` or the medal paces. All of them
     are skipped during a timed race or race lobby, while you are ashore or moored,
     and while you are swimming (`effectsAllowed`).
   - When weather arrives, a toast appears once per spell, and a small chip next
     to the clock shows the current weather (Rain, Fog, Sea wind or High water).
     The chip is hidden in clear weather.
2. **River folk** (`web/src/game/folk.js`).
   - Every camp has a keeper (Maud, Old Ivo, Bea, Cal, Pim, Hob, Joss, Nell) who
     stands past the notice board. Keepers turn to face you as you come near and
     say a line in a floating 3D label. The line rotates between the forecast,
     the day's errand count, your standing with the camp, and a hello.
   - Walk up to a keeper and press E or tap "Talk to <name>". This opens the camp's
     Jobs tab with the errands at the top.
   - Up to three paddlers (fewer at night and on low-detail devices) travel down
     whichever river you are on. Some pass you and some you catch up. Each calls
     out once when close, with a line that suits the weather, and carries a
     lantern after dark.
3. **Keepers' errands** (`web/src/game/errands.js`). Each board offers two seeded
   errands a day, never two of the same kind:
   - *lost*: something lost near a landmark. It floats and glints when you are
     close, and a teal ring marks the area to search. Bring it back to the camp.
   - *escort*: a paddler follows your wake down to a camp downstream. Get too far
     ahead and you get a warning; leave them behind for 30 s and they turn back.
   - *dusk*: get word to a place before 19:30. Only offered before 15:00.
   - *light*: offered after dark at camps near the sea. Take lamp oil to Saltmouth
     Light before midnight. When you arrive, the lamp flares.
   Each errand pays a little and earns one star of camp goodwill (up to 5). If you
   ride the shuttle truck while an errand is active, it still pays but earns no
   star. The
   stars show as gold lights over the camp's landing arch. At 3 stars the keeper
   gives you the camp's **pennant**, which flies from your boat's stern and
   streams in the wind. You can switch pennants or take yours down on any errand
   board. While an errand is active, a green "◆" line sits under the goal line,
   and a green beacon stands over the target.
   - New feats: Weathered (paddle in rain, fog and wind), Good Neighbour (finish 5
     errands), Flying Colours (earn a pennant), Light Runner (complete the
     lighthouse run). Their badge art (`cloud`, `pennant`) is added from `life.js`.

## Touch path

- To take or give up an errand, or choose a pennant, use the buttons in the
  camp's Jobs tab.
- To talk to a keeper, use the walker's existing contextual prompt button
  ("Talk to Maud").
- Finding lost things, arrivals and weather need no input: they work by
  proximity.

## Shared hubs touched (all small)

- `web/src/game/game.js`:
  - imports and creates `Life` after `Progress`;
  - adds `this.life` to the tick and draw system lists;
  - calls `this.life?.onShuttle?.()` in `shuttleTo`;
  - scales sun intensity and tint by `this.weather?.overcast?.()`;
  - in `flowWater`, greys the water and cloud tint by overcast.
- `web/src/game/save.js`:
  - `life` is added to `normalizeSave`'s list of object fields;
  - adds `step("life")` in `apply`;
  - adds `life: g.life?.data()` in `data()`.
- `web/src/game/journal.js`: adds 4 FEATS entries.
- `web/src/ui/panels.js`, Jobs tab: prepends `g.errands?.boardHtml?.(c)` and adds
  a `bindBoard` call.

## Save fields

A new optional `life` field:
`{ errands: { rep: {campId: 0-5}, done, taken: [ids], pennant: campId|null, active: errand|null }, weathered: [kinds] }`.
- If the field is missing or damaged, the defaults are used. `normalizeErrands`
  repairs it one field at a time and drops an active errand that is missing data.
- Tests (`tests/life.test.js`) load a 0.2.1-shaped save and round-trip the new field.

## Known gaps

- (0.3.1) Fog now fades labels and rapid calls beyond about 40 m in thick fog
  (`fogFade` in weather.js), except during a lookout reveal.
- The weather is not on the map.
- Other players do not see your pennant.
- (0.3.1) NPC paddlers ease round rocks ahead (`dodgeLat` in folk.js). They
  still do not spawn in class III+ water.
- (0.3.1) The escort companion moves along your wake by distance, so it no
  longer cuts corners across land.
- The engine draws the sky itself, so rain cannot grey it. Rain dims the sun and
  turns the clouds and water grey instead; the soft grey "deck" points barely
  show in the headless stills.

## Stills

`docs/playtests/0.3.0/life/`:
- `rain-fork.jpg`: rain at Meadow Fork, with a keeper bark and the pennant.
- `pennant-npc.jpg`: the Meadow Fork pennant on the raft, Maud's forecast, and a
  passing paddler at the right edge.
- `keeper-ashore.jpg`: Maud's line seen from the walker (the camera is placed
  badly).
- `dusk-lanterns-folk.jpg`: dusk at a camp.
- `fog-lake.jpg`: morning fog at Mirror Dock, with Pim's forecast.
- `wind-sea.jpg`: whitecaps off Saltmouth.
- Keepers are drawn whenever the camera is within 400 m, eight meshes in all.
