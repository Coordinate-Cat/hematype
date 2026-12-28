// Builds the site as it is published:  node build/publish.mjs DIR
// DIR gets a copy of site/, and what search engines and AI assistants need to read it without running it:
// a page per language with its text filled in, api/ with a page and a plain-text list per namespace,
// sitemap.xml and llms.txt.
import fs from 'node:fs';
import vm from 'node:vm';

const out = process.argv[2];
if (!out) { console.error('usage: node build/publish.mjs DIR'); process.exit(1); }
const write = (f, text) => fs.writeFileSync(`${out}/${f}`, text);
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
  const few = [];
  for (const [n, l] of Map.groupBy(list, f => f.n.split('.').slice(0, 2).join('.'))) l.length < 4 ? few.push(...l) : put(n, l, 2);
  if (few.length) put('std', few, 1);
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

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(new URL('site', root), out, { recursive: true });
fs.mkdirSync(`${out}/api`);

// ---------- Plain text ----------

for (const { name, list, text } of files) {
  const pkg = list[0].pkg, p = (S.pkgs || {})[pkg];
  write(`api/${name}.txt`,
    `# ${name}, Blood ${S.version}\n` + (pkg === 'std' ? '' : `# Add it with: blood pkg add ${pkg}${p?.flags ? ' ' + p.flags : ''}\n`) + '\n' + text);
}
const link = f => `- [${f.name}](${HOME}api/${f.name}.txt)${f.also ? ` with ${f.also}` : ''}: ${f.list.length} function${f.list.length === 1 ? '' : 's'}`;
write('llms.txt', `# Hematype

> Finds functions in the Blood programming language's standard library and official packages by type, required services (\`needs\`) and failures (\`fails\`). Unofficial. This index holds ${items.length} functions of Blood ${S.version}.

The page itself searches in the browser, so fetching it shows no results. Use one of these instead.

## With a shell

The \`hematype\` command runs the same search offline and prints JSON. Ask the user before installing it.

    curl -fsSL ${HOME}install.sh | sh      (macOS, Linux)
    irm ${HOME}install.ps1 | iex           (Windows, in PowerShell)
    hematype --json -n 5 "str, str -> Vec<str>"

- [How to query it and read the answer](https://raw.githubusercontent.com/Coordinate-Cat/hematype/main/plugin/skills/hematype/SKILL.md): also a skill for Claude Code

## Without a shell

To give a person a search to open, write the query after \`?q=\`, percent-encoded: ${HOME}?q=str%20-%3E%20u64

To read signatures yourself, fetch the list for a namespace below. Where a name is on several lines, the longest one that starts your function's name holds it. Each function is one line, with its docs under it. \`Vec\`, \`Option\`, \`Map\` and the like are short for \`std.Vec\` and so on.

## Standard library

${files.filter(f => f.list[0].pkg === 'std').map(link).join('\n')}

## Packages

${files.filter(f => f.list[0].pkg !== 'std').map(link).join('\n')}
`);

// ---------- Pages for people who arrive from a search engine ----------

const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const last = n => n.slice(n.lastIndexOf('.') + 1), many = n => `${n.toLocaleString('en')} function${n === 1 ? '' : 's'}`;
const anchor = n => n.replace(/_/g, '--').replace(/\./g, '-');
const cut = (t, n) => (t.length <= n ? t : t.slice(0, t.lastIndexOf(' ', n - 1)).replace(/[,.;:]$/, '') + '…');
const share = (title, about, url) => `<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Hematype">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(about)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${HOME}og.png">
<meta name="twitter:card" content="summary_large_image">`;

