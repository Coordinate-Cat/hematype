// Hematype engine: parses Blood signatures and queries, and scores how well one fits the other.
// Shared by the page (as a plain script) and by the build and tests (through Node's vm).
(function (root) {
  'use strict';

  // ---------- Tokens ----------

  const TOKEN = /\s+|r#[A-Za-z_]\w*|[A-Za-z_]\w*|\d[\w.]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|->|=>|\|\||&&|==|!=|<=|>=|\.\.=?|[^\s\w]/gy;

  function tokenize(src) {
    const out = [];
    TOKEN.lastIndex = 0;
    let m;
    while (TOKEN.lastIndex < src.length && (m = TOKEN.exec(src))) {
      if (/^\s/.test(m[0])) continue;
      out.push({ s: m[0], at: m.index, end: m.index + m[0].length });
    }
    return out;
  }

  const IDENT = /^(r#)?[A-Za-z_]\w*$/;
  const OPEN = { '(': ')', '[': ']', '{': '}' };
  const MODES = new Set(['mut', 'move']);
  const SCALARS = new Set(['u8', 'u16', 'u32', 'u64', 'u128', 'i8', 'i16', 'i32', 'i64', 'i128',
    'f16', 'f32', 'f64', 'bool', 'str', 'Never', 'never']);

  // What goes wrong or differs is kept as a key of site/lang/*.json with its values, such as
  // ['why.more', '2'], so that the page and the command line can say it in any language.
  function error(at, key, ...args) {
    const e = new Error([key, ...args].join(' '));
    e.at = at;
    e.say = [key, ...args];
    return e;
  }

  class Reader {
    constructor(src, opts) {
      this.src = src;
      this.t = tokenize(src);
      this.i = 0;
      this.o = opts || {};
    }
    get s() { const x = this.t[this.i]; return x ? x.s : ''; }
    peek(n) { const x = this.t[this.i + n]; return x ? x.s : ''; }
    next() { return this.t[this.i++]; }
    eat(s) { if (this.s === s) { this.i++; return true; } return false; }
    want(s) {
      if (!this.eat(s)) {
        this.fail(...(this.s ? ['err.before', s, this.s] : ['err.end', s]));
      }
    }
    fail(...say) {
      const x = this.t[this.i];
      throw error(x ? x.at : this.src.length, ...say);
    }
    path() {
      if (!IDENT.test(this.s)) this.fail(...(this.s ? ['err.type_before', this.s] : ['err.type_end']));
      let n = this.next().s;
      while (this.s === '.' && IDENT.test(this.peek(1))) { this.i++; n += '.' + this.next().s; }
      return n;
    }
    // Skips a balanced run until one of `stops` shows at depth 0, and returns its source text.
    text(stops) {
      const from = this.t[this.i] ? this.t[this.i].at : this.src.length;
      const stack = [];
      let end = from;
      while (this.i < this.t.length) {
        const s = this.s;
        // `from` is also an ordinary parameter name: `requires from <= to`.
        if (!stack.length && stops.has(s) && !(s === 'from' && !/^([\w#]+|\{)$/.test(this.peek(1)))) break;
        if (OPEN[s]) stack.push(OPEN[s]);
        else if (stack.length && s === stack[stack.length - 1]) stack.pop();
        end = this.next().end;
      }
      return this.src.slice(from, end);
    }

    // ---------- Types ----------

    // `single` allows the `A -> B` closure form, which a return type or a query's top level must not take.
    type(single) {
      const t = this.atom();
      if (single && this.s === '->') {
        this.i++;
        return this.closureTail([{ m: '', t }]);
      }
      return t;
    }
    closureTail(params) {
      const f = { k: 'f', a: params, r: this.type(true) };
      for (;;) {
        if (this.s === 'from') { this.i++; this.s === '{' ? this.braces() : this.path(); }
        else if (this.s === 'fails') { this.i++; f.e = this.s === '{' ? this.list() : [this.path()]; }
        else return f;
      }
    }
    braces() { const a = this.t[this.i].at; this.i++; this.text(new Set(['}'])); const e = this.t[this.i]; this.want('}'); return this.src.slice(a, e.end); }
    list() {
      this.want('{');
      const out = [];
      while (this.s && this.s !== '}') {
        const p = this.path();
        out.push(this.s === '<' ? p + this.angles() : p);
        if (!this.eat(',')) break;
      }
      this.want('}');
      return out;
    }
    angles() {
      const a = this.t[this.i].at;
      let d = 0, end = a;
      do { if (this.s === '<') d++; if (this.s === '>') d--; end = this.next().end; } while (d && this.i < this.t.length);
      return this.src.slice(a, end);
    }
    moded(single) {
      let m = '';
      if (MODES.has(this.s) && this.peek(1) && !/^[,)|>]$/.test(this.peek(1))) m = this.next().s;
      return { m, t: this.type(single) };
    }
    atom() {
      const s = this.s;
      if (s === '_') { this.i++; return { k: 'x' }; }
      if (s === 'view' && this.peek(1) && !/^[,)\]>.]$/.test(this.peek(1))) { this.i++; return { k: 'v', t: this.atom() }; }
      if (s === 'dyn') { this.i++; return { k: 'd', t: this.atom() }; }
      if (s === '[') {
        this.i++;
        const t = this.type(true);
        if (this.eat(';')) { const n = this.text(new Set([']'])); this.want(']'); return { k: 'r', t, n }; }
        this.want(']');
        return { k: 's', t };
      }
      if (s === '||') { this.i++; if (this.eat('->')) return this.closureTail([]); return { k: 'f', a: [], r: { k: 't', a: [] } }; }
      if (s === '|') {
        this.i++;
        const a = [];
        while (this.s && this.s !== '|') { a.push(this.moded(false)); if (!this.eat(',')) break; }
        this.want('|');
        if (this.eat('->')) return this.closureTail(a);
        return { k: 'f', a, r: { k: 't', a: [] } };
      }
      if (s === 'fn' && this.peek(1) === '(') { this.i++; const p = this.parens(); const f = this.eat('->') ? this.closureTail(p) : { k: 'f', a: p, r: { k: 't', a: [] } }; f.v = 1; return f; } // A stored function, which can't capture.
      if (s === '(') {
        const p = this.parens();
        if (this.s === '->' && !this.o.top) { this.i++; return this.closureTail(p); }
        if (p.length === 1 && !p[0].m && !p.trailing) return p[0].t;
        return { k: 't', a: p.map(x => x.t) };
      }
      const n = this.path();
      const t = { k: 'p', n, a: [] };
      if (this.s === '<') {
        this.i++;
        while (this.s && this.s !== '>') {
          t.a.push(/^\d/.test(this.s) ? { k: 'p', n: this.next().s, a: [] } : this.type(true));
          if (!this.eat(',')) break;
        }
        this.want('>');
      }
      return t;
    }
    parens() {
      this.want('(');
      const top = this.o.top;
      this.o.top = false;
      const p = [];
      while (this.s && this.s !== ')') {
        p.push(this.moded(true));
        p.trailing = this.eat(',');
        if (!p.trailing) break;
      }
      this.want(')');
      this.o.top = top;
      return p;
    }
  }

  // ---------- Declarations ----------

  const TAIL = new Set(['requires', 'ensures', 'where', 'needs', 'fails', 'from']);

  // `pub fn a.b<T: X>(mut p: T, q: u64 = 1) -> R from { p } needs { S } fails { E } requires ...`
  function parseFn(sig) {
    const cut = sig.search(/ = (@\w+\(|"\w*"\s*;?\s*$)/);
    const r = new Reader(cut >= 0 ? sig.slice(0, cut) : sig);
    const f = { g: [], p: [], r: null, needs: [], fails: [], tail: [] };
    while (r.s && r.s !== 'fn') r.i++;
    r.want('fn');
    f.n = r.path();
    if (r.s === '<') {
      r.i++;
      while (r.s && r.s !== '>') {
        r.eat('const');
        const name = r.next().s;
        let bound = '';
        if (r.eat(':')) {
          const a = r.t[r.i].at; let d = 0, end = a;
          while (r.s && !(d === 0 && (r.s === ',' || r.s === '>'))) { if (r.s === '<') d++; if (r.s === '>') d--; end = r.next().end; }
          bound = r.src.slice(a, end);
        }
        f.g.push([name, bound]);
        if (!r.eat(',')) break;
      }
      r.want('>');
    }
    r.want('(');
    while (r.s && r.s !== ')') {
      while (r.s === '..' || r.s === '.') r.i++; // C's variadic arguments
      let m = '';
      if (MODES.has(r.s) && r.peek(1) !== ':') m = r.next().s;
      const n = r.next().s;
      r.want(':');
      const q = { m, n, t: r.type(true) };
      if (r.s === 'from') { r.i++; q.from = r.s === '{' ? r.braces() : r.path(); }
      if (r.eat('=')) q.d = r.text(new Set([',', ')']));
      f.p.push(q);
      if (!r.eat(',')) break;
    }
    r.want(')');
    if (r.eat('->')) f.r = r.type(true);
    while (r.s && r.s !== '{' && r.s !== ';') { // A body or `;` ends the signature.
      const k = r.next().s;
      if (k === 'needs') f.needs = r.list();
      else if (k === 'fails') f.fails = r.s === '{' ? r.list() : [r.path()];
      else if (k === 'from') f.from = r.s === '{' ? r.braces() : r.path();
      else if (k === 'requires' || k === 'ensures' || k === 'where') {
        const x = r.text(TAIL);
        if (x) f.tail.push(k + ' ' + x);
      } else r.fail('err.unexpected', k);
    }
    return f;
  }

  // ---------- Printing ----------

  function show(t) {
    switch (t.k) {
      case 'x': return '_';
      case 'g': return t.n;
      case 'v': return 'view ' + show(t.t);
      case 'd': return 'dyn ' + show(t.t);
      case 's': return '[' + show(t.t) + ']';
      case 'r': return '[' + show(t.t) + '; ' + t.n + ']';
      case 't': return '(' + t.a.map(show).join(', ') + (t.a.length === 1 ? ',' : '') + ')';
      case 'f': return (t.v ? 'fn(' : '(') + t.a.map(x => (x.m ? x.m + ' ' : '') + show(x.t)).join(', ') + ') -> ' + show(t.r) +
        (t.e ? ' fails ' + (t.e.length === 1 && /^[A-Z]\w*$/.test(t.e[0]) ? t.e[0] : '{ ' + t.e.join(', ') + ' }') : '');
      default: return t.n + (t.a.length ? '<' + t.a.map(show).join(', ') + '>' : '');
    }
  }

  function mapType(t, f) {
    switch (t.k) {
      case 'v': case 'd': case 's': case 'r': return { ...t, t: mapType(t.t, f) };
      case 't': return { ...t, a: t.a.map(x => mapType(x, f)) };
      case 'f': return { ...t, a: t.a.map(x => ({ m: x.m, t: mapType(x.t, f) })), r: mapType(t.r, f) };
      case 'p': return f({ ...t, a: t.a.map(x => mapType(x, f)) });
      default: return t;
    }
  }

  // ---------- Queries ----------

  // Text such as `split: str, str -> Vec<str> needs {Fs} fails {}`, or plain words.
  function parseQuery(text) {
    const q = { words: [], args: null, ret: null, needs: null, fails: null, raw: text };
    let src = text.trim();
    if (!src) return q;
    src = src.replace(/^(pub\s+)?fn\s+/, 'fn ');
    // A whole declaration, as pasted from code.
    if (/^fn\s+[\w.#]+\s*(<[^(]*>)?\s*\(/.test(src)) {
      const f = parseFn(src.replace(/\s*[{;]\s*$/, ''));
      q.words = [f.n.split('.').pop()];
      const gen = new Set(f.g.map(x => x[0]));
      const v = t => mapType(t, x => (gen.has(x.n) ? { k: 'g', n: x.n } : x));
      q.args = f.p.map(x => ({ m: x.m, t: v(x.t) }));
      q.ret = f.r ? v(f.r) : { k: 't', a: [] };
      if (f.needs.length) q.needs = f.needs;
      if (f.fails.length) q.fails = f.fails;
      q.soft = true;
      return q;
    }
    const clause = (word) => {
      const m = new RegExp('(^|\\s)' + word + '\\s*(\\{([^}]*)\\}?|([\\w.]+))').exec(src);
      if (!m) return null;
      src = (src.slice(0, m.index) + ' ' + src.slice(m.index + m[0].length)).trim();
      return (m[3] !== undefined ? m[3] : m[4] || '').split(',').map(x => x.trim()).filter(Boolean);
    };
    q.needs = clause('needs');
    q.fails = clause('fails');
    if (!src) return q;
    const named = /^([\w.\s]*?)\s*:(?!:)\s*(.*)$/.exec(src);
    let sig = src;
    if (named) { q.words = named[1].split(/\s+/).filter(Boolean); sig = named[2]; }
    else if (!hasArrow(src) && !/[<>[\]()|]/.test(src)) { q.words = src.split(/\s+/).filter(Boolean); return q; }
    if (!sig.trim()) return q;
    const r = new Reader(sig, { top: true });
    if (r.s !== '->') {
      q.args = [];
      if (r.s === '(' && r.peek(1) === ')') { r.i += 2; q.none = true; }
      else {
        for (;;) {
          if (!r.s || r.s === '->') break;
          if (r.s === '(' && wholeParens(r)) { q.args.push(...r.parens()); }
          else q.args.push(r.moded(false));
          if (!r.eat(',')) break;
        }
      }
    }
    if (r.eat('->')) { r.o.top = false; if (r.s) q.ret = r.type(true); }
    if (r.s) r.fail('err.unexpected', r.s);
    const gen = t => mapType(t, x => (/^[A-Z]\d?$/.test(x.n) && !x.a.length ? { k: 'g', n: x.n } : x));
    if (q.args) q.args = q.args.map(x => ({ m: x.m, t: gen(x.t) }));
    if (q.ret) q.ret = gen(q.ret);
    return q;
  }

  function hasArrow(s) { return s.includes('->'); }

  // True when the parenthesis that opens here closes right before the query's own `->`, or ends it.
  function wholeParens(r) {
    let d = 0, i = r.i;
    do { const s = r.t[i] && r.t[i].s; if (!s) return false; if (s === '(') d++; if (s === ')') d--; i++; } while (d);
    const after = r.t[i] && r.t[i].s;
    if (r.i !== 0) return false;
    if (!after) return true;
    if (after !== '->') return false;
    // `(A) -> B, C -> D` starts with a closure argument, not with the argument list.
    let depth = 0;
    for (let j = i; j < r.t.length; j++) {
      const s = r.t[j].s;
      if ('([<{'.includes(s)) depth++; else if (')]>}'.includes(s)) depth--;
      else if (!depth && s === ',') return false;
    }
    return true;
  }

  // ---------- Matching ----------

  const INF = Infinity;
  const last = n => n.slice(n.lastIndexOf('.') + 1);
  const isName = (t, n) => t.k === 'p' && t.n === n;
  const VEC = 'std.Vec', OPT = 'std.Option', RES = 'std.Result', BYTES = 'std.bytes.Bytes';

  // How a query's name stands to a full name: 0 the same, a little more when only the end or the case agrees.
  function nameCost(q, full) {
    if (q === full) return 0;
    if (full.endsWith('.' + q)) return 0.02;
    const a = q.toLowerCase(), b = full.toLowerCase();
    if (a === b || b.endsWith('.' + a)) return 0.05;
    return INF;
  }

  // The same type, up to type variables. `b.q` binds the query's variables and `b.t` the function's.
  function same(q, t, b) {
    if (q.k === 'x' || t.k === 'x') return 0.05;
    if (t.k === 'g') {
      if (q.k === 'g') {
        const x = b.q[q.n], y = b.t[t.n];
        if (x === undefined && y === undefined) { b.q[q.n] = t; b.t[t.n] = q; return 0; }
        if (x && y && x.k === 'g' && x.n === t.n && y.k === 'g' && y.n === q.n) return 0;
        return INF;
      }
      const y = b.t[t.n];
      if (y !== undefined) return equal(y, q) ? 0 : INF;
      if (b.ok && !b.ok(t.n, q)) return INF;
      b.t[t.n] = q;
      return q.k === 'p' && !q.a.length ? 0.6 : 0.8;
    }
    if (q.k === 'g') {
      const x = b.q[q.n];
      if (x === undefined) { b.q[q.n] = t; return 0.9; }
      return equal(x, t) ? 0 : INF;
    }
    if (q.k === 'v' && t.k !== 'v') { const c = same(q.t, t, b); return c + 0.2; }
    if (t.k === 'v' && q.k !== 'v') { const c = same(q, t.t, b); return c + 0.1; }
    if (q.k !== t.k) return INF;
    switch (q.k) {
      case 'v': case 'd': case 's': return same(q.t, t.t, b);
      case 'r': { const c = same(q.t, t.t, b); return q.n === t.n || q.n === '_' ? c : INF; }
      case 't': return each(q.a, t.a, b);
      case 'f': {
        if (q.a.length !== t.a.length) return INF;
        let c = 0;
        for (let i = 0; i < q.a.length; i++) { c += same(q.a[i].t, t.a[i].t, b); if (c === INF) return INF; }
        return c + same(q.r, t.r, b);
      }
      default: {
        const c = nameCost(q.n, t.n);
        if (c === INF) return INF;
        if (!q.a.length && t.a.length) return c + 0.15;
        return c + each(q.a, t.a, b);
      }
    }
  }
  function each(x, y, b) {
    if (x.length !== y.length) return INF;
    let c = 0;
    for (let i = 0; i < x.length && c < INF; i++) c += same(x[i], y[i], b);
    return c;
  }
  function equal(a, b) {
    if (a === b) return true;
    if (a.k !== b.k) return false;
    if (a.k === 'p') return (a.n === b.n || nameCost(a.n, b.n) < INF || nameCost(b.n, a.n) < INF) && a.a.length === b.a.length && a.a.every((x, i) => equal(x, b.a[i]));
    if (a.k === 'g') return a.n === b.n;
    if (a.k === 't') return a.a.length === b.a.length && a.a.every((x, i) => equal(x, b.a[i]));
    if (a.k === 'f') return a.a.length === b.a.length && a.a.every((x, i) => equal(x.t, b.a[i].t)) && equal(a.r, b.r);
    if (a.k === 'x') return true;
    return equal(a.t, b.t) && a.n === b.n;
  }
  const fork = b => ({ q: { ...b.q }, t: { ...b.t }, ok: b.ok });

  const isVec = q => q.k === 'p' && q.a.length < 2 && nameCost(q.n, VEC) < INF;
  const isBytes = q => q.k === 'p' && !q.a.length && nameCost(q.n, BYTES) < INF;
  const U8 = { k: 'p', n: 'u8', a: [] };

  // A value of type `q` handed to a parameter of type `t`. Reads borrow, so owned buffers fit slices.
  function accepts(q, t, b, env) {
    let best = { c: INF, b, why: null };
    const take = (c, nb, why) => { if (c < best.c) best = { c, b: nb, why }; };
    const b0 = fork(b);
    take(same(q, t, b0), b0, null);
    if (best.c < 0.1) return best;
    const inner = t.k === 'v' ? t.t : t;
    if (inner.k === 's') {
      const nb = fork(b);
      if (isVec(q)) take(0.12 + (q.a[0] ? same(q.a[0], inner.t, nb) : 0.1), nb, ['why.borrows', show(q), show(t)]);
      else if (q.k === 'r') take(0.12 + same(q.t, inner.t, nb), nb, ['why.borrows', show(q), show(t)]);
      else if (isBytes(q)) take(0.15 + same(U8, inner.t, nb), nb, ['why.borrows', show(q), show(t)]);
      else if (isName(q, 'str') && isName(inner.t, 'u8')) take(0.3, nb, ['why.borrows', 'str', '[u8]']);
    }
    if (isName(t, VEC) && t.a.length) {
      const nb = fork(b);
      if (q.k === 's') take(0.7 + same(q.t, t.a[0], nb), nb, ['why.wants_vec']);
    }
    if (t.k === 'p' && env.refined[t.n]) {
      const nb = fork(b);
      const c = same(q, env.refined[t.n], nb);
      take(0.35 + c, nb, ['why.checked', last(t.n), show(env.refined[t.n])]);
    }
    return best;
  }

  // A function that gives `t` (and may fail) where the query asks for `q`.
  function yields(q, t, fails, b) {
    let best = { c: INF, b, why: null };
    const take = (c, nb, why) => { if (c < best.c) best = { c, b: nb, why }; };
    let nb = fork(b);
    take(same(q, t, nb), nb, null);
    if (best.c < 0.1) return best;
    if (t.k === 'p' && t.a.length && (t.n === OPT || t.n === RES)) {
      nb = fork(b);
      take(0.3 + same(q, t.a[0], nb), nb, [t.n === OPT ? 'why.option' : 'why.result']);
    }
    if (q.k === 'p' && q.a.length && fails && (nameCost(q.n, OPT) < INF || nameCost(q.n, RES) < INF)) {
      nb = fork(b);
      take(0.35 + same(q.a[0], t, nb), nb, ['why.fails', nameCost(q.n, OPT) < INF ? '.None' : '.Err']);
    }
    const ti = t.k === 'v' ? t.t : t;
    if (isVec(q) && ti.k === 's') { nb = fork(b); take(0.35 + (q.a[0] ? same(q.a[0], ti.t, nb) : 0.1), nb, ['why.slice']); }
    if (q.k === 's' && t.k === 'p' && t.n === VEC) { nb = fork(b); take(0.2 + same(q.t, t.a[0], nb), nb, ['why.owned']); }
    if (isBytes(q) && t.k === 'p' && t.n === VEC && isName(t.a[0], 'u8')) take(0.6, fork(b), ['why.bytes']);
    return best;
  }

  // `T`, `view T`, `Option<T>` and the like, where T is still open.
  function loose(t, b) {
    if (t.k === 'g') return !b.t[t.n];
    if (t.k === 'v') return loose(t.t, b);
    return t.k === 'p' && (t.n === OPT || t.n === RES) && loose(t.a[0], b);
  }

  // `T: sql.Row` rules out types that no `impl` covers. Structural markers such as Copy are not listed.
  function bounds(f, env) {
    if (!env.impls || !f.g.length) return null;
    return (name, q) => {
      if (q.k === 'x' || q.k === 'g') return true;
      const g = f.g.find(x => x[0] === name);
      if (!g || !g[1]) return true;
      return g[1].split('+').every(x => {
        const list = env.impls[x.trim().replace(/<.*$/, '')];
        if (!list) return true;
        const head = q.k === 'p' ? q.n : q.k === 's' ? '[]' : q.k === 'v' ? 'view' : q.k === 't' ? '()' : q.k;
        return list.some(h => (q.k === 'p' ? nameCost(head, h) < INF : h === head));
      });
    };
  }

  const UNIT = { k: 't', a: [] };
  const LIMIT = 3.2;

  // Lower is better; null when it does not fit. `why` lists what differs from a perfect match.
  function fit(q, f, env) {
    let best = null;
    const args = q.args || [];
    const n = f.p.length;
    if (args.length > n) return null;
    const used = new Array(n).fill(false);
    const map = new Array(args.length);

    const finish = (c, b, why) => {
      const x = f.r || UNIT;
      // `Pair -> _` asks what handles a Pair. Functions that take any T say nothing about that.
      if ((!q.ret || q.ret.k === 'x') && args.length && args.every((a, i) => a.t.k !== 'g' && f.p[map[i]].t.k === 'g')) return;
      if (q.ret) {
        // A type variable that no argument fixes could be anything, which says little.
        const open = loose(x, b);
        if (open && !q.args) return;
        const y = yields(q.ret, x, f.x.length > 0, b);
        if (y.c === INF) return;
        c += y.c + (open ? 1.2 : 0);
        if (y.why) why = [...why, y.why];
      }
      let extra = 0, optional = 0;
      for (let i = 0; i < n; i++) if (!used[i]) { if (f.p[i].d !== undefined) optional++; else extra++; }
      const each = q.args ? 0.8 : 0.12;
      c += extra * each + optional * 0.08;
      if (c > LIMIT || (best && c >= best.c)) return;
      if (q.args && extra) why = [...why, extra === 1 ? ['why.one_more'] : ['why.more', String(extra)]];
      best = { c, why, map: map.slice() };
    };

    const place = (i, c, b, why, lastAt) => {
      if (c > LIMIT || (best && c >= best.c)) return;
      if (i === args.length) return finish(c, b, why);
      for (let j = 0; j < n; j++) {
        if (used[j]) continue;
        const p = f.p[j];
        const a = args[i];
        let mode = 0;
        if (a.m && a.m !== p.m) continue;
        if (!a.m && p.m === 'mut') mode = 0.25;
        const r = accepts(a.t, p.t, b, env);
        if (r.c === INF) continue;
        used[j] = true;
        map[i] = j;
        const swapped = j < lastAt;
        place(i + 1, c + r.c + mode + (swapped ? 0.3 : 0), r.b,
          [...why, ...(r.why ? [r.why] : []), ...(swapped && !why.some(w => w[0] === 'why.order') ? [['why.order']] : [])],
          Math.max(lastAt, j));
        used[j] = false;
      }
    };
    place(0, 0, { q: {}, t: {}, ok: bounds(f, env) }, [], -1);
    return best;
  }

  // ---------- Names ----------

  // Lower is better; null when some word is not there.
  function wordFit(words, f) {
    let c = 0;
    for (const w0 of words) {
      const w = w0.toLowerCase();
      const full = f.lower;
      const tail = f.tail;
      let k;
      if (w === full) k = 0;
      else if (w === tail) k = 0.1;
      else if (full.endsWith('.' + w)) k = 0.1;
      else if (tail.startsWith(w)) k = 0.5 + Math.min(0.4, (tail.length - w.length) * 0.03);
      else if (tail.split('_').includes(w)) k = 0.6;
      else if (f.segs.includes(w)) k = 0.9;
      else if (w.length > 2 && tail.includes(w)) k = 1.1;
      else if (w.length > 2 && full.includes(w)) k = 1.4;
      else if (w.length > 2 && f.docLower.includes(w)) k = new RegExp('\\b' + w.replace(/[^\w]/g, '') + '\\b').test(f.docLower) ? 1.7 : 2.1;
      else return null;
      c += k;
    }
    return c / words.length + (words.length > 1 ? 0 : 0);
  }

  // ---------- Search ----------

  // True when `have` (short or full names) covers every service in `list`.
  const covers = (have, list) => list.every(x => have.some(h => nameCost(h, x) < INF));

  function search(q, items, env, opt) {
    const o = opt || {};
    const typed = !!(q.args || q.ret);
    const have = q.needs || o.have;
    const errs = o.safe ? [] : q.fails;
    const onlyNeeds = !typed && !q.words.length && q.needs && q.needs.length > 0;
    const out = [];
    for (const f of items) {
      if (o.scope && !o.scope(f)) continue;
      if (have && !covers(have, f.e)) continue;
      if (onlyNeeds && !f.e.length) continue;
      if (errs && !covers(errs, f.x.filter(x => !f.gen.has(x)))) continue;
      let c = 0, why = [], map = [];
      if (q.none && f.p.some(p => p.d === undefined)) continue;
      if (typed) {
        const r = fit(q, f, env);
        if (!r) continue;
        c = r.c; why = r.why; map = r.map;
        if (q.words.length) {
          const w = wordFit(q.words, f);
          if (w === null) { if (!q.soft) continue; c += 0.6; } else c += w * (q.soft ? 0.2 : 0.8);
        }
      } else if (q.words.length) {
        const w = wordFit(q.words, f);
        if (w === null) continue;
        c = w;
      }
      const fitCost = c;
      // Among equal fits: what the language's own code uses most, std first, and services that were asked for.
      c += f.w;
      if (have && have.length && !f.e.length) c += 0.5;
      if (errs && errs.length && !f.x.length) c += 0.5;
      out.push({ f, c, fit: fitCost, why, map, typed });
    }
    out.sort((a, b) => a.c - b.c || a.f.n.length - b.f.n.length || (a.f.n < b.f.n ? -1 : 1));
    return out;
  }

  // Turns one stored record into what `search` reads.
  function hydrate(rec, cache) {
    const type = (s) => {
      let t = cache.get(s);
      if (!t) { t = new Reader(s).type(true); cache.set(s, t); }
      return t;
    };
    const gen = new Set((rec.g || []).map(x => x[0]));
    // `fails E` can pass on a closure's failure without declaring E.
    (rec.x || []).forEach(x => /^[A-Z]\d?$/.test(x) && gen.add(x));
    const v = t => (gen.size ? mapType(t, x => (gen.has(x.n) && !x.a.length ? { k: 'g', n: x.n } : x)) : t);
    const n = rec.n, lower = n.toLowerCase();
    return {
      n, k: rec.k || 'fn', g: rec.g || [], gen,
      p: (rec.p || []).map(([m, name, t, d]) => ({ m, n: name, t: v(type(t)), s: t, d })),
      r: rec.r ? v(type(rec.r)) : null, rs: rec.r || '',
      e: rec.e || [], x: rec.x || [], tail2: rec.t || '', d: rec.d || '',
      file: rec.f, line: rec.l, pkg: rec.o, w: rec.w,
      lower, tail: last(lower), segs: lower.split('.'), docLower: (rec.d || '').toLowerCase(),
    };
  }

  // The names a query uses that no known type ends with, for a "did you mean" line.
  function unknownTypes(q, names) {
    const bad = new Set();
    const see = t => mapType(t, x => {
      if (!SCALARS.has(x.n) && !names.some(n => nameCost(x.n, n) < INF)) bad.add(x.n);
      return x;
    });
    (q.args || []).forEach(a => see(a.t));
    if (q.ret) see(q.ret);
    return [...bad];
  }

  function nearest(name, names) {
    const a = last(name).toLowerCase();
    let best = null, bd = 3;
    for (const n of names) {
      const b = last(n).toLowerCase();
      if (Math.abs(a.length - b.length) >= bd) continue;
      const d = distance(a, b);
      if (d < bd || (d === bd && best && n.length < best.length)) { bd = d; best = n; }
    }
    return best;
  }
  function distance(a, b) {
    let p = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const c = [i];
      for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = c;
    }
    return p[b.length];
  }

  // The call as Blood wants it written: `mut` and `move` at the call, `?` when it can fail.
  function callText(f) {
    const args = f.p.filter(p => p.d === undefined).map(p => (p.m ? p.m + ' ' : '') + p.n);
    const real = f.x.filter(x => !f.gen.has(x));
    return `${f.n}(${args.join(', ')})${real.length ? '?' : ''}`;
  }

  root.Hema = { tokenize, Reader, parseFn, parseQuery, show, mapType, search, fit, hydrate, unknownTypes, nearest, callText, nameCost, SCALARS, last };
})(typeof globalThis !== 'undefined' ? globalThis : this);
