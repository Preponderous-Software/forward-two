# Fun pass: source-to-sea expedition (0.5.0)

Session: Kedge (was Portage; the name was already in use) · lane "expedition"

The Long Water was always a journey from the spring to the sea. Now it can be
an expedition: a run over several in-game days that ties the rapids, the
camps, fishing, cooking and the weather into one long goal.

## What a player can do

- **Find the notice.** Once you are a Deckhand (the first rank), a notice
  post stands beside the path up from the dock at Tarn Hut, with a glint and a
  "Source to sea" label. Walk up to it and press E (or tap "Read the
  expedition notice"). The journal's new Expedition section says where it is,
  and at Tarn Hut it has a "Read the notice" button.
- **The briefing card.** A drawn strip of the Long Water (rough water hatched,
  the camps named), five rules as icon rows (camp every night, eat, rest, no
  shuttle, reach the sea) and the pack: six slots. Buy oatcakes (4 pay each),
  smoke a fish from your creel, or pack something foraged. Tap a packed item
  to take it out again (oatcakes are refunded, fish go back to the creel).
  "Not now" unpacks everything. "Set off" starts the run.
- **On the river.** A chip under the meters shows the day, food, stamina and
  how much is in the pack (tap it for the journal). A gold NEXT line under the
  goal line names the next camp and the distance to the sea, and changes with
  the hour: "Make camp before dark" from 17:30, "Night: camp..." after 21:00,
  and "Hungry" or "Weary" when it matters.
- **Food and stamina.** Food runs down through the day (0.09 of a full belly
  per in-game hour); paddling tires you (0.07 per hour on the water, faster
  when hungry). You eat from the pack yourself when food runs low, or tap a
  ration in the journal or at your fire. A meal cooked at any fire fills you
  up. Running out never ends the run: **hungry** means strokes pull 18% weaker,
  **weary** means the boat is 20% less steady and slower to turn (a weakened
  copy of the geared spec; gear still counts).
- **Nights.** Rest until morning at any camp's fire (or its Rest button), or
  make a **wild camp**: from 15:00 (or when weary or hungry), stop the boat by
  a bank away from camps and "Land here and make camp" appears (E, the button,
  or pad X). On the bank, "Light a fire" lights a small fire with a ring of
  stones and a glow; "Sit by your fire" opens a card to eat from the pack,
  cook what you carry (the five camp recipes) and rest. "Back in the boat"
  near the boat gets you going again. Fishing from the bank works there too.
- **The logbook.** Each night closes a stage: distance, rapids run (and how
  many clean), swims, fish caught, the day's main weather (rain, fog, sea wind
  or clear) and where you slept. Paddling past midnight without a camp logs a
  night on the water and costs stamina; a camp after midnight still counts.
- **The finish.** Reaching Saltmouth (92.5% down the Long Water) ends it: the
  logbook card has a medal, the route coloured by day and a drawn tile for
  each day. Score: 100, minus 15 for each day past two, 8 a swim and 10 a
  night on the water, plus style (2 a clean rapid, 3 a wild camp, a point a
  fish up to 8, 2 a meal up to 4; at most 30). 85 is gold, 55 silver, else
  bronze. Pay is 150/100/60 plus twice the style. Feats: **Expedition** and
  **Gold Expedition**. The last logbook stays in the journal.
- **Abandon** from the journal at any time (tap twice). The shuttle truck
  ends a run (the run has to be paddled).

## How to try it

```sh
python3 -m http.server 8872 --bind 127.0.0.1 --directory web
# http://127.0.0.1:8872/?server=off&nosave=1&world=small
```

You need the Deckhand rank (20 standing: a few places, a rapid and a
delivery). Shuttle or paddle to Tarn Hut, step ashore and walk to the notice.
For a quick look in the console: `__f2.progress.rank = () => 2`, then
`__f2.shuttleTo(__f2.places.camps.find((c) => c.id === "tarn"))`.

## Files

- `web/src/game/expedition-rules.js`: pure rules (food, stamina, pack,
  stages, medal, NEXT line, route stops, `cleanExpedition`).
- `web/src/game/expedition.js`: the system (watches the boat and clock,
  wild landing and fire, the notice, the finish).
- `web/src/ui/expedition-ui.js`: briefing, fire card, logbook, journal
  section, HUD chip and NEXT line, CSS; gamepad navigation in its cards.
