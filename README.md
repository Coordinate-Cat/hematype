# Hematype

Finds functions in the [Blood](https://github.com/anomalyco/blood) standard library and official packages by type, services (`needs`) and failures (`fails`). Unofficial.

**Try it: https://coordinate-cat.github.io/hematype/**

    str, str -> Vec<str>            what takes these and gives that
    mut Vec<T>, T                   what takes these
    -> std.sys.SocketAddr           what makes one
    sort: [T]                       name and type together
    str -> Vec<u8> fails {}         and can't fail
    str -> str needs {Fs, Env}      and needs no other service
    parse date                      words in names and docs

## Layout

| Path | What it is |
|---|---|
| `site/` | The whole site. Static files, no build step: `python3 -m http.server -d site` |
| `site/engine.js` | Signature parser, query parser and matcher. No dependencies |
| `site/index.json`, `site/services.json` | Generated |
| `build/update.sh` | Finds the newest Blood release and rebuilds if it is new |
| `build/refresh.sh` | Rebuilds both for one Blood release |
| `build/get-blood.sh` | Fetches one compiler release and checks its SHA-256 |
| `build/build.mjs` | Turns the compiler's output into the index |
| `build/probe.mjs`, `build/check.py` | Write a call to every function from the index and let `blood check` judge it |
| `test/` | `node --test test/engine.test.mjs` |

## Publishing

`.github/workflows/update.yml` looks for a new Blood release every Monday at about 9:00 in Japan, rebuilds the index, commits it and publishes `site/` to GitHub Pages. In the repository's Settings, under Pages, set the source to GitHub Actions once. Run it by hand from the Actions tab.

## A new Blood release

`sh build/update.sh` does all of this when there is one:

    sh build/get-blood.sh 0.0.26 .work/bin
    PATH="$PWD/.work/bin:$PATH" sh build/refresh.sh 0.0.26

It ends in `PASS` or `STOP`. It stops when a test fails, when the compiler accepts under 98% of the calls, or when over a tenth of the functions are gone. In the `refused` lines, `unbound_name` and `type_mismatch` mean the index is wrong. `type_argument`, `view_escapes` and `unsupported construct` are usually limits of a generic wrapper.

## What is left out

Items without `pub`, names marked internal, `std.rt`, `@export` functions, functions whose signature uses a private type, and packages that a project can't fetch. The compiler refuses calls to `std.rt`, `@export` functions and the unfetchable packages from outside. Items without `pub` work today but are due to become private.

## How matching works

Each argument is placed on a parameter, and differences add cost: a `Vec<T>` borrowing as `[T]`, a swapped order, a missing argument, an `Option` where you asked for the value. Type variables must stay consistent, and a bound such as `T: sql.Row` rules out types with no `impl`. Among equal fits, functions used more in Blood's own source come first.

## License

Hematype is under the [MIT license](LICENSE). The signatures and docs in `site/index.json` and `site/services.json` come from Blood, under its own MIT license in [`site/blood-license.txt`](site/blood-license.txt).
