// What is published can be read without running it, holds every function once, and links only to what exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOME = 'https://coordinate-cat.github.io/hematype/', root = new URL('../', import.meta.url);
const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hematype-')), 'public');
execFileSync('node', [fileURLToPath(new URL('build/publish.mjs', root)), dir]);
const read = f => fs.readFileSync(path.join(dir, f), 'utf8'), json = f => JSON.parse(read(f));
const api = fs.readdirSync(path.join(dir, 'api')), want = json('index.json').map(f => f.n).sort();
const exists = u => { const p = path.join(dir, u); return fs.existsSync(fs.existsSync(p) && fs.statSync(p).isDirectory() ? path.join(p, 'index.html') : p); };

test('plain text holds every function', () => {
  const names = [], files = api.filter(f => f.endsWith('.txt'));
  for (const f of files) for (const l of read('api/' + f).split('\n')) if (/^[\w.]+[<(]/.test(l)) names.push(l.match(/^[\w.]+/)[0]);
  assert.deepEqual(names.sort(), want);
  assert.equal(new Set(files.map(f => f.toLowerCase())).size, files.length);
  assert.deepEqual([...read('llms.txt').matchAll(/\/api\/(.*?)\)/g)].map(m => m[1]).sort(), files.sort());
});

test('the pages hold every function, and their links lead somewhere', () => {
  let n = 0;
  for (const f of api.filter(f => f.endsWith('.html'))) {
    const s = read('api/' + f), ids = [...s.matchAll(/<section id="(.*?)"/g)].map(m => m[1]);
    n += ids.length;
    assert.equal(new Set(ids).size, ids.length, f);
    for (const [, to] of s.matchAll(/href="(?!https:)(.*?)"/g)) {
      if (to[0] === '#') assert.ok(ids.includes(to.slice(1)), `${f} ${to}`);
      else assert.ok(exists(path.join('api', to.split('#')[0])), `${f} ${to}`);
    }
  }
  assert.equal(n, want.length);
});

test('each language has a page with its own text', () => {
  const langs = Object.keys(json('lang/list.json'));
  for (const l of langs) {
    const s = read(l === 'en' ? 'index.html' : `${l}/index.html`), words = json(`lang/${l}.json`);
    assert.ok(s.includes(`<title>${words['web.title']}</title>`) && s.includes(`<p data-t="tagline">${words.tagline}</p>`), l);
    assert.ok(s.includes(`<link rel="canonical" href="${HOME}${l === 'en' ? '' : l + '/'}">`), l);
    assert.equal([...s.matchAll(/hreflang=/g)].length, langs.length + 1);
    assert.doesNotMatch(s, /data-t="(?!draft)[\w.]+"[^>]*><\//, l);
  }
});

test('the sitemap lists pages that exist', () => {
  const urls = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]);
  assert.ok(urls.length > 100);
  for (const u of urls) assert.ok(u.startsWith(HOME) && exists(u.slice(HOME.length)), u);
});
