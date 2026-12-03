// The relay image copies only some of web/ (server/Dockerfile). 0.3.0's first
// deploy crashed because server/events.js imported web/src/net/insight-schema.js
// and the Dockerfile didn't copy it. This walks every relative import reachable
// from server/ and checks a COPY line covers it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const IMPORT = /(?:import|export)[^"'`;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

function reachable() {
  const seen = new Set();
  const walk = (rel) => {
    rel = normalize(rel);
    if (seen.has(rel)) return;
    seen.add(rel);
    const src = readFileSync(join(root, rel), "utf8");
    for (const m of src.matchAll(IMPORT)) {
      const p = m[1] || m[2];
      if (p.startsWith(".")) walk(join(dirname(rel), p));
    }
  };
  for (const f of readdirSync(join(root, "server"))) if (f.endsWith(".js")) walk(join("server", f));
  return [...seen];
}

test("the relay Dockerfile copies every file the server imports", () => {
  const sources = readFileSync(join(root, "server/Dockerfile"), "utf8")
    .split("\n").filter((l) => l.startsWith("COPY ")).map((l) => l.split(/\s+/)[1].replace(/\/$/, ""));
  const missing = reachable().filter((f) => !sources.some((s) => f === s || f.startsWith(s + "/")));
  assert.deepEqual(missing, [], `add a COPY line to server/Dockerfile for: ${missing.join(", ")}`);
});
