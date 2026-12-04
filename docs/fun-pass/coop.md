# Co-op on the river (0.5.0 lane)

Session: Tandem

Friends can now paddle together: make a party, share its code or link, see
each other clearly on the water and the map, regroup on the leader, run a
stretch together on a guide's calls, and share a fire.

## What players can do

- **Start or join a party.** The party button (two heads, top right, or `G`;
  pad L3) opens the party card. *Start a party* gets a code like `HERON-482`,
  easy to read out loud. *Copy link* (or *Share* on a phone) gives a link with
  `?party=HERON-482`; opening it joins straight away. A friend can also type the
  code: case, spaces and a missing dash are forgiven (`heron 482` works).
  Up to four paddlers a party. The leader has a crown.
- **See your party.** Party members' boats get a slow ring on the water in
  their colour and a pennant diamond above them, on top of the usual name tag.
  Beyond the name tag's range a long-range tag stays: `Birch · 1.2 km`. A strip
  of chips under the meters shows each member, what they're doing (boat, on
  foot, at a fire) and how far away; tapping a chip opens the party. On the map
  they're drawn as big dots in their colours with names.
- **Regroup.** The leader presses `Y` (the card's *Regroup on me*, pad R3).
  Everyone else hears a whistle, gets a toast, a tall beacon of light at the
  leader's spot, a pulsing ring on the map, and a chip with an arrow and the
  distance. It clears when you get within 25 m, after a minute, or on a tap.
- **Co-op descent.** At any race start buoy the leader picks the stretch and
  who guides (role tiles in the card), then *Plan the run*. Everyone else is
  asked to say *I'm ready to paddle / guide*. When all are ready the relay
  starts a 5 s countdown on its own clock.
  - The **guide** sees the rapid calls as usual, plus four call buttons on the
    right: *Left*, *Right*, *Eddy out*, *Stop* (keys `Z` `X` `V` `Q`, or flick
    the right stick left, right, down, up).
  - The **paddlers'** call lane is dimmed to a third (the guide is their eyes);
    each guide's call pops up big in the middle with a drawn tile in the
    guide's colour, a whistle (and the guide voice for left and right), and a
    phone buzz. A stroke that matches within 2.5 s counts as followed
    (left/right want that stroke; eddy out/stop want a back stroke).
  - Everyone must reach the last gate. The run's clock is the relay's start
    time, for everyone. A shared result card shows each paddler's time, swims,
    calls followed, the guide's calls, and a team time (the last one home)
    with a medal by the course's medal times, and "home together" when the
    party finished within 20 s of each other. 15 pay each.
- **Shared fire.** At a camp's fire card, a *Round the fire* section shows
  party members at the same fire with their creel (drawn fish tiles), and your
  fish as tiles under *Give Birch a fish*. A gift goes through the relay and
  lands in their creel with a card; it only leaves your creel when the relay
  confirms. When you cook with party members at the same fire, they eat too
  and get the meal's perk for its full time ("A shared supper" card).

Offline (no relay, `?server=off`, or the relay down) the party card says so and
nothing else changes. The party code is kept per tab (sessionStorage), so a
dropped connection or a reload rejoins the same party; if the relay forgot the
party (a restart), the first one back remakes it under the same code.

## Try it with two browsers

```sh
DO_NOT_TRACK=1 F2_DATA=/tmp/f2-coop node server/main.js --static web --port 8874 --host 127.0.0.1
```

1. Browser 1: <http://127.0.0.1:8874/?world=tiny&nosave=1&skip=1&server=ws://127.0.0.1:8874>
   (`?server=` is needed only because the page's meta tag points at the hosted relay).
2. Press `G`, *Start a party*, *Copy link*.
3. Browser 2 (a private window, so it has its own name): open the link, or
   open the same URL, press `G` and type the code.
4. Paddle to the Meadow Sprint start (the green buoy below Meadow Fork). In
   browser 1, pick who guides and *Plan the run*; in browser 2, *I'm ready*.
   The guide presses `Z` / `X` / `V` / `Q`.
5. Step ashore at Meadow Fork (`E`) in both, walk to the fire, and give a fish
   or cook for two. (Catch a fish first, or in the console:
   `__f2.ashore.creel.push({id: "dace", kg: 0.2})`.)

The headless run that made the stills is two Playwright pages in one browser
(desktop 1280x720 and a 390x844 touch phone); see "Playtest" below.

## Relay protocol additions

All in `server/party.js`, routed from `Hub.onMessage` for the types it owns.
Every field is checked in `server/validate.js`; malformed messages are struck
(the usual 60-strike cut), well-formed ones in the wrong state (latency) are
ignored, and nothing throws. Each type also has its own pace on top of the
connection's token bucket (dropped quietly, like emotes). Nothing is stored;
no IPs; everything lives in the room and goes when the party empties.

Client to relay:

| type | fields | checks | pace |
|---|---|---|---|
| `party-create` | `code?` | code `^[A-Z]{3,10}-\d{3}$` if given (a rejoin asks for its old code); 64 parties a room | 1 s |
| `party-join` | `code`, `rejoin?` | code format; party exists (else `party-error none`, or remade when `rejoin: true`); 4 a party (`full`) | 1 s |
| `party-leave` | | | |
| `party-regroup` | | leader only; uses the leader's last relayed state, never client x/z | 3 s |
| `coop-plan` | `course`, `guide` | known course id; guide is a member; leader only; 2+ members; no run under way | 1 s |
| `coop-ready` | | a plan is open; all ready starts the run (`coopLobbyMs` 5 s) | |
| `coop-cancel` | | leader or guide | |
| `coop-call` | `call` | `left`/`right`/`eddy`/`stop`; the run's guide only; not before the start | 0.6 s |
| `coop-finish` | `ms`, `swims?`, `followed?` | 1 s to 1 h; cannot beat the relay's clock (2 s slack); counts 0..999; followed capped at calls made | |
| `fire` | `camp` (or `null`), `creel` | camp `^[a-z0-9-]{1,24}$`; creel up to 6 fish, each a known species at a weight it can have | 0.25 s |
| `gift` | `to`, `fish` | both in the party, both at the same fire; the fish must be in the giver's declared creel (and is moved there, so it can't be given twice); recipient's creel not full | 1 s |
| `meal` | `dish` | a known recipe; giver at a fire; goes only to members at the same camp | 5 s |

Relay to client: `party` {code, leader, members [{id, name, colour, boat,
fire}], plan, run}, `party-left` {code, why}, `party-error` {code: none, full,
busy, fire, creel; msg}, `party-regroup` {id, x, z}, `coop-plan` {course,
guide, ready, by}, `coop-start` {course, at, guide, crew}, `coop-call` {id,
call}, `coop-result` {course, final, guide, calls, results [{id, name, ms|null,
swims, followed, left?}]}, `coop-cancel` {by, why}, `party-fire` {id, fire},
`gift` {from, to, fish, camp}, `party-meal` {id, dish, camp}.

Server changes:
- `server/party.js` (new), three one-line hooks in `server/rooms.js`
  (`Hub` constructor, `onMessage` default branch, `leave()`, `tick()`), and
  co-op validators in `server/validate.js`.
- `server/validate.js` now imports `web/src/game/fishing.js` (pure, no DOM) for
  species weights and recipes; `server/Dockerfile` copies it (the Dockerfile
  test checks this). If the tackle-shop lane adds species, gifts of them are
  checked automatically.
- `Hub` options take `party: {partySize, maxParties, coopLobbyMs, gaps}`.
- The relay needs a redeploy for any of this to work online; an old relay
  strikes the new types as "unknown type" (60 strikes cut the connection, so
  an old relay with a co-op client would only cut a player who spams the
  party card; normal play sends none of these unless a party is made).

## Save

One new optional field, `coop`: `{descents, guided, gifts, meals}` (counts).
Missing in older saves: zeros. Not an object: dropped by `normalizeSave`, the
rest of the save kept. A build without co-op keeps it as an unknown field.
Tested in `tests/coop.test.js` ("save: the optional coop tally ..."). Gifts and
shared meals change `ashore.creel` and `ashore.meal`, which were already saved.
Party membership, plans, runs and fires are session-only (the party code is in
sessionStorage `f2.party`, never in `f2.save.v1`).

## Hooks in shared files (for merging with the other lanes)

Each is one line marked `co-op`:

- `web/src/game/game.js`
  - `init()`: after the Trails line, `this.coop = new Coop(this)` (dynamic
    import, try/catch).
  - `playerStroke(kind)`: after the boat-fishing early return,
    `this.coop?.onStroke?.(kind);`
  - `tick(dt)`: after `this.trails?.tick(dt);`, `this.coop?.tick(dt);`
  - `draw(dt)`: after the trails draw, `this.coop?.draw(R, this.labelText, dt);`
- `web/src/game/save.js`
  - `normalizeSave()`: `"coop"` added to the must-be-an-object list.
  - `apply()`: `step("coop", () => g.coop?.restore(d.coop));`
  - `data()`: `...(g.coop ? { coop: g.coop.data() } : {})`
- `web/src/game/ashore.js`
  - `Ashore.cook(r)`: after `g.save?.soon();`, `g.coop?.onCook?.(r);`
  - `FirePanel.render()`: `${g.coop?.fireHtml?.(c) || ""}` after `${wishHtml}`,
    and `g.coop?.bindFire?.(this.el);` after the close button's handler.
- `web/src/ui/panels.js` `MapPanel.draw()`: after the trails map line,
  `g.coop?.drawMap?.(ctx, k);`
- `web/src/net/net.js` `Net.handle()`: a `default:` branch that emits
  `"message"` for types Net doesn't know (net/party.js listens).
- `server/rooms.js`: see above.

No edits to `hud.js`, `journal.js`, `input.js`, `others.js` or `game.css`: the
party button is inserted into `.hud-right` before the map button by
`coop.js`, the party card registers as `hud.panels.party` (so Esc closes it),
and the CSS is injected by `coop.js`. New keys: `G`, `Y`, `Z`, `X`, `V`, `Q`
(none were bound). Pad: L3 (10), R3 (11), the right stick while guiding (it
also nudges the camera, as it always does), and D-pad/A/B inside the party
card.

## Tests

- `tests/coop-server.test.js` (9): real relay, raw WebSocket clients:
  validators; create/join/full/leader hand-over/leave; a dropped member and a
  rejoin after the relay forgot the party; regroup (leader only, relayed
  position); a full descent (plan, roles, start, guide-only calls, a time from
  the future refused, partial and final results); a member dropping mid-run;
  the shared fire (catch relayed, gift refused when not at the same fire, a
  fish not in the creel struck, a gift can't be given twice, shared meal);
  a batch of malformed messages that strike without crashing the relay;
  per-type pacing.
- `tests/coop.test.js` (10): pure helpers; Party over a fake socket (join from
  a link, session memory, rejoin after a drop, leave; plan, start, calls,
  results, fire, gift, meal, regroup; malformed messages); Coop with no DOM
  (fire sync, gift in and out, full creel, shared meal, a descent's gates,
  followed calls and swims, the relay dropping mid-run, no relay at all); the
  save field.

## Known gaps

- Co-op runs use the race courses' gates. Crossing the start buoy during a
  co-op run also starts the usual solo race on that course, so a medal card
  for your own time can show as well as the co-op card.
- A paddler's dimmed lane still shows the rapid calls faintly: the guide's
  calls add to them rather than replace them. That was a choice to keep the
  rhythm game fair for the paddler; hiding the lane fully was not tried.
- The relay cannot know what is really in a creel: it checks gifts against the
  creel the client declared at the fire (valid species and weights, at most
  six, each fish given once). A modified client could still invent a fish to
  give. Shared meals are likewise trusted (they only give a perk).
- Calls arrive with network latency (one relay hop); there is no lead time
  compensation. The guide should call early.
- Gamepad: the guide's right-stick flick also nudges the camera (input.js
  owns the stick). Panels other than the party card have no D-pad navigation.
- A party is per room: friends in different `?room=` values can't see each
  other's party (the share link carries the room, so links work).
- Only up to 16 remote boats get meshes (`MAX_REMOTE`): in a very busy room a
  far party member may show only as the long-range tag and on the map.
- Not tested on a real phone or a real gamepad; touch was tested in headless
  Chromium with touch emulation (390x844).

## Playtest

Stills in `docs/playtests/0.5.0/coop/`. They come from one two-page Playwright
run against a local relay on 127.0.0.1:8874. Page "Alder" is a 1280x720
desktop; it leads and guides. Page "Birch" is a 390x844 touch phone; it joins
by typing the code in lower case with a space, and it paddles. The run passed
end to end with no page errors.

- `party-card-desktop.jpg`: Alder's party card after "Start a party", with the code and link.
- `party-card-phone.jpg`: Birch's card after joining by typed code.
- `partners-desktop.jpg`, `partners-phone.jpg`: both boats at the Meadow Sprint
  start, with the coloured ring, name tag and party strip chip.
- `regroup-phone.jpg`: Birch about 95 m upstream after Alder pressed Y. It
  shows the "Regroup: Alder 80 m" chip and the beacon.
- `map-phone.jpg`: the party and the regroup mark on the map.
- `fire-desktop.jpg`: Alder at Meadow Fork, with "Round the fire" showing
  Birch's creel and the "Give Birch a fish" tiles.
- `fire-gift-phone.jpg`: Birch after the gift arrived; the trout moved between
  creels through the relay. Alder then cooked Fish on a stick, and Birch got
  the same meal and perk (the script waited for it).
- `guide-desktop.jpg`: Alder guiding a co-op descent, with the call buttons
  and the Z/X/V/Q key hints.
- `call-desktop.jpg`, `call-phone.jpg`: Birch receiving a call. The pop is held
  on screen for these stills, because a SwiftShader screenshot takes longer
  than the pop lasts. A run earlier the same day caught "Eddy out!" without
  any help.

Not checked in a browser: a full co-op descent to the shared result card.
The tests cover it, but the run was cancelled after the calls. Also unchecked:
a real phone, a real gamepad, sound, and real network latency. Every
SwiftShader page screenshot took 20 to 60 s; when one timed out, the script
fell back to a still of the canvas alone.
