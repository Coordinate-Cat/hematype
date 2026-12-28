// Every language has the same messages as English, with the same values in them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = f => JSON.parse(fs.readFileSync(new URL('../site/lang/' + f, import.meta.url), 'utf8'));
const holes = s => [...s.matchAll(/\{\d\}/g)].map(m => m[0]).sort().join();
const en = read('en.json');
test('every language file is listed', () => assert.deepEqual(
  fs.readdirSync(new URL('../site/lang/', import.meta.url)).sort(), [...Object.keys(read('list.json')).map(l => l + '.json'), 'list.json'].sort()));
for (const l of Object.keys(read('list.json'))) test(`${l} has every message`, () => {
  const x = read(l + '.json');
  assert.deepEqual(Object.keys(x).sort(), Object.keys(en).sort());
  for (const k in en) assert.equal(holes(x[k]), holes(en[k]), k);
});
