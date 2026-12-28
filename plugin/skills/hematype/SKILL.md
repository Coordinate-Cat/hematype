---
name: hematype
description: Find functions in the Blood programming language's standard library and official packages by type signature, required services (needs) or failures (fails). Use when writing or fixing `.blood` code and you need a function for a job, are about to write a helper that may already exist, or got an unknown-name or type error for a call into `std` or a package.
allowed-tools: Bash(hematype *)
---

# Hematype

Blood changes between releases, so a remembered function name or signature is often wrong. Look it up.

## Search

    hematype --json -n 5 "str, str -> Vec<str>"

Always put the query in double quotes, since `>` is a redirect in every shell. Always pass a query: without one, `hematype` opens a screen for people.

| Query | Finds |
|---|---|
| `"str -> u64"` | arguments, an arrow, then the result |
| `"mut Vec<T>, T"` | what takes these; a single capital is any type |
| `"-> std.sys.SocketAddr"` | what makes one |
| `"sort: [T]"` | name and type together |
| `"str -> Vec<u8> fails {}"` | what can't fail |
| `"str -> str needs {Fs, Env}"` | what gets by with these services |
| `"parse date"` | words in names and docs (English) |
| `"fn find(hay: str, needle: str) -> Option<u64> {"` | whether a function you are about to write exists |

Options: `--pkg NAME` looks in one package (`std` is the standard library), `--have Fs,Env` or `--have none` limits to the services your function declares, `--safe` leaves out what can fail.

## Read the answer

One JSON object per line, the closest first.

- `call` is the call to write. It ends in `?` when the function can fail. Arguments with a `default` are left out of it.
- `params[].mode` is `mut` or `move` where the call needs that word.
- `closeness` is 5 for a fit and lower for a stretch. `notes` says what differs, such as `gives an Option`.
- `needs` are services that your function has to declare or provide. `fails` are failures to declare or catch.
- `where` holds bounds on type parameters, such as `T: Ord`.
- `add` is the command that adds the package. It is absent for `std`.

Exit status 1 means that nothing fits: drop an argument, put `_` for the result (`"str -> _"`), or search by words. Status 2 is a mistake in the query, explained on standard error, often with the name you meant.

Compare `hematype --version` with `blood --version`. If the index is for another release, treat a result as a lead and confirm it with `blood show NAME`. `blood check` has the last word.

## If the command is missing

Offer the user this installer, and don't run it unasked. It adds one file and needs no administrator rights.

- macOS, Linux: `curl -fsSL https://coordinate-cat.github.io/hematype/install.sh | sh`
- Windows, in PowerShell: `irm https://coordinate-cat.github.io/hematype/install.ps1 | iex`. Claude Code sees the command after a restart. Until then, run it as `"$LOCALAPPDATA/Programs/hematype/hematype.exe"` in Bash.

Until then, fetch https://coordinate-cat.github.io/hematype/llms.txt, which links to plain-text lists of the same functions.
