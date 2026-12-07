// Files the page asks for by name must be in web/ (it is what the arcade serves).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const web = new URL("../web/", import.meta.url);

test("the loading screen's poster is shipped with the game", () => {
  const main = readFileSync(new URL("src/main.js", web), "utf8");
  const poster = /poster:\s*"([^"]+)"/.exec(main);
  assert.ok(poster, "main.js names a loading poster");
  assert.ok(existsSync(new URL(poster[1], web)), `web/${poster[1]} exists`);
});
