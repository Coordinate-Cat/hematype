// Holds the command line tool, written in Blood, to the page's answers:  node --test test/cli.test.mjs
// Needs cli/hematype (see README), or another path in HEMATYPE_BIN.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const at = f => fs.readFileSync(new URL('../site/' + f, import.meta.url), 'utf8');
for (const f of ['engine.js', 'figure.js']) vm.runInThisContext(at(f));
const H = globalThis.Hema, F = globalThis.Fig, S = JSON.parse(at('services.json')), cache = new Map();
const items = JSON.parse(at('index.json')).map(r => H.hydrate(r, cache));
const env = { impls: S.impls, refined: Object.fromEntries(Object.entries(S.refined).map(([k, v]) => [k, { k: 'p', n: v, a: [] }])) };
const types = [...S.types, 'buf', 'simd', ...Object.keys(S.services)];
const LANGS = Object.keys(JSON.parse(at('lang/list.json')));
const words = Object.fromEntries(LANGS.map(l => [l, JSON.parse(at(`lang/${l}.json`))]));
const say = (l, [k, ...a]) => words[l][k].replace(/\{(\d)\}/g, (_, i) => a[i]);

const bin = process.env.HEMATYPE_BIN || fileURLToPath(new URL(`../cli/hematype${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));
const run = (args, vars) => {
  const r = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 1 << 28, env: { PATH: process.env.PATH, LANG: 'en_US.UTF-8', ...vars } });
  if (r.error) throw r.error;
  return r;
};
const page = (text, o = {}) => {
  const q = H.parseQuery(text), r = H.search(q, items, env, o);
  if (q.ret) r.forEach(x => (x.ret = !!x.f.rs));
  return r;
};

// The queries that the page suggests, one of each kind of difference, and signatures from the index itself.
const queries = [
  'str, str -> Vec<str>', 'str -> u64', 'mut Vec<T>, T', '-> std.sys.SocketAddr', 'sort: [T]', 'str -> Vec<u8> fails {}', 'str -> str needs {Fs, Env}',
  'parse date', 'fn find(hay: str, needle: str) -> Option<u64> {', 'pub fn get<K: Eq, V>(m: Map<K, V>, k: K) -> V fails { NotFound }', '[u8] -> str',
  'Vec<T>, (T -> bool) -> Vec<T>', 'str -> f64', 'Timestamp -> str', 'needs {Clock}', 'needs Fs', 'trim whitespace', '[T], (T -> U) -> Vec<U>', 'Option<T>, T -> T',
  'Vec<T> -> [T]', '[u8; 32] -> str', 'Bytes -> str', 'Bytes', 'u64 -> std.NonZeroU64', 'str -> Option<u64>', 'str -> Result<u64, E>', '() -> u64', '(str, str) -> bool',
  '(A, B) -> A', '(A) -> B, Vec<A> -> Vec<B>', '|T| -> bool, Vec<T> -> bool', 'view str -> str', 'move Vec<T> -> T', 'std.text.Pair -> _', '_ -> str', 'u64, str',
  'std.text.', 'split', 'STD.TEXT.SPLIT', 'push_str', 'json: str -> _', 'str -> str fails Malformed', 'fn() -> T', 'Map<K, V>, K -> Option<V>', 'Vec<Vec<T>> -> Vec<T>',
  'f64 -> f64', '&', 'é', 'the', 'dyn T', '[T] ->', 'str ->', 'str　-> u64',
];
for (let i = 7; i < items.length; i += 443) {
  const f = items[i];
  queries.push(`${f.p.map(p => (p.m ? p.m + ' ' : '') + p.s).join(', ')}${f.rs ? ' -> ' + f.rs : ''}`, f.n);
}

test('the same results in the same order', () => {
  for (const q of queries) {
    let want;
    try { want = page(q); } catch (e) { want = e; }
    const r = run(['--json', '-n', '400', '--', q]);
    if (q === '' || want.say || H.unknownTypes(H.parseQuery(q), types).length) { if (q) assert.equal(r.status, 2, q); continue; }
    const got = r.stdout.split('\n').filter(Boolean).map(l => JSON.parse(l));
    const row = x => `${x.f.n} ${x.typed ? F.level(x) : ''} ${x.why.map(w => say('en', w)).join('; ')} ${H.callText(x.f)}`;
    assert.deepEqual(got.map(x => `${x.name} ${x.closeness ?? ''} ${x.notes.join('; ')} ${x.call}`), want.slice(0, 400).map(row), q);
    assert.equal(r.status, want.length ? 0 : 1, q);
  }
});

test('the same limits', () => {
  const same = (q, args, o) => assert.deepEqual(run([...args, '--json', '-n', '300', '--', q]).stdout.split('\n').filter(Boolean).map(l => JSON.parse(l).name), page(q, o).slice(0, 300).map(x => x.f.n));
  same('str -> str', ['--have', 'Fs,Env'], { have: ['Fs', 'Env'] });
  same('str -> str', ['--have=none'], { have: [] });
  same('str -> u64', ['--safe'], { safe: true });
  same('parse', ['--pkg', 'toml'], { scope: f => f.pkg === 'toml' });
});

test('the same figures at every width', () => {
  for (const q of queries) for (const w of [34, 60, 100]) {
    let x;
    try { x = page(q)[0]; } catch { continue; }
    if (!x || H.unknownTypes(H.parseQuery(q), types).length) continue;
    const want = F.figure(x, w).map(l => l.map(s => s[1]).join('').trimEnd());
    assert.deepEqual(run(['-n', '1', '--', q], { COLUMNS: String(w) }).stdout.split('\n').slice(2, 2 + want.length), want, `${q} at ${w}`);
  }
});

test('the same messages in each language', () => {
  for (const l of LANGS) for (const q of ['str -> Vec<', 'str) -> u64', '-> ,', '-> str u8']) {
    let e;
    try { H.parseQuery(q); } catch (x) { e = x; }
    assert.equal(run(['--lang', l, '--', q]).stderr, `hematype: ${say(l, e.say)}\n`);
  }
  assert.match(run(['--', 'str -> SocketAdr']).stderr, /Did you mean std\.sys\.SocketAddr\?/);
  assert.match(run(['split'], { LANG: 'ja_JP.UTF-8' }).stdout, /呼び出し/);
  assert.match(run(['split'], { LANG: 'xx_YY.UTF-8' }).stdout, /call/);
});

test('every frame stays inside the window, in cells', () => {
  const cells = s => [...s].reduce((n, c) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]/.test(c) ? 2 : 1), 0);
  for (const l of LANGS) for (const w of [34, 80]) for (const q of ['str, str -> Vec<str>', 'str, u8 -> SocketAddr', 'str -> Vec<u8> needs {Fs}'])
    for (const line of run(['--lang', l, '--', q], { COLUMNS: String(w) }).stdout.split('\n'))
      if (!/https:|\(.*\)/.test(line)) assert.ok(cells(line) <= w, `${cells(line)} > ${w}: ${line}`);
});

test('--ascii draws with ASCII only', () => assert.match(run(['--ascii', '--', 'mut Vec<T>, T']).stdout.split('\n').slice(0, 6).join('\n'), /^[\x20-\x7e\n]+$/));

test('the same version as the package', () => {
  const pkg = fs.readFileSync(new URL('../cli/package.blood', import.meta.url), 'utf8').match(/version: "(.*?)"/)[1];
  assert.equal(run(['--version']).stdout, `hematype ${pkg}, index of Blood ${S.version}\n`);
});

test('what programs need is in the JSON', () => {
  const one = q => JSON.parse(run(['--json', '-n', '1', '--', q]).stdout);
  assert.deepEqual(one('std.BinaryHeap.push').where, ['T: Ord']);
  assert.equal(one('std.BinaryHeap.push').add, undefined);
  assert.match(one('uint.U128.split').add, /^blood pkg add uint/);
});

test('a query that the shell cut at its > gets a hint', () => {
  for (const q of ["'str -", 'str -']) assert.match(run(['--lang', 'en', '--', q]).stderr, /double quotes/, q);
});
