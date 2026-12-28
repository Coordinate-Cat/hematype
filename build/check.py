#!/usr/bin/env python3
"""Asks the real compiler whether the index is right.

    python3 -I build/check.py <work dir> <export dir>

For every listed function, build/probe.mjs writes a wrapper from the index alone: its types,
`mut`/`move` markers, services and failures. `blood check` then accepts or refuses each one.
Writes <export dir>/check.json, which build.mjs puts on the page, and prints what was refused.
"""
import collections, json, os, re, shutil, subprocess, sys

work, data = map(os.path.abspath, sys.argv[1:3])
here = os.path.dirname(os.path.abspath(__file__))
recs = json.load(open(os.path.join(here, '../site/index.json')))
count = collections.Counter(r['o'] for r in recs)
shutil.rmtree(work, ignore_errors=True)


def run(args, cwd, limit=300):
    try:
        p = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=limit)
        return p.returncode, p.stdout, p.stdout + p.stderr
    except subprocess.TimeoutExpired:
        return 124, '', 'timed out'


def manifest(d, dep='', grants=()):
    deps = f'    deps: [{dep}]\n' if dep else ''
    grant = f'    grants: [{", ".join(grants)}]\n' if grants else ''
    open(d + '/package.blood', 'w').write(f'Package {{\n    name: "probeapp"\n    entry: "probeapp.main"\n{deps}{grant}}}\n')


calls = refused = 0
packages, skipped = {}, []
for pkg in sorted(count):
    d = os.path.join(work, pkg.replace('.', '_'))
    os.makedirs(d)
    open(d + '/main.blood', 'w').write('namespace probeapp\n\npub fn main() {}\n')
    manifest(d)
    flags, grants = '', []
    if pkg != 'std':
        code, _, text = run(['blood', 'pkg', 'add', pkg], d)
        if code:  # It wants permissions. Grant what it prints: this project only type-checks wrappers.
            m = re.search(r"direct dependency '[^']+' requires.*?flags:\s+([^\n]+)", text, re.S)
            flags = m[1].strip() if m else ''
            m = re.search(r'manifest:\s+(Dep \{[^\n]*\})\s*$', text, re.M)
            by_target = {}
            for g in re.findall(r'grants:\s+(Grant \{[^\n]*\})', text):
                by_target.setdefault(re.search(r'via: \[([^\]]*)\]', g)[1].split(',')[-1].strip(), g)
            grants = list(by_target.values())
            manifest(d, m[1] if m else f'Dep {{ name: "{pkg}", source: .Blood }}', grants)
            code, _, text = run(['blood', 'pkg', 'lock'], d)
            if code:
                skipped.append((pkg, text.strip()[-160:]))
                continue
    subprocess.run(['node', os.path.join(here, 'probe.mjs'), d + '/probe.blood', '999999', pkg], check=True, capture_output=True)
    names = json.load(open(d + '/probe.blood.names.json'))
    os.remove(d + '/probe.blood.names.json')
    _, out, text = run(['blood', '--json', '--all-errors', 'check'], d)
    try:
        report = json.loads(out)
    except ValueError:
        skipped.append((pkg, text.strip()[-160:]))
        continue
    src = open(d + '/probe.blood').read().split('\n')
    bad = {}
    for x in report.get('diagnostics', []):
        m = re.search(r'probe\.blood:(\d+)', x)
        i = int(m[1]) - 1 if m else -1
        while i >= 0 and not src[i].startswith('// '):
            i -= 1
        why = re.search(r'(?:rejected |\] |unsupported )([a-z_ ]+):', x)
        bad[src[i][3:] if i >= 0 else '?'] = why[1].replace('rejected ', '') if why else x[:80]
    calls += len(names)
    refused += len(bad)
    if flags or grants:
        packages[pkg] = {**({'flags': flags} if flags else {}), **({'grants': len(grants)} if grants else {})}
    if bad:
        print(f'{pkg}: {len(bad)} of {len(names)} refused', dict(collections.Counter(bad.values())), '| e.g.', ', '.join(list(bad)[:3]), flush=True)

json.dump({'calls': calls, 'ok': calls - refused, 'pkgs': packages}, open(data + '/check.json', 'w'), indent=1)
print(f'{calls} calls, {calls - refused} accepted ({100 * (calls - refused) / calls:.1f}%)')
for pkg, why in skipped:
    print('not checked:', pkg, '|', why.replace('\n', ' '))
