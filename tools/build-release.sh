#!/usr/bin/env bash
# Builds the release downloads, in the shape every release since 0.1.0 has had:
#   forward-two-<version>-web.zip        the game: web/ (what the arcade deploy ships) with LICENSE,
#                                        README.md and CHANGELOG.md, in a top folder forward-two-<version>/
#   forward-two-<version>-server.tar.gz  the multiplayer service: package.json, LICENSE, server/ (no
#                                        Dockerfile) and the web/src modules the server imports, in a
#                                        top folder forward-two-<version>-server/; run it with
#                                        `node server/main.js` (see server/README.md)
#   SHA256SUMS                           both files' SHA-256, as in every earlier release
#   forward-two-<version>-server.tar.gz.sha256
#                                        the tarball's own sidecar (the release workflow adds the zip's)
# Files are taken from git (tracked files only), so a stray local file never ships.
#   tools/build-release.sh <version> [out-dir]   (out-dir defaults to dist)
set -euo pipefail
version="${1:?usage: tools/build-release.sh <version> [out-dir]}"
out="${2:-dist}"
slug=forward-two
root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

copy() {  # copy tracked files (paths relative to the repository root) into $1
  local dest="$1"; shift
  (cd "$root" && git ls-files -z -- "$@" | xargs -0 -I{} cp --parents {} "$dest/")
}

# the game
web="$slug-$version"
mkdir -p "$stage/$web"
copy "$stage/$web" web LICENSE README.md CHANGELOG.md
rm -f "$out/$web-web.zip"
(cd "$stage" && python3 -m zipfile -c "$out/$web-web.zip" "$web")

# the multiplayer service: server/ and, from web/src, every module it imports (followed through
# their own relative imports)
srv="$slug-$version-server"
mkdir -p "$stage/$srv"
mapfile -t shared < <(cd "$root" && node --input-type=module -e '
  import { readFileSync } from "node:fs";
  import { dirname, join, normalize } from "node:path";
  const seen = new Set(), todo = process.argv.slice(1);
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["\x27](\.{1,2}\/[^"\x27]+)["\x27]/g)) todo.push(normalize(join(dirname(f), m[1])));
  }
  for (const f of [...seen].filter((f) => f.startsWith("web/")).sort()) console.log(f);
' $(git -C "$root" ls-files 'server/*.js'))
[ "${#shared[@]}" -gt 0 ] || { echo "no web/src modules found for the server" >&2; exit 1; }
copy "$stage/$srv" package.json LICENSE server "${shared[@]}"
rm -f "$stage/$srv/server/Dockerfile"
rm -f "$out/$srv.tar.gz"
(cd "$stage" && tar --sort=name --owner=0 --group=0 --numeric-owner -czf "$out/$srv.tar.gz" "$srv")

(cd "$out" && sha256sum "$web-web.zip" "$srv.tar.gz" > SHA256SUMS && sha256sum "$srv.tar.gz" > "$srv.tar.gz.sha256")
ls "$out/$web-web.zip" "$out/$srv.tar.gz" "$out/SHA256SUMS" "$out/$srv.tar.gz.sha256"
