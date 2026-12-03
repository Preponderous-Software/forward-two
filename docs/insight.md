# Play stats (insight)

Forward Two can tell its own relay, anonymously, how people play: where they
stop, which rapids tip them out, which races they finish, which features they
try. This page covers what is collected, what is not, how players turn it off,
and how to read the data.

## What is collected

A batch of small events, sent at most every 30 seconds and when the page is
hidden or closed. Every batch carries:

| Field | What it is |
| --- | --- |
| `install` | A random UUID made on this device (`crypto.randomUUID`). Not derived from anything. Made only while sharing is on, and deleted when it is turned off. |
| `session` | A random id for this visit. |
| `version` | The game's version. |

And up to 50 events, each one of these:

| Event | Fields |
| --- | --- |
| `session-start` | boat, device class (phone, tablet, desktop), touch, world preset, returning |
| `session-end` | seconds played, the furthest place reached, how many places reached, where the session was (title, menu, map, a rapid, a race, ashore, flat water...) |
| `run-start` | course |
| `run-finish` | course, time, medal, personal best or not |
| `run-abandon` | course, time so far, the gate reached |
| `capsize` | the rapid (by name), its class, position rounded to 50 m |
| `first-use` | a feature id (once per device, ever) |
| `error` | an error code and the first 120 characters of its message |

The relay checks every field against `web/src/net/insight-schema.js` (the
game uses the same file) and drops anything else.

## What is not collected

- No names, no boat colours, no chat, no free text a player typed.
- No IP addresses. The relay uses the address only as a key for its rate
  limiter, in memory, and never writes it anywhere.
- No precise positions: capsizes are rounded to 50 m. (Ghost paths on the race
  boards were already public; the report reads them, without their names.)
- Nothing from a browser that sends Do Not Track or Global Privacy Control
  (checked in the game, and again on the relay via the `DNT` / `Sec-GPC`
  headers), from `localhost`, `.local` or automated browsers, or when the game
  is offline.

## The switch

- On by default. The first time, a small notice explains it, links
  <https://danielstephenson.dev/usage-reporting>, and offers **OK** or
  **Turn off**.
- **Menu > Settings > Share anonymous play stats** turns it on or off at any
  time. Off takes effect at once: queued events are dropped and the install id
  is deleted.
- It fails closed. The setting lives in `localStorage` under `f2.stats.v1`,
  apart from the save, so "New game", updates and save repairs never touch it.
  Only the exact value `on` (or no value at all, before the notice) means on;
  anything else, or storage that can't be read, means off, and an unreadable
  value is never written over.
- `?telemetry=force` skips the local-host and automated-browser checks, for
  testing against a local relay. It never overrides Do Not Track, GPC or the
  switch.

## For feature code

```js
import { track } from "../game/insight/insight.js";
track("first-use", { feature: "fishing" });   // [a-z0-9-]{1,40}; sent once per device
```

`track` never throws and does nothing while sharing is off.

## Getting the data and running the report

The relay appends to `<data>/events/events-YYYY-MM-DD.jsonl` (UTC days, with
`.1`, `.2`... past 64 MB). Ghost boards are in `<data>/ghosts/`. With the
Docker image the data is the `/data` volume.

```sh
# copy the data from the box (adjust host and volume path)
ssh box 'docker run --rm -v f2data:/data alpine tar -C /data -cz events ghosts' > f2-data.tgz
mkdir -p f2-data && tar -C f2-data -xzf f2-data.tgz

# build the report (one self-contained HTML file, no scripts)
node tools/insight/report.mjs --data f2-data --out insight.html
node tools/insight/report.mjs --demo --out insight-demo.html   # synthetic data, to see the layout
```

`--seed` (default 1) and `--preset` (default `small`) pick the world the map is
drawn from; use the relay's `F2_SEED`.

The report shows: the funnel (sessions, started a race, finished one, won a
medal), where sessions ended, session lengths, capsizes per rapid, features
tried, the furthest place reached, a map of the rivers with ghost-path heat and
capsize spots, races per course, boats, devices, versions and errors.

## Trace (optional)

With `F2_TRACE_URL` and `F2_TRACE_KEY` set, the relay also reports each
`session-start` to trace as `session-start` with only the tags `version` and
`install`, so trace can count active installs per version. The key stays on the
relay; the browser never sees it. Unset, nothing goes to trace.
