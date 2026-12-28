#!/bin/sh
# Unpacks one official Blood release for Linux x86-64 and checks its SHA-256:  sh build/get-blood.sh 0.0.25 DIR
set -eu
ver=${1:?usage: sh build/get-blood.sh VERSION DIR} dir=${2:?usage: sh build/get-blood.sh VERSION DIR}
base=https://github.com/anomalyco/blood/releases/download/v$ver
file=blood-$ver-linux-x86_64.tar.gz
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/$file" "$base/$file"
curl -fsSL -o "$tmp/SHA256SUMS.txt" "$base/SHA256SUMS.txt"
(cd "$tmp" && grep "  $file\$" SHA256SUMS.txt > one && sha256sum -c one)
mkdir -p "$dir"
tar -xzf "$tmp/$file" -C "$dir"
"$dir/blood" --version
