#!/bin/sh
# Brings site/ up to the newest Blood release, or does nothing when it is there already:  sh build/update.sh
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
now=$(node -p 'JSON.parse(require("fs").readFileSync("site/services.json", "utf8")).version')
latest=$(git ls-remote --tags https://github.com/anomalyco/blood 'v*' | sed -n 's#.*refs/tags/v\([0-9]*\.[0-9]*\.[0-9]*\)$#\1#p' | sort -V | tail -1)
[ -n "$latest" ] || { echo "Could not read Blood's releases" >&2; exit 1; }
[ "$latest" != "$now" ] || { echo "No new release. The index is at $now."; exit 0; }
if ! curl -fsIL -o /dev/null "https://github.com/anomalyco/blood/releases/download/v$latest/blood-$latest-linux-x86_64.tar.gz"; then
  echo "Blood $latest has no Linux archive yet. The index stays at $now."
  exit 0
fi
echo "Blood $now -> $latest"
sh build/get-blood.sh "$latest" ".work/bin-$latest"
PATH="$root/.work/bin-$latest:$PATH" sh build/refresh.sh "$latest"
