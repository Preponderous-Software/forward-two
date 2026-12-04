# Fun pass: river (lane "river", Session Eddy, 2026-12-02)

More to do on the water itself: three things with skill in them.

## 1. Play waves (surfing, tricks, combos)

A standing wave sits in the calm runout at the foot of each whitewater
stretch (five on seed 1: below Meander Riffle, Lantern Chute, Last Riffle,
Brightwater Rapid 4 and Coldwater Rapid 6). Never below the falls, never inside
a rapid, so the guide never calls over it.

- **Finding it:** a foam crest across the river that piles up on each surge, a
  soft blue beacon and the wave's name (with your best score) from 80 m. Within
  40 m a chip reads "Play wave ahead · back-paddle on the foam"; on the foam it
  becomes "S back-paddle to surf" (on a phone "Tap to surf"; the chip is a button).
- **Riding:** the wave holds the boat bow-upstream and the camera moves to the
  bank. The wave surges once a second (a ring closes on a dot). A stroke on the
  surge throws a trick: left/right = spin, back = ender, forward = blunt.
  Perfect timing pays x1.5; a repeat of the last trick pays half; chaining
  tricks (no more than one empty surge between) builds a combo up to x5; all four
  tricks in one chain pays a Full Set bonus (+50). Off the surge is "Sloppy":
  the combo goes and balance drops. Balance drains while idle; at zero the wave
  flushes you out with a ride card (score, tricks, best combo, personal best per
  wave) and a little pay.
- **Touch:** the existing stroke buttons are the trick buttons; the chip is
  the catch button. Gamepad: the stroke buttons. Held keys do not repeat
  while surfing.

## 2. Combat roll

A capsize no longer goes straight to a swim. The boat goes over and a ring
closes on a target in the middle of the screen for one second: any stroke (or a
tap on the ring) as the rings meet rolls you back up ("Combat roll!", stability
0.4, 0.55 on a perfect). Early, late or no press is the old swim recovery.
Kayaks get the widest window (±0.24 s), then canoe, dory and raft ("Right it!").
A second capsize within 4 s of a roll is a swim. The guide's calls pause while
you are upside down.

## 3. Rapid stamps

Leaving every named rapid stamps it: S Spotless, A Clean, B Ran it, C Rough,
D Swam it, from the guide's stats (perfects, goods, misses, drive strokes).
A roll caps the stamp at B. An ink-stamp card shows the grade, your best
there and "n/20 rapids stamped A or better". Best grades are kept.

## Feats (journal)

Combat Roll, Wave Rider (250 in one ride), Full Set, Spotless (S on class
III+), Stamp Book (A or better on every rapid). Added to `FEATS` from
`game/river.js`; journal.js is untouched.

## Files

- New: `web/src/sim/play.js` (pure: waves, Surf, Roll, rapidGrade),
  `web/src/game/river.js` (game glue, its own HUD and CSS), `tests/play.test.js`.
- Shared hubs touched (small hooks only):
  - `web/src/game/game.js`: import + construct `River` after races; one line
    at the top of `playerStroke`; `flip(force)` asks `river.offerRoll()`
    first; `river.onCaller(e)` in the caller-event loop; `this.river` added to
    the tick and draw system lists.
  - `web/src/game/save.js`: `river` in the object-check list, a `river` restore
    step, `river` in `data()`.
  - `web/src/ui/input.js`: no held-key repeat while `river.busy`.
  - `web/src/sim/rapids.js`: the guide schedules no calls while `boat.capsized`.

## Save fields

`river: { stamps: {rapidName: grade}, surf: {waveId: bestScore}, rolls: n }`,
optional. A 0.2.1 save loads with empty defaults (test); bad values are
dropped one by one.

## Known gaps

- Only five play waves on seed 1 (rapids run back to back up top). More could
  sit in long calm stretches.
- Remote players do not see your tricks or roll (net sends position/heading only;
  spins show, enders do not).
- (0.3.1) Tricks whoosh (brighter with the combo) and rolling up has its own
  sound, on top of the judgment and splash sounds.
- Not tuned against a bot: the surf numbers were checked in tests (an idle
  ride lasts ~8 s; steady perfect tricks never flush).

## Screenshots

`docs/playtests/0.3.0/river/` (tiny world, headless).
