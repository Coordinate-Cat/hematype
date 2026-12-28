// Writes one wrapper per indexed function, from the index alone, so `blood check` can judge the index.
//   node build/probe.mjs <out file> <count> [package prefix] [seed]
import fs from 'node:fs'; import vm from 'node:vm';
vm.runInThisContext(fs.readFileSync(new URL('../site/engine.js', import.meta.url), 'utf8'));
const H = globalThis.Hema;
const [out, count, pkg = 'std', seed = '1'] = process.argv.slice(2);
const recs = JSON.parse(fs.readFileSync(new URL('../site/index.json', import.meta.url)));
const cache = new Map();
let s = +seed; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
const pool = recs.filter(r => r.o === pkg && !/requires|ensures/.test(r.t || '')).map(r => [rnd(), r]).sort((a, b) => a[0] - b[0]).slice(0, +count).map(x => x[1]);
const RAW = new Set(['from', 'test', 'match', 'type', 'in', 'is', 'where', 'needs', 'fails', 'use', 'loop', 'move', 'mut', 'view', 'layer', 'service', 'bundle', 'impl', 'trait', 'priv', 'pub', 'provide', 'default', 'as', 'catch', 'try', 'fail', 'assert', 'race', 'defer', 'fork', 'scope']);
const id = n => (RAW.has(n) ? 'r#' + n : n);
const seg = n => n.split('.').map((x, i) => (i && RAW.has(x) ? 'r#' + x : x)).join('.');
const L = ['namespace probe'], names = [];
pool.forEach((r, i) => {
  const f = H.hydrate(r, cache);
  const g = f.g.filter(x => x[1] !== '' || true).map(([n, b]) => (b ? `${n}: ${b}` : n));
  const params = f.p.map(p => `${p.m ? p.m + ' ' : ''}${id(p.n)}: ${p.s.replace(/r#/g, '')}`);
  const real = f.x.length ? ` fails { ${f.x.join(', ')} }` : '';
  const call = `${seg(f.n)}(${f.p.map(p => (p.m ? p.m + ' ' : '') + id(p.n)).join(', ')})${f.x.length ? '?' : ''}`;
  const from = /^from (\{[^}]*\}|\w+)/.exec(f.tail2);
  L.push('', `// ${f.n}`, `fn p${i}${g.length ? `<${g.join(', ')}>` : ''}(${params.join(', ')})${f.rs ? ' -> ' + f.rs : ''}${from ? ' ' + from[0] : ''}${f.e.length ? ` needs { ${f.e.map(seg).join(', ')} }` : ''}${real} {`, `    ${call}`, '}');
  names.push(f.n);
});
fs.writeFileSync(out, L.join('\n').replace(/\bSelf\b/g, 'This') + '\n');
fs.writeFileSync(out + '.names.json', JSON.stringify(names));
console.log('wrote', names.length, 'wrappers of', recs.filter(r => r.o === pkg).length);