- `web/src/ui/expedition-art.js`: route strip, day tiles, icons, feat badges.
- `tests/expedition.test.js`: 16 tests.

## Shared hubs touched (each one line, marked "expedition")

- `web/src/game/game.js`:
  - `init()`: creates `this.expedition` after Trails (dynamic import, in a try);
  - `tick()` and `draw()`: `this.expedition` appended to the system lists (last, so its prompt wins);
  - `restAt(camp)`: `this.expedition?.onRest?.(camp, target === morning)` after the toast;
  - `shuttleTo(camp)`: `this.expedition?.onShuttle?.()` after `life.onShuttle`.
- `web/src/game/save.js`: `"expedition"` in `normalizeSave`'s object-field
  list; `step("expedition", ...)` at the end of `apply()`; `...(g.expedition ?
  { expedition: g.expedition.data() } : {})` in `data()`; the header comment.
- `web/src/game/walker.js`: `tick()` asks `g.expedition?.promptWalker?.(s)`
  after `ashore.promptAshore`; `interact()` asks `g.expedition?.interact?.()`
  after `ashore.interact`.
- `web/src/ui/hud.js`: `action("interact")` chain gains
  `g.expedition?.interactBoat?.()` just before `g.ashore?.interactBoat?.()`.
- `web/src/game/journal.js`: two FEATS appended (`expedition`, `expedition-gold`).
- `web/src/ui/panels.js`: JournalPanel adds `${g.expedition?.journalHtml?.() || ""}` after trails.

Buttons in the cards and the journal use `data-exp` and one delegated click
listener on the UI root, so panels.js needs no binding hook. The cards
register with the HUD as `expedition`, `expfire` and `logbook`.

## Save

One new optional field, `expedition: { active, done, best, last }`:
`active` is the run in progress (`food`, `stamina`, `pack`, `far`, `from`,
`stageFrom`, `startDay`, `lastDay`, `stages`, `cur`, `rough`, `wild`,
`meals`) or null; `last` is the last logbook. A missing field loads as no
run; a non-object is dropped by `normalizeSave`; bad contents are repaired
piece by piece by `cleanExpedition` (never throws); keys this build does not
know are kept. Tests: garbage repair, a 0.4.1-shaped save loading and
round-tripping a run in progress through the real `Save`, and a damaged field.

## Known gaps

- The wild-camp landing is the walker on a bank beside the boat; there is no
  pull-the-boat-up animation, and the fire is not saved (relight after a reload).
- The rank gate counts the rank at the time; the notice post is drawn as
  lines and points, not a mesh.
- Progress counts only on the Long Water's channel; a teleport other than the
  shuttle (walking the boat to another camp's dock) is not caught.
- Gamepad works inside the expedition cards (D-pad/stick, A, B); the
  journal's buttons still need touch, mouse or keyboard, as elsewhere.
- Other players do not see your expedition or your fire.
- Headless checks covered the tiny world only, with the boat placed by
  script; a full run paddled by hand has not been timed. The pace is reckoned
  from the Descent race: its gold pace (3.6 m/s over about 3.9 km) is about
  18 in-game hours of paddling, so a racer needs two days and an easy
  paddler (2.5 m/s, about 1.6 km a day from 09:00 to 20:00) three. Three
  days with no swims is still gold.

## Stills

`docs/playtests/0.5.0/expedition/` (tiny world, headless Chromium with
SwiftShader, sim stepped by hand; the boat was placed by script, and the
rank set to Deckhand from the console). Each name has a `-desktop` (1280×720)
and a `-phone` (390×844, touch) still:

- `notice`: the notice post at Tarn Hut with its label (3D).
- `briefing`: the briefing card with the route strip, rules and a packed pack.
- `river-hud` / `river`: on the Meadows with the day/food chip and the NEXT
  line (page) and the 3D view.
- `wild-fire`: a fire lit on a bank at dusk, the boat pulled in (3D).
- `fire-card`: your fire's card (eat, cook, rest until morning).
- `journal`: the journal's Expedition section mid-run.
- `logbook`: the logbook at the sea: gold, two days, day tiles.

Page stills swap the live WebGL canvas for a still of itself first
(`page.screenshot` hung on the live canvas). The day colours on the route
strip were changed after the stills (the second day is now green, not blue).
