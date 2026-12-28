#!/bin/sh
# Builds the command line tool at cli/hematype:  sh build/cli.sh
# Needs node and a C toolchain. On Linux, musl-dev makes a static program that runs on any distribution.
set -eu
cd "$(dirname "$0")/.."
ver=$(sed -n 's/.*toolchain: "\(.*\)".*/\1/p' cli/package.blood)
bin=.work/cli-$ver
[ -x "$bin/blood" ] || sh build/get-blood.sh "$ver" "$bin"
node build/pack.mjs
target=
if [ -e "/usr/lib/$(uname -m)-linux-musl/libc.a" ]; then
  target="--target $(uname -m)-unknown-linux-musl"
fi
# The program has to run on processors older than this one.
export BLOOD_CPU="${BLOOD_CPU:-generic}"
cd cli
PATH="$PWD/../$bin:$PATH"
blood pkg fetch
blood build --release $target -o hematype
./hematype --version
