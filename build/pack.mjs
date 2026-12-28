// Turns site/ into cli/data.blood, which puts the index and the messages inside the command line tool:
//   node build/pack.mjs
// One line per record, fields split by tabs, lists by \x1f and pairs by \x1e, then gzip and base64.
import fs from 'node:fs';
import zlib from 'node:zlib';

const root = new URL('..', import.meta.url), read = f => JSON.parse(fs.readFileSync(new URL(f, root), 'utf8'));
const S = read('site/services.json'), items = read('site/index.json'), langs = read('site/lang/list.json');

const lines = [];
const list = a => (a || []).join('\x1f'), pairs = a => list((a || []).map(p => p.join('\x1e')));
const add = (...f) => {
  const row = f.map(x => String(x ?? ''));
  if (row.some(x => /[\t\n\r]/.test(x))) throw new Error('A tab or a line break in: ' + row.join(' | '));
  lines.push(row.join('\t'));
};
add('V', S.version);
for (const [id, name] of Object.entries(langs)) {
  add('L', id, name);
  for (const [k, v] of Object.entries(read(`site/lang/${id}.json`))) add('M', k, v);
}
for (const [k, v] of Object.entries(S.refined)) add('R', k, v);
for (const [k, v] of Object.entries(S.impls)) add('I', k, list(v));
add('T', list([...S.types, 'buf', 'simd', ...Object.keys(S.services)]));
for (const [k, v] of Object.entries(S.pkgs)) add('P', k, v.flags);
for (const [k, v] of Object.entries(S.services)) add('S', k, pairs(v.l.map(l => [l.n + (l.a === '()' ? '' : l.a), l.o, l.d])));
for (const f of items) {
  add('F', f.n, f.o, f.f, f.l, f.w, f.r, list(f.e), list(f.x), f.t, f.d,
    pairs((f.g || []).map(([n, b]) => [n, b || ''])),
    pairs((f.p || []).map(([m, n, t, d]) => [m, n, t, d === undefined ? '' : '=' + d])));
}
const gz = zlib.gzipSync(lines.join('\n') + '\n', { level: 9 });
fs.writeFileSync(new URL('cli/data.blood', root), `/// Written by build/pack.mjs. Don't edit.\nnamespace hematype\n\npriv const PACKED: str = "${gz.toString('base64')}"\n`);
console.log(`cli/data.blood: ${items.length} functions of Blood ${S.version}, ${Object.keys(langs).length} languages, ${(gz.length / 1e6).toFixed(2)} MB`);
