// The plain-text lists hold every function once, and llms.txt links to every list.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('plain text', () => {
  const root = new URL('../', import.meta.url);
  execFileSync('node', [fileURLToPath(new URL('build/text.mjs', root))]);
  const names = [], files = fs.readdirSync(new URL('site/api/', root));
  for (const f of files) for (const l of fs.readFileSync(new URL('site/api/' + f, root), 'utf8').split('\n')) if (/^[\w.]+[<(]/.test(l)) names.push(l.match(/^[\w.]+/)[0]);
  const want = JSON.parse(fs.readFileSync(new URL('site/index.json', root), 'utf8')).map(f => f.n);
  assert.deepEqual(names.sort(), want.sort());
  assert.equal(new Set(files.map(f => f.toLowerCase())).size, files.length);
  const links = [...fs.readFileSync(new URL('site/llms.txt', root), 'utf8').matchAll(/\/api\/(.*?)\)/g)].map(m => m[1]);
  assert.deepEqual(links.sort(), files.sort());
});
