# Fun pass: insight (play stats)

Lane: insight (Gauge). Branch `fun/insight`.

## What it adds

Anonymous, minimal play stats so the owner can see how people actually play,
plus a local dashboard. Full description for the owner: `docs/insight.md`.

- `web/src/net/insight-schema.js`: the wire schema (8 event types), shared by
  the game and the relay. `GAME_VERSION` lives here; a test pins it to
  `package.json`, so **bump it with the version** (coordinator).
- `web/src/game/insight/consent.js`: pure: page checks (DNT, GPC, local hosts,
  automation, offline; `?telemetry=force` for local testing), the fail-closed
  switch (`f2.stats.v1`), install id, first-use bookkeeping, `Batcher`
  (30 s / pagehide, 50 per batch).
- `web/src/game/insight/insight.js`: browser glue. Watches the game from its
  own 500 ms timer (no game.js edits): run start/abandon (races.run identity),
  run finish (wraps `races.finish`), capsizes (`boat.flips`), places reached,
  quit point at pagehide, uncaught errors and error screens. Delivery: fetch
  keepalive as text/plain (no preflight), beacon only without fetch, to
  `<relay>/api/river-log`.
- `web/src/game/insight/menu.js`: the Settings switch row.
- `server/events.js` + `server/app.js`: `POST /api/river-log` and
  `/api/events` (alias; the game uses river-log because EasyPrivacy blocks
  `/api/events` beacons, the Forward One lesson). Strict schema, 20 batches a
  minute per client, `DNT`/`Sec-GPC` headers answered 204, no address stored,
  daily rotating JSONL under `<data>/events/`. Optional trace forwarding
  (`F2_TRACE_URL` + `F2_TRACE_KEY`, plain-JS port of trace-client's report).
- `tools/insight/report.mjs` (+ `fixture.mjs`): one self-contained HTML report.
  `node tools/insight/report.mjs --demo` shows it with synthetic data.

## How a player finds it

- First session (once the title card is closed): a small notice under the top
  bar: "Forward Two shares anonymous play stats ... What's shared" with **OK**
  and **Turn off** (touch-sized buttons). OK never shows it again.
- Menu > Settings > "Share anonymous play stats: on/off" (shows why when it
  is locked off: DNT, GPC, offline, local build).

## first-use call sites for the other lanes (coordinator wires at integration)

```js
import { track } from "../game/insight/insight.js";   // path from web/src/game/
track("first-use", { feature: "<id>" });
```

Suggested ids and places: `fishing` (first cast), `campfire` (first fire lit),
`portage` (first carry), `lookout` (first lookout reached), `photo` (first
photo taken), `playboating` (first trick), `slalom` (first slalom gate run),
`roll` (first roll), `weather` (first weather change seen, or the forecast
opened), `notice-board` (first time the notice board opens). Ids must match
`[a-z0-9-]{1,40}`; each is sent once per device. The report lists whatever ids
arrive, no list to keep in sync.

## Shared hubs touched (exact)

- `web/src/main.js`: 1 import, `insight.boot(q)` after `q`, `insight.attach(game)` after `game.start()`.
- `web/src/ui/errors.js`: 1 line in `showError` (`globalThis.__f2ReportError?.(code, detail)`).
- `web/src/ui/panels.js`: 1 import, `${statsRow()}` after the Settings row, `wireStats(...)` before `#m-save`.
- `server/app.js`, `server/main.js`, `server/README.md`: endpoint, env vars, docs.

`game.js`, `hud.js`, `save.js`, `progress.js`, `input.js`, `races.js`: untouched.

## Save fields

None. The switch, install id and first-use list are separate localStorage
keys (`f2.stats.v1`, `f2.stats.install.v1`, `f2.stats.firsts.v1`), outside the
save, so "New game" and save repair never touch them.

## Tests

`tests/insight.test.js`: schema (accept/reject per type, strict envelope),
page checks (DNT, GPC, local hosts, automation, force never beats DNT/GPC),
switch fail-closed (garbage values, throwing and write-dropping storage),
install id, batching (interval, pagehide flush, split, stop), delivery order,
relay (both paths, no address in data, 400/405/413/429, DNT/GPC 204, CORS),
log rotation (day and size, restart), trace forwarder (off unless both env
vars, only version+install, never throws, real HTTP round trip), report from
the synthetic fixture and from zero data.

## Screenshots

`docs/playtests/0.3.0/insight/`: `notice.jpg` (first-run notice),
`menu.jpg` / `menu-off.jpg` (Settings switch), `report.jpg` (dashboard from
synthetic data), `report-phone-dark.jpg` (390 px, dark). Headless notes: the game ran against a local relay on :8836
with `?telemetry=force`, and the events landed in the relay's JSONL.

## Known gaps / risks

- `GAME_VERSION` must be bumped with `package.json` (the test catches drift).
- Run finish is seen by wrapping `races.finish`; if a lane renames it,
  finishes stop being reported (starts and abandons still are). Abandon is
  inferred as "the run ended without passing the last gate".
- `/api/river-log` must be routed to the relay at the edge (it already is if
  the gateway sends all `/api/` to it).
- The hosted relay needs `F2_TRACE_URL`/`F2_TRACE_KEY` only if trace counts
  are wanted; no key was minted.
- "Furthest place" is the reached place furthest (straight line) from where
  the session began, not a river distance.
