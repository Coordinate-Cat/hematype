// Writes the index as plain text, for programs and AI assistants that fetch pages without running them:
//   node build/text.mjs
// site/llms.txt says what there is, and site/api/*.txt lists the functions.
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('..', import.meta.url), at = f => fs.readFileSync(new URL(f, root), 'utf8');
vm.runInThisContext(at('site/engine.js'));
vm.runInThisContext(at('site/figure.js'));
const H = globalThis.Hema, short = globalThis.Fig.short;
const S = JSON.parse(at('site/services.json')), cache = new Map();
const items = JSON.parse(at('site/index.json')).map(r => H.hydrate(r, cache));
const BIG = 100000, SMALL = 15000, HOME = 'https://coordinate-cat.github.io/hematype/';

function entry(f) {
  const bounds = f.g.map(([n, b]) => (b ? `${n}: ${short(b)}` : n)).join(', ');
  const params = f.p.map(p => `${p.m ? p.m + ' ' : ''}${p.n}: ${short(p.s)}${p.d === undefined ? '' : ' = ' + p.d}`).join(', ');
  const line = `${f.n}${bounds ? `<${bounds}>` : ''}(${params})${f.rs ? ' -> ' + short(f.rs) : ''}` +
    (f.e.length ? ` needs { ${f.e.join(', ')} }` : '') + (f.x.length ? ` fails { ${f.x.join(', ')} }` : '') + (f.tail2 ? ' ' + f.tail2 : '');
  return line + '\n' + (f.d ? '    ' + f.d.replace(/\[\[|\]\]/g, '') + '\n' : '');
}

// One file per package, and per namespace of std. A big one gives its larger namespaces files of their own.
const files = [];
function put(name, list, depth) {
  const text = list.map(entry).join('');
  if (text.length <= BIG) { files.push({ name, list, text }); return; }
  const groups = Map.groupBy(list, f => { const p = f.n.split('.'); return p.length > depth + 1 ? p.slice(0, depth + 1).join('.') : name; });
  const rest = [];
  for (const [n, l] of groups) {
    if (n === name || l.map(entry).join('').length < SMALL) rest.push(...l);
    else put(n, l, depth + 1);
  }
  if (rest.length) files.push({ name, list: rest, text: rest.map(entry).join('') });
}
for (const [pkg, list] of Map.groupBy(items, f => f.pkg)) {
  if (pkg !== 'std') { put(pkg, list, pkg.split('.').length); continue; }
  for (const [n, l] of Map.groupBy(list, f => f.n.split('.').slice(0, f.n.split('.').length > 2 ? 2 : 1).join('.'))) put(n, l, n.split('.').length);
}
// std.Json and std.json would be one file on a disk that ignores case, so they share one everywhere.
for (const same of Map.groupBy(files, f => f.name.toLowerCase()).values()) {
  for (const f of same.slice(1)) {
    files.splice(files.indexOf(f), 1);
    same[0].also = f.name;
    same[0].list = same[0].list.concat(f.list);
    same[0].text += f.text;
  }
}
files.sort((a, b) => (b.name.startsWith('std') - a.name.startsWith('std')) || (a.name < b.name ? -1 : 1));

fs.rmSync(new URL('site/api', root), { recursive: true, force: true });
fs.mkdirSync(new URL('site/api', root));
for (const { name, list, text } of files) {
  const pkg = list[0].pkg, p = (S.pkgs || {})[pkg];
  fs.writeFileSync(new URL(`site/api/${name}.txt`, root),
    `# ${name}, Blood ${S.version}\n` + (pkg === 'std' ? '' : `# Add it with: blood pkg add ${pkg}${p?.flags ? ' ' + p.flags : ''}\n`) + '\n' + text);
}
const link = f => `- [${f.name}](${HOME}api/${f.name}.txt)${f.also ? ` with ${f.also}` : ''}: ${f.list.length} function${f.list.length === 1 ? '' : 's'}`;
fs.writeFileSync(new URL('site/llms.txt', root), `# Hematype

> Finds functions in the Blood programming language's standard library and official packages by type, required services (\`needs\`) and failures (\`fails\`). Unofficial. This index holds ${items.length} functions of Blood ${S.version}.

The page itself searches in the browser, so fetching it shows no results. Use one of these instead.

## With a shell

The \`hematype\` command runs the same search offline and prints JSON. Ask the user before installing it.

    curl -fsSL ${HOME}install.sh | sh
    hematype --json -n 5 'str, str -> Vec<str>'

- [How to query it and read the answer](https://raw.githubusercontent.com/Coordinate-Cat/hematype/main/plugin/skills/hematype/SKILL.md): also a skill for Claude Code

## Without a shell

To give a person a search to open, write the query after \`?q=\`, percent-encoded: ${HOME}?q=str%20-%3E%20u64

To read signatures yourself, fetch the list for a namespace below. Where a name is on several lines, the longest one that starts your function's name holds it. Each function is one line, with its docs under it. \`Vec\`, \`Option\`, \`Map\` and the like are short for \`std.Vec\` and so on.

## Standard library

${files.filter(f => f.list[0].pkg === 'std').map(link).join('\n')}

## Packages

${files.filter(f => f.list[0].pkg !== 'std').map(link).join('\n')}
`);
console.log(`site/api: ${files.length} files, the largest ${Math.max(...files.map(f => f.text.length))} characters; llms.txt ${fs.statSync(new URL('site/llms.txt', root)).size}`);
