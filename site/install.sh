#!/bin/sh
# Installs the hematype command:  curl -fsSL https://coordinate-cat.github.io/hematype/install.sh | sh
# It downloads the newest release, checks its SHA-256 and puts one file in ~/.local/bin, or in $HEMATYPE_DIR.
set -eu

main() {
  dir=${HEMATYPE_DIR:-$HOME/.local/bin}
  base=https://github.com/Coordinate-Cat/hematype/releases/latest/download
  case "$(uname -s) $(uname -m)" in
    'Linux x86_64') file=hematype-linux-x86_64 ;;
    'Linux aarch64' | 'Linux arm64') file=hematype-linux-arm64 ;;
    'Darwin arm64') file=hematype-macos-arm64 ;;
    'Darwin x86_64') file=hematype-macos-x86_64 ;;
    # Git Bash, which is also what Claude Code runs commands in on Windows.
    MINGW* | MSYS* | CYGWIN*)
      # PowerShell 7 leaves a PSModulePath behind that keeps Windows PowerShell from finding its own commands.
      env -u PSModulePath powershell.exe -NoProfile -Command 'irm https://coordinate-cat.github.io/hematype/install.ps1 | iex' < /dev/null
      exit ;;
    *) echo "hematype: no program for $(uname -sm) yet. The page works anywhere: https://coordinate-cat.github.io/hematype/" >&2; exit 1 ;;
  esac
  if [ "$(uname -s)" = Darwin ] && [ "$(sw_vers -productVersion | cut -d. -f1)" -lt 15 ]; then
    echo 'hematype: this needs macOS 15 or newer. The page works anywhere: https://coordinate-cat.github.io/hematype/' >&2; exit 1
  fi
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL -o "$tmp/$file" "$base/$file"
  curl -fsSL -o "$tmp/SHA256SUMS" "$base/SHA256SUMS"
  sum=sha256sum
  command -v sha256sum > /dev/null || sum='shasum -a 256'
  (cd "$tmp" && grep "  $file\$" SHA256SUMS > one && $sum -c one > /dev/null) || { echo 'hematype: the download is damaged. Nothing was installed.' >&2; exit 1; }
  chmod 755 "$tmp/$file"
  mkdir -p "$dir"
  mv "$tmp/$file" "$dir/hematype"
  echo "Installed $dir/hematype"
  case ":$PATH:" in
    *":$dir:"*) echo 'Try: hematype' ;;
    *) echo "Add $dir to your PATH, or run it as $dir/hematype" ;;
  esac
}

# The last line, so that a download that stops halfway runs nothing.
main
