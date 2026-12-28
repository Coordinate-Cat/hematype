// Builds site/index.json and site/services.json from the compiler's own output and the matching source.
//   node build/build.mjs <blood checkout> <export dir> <version>
// The export dir holds std.json and pkg.json (blood --json map --sig --docs) and svc.json (blood --json show).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [repo, data, version] = process.argv.slice(2);
if (!version) { console.error('usage: node build/build.mjs <blood checkout> <export dir> <version>'); process.exit(2); }
vm.runInThisContext(fs.readFileSync(path.join(here, '../site/engine.js'), 'utf8'));
const { parseFn, mapType, show, SCALARS, last } = globalThis.Hema;
const read = f => JSON.parse(fs.readFileSync(path.join(data, f), 'utf8'));

const sigs = [...read('std.json').sigs, ...read('pkg.json').sigs];
const blocks = read('svc.json').items;

// ---------- Source: namespaces, lines, packages, how often a name is used ----------

const lines = new Map();
const src = f => {
  if (!lines.has(f)) lines.set(f, fs.readFileSync(path.join(repo, f), 'utf8').split('\n'));
  return lines.get(f);
};
const decls = new Map(); // file -> [{ns, name, line}]
function declsOf(f) {
  if (decls.has(f)) return decls.get(f);
  const out = [];
  let ns = '';
  src(f).forEach((l, i) => {
    const m = /^\s*namespace\s+([\w.#]+)/.exec(l);
    if (m) { ns = m[1]; return; }
    const d = /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:pub|priv|shareable|extern|linear|indirect)\s+)*(fn|struct|enum|trait|service|layer|type|const|bundle)\s+([\w.#]+)/.exec(l);
    if (d) out.push({ ns, kind: d[1], name: d[2], line: i + 1 });
  });
  decls.set(f, out);
  return out;
}
const bare = n => n.replace(/r#/g, '');
function locate(file, full) {
  for (const d of declsOf(file)) {
    const n = bare(d.name);
    if (full === n || full === bare(d.ns) + '.' + n) return { ns: bare(d.ns), line: d.line };
  }
  return null;
}
function exported(file, line) {
  const L = src(file);
  for (let i = line - 2; i >= 0 && /^\s*(@|\/\/)/.test(L[i]); i--) if (/^\s*@(export|c_fn)\b/.test(L[i])) return true;
  return /@(export|c_fn)\b/.test(L[line - 1]);
}
const pkgCache = new Map();
function packageOf(file) {
  let dir = path.dirname(file);
  const first = dir;
  if (pkgCache.has(first)) return pkgCache.get(first);
  for (;;) {
    const p = path.join(repo, dir, 'package.blood');
    if (fs.existsSync(p)) {
      const m = /^\s{0,4}name:\s*"([^"]+)"/m.exec(fs.readFileSync(p, 'utf8'));
      if (m) { pkgCache.set(first, m[1]); return m[1]; }
    }
    if (dir === '.' || dir === '/') { pkgCache.set(first, file.split('/')[1]); return file.split('/')[1]; }
    dir = path.dirname(dir);
  }
}

const fullUse = new Map(), dotUse = new Map();
(function walk(dir) {
  for (const e of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.blood')) {
      for (const l of fs.readFileSync(path.join(repo, p), 'utf8').split('\n')) {
        if (/^\s*\/\//.test(l)) continue;
        for (const m of l.matchAll(/((?:[A-Za-z_]\w*\.)*)([A-Za-z_]\w*)(?=\s*(?:<[\w., <>[\]]*>)?\()/g)) {
          if (m[1]) fullUse.set(m[1] + m[2], (fullUse.get(m[1] + m[2]) || 0) + 1);
          if (m[1] || l[m.index - 1] === '.') dotUse.set(m[2], (dotUse.get(m[2]) || 0) + 1);
        }
      }
    }
  }
})('.');

// ---------- Names of types, so that `Rgb` inside `color` reads as `color.Rgb` ----------

const PRELUDE = ['Ordering', 'Option', 'Result', 'Atomic', 'Malformed', 'Mutex', 'NotFound', 'Shared', 'Box', 'Map', 'Set', 'Vec',
  'Default', 'Eq', 'Hash', 'Ord', 'Clone', 'Copy', 'Discard', 'Portable', 'Shareable', 'Show', 'Storable'];
const TYPES = new Set(), SERVICES = new Set(), refined = {};
for (const s of sigs) {
  if (['struct', 'enum', 'trait', 'refined'].includes(s.kind)) TYPES.add(bare(s.name));
  if (s.kind === 'service') SERVICES.add(bare(s.name));
}
const unresolved = new Map();
let missing = 0;
function resolve(n, ns, owner, gen, set) {
  n = bare(n);
  if (gen.has(n) || SCALARS.has(n) || n === 'buf' || n === 'simd' || n === 'Self' || /^\d/.test(n)) return n;
  const tries = [];
  for (let o = owner; o && o.length > ns.length; o = o.includes('.') ? o.slice(0, o.lastIndexOf('.')) : '') tries.push(o + '.' + n);
  if (ns) tries.push(ns + '.' + n);
  tries.push(n);
  if (PRELUDE.includes(n)) tries.push('std.' + n);
  for (let p = ns; p.includes('.');) { p = p.slice(0, p.lastIndexOf('.')); tries.push(p + '.' + n); }
  for (const t of tries) if (set.has(t)) return t;
  if (/^[A-Z]\d?$/.test(n)) return n; // An undeclared `fails E`.
  unresolved.set(n, (unresolved.get(n) || 0) + 1);
  missing++;
  return n;
}

for (const s of sigs) {
  if (s.kind !== 'refined') continue;
  const m = /=\s*(\w+)\s+where/.exec(s.sig);
  if (m && SCALARS.has(m[1])) refined[bare(s.name)] = m[1];
}

// Which types implement each trait. The structural markers are left out, since the compiler infers those.
const MARKERS = /^std\.(Copy|Clone|Discard|Portable|Shareable|Storable)$/;
const impls = {};
for (const s of sigs) {
  if (s.kind !== 'impl') continue;
  const m = /^(?:pub\s+)?impl\s*(?:<((?:[^<>]|<[^<>]*>)*)>)?\s*([\w.#]+)(?:<.*?>)?\s+for\s+(.+)$/.exec(s.sig);
  if (!m) continue;
  const at = s.file && declsOf(s.file).at(0);
  const ns = at ? bare(at.ns) : '';
  const before = new Map(unresolved);
  const trait = resolve(m[2], ns, '', new Set(), TYPES);
  if (MARKERS.test(trait)) continue;
  const own = new Set((m[1] || '').split(',').map(x => x.trim().split(':')[0].trim()).filter(Boolean));
  const target = m[3].trim();
  const list = (impls[trait] = impls[trait] || new Set());
  if (own.has(target)) { list.add('*'); continue; }
  if (target.startsWith('[')) list.add('[]');
  else if (target.startsWith('(')) list.add('()');
  else if (target.startsWith('view ')) list.add('view');
  else { const h = /^[\w.#]+/.exec(target); if (h) list.add(resolve(h[0], ns, '', own, TYPES)); }
  unresolved.clear(); before.forEach((v, k) => unresolved.set(k, v)); // Private targets are expected here.
}
for (const k of Object.keys(impls)) if (impls[k].has('*')) delete impls[k]; else impls[k] = [...impls[k]];

// ---------- Functions ----------

const UNUSABLE = new Set(['ui.examples', 'bsqlite.acid', 'jni', 'blood']); // Demos, a test oracle, and two that a project can't fetch.
const KEEP_BARE = false; // Items without `pub` are due to become private, so they stay out.
const out = [];
const skipped = { bare: 0, internal: 0, rt: 0, c: 0, hidden: 0, parse: [] };
const lastCount = new Map();
for (const s of sigs) if (s.kind === 'fn') lastCount.set(last(s.name), (lastCount.get(last(s.name)) || 0) + 1);

function weight(name, pkg, doc, needs) {
  const uses = (fullUse.get(name) || 0) + (dotUse.get(last(name)) || 0) / Math.pow(lastCount.get(last(name)) || 1, 0.8);
  let w = 1.1 - Math.min(1, Math.log10(1 + uses) / 3.2);
  if (pkg !== 'std') w += 0.35;
  if (!doc) w += 0.25;
  if (/(^|\.)(rt|os|meta|simd|prim)\./.test(name) || /_(raw|unchecked|impl|inner|internal|at)$/.test(name)) w += 0.35;
  if (needs.some(n => /Unsafe$|Libc$|Sys$/.test(n))) w += 0.3;
  if (/(^|[._])(win|darwin|linux|macos|c)_/.test(name)) w += 0.4;
  return Math.round(w * 0.55 * 1000) / 1000;
}

function add(sig, o) {
  let f;
  try { f = parseFn(sig); } catch (e) { skipped.parse.push([sig.slice(0, 160), e.message]); return; }
  const gen = new Set(f.g.map(x => x[0]));
  if (o.self) { gen.add('Self'); f.g.unshift(['Self', o.self]); }
  if (o.generics) for (const g of o.generics.slice().reverse()) if (!gen.has(g[0])) { gen.add(g[0]); f.g.unshift(g); }
  const missed = missing;
  const owner = o.full.includes('.') ? o.full.slice(0, o.full.lastIndexOf('.')) : '';
  const T = n => resolve(n, o.ns, owner, gen, TYPES);
  const canon = t => show(mapType(t, x => ({ ...x, n: T(x.n) })));
  const row = (list, set) => [...new Set(list.map(x => {
    const g = /^([\w.#]+)(<.*)?$/.exec(x);
    return resolve(g ? g[1] : x, o.ns, owner, gen, set) + (g && g[2] ? g[2] : '');
  }))];
  const ALL = new Set([...SERVICES, ...TYPES]);
  const needs = row(f.needs, ALL);
  if (o.service && !needs.includes(o.service)) needs.unshift(o.service);
  const rec = { n: o.full };
  if (o.kind) rec.k = o.kind;
  if (f.g.length) rec.g = f.g.map(([n, b]) => (b ? [n, b.replace(/[\w.#]+/g, x => T(x))] : [n]));
  if (f.p.length) rec.p = f.p.map(p => (p.d !== undefined ? [p.m, bare(p.n), canon(p.t), p.d] : [p.m, bare(p.n), canon(p.t)]));
  if (f.r) rec.r = canon(f.r);
  if (needs.length) rec.e = needs;
  const fails = row(f.fails, TYPES);
  if (fails.length) rec.x = fails;
  const tail = [f.from ? 'from ' + f.from : '', ...f.tail].filter(Boolean).join(' ');
  if (tail) rec.t = tail;
  if (o.doc) rec.d = o.doc.trim();
  rec.f = o.file;
  if (o.line) rec.l = o.line;
  rec.o = o.pkg;
  rec.w = weight(o.full, o.pkg, o.doc, needs);
  if (/\bstd\.rt\./.test(JSON.stringify([rec.p, rec.r, rec.e, rec.x]))) { skipped.rt++; return; }
  if (missing > missed) { skipped.hidden++; return; }
  if (UNUSABLE.has(o.pkg)) { skipped.internal++; return; }
  out.push(rec);
}

for (const s of sigs) {
  if (s.kind !== 'fn') continue;
  if (!KEEP_BARE && !/^(@\S+\s+)*pub\b/.test(s.sig)) { skipped.bare++; continue; }
  const full = bare(s.name);
  if (/(^|\.)(internal|testing_internal|bench|fixtures?)(\.|$)/.test(full)) { skipped.internal++; continue; }
  // The compiler refuses `std.rt` names outside std (unbound_name), so nobody can call these.
  if (full.startsWith('std.rt.')) { skipped.rt++; continue; }
  if (/\.main$/.test(full)) { skipped.internal++; continue; } // A program root can't be called.
  const at = locate(s.file, full);
  // C reaches `@export` functions; Blood code outside their package can't call them.
  if (at && exported(s.file, at.line)) { skipped.c++; continue; }
  const spelled = bare(/\bfn\s+([\w.#]+)/.exec(s.sig)[1]);
  const ns = at ? at.ns : full.endsWith('.' + spelled) ? full.slice(0, -spelled.length - 1) : '';
  add(s.sig, { full, ns, file: s.file, line: at && at.line, pkg: packageOf(s.file), doc: s.doc });
}

// ---------- Service operations and trait methods, which `blood map` leaves inside their blocks ----------

// The compiler answers sealed_field_write to every call from outside.
const SEALED = new Set(['std.tasks.Tasks']);
const docs = new Map(sigs.map(s => [bare(s.name), s.doc || '']));
const firstPara = t => t.split(/\n\s*\n/)[0].replace(/\s*\n\s*/g, ' ').trim();
const kindOf = new Map(sigs.map(s => [bare(s.name), s.kind]));
const defaults = {};
let ops = 0;
for (const b of blocks) {
  const full = bare(b.name), kind = kindOf.get(full);
  const ns = bare((/^namespace\s+([\w.#]+)/.exec(b.text) || [])[1] || '');
  const L = b.text.split('\n');
  const head = L.findIndex(l => /^\s*(?:(?:pub|shareable|extern|indirect)\s+)*(service|trait)\s/.test(l));
  if (head < 0 || /(^|\.)internal(\.|$)|^std\.rt\./.test(full)) continue;
  const h = L[head];
  if (!/^\s*pub\b/.test(h)) continue;
  const dm = /\bdefault\s+([\w.#]+)/.exec(h);
  if (dm) defaults[full] = bare(dm[1]);
  const gm = /(?:trait|service)\s+[\w.#]+<([^>]*)>/.exec(h);
  const generics = gm ? gm[1].split(',').map(x => x.trim().split(/\s*:\s*/)).map(x => (x[1] ? x : [x[0]])) : null;
  const fileLines = src(b.file);
  const at = locate(b.file, full);
  let doc = [];
  for (let i = head + 1; i < L.length; i++) {
    const l = L[i].trim();
    if (l.startsWith('///')) { doc.push(l.replace(/^\/\/\/ ?/, '')); continue; }
    if (l.startsWith('@') || l === '') { if (l === '') doc = []; continue; }
    if (!/^(pub\s+)?fn\s/.test(l)) { doc = []; continue; }
    let s = l, d = 0;
    const depth = x => { for (const c of x) { if ('([{'.includes(c)) d++; if (')]}'.includes(c)) d--; } };
    depth(l);
    while (d > 0 && i + 1 < L.length) { i++; s += ' ' + L[i].trim(); depth(L[i]); }
    const name = bare(/fn\s+([\w#]+)/.exec(s)[1]);
    if (SEALED.has(full)) { doc = []; continue; }
    const near = at ? fileLines.findIndex((x, j) => j >= at.line - 1 && new RegExp('\\bfn\\s+(r#)?' + name + '\\b').test(x)) + 1 : 0;
    add(s, {
      full: full + '.' + name, ns, file: b.file, line: near || (at && at.line), pkg: packageOf(b.file), doc: firstPara(doc.join('\n')),
      kind: kind === 'service' ? 'op' : 'method', service: kind === 'service' ? full : null, self: kind === 'trait' ? full : null, generics,
    });
    ops++;
    doc = [];
  }
}

// ---------- Services and the layers that provide them ----------

const services = {};
for (const s of sigs) {
  if (s.kind !== 'service') continue;
  const n = bare(s.name);
  services[n] = { d: s.doc || '', l: [], by: 0 };
  if (defaults[n]) services[n].def = defaults[n];
}
for (const s of sigs) {
  if (s.kind !== 'layer' || !/^(@\S+\s+)*pub\b/.test(s.sig)) continue;
  const m = /\blayer\s+[\w.#]+(\(.*\))?\s*:\s*(.+)$/.exec(s.sig);
  if (!m) continue;
  const full = bare(s.name);
  const at = locate(s.file, full);
  const [prov, need] = m[2].split(/\s+needs\s+/);
  for (const p of prov.replace(/\s+fails\s.*$/, '').split(/[+,&]/).map(x => x.trim()).filter(Boolean)) {
    const svc = resolve(p, at ? at.ns : full.slice(0, full.lastIndexOf('.')), '', new Set(), SERVICES);
    if (!services[svc]) continue;
    services[svc].l.push({ n: full, a: m[1] || '', d: s.doc || '', o: packageOf(s.file), needs: need ? need.replace(/^\{\s*|\s*\}.*$/g, '') : '' });
  }
}
const known = new Set(out.map(r => r.n));
for (const r of out) for (const e of r.e || []) if (services[e]) services[e].by++;
const hostText = fs.readFileSync(path.join(repo, 'std/sys/host.blood'), 'utf8');
const host = (/pub (?:layer|bundle) std\.sys\.Host = \{([^}]*)\}/.exec(hostText) || [, ''])[1].split(',').map(x => x.trim()).filter(Boolean);
for (const [n, s] of Object.entries(services)) if (s.def && host.includes(s.def)) s.host = 1; else if (s.l.some(l => host.includes(l.n))) s.host = 1;
for (const n of Object.keys(services)) if (!services[n].by) delete services[n];

// Only the traits that some listed function bounds a parameter by.
const usedImpls = {};
for (const r of out) for (const [, b] of r.g || []) for (const x of (b || '').split('+')) {
  const t = x.trim().replace(/<.*$/, '');
  if (TYPES.has(t) && !MARKERS.test(t)) usedImpls[t] = impls[t] || [];
}
for (const s of sigs) if (s.kind === 'impl' && /^(?:pub\s+)?impl\s*<\s*(\w+)[^>]*>\s*\S+\s+for\s+\1\s*$/.test(s.sig)) {
  const t = resolve(/>\s*([\w.#]+)/.exec(s.sig)[1], '', '', new Set(), TYPES); delete usedImpls[t]; // Holds for every type.
}
out.sort((a, b) => a.w - b.w || (a.n < b.n ? -1 : 1));
const site = path.join(here, '../site');
fs.writeFileSync(path.join(site, 'index.json'), '[\n' + out.map(r => JSON.stringify(r)).join(',\n') + '\n]\n');
const checkFile = path.join(data, 'check.json'); // Written by build/check.py.
const check = fs.existsSync(checkFile) ? JSON.parse(fs.readFileSync(checkFile, 'utf8')) : null;
const bytes = fs.statSync(path.join(site, 'index.json')).size;
fs.writeFileSync(path.join(site, 'services.json'), JSON.stringify({ version, bytes, checked: check && { calls: check.calls, ok: check.ok }, pkgs: check ? check.pkgs : {}, refined, types: [...TYPES].sort(), services, host, impls: usedImpls }, null, 0) + '\n');

const pct = x => (100 * x / out.length).toFixed(1) + '%';
console.log(`functions ${out.length}  (from blocks ${ops})  packages ${new Set(out.map(r => r.o)).size}`);
console.log(`left out: ${skipped.bare} without pub, ${skipped.internal} internal, ${skipped.rt} in std.rt, ${skipped.c} exported to C, ${skipped.hidden} with private types, ${skipped.parse.length} unparsed`);
console.log(`with line ${pct(out.filter(r => r.l).length)}  with doc ${pct(out.filter(r => r.d).length)}  duplicate names ${out.length - known.size}`);
console.log(`services ${Object.keys(services).length}  layers ${Object.values(services).reduce((a, s) => a + s.l.length, 0)}  host ${host.length}`);
console.log('unresolved names', unresolved.size, [...unresolved].sort((a, b) => b[1] - a[1]).slice(0, 30).map(x => x.join(':')).join(' '));
skipped.parse.slice(0, 25).forEach(x => console.log('  !', x[1], '|', x[0]));
