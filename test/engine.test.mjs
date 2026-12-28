// node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const at = f => fs.readFileSync(new URL('../site/' + f, import.meta.url), 'utf8');
vm.runInThisContext(at('engine.js'));
const H = globalThis.Hema, S = JSON.parse(at('services.json')), cache = new Map();
const items = JSON.parse(at('index.json')).map(r => H.hydrate(r, cache));
const env = { impls: S.impls, refined: Object.fromEntries(Object.entries(S.refined).map(([k, v]) => [k, { k: 'p', n: v, a: [] }])) };
const find = (q, o) => H.search(H.parseQuery(q), items, env, o);
const names = (q, n = 5, o) => find(q, o).slice(0, n).map(x => x.f.n);

const first = [
  ['str, str -> Vec<str>', 'std.text.split'],
  ['str -> Vec<str>', 'std.text.lines'],
  ['str -> f64', 'std.num.parse_f64'],
  ['Vec<T>, (T -> bool) -> Vec<T>', 'std.Vec.filter'],
  ['[T], (T -> U) -> Vec<U>', 'std.tasks.par_map'],
  ['Option<T>, T -> T', 'std.Option.unwrap_or'],
  ['mut Vec<T>, T', 'std.Vec.push'],
  ['Vec<T>, T -> bool', 'std.Vec.contains'],
  ['Timestamp -> str', 'std.time.format_rfc3339'],
  ['str -> Vec<u8> needs {Fs}', 'std.sys.Fs.read'],
  ['needs {Clock}', 'std.sys.Clock.now'],
  ['split', 'std.text.split'],
  ['trim whitespace', 'std.text.trim'],
  ['sort: Vec<T>', 'std.Vec.sort'],
  ['fn find(hay: str, needle: str) -> Option<u64> {', 'std.text.find'],
];
for (const [q, want] of first) test(`${q}  finds  ${want}`, () => assert.equal(names(q, 1)[0], want));

test('fails {} leaves out what can fail', () => {
  const r = find('str -> u64 fails {}');
  assert.ok(r.length > 5);
  assert.ok(r.every(x => x.f.x.every(e => x.f.gen.has(e))));
});
test('declared services are an upper limit', () => {
  const r = find('str -> str', { have: ['std.sys.Env'] });
  assert.ok(r.some(x => x.f.e.includes('std.sys.Env')) && r.every(x => x.f.e.every(e => e === 'std.sys.Env')));
});
test('a clause in the query wins over the buttons', () => assert.ok(find('str -> str needs {}', { have: ['Fs'] }).every(x => !x.f.e.length)));
test('type variables stay consistent', () => assert.ok(!names('Vec<T> -> Vec<Vec<T>>', 50).includes('std.Vec.clone')));
test('bounds rule out types that no impl covers', () => assert.ok(!find('Option<T>, T -> T').some(x => x.f.pkg === 'sql')));
test('a query for a type does not list functions over any T', () => assert.ok(!find('std.text.Pair -> _').some(x => x.f.n === 'std.Box.new')));
test('unfinished text gives a readable error', () => assert.throws(() => H.parseQuery('str -> Vec<'), e => e.say.join() === 'err.end,>'));
test('unknown types are named, with the closest one', () => {
  const all = [...S.types, ...Object.keys(S.services)];
  assert.deepEqual(H.unknownTypes(H.parseQuery('str -> SocketAdr'), all), ['SocketAdr']);
  assert.equal(H.last(H.nearest('SocketAdr', all)), 'SocketAddr');
});
test('call text carries mut, move and ?', () => {
  const f = n => items.find(x => x.n === n);
  assert.equal(H.callText(f('std.Vec.push')), 'std.Vec.push(mut v, move x)');
  assert.equal(H.callText(f('std.num.parse_u64')), 'std.num.parse_u64(s)?');
});