function shell(title, about, url, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
${share(title, about, url)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="../api.css">
</head>
<body>
<header><p><a href="../"><b>Hematype</b></a> <a href="./">Every function</a></p></header>
<main>
${body}
</main>
<footer><p>From the source of <a href="https://github.com/anomalyco/blood">Blood</a> ${S.version}, under its <a href="../blood-license.txt">MIT license</a>. Hematype isn’t affiliated with the Blood project. <a href="https://github.com/Coordinate-Cat/hematype">GitHub</a></p></footer>
</body>
</html>
`;
}

function functionHtml(f) {
  const i = f.n.lastIndexOf('.') + 1, bounds = f.g.map(([n, b]) => (b ? `${n}: ${short(b)}` : n)).join(', ');
  const params = f.p.map(p => `${p.m ? `<i>${p.m}</i> ` : ''}${esc(p.n)}: ${esc(short(p.s))}${p.d === undefined ? '' : ' = ' + esc(p.d)}`).join(', ');
  const doc = esc((f.d || '').replace(/\[\[|\]\]/g, '')).replace(/`([^`]+)`/g, '<code>$1</code>');
  return `<section id="${anchor(f.n)}"><h2>${esc(f.n.slice(0, i))}<b>${esc(f.n.slice(i))}</b></h2>
<pre>${bounds ? `&lt;${esc(bounds)}&gt;` : ''}(${params})${f.rs ? ` ─► ${esc(short(f.rs))}` : ''}${f.e.length ? `\n├╌ <i>needs</i> ${esc(f.e.map(short).join(', '))}` : ''}${f.x.length ? `\n├╌ <i>fails</i> ${esc(f.x.map(short).join(', '))}` : ''}${f.tail2 ? `\n├╌ ${esc(f.tail2)}` : ''}\n└─ ${esc(H.callText(f))}</pre>
${doc ? `<p>${doc}</p>\n` : ''}<p><a href="../#${anchor(f.n)}">Open in the search</a> <a href="https://github.com/anomalyco/blood/blob/v${S.version}/${esc(f.file)}#L${f.line}">Source</a></p></section>`;
}

const urls = [];
files.forEach((file, at) => {
  const { name, list } = file, pkg = list[0].pkg, p = (S.pkgs || {})[pkg], url = `${HOME}api/${name}.html`;
  const what = pkg === 'std' ? `${name}, in Blood’s standard library` : name === pkg ? `${name}, a Blood package` : `${name}, in the Blood package ${pkg}`;
  const names = [...new Set(list.map(f => last(f.n)))];
  const near = [files[at - 1], files[at + 1]].filter(Boolean).map(f => `<a href="${f.name}.html">${f.name}</a>`).join(' ');
  write(`api/${name}.html`, shell(`${name} functions in the Blood language | Hematype`,
    cut(`${many(list.length)} of ${name} in the Blood programming language ${S.version}, with signatures, docs and source: ${names.slice(0, 14).join(', ')}`, 158), url,
    `<h1>${name}</h1>
<p>${many(list.length)} of ${esc(what)}, as of version ${S.version}.${pkg === 'std' ? '' : ` Add it with <code>blood pkg add ${esc(pkg)}${p?.flags ? ' ' + esc(p.flags) : ''}</code>.`}</p>
<nav>${list.map(f => `<a href="#${anchor(f.n)}">${esc(f.n.startsWith(name + '.') ? f.n.slice(name.length + 1) : f.n)}</a>`).join(' ')}</nav>
${list.map(functionHtml).join('\n')}
<p>Next to it: ${near}</p>`));
  urls.push(url);
});

const std = files.filter(f => f.list[0].pkg === 'std'), packages = files.filter(f => f.list[0].pkg !== 'std');
const lines = l => `<ul>${l.map(f => `<li><a href="${f.name}.html">${f.name}</a> ${f.list.length}<br><small>${esc([...new Set(f.list.map(x => last(x.n)))].slice(0, 6).join(', '))}</small></li>`).join('\n')}</ul>`;
write('api/index.html', shell('Blood language standard library and packages: every function | Hematype',
  `All ${items.length.toLocaleString('en')} functions of the Blood programming language’s standard library and official packages, by namespace, with signatures and docs. Blood ${S.version}.`, `${HOME}api/`,
  `<h1>Every function in the Blood language</h1>
<p>${many(items.length)} of Blood ${S.version}: the standard library and ${new Set(packages.map(f => f.list[0].pkg)).size} official packages. To find one by its type, such as <code>str -&gt; u64</code>, use the <a href="../">search</a>.</p>
<h2>Standard library</h2>
${lines(std)}
<h2>Packages</h2>
${lines(packages)}`));

// ---------- The search page, once per language ----------

const langs = Object.keys(JSON.parse(at('site/lang/list.json'))), page = at('site/index.html');
const home = l => HOME + (l === 'en' ? '' : l + '/');
const alternates = [...langs.map(l => [l, home(l)]), ['x-default', HOME]].map(([l, u]) => `<link rel="alternate" hreflang="${l}" href="${u}">`).join('\n');
for (const l of langs) {
  const words = JSON.parse(at(`site/lang/${l}.json`));
  const say = (k, ...a) => esc(words[k].replace(/\{(\d)\}/g, (_, i) => a[i])), num = n => n.toLocaleString(l);
  const app = { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Hematype', url: home(l), description: words['web.about'], inLanguage: l,
    applicationCategory: 'DeveloperApplication', operatingSystem: 'Web, Windows, macOS, Linux', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, license: 'https://github.com/Coordinate-Cat/hematype/blob/main/LICENSE' };
  const swap = (s, from, to) => { if (!(from instanceof RegExp ? from.test(s) : s.includes(from))) throw new Error(`site/index.html no longer has ${from}`); return s.replace(from, () => to); };
  let s = swap(page, /<title>.*<\/title>/, `${share(words['web.title'], words['web.about'], home(l))}\n${alternates}
<script type="application/ld+json">${JSON.stringify(app).replace(/</g, '\\u003c')}</script>
<script>document.documentElement.classList.add('wait')</script>`);
  s = s.replace(/(<(\w+)[^>]*\sdata-t="([\w.]+)"[^>]*>)(<\/\2>)/g, (_, a, _t, k, b) => a + say(k) + b);
  s = swap(s, '<p id="from">', `<p id="from">${say('web.from.text', num(items.length), new Set(items.map(f => f.pkg)).size - 1, S.version)}`);
  const c = S.checked;
  if (c) s = swap(s, '<p id="checked">', `<p id="checked">${say('web.checked.text', num(c.calls), S.version, (100 * c.ok / c.calls).toFixed(1))}`);
  if (l !== 'en') {
    s = swap(s, '<html lang="en">', `<html lang="${l}" data-lang="${l}">`);
    for (const f of ['src="engine.js"', 'src="figure.js"', 'href="blood-license.txt"']) s = swap(s, f, f.replace('="', '="../'));
    s = swap(s, 'url(font/', 'url(../font/');
    fs.mkdirSync(`${out}/${l}`);
  }
  write(l === 'en' ? 'index.html' : `${l}/index.html`, s);
}
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...langs.map(home), `${HOME}api/`, ...urls].map(u => `<url><loc>${u}</loc></url>`).join('\n')}
</urlset>
`);
console.log(`${out}: ${langs.length} languages, ${files.length} namespaces`);
