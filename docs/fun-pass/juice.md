# Fun pass: juice (game feel and polish)

Session: Spray (lane "juice", branch `fun/juice`).

The owner's note after 0.2.0 was "handling seems better, visuals still need
work". This lane makes what already exists feel physical and rewarding,
without new systems to learn.

## What a player notices

| Change | How a player finds it |
| --- | --- |
| Paddle spray: each blade bite throws drops that arc back and fall into the river | Paddle anywhere |
| Bow bursts: punching a wave, hole or pour-over throws spray over the bow, with a small camera bump and splash | Any class II+ rapid |
| Drop plume + camera kick: the foot of a drop throws a big plume and the camera punches in and eases back | Any drop (Ledge Drop, the High Falls) |
| Rock and bank hits: a shower off the bow, a 3D camera shake and a hull thud | Hit a rock |
| Flip: a big splash and a kick | Capsize |
| Roar ahead: a rapid is heard (louder for bigger water) up to 160 m before it is reached | Drift towards any rapid |
| Gulls over the sea and the delta by day | Reach Saltmouth |
| Chimes: a soft note for toasts, a rising arpeggio and gold sparkle for finds, a sparkle run for feats, a warm swell for ranks/letters, a fanfare per medal | Play |
| Medal celebration: illustrated medal swings onto the result card, confetti in the medal's colours over the boat | Finish a race with a medal |
| Find/feat confetti | Find a camp or landmark, earn a feat |
| Title screen: the card sits low over the live valley (no blur) while the camera drifts round the boat; gold title, pulsing Push off | Start the game |
| Dusk: a rose-lavender sky bounce so valleys in the low sun's shadow are no longer near-black | Play through 18:00-21:00 |
| Settings: volume slider, Motion full/reduced, Look normal/inverted | Menu (Esc / menu button) > Settings |

Touch path: nothing new needs a key. Settings are buttons and a range
slider in the menu (top-right menu button); every effect fires from play.
Reduced motion turns off camera shake, kicks, the title drift and the CSS
canvas jitter (the red hit vignette stays, it is information); it defaults
to the OS's `prefers-reduced-motion`.

## Reusable helpers for other lanes

- `game.juice.burst(x, y, z, opts)`: a particle burst (see
  `web/src/render/particles.js` for options: n, speed, up, dir, spread,
  size, px, life, colour/colours, alpha, gravity, drag, floor).
- `game.juice.splash(x, y, z, size, dir?)`: a ready-made water splash,
  size 0..2 (0.3 a paddle bite, 1 a wave over the bow, 2 the foot of a drop).
- `game.juice.kick(0..1)`, `game.juice.shake(0..1)`: camera punch / shake
  (no-ops under reduced motion).
- `game.juice.celebrate(kind, x?, z?)`: confetti + sound; kind is `gold`,
  `silver`, `bronze`, `feat` or `find`.
- `game.audio.play(name, k?)`: synthesised one-shots from
  `web/src/audio/sfx.js`: toast, click, discover, feat, unlock,
  medal-gold, medal-silver, medal-bronze, rank, thud, gull. Add a recipe
  there to add a sound. The same sound plays at most every 80 ms. (It is `play`, not `sfx`:
  `audio.sfx` is already the effects bus GainNode once audio is unlocked.)
- `game.hud.card(html, sound = "rank")`: cards now chime when they show;
  pass `null` when the caller plays its own sound.
- `game.juice.reduceMotion`: check before adding any camera motion.

All of it is cosmetic: nothing changes the sim, the clock or the save.

## Save fields

None. Settings live under their own key `f2.settings.v1`
(`web/src/game/settings.js`), validated on load (bad or missing fields fall
back to defaults, unknown fields kept); damaged or blocked storage means
defaults. `tests/juice.test.js` loads a 0.2.1-shaped save next to settings
and checks it is untouched.

## Files

New: `web/src/render/particles.js`, `web/src/game/juice.js`,
`web/src/game/settings.js`, `web/src/audio/sfx.js`, `web/src/ui/medal.js`,
`web/src/ui/settings-ui.js`, `web/src/ui/juice.css` (loaded by juice.js),
`tests/juice.test.js`.

Shared hubs touched (small hooks only):
- `web/src/game/game.js`: Juice import after audio; `juice.onHit` in
  `penalty`, `juice.onFlip` in `flip`, `juice.onDrop` on the drop event,
  `juice.tick` after the systems tick, `juice.draw` + `pre/postCamera`
  around `this.camera(dt)`; dusk sky bounce added to the ambient lift.
- `web/src/ui/hud.js`: medal art + celebrate in `raceResult`, celebrate in
  `discovery`/`featCard`, `card(html, sound)` chime, toast chime, CSS
  jitter skipped under reduced motion.
- `web/src/ui/panels.js`: MenuPanel renders `settingsHtml(g)` and calls
  `bindSettings`.
- `web/src/audio/audio.js` (not a listed hub): play/setVolume/roarAhead,
  gulls, master gain from volume.

## Known gaps

- Flat tan "shelves" cross the channel at the steps of steep rapids on the
  small and full worlds (visible in every rapid still). They are not the
  shore strip (hiding it leaves them) and only a handful of all-wet grid
  quads let the bed poke through, so they come from the coarse grid
  aliasing narrow, stepped channels: dry bank cells sit inside the drawn
  river. A world-gen / water-mesh fix, out of this lane's scope; worth its
  own issue.
- No hit-stop / slow motion: every hit and drop happens inside a rapid
  where the guide's beat is in game time, so slowing time would knock calls
  off the beat. The kick, shake and plume carry the impact instead.
- The kit has no FOV control, so "FOV kick" is a camera-distance punch.

## Screenshots

Headless stills (small world, `?drive=1`) in `docs/playtests/0.3.0/juice/`:
`start.jpg`, `paddle.jpg` (blade spray), `rapid.jpg` (bow bursts in Tarn
Steps), `drop.jpg` (plume + camera kick), `medal.jpg` (gold confetti),
`dusk.jpg` (19:36, sky bounce and dimmed river). The shelves across the
channel in the rapid stills are the known world-gen gap above.
