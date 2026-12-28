#!/bin/sh
# Builds the command line tool at cli/hematype, or cli/hematype.exe on Windows:  sh build/cli.sh [TARGET]
# TARGET is for another kind of machine than this one, such as macos-x64.
# Needs node and a C toolchain. On Linux, musl-dev makes a static program that runs on any distribution.
# On Windows, run it in Git Bash with LLVM and the Visual Studio Build Tools installed.
set -eu
cd "$(dirname "$0")/.."
ver=$(sed -n 's/.*toolchain: "\(.*\)".*/\1/p' cli/package.blood)
bin=.work/cli-$ver
[ -d "$bin" ] || sh build/get-blood.sh "$ver" "$bin"
node build/pack.mjs
target=${1:-} exe=
# The program has to run on processors older than this one.
cpu=generic
case "$(uname -s)" in
  Linux) [ -n "$target" ] || [ ! -e "/usr/lib/$(uname -m)-linux-musl/libc.a" ] || target=$(uname -m)-unknown-linux-musl ;;
  MINGW* | MSYS*) exe=.exe cpu=x86-64 ;;
esac
export BLOOD_CPU="${BLOOD_CPU:-$cpu}"
cd cli
# The Windows archive keeps its programs one folder down.
bin=$(cd "../$bin" && pwd)
PATH="$bin:$bin/bin:$PATH"
blood pkg fetch
blood build --release ${target:+--target "$target"} -o hematype$exe
