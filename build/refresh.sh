#!/bin/sh
# Rebuilds the index for one Blood release:  sh build/refresh.sh 0.0.25
# Needs: git, node 20+, python3, and that same version of `blood` on PATH.
set -eu
ver=${1:?usage: sh build/refresh.sh VERSION}
root=$(cd "$(dirname "$0")/.." && pwd)
work=${HEMATYPE_WORK:-$root/.work}
have=$(blood --version | awk '{print $2}')
[ "$have" = "$ver" ] || { echo "blood on PATH is $have, not $ver" >&2; exit 1; }
src=$work/blood-$ver data=$work/export-$ver

# The first load of the whole checkout can take over 6 GB and be killed. What it cached makes a second try lighter.
save() { out=$1; shift; (cd "$src" && "$@" > "$out") || { echo "  retrying"; (cd "$src" && "$@" > "$out"); }; }

mkdir -p "$data"
cp "$root/site/services.json" "$work/before.json" 2>/dev/null || echo "{}" > "$work/before.json"
[ -d "$src/.git" ] || GIT_LFS_SKIP_SMUDGE=1 git -c advice.detachedHead=false clone -q --depth 1 --branch "v$ver" https://github.com/anomalyco/blood "$src"

echo "1/5 signatures and docs"
save "$data/std.json" blood --json map --sig --docs std/
save "$data/pkg.json" blood --json map --sig --docs pkg/
echo "2/5 services and traits"
names=$(python3 -I -c "
import json, sys
for f in sys.argv[1:]:
    print(*[s['name'] for s in json.load(open(f))['sigs'] if s['kind'] in ('service', 'trait')])" "$data/std.json" "$data/pkg.json")
save "$data/svc.json" blood --json show $names
echo "3/5 index"
rm -f "$data/check.json"
node "$root/build/build.mjs" "$src" "$data" "$ver"
echo "4/5 check against the compiler (a few minutes)"
python3 -I "$root/build/check.py" "$work/check" "$data"
echo "5/5 final index and tests"
node "$root/build/build.mjs" "$src" "$data" "$ver" | head -1
node --test "$root/test/engine.test.mjs" > "$work/test.log" 2>&1 || { grep -E '^(    )?not ok|expected|actual' "$work/test.log"; echo "STOP: tests failed" >&2; exit 1; }
# A release that changed the syntax would shrink the index or fail the check. Neither should reach the page.
node -e '
const read = f => JSON.parse(require("fs").readFileSync(f, "utf8"));
const was = read(process.argv[1]).checked, now = read(process.argv[2]).checked;
const share = now.ok / now.calls;
console.log(`accepted ${(100 * share).toFixed(1)}% of ${now.calls} calls` + (was ? `, before ${(100 * was.ok / was.calls).toFixed(1)}% of ${was.calls}` : ""));
if (share < 0.98) { console.error("STOP: under 98% accepted"); process.exit(1); }
if (was && now.calls < was.calls * 0.9) { console.error("STOP: more than a tenth of the functions are gone"); process.exit(1); }
' "$work/before.json" "$root/site/services.json"
echo "PASS $ver. Publish everything in site/."
