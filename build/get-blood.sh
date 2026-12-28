#!/bin/sh
# Unpacks one official Blood release for this machine and checks its SHA-256:  sh build/get-blood.sh 0.0.25 DIR
set -eu
ver=${1:?usage: sh build/get-blood.sh VERSION DIR} dir=${2:?usage: sh build/get-blood.sh VERSION DIR}
case "$(uname -s) $(uname -m)" in
  'Linux x86_64') for=linux-x86_64 ;;
  'Linux aarch64' | 'Linux arm64') for=linux-arm64 ;;
  'Darwin arm64') for=macos-arm64 ;;
  *) echo "Blood has no release for $(uname -sm)" >&2; exit 1 ;;
esac
base=https://github.com/anomalyco/blood/releases/download/v$ver
file=blood-$ver-$for.tar.gz
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/$file" "$base/$file"
curl -fsSL -o "$tmp/SHA256SUMS.txt" "$base/SHA256SUMS.txt"
sum=sha256sum
command -v sha256sum > /dev/null || sum='shasum -a 256'
(cd "$tmp" && grep "  $file\$" SHA256SUMS.txt > one && $sum -c one)
mkdir -p "$dir"
tar -xzf "$tmp/$file" -C "$dir"
"$dir/blood" --version
