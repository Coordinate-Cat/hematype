# Hematype

Finds functions in the standard library and official packages of the [Blood](https://github.com/anomalyco/blood) programming language (blood-lang) by type, services (`needs`) and failures (`fails`). Unofficial.

**Try it: https://coordinate-cat.github.io/hematype/**

    str, str -> Vec<str>            what takes these and gives that
    mut Vec<T>, T                   what takes these
    -> std.sys.SocketAddr           what makes one
    sort: [T]                       name and type together
    str -> Vec<u8> fails {}         and can't fail
    str -> str needs {Fs, Env}      and needs no other service
    parse date                      words in names and docs

Every result is drawn as a figure: what goes in on the left, what comes out on the right, services from above, failures below. Heavy lines are what fits your search.

                    ╭╌ needs std.sys.Fs
                  ┌─┴───────────────┐
      path: str ━━┥ std.sys.Fs.read ┝━► Vec<u8>
                  └─┬───────────────┘
                    ╰╌ fails std.sys.IoError

## In your terminal

The same search and figures, as one program written in Blood. It holds the index, so it works offline.

macOS 15 or newer, and Linux:

    curl -fsSL https://coordinate-cat.github.io/hematype/install.sh | sh

Windows 10 or 11, in PowerShell. It runs without WSL. In Git Bash, use the line above instead:

    irm https://coordinate-cat.github.io/hematype/install.ps1 | iex

This puts `hematype` in `~/.local/bin`, or `%LOCALAPPDATA%\Programs\hematype` on Windows. Set `HEMATYPE_DIR` for another folder. You can also take a program from [Releases](https://github.com/Coordinate-Cat/hematype/releases/latest) by hand, or run `sh build/cli.sh` to build `cli/hematype` yourself. Blood calls its Windows target experimental, and Windows doesn't know the program's publisher, so it may warn about it.

    hematype                          search as you type
    hematype "str, str -> Vec<str>"   print what fits, the closest one in full
    hematype --json "str -> u64"      one JSON object per line, for scripts and agents

`hematype --help` lists the rest. If the lines don't meet in your terminal, use `--ascii`.

## With Claude Code

A plugin with one skill, which has Claude look a function up before it writes a call. It uses the `hematype` command, so install that first. Then, in Claude Code:

    /plugin install hematype --marketplace Coordinate-Cat/hematype

Without the plugin, a line in your project's `CLAUDE.md` does much of the same:

    Before calling a function of Blood's std or packages, look it up: hematype --json -n 5 "str, str -> Vec<str>"

Assistants that only fetch pages can read [llms.txt](https://coordinate-cat.github.io/hematype/llms.txt), which links to plain-text lists of every function. `?q=` in the page's address opens a search.

## Languages

English, 日本語, 简体中文, 한국어 and Español, on the page and in the terminal. Both follow your system, and `?lang=ja` or `--lang ja` (or `HEMATYPE_LANG=ja`) sets one. Blood's keywords and docs stay as they are in the source.

To add a language, copy `site/lang/en.json` to `site/lang/<id>.json`, translate it, and add it to `site/lang/list.json`. `node --test test/lang.test.mjs` checks that nothing is missing. The Chinese, Korean and Spanish were translated by AI and no native speaker has read them yet. Both the page and the tool say so. [Tell us](https://github.com/Coordinate-Cat/hematype/issues) what is wrong. Once someone has read a language, empty its `draft` and `draft.fix` messages.

## Layout

| Path | What it is |
|---|---|
| `site/` | The whole site. Static files, no build step: `python3 -m http.server -d site` |
| `site/engine.js` | Signature parser, query parser and matcher. No dependencies |
| `site/figure.js` | Draws a function as text |
| `site/lang/` | Messages, one file per language, for the page and the tool |
| `site/install.sh`, `site/install.ps1` | Install the command line tool, the second on Windows |
| `site/index.json`, `site/services.json` | Generated |
| `build/update.sh` | Finds the newest Blood release and rebuilds if it is new |
| `build/refresh.sh` | Rebuilds both for one Blood release |
| `build/get-blood.sh` | Fetches one compiler release and checks its SHA-256 |
| `plugin/`, `.claude-plugin/` | The Claude Code plugin |
| `build/publish.mjs` | Builds what is published: `site/`, a page per language, pages and plain-text lists of every function, `llms.txt` and a sitemap |
| `cli/` | The command line tool, in Blood |
| `build/cli.sh`, `build/pack.mjs` | Build it, with the index and the messages inside |
| `build/build.mjs` | Turns the compiler's output into the index |
| `build/probe.mjs`, `build/check.py` | Write a call to every function from the index and let `blood check` judge it |
| `test/` | `node --test test/*.test.mjs`. `cli.test.mjs` compares the tool with the page and needs `cli/hematype` |

## Publishing

`.github/workflows/update.yml` looks for a new Blood release every Monday at about 9:00 in Japan, rebuilds the index, commits it and publishes the site to GitHub Pages. In the repository's Settings, under Pages, set the source to GitHub Actions once. Run it by hand from the Actions tab.

`.github/workflows/cli.yml` builds and tests the command line tool on each platform. It makes a release when there is a new version of the index, or of the tool in `cli/package.blood` and `cli/main.blood`.

## A new Blood release

`sh build/update.sh` does all of this when there is one:

    sh build/get-blood.sh 0.0.26 .work/bin
    PATH="$PWD/.work/bin:$PATH" sh build/refresh.sh 0.0.26

The tool in `cli/` keeps building with the Blood version named in `cli/package.blood`, and only its index changes. Raise that version by hand, since Blood's syntax still changes.

It ends in `PASS` or `STOP`. It stops when a test fails, when the compiler accepts under 98% of the calls, or when over a tenth of the functions are gone. In the `refused` lines, `unbound_name` and `type_mismatch` mean the index is wrong. `type_argument`, `view_escapes` and `unsupported construct` are usually limits of a generic wrapper.

## What is left out

Items without `pub`, names marked internal, `std.rt`, `@export` functions, functions whose signature uses a private type, and packages that a project can't fetch. The compiler refuses calls to `std.rt`, `@export` functions and the unfetchable packages from outside. Items without `pub` work today but are due to become private.

## How matching works

Each argument is placed on a parameter, and differences add cost: a `Vec<T>` borrowing as `[T]`, a swapped order, a missing argument, an `Option` where you asked for the value. Type variables must stay consistent, and a bound such as `T: sql.Row` rules out types with no `impl`. Among equal fits, functions used more in Blood's own source come first.

## License

Hematype is under the [MIT license](LICENSE). The signatures and docs in `site/index.json` and `site/services.json` come from Blood, under its own MIT license in [`site/blood-license.txt`](site/blood-license.txt). So do the parts of Blood's library inside the command line tool. The page's font is JetBrains Mono, under the [Open Font License](site/font/OFL.txt).
